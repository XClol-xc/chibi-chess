import * as THREE from 'three';
import { Chess } from 'chess.js';
import { createPiece } from './pieces.js';
import { search, quickScore, toMove } from './engine.js';

// Логика партии: фигуры на доске, выбор, подсветка ходов, анимация, бот.

const FILES = 'abcdefgh';

const MOVE_COLOR = 0x7aa2ff;
const CAPTURE_COLOR = 0xff9d8a;
const LAST_COLOR = 0xffd166;
const CHECK_COLOR = 0xff4d4d;

const BOT_DELAY = 220; // пауза перед «размышлением», чтобы ход успел проиграться

// уровни бота: глубина и бюджет времени
const LEVELS = {
  easy: { depth: 1, time: 120 },
  normal: { depth: 3, time: 400 },
  hard: { depth: 5, time: 700 },
};

// оценка хода игрока: разница в сотых пешки между лучшим и сыгранным
const MARKS = {
  brilliant: { sym: '!!', text: 'Блестящий ход', cls: 'brilliant' },
  good: { sym: '!', text: 'Хороший ход', cls: 'good' },
  best: { sym: '', text: 'Лучший ход', cls: 'best' },
  ok: { sym: '', text: 'Нормальный ход', cls: 'ok' },
  inaccuracy: { sym: '?!', text: 'Неточность', cls: 'inaccuracy' },
  mistake: { sym: '?', text: 'Ошибка', cls: 'mistake' },
  blunder: { sym: '??', text: 'Зевок', cls: 'blunder' },
};

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function markFor(delta) {
  if (delta <= 20) return MARKS.good;
  if (delta <= 60) return MARKS.ok;
  if (delta <= 140) return MARKS.inaccuracy;
  if (delta <= 350) return MARKS.mistake;
  return MARKS.blunder;
}

function squarePos(square) {
  const col = FILES.indexOf(square[0]);
  const row = parseInt(square[1], 10) - 1;
  // файл a — справа от белого игрока, как на настоящей доске
  return new THREE.Vector3(3.5 - col, 0, row - 3.5);
}

