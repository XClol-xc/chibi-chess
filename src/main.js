import * as THREE from 'three';
import { createChibi } from './chibi.js';
import { createGame } from './game.js';
import { openRoom, makeRoomCode, makeClientId } from './net.js';
import { initMenu } from './ui.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d22);
scene.fog = new THREE.Fog(0x1b1d22, 40, 110);

// ---------- камера ----------
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 300);
camera.position.set(5.2, 4.6, 11);
camera.rotation.order = 'YXZ';

const lookPoint = new THREE.Vector3(0, 2.0, -2.0);
const initDir = lookPoint.clone().sub(camera.position).normalize();
let yaw = Math.atan2(-initDir.x, -initDir.z);
let pitch = Math.asin(THREE.MathUtils.clamp(initDir.y, -1, 1));

function applyRotation() {
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
  camera.rotation.z = 0;
}
applyRotation();

// три режима: свободный, фиксированный под углом, строго сверху
const MODES = ['free', 'fixed', 'top'];
const MODE_LABEL = {
  free: 'Камера: свободная',
  fixed: 'Камера: фикс',
  top: 'Камера: сверху',
};

const FIXED_TARGET = new THREE.Vector3(0, 0.6, 0);
const TOP_TARGET = new THREE.Vector3(0, 0, 0);
const TOP_OFFSET = new THREE.Vector3(0, 19, 0.01);

let camMode = 'free';
let savedCam = null;
let userFlew = false; // игрок сам двигал камеру — не переставляем её при ресайзе

// за какую сторону играем: 'w' | 'b'
let playerSide = 'w';
const sideSign = () => (playerSide === 'w' ? -1 : 1);

// зум для фиксированных режимов: 1 = как задумано
let fixedZoom = 1;
let topZoom = 1;

// на узком (портретном) экране отодвигаем камеру, иначе доска не влезает
function viewScale() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  return aspect < 1 ? Math.min(1.8, Math.max(1, 0.62 / aspect)) : 1;
}

// ставим камеру за выбранной стороной, чтобы свои фигуры были снизу
function placeCameraForSide() {
  // смотрим сверху-сзади: так чибик внизу кадра и не закрывает доску
  const k = viewScale();
  const z = (playerSide === 'w' ? -12.6 : 12.6) * k;

  camera.position.set(0, 13 * k, z);
  camera.up.set(0, 1, 0);

  const target = new THREE.Vector3(0, 1.0, 0);
  const dir = target.clone().sub(camera.position).normalize();
  yaw = Math.atan2(-dir.x, -dir.z);
  pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  applyRotation();

  savedCam = null;
}

function applySideView(side) {
  playerSide = side === 'b' ? 'b' : 'w';
  userFlew = false;
  placeCameraForSide();
  placeChibisForSide();
  // если интро ещё идёт, оно вернёт камеру туда же — обновляем точку возврата
  introSavedCam = { pos: camera.position.clone(), yaw, pitch };
  syncCoordOrientation();
  const sel = document.getElementById('side');
  if (sel) sel.value = playerSide;
}

function setSide(side) {
  applySideView(side);
  game.setPlayerSide(playerSide);
}

// свой чибик всегда на своей стороне, соперник — напротив
function placeChibisForSide() {
  const s = playerSide === 'w' ? -1 : 1;
  player.group.position.set(0, 0, s * 6.6);
  player.group.rotation.y = s === -1 ? 0 : Math.PI;
  rival.group.position.set(0, 0, -s * 6.6);
  rival.group.rotation.y = s === -1 ? Math.PI : 0;
}

placeCameraForSide();

function updateCamButton() {
  const btn = document.getElementById('cam');
  if (btn) btn.textContent = MODE_LABEL[camMode];
}

function setMode(mode) {
  if (mode === camMode) return;
  if (camMode === 'free' && mode !== 'free') {
    savedCam = { pos: camera.position.clone(), yaw, pitch };
  }
  camMode = mode;
  if (mode === 'free' && savedCam) {
    camera.position.copy(savedCam.pos);
    yaw = savedCam.yaw;
    pitch = savedCam.pitch;
    applyRotation();
  }
  updateCamButton();
}

function cycleMode() {
  const i = MODES.indexOf(camMode);
  setMode(MODES[(i + 1) % MODES.length]);
}

// ---------- свет ----------
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2e38, 1.15));

const key = new THREE.DirectionalLight(0xffffff, 1.9);
key.position.set(5, 9, 6);
scene.add(key);

const rim = new THREE.DirectionalLight(0x9db4ff, 0.7);
rim.position.set(-6, 4, -5);
scene.add(rim);

// ---------- доска ----------
const board = new THREE.Group();
const lightSq = new THREE.MeshToonMaterial({ color: 0xe9e2d0 });
const darkSq = new THREE.MeshToonMaterial({ color: 0x6f7f6a });
const tileGeo = new THREE.BoxGeometry(0.98, 0.16, 0.98);

