import * as THREE from 'three';

// Шахматные фигуры: низкополигональные, процедурные, с обводкой.
// Белые — как игрок, чёрные — как соперник.

const WHITE = 0xe6e6e6;
const BLACK = 0x343842;
const OUTLINE_WHITE = 0x2a2a2e;
const OUTLINE_BLACK = 0x8ea0c4;
const THICK = 0.035;

const whiteMat = new THREE.MeshToonMaterial({ color: WHITE });
const blackMat = new THREE.MeshToonMaterial({ color: BLACK });
const whiteOutlineMat = new THREE.MeshBasicMaterial({
  color: OUTLINE_WHITE,
  side: THREE.BackSide,
});
const blackOutlineMat = new THREE.MeshBasicMaterial({
  color: OUTLINE_BLACK,
  side: THREE.BackSide,
});

function cyl(rt, rb, h, seg = 18) {
  return new THREE.CylinderGeometry(rt, rb, h, seg);
}
function sph(r, seg = 16) {
  return new THREE.SphereGeometry(r, seg, Math.max(8, seg - 2));
}
function box(w, h, d) {
  return new THREE.BoxGeometry(w, h, d);
}
function cone(r, h, seg = 14) {
  return new THREE.ConeGeometry(r, h, seg);
}

// ---------- формы ----------
// Каждая фигура — набор примитивов, низ на y=0.

function makePawn(add) {
  add(cyl(0.21, 0.26, 0.1), 0, 0.05, 0);
  add(cyl(0.11, 0.21, 0.34), 0, 0.27, 0);
  add(sph(0.12), 0, 0.5, 0);
  add(sph(0.16), 0, 0.64, 0);
}

function makeRook(add) {
  add(cyl(0.24, 0.28, 0.1), 0, 0.05, 0);
  add(cyl(0.19, 0.24, 0.4), 0, 0.3, 0);
  add(cyl(0.28, 0.24, 0.12), 0, 0.56, 0);

  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    add(box(0.11, 0.16, 0.11), Math.cos(a) * 0.21, 0.7, Math.sin(a) * 0.21);
  }
}

function makeKnight(add) {
  add(cyl(0.24, 0.27, 0.1), 0, 0.05, 0);
  add(cyl(0.2, 0.24, 0.22), 0, 0.21, 0);

  // голова коня — плоский силуэт, выдавленный в толщину
  const s = new THREE.Shape();
  s.moveTo(-0.17, 0);
  s.lineTo(-0.2, 0.34);
  s.lineTo(-0.13, 0.52);
  s.lineTo(-0.07, 0.67);
  s.lineTo(0.02, 0.75);
  s.lineTo(0.08, 0.92); // ухо
  s.lineTo(0.15, 0.75);
  s.lineTo(0.22, 0.68);
  s.lineTo(0.34, 0.5); // переносица
  s.lineTo(0.36, 0.39); // нос
  s.lineTo(0.25, 0.3); // пасть
  s.lineTo(0.14, 0.29); // подбородок
  s.lineTo(0.12, 0.16); // горло
  s.lineTo(0.17, 0); // грудь
  s.lineTo(-0.17, 0);

  const headGeo = new THREE.ExtrudeGeometry(s, { depth: 0.24, bevelEnabled: false });
  headGeo.translate(0, 0, -0.12);
  headGeo.scale(0.9, 0.85, 1);

  // центрируем, чтобы обводка росла равномерно
  headGeo.computeBoundingBox();
  const bb = headGeo.boundingBox;
  const headH = bb.max.y - bb.min.y;
  headGeo.translate(-(bb.min.x + bb.max.x) / 2, -headH / 2, 0);

  add(headGeo, 0, 0.22 + headH / 2, 0, { ry: -Math.PI / 2 });
}

function makeBishop(add) {
  add(cyl(0.24, 0.27, 0.1), 0, 0.05, 0);
  add(cyl(0.11, 0.22, 0.4), 0, 0.3, 0);
  add(cyl(0.16, 0.11, 0.08), 0, 0.52, 0);

  // Митра: округлая (тело вращения), сужается кверху, сверху шарик.
  const prof = [
    new THREE.Vector2(0.02, 0.0),
    new THREE.Vector2(0.15, 0.0),
    new THREE.Vector2(0.185, 0.06),
    new THREE.Vector2(0.195, 0.15),
    new THREE.Vector2(0.18, 0.25),
    new THREE.Vector2(0.14, 0.33),
    new THREE.Vector2(0.085, 0.4),
    new THREE.Vector2(0.04, 0.45),
    new THREE.Vector2(0.0, 0.48),
  ];
  add(new THREE.LatheGeometry(prof, 22), 0, 0.52, 0);
  add(sph(0.055), 0, 0.52 + 0.48, 0); // шарик наверху
}

