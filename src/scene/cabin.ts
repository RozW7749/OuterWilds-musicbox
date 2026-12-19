import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { mulberry32, smoothstep } from './noise';
import { groundHeight } from './terrain';
import { LANDMARKS } from './landmarks';
import { makeRock } from './rocks';
import { makeWindowGlowTexture } from './textures';
import { makeBark, makeWoodPlank, makeBlanket, makeFabric } from './craft';
import { createStump } from './props';
import { stringLights } from './lights';
import { createChimneySmoke } from './fx';
import { createRoofGear } from './scrap';

const W = 9.0; // 主屋长边（x）
const D = 5.6; // 主屋短边（z）；正面在 +z 侧，朝向火堆
const COURSES = 12;
const LOG_R = 0.17;
const LOG_STEP = 0.3;
const H = 0.2 + (COURSES - 1) * LOG_STEP + LOG_R;
const PITCH = THREE.MathUtils.degToRad(40);
const EAVE = 1.1; // 出檐
const FRONT = D / 2 + LOG_R + 0.02; // 正面墙外表面的 z
const PORCH = 0.32; // 门廊台面高度

export interface Cabin {
  group: THREE.Group;
  update: (time: number, pxPerMeter: number) => void;
  /** 窗灯：点击拾取面与开关（返回切换后是否亮着） */
  windowHit: THREE.Mesh;
  toggleWindow: () => boolean;
}

const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture => {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
};