for (let x = 0; x < 8; x++) {
  for (let z = 0; z < 8; z++) {
    const tile = new THREE.Mesh(tileGeo, (x + z) % 2 === 0 ? lightSq : darkSq);
    tile.position.set(x - 3.5, -0.08, z - 3.5);
    board.add(tile);
  }
}
scene.add(board);

// ---------- координаты: буквы и цифры ----------

const coordTextures = new Map();

function coordTexture(text) {
  if (coordTextures.has(text)) return coordTextures.get(text);

  const size = 96;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');

  ctx.font = 'bold 62px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(18, 20, 26, .92)';
  ctx.strokeText(text, size / 2, size / 2 + 4);
  ctx.fillStyle = '#f4eedd';
  ctx.fillText(text, size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  coordTextures.set(text, tex);
  return tex;
}

const coordGeo = new THREE.PlaneGeometry(0.44, 0.44);
const coordLabels = [];
const coordGroup = new THREE.Group();
const EDGE = 4.36;

function addCoord(text, x, z, baseRot) {
  const mat = new THREE.MeshBasicMaterial({
    map: coordTexture(text),
    transparent: true,
    depthWrite: false,
  });
  const m = new THREE.Mesh(coordGeo, mat);
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = baseRot;
  m.position.set(x, 0.012, z);
  m.userData.baseRot = baseRot;
  coordGroup.add(m);
  coordLabels.push(m);
}

for (let i = 0; i < 8; i++) {
  const letter = 'abcdefgh'[i];
  const x = 3.5 - i;
  addCoord(letter, x, -EDGE, 0);
  addCoord(letter, x, EDGE, Math.PI);

  const digit = String(i + 1);
  addCoord(digit, -EDGE, i - 3.5, 0);
  addCoord(digit, EDGE, i - 3.5, 0);
}

function syncCoordOrientation() {
  // развернуть надписи под игрока: снизу они всегда читаются
  const flip = playerSide === 'w' ? Math.PI : 0;
  for (const m of coordLabels) m.rotation.z = m.userData.baseRot + flip;
}

syncCoordOrientation();
scene.add(coordGroup);

// ---------- шахматы ----------
const game = createGame({
  scene,
  camera,
  canvas,
  statusEl: document.getElementById('status'),
  judgeEl: document.getElementById('judge'),
  movesEl: document.getElementById('movesList'),
});

// ---------- игрок ----------
const player = createChibi({ color: 0xe8e8e8, scale: 1.16 });
player.group.position.set(0, 0, -6.6);
player.setOutline(0x2a2a2e, 0.03);
player.setHat('crown');
scene.add(player.group);

// ---------- соперник ----------
const rival = createChibi({ color: 0x33373f, scale: 1.16 });
rival.group.position.set(0, 0, 6.6);
rival.group.rotation.y = Math.PI;
rival.setOutline(0x8ea0c4, 0.03);
rival.setHat('beanie');
scene.add(rival.group);

// ---------- интро: встают, скачут друг к другу, жмут руки, скачут обратно ----------
const START_Z = 6.6;
const MEET_Z = 1.45;
const SHAKE_Y = 1.55;
const HOP_OUT_T = 1.7;
const SHAKE_T = 1.5;
const HOP_BACK_T = 1.7;

const T_HOP_OUT = 0.35; // 0.35
const T_SHAKE = T_HOP_OUT + HOP_OUT_T; // 2.05
const T_HOP_BACK = T_SHAKE + SHAKE_T; // 3.55
const T_SIT = T_HOP_BACK + HOP_BACK_T; // 5.25
const INTRO_DUR = T_SIT + 0.55; // 5.8

const HOPS_OUT = 3;
const HOPS_BACK = 3;
const HOP_H = 0.55; // высота прыжка в мировых единицах
const S = 1.16;
const MOVE_W = START_Z - MEET_Z;

const wasReload = (() => {
  try {
    return performance.getEntriesByType('navigation')[0]?.type === 'reload';
  } catch {
    return false;
  }
})();

let introTime = 0;
let introOn = !wasReload;

// кинематографичная камера на время приветствия: сбоку, на уровне глаз
const INTRO_CAM_POS = new THREE.Vector3(11.5, 1.95, 1.2);
const INTRO_CAM_LOOK = new THREE.Vector3(0, 1.45, 0);
let introSavedCam = { pos: camera.position.clone(), yaw, pitch };

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const smooth = (x) => x * x * (3 - 2 * x);

function replayIntro() {
  introTime = 0;
  introOn = true;
  // запомнить, куда игрок успел отлететь, чтобы вернуться туда же
  introSavedCam = { pos: camera.position.clone(), yaw, pitch };
}

function resetIntroPose() {
  player.setPose(0);
  rival.setPose(0);
  player.setBodyOffset(0, 0, 0);
  rival.setBodyOffset(0, 0, 0);
  player.setBodyTilt(0, 0);
  rival.setBodyTilt(0, 0);
  player.setHand(null, 0);
  rival.setHand(null, 0);
}

function jumpLift(p, hops) {
  // парабола на каждый прыжок: в начале и в конце — на земле
  return Math.abs(Math.sin(p * Math.PI * hops)) * HOP_H;
}

function applyIntroCamera(t) {
  const enter = smooth(clamp01((t - 0.05) / 1.0));
  const exit = smooth(clamp01((t - (INTRO_DUR - 0.9)) / 0.9));
  const k = enter * (1 - exit); // 1 — вид интро, 0 — камера игрока

  const fromDir = new THREE.Vector3(
    -Math.sin(introSavedCam.yaw) * Math.cos(introSavedCam.pitch),
    Math.sin(introSavedCam.pitch),
    -Math.cos(introSavedCam.yaw) * Math.cos(introSavedCam.pitch)
  );
  const fromLook = introSavedCam.pos.clone().addScaledVector(fromDir, 12);

  camera.position.lerpVectors(introSavedCam.pos, INTRO_CAM_POS, k);
  const look = fromLook.lerp(INTRO_CAM_LOOK, k);
  camera.lookAt(look);
}

function updateIntro(dt) {
  if (!introOn) return;
  introTime += dt;
  const t = introTime;

  if (t > INTRO_DUR) {
    introOn = false;
    resetIntroPose();
    return;
  }

  // скачок туда
  let dist = 0;
  let lift = 0;
  if (t >= T_HOP_OUT && t < T_SHAKE) {
    const p = clamp01((t - T_HOP_OUT) / HOP_OUT_T);
    dist = MOVE_W * smooth(p);
    lift = jumpLift(p, HOPS_OUT);
  } else if (t >= T_SHAKE && t < T_HOP_BACK) {
    dist = MOVE_W;
  } else if (t >= T_HOP_BACK && t < T_SIT) {
    const p = clamp01((t - T_HOP_BACK) / HOP_BACK_T);
    dist = MOVE_W * (1 - smooth(p));
    lift = jumpLift(p, HOPS_BACK);
  }

  // встаёт со стула, затем садится обратно в конце.
  // меняем высоту только когда тело уже сдвинулось со стула,
  // иначе оно проходит сквозь сиденье
  const localDist = dist / S;
  const standUp = clamp01((localDist - 1.2) / 0.8);
  const pose = -player.seatY * standUp;
  // пока тело ещё над стулом — не прыгаем, просто съезжаем с него
  const liftW = lift * standUp;

  player.setPose(pose);
  rival.setPose(pose);
  player.setBodyOffset(0, liftW / S, dist / S);
  rival.setBodyOffset(0, liftW / S, dist / S);

  // покачивание: наклон вперёд при движении и вбок на каждом прыжке
  let leanX = 0;
  let leanZ = 0;
  if (t >= T_HOP_OUT && t < T_SHAKE) {
    const p = clamp01((t - T_HOP_OUT) / HOP_OUT_T);
    const env = Math.sin(Math.PI * p);
    leanX = 0.09 * env;
    leanZ = Math.sin(p * Math.PI * HOPS_OUT * 2) * 0.07 * env;
  } else if (t >= T_HOP_BACK && t < T_SIT) {
    const p = clamp01((t - T_HOP_BACK) / HOP_BACK_T);
    const env = Math.sin(Math.PI * p);
    leanX = 0.09 * env;
    leanZ = Math.sin(p * Math.PI * HOPS_BACK * 2) * 0.07 * env;
  } else if (t >= T_SHAKE && t < T_HOP_BACK) {
    leanX = 0.045;
  }

  leanX *= standUp;
  leanZ *= standUp;

  player.setBodyTilt(leanX, leanZ);
  rival.setBodyTilt(leanX, leanZ);

  // рукопожатие
  const raise = clamp01((t - (T_SHAKE + 0.15)) / 0.35);
  const lower = clamp01((t - (T_SHAKE + SHAKE_T - 0.45)) / 0.35);
  const w = raise * (1 - lower);

  if (w <= 0) {
    player.setHand(null, 0);
    rival.setHand(null, 0);
    return;
  }

  const shakeFrom = T_SHAKE + 0.6;
  const shakeTo = T_SHAKE + SHAKE_T - 0.6;
  const shake =
    t > shakeFrom && t < shakeTo
      ? Math.sin((t - shakeFrom) * Math.PI * 2 * 1.7) * 0.05
      : 0;

  const localZ = MEET_Z / S;
  const localY = SHAKE_Y / S + shake;

  player.setHand(new THREE.Vector3(0.09, localY, localZ - 0.03), w);
  rival.setHand(new THREE.Vector3(0.09, localY, localZ - 0.03), w);
}

// перезагрузка — сразу сажаем чибиков на места, без повторного приветствия
if (!introOn) resetIntroPose();

// ---------- интерфейс ----------
const bodyInput = document.getElementById('body');
const outlineInput = document.getElementById('outline');
const thickInput = document.getElementById('thick');

bodyInput.addEventListener('input', (e) =>
  player.setColor(parseInt(e.target.value.slice(1), 16))
);
outlineInput.addEventListener('input', (e) =>
  player.setOutline(parseInt(e.target.value.slice(1), 16), parseFloat(thickInput.value))
);
thickInput.addEventListener('input', (e) =>
  player.setOutline(parseInt(outlineInput.value.slice(1), 16), parseFloat(e.target.value))
);
document.getElementById('hat').addEventListener('change', (e) => player.setHat(e.target.value));
document.getElementById('side').addEventListener('change', (e) => setSide(e.target.value));
document.getElementById('level').addEventListener('change', (e) => game.setLevel(e.target.value));
document.getElementById('intro').addEventListener('click', replayIntro);
document.getElementById('wave').addEventListener('click', () => player.play('wave'));
document.getElementById('cam').addEventListener('click', cycleMode);
document.getElementById('reset').addEventListener('click', () => {
  if (room && (room.kind === 'spectator' || room.hostGone)) return;
  if (room && room.kind === 'guest') {
    if (transport) transport.publishIn({ t: 'rematch', id: myId, from: myId });
    netInfo.innerHTML = '<div class="nethint">Запрос на реванш отправлен</div>';
    return;
  }
  game.reset();
});

// ---------- сеть: комнаты ----------
// id клиента живёт в sessionStorage: переживает F5, но у каждой вкладки свой.
// Иначе две вкладки в одном браузере дерутся за одно подключение к брокеру.
function loadClientId() {
  try {
    const saved = sessionStorage.getItem('cc.cid.v1');
    if (saved) return saved;
  } catch {}
  const id = makeClientId();
  try {
    sessionStorage.setItem('cc.cid.v1', id);
  } catch {}
  return id;
}

const myId = loadClientId();
let transport = null;
let room = null; // { code, kind: 'host'|'guest'|'spectator', mode, side, guestSide, guestId }
let joinTimer = null;

// ---------- сохранение партии ----------
// Хост пишет последнее состояние в localStorage: после вылета страница
// поднимает ту же комнату и доигрывает с того же хода.
const SESSION_HOST = 'cc.session.host.v1';
const SESSION_GUEST = 'cc.session.guest.v1';
const LOCK_KEY = 'cc.hostlock.v1';
const SESSION_TTL = 12 * 3600 * 1000; // полсуток
let lockTimer = null;

function readSession(key) {
  try {
    const s = JSON.parse(localStorage.getItem(key) || 'null');
    if (!s || !s.code) return null;
    if (Date.now() - (s.ts || 0) > SESSION_TTL) return null;
    return s;
  } catch {
    return null;
  }
}

function writeSession(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...data, ts: Date.now() }));
  } catch {}
}

