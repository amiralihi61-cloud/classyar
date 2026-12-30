const loginPage = document.querySelector('#login-page');
const form = document.querySelector('#demo-login');
const user = document.querySelector('#demo-user');
const room = document.querySelector('#demo-room');
const users = document.querySelector('#room-users');
const board = document.querySelector('#demo-board');
const context = board.getContext('2d');
const tools = document.querySelector('#board-tools');
const hint = document.querySelector('#board-hint');
const color = document.querySelector('#board-color');
const messages = document.querySelector('#chat-messages');
let canDraw = false;
let drawing = false;

function resizeBoard() {
  const bounds = board.getBoundingClientRect();
  const image = board.width && board.height ? board.toDataURL() : '';
  board.width = Math.max(1, Math.round(bounds.width));
  board.height = Math.max(1, Math.round(bounds.height));
  if (!image) return;
  const restored = new Image();
  restored.onload = () => context.drawImage(restored, 0, 0, board.width, board.height);
  restored.src = image;
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!user.value) return;
  canDraw = ['teacher', 'presenter', 'operator'].includes(user.value);
  users.replaceChildren();
  [...user.options].filter((option) => option.value).forEach((option) => {
    const item = document.createElement('li');
    item.textContent = option.textContent.trim().split(' — ')[0] + (option.value === user.value ? ' (شما)' : '');
    users.append(item);
  });
  tools.hidden = !canDraw;
  hint.hidden = canDraw;
  loginPage.hidden = true;
  room.hidden = false;
  requestAnimationFrame(resizeBoard);
});

document.querySelector('#exit-room').addEventListener('click', () => {
  room.hidden = true;
  loginPage.hidden = false;
  user.value = '';
});

for (const panel of ['users', 'chat']) {
  document.querySelector(`#toggle-${panel}`).addEventListener('click', (event) => {
    const target = document.querySelector(`#${panel}-panel`);
    target.hidden = !target.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!target.hidden));
  });
}

document.querySelector('#clear-board').addEventListener('click', () => context.clearRect(0, 0, board.width, board.height));
board.addEventListener('pointerdown', (event) => {
  if (!canDraw) return;
  drawing = true;
  board.setPointerCapture(event.pointerId);
  const bounds = board.getBoundingClientRect();
  context.beginPath();
  context.moveTo(event.clientX - bounds.left, event.clientY - bounds.top);
});
board.addEventListener('pointermove', (event) => {
  if (!drawing) return;
  const bounds = board.getBoundingClientRect();
  context.strokeStyle = color.value;
  context.lineWidth = 3;
  context.lineCap = 'round';
  context.lineTo(event.clientX - bounds.left, event.clientY - bounds.top);
  context.stroke();
});
board.addEventListener('pointerup', () => { drawing = false; });
board.addEventListener('pointercancel', () => { drawing = false; });
window.addEventListener('resize', () => { if (!room.hidden) resizeBoard(); });

document.querySelector('#chat-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = document.querySelector('#chat-input');
  const text = input.value.trim();
  if (!text) return;
  const message = document.createElement('p');
  message.textContent = `${user.selectedOptions[0].textContent.trim().split(' — ')[0]}: ${text}`;
  messages.append(message);
  input.value = '';
  messages.scrollTop = messages.scrollHeight;
});
