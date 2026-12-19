import * as THREE from 'three';
import { groundHeight } from './terrain';
import { lit, shadowed } from './props';

/**
 * 破烂科幻的点缀：星际拓荒式的"能用就行"技术——补丁拼成的太阳能板、绑带固定的气瓶、
 * 三脚架上的探测器发射筒、挂在屋檐下的行星风铃。数量克制，只放在主画面的空隙里，不抢火堆。
 */
const METAL = '#8a9096';
const RUST = '#a8542c';
const ORANGE = '#d8782e';
const TEAL = '#3f9a90';
const DARK = '#2a2d33';

const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};

function placeOnGround(g: THREE.Object3D, x: number, z: number, rotY: number): void {
  g.position.set(x, groundHeight(x, z), z);
  g.rotation.y = rotY;
}

/** 太阳能板阵列：三块不一样的板子（一块碎裂、一块用金属片补过），斜撑支架，一根电缆拖向收音机。 */
function createSolarArray(): THREE.Group {
  const g = new THREE.Group();
  const cells = (variant: number) => canvasTex(256, 170, (c) => {
    c.fillStyle = '#7d8aa0'; c.fillRect(0, 0, 256, 170);
    c.fillStyle = '#34425e'; c.fillRect(8, 8, 240, 154);
    c.strokeStyle = '#9fb0cc'; c.lineWidth = 1.5;
    for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(8 + i * 40, 8); c.lineTo(8 + i * 40, 162); c.stroke(); }
    for (let j = 1; j < 4; j++) { c.beginPath(); c.moveTo(8, 8 + j * 38.5); c.lineTo(248, 8 + j * 38.5); c.stroke(); }
    if (variant === 1) { // 裂纹
      c.strokeStyle = '#c8d4e8'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(150, 8); c.lineTo(120, 60); c.lineTo(160, 100); c.lineTo(110, 162); c.stroke();
      c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.moveTo(120, 60); c.lineTo(190, 40); c.lineTo(180, 110); c.lineTo(160, 100); c.fill();
    }
    if (variant === 2) { // 金属补丁 + 铆钉
      c.fillStyle = '#9a8f80'; c.fillRect(120, 70, 118, 84);
      c.fillStyle = '#5a5046';
      for (const [x, y] of [[128, 78], [230, 78], [128, 146], [230, 146]]) { c.beginPath(); c.arc(x, y, 3.5, 0, 6.3); c.fill(); }
      c.fillStyle = RUST; c.globalAlpha = 0.5; c.fillRect(120, 140, 118, 14); c.globalAlpha = 1;
    }
  });
  const frameMat = lit(METAL, 0.2);
  const legMat = lit('#6c5a48', 0.2);
  for (let i = 0; i < 3; i++) {
    const panel = new THREE.Group();
    const t = cells(i);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.6), new THREE.MeshLambertMaterial({ map: t, emissive: '#182238', emissiveMap: t, emissiveIntensity: 0.35 }));
    face.position.z = 0.026;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.66, 0.04), frameMat);
    panel.add(body, face);
    panel.position.set((i - 1) * 1.02 + (i === 2 ? 0.04 : 0), 0.78 + (i === 1 ? 0.04 : 0), 0);
    panel.rotation.x = -0.55;
    panel.rotation.z = (i - 1) * 0.04;
    g.add(panel);
  }
  // 支架：两根后撑杆 + 一根横梁
  for (const sx of [-1.4, 0, 1.4]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), legMat);
    leg.position.set(sx * 0.7, 0.4, -0.34);
    leg.rotation.x = 0.35;
    g.add(leg);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.05), legMat);
    strut.position.set(sx * 0.7, 0.26, 0.2);
    strut.rotation.x = -0.25;
    g.add(strut);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.05, 0.05), legMat);
  bar.position.set(0, 0.5, -0.04);
  g.add(bar);
  // 接线盒 + 电缆
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.1), lit(RUST, 0.2));
  box.position.set(-1.45, 0.3, 0.1);
  g.add(box);
  return shadowed(g);
}

/** 一条沿地面垂落的电缆（Catmull-Rom 管）。 */
function cable(points: THREE.Vector3[], radius = 0.018): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 40, radius, 6), lit('#1d2024', 0.1));
}

/** 气瓶：两只斜靠的气瓶，橙色 / 青色，捆带 + 阀门；旁边一只贴警示条纹的补给箱。 */
function createTanks(): THREE.Group {
  const g = new THREE.Group();
  const mk = (color: string, h: number, x: number, lean: number): THREE.Group => {
    const t = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, h, 6, 14), lit(color, 0.18));
    body.position.y = h / 2 + 0.15;
    t.add(body);
    for (const y of [0.35, h - 0.1]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.158, 0.05, 14), lit(DARK, 0.1));
      band.position.y = y;
      t.add(band);
    }
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.1, 8), lit('#b8a070', 0.3));
    valve.position.y = h + 0.34;
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 5, 12), lit('#b8a070', 0.3));
    wheel.rotation.x = Math.PI / 2;
    wheel.position.y = h + 0.42;
    t.add(valve, wheel);
    t.position.x = x;
    t.rotation.z = lean;
    return t;
  };
  g.add(mk(ORANGE, 0.7, 0, 0.06), mk(TEAL, 0.55, 0.34, -0.1));

  const stripes = canvasTex(128, 128, (c) => {
    c.fillStyle = '#c9a23a'; c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#2a2824';
    for (let i = -4; i < 8; i++) { c.beginPath(); c.moveTo(i * 24, 128); c.lineTo(i * 24 + 12, 128); c.lineTo(i * 24 + 140, 0); c.lineTo(i * 24 + 128, 0); c.fill(); }
  });
  const crateMat = new THREE.MeshLambertMaterial({ map: stripes, color: '#b0a890', emissive: '#2a1e0a', emissiveIntensity: 0.25 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.38, 0.4), crateMat);
  crate.position.set(-0.55, 0.19, 0.1);
  crate.rotation.y = 0.3;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.04), lit(DARK, 0.1));
  handle.position.set(-0.55, 0.4, 0.1);
  handle.rotation.y = 0.3;
  g.add(crate, handle);
  return shadowed(g);
}