function clearSessions() {
  try {
    localStorage.removeItem(SESSION_HOST);
    localStorage.removeItem(SESSION_GUEST);
    localStorage.removeItem(LOCK_KEY);
  } catch {}
}

// метка «в этом браузере комнату уже держит другая вкладка»
function lockBeat() {
  try {
    localStorage.setItem(LOCK_KEY, JSON.stringify({ cid: myId, ts: Date.now() }));
  } catch {}
}

function lockHeldByOther() {
  try {
    const l = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null');
    return !!(l && l.cid !== myId && Date.now() - l.ts < 15000);
  } catch {
    return false;
  }
}

const netInfo = document.getElementById('netInfo');
const netCreateBtn = document.getElementById('netCreate');
const netLeaveBtn = document.getElementById('netLeave');
const netModeSel = document.getElementById('netMode');

function roomUrl(code) {
  return location.origin + location.pathname + '?room=' + code;
}

function otherSide(s) {
  return s === 'w' ? 'b' : 'w';
}

function netStatus(state) {
  if (state === 'reconnect') {
    netInfo.classList.add('stale');
    // связь упала и вернулась: заново представляемся, иначе хост забудет гостя
    if (transport && room) {
      if (room.kind === 'host') game.emitState();
      else transport.publishIn({ t: 'join', id: myId, from: myId });
    }
  } else {
    netInfo.classList.remove('stale');
  }
}

