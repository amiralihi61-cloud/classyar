import { createServer } from 'node:http';
import { readFile, writeFile, unlink, stat, mkdir } from 'node:fs/promises';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const publicDir = join(root, 'public');
const dataDir = resolve(process.env.CLASSYAR_DATA_DIR || join(root, 'data'));
const uploadDir = join(dataDir, 'uploads');
await mkdir(dataDir, { recursive: true });
await mkdir(uploadDir, { recursive: true });
const db = new DatabaseSync(join(dataDir, 'classyar.sqlite'));
const sessions = new Map();
const sessionReturnUrls = new Map();
const streams = new Map();
const mediaStates = new Map();
const defaultIceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let configuredIceServers = defaultIceServers;
if (process.env.CLASSYAR_ICE_SERVERS) {
  try {
    const parsedIceServers = JSON.parse(process.env.CLASSYAR_ICE_SERVERS);
    if (Array.isArray(parsedIceServers) && parsedIceServers.length && parsedIceServers.every((server) => server && !Object.hasOwn(server, 'username') && !Object.hasOwn(server, 'credential') && (typeof server.urls === 'string' || (Array.isArray(server.urls) && server.urls.every((url) => typeof url === 'string'))))) configuredIceServers = parsedIceServers;
    else throw new Error('invalid ICE server list');
  } catch {
    throw new Error('CLASSYAR_ICE_SERVERS must be a JSON array of ICE server URLs without credentials; configure TURN with CLASSYAR_TURN_URLS and CLASSYAR_TURN_SECRET');
  }
}
const turnUrls = String(process.env.CLASSYAR_TURN_URLS || '').split(',').map((url) => url.trim()).filter(Boolean);
const turnSharedSecret = String(process.env.CLASSYAR_TURN_SECRET || '');
if (turnUrls.some((url) => !/^turns?:/i.test(url))) throw new Error('CLASSYAR_TURN_URLS must contain comma-separated turn: or turns: URLs');
if (Boolean(turnUrls.length) !== Boolean(turnSharedSecret)) throw new Error('CLASSYAR_TURN_URLS and CLASSYAR_TURN_SECRET must be configured together');