/** 探测器发射筒：三脚架上一根斜指天空的粗筒，筒口露出一枚小探测器，旁边挂着一圈卷线。 */
function createScoutLauncher(): THREE.Group {
  const g = new THREE.Group();
  const legMat = lit('#5e564c', 0.2);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 1.15, 6), legMat);
    leg.position.set(Math.cos(a) * 0.26, 0.55, Math.sin(a) * 0.26);
    leg.rotation.set(Math.sin(a) * 0.24, 0, -Math.cos(a) * 0.24);
    g.add(leg);
  }
  const tube = new THREE.Group();
  tube.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.8, 14), lit('#5f666c', 0.2)));
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 14), lit(ORANGE, 0.2));
  collar.position.y = 0.2;
  const rimM = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.014, 6, 16), lit(DARK, 0.1));
  rimM.rotation.x = Math.PI / 2;
  rimM.position.y = 0.4;
  const scout = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), lit('#b9b4a6', 0.25));
  scout.position.y = 0.43;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.032, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color('#7fe0d0').multiplyScalar(1.6), fog: false }));
  lens.position.set(0, 0.49, 0.06);
  lens.rotation.x = -0.9;
  lens.raycast = () => undefined;
  tube.add(collar, rimM, scout, lens);
  tube.position.y = 1.08;
  tube.rotation.set(-0.95, 0, 0.12);
  g.add(tube);
  const reel = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 6, 14), lit('#1d2024', 0.1));
  reel.position.set(0.15, 0.82, 0.22);
  reel.rotation.y = 0.5;
  g.add(reel);
  return shadowed(g);
}

/** 屋檐下的行星风铃：一根弯钩吊三颗拼色小球，轻轻摇。update 里随风摆动。 */
export interface Mobile { group: THREE.Group; update: (t: number) => void }
export function createPlanetMobile(): Mobile {
  const g = new THREE.Group();
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 5, 12, Math.PI), lit('#6a5844', 0.2));
  hook.rotation.z = Math.PI / 2;
  g.add(hook);
  const swing = new THREE.Group();
  g.add(swing);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.55, 5).rotateZ(Math.PI / 2), lit('#6a5844', 0.2));
  rod.position.y = -0.3;
  swing.add(rod);
  const hang = (x: number, drop: number, r: number, color: string, ring: boolean): void => {
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, drop, 3), lit('#cfc6b0', 0.3));
    line.position.set(x, -0.3 - drop / 2, 0);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), lit(color, 0.35));
    ball.position.set(x, -0.3 - drop, 0);
    swing.add(line, ball);
    if (ring) {
      const rg = new THREE.Mesh(new THREE.TorusGeometry(r * 1.7, r * 0.12, 4, 22), lit('#c8b890', 0.35));
      rg.position.copy(ball.position);
      rg.rotation.x = 1.25;
      swing.add(rg);
    }
  };
  hang(-0.24, 0.22, 0.06, '#8a5a42', false);
  hang(0, 0.4, 0.085, '#4d7566', true);
  hang(0.24, 0.16, 0.045, '#8d9fae', false);
  return {
    group: g,
    update: (t) => { swing.rotation.y = Math.sin(t * 0.7) * 0.5; swing.rotation.z = Math.sin(t * 0.9 + 1) * 0.04; },
  };
}

export interface ScrapDecor { group: THREE.Group; radioCableFrom: THREE.Vector3 }

export function createScrapDecor(radioPos: THREE.Vector3): ScrapDecor {
  const group = new THREE.Group();

  const solar = createSolarArray();
  placeOnGround(solar, 5.8, 0.4, -0.75);
  group.add(solar);
  // 电缆：接线盒 → 贴地蜿蜒 → 收音机底座
  const sBox = solar.localToWorld(new THREE.Vector3(-1.45, 0.3, 0.1));
  const rY = groundHeight(radioPos.x + 0.9, radioPos.z + 0.3);
  group.add(cable([
    sBox,
    new THREE.Vector3(sBox.x - 0.3, groundHeight(sBox.x - 0.3, sBox.z + 0.4) + 0.03, sBox.z + 0.4),
    new THREE.Vector3(sBox.x - 1.2, groundHeight(sBox.x - 1.2, sBox.z + 0.5) + 0.03, sBox.z + 0.35),
    new THREE.Vector3(radioPos.x + 1.1, rY + 0.03, radioPos.z + 0.4),
    new THREE.Vector3(radioPos.x + 0.8, rY + 0.5, radioPos.z + 0.1),
  ]));

  const scout = createScoutLauncher();
  placeOnGround(scout, -3.3, -1.4, 0.5);
  group.add(scout);

  return { group, radioCableFrom: sBox };
}

/** 小屋旁的气瓶堆：用小屋局部坐标摆放（由 world.ts 加进 cabin.group）。 */
export function createCabinScrap(): THREE.Group {
  const g = new THREE.Group();
  const tanks = createTanks();
  tanks.position.set(3.7, 0, 3.5);
  tanks.rotation.y = -0.4;
  g.add(tanks);
  return g;
}