function copyRoomLink() {
  const input = document.getElementById('roomLink');
  if (!input) return;
  input.select();
  input.setSelectionRange(0, input.value.length);
  if (navigator.clipboard) {
    navigator.clipboard.writeText(input.value).catch(() => {});
  }
  try {
    document.execCommand('copy');
  } catch {}
}

function updateLockedControls() {
  // сторону в комнате не меняем — иначе партия разъедется с гостем
  const inRoom = !!room;
  document.getElementById('side').disabled = inRoom;
  document.getElementById('level').disabled = !(inRoom && room.kind === 'host' && room.mode === 'bot');
  document.getElementById('netMode').disabled = inRoom;
  netCreateBtn.disabled = inRoom;

  const resetBtn = document.getElementById('reset');
  if (resetBtn) {
    resetBtn.textContent = inRoom && room.kind === 'guest' ? 'Реванш' : 'Новая партия';
    resetBtn.disabled = inRoom && (room.kind === 'spectator' || room.hostGone);
  }
}

function showRoom() {
  player.setHeadOnly(!!room && room.kind === 'spectator');
  if (!room) {
    netInfo.innerHTML = '';
    netLeaveBtn.hidden = true;
    updateLockedControls();
    return;
  }

  if (room.kind === 'host') {
    const waiting = room.mode === 'pvp' && !room.guestSide;
    const note =
      room.mode !== 'pvp'
        ? 'Комната создана'
        : waiting
        ? 'Ждём второго игрока…'
        : room.guestOnline === false
        ? 'Соперник отключился — партия ждёт его'
        : 'Соперник подключился';
    netInfo.innerHTML = `
      <div class="netlabel">Ссылка для друга</div>
      <input id="roomLink" readonly value="${roomUrl(room.code)}" />
      <button id="roomCopy">Скопировать</button>
      <div class="nethint">${note}</div>`;
    const copy = document.getElementById('roomCopy');
    if (copy) copy.addEventListener('click', copyRoomLink);
  } else if (room.kind === 'guest') {
    netInfo.innerHTML = room.hostGone
      ? '<div class="nethint">Хост вышел из комнаты</div>'
      : `<div class="nethint">Ты играешь ${
          room.side === 'w' ? 'белыми' : 'чёрными'
        }</div>`;
  } else {
    netInfo.innerHTML = room.hostGone
      ? '<div class="nethint">Хост вышел из комнаты</div>'
      : '<div class="nethint">Ты зритель</div>';
  }

  netLeaveBtn.hidden = false;
  updateLockedControls();
}