/** 波纹铁皮：竖向波纹明暗 + 锈斑 + 铆钉痕。灰度图，用材质颜色染色。 */
function corrugated(seed: number, rust: number, repeat: [number, number]): THREE.CanvasTexture {
  const rand = mulberry32(seed);
  return canvasTex(256, 256, (c) => {
    for (let x = 0; x < 256; x++) {
      const v = 150 + Math.sin((x / 256) * Math.PI * 2 * 8) * 70;
      c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(x, 0, 1, 256);
    }
    for (let i = 0; i < 26; i++) {
      const x = rand() * 256, y = rand() * 256, r = 10 + rand() * 40;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(70,30,10,${rust * (0.3 + rand() * 0.4)})`); g.addColorStop(1, 'rgba(70,30,10,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.fillStyle = 'rgba(30,30,30,0.5)';
    for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(16 + i * 32, 10, 2.5, 0, 6.3); c.fill(); c.beginPath(); c.arc(16 + i * 32, 246, 2.5, 0, 6.3); c.fill(); }
  }, repeat);
}

/**
 * 小屋 v2：一座有人长期住、长期修的家。
 * 石基 + 榫口交错出头的粗原木墙 + 大出檐的木瓦屋顶（左半边正在翻修：露出椽条、一捆新瓦、靠着梯子；
 * 中间一块波纹铁皮补丁；右上用石头压着蓝色防水布）+ 门廊（立柱、栏杆、长凳、雨水桶）+
 * 一扇从飞船上拆下来的圆舷窗 + 右侧敞开的工坊披屋（工作台、挂满工具的墙、锯木架、木料堆、油桶、电缆盘）+
 * 左山墙粗大的毛石烟囱。
 */
export function createCabin(): Cabin {
  const rand = mulberry32(WORLD.seed + 5);
  const root = new THREE.Group();
  const wood = new THREE.Color(PALETTE.wood);
  const woodDark = new THREE.Color(PALETTE.woodDark);
  const roofC = new THREE.Color(PALETTE.roof);
  const moss = new THREE.Color(PALETTE.moss);

  const lambert = (color: THREE.ColorRepresentation, flat = false): THREE.MeshLambertMaterial =>
    new THREE.MeshLambertMaterial({ color, flatShading: flat, emissive: new THREE.Color(color).multiplyScalar(0.14) });
  const shadowed = <T extends THREE.Object3D>(o: T, cast = true): T => {
    o.traverse((c) => { if (c instanceof THREE.Mesh) { c.castShadow = cast; c.receiveShadow = true; } });
    return o;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();

  // —— 内芯（兼作泥灰填缝）——
  const core = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, H, D - 0.1), new THREE.MeshLambertMaterial({ color: '#8f7e66', emissive: '#2e271e' }));
  core.position.y = H / 2;
  root.add(core);

  // —— 石基：墙脚一圈大块毛石，比旧版更高更粗 ——
  const rockGeos = [makeRock(401, 1), makeRock(402, 1), makeRock(403, 1)];
  const foundation: Array<[number, number, number]> = [];
  for (let i = 0; i < 14; i++) { const x = -W / 2 + (i + 0.5) * (W / 14); foundation.push([x, D / 2 + 0.05, 0], [x, -D / 2 - 0.05, 0]); }
  for (let i = 0; i < 9; i++) { const z = -D / 2 + (i + 0.5) * (D / 9); foundation.push([W / 2 + 0.05, z, 1], [-W / 2 - 0.05, z, 1]); }
  rockGeos.forEach((geo, gi) => {
    const mine = foundation.filter((_, i) => i % 3 === gi);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), mine.length);
    mine.forEach(([x, z, side], i) => {
      const k = 0.36 + rand() * 0.2;
      p.set(x + (rand() - 0.5) * 0.15, k * 0.25, z + (rand() - 0.5) * 0.15);
      q.setFromAxisAngle(up, rand() * 6.28);
      s.set(k * (side ? 1 : 1.6), k * 0.85, k * (side ? 1.6 : 1));
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setScalar(0.75 + rand() * 0.45));
    });
    shadowed(mesh);
    root.add(mesh);
  });

  // —— 原木墙：粗原木沿 x 轴，端头出头成榫口；树皮更粗，颜色深浅不一 ——
  const logGeo = new THREE.CylinderGeometry(LOG_R, LOG_R * 1.06, 1, 12, 1);
  logGeo.rotateZ(Math.PI / 2);
  const logBark = makeBark(31);
  // 重复次数调低：树皮裂纹变粗、沟壑变深，远看是一根根粗糙的原木而不是细条纹
  logBark.map.repeat.set(1.5, 2);
  logBark.bump.repeat.set(1.5, 2);
  const logs = new THREE.InstancedMesh(logGeo, new THREE.MeshLambertMaterial({ map: logBark.map, bumpMap: logBark.bump, bumpScale: 5, emissive: '#1a0f08' }), COURSES * 4);
  const dirtC = new THREE.Color('#3a2a22');
  let n = 0;
  const put = (x: number, y: number, z: number, len: number, rotY: number): void => {
    q.setFromAxisAngle(up, rotY);
    p.set(x, y, z);
    s.set(len + (rand() - 0.5) * 0.3, 0.9 + rand() * 0.22, 0.9 + rand() * 0.22);
    m.compose(p, q, s);
    logs.setMatrixAt(n, m);
    const dirt = 1 - smoothstep(0, 1.0, y);
    c.copy(wood).lerp(woodDark, rand() * 0.75).multiplyScalar(0.8 + rand() * 0.5);
    c.lerp(dirtC, 0.5 * dirt).lerp(moss, 0.22 * dirt);
    if (y > H - 0.6) c.multiplyScalar(0.85);
    logs.setColorAt(n, c);
    n++;
  };
  for (let i = 0; i < COURSES; i++) {
    const yFB = 0.22 + i * LOG_STEP;
    const yS = yFB + LOG_STEP / 2;
    put(0, yFB, D / 2, W + 0.9, 0);
    put(0, yFB, -D / 2, W + 0.9, 0);
    put(-W / 2, yS, 0, D + 0.9, Math.PI / 2);
    put(W / 2, yS, 0, D + 0.9, Math.PI / 2);
  }
  logs.count = n;
  root.add(shadowed(logs));

  // —— 屋顶 ——
  const rise = (D / 2 + EAVE) * Math.tan(PITCH);
  const slope = (D / 2 + EAVE) / Math.cos(PITCH);
  const underlay = lambert(PALETTE.woodDark);
  const ROWS = 12;
  const COLS = 22;
  const RW = W + 1.4;
  const cellW = RW / COLS;
  const rowH = slope / ROWS;
  const shingleGeo = new THREE.BoxGeometry(cellW * 1.08, 0.07, rowH * 1.45);
  const slopes: THREE.Group[] = [];
  for (const side of [1, -1]) {
    const slopeGroup = new THREE.Group();
    slopeGroup.position.set(0, H + rise / 2 + 0.07, side * (D / 2 + EAVE) / 2);
    slopeGroup.rotation.order = 'YXZ';
    slopeGroup.rotation.y = side === 1 ? 0 : Math.PI;
    slopeGroup.rotation.x = PITCH;
    slopeGroup.add(new THREE.Mesh(new THREE.BoxGeometry(RW, 0.14, slope), underlay));
    // 前坡左半边正在翻修：x ∈ [-4.9, -2.1]、靠檐口的 6 排瓦被揭掉
    const bare = (x: number, r: number): boolean => side === 1 && x > -4.9 && x < -2.1 && r >= 6;
    const shingles = new THREE.InstancedMesh(shingleGeo, new THREE.MeshLambertMaterial({ flatShading: true, emissive: '#1a1410' }), ROWS * COLS);
    let k = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const offset = (r % 2) * cellW * 0.5;
        const x = -RW / 2 + (col + 0.5) * cellW + offset - (r % 2 ? cellW * 0.25 : 0);
        if (bare(x, r)) continue;
        p.set(x, 0.085 + r * 0.004, -slope / 2 + (r + 0.5) * rowH);
        q.setFromEuler(new THREE.Euler(-0.07 + (rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.06));
        s.set(0.94 + rand() * 0.1, 1, 1);
        m.compose(p, q, s);
        shingles.setMatrixAt(k, m);
        c.copy(roofC).multiplyScalar(0.65 + rand() * 0.7);
        if (rand() < (side === -1 ? 0.35 : 0.18)) c.lerp(moss, 0.5);
        shingles.setColorAt(k, c);
        k++;
      }
    }
    shingles.count = k;
    slopeGroup.add(shingles);
    slopes.push(slopeGroup);
    root.add(shadowed(slopeGroup));
  }
  const front = slopes[0];
  // 翻修区：露出的横向椽条（battens）+ 一捆新瓦 + 锤子
  const battenMat = lambert('#6a4c36');
  for (let r = 6; r < ROWS; r++) box(2.9, 0.07, 0.1, battenMat, -3.5, 0.18, -slope / 2 + (r + 0.5) * rowH, front);
  const bundle = box(0.55, 0.16, 0.4, lambert('#4a3a2e'), -3.2, 0.24, -slope / 2 + 7.3 * rowH, front);
  bundle.rotation.y = 0.2;
  box(0.5, 0.03, 0.34, lambert('#8a6a4a'), -3.2, 0.33, -slope / 2 + 7.3 * rowH, front).rotation.y = 0.2;
  const hammer = new THREE.Group();
  box(0.03, 0.03, 0.3, lambert('#6a4a34'), 0, 0, 0, hammer);
  box(0.14, 0.05, 0.05, lambert('#555a60'), 0, 0, -0.14, hammer);
  hammer.position.set(-2.6, 0.2, -slope / 2 + 8.4 * rowH);
  hammer.rotation.y = 0.7;
  front.add(hammer);
  // 铁皮补丁
  const sheetTex = corrugated(11, 0.9, [1, 1]);
  const sheetMat = new THREE.MeshLambertMaterial({ map: sheetTex, bumpMap: sheetTex, bumpScale: 1.5, color: '#9a8f86', emissive: '#1c1612' });
  const sheetA = box(1.8, 0.05, 2.3, sheetMat, -0.2, 0.19, -slope / 2 + 3.4 * rowH, front);
  sheetA.rotation.set(0.02, 0, 0.015);
  box(1.8, 0.05, 1.9, sheetMat, 1.5, 0.2, -slope / 2 + 3.9 * rowH, front).rotation.set(-0.02, 0, -0.01);
  // 屋顶上的供电与通讯设施：右半坡一排太阳能板（斜撑抬起朝向天空），脊线上一根天线桅杆（卫星锅、鞭状天线、红色信号灯、拉线）
  const gear = createRoofGear(slope, rowH, PITCH);
  front.add(gear.group);
  // 山墙：竖板
  const gableShape = new THREE.Shape();
  const gableRise = (D / 2) * Math.tan(PITCH);
  gableShape.moveTo(-D / 2, 0); gableShape.lineTo(D / 2, 0); gableShape.lineTo(0, gableRise); gableShape.closePath();
  const gp = makeWoodPlank(52, { planks: 10, vertical: true });
  const gableMat = new THREE.MeshLambertMaterial({ color: '#6a4a36', map: gp.map, side: THREE.DoubleSide, emissive: '#1a110a' });
  for (const side of [1, -1]) {
    const g = new THREE.Mesh(new THREE.ShapeGeometry(gableShape), gableMat);
    g.rotation.y = Math.PI / 2;
    g.position.set(side * (W / 2 + 0.02), H, 0);
    root.add(shadowed(g));
  }
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, RW + 0.2, 8).rotateZ(Math.PI / 2), lambert(woodDark));
  ridge.position.y = H + rise + 0.12;
  root.add(shadowed(ridge));

  // —— 毛石烟囱：左山墙外，大小错落的石块一层层垒起，顶上一截铁烟管 ——
  const chimneyTop = H + rise + 1.1;
  const cx = -W / 2 - 0.8;
  const stoneGeo = new THREE.BoxGeometry(1, 1, 1);
  const COURSE_H = 0.42;
  const nCourse = Math.ceil(chimneyTop / COURSE_H);
  const stones = new THREE.InstancedMesh(stoneGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: '#15161a' }), nCourse * 4);
  let sn = 0;
  for (let r = 0; r < nCourse; r++) {
    const taper = 1 - 0.28 * smoothstep(H, chimneyTop, r * COURSE_H); // 越往上越收
    const widthZ = 1.5 * taper;
    let zc = -widthZ / 2;
    while (zc < widthZ / 2 - 0.2 && sn < stones.instanceMatrix.count) {
      const w = Math.min(0.35 + rand() * 0.3, widthZ / 2 - zc);
      p.set(cx + (rand() - 0.5) * 0.06, r * COURSE_H + COURSE_H / 2, zc + w / 2);
      q.setFromAxisAngle(up, (rand() - 0.5) * 0.08);
      s.set(1.15 * taper + rand() * 0.08, COURSE_H * (0.9 + rand() * 0.2), w * 1.02);
      m.compose(p, q, s);
      stones.setMatrixAt(sn, m);
      stones.setColorAt(sn, c.set(PALETTE.stone).multiplyScalar(0.7 + rand() * 0.6));
      sn++;
      zc += w;
    }
  }
  stones.count = sn;
  root.add(shadowed(stones));
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.9, 10), lambert('#2e3034'));
  pipe.position.set(cx, chimneyTop + 0.4, 0);
  const pipeCap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.2, 10), lambert('#2e3034'));
  pipeCap.position.set(cx, chimneyTop + 1.0, 0);
  root.add(shadowed(pipe), shadowed(pipeCap));

  // —— 门：厚木板 + 铁条 + 一个飞船舱门式的转轮把手 ——
  const door = new THREE.Group();
  box(1.3, 2.25, 0.1, lambert(PALETTE.wood), 0, 0, 0, door);
  for (let i = 0; i < 6; i++) box(0.2, 2.1, 0.07, lambert(c.copy(woodDark).multiplyScalar(0.85 + rand() * 0.3)), -0.5 + i * 0.2, 0, 0.065, door);
  for (const y of [-0.7, 0.7]) box(1.0, 0.08, 0.03, lambert('#241c16'), -0.1, y, 0.115, door);
  const wheelMat = new THREE.MeshLambertMaterial({ color: '#b8a070', emissive: '#3a2e18' });
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.016, 6, 18), wheelMat));
  for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.014, 0.014), wheelMat); sp.rotation.z = (i * Math.PI) / 3; wheel.add(sp); }
  wheel.position.set(0.42, -0.05, 0.15);
  door.add(wheel);
  door.position.set(0.3, 1.12 + PORCH, FRONT);
  root.add(shadowed(door, false));
  box(1.6, 0.14, 0.16, lambert(PALETTE.woodDark), 0.3, 2.3 + PORCH + 0.1, FRONT + 0.02);
  for (const sx of [-1, 1]) box(0.12, 2.3, 0.14, lambert(PALETTE.woodDark), 0.3 + sx * 0.7, 1.15 + PORCH, FRONT + 0.02);

  // —— 门廊：宽台面 + 两根承檐立柱（带斜撑）+ 低栏杆 + 台阶 ——
  const plankS = makeWoodPlank(14, { planks: 12, vertical: false });
  const deckMat = new THREE.MeshLambertMaterial({ color: '#7a5238', map: plankS.map, bumpMap: plankS.bump, bumpScale: 0.6, emissive: '#1c120b' });
  box(5.2, PORCH, 1.9, deckMat, 0.2, PORCH / 2, D / 2 + 1.1);
  box(2.0, 0.16, 0.55, deckMat, 0.3, 0.08, D / 2 + 2.3);
  box(1.5, 0.1, 0.4, deckMat, 0.3, 0.05, D / 2 + 2.75);
  const postMat = lambert('#5a3d2a');
  const eaveY = H + 0.05;
  for (const px of [-2.2, 2.6]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, eaveY - PORCH, 8), postMat);
    post.position.set(px, PORCH + (eaveY - PORCH) / 2, D / 2 + 1.85);
    root.add(shadowed(post));
    for (const dx of [-1, 1]) {
      const brace = box(0.07, 0.8, 0.07, postMat, px + dx * 0.3, eaveY - 0.25, D / 2 + 1.85);
      brace.rotation.z = dx * 0.7;
    }
  }
  box(5.2, 0.14, 0.16, postMat, 0.2, eaveY + 0.04, D / 2 + 1.85); // 檐下横梁
  for (const sx of [-1, 1]) { // 栏杆
    const x0 = sx < 0 ? -2.2 : 2.6;
    const x1 = sx < 0 ? -0.9 : 1.6;
    box(Math.abs(x1 - x0), 0.06, 0.06, postMat, (x0 + x1) / 2, PORCH + 0.85, D / 2 + 1.85);
    for (let i = 0; i < 4; i++) box(0.05, 0.8, 0.05, postMat, x0 + (x1 - x0) * (i / 3), PORCH + 0.45, D / 2 + 1.85);
  }
  const benchWood = lambert('#5a3a28');
  const bench = new THREE.Group();
  bench.add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.07, 0.42), benchWood));
  for (const lx of [-0.55, 0.55]) for (const lz of [-0.15, 0.15]) box(0.06, 0.42, 0.06, benchWood, lx, -0.24, lz, bench);
  const rug = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.04, 0.36), new THREE.MeshLambertMaterial({ map: makeBlanket(), emissive: '#1a120c' }));
  rug.position.set(-0.25, 0.055, 0);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.08, 12), lambert('#8a9aa0'));
  mug.position.set(0.4, 0.075, 0.02);
  bench.add(rug, mug);
  bench.position.set(1.7, PORCH + 0.45, D / 2 + 0.5);
  root.add(shadowed(bench));
  const doormat = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.02, 0.6), new THREE.MeshLambertMaterial({ map: makeBlanket(), color: '#a89080', emissive: '#1a120c' }));
  doormat.position.set(0.3, PORCH + 0.012, D / 2 + 0.6);
  root.add(doormat);

  // —— 窗：暖光玻璃 + 窗帘 + 百叶 ——
  const win = new THREE.Group();
  box(1.2, 1.2, 0.1, lambert(PALETTE.woodDark), 0, 0, 0, win);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), new THREE.MeshBasicMaterial({ map: makeWindowGlowTexture(), color: new THREE.Color(1.5, 1.5, 1.5), fog: false }));
  pane.position.z = 0.06;
  win.add(pane);
  const paneMat = pane.material as THREE.MeshBasicMaterial;
  const windowHit = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.5), new THREE.MeshBasicMaterial());
  windowHit.visible = false;
  windowHit.position.z = 0.12;
  win.add(windowHit);
  let winOn = true;
  let winK = 1;
  box(1.0, 0.05, 0.04, lambert(PALETTE.woodDark), 0, 0, 0.08, win);
  box(0.05, 1.0, 0.04, lambert(PALETTE.woodDark), 0, 0, 0.08, win);
  box(1.45, 0.08, 0.22, lambert(PALETTE.wood), 0, -0.66, 0.11, win);
  for (const sx of [-1, 1]) {
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 0.04), lambert(PALETTE.wood));
    shutter.geometry.translate(sx * 0.25, 0, 0);
    shutter.position.set(sx * 0.62, 0, 0.07);
    shutter.rotation.y = -sx * 0.75;
    win.add(shutter);
  }
  const curtainMat = new THREE.MeshLambertMaterial({ color: '#8a4a38', map: makeFabric(6), emissive: '#2a1008', side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(0.24, 0.98, 1, 8);
    const cp = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) cp.setX(i, cp.getX(i) + Math.sin(cp.getY(i) * 10) * 0.02);
    const cur = new THREE.Mesh(geo, curtainMat);
    cur.position.set(sx * 0.36, 0, 0.1);
    win.add(cur);
  }
  win.position.set(-2.5, 1.65, FRONT);
  root.add(shadowed(win, false));

  // —— 舷窗：从飞船上拆下来的圆窗，嵌在铆接的金属板里，下沿一道警示条纹，玻璃透出冷青色的光 ——
  const hull = new THREE.Group();
  const plateTex = corrugated(77, 0.5, [1, 1]);
  box(1.5, 1.5, 0.05, new THREE.MeshLambertMaterial({ map: plateTex, color: '#8a9096', emissive: '#16191c' }), 0, 0, 0, hull);
  const stripe = canvasTex(128, 32, (cx2) => {
    cx2.fillStyle = '#c9a23a'; cx2.fillRect(0, 0, 128, 32);
    cx2.fillStyle = '#2a2824';
    for (let i = -2; i < 8; i++) { cx2.beginPath(); cx2.moveTo(i * 20, 32); cx2.lineTo(i * 20 + 10, 32); cx2.lineTo(i * 20 + 26, 0); cx2.lineTo(i * 20 + 16, 0); cx2.fill(); }
  });
  box(1.5, 0.16, 0.06, new THREE.MeshLambertMaterial({ map: stripe, emissive: '#2a2008' }), 0, -0.67, 0.005, hull);
  const brassMat = new THREE.MeshLambertMaterial({ color: '#b8a070', emissive: '#3a2e18' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.07, 8, 28), brassMat);
  ring.position.z = 0.05;
  hull.add(ring);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 6).rotateX(Math.PI / 2), brassMat);
    bolt.position.set(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.11);
    hull.add(bolt);
  }
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.34, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color('#6fd0c4').multiplyScalar(0.85), fog: false }));
  glass.position.z = 0.04;
  hull.add(glass);
  hull.position.set(2.7, 2.0, FRONT + 0.03);
  hull.rotation.z = 0.03;
  root.add(shadowed(hull, false));
  // 星图相框：挂在舷窗和门之间
  const frame = new THREE.Group();
  box(0.95, 0.95, 0.1, lambert(PALETTE.woodDark), 0, 0, 0, frame);
  const chartTex = canvasTex(256, 256, (cx2) => {
    cx2.fillStyle = '#1b2231'; cx2.fillRect(0, 0, 256, 256);
    cx2.strokeStyle = '#8fa0b8'; cx2.fillStyle = '#c9d2e0'; cx2.lineWidth = 1.2;
    cx2.globalAlpha = 0.55;
    for (const r of [40, 76, 112]) { cx2.beginPath(); cx2.arc(128, 128, r, 0, 6.3); cx2.stroke(); }
    cx2.globalAlpha = 0.8;
    ([[128, 128, 7], [168, 128, 4], [60, 128, 3], [128, 52, 5], [128, 190, 3.5], [214, 92, 3]] as Array<[number, number, number]>).forEach(([x, y, r], i) => {
      cx2.beginPath(); cx2.arc(x, y, r, 0, 6.3); i === 0 ? cx2.fill() : cx2.stroke();
    });
    cx2.beginPath(); cx2.moveTo(128, 8); cx2.lineTo(128, 248); cx2.moveTo(8, 128); cx2.lineTo(248, 128); cx2.globalAlpha = 0.25; cx2.stroke();
  });
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.78), new THREE.MeshLambertMaterial({ map: chartTex, color: '#b8b4a6', emissive: '#ffffff', emissiveMap: chartTex, emissiveIntensity: 0.18 }));
  picture.position.z = 0.06;
  frame.add(picture);
  frame.position.set(1.45, 1.75, FRONT + 0.02);
  frame.rotation.z = -0.03;
  root.add(shadowed(frame, false));

  // 窗光落在地面的光斑
  const spill = (w: number, h: number, mullion: boolean, alpha: number): THREE.Mesh => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const cx2 = cv.getContext('2d')!;
    const g = cx2.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, `rgba(255,176,80,${alpha})`);
    g.addColorStop(1, 'rgba(255,176,80,0)');
    cx2.fillStyle = g; cx2.fillRect(0, 0, 128, 128);
    if (mullion) { cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = 'rgba(0,0,0,0.6)'; cx2.fillRect(60, 0, 8, 128); cx2.fillRect(0, 60, 128, 8); }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const winSpill = spill(3.0, 3.4, true, 0.22);
  winSpill.position.set(-2.5, 0.03, D / 2 + 2.4);
  const lanternSpill = spill(2.6, 2.6, false, 0.2);
  lanternSpill.position.set(-0.6, PORCH + 0.02, D / 2 + 1.1);
  root.add(winSpill, lanternSpill);

  // —— 灯笼：门廊横梁下垂吊 ——
  const lantern = new THREE.Group();
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), lambert('#241c16'));
  chain.position.y = 0.15;
  const cage = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.2), new THREE.MeshLambertMaterial({ color: '#241c16', wireframe: true }));
  const lampCore = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.windowGlow).multiplyScalar(2.2), fog: false }));
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.12, 4), lambert('#241c16'));
  cap.position.y = 0.2;
  cap.rotation.y = Math.PI / 4;
  lantern.add(chain, cage, lampCore, cap);
  lantern.position.set(-0.6, eaveY - 0.5, D / 2 + 1.85);
  root.add(lantern);
  // 灯笼与工坊灯泡的真光源：只照亮近处的墙与门廊，让原木纹理在暗处也读得出来（场景里仅这两盏 + 篝火）
  const lampLight = new THREE.PointLight('#ffb468', 16, 10, 2);
  lampLight.position.set(-0.6, eaveY - 0.8, D / 2 + 1.6);
  root.add(lampLight);

  // —— 右侧披屋（工坊）：敞开的正面 + 波纹铁皮顶 + 工作台 + 挂满工具的墙 ——
  const AX0 = W / 2 + 0.2;
  const AX1 = W / 2 + 3.9;
  const AZ0 = -D / 2 + 0.2;
  const AZ1 = D / 2 + 0.4;
  const annex = new THREE.Group();
  const plank2 = makeWoodPlank(63, { planks: 14, vertical: true });
  const wallMat = new THREE.MeshLambertMaterial({ color: '#74543e', map: plank2.map, bumpMap: plank2.bump, bumpScale: 0.6, emissive: '#1c120b' });
  box(AX1 - AX0, 2.6, 0.12, wallMat, (AX0 + AX1) / 2, 1.3, AZ0, annex);
  box(0.12, 2.6, AZ1 - AZ0, wallMat, AX1, 1.3, (AZ0 + AZ1) / 2, annex);
  box(AX1 - AX0, 0.08, AZ1 - AZ0, deckMat, (AX0 + AX1) / 2, 0.04, (AZ0 + AZ1) / 2, annex);
  const pegTex = canvasTex(256, 128, (cx2) => { // 挂板上的工具剪影
    cx2.fillStyle = '#8a6a50'; cx2.fillRect(0, 0, 256, 128);
    cx2.strokeStyle = 'rgba(20,12,6,0.75)'; cx2.fillStyle = 'rgba(20,12,6,0.75)'; cx2.lineWidth = 5; cx2.lineCap = 'round';
    cx2.beginPath(); cx2.moveTo(20, 20); cx2.lineTo(20, 100); cx2.stroke(); cx2.fillRect(8, 16, 26, 12); // 锤
    cx2.beginPath(); cx2.moveTo(60, 20); cx2.lineTo(110, 30); cx2.lineTo(110, 52); cx2.lineTo(60, 44); cx2.closePath(); cx2.fill(); // 锯
    cx2.beginPath(); cx2.arc(150, 40, 18, 0, 6.3); cx2.stroke(); cx2.beginPath(); cx2.moveTo(150, 58); cx2.lineTo(150, 108); cx2.stroke(); // 扳手
    cx2.beginPath(); cx2.moveTo(200, 14); cx2.lineTo(200, 110); cx2.stroke(); cx2.beginPath(); cx2.arc(200, 14, 14, 3.3, 6.1); cx2.stroke(); // 钩
    cx2.fillStyle = 'rgba(240,210,150,0.5)'; for (let i = 0; i < 12; i++) cx2.fillRect(10 + i * 21, 124, 3, 3);
  });
  const pegboard = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshLambertMaterial({ map: pegTex, emissive: '#201408' }));
  pegboard.position.set((AX0 + AX1) / 2 + 0.3, 1.65, AZ0 + 0.08);
  annex.add(pegboard);
  // 屋顶：从主屋墙边（y=3.0）缓缓下斜到外侧（y=2.5），前檐探出
  const roofTex = corrugated(21, 1.0, [4, 3]);
  const annexRoof = new THREE.Mesh(new THREE.BoxGeometry(AX1 - AX0 + 0.5, 0.07, AZ1 - AZ0 + 0.9), new THREE.MeshLambertMaterial({ map: roofTex, bumpMap: roofTex, bumpScale: 2, color: '#a59a90', emissive: '#1c1612' }));
  annexRoof.position.set((AX0 + AX1) / 2 + 0.15, 2.85, (AZ0 + AZ1) / 2 + 0.35);
  annexRoof.rotation.z = -0.13;
  annex.add(annexRoof);
  for (const [px, pz] of [[AX0 + 0.1, AZ1], [AX1, AZ1]] as Array<[number, number]>) { // 前立柱
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.7, 0.16), postMat);
    post.position.set(px, 1.35 + (px > AX0 + 1 ? -0.2 : 0.15), pz);
    annex.add(post);
  }
  // 工作台
  const bench2 = new THREE.Group();
  const topMat = lambert('#6a4a34');
  box(2.2, 0.09, 0.75, topMat, 0, 0.95, 0, bench2);
  for (const lx of [-1, 1]) for (const lz of [-0.28, 0.28]) box(0.09, 0.95, 0.09, topMat, lx * 0.98, 0.47, lz, bench2);
  box(2.0, 0.05, 0.6, topMat, 0, 0.28, 0, bench2);
  box(0.22, 0.14, 0.16, lambert('#3a3e44'), -0.7, 1.05, 0.2, bench2);       // 台钳
  box(0.34, 0.07, 0.2, lambert('#7a2e22'), 0.3, 1.0, 0.05, bench2);         // 工具箱
  box(0.3, 0.1, 0.22, lambert('#8a6a42'), 0.75, 1.02, -0.1, bench2);       // 小木盒
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb860').multiplyScalar(2.2), fog: false }));
  lampBulb.position.set(0.1, 1.95, -0.2);
  const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 5), lambert('#2a2d33'));
  lampArm.position.set(0.1, 1.45, -0.3);
  bench2.add(lampBulb, lampArm);
  bench2.position.set((AX0 + AX1) / 2 + 0.3, 0.08, AZ0 + 0.55);
  annex.add(bench2);
  // 锯木架 + 木板
  const horse = new THREE.Group();
  for (const sx of [-0.55, 0.55]) {
    for (const sz of [-1, 1]) { const leg = box(0.06, 0.8, 0.06, topMat, sx, 0.4, sz * 0.18, horse); leg.rotation.x = sz * 0.28; }
    box(0.08, 0.08, 0.5, topMat, sx, 0.78, 0, horse);
  }
  box(1.8, 0.05, 0.28, lambert('#a88a62'), 0, 0.85, 0, horse).rotation.y = 0.05;
  horse.position.set(AX0 + 1.4, 0.08, AZ1 - 1.0);
  horse.rotation.y = 0.25;
  annex.add(horse);
  // 木料堆
  const lumber = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const pl = box(2.3 - (i % 3) * 0.2, 0.09, 0.3, lambert(c.copy(wood).lerp(woodDark, rand() * 0.4).multiplyScalar(1.1)), 0, 0.13 + i * 0.11, (i % 2) * 0.03, lumber);
    pl.rotation.y = (rand() - 0.5) * 0.06;
  }
  for (const sx of [-0.9, 0.9]) box(0.06, 0.07, 0.4, topMat, sx, 0.045, 0, lumber);
  lumber.position.set(AX1 - 1.4, 0.08, AZ0 + 0.7);
  lumber.rotation.y = 1.5;
  annex.add(lumber);
  // 油桶 + 电缆盘
  const drum = new THREE.Group();
  drum.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.85, 14), new THREE.MeshLambertMaterial({ map: corrugated(5, 1.2, [2, 1]), color: '#9c4a2a', emissive: '#240e06' })));
  for (const y of [-0.28, 0, 0.28]) { const bd = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.014, 5, 18), lambert('#5a2a18')); bd.rotation.x = Math.PI / 2; bd.position.y = y; drum.add(bd); }
  drum.position.set(AX1 - 0.55, 0.5, AZ1 - 1.0);
  annex.add(drum);
  const reel = new THREE.Group();
  for (const y of [-0.3, 0.3]) { const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 16), lambert('#6a4a34')); disc.position.y = y; reel.add(disc); }
  reel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.55, 12), lambert('#1d2024')));
  reel.rotation.z = Math.PI / 2;
  reel.position.set(AX0 + 0.7, 0.58, AZ0 + 1.2);
  reel.rotation.x = 0.4;
  annex.add(reel);
  root.add(shadowed(annex));

  // —— 柴堆（靠门廊左侧墙下）、劈柴桩 + 斧头、雨水桶 ——
  const pile = new THREE.Group();
  const pileGeo = new THREE.CylinderGeometry(0.13, 0.13, 1.5, 7).rotateX(Math.PI / 2);
  [5, 4, 3, 2].forEach((count, r) => {
    for (let k = 0; k < count; k++) {
      const lg = new THREE.Mesh(pileGeo, lambert(c.copy(wood).lerp(woodDark, rand() * 0.6)));
      lg.position.set((k - (count - 1) / 2) * 0.29, 0.15 + r * 0.25, 0);
      pile.add(lg);
    }
  });
  pile.position.set(-4.0, 0, D / 2 + 0.5);
  root.add(shadowed(pile));
  const chop = createStump(0.32, 0.42, 7);
  chop.position.set(-W / 2 - 1.3, 0, D / 2 + 0.7);
  const axe = new THREE.Group();
  box(0.04, 0.7, 0.04, lambert('#6a4a34'), 0, 0, 0, axe);
  box(0.14, 0.1, 0.03, lambert('#4a4a50'), 0.06, 0.3, 0, axe);
  axe.position.set(0.05, 0.64, 0);
  axe.rotation.z = -0.5;
  chop.add(axe);
  root.add(shadowed(chop));
  const barrel = new THREE.Group();
  barrel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.32, 0.9, 14), lambert(PALETTE.wood)));
  for (const y of [-0.3, 0.3]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.02, 6, 20), lambert('#241c16')); band.rotation.x = Math.PI / 2; band.position.y = y; barrel.add(band); }
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.32, 14), new THREE.MeshBasicMaterial({ color: '#27384a', fog: false }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.4;
  barrel.add(water);
  barrel.position.set(-2.95, 0.45, D / 2 + 0.55);
  root.add(shadowed(barrel));
  const gutter = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.0, 6), lambert('#4a4e54'));
  gutter.position.set(-2.95, 2.0, D / 2 + 0.28);
  root.add(gutter);

  // —— 屋檐灯串 ——
  root.add(stringLights(
    new THREE.Vector3(-W / 2 - 0.45, H - 0.1, D / 2 + 0.62),
    new THREE.Vector3(W / 2 + 0.45, H - 0.1, D / 2 + 0.62), 20, 0.4,
  ));

  // —— 炊烟 + 烟管口的暖光 ——
  const smoke = createChimneySmoke();
  smoke.points.position.set(cx, chimneyTop + 1.2, 0);
  root.add(smoke.points);
  const hearth = new THREE.Mesh(new THREE.CircleGeometry(0.14, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff8a3a').multiplyScalar(1.2), fog: false }));
  hearth.rotation.x = -Math.PI / 2;
  hearth.position.set(cx, chimneyTop + 0.86, 0);
  root.add(hearth);

  // —— 晾衣绳：从左山墙檐角拉到立柱 ——
  const lineA = new THREE.Vector3(-W / 2 - 0.1, H - 0.5, D / 2 + 0.3);
  const lineB = new THREE.Vector3(-W / 2 - 3.4, 2.8, D / 2 + 2.6);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.1, 6), lambert('#4d3324'));
  pole.position.set(lineB.x, 1.25, lineB.z);
  root.add(shadowed(pole));
  const sagAt = (t: number): THREE.Vector3 => new THREE.Vector3().lerpVectors(lineA, lineB, t).add(new THREE.Vector3(0, -0.25 * 4 * t * (1 - t), 0));
  const linePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) linePts.push(sagAt(i / 16));
  root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), new THREE.LineBasicMaterial({ color: '#2a2018' })));
  const dir = lineB.clone().sub(lineA);
  const lineYaw = Math.atan2(-dir.z, dir.x);
  const cloths: Array<[t: number, w: number, h: number, color: string]> = [
    [0.2, 0.5, 0.7, '#8a9aa0'], [0.4, 0.45, 0.8, '#a89a74'], [0.58, 0.18, 0.3, '#6a4a3a'], [0.68, 0.18, 0.3, '#55683a'], [0.85, 0.5, 0.62, '#7a5a48'],
  ];
  cloths.forEach(([t, w, h, color], i) => {
    const geo = new THREE.PlaneGeometry(w, h, 6, 6).translate(0, -h / 2, 0);
    const cp = geo.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < cp.count; k++) cp.setZ(k, 0.04 * Math.sin(cp.getX(k) * 12 + i * 1.7));
    const cloth = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, map: makeFabric(20 + i), emissive: new THREE.Color(color).multiplyScalar(0.15), side: THREE.DoubleSide }));
    cloth.position.copy(sagAt(t));
    cloth.rotation.y = lineYaw;
    root.add(shadowed(cloth));
  });

  // —— 梯子：靠在翻修区下方的檐口 ——
  const ladder = new THREE.Group();
  const railMat = lambert('#7a5a3e');
  const LL = 3.9;
  for (const sx of [-0.28, 0.28]) box(0.07, LL, 0.07, railMat, sx, LL / 2, 0, ladder);
  for (let i = 0; i < 9; i++) box(0.56, 0.05, 0.05, railMat, 0, 0.35 + i * 0.4, 0, ladder);
  ladder.position.set(-4.6, 0, D / 2 + 2.0);
  ladder.rotation.x = -0.38;
  root.add(shadowed(ladder));

  // 摆放：正面朝向火堆
  const pos = LANDMARKS.cabin;
  root.position.set(pos.x, groundHeight(pos.x, pos.z), pos.z);
  root.rotation.y = Math.atan2(-pos.x, -pos.z);
  root.updateMatrixWorld(true);

  // —— 引导线：从小屋右檐拉一串灯，经杆 B 绕过笔记本上空，指向火堆 ——
  const toLocal = (x: number, y: number, z: number): THREE.Vector3 => root.worldToLocal(new THREE.Vector3(x, y, z));
  const poleA = new THREE.Vector3(W / 2 + 0.3, H + 0.2, D / 2 + 0.7);
  const poleBw = toLocal(-4.8, 3.1 + root.position.y, 3.0);
  const poleCw = toLocal(-1.0, 3.4 + root.position.y, -2.0);
  const baseB = toLocal(-4.8, groundHeight(-4.8, 3.0), 3.0);
  const guidePole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, poleBw.y - baseB.y, 6), lambert('#4d3324'));
  guidePole.position.set(baseB.x, (poleBw.y + baseB.y) / 2, baseB.z);
  root.add(shadowed(guidePole));
  root.add(stringLights(poleA, poleBw, 18, 0.7), stringLights(poleBw, poleCw, 8, 0.3));
  let lastT = 0;
  return {
    group: root,
    windowHit,
    toggleWindow: () => { winOn = !winOn; return winOn; },
    update: (t, px) => {
      smoke.update(t, px); gear.update(t);
      // 窗灯开关：灯丝式的渐亮渐灭，亮着时有极轻微的电压闪烁
      const dt = Math.min(0.1, t - lastT); lastT = t;
      winK += ((winOn ? 1 : 0) - winK) * Math.min(1, dt * (winOn ? 7 : 5));
      const flick = winOn ? 1 + 0.025 * Math.sin(t * 17) : 1;
      paneMat.color.setScalar(0.04 + 1.46 * winK * flick);
    },
  };
}