function makeQueen(add) {
  add(cyl(0.25, 0.28, 0.1), 0, 0.05, 0);
  add(cyl(0.12, 0.23, 0.44), 0, 0.32, 0);
  add(cyl(0.19, 0.13, 0.09), 0, 0.57, 0);
  add(cyl(0.17, 0.15, 0.1), 0, 0.66, 0);

  // корона: острые зубцы, без шариков
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    add(cone(0.045, 0.24), Math.cos(a) * 0.13, 0.8, Math.sin(a) * 0.13, {
      rz: -Math.cos(a) * 0.22,
      rx: Math.sin(a) * 0.22,
    });
  }
  add(cone(0.05, 0.3), 0, 0.84, 0);
}

function makeKing(add) {
  add(cyl(0.25, 0.29, 0.1), 0, 0.05, 0);
  add(cyl(0.13, 0.24, 0.48), 0, 0.34, 0);
  add(cyl(0.2, 0.14, 0.09), 0, 0.61, 0);
  add(sph(0.145), 0, 0.7, 0);

  // крест
  add(box(0.06, 0.26, 0.06), 0, 0.9, 0);
  add(box(0.18, 0.06, 0.06), 0, 0.92, 0);
}

const SHAPES = {
  p: makePawn,
  r: makeRook,
  n: makeKnight,
  b: makeBishop,
  q: makeQueen,
  k: makeKing,
};

// ---------- снайперка у слона ----------

const GUN_BODY = 0x5b616c;
const GUN_DARK = 0x2b2e35;

function addSniper(group) {
  const bodyMat = new THREE.MeshToonMaterial({ color: GUN_BODY });
  const darkMat = new THREE.MeshToonMaterial({ color: GUN_DARK });
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0x14161a, side: THREE.BackSide });

  // висит на спине, вплотную к телу; приклад поднят над доской
  const rifle = new THREE.Group();
  rifle.position.set(0.0, 0.28, -0.2);
  rifle.rotation.set(0.15, 0.25, 0.5);

  const part = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    const ghost = new THREE.Mesh(geo, outlineMat);
    ghost.scale.setScalar(1 + THICK);
    ghost.renderOrder = -1;
    m.add(ghost);
    rifle.add(m);
    return m;
  };

  part(box(0.07, 0.18, 0.09), darkMat, 0, 0.09, 0); // приклад
  part(box(0.05, 0.16, 0.06), bodyMat, 0, 0.24, 0); // корпус
  part(cyl(0.012, 0.012, 0.34), darkMat, 0, 0.47, 0); // ствол
  part(cyl(0.02, 0.02, 0.05), bodyMat, 0, 0.655, 0); // дульный тормоз
  part(cyl(0.024, 0.024, 0.14), darkMat, 0, 0.3, 0.06); // оптика
  part(box(0.04, 0.08, 0.05), bodyMat, 0, 0.14, -0.05); // магазин
  part(box(0.03, 0.07, 0.04), darkMat, 0, 0.14, 0.05); // рукоять

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.69, 0);
  rifle.add(muzzle);

  group.add(rifle);
  group.userData.rifle = rifle;
  group.userData.muzzle = muzzle;
}

// type: 'p' | 'r' | 'n' | 'b' | 'q' | 'k'
export function createPiece(type, isWhite) {
  const group = new THREE.Group();
  const material = isWhite ? whiteMat : blackMat;
  const outlineMat = isWhite ? whiteOutlineMat : blackOutlineMat;

  const add = (geo, x, y, z, opts = {}) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;

    const ghost = new THREE.Mesh(geo, outlineMat);
    ghost.scale.setScalar(1 + THICK);
    ghost.renderOrder = -1;
    m.add(ghost);

    group.add(m);
    return m;
  };

  SHAPES[type](add);
  if (type === 'b') addSniper(group);
  return group;
}