function hostSendMove(mv) {
  if (!transport) return;
  transport.publishIn({ t: 'move', id: myId, from: myId, ...mv });
}

async function createRoom(opts = {}) {
  if (room) return;
  const code = opts.code || makeRoomCode();
  const mode = opts.mode || netModeSel.value;
  if (opts.side === 'w' || opts.side === 'b') applySideView(opts.side);
  // при возврате в партию не гоняем приветствие заново
  if (opts.resumed) {
    introOn = false;
    resetIntroPose();
  }
  netInfo.textContent = opts.state ? 'Возвращаюсь в комнату…' : 'Создаю комнату…';
  try {
    transport = await openRoom({
      code,
      id: myId,
      onStatus: netStatus,
      onState: () => {},
      onDirect: () => {},
      onIn: onRoomMessage,
    });
  } catch {
    transport = null;
    netInfo.textContent = 'Не удалось подключиться к сети';
    return;
  }

  room = { code, kind: 'host', mode, side: playerSide, guestSide: null, guestId: null, guestOnline: false };
  game.setNet({ kind: 'host', mode });
  game.setOnState((state) => {
    if (!transport) return;
    state.from = myId;
    state.seats = {
      [playerSide]: 'host',
      [otherSide(playerSide)]: mode === 'bot' ? 'bot' : room.guestSide ? 'guest' : 'open',
    };
    transport.publishState(state);
    lockBeat();
    writeSession(SESSION_HOST, { code, mode, side: playerSide, state });
  });

  if (opts.state) game.restoreState(opts.state);
  else game.reset();

  lockBeat();
  clearInterval(lockTimer);
  lockTimer = setInterval(() => {
    if (room && room.kind === 'host') lockBeat();
  }, 10000);

  showRoom();
  // после перезагрузки спрашиваем «кто тут» — гости заново представятся
  if (opts.resumed) transport.publishIn({ t: 'who', id: myId, from: myId });
  if (opts.state) netInfo.insertAdjacentHTML('beforeend', '<div class="nethint">Партия восстановлена</div>');
}

function onRoomMessage(msg) {
  if (!room || room.kind !== 'host' || !transport) return;
  if (msg.from === myId) return;

  if (msg.t === 'join') {
    // гость мог перезагрузить страницу: id тот же, место за ним сохраняем
    let role = 'spectator';
    let side = null;
    if (room.mode === 'pvp') {
      if (room.guestId === msg.id && room.guestSide) {
        role = 'player';
        side = room.guestSide;
      } else if (room.guestSide && !room.guestOnline) {
        // прежний гость не вернулся — отдаём его место тому, кто пришёл
        role = 'player';
        side = room.guestSide;
        room.guestId = msg.id;
      } else if (!room.guestSide) {
        role = 'player';
        side = otherSide(playerSide);
        room.guestSide = side;
        room.guestId = msg.id;
      }
    }
    if (role === 'player') {
      room.guestSeenAt = Date.now();
      room.guestOnline = true;
    }
    transport.sendTo(msg.id, { t: 'role', role, side });
    game.emitState();
    showRoom();
    return;
  }

  if (msg.t === 'move') {
    if (msg.id !== room.guestId) return;
    room.guestSeenAt = Date.now();
    if (game.chess.turn() !== room.guestSide) return;
    game.applyRemoteMove({ from: msg.from, to: msg.to, promotion: msg.promotion });
    return;
  }

  if (msg.t === 'rematch') {
    if (msg.id !== room.guestId) return;
    game.reset();
    netInfo.innerHTML = '<div class="nethint">Гость попросил реванш</div>';
    return;
  }

  if (msg.t === 'bye') {
    if (msg.id !== room.guestId) return;
    // прощание могло прилететь уже после повторного входа — не трогаем
    if (Date.now() - (room.guestSeenAt || 0) < 4000) return;
    // партию НЕ сбрасываем: гость может вернуться и доиграть
    room.guestOnline = false;
    showRoom();
  }
}

