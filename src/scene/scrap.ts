import * as THREE from 'three';
import { groundHeight } from './terrain';
import { lit, shadowed } from './props';

/**
 * 破烂科幻的点缀：星际拓荒式的"能用就行"技术——补丁拼成的太阳能板、绑带固定的气瓶、
 * 三脚架上的探测器发射筒、挂在屋檐下的行星风铃。数量克制，只放在主画面的空隙里，不抢火堆。
 */
const METAL = '#8a9096';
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

export function createScrapDecor(): THREE.Group {
  const group = new THREE.Group();
  const scout = createScoutLauncher();
  placeOnGround(scout, -3.3, -1.4, 0.5);
  group.add(scout);
  return group;
}

export interface RoofGear { group: THREE.Group; update: (t: number) => void }

/**
 * 屋顶上的供电与通讯设施，坐标在"前坡局部系"里：x 沿屋脊，z 顺坡向下（z=-slope/2 是屋脊），y 是坡面法线。
 * 太阳能板抬起一点朝向天空；天线桅杆立在屋脊上（桅杆要竖直，所以抵消坡度）。
 */
export function createRoofGear(slope: number, rowH: number, pitch: number): RoofGear {
  const g = new THREE.Group();
  const zAt = (rows: number): number => -slope / 2 + rows * rowH;

  // —— 太阳能板：三块一排，后脚高、前脚低 ——
  const frameMat = lit(METAL, 0.2);
  const legMat = lit('#5e564c', 0.2);
  const cells = (variant: number): THREE.CanvasTexture => canvasTex(256, 170, (c) => {
    c.fillStyle = '#7d8aa0'; c.fillRect(0, 0, 256, 170);
    c.fillStyle = '#34425e'; c.fillRect(8, 8, 240, 154);
    c.strokeStyle = '#9fb0cc'; c.lineWidth = 1.5;
    for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(8 + i * 40, 8); c.lineTo(8 + i * 40, 162); c.stroke(); }
    for (let j = 1; j < 4; j++) { c.beginPath(); c.moveTo(8, 8 + j * 38.5); c.lineTo(248, 8 + j * 38.5); c.stroke(); }
    if (variant === 1) {
      c.strokeStyle = '#c8d4e8'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(150, 8); c.lineTo(120, 60); c.lineTo(160, 100); c.lineTo(110, 162); c.stroke();
    }
    if (variant === 2) {
      c.fillStyle = '#9a8f80'; c.fillRect(120, 70, 118, 84);
      c.fillStyle = '#5a5046';
      for (const [x, y] of [[128, 78], [230, 78], [128, 146], [230, 146]]) { c.beginPath(); c.arc(x, y, 3.5, 0, 6.3); c.fill(); }
    }
  });
  for (let i = 0; i < 3; i++) {
    const t = cells(i);
    const panel = new THREE.Group();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), new THREE.MeshLambertMaterial({ map: t, emissive: '#182238', emissiveMap: t, emissiveIntensity: 0.4 }));
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.03;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.05, 0.86), frameMat);
    panel.add(body, face);
    panel.position.set(2.0 + i * 1.32, 0.42, zAt(3.6));
    panel.rotation.x = 0.35; // 后端抬高、朝向天空
    g.add(panel);
    for (const sx of [-0.5, 0.5]) { // 前后撑脚
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.05), legMat);
      back.position.set(panel.position.x + sx, 0.2, zAt(3.6) - 0.3);
      const frontLeg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.05), legMat);
      frontLeg.position.set(panel.position.x + sx, 0.08, zAt(3.6) + 0.34);
      g.add(back, frontLeg);
    }
  }
  const cableMat = lit('#1d2024', 0.1);
  const cablePts = [new THREE.Vector3(2.0, 0.1, zAt(3.6) + 0.45), new THREE.Vector3(1.5, 0.05, zAt(3.0)), new THREE.Vector3(0.9, 0.05, zAt(1.8)), new THREE.Vector3(0.9, 0.12, zAt(0.5))];
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 24, 0.02, 5), cableMat));

  // —— 天线桅杆：立在屋脊上，局部旋转抵消坡度使其竖直 ——
  const mast = new THREE.Group();
  mast.position.set(0.9, 0.1, zAt(0.15));
  mast.rotation.x = -pitch;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 3.0, 8), lit('#5f666c', 0.2));
  pole.position.y = 1.5;
  mast.add(pole);
  const dish = new THREE.Group();
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 8, 0, Math.PI * 2, 0, 0.9), new THREE.MeshLambertMaterial({ color: '#b9b4a6', emissive: '#26241e', side: THREE.DoubleSide }));
  bowl.rotation.x = Math.PI / 2; // 开口朝 +z
  bowl.scale.z = 0.6;
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 5).rotateX(Math.PI / 2), lit(DARK, 0.1));
  feed.position.z = 0.25;
  const feedTip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), lit(ORANGE, 0.3));
  feedTip.position.z = 0.5;
  dish.add(bowl, feed, feedTip);
  dish.position.set(0.05, 2.35, 0.04);
  dish.rotation.set(-0.5, 0.5, 0);
  mast.add(dish);
  const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.012, 1.8, 4), lit(DARK, 0.1));
  whip.position.set(-0.18, 3.7, 0);
  const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.03), lit(METAL, 0.2));
  crossbar.position.y = 2.85;
  mast.add(whip, crossbar);
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3a2a').multiplyScalar(2.2), fog: false });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), ledMat);
  led.position.set(-0.18, 4.6, 0);
  led.raycast = () => undefined;
  mast.add(led);
  // 拉线：从桅杆中部拉到屋面两侧
  for (const sx of [-1, 1]) {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 2.4, 3), cableMat);
    wire.position.set(sx * 0.7, 0.85, 0.35);
    wire.rotation.set(0.28, 0, -sx * 0.5);
    mast.add(wire);
  }
  g.add(mast);
  return {
    group: shadowed(g),
    update: (t) => { const k = (Math.sin(t * 2.4) + 1) / 2; led.scale.setScalar(0.7 + 0.5 * k); ledMat.color.set('#ff3a2a').multiplyScalar(0.4 + 2.2 * k * k); },
  };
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