function posToSquare(x, z) {
  const col = Math.round(3.5 - x);
  const row = Math.round(z + 3.5);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  return FILES[col] + (row + 1);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function createGame({ scene, camera, canvas, statusEl, judgeEl, movesEl }) {
  const chess = new Chess();

  const piecesGroup = new THREE.Group();
  scene.add(piecesGroup);

  const hlGroup = new THREE.Group();
  scene.add(hlGroup);

  // эффекты (трассер слона-снайпера и т.п.)
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const effects = [];

  const pieces = new Map(); // square -> mesh

  const matMove = new THREE.MeshBasicMaterial({
    color: MOVE_COLOR,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  const matCapture = new THREE.MeshBasicMaterial({
    color: CAPTURE_COLOR,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const matSelect = new THREE.MeshBasicMaterial({
    color: MOVE_COLOR,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const matLast = new THREE.MeshBasicMaterial({
    color: LAST_COLOR,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const matCheck = new THREE.MeshBasicMaterial({
    color: CHECK_COLOR,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });

  // ---------- состояние ----------

  let playerSide = 'w';
  let botSide = 'b';
  let botLevel = LEVELS.normal;
  let thinking = false;
  let preScore = 0; // лучшая оценка до хода игрока, с его стороны
  let annotations = []; // индекс полухода -> {sym, text, cls} | null

  // сеть: solo — обычная игра с ботом, host — хозяин комнаты,
  // guest — второй игрок, spectator — зритель
  let netKind = 'solo';
  let netSide = 'w'; // чья сторона у гостя
  let roomMode = 'bot'; // 'bot' | 'pvp'
  let netSendMove = null;
  let onState = null;
  let remoteHistory = null; // список SAN для гостя/зрителя

  const otherSide = (s) => (s === 'w' ? 'b' : 'w');

  function mySide() {
    if (netKind === 'guest') return netSide;
    if (netKind === 'spectator') return null;
    return playerSide;
  }

  // ---------- фигуры ----------

  function addPiece(color, type, square) {
    const mesh = createPiece(type, color === 'w');
    const p = squarePos(square);
    mesh.position.set(p.x, 0, p.z);
    mesh.rotation.y = color === 'w' ? 0 : Math.PI;
    mesh.userData.isPiece = true;
    mesh.userData.piece = { square, type, color };
    piecesGroup.add(mesh);
    pieces.set(square, mesh);
    return mesh;
  }

  function removeMesh(mesh) {
    if (!mesh) return;
    piecesGroup.remove(mesh);
  }

  function removePiece(square) {
    const mesh = pieces.get(square);
    if (!mesh) return;
    pieces.delete(square);
    removeMesh(mesh);
  }

  function buildFromBoard() {
    for (const mesh of pieces.values()) removeMesh(mesh);
    pieces.clear();

    for (const row of chess.board()) {
      for (const p of row) {
        if (!p) continue;
        addPiece(p.color, p.type, p.square);
      }
    }
  }

  // ---------- подсветка ----------

  function clearHighlights() {
    for (const c of [...hlGroup.children]) {
      hlGroup.remove(c);
      if (c.geometry) c.geometry.dispose();
    }
  }

  function flat(geo, material, square, y = 0.012) {
    const p = squarePos(square);
    const m = new THREE.Mesh(geo, material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(p.x, y, p.z);
    hlGroup.add(m);
    return m;
  }

  let lastFrom = null;
  let lastTo = null;

  function showLastMove() {
    if (!lastFrom) return;
    flat(new THREE.PlaneGeometry(0.92, 0.92), matLast, lastFrom, 0.008);
    flat(new THREE.PlaneGeometry(0.92, 0.92), matLast, lastTo, 0.008);
  }

  function drawCheck() {
    if (!chess.isCheck()) return;
    for (const row of chess.board()) {
      for (const p of row) {
        if (p && p.type === 'k' && p.color === chess.turn()) {
          flat(new THREE.PlaneGeometry(0.92, 0.92), matCheck, p.square, 0.006);
        }
      }
    }
  }

  // ---------- выбор ----------

  let selected = null;
  let legalTargets = new Map(); // square -> move[]
  let busy = false;

  function canPlay() {
    if (busy || thinking || chess.isGameOver()) return false;
    const side = mySide();
    if (!side) return false;
    return chess.turn() === side;
  }

  function select(square) {
    if (!canPlay()) return;
    const piece = chess.get(square);
    if (!piece || piece.color !== mySide()) return;

    selected = square;
    legalTargets = new Map();

    for (const m of chess.moves({ square, verbose: true })) {
      if (!legalTargets.has(m.to)) legalTargets.set(m.to, []);
      legalTargets.get(m.to).push(m);
    }

    clearHighlights();
    showLastMove();
    drawCheck();

    flat(new THREE.PlaneGeometry(0.92, 0.92), matSelect, square, 0.01);

    for (const [to, list] of legalTargets) {
      if (list.some((m) => m.captured)) {
        flat(new THREE.RingGeometry(0.28, 0.4, 28), matCapture, to);
      } else {
        flat(new THREE.CircleGeometry(0.14, 20), matMove, to);
      }
    }
  }

  function clearSelection() {
    selected = null;
    legalTargets = new Map();
    clearHighlights();
    showLastMove();
    drawCheck();
  }

  // ---------- анимация ----------

  const tweens = [];

  // слон-снайпер: трассер из дула к цели + вспышка
  function spawnShot(mesh, fromSquare, toSquare) {
    let a;
    const muzzle = mesh && mesh.userData.muzzle;
    if (muzzle) {
      mesh.updateMatrixWorld(true);
      a = muzzle.getWorldPosition(new THREE.Vector3());
    } else {
      a = squarePos(fromSquare).clone();
      a.y = 0.62;
    }
    const b = squarePos(toSquare).clone();
    b.y = 0.42;

    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 0.001) return;

    const mat = new THREE.MeshBasicMaterial({
      color: 0xfff2a8,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 6), mat);
    beam.position.copy(a).add(b).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );

    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flash = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 0), flashMat);
    flash.position.copy(a);

    fxGroup.add(beam);
    fxGroup.add(flash);
    effects.push({ beam, mat, flash, flashMat, t: 0, dur: 0.34 });
  }

  // кватернион, наводящий ствол (локальная +Y) на клетку из точки localBase
  function aimQuaternion(mesh, toSquare, localBase) {
    const rifle = mesh && mesh.userData.rifle;
    if (!rifle) return null;
    mesh.updateMatrixWorld(true);
    const base = mesh.localToWorld(localBase.clone());
    const target = squarePos(toSquare).clone();
    target.y = 0.35;
    const dir = target.sub(base);
    if (dir.lengthSq() < 1e-6) return null;
    dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), -mesh.rotation.y);
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  }

  // демо для ручной проверки: слон поднимает ствол, наводится, стреляет
  function demoSnipe(from, to) {
    const mesh = pieces.get(from);
    if (!mesh) return false;
    const rifle = mesh.userData.rifle;
    if (!rifle) return false;

    const basePos = rifle.position.clone();
    const baseQ = rifle.quaternion.clone();
    const aimPos = new THREE.Vector3(0.16, 0.46, -0.02);
    const aimQ = aimQuaternion(mesh, to, aimPos);
    if (!aimQ) return false;

    const t0 = performance.now();
    const dur = 450;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = k * k * (3 - 2 * k);
      rifle.position.lerpVectors(basePos, aimPos, e);
      rifle.quaternion.slerpQuaternions(baseQ, aimQ, e);
      if (k < 1) {
        requestAnimationFrame(step);
      } else {
        setTimeout(() => {
          applyMove({ from, to });
          setTimeout(() => {
            rifle.position.copy(basePos);
            rifle.quaternion.copy(baseQ);
          }, 320);
        }, 200);
      }
    };
    requestAnimationFrame(step);
    return true;
  }

  function clearEffects() {
    for (const fx of effects) {
      fxGroup.remove(fx.beam);
      fxGroup.remove(fx.flash);
      fx.beam.geometry.dispose();
      fx.mat.dispose();
      fx.flash.geometry.dispose();
      fx.flashMat.dispose();
    }
    effects.length = 0;
  }

  function tween(mesh, target, dur, onDone) {
    tweens.push({
      mesh,
      from: mesh.position.clone(),
      to: target.clone(),
      t: 0,
      dur,
      onDone,
      hop: dur > 0.18,
    });
    busy = true;
  }

  function update(dt) {
    if (effects.length) {
      for (let i = effects.length - 1; i >= 0; i--) {
        const fx = effects[i];
        fx.t += dt;
        const k = Math.min(1, fx.t / fx.dur);
        fx.mat.opacity = 0.95 * (1 - k);
        fx.flashMat.opacity = 0.9 * (1 - k);
        fx.flash.scale.setScalar(1 + k * 1.8);
        if (k >= 1) {
          fxGroup.remove(fx.beam);
          fxGroup.remove(fx.flash);
          fx.beam.geometry.dispose();
          fx.mat.dispose();
          fx.flash.geometry.dispose();
          fx.flashMat.dispose();
          effects.splice(i, 1);
        }
      }
    }
    if (!tweens.length) return;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      const e = k * k * (3 - 2 * k);
      tw.mesh.position.lerpVectors(tw.from, tw.to, e);
      if (tw.hop) tw.mesh.position.y = Math.sin(Math.PI * k) * 0.18;
      if (k >= 1) {
        tw.mesh.position.copy(tw.to);
        tweens.splice(i, 1);
        if (tw.onDone) tw.onDone();
      }
    }
    if (!tweens.length) busy = false;
  }

  // ---------- ход ----------

  function moveMeshes(move) {
    const { from, to } = move;
    const mesh = pieces.get(from);

    // слон бьёт с дистанции 4+ — выстрел
    if (
      mesh &&
      move.captured &&
      mesh.userData.piece.type === 'b' &&
      Math.abs(parseInt(to[1], 10) - parseInt(from[1], 10)) >= 4
    ) {
      spawnShot(mesh, from, to);
    }

    if (mesh) pieces.delete(from);

    if (move.flags.includes('e')) {
      removePiece(to[0] + from[1]);
    } else if (move.captured) {
      removePiece(to);
    }

    if (move.flags.includes('k')) {
      const rank = to[1];
      const rook = pieces.get('h' + rank);
      if (rook) {
        pieces.delete('h' + rank);
        pieces.set('f' + rank, rook);
        rook.userData.piece.square = 'f' + rank;
        tween(rook, squarePos('f' + rank), 0.2);
      }
    } else if (move.flags.includes('q')) {
      const rank = to[1];
      const rook = pieces.get('a' + rank);
      if (rook) {
        pieces.delete('a' + rank);
        pieces.set('d' + rank, rook);
        rook.userData.piece.square = 'd' + rank;
        tween(rook, squarePos('d' + rank), 0.2);
      }
    }

    if (mesh) {
      pieces.set(to, mesh);
      mesh.userData.piece.square = to;
      tween(mesh, squarePos(to), 0.22, () => {
        if (move.promotion) {
          removeMesh(mesh);
          pieces.delete(to);
          addPiece(move.color, move.promotion, to);
        }
      });
    }

    lastFrom = from;
    lastTo = to;
    clearSelection();
  }

  function applyMove({ from, to, promotion }) {
    const legal = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (!legal.length) return null;

    const promo = legal.some((m) => m.promotion) ? promotion || 'q' : undefined;

    let move;
    try {
      move = chess.move({ from, to, promotion: promo });
    } catch (err) {
      return null;
    }
    if (!move) return null;

    moveMeshes(move);
    return move;
  }

  // ---------- статус и список ходов ----------

  function setStatus(text) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.classList.toggle('show', text !== '');
  }

  function updateStatus() {
    if (chess.isCheckmate()) {
      setStatus(chess.turn() === 'w' ? 'Мат! Победили чёрные' : 'Мат! Победили белые');
      return;
    }
    if (chess.isStalemate()) {
      setStatus('Пат — ничья');
      return;
    }
    if (chess.isDraw()) {
      setStatus('Ничья');
      return;
    }
    if (thinking) setStatus('Соперник думает…');
    else setStatus(chess.isCheck() ? 'Шах!' : '');
  }

  function renderMoves() {
    if (!movesEl) return;
    const history = remoteHistory || chess.history();
    let html = '';

    for (let i = 0; i < history.length; i += 2) {
      const n = i / 2 + 1;
      html += `<div class="mvline"><span class="num">${n}.</span>`;

      const wa = annotations[i];
      html += `<span class="san">${esc(history[i])}</span>`;
      if (wa && wa.sym) html += `<span class="ann ${wa.cls}">${wa.sym}</span>`;

      const b = history[i + 1];
      if (b) {
        const ba = annotations[i + 1];
        html += `<span class="san">${esc(b)}</span>`;
        if (ba && ba.sym) html += `<span class="ann ${ba.cls}">${ba.sym}</span>`;
      }

      html += '</div>';
    }

    movesEl.innerHTML = html;
    movesEl.scrollTop = movesEl.scrollHeight;
  }

  let judgeTimer = null;

  function showJudge(mark, delta) {
    if (!judgeEl) return;
    judgeEl.className = '';
    // перезапуск анимации
    void judgeEl.offsetWidth;

    const bad = mark.cls === 'inaccuracy' || mark.cls === 'mistake' || mark.cls === 'blunder';
    const pawns = bad ? `<small>−${(delta / 100).toFixed(1)}</small>` : '';
    judgeEl.innerHTML = mark.sym
      ? `<b>${mark.sym}</b> ${esc(mark.text)}${pawns}`
      : `${esc(mark.text)}${pawns}`;
    judgeEl.classList.add('show', mark.cls);

    clearTimeout(judgeTimer);
    judgeTimer = setTimeout(() => judgeEl.classList.remove('show'), 2400);
  }

  // ---------- оценка ходов ----------

  // фигура после хода под боем более дешёвой фигуры — похоже на жертву
  function isSacrifice(move) {
    if (!move || !move.to) return false;

    const piece = chess.get(move.to);
    if (!piece || !PIECE_VALUE[piece.type]) return false;

    const attackers = chess.attackers(move.to, chess.turn());
    if (!attackers.length) return false;

    const cheapest = Math.min(
      ...attackers.map((sq) => {
        const a = chess.get(sq);
        return a && PIECE_VALUE[a.type] ? PIECE_VALUE[a.type] : 9999;
      })
    );

    return cheapest < PIECE_VALUE[piece.type];
  }

  function annotatePlayerMove(ply, move) {
    if (ply < 0) return;

    if (chess.isCheckmate()) {
      annotations[ply] = MARKS.brilliant;
      showJudge(MARKS.brilliant, 0);
      return;
    }
    if (chess.isGameOver()) return;

    const afterView = -quickScore(chess, 250);
    const delta = Math.max(0, preScore - afterView);

    let mark;
    if (delta <= 20) {
      // блестящий: лучший ход с жертвой, при этом позиция не становится проигранной
      if (afterView > -120 && isSacrifice(move)) mark = MARKS.brilliant;
      else if (move.captured || move.promotion || /[+#]/.test(move.san)) mark = MARKS.good;
      else mark = MARKS.best;
    } else {
      mark = markFor(delta);
    }

    annotations[ply] = mark;
    if (mark.cls !== 'ok') showJudge(mark, delta);
  }

  // ---------- бот ----------

  let botTimer = null;

  function scheduleBot() {
    if (!botSide) return;
    if (chess.isGameOver()) return;
    if (chess.turn() !== botSide) return;

    thinking = true;
    updateStatus();

    clearTimeout(botTimer);
    botTimer = setTimeout(runBot, BOT_DELAY);
  }

  function runBot() {
    if (chess.isGameOver() || chess.turn() !== botSide) {
      thinking = false;
      updateStatus();
      return;
    }

    const res = search(chess, { depth: botLevel.depth, timeMs: botLevel.time });
    thinking = false;

    if (!res) {
      updateStatus();
      return;
    }

    const mv = toMove(res.move);
    if (!applyMove(mv)) {
      const fallback = chess.moves({ verbose: true })[0];
      if (fallback) {
        applyMove({ from: fallback.from, to: fallback.to, promotion: fallback.promotion });
      }
    }
    updateStatus();
    renderMoves();
    emitState();

    if (chess.isGameOver()) return;

    // готовим оценку уже для хода игрока
    setTimeout(preparePlayerEval, 40);
  }

  function preparePlayerEval() {
    if (chess.isGameOver()) return;
    if (chess.turn() !== playerSide) return;
    preScore = quickScore(chess, 250);
  }

  // ---------- клики ----------

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();

  function pickPiece(cx, cy) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    const hits = raycaster.intersectObjects(piecesGroup.children, true);
    if (!hits.length) return null;

    let o = hits[0].object;
    while (o && !o.userData.isPiece) o = o.parent;
    return o || null;
  }

  function pickSquare(cx, cy) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    if (!raycaster.ray.intersectPlane(plane, hitPoint)) return null;
    return posToSquare(hitPoint.x, hitPoint.z);
  }

  function handleTap(cx, cy) {
    if (!canPlay()) return;

    const hit = pickPiece(cx, cy);
    const square = hit ? hit.userData.piece.square : pickSquare(cx, cy);
    if (!square) return;

    if (selected) {
      if (square === selected) {
        clearSelection();
        return;
      }
      if (legalTargets.has(square)) {
        if (netKind === 'guest') {
          if (netSendMove) netSendMove({ from: selected, to: square });
          clearSelection();
          return;
        }

        const move = applyMove({ from: selected, to: square });
        if (!move) return;

        annotatePlayerMove(chess.history().length - 1, move);
        renderMoves();
        updateStatus();
        emitState();

        if (!chess.isGameOver()) scheduleBot();
        return;
      }
      if (hit && hit.userData.piece.color === mySide()) {
        select(square);
        return;
      }
      clearSelection();
      return;
    }

    if (hit && hit.userData.piece.color === mySide()) select(square);
  }

  let down = null;

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const ms = performance.now() - down.t;
    down = null;
    if (moved > 12 || ms > 700) return;
    handleTap(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointercancel', () => {
    down = null;
  });

  // ---------- новая партия ----------

  function newGame(side) {
    playerSide = side === 'b' ? 'b' : 'w';
    botSide = roomMode === 'pvp' ? null : playerSide === 'w' ? 'b' : 'w';

    clearTimeout(botTimer);
    clearTimeout(judgeTimer);
    if (judgeEl) judgeEl.classList.remove('show');

    chess.reset();
    lastFrom = null;
    lastTo = null;
    remoteHistory = null;
    clearSelection();
    busy = false;
    thinking = false;
    tweens.length = 0;
    clearEffects();
    annotations = [];
    preScore = 0;
    if (movesEl) movesEl.innerHTML = '';

    buildFromBoard();
    updateStatus();

    if (botSide && chess.turn() === botSide) {
      scheduleBot();
    } else if (netKind !== 'guest' && netKind !== 'spectator') {
      preparePlayerEval();
    }

    emitState();
  }

  function setPlayerSide(side) {
    newGame(side);
  }

  function setLevel(level) {
    botLevel = LEVELS[level] || LEVELS.normal;
  }

  // ---------- сеть ----------

  function setNet({ kind, side, mode, sendMove }) {
    netKind = kind || 'solo';
    if (side === 'w' || side === 'b') netSide = side;
    if (mode) roomMode = mode;
    netSendMove = sendMove || null;

    if (netKind === 'host') {
      botSide = roomMode === 'pvp' ? null : otherSide(playerSide);
    } else if (netKind === 'guest' || netKind === 'spectator') {
      botSide = null;
    }

    clearSelection();
    updateStatus();
  }

  function setOnState(cb) {
    onState = cb;
  }

  function buildState() {
    return {
      v: 1,
      mode: roomMode,
      hostSide: playerSide,
      fen: chess.fen(),
      hist: remoteHistory || chess.history(),
      last: lastFrom ? [lastFrom, lastTo] : null,
      ann: annotations.map((a) => (a ? { sym: a.sym, cls: a.cls, text: a.text } : null)),
    };
  }

  function emitState() {
    if (!onState) return;
    if (netKind !== 'host') return;
    onState(buildState());
  }

  const MARKS_BY_CLS = {};
  for (const k in MARKS) MARKS_BY_CLS[MARKS[k].cls] = MARKS[k];

  function applyRemoteState(state) {
    if (netKind === 'host') return;
    if (!state || !state.fen) return;

    try {
      chess.load(state.fen);
    } catch {
      return;
    }

    remoteHistory = Array.isArray(state.hist) ? state.hist.slice() : [];
    annotations = (state.ann || []).map((a) => (a && MARKS_BY_CLS[a.cls] ? MARKS_BY_CLS[a.cls] : null));
    lastFrom = state.last ? state.last[0] : null;
    lastTo = state.last ? state.last[1] : null;

    tweens.length = 0;
    clearEffects();
    busy = false;
    thinking = false;
    preScore = 0;

    if (state.mode) roomMode = state.mode;
    if (state.mode === 'pvp') {
      // гость играет за сторону, которая не у хоста
      netSide = state.hostSide === 'w' ? 'b' : 'w';
    }

    clearSelection();
    buildFromBoard();
    renderMoves();
    updateStatus();
  }

  // ---------- восстановление партии после перезагрузки (хост) ----------
  function restoreState(state) {
    if (!state || !state.fen) {
      newGame(playerSide);
      return;
    }

    clearTimeout(botTimer);
    clearTimeout(judgeTimer);
    if (judgeEl) judgeEl.classList.remove('show');

    chess.reset();
    const hist = Array.isArray(state.hist) ? state.hist : [];
    for (const san of hist) {
      try {
        if (!chess.move(san)) break;
      } catch {
        break;
      }
    }

    // оценок ровно столько же, сколько доигранных ходов
    const played = chess.history().length;
    annotations = (state.ann || []).map((a) => (a && MARKS_BY_CLS[a.cls] ? MARKS_BY_CLS[a.cls] : null));
    annotations = annotations.slice(0, played);
    while (annotations.length < played) annotations.push(null);

    lastFrom = state.last ? state.last[0] : null;
    lastTo = state.last ? state.last[1] : null;
    remoteHistory = null;
    tweens.length = 0;
    clearEffects();
    busy = false;
    thinking = false;
    preScore = 0;
    if (state.mode) roomMode = state.mode;

    clearSelection();
    buildFromBoard();
    renderMoves();
    updateStatus();
    preparePlayerEval();
    emitState();
    if (botSide && chess.turn() === botSide) scheduleBot();
  }

  // ход, пришедший от гостя (вызывает хост)
  function applyRemoteMove(move) {
    if (netKind !== 'host') return false;
    if (!move || !move.from || !move.to) return false;
    const applied = applyMove({ from: move.from, to: move.to, promotion: move.promotion });
    if (!applied) return false;
    renderMoves();
    updateStatus();
    emitState();
    if (!chess.isGameOver()) scheduleBot();
    return true;
  }

  buildFromBoard();
  updateStatus();
  preparePlayerEval();

  return {
    update,
    reset: () => newGame(playerSide),
    setPlayerSide,
    setLevel,
    setNet,
    setOnState,
    applyRemoteState,
    restoreState,
    applyRemoteMove,
    buildState,
    emitState,
    demoSnipe,
    getDebug: () => ({
      netKind,
      netSide,
      roomMode,
      turn: chess.turn(),
      canPlay: canPlay(),
      selected,
    }),
    chess,
  };
}