async function joinRoom(code) {
  if (room) return;
  netInfo.textContent = 'Подключаюсь к комнате…';
  try {
    transport = await openRoom({
      code,
      id: myId,
      onStatus: netStatus,
      onState: onHostState,
      onIn: onRole,
      onDirect: onRole,
    });
  } catch {
    transport = null;
    netInfo.textContent = 'Не удалось подключиться к сети';
    return;
  }

  room = { code, kind: 'spectator', mode: 'bot', side: null, hostId: null, hostGone: false };
  game.setNet({ kind: 'spectator' });
  transport.publishIn({ t: 'join', id: myId, from: myId });
  showRoom();

  clearTimeout(joinTimer);
  joinTimer = setTimeout(() => {
    if (room && room.kind === 'spectator' && !transport.__gotState) {
      netInfo.innerHTML = '<div class="nethint">Комната не отвечает — проверь ссылку</div>';
    }
  }, 10000);
}

function onRole(msg) {
  if (!room || !msg) return;

  // хост перезагрузился и спрашивает, кто в комнате — представляемся заново
  if (msg.t === 'who') {
    if (transport) transport.publishIn({ t: 'join', id: myId, from: myId });
    return;
  }

  if (msg.t === 'bye') {
    if (room.hostId ? msg.id !== room.hostId : msg.role !== 'host') return;
    room.hostGone = true;
    // партия заморожена: ходить больше некуда
    game.setNet({ kind: 'spectator' });
    showRoom();
    return;
  }

  if (msg.t !== 'role') return;
  if (msg.role === 'player') {
    room.kind = 'guest';
    room.side = msg.side;
    room.hostGone = false;
    game.setNet({ kind: 'guest', side: msg.side, sendMove: hostSendMove });
    applySideView(msg.side);
    writeSession(SESSION_GUEST, { code: room.code, side: msg.side });
  } else {
    room.kind = 'spectator';
    game.setNet({ kind: 'spectator' });
    writeSession(SESSION_GUEST, { code: room.code, spectator: true });
  }
  showRoom();
}

function onHostState(state) {
  if (!room || !state || state.from === myId) return;
  transport.__gotState = true;
  clearTimeout(joinTimer);
  room.hostId = state.from;
  room.hostGone = false;
  if (room.kind === 'guest') {
    const side = otherSide(state.hostSide);
    if (side !== room.side) {
      room.side = side;
      applySideView(side);
    }
    // возвращаем право хода: после обрыва связи оно могло слететь
    game.setNet({ kind: 'guest', side, sendMove: hostSendMove });
    showRoom();
  }
  game.applyRemoteState(state);
}

function leaveRoom() {
  clearTimeout(joinTimer);
  const oldRoom = room;
  const oldTransport = transport;
  if (oldTransport && oldRoom) {
    if (oldRoom.kind === 'host') {
      oldTransport.publishIn({ t: 'bye', id: myId, from: myId, role: 'host' });
      oldTransport.clearState();
    } else if (oldRoom.kind === 'guest') {
      oldTransport.publishIn({ t: 'bye', id: myId, from: myId, role: 'guest' });
    }
    // даём MQTT время отправить прощание, потом рвём
    setTimeout(() => {
      try { oldTransport.close(); } catch {}
    }, 250);
  }
  transport = null;
  room = null;
  clearInterval(lockTimer);
  clearSessions();
  player.setHeadOnly(false);
  game.setOnState(null);
  game.setNet({ kind: 'solo', mode: 'bot' });
  game.reset();
  netInfo.innerHTML = '';
  netLeaveBtn.hidden = true;
  updateLockedControls();
  history.replaceState(null, '', location.pathname);
}

netCreateBtn.addEventListener('click', () => createRoom());
netLeaveBtn.addEventListener('click', leaveRoom);

const roomParam = new URLSearchParams(location.search).get('room');
const hostSession = readSession(SESSION_HOST);
const guestSession = readSession(SESSION_GUEST);

// вернуться в прежнюю партию: хост поднимает свою комнату, гость заходит заново
async function resumeHost(sess) {
  await createRoom({
    code: sess.code,
    mode: sess.mode || 'pvp',
    side: sess.side,
    state: sess.state,
    resumed: true,
  });
}

if (roomParam) {
  joinRoom(roomParam);
} else if (hostSession && !lockHeldByOther()) {
  resumeHost(hostSession);
} else if (guestSession && !hostSession) {
  joinRoom(guestSession.code);
}

// ---------- меню ----------
const menu = initMenu();

