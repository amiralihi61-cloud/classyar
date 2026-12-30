import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import test from 'node:test';

const serverFile = new URL('../server.mjs', import.meta.url);
const root = new URL('..', import.meta.url);

async function availablePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startServer(port, dataDir, nodeEnv = 'production') {
  const child = spawn(process.execPath, [serverFile.pathname], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
      HOST: '0.0.0.0',
      PORT: String(port),
      CLASSYAR_DATA_DIR: dataDir,
      CLASSYAR_ADMIN_USERNAME: 'deploy-admin',
      CLASSYAR_ADMIN_PASSWORD: 'integration-test-password-2026'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Server exited during startup:\n${output}`);
    try {
      const response = await fetch(`${baseUrl}/healthz`);
      if (response.ok) return { child, baseUrl };
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill('SIGTERM');
  throw new Error(`Server did not become healthy:\n${output}`);
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

async function login(baseUrl, username = 'deploy-admin', password = 'integration-test-password-2026') {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';', 1)[0];
}

async function request(baseUrl, cookie, path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { Cookie: cookie, ...(options.headers || {}) }
  });
}

test('production server persists accounts, room activity, and uploaded files across restarts', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'classyar-deploy-'));
  const port = await availablePort();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  let running = await startServer(port, dataDir);
  t.after(() => stopServer(running.child));
  assert.equal((await fetch(`${running.baseUrl}/healthz`)).status, 200);
  assert.equal((await (await fetch(`${running.baseUrl}/api/config`)).json()).demoAccounts, false);
  assert.equal((await fetch(`${running.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'classyar' })
  })).status, 401);

  const cookieFirstStart = await login(running.baseUrl);
  const createdClass = await request(running.baseUrl, cookieFirstStart, '/api/classes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Deployment test room' })
  });
  assert.equal(createdClass.status, 201);
  const { id: classId } = await createdClass.json();

  const attendance = await request(running.baseUrl, cookieFirstStart, `/api/room/${classId}/attendance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(attendance.status, 201);

  const uploadedBytes = Buffer.from('persistent classroom file');
  const uploaded = await request(running.baseUrl, cookieFirstStart, `/api/room/${classId}/files`, {
    method: 'POST',
    headers: { 'X-File-Name': 'lesson.txt', 'X-File-Mime': 'text/plain' },
    body: uploadedBytes
  });
  assert.equal(uploaded.status, 201);
  const { id: fileId } = await uploaded.json();

  const board = await request(running.baseUrl, cookieFirstStart, `/api/room/${classId}/whiteboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'text', payload: { text: 'persistent board event' } })
  });
  assert.equal(board.status, 201);

  const message = await request(running.baseUrl, cookieFirstStart, `/api/room/${classId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'persistent classroom message' })
  });
  assert.equal(message.status, 201);

  const ice = await request(running.baseUrl, cookieFirstStart, '/api/ice-servers');
  assert.equal(ice.status, 200);
  assert.ok((await ice.json()).iceServers.length);

  const events = await request(running.baseUrl, cookieFirstStart, `/api/room/${classId}/events`);
  assert.equal(events.status, 200);
  assert.match(events.headers.get('content-type'), /text\/event-stream/);
  await events.body.cancel();

  await stopServer(running.child);
  running = await startServer(port, dataDir);
  const cookieSecondStart = await login(running.baseUrl);

  const classes = await request(running.baseUrl, cookieSecondStart, '/api/classes');
  assert.equal(classes.status, 200);
  assert.ok((await classes.json()).classes.some((item) => item.id === classId));

  const room = await request(running.baseUrl, cookieSecondStart, `/api/room/${classId}`);
  assert.equal(room.status, 200);
  const roomData = await room.json();
  assert.ok(roomData.attendance.length);
  assert.ok(roomData.files.some((file) => file.id === fileId));
  assert.ok(roomData.whiteboardEvents.some((event) => event.payload.text === 'persistent board event'));
  assert.ok(roomData.messages.some((item) => item.text === 'persistent classroom message'));

  const downloaded = await request(running.baseUrl, cookieSecondStart, `/api/files/${fileId}`);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), uploadedBytes);
});

test('staging creates demo users idempotently and enforces each seeded role', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'classyar-staging-'));
  const port = await availablePort();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const expectedAccounts = [
    ['admin', 'operator', 200, 201],
    ['teacher', 'teacher', 200, 403],
    ['operator', 'operator', 200, 201],
    ['presenter', 'presenter', 403, 403],
    ['student', 'user', 403, 403]
  ];
  let running = await startServer(port, dataDir, 'staging');
  t.after(() => stopServer(running.child));

  assert.equal((await (await fetch(`${running.baseUrl}/api/config`)).json()).demoAccounts, true);
  const loginPage = await fetch(running.baseUrl);
  assert.equal(loginPage.status, 200);
  const loginScript = await (await fetch(`${running.baseUrl}/app.js`)).text();
  assert.match(loginScript, /حساب‌های آزمایشی/);
  assert.match(loginScript, /data-demo-username/);
  assert.match(loginScript, /form\.elements\.username\.value/);
  const loginStyles = await (await fetch(`${running.baseUrl}/styles.css`)).text();
  assert.match(loginStyles, /\.login-demo-account/);
  let adminCookie;
  for (const [username, role, usersStatus, classStatus] of expectedAccounts) {
    const cookie = await login(running.baseUrl, username, 'classyar');
    if (username === 'admin') adminCookie = cookie;
    const me = await request(running.baseUrl, cookie, '/api/me');
    assert.equal((await me.json()).user.role, role);
    assert.equal((await request(running.baseUrl, cookie, '/api/users')).status, usersStatus);
    const createdClass = await request(running.baseUrl, cookie, '/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: `Role check ${username}` })
    });
    assert.equal(createdClass.status, classStatus);
  }

  const preservedUser = await request(running.baseUrl, adminCookie, '/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'preserved-staging-user', password: 'preserved-user-password' })
  });
  assert.equal(preservedUser.status, 201);

  await stopServer(running.child);
  running = await startServer(port, dataDir, 'staging');
  for (const [username, role] of expectedAccounts) {
    const cookie = await login(running.baseUrl, username, 'classyar');
    const me = await request(running.baseUrl, cookie, '/api/me');
    assert.equal((await me.json()).user.role, role);
  }
  await login(running.baseUrl, 'preserved-staging-user', 'preserved-user-password');
});