db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS roles (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#e0e0e6',
    can_manage INTEGER NOT NULL DEFAULT 0,
    can_admin INTEGER NOT NULL DEFAULT 0,
    system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active',
    owner_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(owner_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS class_users (
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    PRIMARY KEY(class_id, user_id),
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS class_role_overrides (
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    granted_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(class_id,user_id),
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS class_permissions (
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    permission TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    granted_by INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(class_id,user_id,permission),
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS room_bans (
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    until_epoch INTEGER NOT NULL,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(class_id,user_id),
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    private_to INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    left_at TEXT,
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS whiteboard_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
    storage_name TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS class_presentations (
    class_id INTEGER PRIMARY KEY,
    file_id INTEGER NOT NULL,
    updated_by INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE,
    FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE CASCADE
  );
`);

if (!db.prepare('PRAGMA table_info(files)').all().some((column) => column.name === 'storage_name')) {
  db.exec('ALTER TABLE files ADD COLUMN storage_name TEXT');
}
if (!db.prepare('PRAGMA table_info(classes)').all().some((column) => column.name === 'chat_mode')) {
  db.exec("ALTER TABLE classes ADD COLUMN chat_mode TEXT NOT NULL DEFAULT 'open'");
}
if (!db.prepare('PRAGMA table_info(classes)').all().some((column) => column.name === 'panels_forced_closed')) {
  db.exec('ALTER TABLE classes ADD COLUMN panels_forced_closed INTEGER NOT NULL DEFAULT 0');
}

const defaultRoles = [
  ['user', 'کاربر عادی', '#e0e0e6', 0, 0],
  ['presenter', 'ارائه‌دهندهٔ موقت', '#7cfc00', 0, 0],
  ['teacher', 'مدرس', '#3ba2ff', 1, 0],
  ['operator', 'اپراتور', '#1e90ff', 1, 1]
];
if (db.prepare('SELECT COUNT(*) AS count FROM roles').get().count === 0) {
  const insertRole = db.prepare('INSERT INTO roles (key,label,color,can_manage,can_admin,system) VALUES ($key,$label,$color,$can_manage,$can_admin,1)');
  for (const [key, label, color, canManage, canAdmin] of defaultRoles) insertRole.run({ $key: key, $label: label, $color: color, $can_manage: canManage, $can_admin: canAdmin });
}
db.prepare("UPDATE roles SET can_manage=1,can_admin=1 WHERE key='operator'").run();
// older databases had a CHECK constraint on users.role that blocked custom roles
{
  const tableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get()?.sql || '';
  if (/CHECK\s*\(\s*role\s+IN/i.test(tableSql)) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec(`CREATE TABLE users_migrated (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      db.exec('INSERT INTO users_migrated (id,username,password_hash,display_name,role,active,created_at) SELECT id,username,password_hash,display_name,role,active,created_at FROM users');
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_migrated RENAME TO users');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }
}

db.prepare("UPDATE users SET role='operator' WHERE role='school_admin'").run();
db.prepare("UPDATE class_users SET role='operator' WHERE role='school_admin'").run();
db.prepare("UPDATE users SET role='user' WHERE role='presenter' AND username<>'presenter'").run();
db.prepare("UPDATE class_users SET role='user' WHERE role='presenter' AND user_id NOT IN (SELECT id FROM users WHERE username='presenter')").run();
db.prepare("DELETE FROM roles WHERE key='school_admin'").run();

function hash(value) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(String(value), salt, 64).toString('hex')}`;
}

function verifyPassword(value, stored) {
  if (stored?.startsWith('scrypt$')) {
    const [, saltHex, digestHex] = stored.split('$');
    try {
      const expected = Buffer.from(digestHex, 'hex');
      const actual = scryptSync(String(value), Buffer.from(saltHex, 'hex'), expected.length);
      return expected.length === actual.length && timingSafeEqual(expected, actual);
    } catch { return false; }
  }
  const legacy = Buffer.from(createHash('sha256').update(String(value)).digest('hex'), 'hex');
  const expected = Buffer.from(String(stored || ''), 'hex');
  return expected.length === legacy.length && timingSafeEqual(expected, legacy);
}

function seed() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (process.env.NODE_ENV === 'production') {
    const demoNames = ['admin', 'teacher', 'operator', 'presenter', 'student'];
    if (count > 0) {
      const placeholders = demoNames.map(() => '?').join(',');
      const demoAccounts = db.prepare(`SELECT username,password_hash FROM users WHERE username IN (${placeholders})`).all(...demoNames);
      if (demoAccounts.some((account) => verifyPassword('classyar', account.password_hash))) {
        throw new Error('حساب نمایشی با گذرواژهٔ پیش‌فرض در پایگاه داده وجود دارد؛ پیش از اجرای production گذرواژهٔ آن را عوض کنید.');
      }
      return;
    }
    const username = String(process.env.CLASSYAR_ADMIN_USERNAME || '').trim();
    const password = String(process.env.CLASSYAR_ADMIN_PASSWORD || '');
    if (!username || password.length < 12) throw new Error('برای اجرای production، CLASSYAR_ADMIN_USERNAME و CLASSYAR_ADMIN_PASSWORD با حداقل ۱۲ نویسه تنظیم شوند.');
    db.prepare('INSERT INTO users (username,password_hash,display_name,role) VALUES ($username,$password_hash,$display_name,$role)').run({ $username: username, $password_hash: hash(password), $display_name: 'اپراتور', $role: 'operator' });
    return;
  }
  const demoUsers = [
    ['admin', 'classyar', 'اپراتور', 'operator'],
    ['teacher', 'classyar', 'مدرس نمونه', 'teacher'],
    ['operator', 'classyar', 'اپراتور کلاس', 'operator'],
    ['presenter', 'classyar', 'ارائه‌دهنده', 'presenter'],
    ['student', 'classyar', 'کاربر عادی', 'user']
  ];
  const findUser = db.prepare('SELECT id,role,password_hash FROM users WHERE username=$username');
  const insertUser = db.prepare('INSERT INTO users (username,password_hash,display_name,role) VALUES ($username,$password_hash,$display_name,$role)');
  db.exec('BEGIN');
  try {
    for (const [username, password, , role] of demoUsers) {
      const existing = findUser.get({ $username: username });
      if (existing && (existing.role !== role || !verifyPassword(password, existing.password_hash))) {
        throw new Error(`حساب ${username} از قبل با اطلاعات دیگری وجود دارد؛ حساب موجود تغییر نکرد.`);
      }
    }
    for (const [username, password, displayName, role] of demoUsers) {
      if (!findUser.get({ $username: username })) {
        insertUser.run({ $username: username, $password_hash: hash(password), $display_name: displayName, $role: role });
      }
    }
    if (count === 0) {
      const admin = db.prepare('SELECT id FROM users WHERE username=$username').get({ $username: 'admin' });
      db.prepare('INSERT INTO classes (title,slug,owner_id) VALUES ($title,$slug,$owner_id)').run({ $title: 'کلاس نمونه ۷۰۳', $slug: 'sample-703', $owner_id: admin.id });
      const room = db.prepare('SELECT id FROM classes WHERE slug=$slug').get({ $slug: 'sample-703' });
      const allUsers = db.prepare('SELECT id,role FROM users').all();
      const addMember = db.prepare('INSERT OR IGNORE INTO class_users (class_id,user_id,role) VALUES ($class_id,$user_id,$role)');
      for (const user of allUsers) addMember.run({ $class_id: room.id, $user_id: user.id, $role: user.role });
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
seed();

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie || '').split(';').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const index = entry.indexOf('=');
    return [entry.slice(0, index), decodeURIComponent(entry.slice(index + 1))];
  }));
}

function currentUser(request) {
  const token = parseCookies(request).classyar_session;
  const userId = token ? sessions.get(token) : null;
  if (!userId) return null;
  return db.prepare('SELECT id,username,display_name,role,active FROM users WHERE id=$id').get({ $id: userId }) || null;
}

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message });
}

async function body(request) {
  const buffer = await rawBody(request, 1024 * 1024);
  if (!buffer.length) return {};
  try { return JSON.parse(buffer.toString('utf8')); }
  catch { throw Object.assign(new Error('درخواست JSON معتبر نیست'), { status: 400 }); }
}

async function rawBody(request, maxBytes = 16 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('حجم فایل بیش از حد مجاز است'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function roleOf(user) {
  const key = user?.role ?? 'user';
  return db.prepare('SELECT key,label,color,can_manage,can_admin,system FROM roles WHERE key=$key').get({ $key: key })
    || { key, label: key, color: '#e0e0e6', can_manage: 0, can_admin: 0, system: 0 };
}

function canManage(user) {
  return Boolean(roleOf(user).can_manage);
}

function canAdmin(user) {
  return Boolean(roleOf(user).can_admin);
}

function roomRole(user, classId) {
  const override = db.prepare('SELECT role FROM class_role_overrides WHERE class_id=$class_id AND user_id=$user_id').get({ $class_id: classId, $user_id: user.id });
  return roleOf(override ? { ...user, role: override.role } : user);
}

function canManageInClass(user, classId) {
  return Boolean(roomRole(user, classId).can_manage);
}

function canPresentInClass(user, classId) {
  const role = roomRole(user, classId);
  return Boolean(role.can_manage) || ['presenter', 'teacher', 'operator'].includes(role.key);
}

function isMember(classId, userId) {
  return Boolean(db.prepare('SELECT 1 AS ok FROM class_users WHERE class_id=$class_id AND user_id=$user_id').get({ $class_id: classId, $user_id: userId }));
}

function canAccessClass(user, classId) {
  const room = db.prepare('SELECT status FROM classes WHERE id=$id').get({ $id: classId });
  if (!room || room.status !== 'active') return false;
  const ban = db.prepare('SELECT until_epoch FROM room_bans WHERE class_id=$class_id AND user_id=$user_id').get({ $class_id: classId, $user_id: user.id });
  if (ban && Number(ban.until_epoch) > Math.floor(Date.now() / 1000)) return false;
  if (ban) db.prepare('DELETE FROM room_bans WHERE class_id=$class_id AND user_id=$user_id').run({ $class_id: classId, $user_id: user.id });
  return canAdmin(user) || isMember(classId, user.id);
}

function publish(classId, event, payload) {
  const clients = streams.get(String(classId)) || [];
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  const recipients = payload.toId ? clients.filter((client) => client.userId === payload.toId) : clients;
  for (const client of recipients) client.response.write(data);
}

function classData(classId, user) {
  const room = db.prepare('SELECT c.id,c.title,c.slug,c.status,c.chat_mode,c.panels_forced_closed,c.created_at,u.display_name AS owner_name FROM classes c JOIN users u ON u.id=c.owner_id WHERE c.id=$id').get({ $id: classId });
  if (!room) return null;
  const members = db.prepare(`SELECT u.id,u.username,u.display_name,COALESCE(o.role,cu.role) AS role,u.active FROM class_users cu JOIN users u ON u.id=cu.user_id LEFT JOIN class_role_overrides o ON o.class_id=cu.class_id AND o.user_id=cu.user_id WHERE cu.class_id=$class_id ORDER BY CASE WHEN u.id=$me THEN 0 ELSE 1 END, u.display_name`).all({ $class_id: classId, $me: user.id });
  const messages = db.prepare(`SELECT m.id,m.user_id,m.private_to,m.text,m.created_at,u.display_name,u.role FROM messages m JOIN users u ON u.id=m.user_id WHERE m.class_id=$class_id AND (m.private_to IS NULL OR m.user_id=$me OR m.private_to=$me) ORDER BY m.id DESC LIMIT 100`).all({ $class_id: classId, $me: user.id }).reverse();
  const files = db.prepare('SELECT id,name,size,mime_type,created_at FROM files WHERE class_id=$class_id ORDER BY id DESC').all({ $class_id: classId });
  const whiteboardEvents = db.prepare('SELECT id,event_type AS type,payload,user_id AS userId FROM whiteboard_events WHERE class_id=$class_id ORDER BY id').all({ $class_id: classId }).map((event) => ({ ...event, payload: JSON.parse(event.payload) }));
  const attendance = db.prepare(`SELECT a.id,a.joined_at,a.left_at,u.id AS user_id,u.display_name,u.role FROM attendance a JOIN users u ON u.id=a.user_id WHERE a.class_id=$class_id ORDER BY a.id DESC LIMIT 100`).all({ $class_id: classId });
  const permissions = db.prepare('SELECT permission,status FROM class_permissions WHERE class_id=$class_id AND user_id=$user_id').all({ $class_id: classId, $user_id: user.id });
  const allPermissions = db.prepare('SELECT user_id,permission,status FROM class_permissions WHERE class_id=$class_id').all({ $class_id: classId });
  const permissionMap = new Map();
  for (const item of allPermissions) {
    const key = String(item.user_id);
    if (!permissionMap.has(key)) permissionMap.set(key, {});
    permissionMap.get(key)[item.permission] = item.status;
  }
  const liveMediaStates = mediaStates.get(String(classId)) || new Map();
  for (const member of members) {
    member.permissions = permissionMap.get(String(member.id)) || {};
    member.mediaState = liveMediaStates.get(Number(member.id)) || { micOn: false, cameraOn: false, screenOn: false, speaking: false };
  }
  const presentation = db.prepare('SELECT f.id,f.name,f.size,f.mime_type FROM class_presentations p JOIN files f ON f.id=p.file_id WHERE p.class_id=$class_id').get({ $class_id: classId }) || null;
  const activeUser = members.find((member) => Number(member.id) === Number(user.id));
  return { room, members, messages, files, attendance, whiteboardEvents, permissions, presentation, me: { ...user, role: activeUser?.role || user.role } };
}

/* ---------- user import: xlsx / csv / pdf ---------- */

const DIGIT_FA = '۰۱۲۳۴۵۶۷۸۹';
const DIGIT_AR = '٠١٢٣٤٥٦٧٨٩';

function normalizeDigits(value) {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (d) => String(DIGIT_FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(DIGIT_AR.indexOf(d)));
}

function cleanCell(value) {
  return normalizeDigits(value).replace(/[‎‏]/g, '').trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function cleanId(value) {
  let id = cleanCell(value).replace(/[\s‌]+/g, '');
  if (/^\d{1,9}$/.test(id)) id = id.padStart(10, '0');
  return id;
}

function xmlDecode(text) {
  return String(text).replace(/&#x([0-9a-fA-F]+);/g, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delimiter = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function readZipEntries(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('فایل xlsx معتبر نیست');
  const count = buffer.readUInt16LE(eocd + 10);
  let pointer = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (pointer + 46 > buffer.length || buffer.readUInt32LE(pointer) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(pointer + 10);
    const compSize = buffer.readUInt32LE(pointer + 20);
    const nameLen = buffer.readUInt16LE(pointer + 28);
    const extraLen = buffer.readUInt16LE(pointer + 30);
    const commentLen = buffer.readUInt16LE(pointer + 32);
    const localOffset = buffer.readUInt32LE(pointer + 42);
    const name = buffer.toString('utf8', pointer + 46, pointer + 46 + nameLen);
    pointer += 46 + nameLen + extraLen + commentLen;
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lNameLen = buffer.readUInt16LE(localOffset + 26);
    const lExtraLen = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    entries.set(name, { method, raw: buffer.subarray(start, start + compSize) });
  }
  return entries;
}

function zipText(entries, name) {
  const entry = entries.get(name);
  if (!entry) return null;
  if (entry.method === 0) return entry.raw.toString('utf8');
  if (entry.method === 8) return inflateRawSync(entry.raw).toString('utf8');
  throw new Error('روش فشرده‌سازی فایل xlsx پشتیبانی نمی‌شود');
}

function parseXlsx(buffer) {
  const entries = readZipEntries(buffer);
  const sharedXml = zipText(entries, 'xl/sharedStrings.xml') || '';
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlDecode([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const sheetNames = [...entries.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  if (!sheetNames.length) throw new Error('کاربرگ در فایل xlsx پیدا نشد');
  const xml = zipText(entries, sheetNames[0]);
  const rows = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)\/>|<c\b([^>]*?)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1] || cellMatch[2] || '';
      const inner = cellMatch[3] || '';
      const ref = (attrs.match(/\br="([A-Z]+)\d+"/) || [])[1] || '';
      let col = 0;
      for (const ch of ref) col = col * 26 + (ch.charCodeAt(0) - 64);
      const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || 'n';
      let value = '';
      if (type === 's') {
        const v = (inner.match(/<v>([^<]*)<\/v>/) || [])[1];
        value = shared[Number(v)] ?? '';
      } else if (type === 'inlineStr') {
        value = xmlDecode([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
      } else {
        value = xmlDecode((inner.match(/<v>([^<]*)<\/v>/) || [])[1] || '');
      }
      cells[Math.max(0, col - 1)] = value;
    }
    rows.push(Array.from(cells, (c) => c ?? ''));
  }
  return rows;
}

function pdfCmapCode(code, cmap) {
  if (cmap.has(code)) return cmap.get(code);
  if (code >= 32 && code < 127) return String.fromCharCode(code);
  return '';
}

function pdfHexToText(hex, cmap) {
  const clean = hex.replace(/\s+/g, '');
  let out = '';
  if (clean.length % 4 === 0) {
    for (let i = 0; i < clean.length; i += 4) out += pdfCmapCode(parseInt(clean.slice(i, i + 4), 16), cmap);
  } else {
    for (let i = 0; i < clean.length; i += 2) out += pdfCmapCode(parseInt(clean.slice(i, i + 2), 16), cmap);
  }
  return out;
}

function pdfLiteralToText(text, cmap) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '\\') { bytes.push(ch.charCodeAt(0) & 255); continue; }
    const next = text[++i];
    if (next === undefined) break;
    if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next >= '0' && next <= '7') {
      let oct = next;
      while (oct.length < 3 && text[i + 1] >= '0' && text[i + 1] <= '7') oct += text[++i];
      bytes.push(parseInt(oct, 8) & 255);
    } else bytes.push(next.charCodeAt(0) & 255);
  }
  return bytes.map((code) => pdfCmapCode(code, cmap)).join('');
}

function parsePdfRows(buffer) {
  const streams = [];
  let pos = 0;
  while (true) {
    const idx = buffer.indexOf('stream', pos);
    if (idx < 0) break;
    let start = idx + 6;
    if (buffer[start] === 0x0d) start++;
    if (buffer[start] === 0x0a) start++;
    const end = buffer.indexOf('endstream', start);
    if (end < 0) break;
    pos = end + 9;
    const chunk = buffer.subarray(start, end);
    let text;
    try { text = inflateSync(chunk).toString('latin1'); } catch { text = chunk.toString('latin1'); }
    streams.push(text);
  }
  const cmap = new Map();
  const hexToUnicode = (hex) => {
    if (hex.length <= 4) return String.fromCharCode(parseInt(hex, 16));
    let out = '';
    for (let i = 0; i + 4 <= hex.length; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    return out;
  };
  for (const stream of streams) {
    for (const block of stream.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) cmap.set(parseInt(pair[1], 16), hexToUnicode(pair[2]));
    }
    for (const block of stream.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const range of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const lo = parseInt(range[1], 16);
        const hi = parseInt(range[2], 16);
        const dst = parseInt(range[3], 16);
        for (let code = lo; code <= hi && code - lo < 65536; code++) cmap.set(code, String.fromCharCode(dst + (code - lo)));
      }
    }
  }
  const tokenRe = /\[((?:[^\[\]\\]|\\.)*)\]\s*TJ|\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*(?:Tj|'|")|(T\*|Td|TD|ET)/g;
  let lines = [];
  for (const stream of streams) {
    if (!stream.includes('BT') || !/(Tj|TJ)/.test(stream)) continue;
    let out = '';
    for (const token of stream.matchAll(tokenRe)) {
      if (token[1] !== undefined) {
        for (const part of token[1].matchAll(/\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>/g)) {
          out += part[1] !== undefined ? pdfLiteralToText(part[1], cmap) : pdfHexToText(part[2], cmap);
        }
      } else if (token[2] !== undefined) out += pdfLiteralToText(token[2], cmap);
      else if (token[3] !== undefined) out += pdfHexToText(token[3], cmap);
      else out += '\n';
    }
    lines.push(...out.split(/\n+/));
  }
  const rows = [['usr', 'pas']];
  for (const line of lines) {
    const numbers = (normalizeDigits(line).match(/\d{6,}/g) || []);
    if (numbers.length >= 2) rows.push([numbers[0], numbers[1]]);
    else if (numbers.length === 1) rows.push([numbers[0], numbers[0]]);
  }
  return rows;
}

const importAliases = {
  usr: ['usr', 'user', 'username', 'user name', 'national id', 'national_id', 'nationalcode', 'نام کاربری', 'نام‌کاربری', 'یوزر', 'کد ملی', 'کد‌ملی', 'کدملی', 'شماره ملی'],
  pas: ['pas', 'pass', 'password', 'passwd', 'pwd', 'رمز', 'رمز عبور', 'رمز‌عبور', 'گذرواژه', 'گذر واژه', 'پسورد', 'کلمه عبور', 'کلمه‌عبور'],
  name: ['name', 'fullname', 'full name', 'display', 'displayname', 'display_name', 'nickname', 'نام', 'نام نمایشی', 'نام کامل', 'نام و نام خانوادگی', 'نام‌ونام‌خانوادگی', 'نام خانوادگی'],
  className: ['class', 'classname', 'class name', 'room', 'کلاس', 'نام کلاس', 'کلاس درس', 'اتاق']
};

function importKey(cell) {
  return cleanCell(cell).toLowerCase().replace(/\s+/g, ' ').trim();
}

function extractUserRows(table) {
  const rows = [];
  if (!Array.isArray(table) || !table.length) return rows;
  let headerIndex = -1;
  let map = null;
  for (let r = 0; r < Math.min(table.length, 6); r++) {
    const cells = table[r].map(importKey);
    const found = {};
    for (const [field, aliases] of Object.entries(importAliases)) {
      const index = cells.findIndex((c) => aliases.includes(c));
      if (index >= 0) found[field] = index;
    }
    if (found.usr !== undefined && found.pas !== undefined) {
      headerIndex = r;
      map = found;
      break;
    }
  }
  if (!map) {
    const firstRow = (table[0] || []).map(cleanCell).filter(Boolean);
    const looksLikeData = firstRow.length > 0 && firstRow.every((c) => /^[0-9\s-]+$/.test(c));
    if (!looksLikeData) return rows;
    map = { usr: 0, pas: 1, name: 2, className: 3 };
  }
  const start = headerIndex >= 0 ? headerIndex + 1 : 0;
  for (let r = start; r < table.length; r++) {
    const raw = table[r] || [];
    const usr = cleanId(raw[map.usr]);
    const pas = raw[map.pas] !== undefined && raw[map.pas] !== '' ? cleanId(raw[map.pas]) : usr;
    const name = map.name !== undefined ? cleanCell(raw[map.name]) : '';
    const className = map.className !== undefined ? cleanCell(raw[map.className]) : '';
    if (!usr && !pas && !name && !className) continue;
    rows.push({ line: r + 1, usr, pas, name, className });
  }
  return rows;
}

async function handleImport(request, response, user, url) {
  if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
  let fileName = 'users.xlsx';
  try { fileName = decodeURIComponent(request.headers['x-file-name'] || 'users.xlsx'); } catch {}
  const selectedClassId = Number(url.searchParams.get('classId')) || null;
  if (selectedClassId && !db.prepare('SELECT 1 AS x FROM classes WHERE id=$id').get({ $id: selectedClassId })) {
    return sendError(response, 400, 'کلاس انتخاب‌شده پیدا نشد');
  }
  const buffer = await rawBody(request);
  if (!buffer.length) return sendError(response, 400, 'فایل خالی است');
  let table;
  try {
    if (/\.xlsx$/i.test(fileName)) table = parseXlsx(buffer);
    else if (/\.(csv|txt)$/i.test(fileName)) table = parseCsv(buffer.toString('utf8'));
    else if (/\.pdf$/i.test(fileName)) table = parsePdfRows(buffer);
    else return sendError(response, 400, 'فرمت فایل پشتیبانی نمی‌شود؛ از xlsx، csv یا pdf استفاده کنید');
  } catch (error) {
    return sendError(response, 400, `خواندن فایل ناموفق بود: ${error.message}`);
  }
  const rows = extractUserRows(table);
  if (!rows.length) return sendError(response, 400, 'ردیفی در فایل پیدا نشد؛ ستون‌های usr و pas لازم است');

  const findUser = db.prepare('SELECT id,display_name,role FROM users WHERE username=$username');
  const insertUser = db.prepare('INSERT INTO users (username,password_hash,display_name,role) VALUES ($username,$password_hash,$display_name,$role)');
  const updateName = db.prepare('UPDATE users SET display_name=$display_name WHERE id=$id');
  const addMember = db.prepare('INSERT OR IGNORE INTO class_users (class_id,user_id,role) VALUES ($class_id,$user_id,$role)');
  const findClass = db.prepare('SELECT id FROM classes WHERE lower(title)=lower($title) OR slug=$slug LIMIT 1');
  const createClass = db.prepare('INSERT INTO classes (title,slug,owner_id) VALUES ($title,$slug,$owner_id)');
  const classCache = new Map();
  const result = { ok: true, created: 0, updated: 0, assigned: 0, errors: [], classes: [] };

  function resolveClass(className) {
    if (!className) return selectedClassId;
    const cacheKey = className.toLowerCase();
    if (classCache.has(cacheKey)) return classCache.get(cacheKey);
    let id = findClass.get({ $title: className, $slug: className })?.id;
    if (!id) {
      const slugBase = className.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const slug = `${slugBase || 'class'}-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
      const created = createClass.run({ $title: className, $slug: slug, $owner_id: user.id });
      id = Number(created.lastInsertRowid);
      addMember.run({ $class_id: id, $user_id: user.id, $role: user.role });
      result.classes.push(className);
    }
    classCache.set(cacheKey, id);
    return id;
  }

  for (const row of rows) {
    if (!row.usr || !row.pas) {
      if (result.errors.length < 100) result.errors.push({ line: row.line, message: 'نام کاربری یا گذرواژه خالی است' });
      continue;
    }
    let classId = selectedClassId;
    if (row.className) classId = resolveClass(row.className);
    const existing = findUser.get({ $username: row.usr });
    let userId;
    let role = 'user';
    if (existing) {
      if (row.name && row.name !== existing.display_name) {
        updateName.run({ $display_name: row.name, $id: existing.id });
        result.updated++;
      }
      userId = existing.id;
      role = existing.role;
    } else {
      const created = insertUser.run({ $username: row.usr, $password_hash: hash(row.pas), $display_name: row.name || row.usr, $role: 'user' });
      userId = Number(created.lastInsertRowid);
      result.created++;
    }
    if (classId) {
      const added = addMember.run({ $class_id: classId, $user_id: userId, $role: role });
      if (added.changes) result.assigned++;
    }
  }
  return sendJson(response, 200, result);
}

/* ---------- API ---------- */

async function api(request, response, url) {
  const user = currentUser(request);
  if (request.method === 'GET' && url.pathname === '/api/ice-servers') {
    if (!user) return sendError(response, 401, 'برای دریافت تنظیمات ارتباط رسانه‌ای وارد شوید');
    const iceConfig = [...configuredIceServers];
    if (turnUrls.length && turnSharedSecret) {
      const username = `${Math.floor(Date.now() / 1000) + 3600}:${user.id}`;
      const credential = createHmac('sha1', turnSharedSecret).update(username).digest('base64');
      iceConfig.push({ urls: turnUrls, username, credential });
    }
    return sendJson(response, 200, { iceServers: iceConfig });
  }
  if (request.method === 'POST' && url.pathname === '/wp-sso') {
    const secret = process.env.CLASSYAR_BRIDGE_SECRET || '';
    if (secret.length < 32) return sendError(response, 503, 'اتصال وردپرس پیکربندی نشده است');
    const submitted = await rawBody(request, 8192);
    const fields = new URLSearchParams(submitted.toString('utf8'));
    const token = String(fields.get('token') || '');
    const [encoded, signature, extra] = token.split('.');
    if (!encoded || !signature || extra) return sendError(response, 401, 'درخواست ورود معتبر نیست');
    const expected = createHmac('sha256', secret).update(encoded).digest();
    let supplied;
    try { supplied = Buffer.from(signature, 'base64url'); } catch { return sendError(response, 401, 'درخواست ورود معتبر نیست'); }
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return sendError(response, 401, 'درخواست ورود معتبر نیست');
    let claims;
    try { claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')); } catch { return sendError(response, 401, 'درخواست ورود معتبر نیست'); }
    const roles = new Set(['user', 'presenter', 'teacher', 'operator']);
    let returnUrl;
    try {
      const candidate = new URL(String(claims.returnUrl || ''));
      if (!['http:', 'https:'].includes(candidate.protocol)) throw new Error('invalid');
      returnUrl = candidate.toString();
    } catch { return sendError(response, 401, 'نشانی بازگشت معتبر نیست'); }
    if (!Number.isInteger(claims.wpUserId) || claims.wpUserId < 1 || !Number.isInteger(claims.exp) || claims.exp < Math.floor(Date.now() / 1000) || claims.exp > Math.floor(Date.now() / 1000) + 120 || !roles.has(claims.role) || !/^[a-zA-Z0-9_-]{1,100}$/.test(String(claims.classSlug || '')) || !String(claims.displayName || '').trim()) return sendError(response, 401, 'درخواست ورود منقضی یا ناقص است');
    const username = `wp_${claims.wpUserId}`;
    let account = db.prepare('SELECT id FROM users WHERE username=$username').get({ $username: username });
    if (account) {
      db.prepare('UPDATE users SET display_name=$display_name,role=$role,active=1 WHERE id=$id').run({ $display_name: String(claims.displayName).slice(0, 120), $role: claims.role, $id: account.id });
    } else {
      const created = db.prepare('INSERT INTO users (username,password_hash,display_name,role) VALUES ($username,$password_hash,$display_name,$role)').run({ $username: username, $password_hash: hash(randomBytes(32).toString('hex')), $display_name: String(claims.displayName).slice(0, 120), $role: claims.role });
      account = { id: Number(created.lastInsertRowid) };
    }
    let room = db.prepare('SELECT id FROM classes WHERE slug=$slug').get({ $slug: claims.classSlug });
    if (room) {
      const existingRoom = db.prepare('SELECT status FROM classes WHERE id=$id').get({ $id: room.id });
      if (existingRoom.status === 'closed') {
        if (!['teacher', 'operator'].includes(claims.role)) return sendError(response, 409, 'این کلاس پایان یافته است؛ برای شروع دوباره با مدرس تماس بگیرید');
        db.prepare("UPDATE classes SET title=$title,status='active' WHERE id=$id").run({ $title: String(claims.classTitle || claims.classSlug).slice(0, 160), $id: room.id });
        db.prepare('DELETE FROM class_role_overrides WHERE class_id=$class_id').run({ $class_id: room.id });
        db.prepare('DELETE FROM class_permissions WHERE class_id=$class_id').run({ $class_id: room.id });
        db.prepare('DELETE FROM room_bans WHERE class_id=$class_id').run({ $class_id: room.id });
      } else db.prepare('UPDATE classes SET title=$title WHERE id=$id').run({ $title: String(claims.classTitle || claims.classSlug).slice(0, 160), $id: room.id });
    } else {
      const created = db.prepare('INSERT INTO classes (title,slug,owner_id) VALUES ($title,$slug,$owner_id)').run({ $title: String(claims.classTitle || claims.classSlug).slice(0, 160), $slug: claims.classSlug, $owner_id: account.id });
      room = { id: Number(created.lastInsertRowid) };
    }
    db.prepare('INSERT INTO class_users (class_id,user_id,role) VALUES ($class_id,$user_id,$role) ON CONFLICT(class_id,user_id) DO UPDATE SET role=excluded.role').run({ $class_id: room.id, $user_id: account.id, $role: claims.role });
    const sessionToken = randomBytes(24).toString('hex');
    sessions.set(sessionToken, account.id);
    sessionReturnUrls.set(sessionToken, returnUrl);
    const roomBase = request.url.startsWith('/classyar-room/') ? '/classyar-room/' : '/';
    response.writeHead(303, { 'Location': `${roomBase}?room=${encodeURIComponent(claims.classSlug)}`, 'Cache-Control': 'no-store', 'Set-Cookie': `classyar_session=${sessionToken}; HttpOnly; SameSite=Lax; Path=/${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` });
    return response.end();
  }
  if (request.method === 'POST' && url.pathname === '/api/auth/login') {
    if (process.env.CLASSYAR_WP_ONLY === '1') return sendError(response, 404, 'ورود از پیشخوان وردپرس انجام می‌شود');
    const input = await body(request);
    const username = normalizeDigits(input.username || '').trim();
    const password = normalizeDigits(input.password || '');
    const candidates = [username, username.replace(/^0+(?=\d{10}$)/, '')].filter((v, i, a) => v && a.indexOf(v) === i);
    let found = null;
    for (const candidate of candidates) {
      const account = db.prepare('SELECT id,username,display_name,role,active,password_hash FROM users WHERE username=$username').get({ $username: candidate });
      if (account && verifyPassword(password, account.password_hash)) { found = account; break; }
    }
    if (!found || !found.active) return sendError(response, 401, 'نام کاربری یا گذرواژه نادرست است');
    if (!found.password_hash.startsWith('scrypt$')) {
      db.prepare('UPDATE users SET password_hash=$password_hash WHERE id=$id').run({ $password_hash: hash(password), $id: found.id });
    }
    delete found.password_hash;
    const token = randomBytes(24).toString('hex');
    sessions.set(token, found.id);
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': `classyar_session=${token}; HttpOnly; SameSite=Lax; Path=/${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` });
    return response.end(JSON.stringify({ user: found }));
  }
  if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
    const token = parseCookies(request).classyar_session;
    if (token) { sessions.delete(token); sessionReturnUrls.delete(token); }
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': 'classyar_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax' });
    return response.end(JSON.stringify({ ok: true }));
  }
  if (request.method === 'GET' && url.pathname === '/api/config') return sendJson(response, 200, { demoAccounts: process.env.NODE_ENV !== 'production' && process.env.CLASSYAR_WP_ONLY !== '1', wpOnly: process.env.CLASSYAR_WP_ONLY === '1', wordpressUrl: process.env.CLASSYAR_WORDPRESS_URL || '' });
  if (request.method === 'GET' && url.pathname === '/api/me') return sendJson(response, 200, { user, returnUrl: sessionReturnUrls.get(parseCookies(request).classyar_session) || null });
  if (!user || !user.active) return sendError(response, 401, 'ورود لازم است');

  const fileMatch = url.pathname.match(/^\/api\/files\/(\d+)$/);
  if (fileMatch && request.method === 'GET') {
    const file = db.prepare('SELECT id,class_id,name,mime_type,storage_name FROM files WHERE id=$id').get({ $id: Number(fileMatch[1]) });
    if (!file) return sendError(response, 404, 'فایل پیدا نشد');
    if (!canAccessClass(user, file.class_id)) return sendError(response, 403, 'شما عضو این کلاس نیستید');
    if (!file.storage_name) return sendError(response, 410, 'این فایل پیش از فعال‌شدن بارگذاری واقعی ثبت شده و در دسترس نیست');
    const content = await readFile(join(uploadDir, file.storage_name));
    const safeMime = /^[\w.+-]+\/[\w.+-]+$/.test(file.mime_type) ? file.mime_type : 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': safeMime, 'Content-Length': content.length, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    return response.end(content);
  }

  if (request.method === 'GET' && url.pathname === '/api/roles') {
    const roles = db.prepare('SELECT key,label,color,can_manage,can_admin,system FROM roles ORDER BY rowid').all();
    return sendJson(response, 200, { roles });
  }
  if (request.method === 'POST' && url.pathname === '/api/roles') {
    if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
    const input = await body(request);
    const label = String(input.label || '').trim();
    if (!label) return sendError(response, 400, 'نام نقش لازم است');
    if (db.prepare('SELECT 1 AS x FROM roles WHERE label=$label').get({ $label: label })) return sendError(response, 409, 'این نقش از قبل وجود دارد');
    let key = String(input.key || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (!key) key = `role_${Date.now().toString(36)}`;
    if (db.prepare('SELECT 1 AS x FROM roles WHERE key=$key').get({ $key: key })) key = `${key}_${Date.now().toString(36).slice(-4)}`;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(input.color || '')) ? input.color : '#e0e0e6';
    db.prepare('INSERT INTO roles (key,label,color,can_manage,can_admin,system) VALUES ($key,$label,$color,$can_manage,$can_admin,0)').run({
      $key: key, $label: label, $color: color, $can_manage: input.canManage ? 1 : 0, $can_admin: input.canAdmin ? 1 : 0
    });
    return sendJson(response, 201, db.prepare('SELECT key,label,color,can_manage,can_admin,system FROM roles WHERE key=$key').get({ $key: key }));
  }
  const roleMatch = url.pathname.match(/^\/api\/roles\/([\w-]+)$/);
  if (roleMatch) {
    const key = roleMatch[1];
    const role = db.prepare('SELECT key,label,color,can_manage,can_admin,system FROM roles WHERE key=$key').get({ $key: key });
    if (!role) return sendError(response, 404, 'نقش پیدا نشد');
    if (request.method === 'PATCH' || request.method === 'PUT') {
      if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
      if (role.system) return sendError(response, 400, 'مجوزهای نقش‌های پیش‌فرض سامانه قابل تغییر نیست');
      const input = await body(request);
      const label = input.label !== undefined ? String(input.label).trim() : role.label;
      if (!label) return sendError(response, 400, 'نام نقش لازم است');
      const duplicate = db.prepare('SELECT 1 AS x FROM roles WHERE label=$label AND key<>$key').get({ $label: label, $key: key });
      if (duplicate) return sendError(response, 409, 'این نقش از قبل وجود دارد');
      const color = input.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(input.color)) ? input.color : role.color;
      const canManageFlag = input.canManage !== undefined ? (input.canManage ? 1 : 0) : role.can_manage;
      const canAdminFlag = input.canAdmin !== undefined ? (input.canAdmin ? 1 : 0) : role.can_admin;
      db.prepare('UPDATE roles SET label=$label,color=$color,can_manage=$can_manage,can_admin=$can_admin WHERE key=$key').run({
        $label: label, $color: color, $can_manage: canManageFlag, $can_admin: canAdminFlag, $key: key
      });
      return sendJson(response, 200, db.prepare('SELECT key,label,color,can_manage,can_admin,system FROM roles WHERE key=$key').get({ $key: key }));
    }
    if (request.method === 'DELETE') {
      if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
      if (role.system) return sendError(response, 400, 'نقش پیش‌فرض سامانه قابل حذف نیست');
      db.prepare("UPDATE users SET role='user' WHERE role=$key").run({ $key: key });
      db.prepare("UPDATE class_users SET role='user' WHERE role=$key").run({ $key: key });
      db.prepare('DELETE FROM roles WHERE key=$key').run({ $key: key });
      return sendJson(response, 200, { ok: true });
    }
  }

  if (request.method === 'GET' && url.pathname === '/api/classes') {
    const rows = canAdmin(user)
      ? db.prepare(`SELECT c.id,c.title,c.slug,c.status,c.created_at,u.display_name AS owner_name,COUNT(cu.user_id) AS member_count FROM classes c JOIN users u ON u.id=c.owner_id LEFT JOIN class_users cu ON cu.class_id=c.id GROUP BY c.id ORDER BY c.id DESC`).all()
      : db.prepare(`SELECT c.id,c.title,c.slug,c.status,c.created_at,u.display_name AS owner_name,(SELECT COUNT(*) FROM class_users x WHERE x.class_id=c.id) AS member_count FROM classes c JOIN users u ON u.id=c.owner_id JOIN class_users me ON me.class_id=c.id AND me.user_id=$user_id ORDER BY c.id DESC`).all({ $user_id: user.id });
    return sendJson(response, 200, { classes: rows });
  }
  if (request.method === 'POST' && url.pathname === '/api/classes') {
    if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
    const input = await body(request);
    const title = String(input.title || '').trim();
    if (!title) return sendError(response, 400, 'عنوان کلاس لازم است');
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'class'}-${Date.now()}`;
    const result = db.prepare('INSERT INTO classes (title,slug,owner_id) VALUES ($title,$slug,$owner_id)').run({ $title: title, $slug: slug, $owner_id: user.id });
    db.prepare('INSERT INTO class_users (class_id,user_id,role) VALUES ($class_id,$user_id,$role)').run({ $class_id: result.lastInsertRowid, $user_id: user.id, $role: user.role });
    return sendJson(response, 201, { id: result.lastInsertRowid, title, slug });
  }
  if (request.method === 'GET' && url.pathname === '/api/users') {
    if (!canManage(user)) return sendError(response, 403, 'مجوز دسترسی ندارید');
    const users = db.prepare('SELECT id,username,display_name,role,active,created_at FROM users ORDER BY id DESC').all();
    return sendJson(response, 200, { users });
  }
  if (request.method === 'GET' && url.pathname === '/api/attendance') {
    if (!canManage(user)) return sendError(response, 403, 'مجوز دسترسی ندارید');
    const attendance = db.prepare(`SELECT a.id,a.class_id,c.title AS class_title,a.joined_at,a.left_at,u.id AS user_id,u.display_name,u.role FROM attendance a JOIN classes c ON c.id=a.class_id JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 500`).all();
    return sendJson(response, 200, { attendance });
  }
  if (request.method === 'POST' && url.pathname === '/api/users') {
    if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
    const input = await body(request);
    const username = normalizeDigits(String(input.username || '').trim());
    const displayName = String(input.displayName || username).trim();
    const requestedRole = String(input.role || 'user');
    const role = requestedRole !== 'presenter' && db.prepare('SELECT key FROM roles WHERE key=$key').get({ $key: requestedRole }) ? requestedRole : 'user';
    if (!username || !input.password) return sendError(response, 400, 'نام کاربری و گذرواژه لازم است');
    try {
      const result = db.prepare('INSERT INTO users (username,password_hash,display_name,role) VALUES ($username,$password_hash,$display_name,$role)').run({ $username: username, $password_hash: hash(normalizeDigits(String(input.password))), $display_name: displayName, $role: role });
      return sendJson(response, 201, { id: result.lastInsertRowid, username, display_name: displayName, role });
    } catch {
      return sendError(response, 409, 'این نام کاربری قبلاً ثبت شده است');
    }
  }
  const userMatch = url.pathname.match(/^\/api\/users\/(\d+)$/);
  if (userMatch && (request.method === 'PATCH' || request.method === 'PUT')) {
    if (!canAdmin(user)) return sendError(response, 403, 'فقط مدیر مدرسه مجاز است');
    const targetId = Number(userMatch[1]);
    const target = db.prepare('SELECT id,username,display_name,role,active,created_at FROM users WHERE id=$id').get({ $id: targetId });
    if (!target) return sendError(response, 404, 'کاربر پیدا نشد');
    const input = await body(request);
    const role = input.role !== undefined ? String(input.role) : target.role;
    if (role === 'presenter' || !db.prepare('SELECT 1 AS x FROM roles WHERE key=$key').get({ $key: role })) return sendError(response, 400, 'ارائه‌دهندگی فقط به‌صورت موقت درون کلاس اعطا می‌شود');
    const displayName = input.displayName !== undefined && String(input.displayName).trim() ? String(input.displayName).trim() : target.display_name;
    db.prepare('UPDATE users SET role=$role, display_name=$display_name WHERE id=$id').run({ $role: role, $display_name: displayName, $id: targetId });
    db.prepare('UPDATE class_users SET role=$role WHERE user_id=$id').run({ $role: role, $id: targetId });
    return sendJson(response, 200, db.prepare('SELECT id,username,display_name,role,active,created_at FROM users WHERE id=$id').get({ $id: targetId }));
  }
  if (request.method === 'POST' && url.pathname === '/api/import') return handleImport(request, response, user, url);

  const roomMatch = url.pathname.match(/^\/api\/room\/(\d+)(?:\/(.*))?$/);
  if (roomMatch) {
    const classId = Number(roomMatch[1]);
    const action = roomMatch[2] || '';
    const data = classData(classId, user);
    if (!data) return sendError(response, 404, 'کلاس پیدا نشد');
    if (!canAccessClass(user, classId)) return sendError(response, 403, 'شما عضو این کلاس نیستید');
    if (request.method === 'GET' && !action) return sendJson(response, 200, data);
    if (request.method === 'GET' && action === 'events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      response.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      const key = String(classId);
      if (!streams.has(key)) streams.set(key, []);
      const clients = streams.get(key);
      for (const client of clients) response.write(`event: presence\ndata: ${JSON.stringify({ userId: client.userId })}\n\n`);
      const newClient = { response, userId: user.id };
      clients.push(newClient);
      for (const [userId, mediaState] of mediaStates.get(key) || []) response.write(`event: media-state\ndata: ${JSON.stringify({ userId, ...mediaState })}\n\n`);
      publish(classId, 'presence', { userId: user.id });
      response.on('close', () => {
        const current = streams.get(key) || [];
        const list = current.filter((client) => client !== newClient);
        streams.set(key, list);
        if (!list.some((client) => client.userId === user.id)) {
          const states = mediaStates.get(key);
          if (states?.delete(user.id)) publish(classId, 'media-state', { userId: user.id, micOn: false, cameraOn: false, screenOn: false, speaking: false });
          publish(classId, 'offline', { userId: user.id });
        }
      });
      return;
    }
    if (request.method === 'POST' && action === 'presentation') {
      if (!canPresentInClass(user, classId)) return sendError(response, 403, 'مجوز نمایش محتوا ندارید');
      const input = await body(request);
      const fileId = input.fileId == null ? null : Number(input.fileId);
      if (fileId !== null && (!Number.isInteger(fileId) || !db.prepare('SELECT id FROM files WHERE id=$file_id AND class_id=$class_id').get({ $file_id: fileId, $class_id: classId }))) return sendError(response, 400, 'فایل این کلاس پیدا نشد');
      if (fileId === null) db.prepare('DELETE FROM class_presentations WHERE class_id=$class_id').run({ $class_id: classId });
      else db.prepare('INSERT INTO class_presentations (class_id,file_id,updated_by) VALUES ($class_id,$file_id,$updated_by) ON CONFLICT(class_id) DO UPDATE SET file_id=excluded.file_id,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP').run({ $class_id: classId, $file_id: fileId, $updated_by: user.id });
      const presentation = fileId ? db.prepare('SELECT id,name,size,mime_type FROM files WHERE id=$file_id').get({ $file_id: fileId }) : null;
      publish(classId, 'presentation', { file: presentation, updatedBy: user.id });
      return sendJson(response, 200, { presentation });
    }
    if (request.method === 'POST' && action === 'media-state') {
      const input = await body(request);
      const mediaState = { micOn: input.micOn === true, cameraOn: input.cameraOn === true, screenOn: input.screenOn === true, speaking: input.micOn === true && input.speaking === true };
      const granted = db.prepare('SELECT permission FROM class_permissions WHERE class_id=$class_id AND user_id=$user_id AND status=\'granted\'').all({ $class_id: classId, $user_id: user.id }).map((row) => row.permission);
      if (mediaState.micOn && !canPresentInClass(user, classId) && !granted.includes('mic')) return sendError(response, 403, 'مجوز میکروفون فعال نیست');
      if (mediaState.cameraOn && !canPresentInClass(user, classId) && !granted.includes('camera')) return sendError(response, 403, 'مجوز دوربین فعال نیست');
      if (mediaState.screenOn && !canPresentInClass(user, classId) && !granted.includes('screen')) return sendError(response, 403, 'مجوز اشتراک صفحه فعال نیست');
      const key = String(classId);
      if (!mediaStates.has(key)) mediaStates.set(key, new Map());
      const states = mediaStates.get(key);
      if (mediaState.micOn || mediaState.cameraOn || mediaState.screenOn) states.set(user.id, mediaState);
      else states.delete(user.id);
      publish(classId, 'media-state', { userId: user.id, ...mediaState });
      return sendJson(response, 200, { ok: true });
    }
    if (request.method === 'POST' && action === 'chat-mode') {
      if (!canManageInClass(user, classId)) return sendError(response, 403, 'فقط مدرس و اپراتور می‌توانند نوع گفتگو را تغییر دهند');
      const input = await body(request);
      const chatMode = String(input.mode || '');
      if (!['open', 'public', 'off'].includes(chatMode)) return sendError(response, 400, 'نوع گفتگو معتبر نیست');
      db.prepare('UPDATE classes SET chat_mode=$mode WHERE id=$id').run({ $mode: chatMode, $id: classId });
      publish(classId, 'chat-mode', { mode: chatMode });
      return sendJson(response, 200, { mode: chatMode });
    }
    if (request.method === 'POST' && action === 'panel-layout') {
      if (!canManageInClass(user, classId)) return sendError(response, 403, 'فقط مدرس و اپراتور می‌توانند پنل‌ها را برای همه ببندند');
      const input = await body(request);
      if (typeof input.forcedClosed !== 'boolean') return sendError(response, 400, 'وضعیت بستن پنل‌ها معتبر نیست');
      db.prepare('UPDATE classes SET panels_forced_closed=$forced_closed WHERE id=$id').run({ $forced_closed: input.forcedClosed ? 1 : 0, $id: classId });
      publish(classId, 'panel-layout', { forcedClosed: input.forcedClosed });
      return sendJson(response, 200, { forcedClosed: input.forcedClosed });
    }
    if (request.method === 'POST' && action === 'roles') {
      if (!canManageInClass(user, classId)) return sendError(response, 403, 'مجوز تغییر نقش در این کلاس را ندارید');
      const input = await body(request);
      const targetId = Number(input.userId);
      const role = String(input.role || '');
      if (!targetId || targetId === user.id || !isMember(classId, targetId) || !['user', 'presenter'].includes(role)) return sendError(response, 400, 'کاربر یا نقش معتبر نیست');
      const current = roomRole(db.prepare('SELECT id,username,display_name,role FROM users WHERE id=$id').get({ $id: targetId }), classId);
      if (current.can_manage) return sendError(response, 403, 'نقش مدرس یا اپراتور قابل تغییر از داخل کلاس نیست');
      if (role === 'presenter') {
        db.prepare('INSERT INTO class_role_overrides (class_id,user_id,role,granted_by) VALUES ($class_id,$user_id,$role,$granted_by) ON CONFLICT(class_id,user_id) DO UPDATE SET role=excluded.role,granted_by=excluded.granted_by,created_at=CURRENT_TIMESTAMP').run({ $class_id: classId, $user_id: targetId, $role: role, $granted_by: user.id });
      } else {
        db.prepare('DELETE FROM class_role_overrides WHERE class_id=$class_id AND user_id=$user_id').run({ $class_id: classId, $user_id: targetId });
        db.prepare('DELETE FROM class_permissions WHERE class_id=$class_id AND user_id=$user_id').run({ $class_id: classId, $user_id: targetId });
      }
      publish(classId, 'role', { userId: targetId, role });
      return sendJson(response, 200, { ok: true, userId: targetId, role });
    }
    if (request.method === 'POST' && action === 'permissions') {
      if (!canManageInClass(user, classId)) return sendError(response, 403, 'مجوز اعطای دسترسی ندارید');
      const input = await body(request);
      const targetId = Number(input.userId);
      const permission = String(input.permission || '');
      if (!targetId || targetId === user.id || !isMember(classId, targetId) || !['mic', 'camera', 'screen'].includes(permission)) return sendError(response, 400, 'کاربر یا دسترسی معتبر نیست');
      db.prepare('INSERT INTO class_permissions (class_id,user_id,permission,status,granted_by) VALUES ($class_id,$user_id,$permission,\'pending\',$granted_by) ON CONFLICT(class_id,user_id,permission) DO UPDATE SET status=\'pending\',granted_by=excluded.granted_by,updated_at=CURRENT_TIMESTAMP').run({ $class_id: classId, $user_id: targetId, $permission: permission, $granted_by: user.id });
      publish(classId, 'permission-request', { userId: targetId, permission, requestedBy: user.display_name, toId: targetId });
      return sendJson(response, 202, { ok: true });
    }
    if (request.method === 'POST' && action === 'permissions/respond') {
      const input = await body(request);
      const permission = String(input.permission || '');
      const accepted = Boolean(input.accepted);
      if (!['mic', 'camera', 'screen'].includes(permission)) return sendError(response, 400, 'دسترسی معتبر نیست');
      const requestRow = db.prepare('SELECT granted_by,status FROM class_permissions WHERE class_id=$class_id AND user_id=$user_id AND permission=$permission').get({ $class_id: classId, $user_id: user.id, $permission: permission });
      if (!requestRow || requestRow.status !== 'pending') return sendError(response, 409, 'درخواست فعالی برای این دسترسی وجود ندارد');
      const status = accepted ? 'granted' : 'denied';
      db.prepare('UPDATE class_permissions SET status=$status,updated_at=CURRENT_TIMESTAMP WHERE class_id=$class_id AND user_id=$user_id AND permission=$permission').run({ $status: status, $class_id: classId, $user_id: user.id, $permission: permission });
      publish(classId, 'permission-result', { userId: user.id, permission, status, toId: requestRow.granted_by });
      if (accepted) publish(classId, 'permission', { userId: user.id, permission, status, toId: user.id });
      return sendJson(response, 200, { ok: true, status });
    }
    if (request.method === 'POST' && action === 'kick') {
      if (!canManageInClass(user, classId)) return sendError(response, 403, 'مجوز اخراج کاربر ندارید');
      const input = await body(request);
      const targetId = Number(input.userId);
      const duration = Number(input.durationSeconds);
      const target = targetId ? db.prepare('SELECT id,username,display_name,role FROM users WHERE id=$id').get({ $id: targetId }) : null;
      if (!target || targetId === user.id || !isMember(classId, targetId) || roomRole(target, classId).can_manage || !Number.isInteger(duration) || duration < 1 || duration > 86400) return sendError(response, 400, 'کاربر یا مدت اخراج معتبر نیست');
      const untilEpoch = Math.floor(Date.now() / 1000) + duration;
      db.prepare('INSERT INTO room_bans (class_id,user_id,until_epoch,created_by) VALUES ($class_id,$user_id,$until_epoch,$created_by) ON CONFLICT(class_id,user_id) DO UPDATE SET until_epoch=excluded.until_epoch,created_by=excluded.created_by,created_at=CURRENT_TIMESTAMP').run({ $class_id: classId, $user_id: targetId, $until_epoch: untilEpoch, $created_by: user.id });
      publish(classId, 'kick', { userId: targetId, untilEpoch, toId: targetId });
      return sendJson(response, 200, { ok: true, untilEpoch });
    }
    if (request.method === 'POST' && action === 'end') {
      if (!canManageInClass(user, classId)) return sendError(response, 403, 'مجوز پایان دادن به کلاس ندارید');
      db.prepare("UPDATE classes SET status='closed' WHERE id=$id").run({ $id: classId });
      db.prepare('UPDATE attendance SET left_at=CURRENT_TIMESTAMP WHERE class_id=$class_id AND left_at IS NULL').run({ $class_id: classId });
      db.prepare('DELETE FROM class_role_overrides WHERE class_id=$class_id').run({ $class_id: classId });
      db.prepare('DELETE FROM class_permissions WHERE class_id=$class_id').run({ $class_id: classId });
      publish(classId, 'ended', { endedBy: user.display_name });
      return sendJson(response, 200, { ok: true });
    }
    if (request.method === 'POST' && action === 'signals') {
      const input = await body(request);
      const recipientId = Number(input.toId);
      if (!recipientId || recipientId === user.id || !isMember(classId, recipientId)) return sendError(response, 400, 'گیرندهٔ پیام سیگنال معتبر نیست');
      if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) return sendError(response, 400, 'دادهٔ سیگنال معتبر نیست');
      const sdp = String(input.payload.description?.sdp || '');
      if (sdp) {
        const sections = sdp.split(/(?=^m=)/m);
        const sends = (kind) => sections.some((section) => section.startsWith(`m=${kind} `) && !/^a=(?:recvonly|inactive)$/m.test(section));
        const permissions = db.prepare('SELECT permission FROM class_permissions WHERE class_id=$class_id AND user_id=$user_id AND status=\'granted\'').all({ $class_id: classId, $user_id: user.id }).map((item) => item.permission);
        if (sends('audio') && !canPresentInClass(user, classId) && !permissions.includes('mic')) return sendError(response, 403, 'برای ارسال میکروفون باید مجوز فعال داشته باشید');
        if (sends('video') && !canPresentInClass(user, classId) && !permissions.some((permission) => ['camera', 'screen'].includes(permission))) return sendError(response, 403, 'برای ارسال تصویر باید مجوز دوربین یا اشتراک صفحه داشته باشید');
      }
      publish(classId, 'signal', { fromId: user.id, toId: recipientId, payload: input.payload });
      return sendJson(response, 202, { ok: true });
    }
    if (request.method === 'POST' && action === 'messages') {
      const chatMode = db.prepare('SELECT chat_mode FROM classes WHERE id=$id').get({ $id: classId })?.chat_mode || 'open';
      if (chatMode === 'off') return sendError(response, 403, 'گفتگو توسط مدرس غیرفعال شده است');
      const input = await body(request);
      const text = String(input.text || '').trim();
      if (!text) return sendError(response, 400, 'متن پیام لازم است');
      const privateTo = input.privateTo ? Number(input.privateTo) : null;
      if (privateTo && chatMode === 'public') return sendError(response, 403, 'ارسال پیام خصوصی در این کلاس غیرفعال است');
      if (privateTo && (privateTo === user.id || !isMember(classId, privateTo))) return sendError(response, 400, 'گیرندهٔ پیام خصوصی معتبر نیست');
      const result = db.prepare('INSERT INTO messages (class_id,user_id,text,private_to) VALUES ($class_id,$user_id,$text,$private_to)').run({ $class_id: classId, $user_id: user.id, $text: text, $private_to: privateTo });
      const message = db.prepare('SELECT m.id,m.user_id,m.private_to,m.text,m.created_at,u.display_name,u.role FROM messages m JOIN users u ON u.id=m.user_id WHERE m.id=$id').get({ $id: result.lastInsertRowid });
      if (privateTo) {
        publish(classId, 'message', { ...message, toId: privateTo });
        publish(classId, 'message', { ...message, toId: user.id });
      } else publish(classId, 'message', message);
      return sendJson(response, 201, message);
    }
    if (request.method === 'POST' && action === 'attendance') {
      const active = db.prepare('SELECT id,joined_at,left_at FROM attendance WHERE class_id=$class_id AND user_id=$user_id AND left_at IS NULL ORDER BY id DESC LIMIT 1').get({ $class_id: classId, $user_id: user.id });
      if (active) return sendJson(response, 200, { ...active, user_id: user.id, display_name: user.display_name, role: user.role });
      const result = db.prepare('INSERT INTO attendance (class_id,user_id) VALUES ($class_id,$user_id)').run({ $class_id: classId, $user_id: user.id });
      const item = db.prepare('SELECT a.id,a.joined_at,a.left_at,u.id AS user_id,u.display_name,u.role FROM attendance a JOIN users u ON u.id=a.user_id WHERE a.id=$id').get({ $id: result.lastInsertRowid });
      publish(classId, 'attendance', item);
      return sendJson(response, 201, item);
    }
    if (request.method === 'DELETE' && action === 'attendance') {
      const active = db.prepare('SELECT id FROM attendance WHERE class_id=$class_id AND user_id=$user_id AND left_at IS NULL ORDER BY id DESC LIMIT 1').get({ $class_id: classId, $user_id: user.id });
      if (!active) return sendJson(response, 200, { ok: true });
      db.prepare('UPDATE attendance SET left_at=CURRENT_TIMESTAMP WHERE id=$id').run({ $id: active.id });
      const item = db.prepare('SELECT a.id,a.joined_at,a.left_at,u.id AS user_id,u.display_name,u.role FROM attendance a JOIN users u ON u.id=a.user_id WHERE a.id=$id').get({ $id: active.id });
      publish(classId, 'attendance', item);
      return sendJson(response, 200, item);
    }
    if (request.method === 'POST' && action === 'whiteboard') {
      if (!canPresentInClass(user, classId)) return sendError(response, 403, 'مجوز ارائه یا تخته ندارید');
      const input = await body(request);
      const result = db.prepare('INSERT INTO whiteboard_events (class_id,user_id,event_type,payload) VALUES ($class_id,$user_id,$event_type,$payload)').run({ $class_id: classId, $user_id: user.id, $event_type: String(input.type || 'stroke'), $payload: JSON.stringify(input.payload || {}) });
      const item = { id: result.lastInsertRowid, type: input.type || 'stroke', payload: input.payload || {}, userId: user.id };
      publish(classId, 'whiteboard', item);
      return sendJson(response, 201, item);
    }
    if (request.method === 'POST' && action === 'files') {
      if (!canPresentInClass(user, classId)) return sendError(response, 403, 'مجوز ارائهٔ فایل ندارید');
      let fileName = 'file';
      try { fileName = decodeURIComponent(request.headers['x-file-name'] || 'file'); } catch {}
      const name = fileName.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim().slice(0, 240);
      if (!name) return sendError(response, 400, 'نام فایل لازم است');
      const content = await rawBody(request, 32 * 1024 * 1024);
      if (!content.length) return sendError(response, 400, 'فایل خالی است');
      const storageName = `${randomBytes(24).toString('hex')}${extname(name).toLowerCase().slice(0, 12)}`;
      const requestedMime = request.headers['x-file-mime'] || '';
      const mimeType = /^[\w.+-]+\/[\w.+-]+$/.test(requestedMime) ? requestedMime : 'application/octet-stream';
      const storagePath = join(uploadDir, storageName);
      await writeFile(storagePath, content, { flag: 'wx' });
      let result;
      try {
        result = db.prepare('INSERT INTO files (class_id,user_id,name,size,mime_type,storage_name) VALUES ($class_id,$user_id,$name,$size,$mime_type,$storage_name)').run({ $class_id: classId, $user_id: user.id, $name: name, $size: content.length, $mime_type: mimeType, $storage_name: storageName });
      } catch (error) {
        await unlink(storagePath).catch(() => {});
        throw error;
      }
      const item = db.prepare('SELECT id,name,size,mime_type,created_at FROM files WHERE id=$id').get({ $id: result.lastInsertRowid });
      publish(classId, 'file', item);
      return sendJson(response, 201, item);
    }
  }
  return sendError(response, 404, 'مسیر پیدا نشد');
}

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
async function serveStatic(request, response, url) {
  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const filePath = normalize(join(publicDir, requested));
  if (!filePath.startsWith(publicDir)) return sendError(response, 403, 'دسترسی غیرمجاز');
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return sendError(response, 404, 'فایل پیدا نشد');
    response.writeHead(200, { 'Content-Type': mime[extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    response.end(await readFile(filePath));
  } catch {
    sendError(response, 404, 'فایل پیدا نشد');
  }
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    if (request.method === 'GET' && url.pathname === '/healthz') return sendJson(response, 200, { status: 'ok' });
    if (url.pathname === '/classyar-room') {
      response.writeHead(308, { Location: `/classyar-room/${url.search}` });
      return response.end();
    }
    if (url.pathname.startsWith('/classyar-room/')) url.pathname = url.pathname.slice('/classyar-room'.length);
    if (url.pathname === '/wp-sso' || url.pathname.startsWith('/api/')) return await api(request, response, url);
    return await serveStatic(request, response, url);
  } catch (error) {
    if (!response.headersSent) sendError(response, error.status || 500, error.message || 'خطای سرور');
    else response.destroy(error);
  }
});

const port = Number(process.env.PORT || 4317);
const host = process.env.HOST || '0.0.0.0';
server.listen(port, host, () => console.log(`ClassYar listening at http://${host}:${port}`));
