import * as THREE from 'three';

// Игрок-чибик: без ног, без шеи, руки — кружки.
// Сидит на стуле за доской, как на турнире.
// Цвета взяты со скина: белый + серая шапка.

const PALETTE = {
  white: 0xe8e8e8,
  grey: 0x515151,
  greyDark: 0x3b3b3b,
  greyLight: 0x8f8f8f,
  eyes: 0x575757,
  wood: 0x8a6a4a,
  woodDark: 0x5f4630,
};

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);

const WAVE_DUR = 1.8;

export function createChibi(options = {}) {
  const uniform = options.color ?? PALETTE.white;
  const scale = options.scale ?? 1;
  let outlineColor = options.outlineColor ?? 0x2a2a2e;
  let outlineThick = options.outlineThick ?? 0.03;

  const group = new THREE.Group();

  // тело + голова + руки в отдельной подгруппе: стул остаётся на месте,
  // а чибик может вставать и прыгать сам
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const uniformMat = new THREE.MeshToonMaterial({ color: uniform });
  const skinMat = new THREE.MeshToonMaterial({ color: PALETTE.white });
  const capMat = new THREE.MeshToonMaterial({ color: PALETTE.grey });
  const capDarkMat = new THREE.MeshToonMaterial({ color: PALETTE.greyDark });
  const eyeMat = new THREE.MeshBasicMaterial({ color: PALETTE.eyes });
  const woodMat = new THREE.MeshToonMaterial({ color: PALETTE.wood });
  const woodDarkMat = new THREE.MeshToonMaterial({ color: PALETTE.woodDark });

  // ---------- стул ----------
  const SEAT_Y = 1.0;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 1.25), woodMat);
  seat.position.y = SEAT_Y;
  group.add(seat);

  const legGeo = new THREE.CylinderGeometry(0.055, 0.055, SEAT_Y, 12);
  const legs = [];
  [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].forEach(([x, z]) => {
    const leg = new THREE.Mesh(legGeo, woodDarkMat);
    leg.position.set(x, SEAT_Y / 2, z);
    group.add(leg);
    legs.push(leg);
  });

  const back = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.1, 0.12), woodMat);
  back.position.set(0, SEAT_Y + 0.62, -0.58);
  group.add(back);

  // ---------- тело ----------
  const BODY_H = 0.95;
  const BODY_Y = SEAT_Y + 0.07 + BODY_H / 2;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.56, BODY_H, 30), uniformMat);
  body.position.y = BODY_Y;
  bodyGroup.add(body);

  // ---------- голова ----------
  const HEAD_R = 0.6;
  const HEAD_Y = SEAT_Y + 0.07 + BODY_H + HEAD_R * 0.82;
  const head = new THREE.Group();
  head.position.y = HEAD_Y;
  bodyGroup.add(head);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 40, 28), skinMat);
  head.add(headMesh);

  // глаза
  const eyeGeo = new THREE.SphereGeometry(0.072, 18, 14);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.scale.set(1, 1.3, 0.45);
  eyeR.scale.set(1, 1.3, 0.45);
  eyeL.position.set(-0.2, 0.07, HEAD_R * 0.9);
  eyeR.position.set(0.2, 0.07, HEAD_R * 0.9);
  head.add(eyeL, eyeR);

  // рот
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), eyeMat);
  mouth.scale.set(1.4, 0.4, 0.35);
  mouth.position.set(0, -0.17, HEAD_R * 0.86);
  head.add(mouth);

  // ---------- головной убор ----------
  const furMat = new THREE.MeshToonMaterial({ color: 0x6b6b6b });
  const furDarkMat = new THREE.MeshToonMaterial({ color: 0x474747 });
  const goldMat = new THREE.MeshToonMaterial({ color: 0xc9a227 });

  const hatGroup = new THREE.Group();
  head.add(hatGroup);

  function clearHat() {
    while (hatGroup.children.length) {
      const c = hatGroup.children.pop();
      if (c.geometry) c.geometry.dispose();
    }
  }

  function buildBeanie() {
    // наклон, чтобы сидела живее
    hatGroup.rotation.z = 0.11;
    hatGroup.rotation.x = -0.04;

    // купол — начинается выше глаз
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(HEAD_R * 1.07, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.46),
      furMat
    );
    dome.position.y = HEAD_R * 0.3;
    hatGroup.add(dome);

    // отворот
    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(HEAD_R * 1.12, HEAD_R * 1.14, 0.22, 36),
      furDarkMat
    );
    cuff.position.y = HEAD_R * 0.35;
    hatGroup.add(cuff);

    // помпон
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 16), furDarkMat);
    pom.position.y = HEAD_R * 1.33;
    hatGroup.add(pom);
  }

  function buildCrown() {
    // подняли выше, чтобы не наезжала на глаза
    const bandY = HEAD_R * 0.62;
    const BAND_H = 0.3;

    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(HEAD_R * 0.94, HEAD_R * 1.0, BAND_H, 36),
      capMat
    );
    band.position.y = bandY;
    hatGroup.add(band);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(HEAD_R * 1.04, HEAD_R * 1.04, 0.06, 36),
      capDarkMat
    );
    rim.position.y = bandY - BAND_H / 2;
    hatGroup.add(rim);

    const topRim = new THREE.Mesh(
      new THREE.CylinderGeometry(HEAD_R * 1.02, HEAD_R * 1.02, 0.05, 36),
      capDarkMat
    );
    topRim.position.y = bandY + BAND_H / 2;
    hatGroup.add(topRim);

    const points = 8;
    const CONE_H = 0.44;
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.075, CONE_H, 10), capDarkMat);
      cone.position.set(
        Math.cos(a) * HEAD_R * 0.93,
        bandY + BAND_H / 2 + CONE_H / 2,
        Math.sin(a) * HEAD_R * 0.93
      );
      cone.rotation.z = -Math.cos(a) * 0.16;
      cone.rotation.x = Math.sin(a) * 0.16;
      hatGroup.add(cone);
    }

    // камушки на ободе
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), goldMat);
      gem.position.set(Math.cos(a) * HEAD_R * 1.0, bandY + 0.03, Math.sin(a) * HEAD_R * 1.0);
      hatGroup.add(gem);
    }
  }

  let hatType = 'crown';

  const panMat = new THREE.MeshToonMaterial({ color: 0x5a606a });
  const panInnerMat = new THREE.MeshToonMaterial({ color: 0x3a3f47 });
  const panHandleMat = new THREE.MeshToonMaterial({ color: 0x8a5a3b });

  function buildPan() {
    // ручка уходит вбок, чтобы её было видно с любой стороны
    hatGroup.rotation.y = Math.PI / 2;
    hatGroup.rotation.z = 0.32;
    hatGroup.rotation.x = -0.12;

    const R = HEAD_R * 0.92;
    const panY = HEAD_R * 1.02;

    // сама сковорода лежит на макушке
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.95, 0.1, 30), panMat);
    pan.position.y = panY;
    hatGroup.add(pan);

    // тёмное нутро — чтобы читалось, что это посуда, а не диск
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.86, R * 0.82, 0.025, 30), panInnerMat);
    inner.position.y = panY + 0.058;
    hatGroup.add(inner);

    // ручка вбок
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.52), panHandleMat);
    handle.position.set(0, panY + 0.01, R + 0.22);
    handle.rotation.x = 0.05;
    hatGroup.add(handle);
  }
  function setHat(type) {
    hatType = type;
    clearHat();
    hatGroup.rotation.set(0, 0, 0);
    if (type === 'beanie') buildBeanie();
    else if (type === 'crown') buildCrown();
    else if (type === 'pan') buildPan();
  }

  // ��� ���⥫�: ��ନ �� ������ ⮫쪮 ������ � ���, ��� ��室�� �� ᢮���
  let headOnly = false;

  function setHeadOnly(on) {
    headOnly = !!on;
    seat.visible = !headOnly;
    back.visible = !headOnly;
    body.visible = !headOnly;
    for (const leg of legs) leg.visible = !headOnly;
    handL.visible = !headOnly;
    handR.visible = !headOnly;
    head.position.y = headOnly ? HEAD_R * 1.15 : HEAD_Y;
  }

  // ---------- руки-кружки ----------
  const HAND_R = 0.23;
  const handGeo = new THREE.SphereGeometry(HAND_R, 26, 18);
  const handL = new THREE.Mesh(handGeo, skinMat);
  const handR = new THREE.Mesh(handGeo, skinMat);
  handL.scale.set(1.05, 1, 0.4);
  handR.scale.set(1.05, 1, 0.4);

  const HAND_L_BASE = new THREE.Vector3(-0.78, BODY_Y + 0.08, 0.22);
  const HAND_R_BASE = new THREE.Vector3(0.78, BODY_Y + 0.08, 0.22);
  handL.position.copy(HAND_L_BASE);
  handR.position.copy(HAND_R_BASE);
  bodyGroup.add(handL, handR);

  // ---------- обводка ----------
  // ghost — дочерний объект меша, поэтому едет и масштабируется вместе с ним
  const outlineTargets = [body, headMesh, seat, back, handL, handR];
  let outlines = [];
  function rebuildOutline(thickness) {
    for (const o of outlines) {
      if (o.parent) o.parent.remove(o);
      o.material.dispose();
    }
    outlines = [];
    if (thickness <= 0) return;
    for (const m of outlineTargets) {
      const ghost = new THREE.Mesh(
        m.geometry,
        new THREE.MeshBasicMaterial({ color: outlineColor, side: THREE.BackSide })
      );
      ghost.scale.setScalar(1 + thickness);
      ghost.position.set(0, 0, 0);
      ghost.renderOrder = -1;
      m.add(ghost);
      outlines.push(ghost);
    }
  }

  // ---------- анимация ----------
  let t = 0;
  let waveP = -1;

  // поза: 0 = сидит, -SEAT_Y = стоит
  let poseOffset = 0;
  // рукопожатие: куда летит правая рука и насколько сильно
  let handTarget = null;
  let handWeight = 0;
  // наклон тела: покачивание при ходьбе и в покое
  let tiltX = 0;
  let tiltZ = 0;

  function update(dt) {
    t += dt;

    const breath = Math.sin(t * 1.7);
    body.position.y = BODY_Y + breath * 0.012 + poseOffset;
    body.scale.y = 1 + breath * 0.008;
    const headBaseY = headOnly ? HEAD_R * 1.15 : HEAD_Y;
    head.position.y = headBaseY + breath * 0.02 + poseOffset;

    // лёгкое живое покачивание + наклон от движения
    const idle = Math.sin(t * 0.8) * 0.014;
    bodyGroup.rotation.z = tiltZ + idle;
    bodyGroup.rotation.x = tiltX;

    // 0 — сидит, 1 — стоит: руки разводим в стороны и вперёд,
    // чтобы не проваливались сквозь стул при вставании
    const stand = clamp01(-poseOffset / SEAT_Y);
    const handOutX = 0.1 * stand;
    const handOutZ = 0.72 * stand;

    // холостое парение рук
    handL.position.y = HAND_L_BASE.y + poseOffset + Math.sin(t * 1.4 + 1) * 0.035;
    handL.position.x = HAND_L_BASE.x - handOutX + Math.sin(t * 0.9) * 0.02;
    handL.position.z = HAND_L_BASE.z + handOutZ;

    if (waveP < 0) {
      handR.position.copy(HAND_R_BASE);
      handR.position.y += poseOffset;
      handR.position.y += Math.sin(t * 1.4) * 0.035;
      handR.position.x += handOutX + Math.sin(t * 0.9 + 0.6) * 0.02;
      handR.position.z += handOutZ;
      head.rotation.z *= 0.9;
    } else {
      waveP += dt / WAVE_DUR;
      if (waveP >= 1) {
        waveP = -1;
      } else {
        const p = waveP;
        const lift = smooth(clamp01(p / 0.18)) * (1 - smooth(clamp01((p - 0.82) / 0.18)));
        const swing = Math.sin(p * Math.PI * 2 * 2.8);

        handR.position.x = HAND_R_BASE.x + handOutX + (0.18 + swing * 0.16) * lift;
        handR.position.y = HAND_R_BASE.y + poseOffset + (1.05 + swing * 0.06) * lift;
        handR.position.z = HAND_R_BASE.z + handOutZ + 0.05 * lift;
        handR.rotation.z = -swing * 0.35 * lift;
        head.rotation.z = swing * 0.05 * lift;
      }
    }

    // рукопожатие перекрывает всё остальное
    if (handTarget) {
      handR.position.lerp(handTarget, smooth(clamp01(handWeight)));
    }
  }

  function setPose(offset) {
    poseOffset = offset;
  }

  // прыжки: двигаем только тело, стул остаётся
  function setBodyOffset(x, y, z) {
    bodyGroup.position.set(x, y, z);
  }

  // наклон тела вбок/вперёд для покачивания
  function setBodyTilt(x, z) {
    tiltX = x;
    tiltZ = z;
  }

  function setHand(target, weight) {
    handTarget = target;
    handWeight = weight;
  }

  function play(action) {
    if (action === 'wave') waveP = 0;
  }

  function setColor(hex) {
    uniformMat.color.setHex(hex);
  }

  function setOutline(hex, thickness) {
    outlineColor = hex;
    outlineThick = thickness;
    rebuildOutline(thickness);
  }

  rebuildOutline(outlineThick);
  setHat(hatType);
  group.scale.setScalar(scale);
  group.userData.height = HEAD_Y + HEAD_R + 0.05;

  return {
    group,
    update,
    play,
    setColor,
    setOutline,
    setHat,
    setHeadOnly,
    getHat: () => hatType,
    isHeadOnly: () => headOnly,
    setPose,
    setHand,
    setBodyOffset,
    setBodyTilt,
    seatY: SEAT_Y,
  };
}