// ---------- поворот камеры правой кнопкой ----------
let dragging = false;
let lastX = 0;
let lastY = 0;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 2 || camMode !== 'free' || introOn) return;
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;

  yaw -= dx * 0.0028;
  pitch -= dy * 0.0028;
  pitch = THREE.MathUtils.clamp(pitch, -1.5, 1.5);
  applyRotation();
});

canvas.addEventListener('pointerup', (e) => {
  if (e.button === 2) dragging = false;
});

// правой кнопкой крутим камеру всюду, кроме текстовых полей:
// иначе на кнопках меню вылезает системное меню, страница теряет фокус
// и клавиша полёта остаётся «зажатой»
document.addEventListener('contextmenu', (e) => {
  const t = e.target;
  const isTextField =
    t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'color' && t.type !== 'range' && t.type !== 'checkbox'));
  if (isTextField) return;
  e.preventDefault();
});

// страховка от залипших клавиш и зажатой кнопки мыши
window.addEventListener('pointerup', () => {
  dragging = false;
});
canvas.addEventListener('lostpointercapture', () => {
  dragging = false;
});

// ---------- тач: 1 палец — обзор, 2 — зум и сдвиг ----------
const touches = new Map();
let pinchPrev = 0;
let panPrev = null;

function pinchMetrics() {
  const pts = [...touches.values()];
  const [a, b] = pts;
  return {
    dist: Math.hypot(a.x - b.x, a.y - b.y),
    cx: (a.x + b.x) / 2,
    cy: (a.y + b.y) / 2,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2) {
    const m = pinchMetrics();
    pinchPrev = m.dist;
    panPrev = { x: m.cx, y: m.cy };
  }
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') return;
  const prev = touches.get(e.pointerId);
  if (!prev) return;

  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (touches.size === 1) {
    // вращение одним пальцем
    if (camMode !== 'free' || introOn) return;
    yaw -= dx * 0.0026;
    pitch -= dy * 0.0026;
    pitch = THREE.MathUtils.clamp(pitch, -1.5, 1.5);
    applyRotation();
    return;
  }

  if (touches.size === 2 && panPrev) {
    const m = pinchMetrics();
    const dDist = m.dist - pinchPrev;
    const dcx = m.cx - panPrev.x;
    const dcy = m.cy - panPrev.y;
    pinchPrev = m.dist;
    panPrev = { x: m.cx, y: m.cy };

    if (camMode === 'fixed') {
      fixedZoom = THREE.MathUtils.clamp(fixedZoom - dDist * 0.0025, 0.45, 2.2);
      return;
    }
    if (camMode === 'top') {
      topZoom = THREE.MathUtils.clamp(topZoom - dDist * 0.0025, 0.45, 2.2);
      return;
    }
    if (introOn) return;

    // сдвиг двумя пальцами
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    camera.position.addScaledVector(right, -dcx * 0.006);

    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    camera.position.addScaledVector(fwd, dcy * 0.006);

    // щипок — вперёд/назад
    camera.position.addScaledVector(fwd, dDist * 0.008);
  }
});

function endTouch(e) {
  if (e.pointerType !== 'touch') return;
  touches.delete(e.pointerId);
  if (touches.size < 2) {
    pinchPrev = 0;
    panPrev = null;
  }
}
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);

// ---------- джойстик (как в Roblox): палка + кружок ----------
const isTouchDevice =
  window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const joyEl = document.getElementById('joystick');
const jkArm = document.getElementById('jkArm');
const jkStick = document.getElementById('jkStick');

const JOY_TRAVEL = 36; // насколько далеко ходит кружок
const JOY_DEAD = 0.12;

let joyVecX = 0;
let joyVecY = 0;
let joyPointer = null;
let joyShown = false;

function setJoyVisual(dx, dy) {
  jkStick.style.transform = `translate(${dx}px, ${dy}px)`;
  const len = Math.hypot(dx, dy);
  jkArm.style.width = `${len}px`;
  jkArm.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
}

function joyMove(e) {
  if (e.pointerId !== joyPointer) return;
  const r = joyEl.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;

  let dx = e.clientX - cx;
  let dy = e.clientY - cy;
  const len = Math.hypot(dx, dy);
  if (len > JOY_TRAVEL) {
    dx = (dx / len) * JOY_TRAVEL;
    dy = (dy / len) * JOY_TRAVEL;
  }
  setJoyVisual(dx, dy);

  const nx = dx / JOY_TRAVEL;
  const ny = -dy / JOY_TRAVEL;
  const mag = Math.hypot(nx, ny);

  if (mag < JOY_DEAD) {
    joyVecX = 0;
    joyVecY = 0;
  } else {
    const s = (mag - JOY_DEAD) / (1 - JOY_DEAD);
    joyVecX = (nx / mag) * s;
    joyVecY = (ny / mag) * s;
  }
}

joyEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  joyPointer = e.pointerId;
  joyEl.setPointerCapture(e.pointerId);
  joyMove(e);
});

joyEl.addEventListener('pointermove', joyMove);

function joyEnd(e) {
  if (e.pointerId !== joyPointer) return;
  joyPointer = null;
  joyVecX = 0;
  joyVecY = 0;
  setJoyVisual(0, 0);
}
joyEl.addEventListener('pointerup', joyEnd);
joyEl.addEventListener('pointercancel', joyEnd);

function updateJoystickVisibility() {
  const show = isTouchDevice && camMode === 'free' && !introOn;
  if (show === joyShown) return;
  joyShown = show;
  joyEl.classList.toggle('on', show);
}

// ---------- клавиши ----------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyC'].includes(e.code)) {
    e.preventDefault();
  }
  if (e.code === 'KeyC' && !e.repeat) cycleMode();
  keys.add(e.code);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.add('Shift');
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.delete('Shift');
});

// если окно потеряло фокус (контекстное меню, Alt+Tab, звонок) —
// отпускаем всё, иначе камера улетает в одну сторону бесконечно
function releaseControls() {
  keys.clear();
  dragging = false;
  joyVecX = 0;
  joyVecY = 0;
  joyPointer = null;
  if (typeof setJoyVisual === 'function') setJoyVisual(0, 0);
}
window.addEventListener('blur', releaseControls);
window.addEventListener('pagehide', releaseControls);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseControls();
});

// колесо — вперёд/назад по взгляду
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    // инвертировано: колесо вниз — назад, вверх — вперёд
    const wheelSign = -Math.sign(e.deltaY);
    const step = wheelSign * 0.08;

    if (camMode === 'fixed') {
      fixedZoom = THREE.MathUtils.clamp(fixedZoom + step, 0.45, 2.2);
      return;
    }
    if (camMode === 'top') {
      topZoom = THREE.MathUtils.clamp(topZoom + step, 0.45, 2.2);
      return;
    }

    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.multiplyScalar(wheelSign * 0.9);
    camera.position.add(dir);
  },
  { passive: false }
);

const moveVec = new THREE.Vector3();
const forwardDir = new THREE.Vector3();
const rightDir = new THREE.Vector3();
const upAxis = new THREE.Vector3(0, 1, 0);

function updateFly(dt) {
  if (camMode !== 'free') return;

  const speed = (keys.has('Shift') ? 22 : 8) * dt;

  camera.getWorldDirection(forwardDir);
  rightDir.crossVectors(forwardDir, upAxis).normalize();

  moveVec.set(0, 0, 0);
  if (keys.has('KeyW')) moveVec.add(forwardDir);
  if (keys.has('KeyS')) moveVec.sub(forwardDir);
  if (keys.has('KeyD')) moveVec.add(rightDir);
  if (keys.has('KeyA')) moveVec.sub(rightDir);
  if (keys.has('KeyE')) moveVec.y += 1;
  if (keys.has('KeyQ')) moveVec.y -= 1;

  // джойстик: чем сильнее наклон, тем быстрее
  if (joyVecX !== 0 || joyVecY !== 0) {
    moveVec.addScaledVector(forwardDir, joyVecY);
    moveVec.addScaledVector(rightDir, joyVecX);
  }

  if (moveVec.lengthSq() > 0) {
    const mag = Math.min(1, moveVec.length());
    moveVec.normalize().multiplyScalar(speed * mag);
    camera.position.add(moveVec);
    userFlew = true;
  }
}

// ---------- отладка из консоли (не мешает игре) ----------
window.__cc = {
  game,
  camera,
  scene,
  player,
  rival,
  setSide,
  THREE,
  menu,
  getRoom: () => (room ? { ...room } : null),
  getSession: () => readSession(SESSION_HOST) || readSession(SESSION_GUEST),
  screenPos(x, z) {
    const v = new THREE.Vector3(x, 0, z).project(camera);
    return {
      x: ((v.x + 1) / 2) * window.innerWidth,
      y: ((1 - v.y) / 2) * window.innerHeight,
    };
  },
};

// ---------- ресайз ----------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  // повернули телефон — переставляем камеру, если игрок её ещё не трогал
  if (camMode === 'free' && !userFlew && !introOn) placeCameraForSide();
});

// ---------- цикл ----------
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  updateIntro(dt);
  updateJoystickVisibility();
  game.update(dt);
  player.update(dt);
  rival.update(dt);
  updateFly(dt);

  if (camMode === 'fixed') {
    const k = viewScale();
    camera.up.set(0, 1, 0);
    camera.position.set(
      0,
      FIXED_TARGET.y + 16 * fixedZoom * k,
      sideSign() * 12.5 * fixedZoom * k
    );
    camera.lookAt(FIXED_TARGET);
  } else if (camMode === 'top') {
    camera.up.set(0, 0, playerSide === 'w' ? 1 : -1);
    camera.position.copy(TOP_TARGET).addScaledVector(TOP_OFFSET, topZoom);
    camera.lookAt(TOP_TARGET);
  } else if (introOn) {
    camera.up.set(0, 1, 0);
    applyIntroCamera(introTime);
  }

  renderer.render(scene, camera);
});
