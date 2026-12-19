import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { mulberry32 } from './noise';
import { groundHeight } from './terrain';
import { LANDMARKS } from './landmarks';
import { makeStumpTopTexture } from './textures';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeSuit, makeFabric, makeVisor, makeGauge, makeBlanket, makeBark, makeWoodPlank, makePaper, makeSleeve, bakeAO } from './craft';

/**
 * 道具用的材质：带一点自发光底色（颜色的 14%），保证背光面不是死黑——
 * 现实里夜晚的物体总有环境反光；这也是"暗部可读"的验收项。
 */
export function lit(color: THREE.ColorRepresentation, floor = 0.14, extra: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
  const c = new THREE.Color(color);
  return new THREE.MeshLambertMaterial({ color: c, emissive: c.clone().multiplyScalar(floor), ...extra });
}

export function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => { if (c instanceof THREE.Mesh) { c.castShadow = true; c.receiveShadow = true; } });
  return o;
}


const stumpTop = makeStumpTopTexture();
/** 年轮切面的色调：把偏白的贴图压成暖褐，避免在夜景里像白色圆盘。 */
const CUT_TINT = '#8f6e4c';

/** 树皮：给几何体的顶点加竖向棱纹，并按高度/随机上色（根部暗、棱线亮）。 */
function barkify(g: THREE.BufferGeometry, seed: number, axis: 'y' | 'x', length: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = axis === 'y' ? Math.atan2(v.z, v.x) : Math.atan2(v.z, v.y);
    const along = axis === 'y' ? v.y : v.x;
    const ridge = 1 + 0.07 * Math.sin(a * 7 + seed) + 0.04 * Math.sin(a * 13 + seed * 2.3);
    if (axis === 'y') { v.x *= ridge; v.z *= ridge; } else { v.y *= ridge; v.z *= ridge; }
    pos.setXYZ(i, v.x, v.y, v.z);
    const t = Math.min(1, Math.max(0, (along + (axis === 'x' ? length / 2 : 0)) / length));
    const shade = 0.78 + 0.22 * Math.sin(a * 7 + seed) * 0.5 + 0.12 * t;
    colors[i * 3] = shade; colors[i * 3 + 1] = shade * 0.96; colors[i * 3 + 2] = shade * 0.9;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
}

/** 树桩：根部外扩出几条树根"脚"，树皮有棱，切面是年轮，侧面一块苔藓。 */
export function createStump(radius: number, height: number, seed = 1): THREE.Group {
  const g = new THREE.Group();
  const profile = [
    [radius * 1.55, 0], [radius * 1.25, height * 0.1], [radius * 1.04, height * 0.35],
    [radius * 0.98, height * 0.75], [radius * 0.95, height],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 22);
  const pos = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    // 5 条不等距的锥形树根（高斯），而不是对称的"星形"
    let roots = 0;
    for (let k = 0; k < 5; k++) {
      const th = seed * 1.3 + k * 1.26 + Math.sin(seed * 7 + k * 2.1) * 0.35;
      const dth = Math.atan2(Math.sin(ang - th), Math.cos(ang - th));
      roots += Math.exp(-(dth * dth) / (2 * 0.24 * 0.24));
    }
    const lobe = 1 + 0.45 * Math.exp(-y / (0.2 * height)) * Math.min(1, roots);
    pos.setXYZ(i, x * lobe, y, z * lobe);
  }
  barkify(body, seed, 'y', height);
  bakeAO(body, 0, 0.45);
  const bark = makeBark(seed);
  bark.map.repeat.set(3, 1);
  bark.bump.repeat.set(3, 1);
  g.add(new THREE.Mesh(body, lit('#7a5238', 0.2, { vertexColors: true, map: bark.map, bumpMap: bark.bump, bumpScale: 0.6, emissive: new THREE.Color('#7a5238').multiplyScalar(0.17).add(new THREE.Color('#10141e')) })));

  const top = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.95, 22), lit(CUT_TINT, 0.08, { map: stumpTop }));
  top.rotation.x = -Math.PI / 2;
  top.position.y = height + 0.003;
  g.add(top);

  const moss = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.32, 10, 6), lit(PALETTE.moss, 0.1));
  moss.scale.set(1, 0.38, 0.7);
  const ma = seed * 2.1;
  moss.position.set(Math.cos(ma) * radius * 1.0, height * 0.2, Math.sin(ma) * radius * 1.0);
  moss.rotation.y = -ma;
  g.add(moss);
  return shadowed(g);
}

/** 原木：树皮有棱，两端是年轮切面，略有锥度。沿 x 轴放置。 */
function createLog(length: number, radius: number, seed: number): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(radius * 0.94, radius, length, 14, 8).rotateZ(Math.PI / 2);
  barkify(geo, seed, 'x', length);
  bakeAO(geo, -0.3, 0.3);
  const bark = makeBark(seed + 20);
  bark.map.repeat.set(1, 3);
  bark.bump.repeat.set(1, 3);
  g.add(new THREE.Mesh(geo, lit('#7a5238', 0.2, { vertexColors: true, map: bark.map, bumpMap: bark.bump, bumpScale: 0.6, emissive: new THREE.Color('#7a5238').multiplyScalar(0.17).add(new THREE.Color('#10141e')) })));
  // 两个枝桩
  for (const [x, a] of [[-0.4, 0.9], [0.55, -1.2]] as const) {
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.08, 6), lit('#4d3324', 0.1));
    knot.position.set(x, Math.cos(a) * radius * 0.95, Math.sin(a) * radius * 0.95);
    knot.rotation.x = a > 0 ? -Math.PI / 2 + 0.4 : Math.PI / 2 - 0.4;
    g.add(knot);
  }
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(radius * (side > 0 ? 0.94 : 1), 16), lit(CUT_TINT, 0.08, { map: stumpTop }));
    cap.rotation.y = side * Math.PI / 2;
    cap.position.x = side * (length / 2 + 0.002);
    g.add(cap);
  }
  return shadowed(g);
}

/** 围着火堆的三根座椅原木。 */
export function createSeatLogs(): THREE.Group {
  const g = new THREE.Group();
  // 座椅原木的长轴垂直于"座位 → 火堆"方向，人物才能正对火堆坐在上面
  const seatFacing = Math.atan2(-LANDMARKS.seat.x, -LANDMARKS.seat.z);
  const specs: Array<[x: number, z: number, rotY: number]> = [
    [LANDMARKS.seat.x, LANDMARKS.seat.z, seatFacing],
    [-3.5, -0.4, Math.PI / 2 + 0.12],
    [3.4, -1.0, Math.PI / 2 - 0.15],
  ];
  specs.forEach(([x, z, rotY], i) => {
    const log = createLog(2.4, 0.29, i * 1.7 + 1);
    log.position.set(x, groundHeight(x, z) + 0.27, z);
    log.rotation.y = rotY;
    g.add(log);
  });
  return g;
}

/** 在两点之间放一根胶囊（手臂/腿）。 */
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const len = Math.max(0.01, a.distanceTo(b) - 2 * r);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

export type PersonAction = 'lookUp' | 'nod' | 'wave';
export interface Person {
  group: THREE.Group;
  update: (t: number) => void;
  play: (kind: PersonAction) => void;
  /** 音乐强度系数（1 = 无音乐） */
  setMusic: (k: number) => void;
  readonly busy: boolean;
  setMarshmallow: (color: THREE.Color, present: boolean) => void;
  setBodyVisible: (v: boolean) => void;
  setStickVisible: (v: boolean) => void;
  /** 握棍的手 / 棉花糖的位置（世界坐标用 getWorldPosition） */
  handAnchor: THREE.Object3D;
  tipAnchor: THREE.Object3D;
}

/**
 * 人物（A 级）：坐在原木上的拓荒者。圆润叠穿的绗缝露营服、玻璃穹顶头盔（面罩里映着火光与星空）、
 * 双氧气瓶背包、斜挎带、仪表板、皮护膝、有靴底的厚靴；手持长棍烤两颗棉花糖。
 * 局部原点在座面，+z 朝火。低饱和，不用高亮黄。
 */
export function createPerson(): Person {
  const g = new THREE.Group();
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

  const suitS = makeSuit();
  suitS.map.repeat.set(2, 1);
  suitS.bump.repeat.set(2, 1);
  const suit = lit('#6d6a4e', 0.12, { map: suitS.map, bumpMap: suitS.bump, bumpScale: 0.5 });
  const leather = lit('#6a5844', 0.12, { map: makeFabric(3) });
  const strap = lit('#3b2a1e', 0.1);
  const brass = lit('#b8934a', 0.25);
  const dark = lit('#2a2420', 0.08);
  const pack = lit('#6a4a34', 0.12, { map: makeFabric(5) });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // 骨盆 + 躯干（躯干含前倾；胸前配件挂在 torsoG 上，随之同动）
  add(new RoundedBoxGeometry(0.46, 0.2, 0.34, 4, 0.08), suit, 0, 0.1, 0);
  const torsoG = new THREE.Group();
  torsoG.rotation.x = 0.12;
  g.add(torsoG);
  const torsoProfile = [[0.22, 0.18], [0.25, 0.3], [0.285, 0.48], [0.27, 0.62], [0.2, 0.72]].map(([r, y]) => new THREE.Vector2(r, y));
  const torso = add(new THREE.LatheGeometry(torsoProfile, 24), suit, 0, 0, 0, torsoG);
  torso.scale.z = 0.8;
  add(new THREE.TorusGeometry(0.17, 0.045, 8, 24).rotateX(Math.PI / 2), lit('#9a5a32', 0.18), 0, 0.74, 0.01, torsoG);
  // 斜挎带（黄铜扣）+ 仪表板 + 腰带 + 腰包 + 水壶
  for (const s of [-1, 1]) {
    const band = add(new THREE.BoxGeometry(0.055, 0.6, 0.012), strap, s * 0.02, 0.46, 0.236, torsoG);
    band.rotation.z = s * 0.28;
    add(new THREE.BoxGeometry(0.04, 0.03, 0.015), brass, s * 0.1, 0.3, 0.24, torsoG);
  }
  add(new RoundedBoxGeometry(0.16, 0.12, 0.03, 3, 0.01), lit('#ffffff', 0.5, { map: makeGauge() }), 0.07, 0.5, 0.25, torsoG);
  const belt = add(new THREE.TorusGeometry(0.25, 0.028, 8, 24).rotateX(Math.PI / 2), strap, 0, 0.23, 0, torsoG);
  belt.scale.z = 0.8;
  for (const s of [-1, 0, 1]) add(new RoundedBoxGeometry(0.09, 0.1, 0.06, 2, 0.015), leather, s * 0.17, 0.2, 0.2, torsoG);
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 10), lit('#8a9aa0', 0.15), -0.24, 0.2, 0.0, torsoG);

  // 头盔：壳 + 面罩玻璃 + 侧耳 + 头灯 + 天线
  const head = new THREE.Group();
  head.position.set(0, 1.0, 0.02);
  g.add(head);
  const shell = add(new THREE.SphereGeometry(0.28, 32, 20), lit('#b9b098', 0.14), 0, 0, 0, head);
  shell.scale.set(1, 1.02, 1.05);
  const visor = add(
    new THREE.SphereGeometry(0.292, 32, 16, Math.PI / 2 - 0.95, 1.9, 0.75, 1.1),
    new THREE.MeshBasicMaterial({ map: makeVisor(), color: '#d8d8d8', fog: false }),
    0, 0, 0, head,
  );
  visor.scale.set(1, 1.02, 1.05);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12).rotateZ(Math.PI / 2), lit('#5a4a3a', 0.1), s * 0.285, 0, 0, head);
  add(new RoundedBoxGeometry(0.1, 0.05, 0.07, 2, 0.015), lit('#4a3a2c', 0.1), 0, 0.285, 0.1, head);
  add(new THREE.BoxGeometry(0.07, 0.02, 0.01), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0c8').multiplyScalar(1.4) }), 0, 0.285, 0.14, head);
  const ant = add(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 5), dark, 0.16, 0.3, -0.1, head);
  ant.rotation.x = -0.2;

  // 背包：主体 + 双氧气瓶（中段浅色环带）+ 睡垫卷 + 软管
  add(new RoundedBoxGeometry(0.42, 0.5, 0.2, 3, 0.04), pack, 0, 0.42, -0.27);
  for (const s of [-1, 1]) {
    const tank = add(new THREE.CylinderGeometry(0.075, 0.075, 0.52, 16), lit('#8a5a38', 0.12), s * 0.2, 0.44, -0.42);
    add(new THREE.SphereGeometry(0.075, 12, 8), lit('#8a5a38', 0.12), 0, 0.26, 0, tank);
    add(new THREE.SphereGeometry(0.075, 12, 8), lit('#8a5a38', 0.12), 0, -0.26, 0, tank);
    add(new THREE.CylinderGeometry(0.079, 0.079, 0.05, 16), lit('#cfc2a0', 0.14), 0, 0.02, 0, tank);
  }
  const roll = add(new THREE.CylinderGeometry(0.1, 0.1, 0.46, 14).rotateZ(Math.PI / 2), lit('#5d6a5a', 0.12, { map: makeFabric(8) }), 0, 0.74, -0.33);
  for (const x of [-0.12, 0.12]) add(new THREE.CylinderGeometry(0.104, 0.104, 0.03, 14).rotateZ(Math.PI / 2), dark, x, 0, 0, roll);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.1, 0.68, -0.3), V(0.28, 0.88, -0.2), V(0.285, 1.0, 0.0)]), 12, 0.015, 6), dark));

  // 手臂：右臂前伸握棍，左手搭膝；手套 + 袖口
  const sR = V(0.29, 0.58, 0);
  const eR = V(0.32, 0.4, 0.17);
  const hR = V(0.24, 0.4, 0.45);
  g.add(limb(sR, eR, 0.085, suit), limb(eR, hR, 0.075, suit));
  add(new THREE.SphereGeometry(0.09, 10, 8), suit, eR.x, eR.y, eR.z);
  add(new THREE.TorusGeometry(0.08, 0.018, 6, 14), strap, hR.x, hR.y, hR.z - 0.07).rotation.x = Math.PI / 2 - 0.1;
  add(new RoundedBoxGeometry(0.1, 0.09, 0.11, 2, 0.03), leather, hR.x, hR.y, hR.z);
  add(new THREE.CapsuleGeometry(0.025, 0.05, 4, 8), leather, hR.x - 0.04, hR.y + 0.05, hR.z);
  const sL = V(-0.29, 0.58, 0);
  const eL = V(-0.33, 0.38, 0.12);
  const hL = V(-0.17, 0.2, 0.32);
  g.add(limb(sL, eL, 0.085, suit), limb(eL, hL, 0.075, suit));
  add(new THREE.SphereGeometry(0.09, 10, 8), suit, eL.x, eL.y, eL.z);
  add(new RoundedBoxGeometry(0.1, 0.09, 0.11, 2, 0.03), leather, hL.x, hL.y, hL.z);

  // 腿：大腿 → 护膝 → 小腿 → 靴（靴帮/靴头/带横纹的靴底/鞋带）
  const ground = -0.56;
  for (const s of [-1, 1]) {
    const x = s * 0.15;
    g.add(limb(V(x, 0.03, 0.02), V(x, 0.07, 0.43), 0.115, suit));
    const pad = add(new THREE.SphereGeometry(0.1, 14, 10), leather, x, 0.12, 0.45);
    pad.scale.set(1, 0.6, 1);
    g.add(limb(V(x, 0.0, 0.46), V(x, ground + 0.12, 0.54), 0.095, suit));
    add(new RoundedBoxGeometry(0.14, 0.13, 0.28, 3, 0.04), lit('#3d2e22', 0.1), x, ground + 0.09, 0.6);
    const toe = add(new THREE.SphereGeometry(0.075, 10, 8), lit('#4a382a', 0.1), x, ground + 0.08, 0.74);
    toe.scale.set(1, 0.8, 1.1);
    add(new RoundedBoxGeometry(0.15, 0.05, 0.31, 2, 0.02), lit('#1c1612', 0.05), x, ground + 0.025, 0.62);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.152, 0.012, 0.012), lit('#0c0a08', 0), x, ground + 0.002, 0.52 + i * 0.07);
    for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.006, 0.006, 0.1, 5).rotateZ(Math.PI / 2), brass, x, ground + 0.155, 0.56 + i * 0.05);
  }

  // 棍子 + 一颗棉花糖：右手握着，斜斜朝前上方举在手边（不伸进火里）。
  // 第一人称烤棉花糖时，视角里的棍子与棉花糖就是这一根——位置由 handAnchor / tipAnchor 提供。
  const stick = new THREE.Group();
  stick.position.set(hR.x, hR.y, hR.z);
  stick.rotation.x = -0.32;
  g.add(stick);
  add(new THREE.CylinderGeometry(0.007, 0.012, 1.5, 6).rotateX(Math.PI / 2), dark, 0, 0, 0.45, stick);
  const mallowMat = new THREE.MeshLambertMaterial({ color: '#f4efe2', emissive: '#f4efe2', emissiveIntensity: 0.38 });
  const mallow = add(new THREE.CapsuleGeometry(0.045, 0.05, 6, 12).rotateX(Math.PI / 2), mallowMat, 0, 0, 1.15, stick);
  const handAnchor = new THREE.Object3D();
  const tipAnchor = new THREE.Object3D();
  tipAnchor.position.set(0, 0, 1.15);
  stick.add(handAnchor, tipAnchor);

  // 座椅毯：原木上的折叠毛毯
  add(new THREE.BoxGeometry(0.55, 0.035, 0.42), lit('#ffffff', 0.15, { map: makeBlanket() }), 0.0, -0.015, 0.02);

  const x = LANDMARKS.seat.x;
  const z = LANDMARKS.seat.z;
  g.position.set(x, groundHeight(x, z) + 0.56, z);
  g.rotation.y = Math.atan2(-x, -z); // 局部 +z 指向火堆
  shadowed(g);
  visor.castShadow = false;

  // 待机小动作：抬头看天 / 打盹点头 / 晃晃棉花糖棍
  let act: { kind: PersonAction; t0: number; dur: number } | null = null;
  let now = 0;
  let music = 1;
  const bump = (u: number, a: number, b: number): number => THREE.MathUtils.smoothstep(u, 0, a) * (1 - THREE.MathUtils.smoothstep(u, b, 1));
  const update = (t: number): void => {
    now = t;
    torso.scale.y = 1 + 0.006 * Math.sin(t * 1.6);
    let hx = 0; let hy = 0.12 * Math.sin(t * 0.31); let sx = 0; let sy = 0;
    if (act) {
      const u = (t - act.t0) / act.dur;
      if (u >= 1) act = null;
      else if (act.kind === 'lookUp') {
        hx = -0.62 * bump(u, 0.18, 0.78);
        hy = hy * (1 - bump(u, 0.18, 0.78)) - 0.15 * bump(u, 0.18, 0.78);
      } else if (act.kind === 'nod') {
        // 慢慢低头 → 猛地惊醒抬起 → 晃晃脑袋
        const droop = u < 0.62 ? THREE.MathUtils.smoothstep(u, 0, 0.62) : 1 - THREE.MathUtils.smoothstep(u, 0.62, 0.7);
        hx = 0.42 * droop + (u > 0.7 && u < 0.9 ? -0.1 * Math.sin((u - 0.7) / 0.2 * Math.PI) : 0);
        if (u > 0.72) hy += 0.3 * Math.sin((u - 0.72) * 40) * (1 - u) * 1.5;
      } else {
        sx = 0.18 * Math.sin(u * Math.PI * 7) * bump(u, 0.1, 0.9);
        sy = 0.05 * Math.sin(u * Math.PI * 7 + 1) * bump(u, 0.1, 0.9);
      }
    }
    // 听歌：随音乐的起伏轻轻点头（musicK 在 0.92–1.3 之间，1 为无音乐）
    hx += Math.max(0, music - 1) * 0.12 * Math.sin(t * 5.2) ;
    head.rotation.x += (hx - head.rotation.x) * 0.2;
    head.rotation.y += (hy - head.rotation.y) * 0.2;
    stick.rotation.x += ((-0.32 + sx) - stick.rotation.x) * 0.3;
    stick.position.y = hR.y + 0.012 * Math.sin(t * 0.9) + sy;
  };
  const play = (kind: PersonAction): void => {
    if (act) return;
    act = { kind, t0: now, dur: kind === 'lookUp' ? 4.2 : kind === 'nod' ? 4.6 : 2.4 };
  };
  /** 手上的棉花糖随第一人称里烤出来的颜色变化；没有（吃掉了、换棍中）就隐藏 */
  const setMarshmallow = (color: THREE.Color, present: boolean): void => {
    mallow.visible = present;
    mallowMat.color.copy(color);
    mallowMat.emissive.copy(color).multiplyScalar(0.3);
  };
  /** 第一人称时：隐藏人物身体、棍子单独控制（棍子由第一人称的同一根接管） */
  const setBodyVisible = (v: boolean): void => { g.children.forEach((c) => { if (c !== stick) c.visible = v; }); };
  const setStickVisible = (v: boolean): void => { stick.visible = v; };
  const setMusic = (k: number): void => { music = k; };
  return { group: g, update, play, setMusic, get busy() { return act !== null; }, setMarshmallow, setBodyVisible, setStickVisible, handAnchor, tipAnchor };
}

/** 一箱立着的唱片（放在收音机旁）。 */
export function createRecordCrate(): THREE.Group {
  // 一箱唱片：板条木箱（贴木纹+钉头）、四根角柱、11 张封套（边是纸色、面是印刷封面），一张面朝镜头斜靠
  const crate = new THREE.Group();
  const plank = makeWoodPlank(11, { planks: 3, vertical: false });
  const crateWood = lit('#6b4430', 0.14, { map: plank.map, bumpMap: plank.bump, bumpScale: 0.4 });
  const postWood = lit('#4d3324', 0.12);
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.34), crateWood);
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.025), crateWood);
  front.position.set(0, 0.1, 0.165);
  const back = front.clone();
  back.position.z = -0.165;
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.2, 0.34), crateWood);
  sideL.position.set(-0.22, 0.1, 0);
  const sideR = sideL.clone();
  sideR.position.x = 0.22;
  crate.add(bottom, front, back, sideL, sideR);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), postWood);
    post.position.set(sx * 0.225, 0.11, sz * 0.17);
    crate.add(post);
  }
  const paperEdge = lit('#a89f84', 0.12);
  const rand = mulberry32(WORLD.seed + 9);
  for (let i = 0; i < 11; i++) {
    const face = lit('#a8a090', 0.1, { map: makeSleeve(i) });
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.3, 0.3), [face, face, paperEdge, paperEdge, paperEdge, paperEdge]);
    sleeve.position.set(-0.18 + i * 0.036, 0.2, 0);
    sleeve.rotation.z = (rand() - 0.5) * 0.18;
    crate.add(sleeve);
  }
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.012), [paperEdge, paperEdge, paperEdge, paperEdge, lit('#a8a090', 0.12, { map: makeSleeve(3) }), paperEdge]);
  cover.position.set(0.08, 0.2, 0.13);
  cover.rotation.x = -0.28;
  crate.add(cover);
  // 箱底垫一块扁石，免得"漂"在地上
  const slab = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.42), lit('#4f5258', 0.1));
  slab.position.y = -0.005;
  crate.add(slab);
  crate.position.set(-1.1, 0.03, 0.4);
  crate.rotation.y = 0.5;
  return crate;
}

export interface NotebookLog {
  playlist: string;
  tracks: Array<{ title: string }>;
  index: number;
  comment: string | undefined;
}

export interface Notebook {
  group: THREE.Group;
  /** 写字的平面（命中测试用） */
  text: THREE.Mesh;
  setLog: (log: NotebookLog) => void;
  trackAt: (uv: THREE.Vector2) => number;
  setHoverRow: (i: number) => void;
  starHit: (uv: THREE.Vector2) => boolean;
  toggleStar: (uv: THREE.Vector2) => boolean;
}

/**
 * 笔记本（A 级）：树桩上摊开的硬皮日志本——封面包边、层叠的页边、书脊、垂下的丝带书签，
 * 旁边有一支铅笔和一只搪瓷杯。左页写曲目信息，右页写我的评语（画布文字贴图）。
 */
export function createNotebook(): Notebook {
  const g = new THREE.Group();
  g.add(createStump(0.42, 0.45, 5));
  const top = 0.45;

  const coverMat = lit(PALETTE.bookCover, 0.16);
  const paperMat = new THREE.MeshLambertMaterial({ map: makePaper(2), color: '#d8ccaa', emissive: '#b9ad8c', emissiveIntensity: 0.1 });
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.024, 0.6), coverMat);
  cover.position.y = top + 0.012;
  g.add(cover);
  // 书脊：略隆起的圆柱，沿 z 轴
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.6, 10).rotateX(Math.PI / 2), coverMat);
  spine.position.set(0, top + 0.03, 0);
  g.add(spine);
  // 页块：每侧三层逐级内缩，形成纸页的层叠边缘
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const blockW = 0.4 - k * 0.006;
      const block = new THREE.Mesh(new THREE.BoxGeometry(blockW, 0.01, 0.52 - k * 0.008), k === 2 ? paperMat : lit('#a89a78', 0.18));
      block.position.set(side * (0.215 + k * 0.001), top + 0.029 + k * 0.011, 0);
      g.add(block);
    }
  }

  // 文字平面
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const textMat = new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.12, transparent: true });
  const text = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), textMat);
  text.rotation.x = -Math.PI / 2;
  text.position.y = top + 0.0645;
  g.add(text);

  // 丝带书签：从页间垂到桌外
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.003, 0.26), lit('#7a3a2a', 0.2));
  ribbon.position.set(0.02, top + 0.066, 0.36);
  ribbon.rotation.x = 0.1;
  g.add(ribbon);

  // 铅笔
  const pencil = new THREE.Group();
  pencil.add(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6).rotateZ(Math.PI / 2), lit('#c9a14a', 0.2)));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.02, 6).rotateZ(Math.PI / 2), lit('#2a2a2e', 0.1));
  tip.position.x = -0.095;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0068, 0.02, 6).rotateZ(Math.PI / 2), lit(PALETTE.brass, 0.3));
  ferrule.position.x = 0.09;
  pencil.add(tip, ferrule);
  pencil.position.set(-0.44, top + 0.02, 0.12);
  pencil.rotation.y = 0.45;
  g.add(pencil);

  // 搪瓷杯：浅蓝灰杯身 + 深色口沿 + 把手
  const mug = new THREE.Group();
  mug.add(new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.09, 16), lit('#8a9aa0', 0.18)));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.005, 6, 18), lit('#2a3238', 0.1));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.045;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 6, 12, Math.PI), lit('#8a9aa0', 0.18));
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(0.055, 0, 0);
  mug.add(rim, handle);
  mug.position.set(0.3, top + 0.047, -0.3);
  g.add(mug);

  const ink = '#1f160c';
  const font = (px: number): string => `${px}px "Noto Sans SC","Microsoft YaHei","PingFang SC","Hiragino Sans",sans-serif`;
  const wrap = (ctx: CanvasRenderingContext2D, str: string, maxW: number): string[] => {
    const lines: string[] = [];
    let cur = '';
    for (const ch of str) {
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) lines.push(cur);
    return lines;
  };

  // 星标：存在 localStorage 里，下次打开还在
  const STAR_KEY = 'musicbox.stars';
  const stars = new Set<string>();
  try { for (const k of JSON.parse(localStorage.getItem(STAR_KEY) ?? '[]') as string[]) stars.add(k); } catch { /* 忽略损坏的存档 */ }
  const starKey = (log: NotebookLog, i: number): string => `${log.playlist}|${log.tracks[i]?.title ?? i}`;
  const ROW0 = 130;
  const ROWH = 62;
  const ROWS = 7;
  let hoverRow = -1;
  let lastLog: NotebookLog = { playlist: '', tracks: [], index: 0, comment: undefined };
  const setLog = (log: NotebookLog): void => {
    lastLog = log;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = ink;
    ctx.textBaseline = 'top';
    // 左页：当前歌单的曲目表（点一行就换歌）
    ctx.font = font(36);
    ctx.globalAlpha = 0.55;
    ctx.fillText(`LOG / ${log.playlist}`, 70, 60);
    ctx.globalAlpha = 1;
    const first = Math.max(0, Math.min(log.index - 3, log.tracks.length - ROWS));
    for (let k = 0; k < ROWS; k++) {
      const i = first + k;
      const t = log.tracks[i];
      if (!t) break;
      const y = ROW0 + k * ROWH;
      const on = i === log.index;
      if (k === hoverRow && !on) { ctx.globalAlpha = 0.12; ctx.fillRect(56, y - 6, 430, ROWH - 6); }
      ctx.globalAlpha = on ? 1 : 0.7;
      ctx.font = on ? `600 ${font(40)}` : font(38);
      let label = `${on ? '▸' : String(i + 1).padStart(2, ' ')}  ${t.title}`;
      while (ctx.measureText(label).width > 350 && label.length > 4) label = label.slice(0, -2) + '…';
      ctx.fillText(label, 70, y);
      // 页边的星标：标过的是实心金星，没标的是淡淡的空心星
      const starred = stars.has(starKey(log, i));
      ctx.save();
      ctx.globalAlpha = starred ? 1 : 0.28;
      ctx.font = font(40);
      ctx.fillStyle = starred ? '#b0741a' : ink;
      ctx.fillText(starred ? '★' : '☆', 452, y);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // 右页：评语
    ctx.font = font(44);
    const body = log.comment && log.comment.trim() ? log.comment : '（还没有评语）';
    ctx.globalAlpha = log.comment && log.comment.trim() ? 1 : 0.4;
    wrap(ctx, body, 400).slice(0, 7).forEach((l, i) => ctx.fillText(l, 560, 70 + i * 66));
    ctx.globalAlpha = 1;
    // 署名水印：右页右下角固定位置
    ctx.save();
    ctx.font = font(26); ctx.textAlign = 'right'; ctx.globalAlpha = 0.42;
    ctx.fillText('@RozW7749', 964, 592);
    ctx.restore();
    tex.needsUpdate = true;
  };
  /** 命中测试：uv → 曲目序号（没点到曲目行返回 -1） */
  const trackAt = (uv: THREE.Vector2): number => {
    const px = uv.x * 1024;
    const py = (1 - uv.y) * 640;
    if (px < 56 || px > 490 || py < ROW0 - 6) return -1;
    const k = Math.floor((py - (ROW0 - 6)) / ROWH);
    if (k < 0 || k >= ROWS) return -1;
    const first = Math.max(0, Math.min(lastLog.index - 3, lastLog.tracks.length - ROWS));
    return first + k < lastLog.tracks.length ? first + k : -1;
  };
  /** uv 是否落在某一行的星标上 */
  const starHit = (uv: THREE.Vector2): boolean => uv.x * 1024 >= 436 && uv.x * 1024 <= 492 && trackAt(uv) >= 0;
  /** 切换该行的星标，返回切换后是否标星 */
  const toggleStar = (uv: THREE.Vector2): boolean => {
    const i = trackAt(uv);
    if (i < 0) return false;
    const k = starKey(lastLog, i);
    const on = !stars.has(k);
    if (on) stars.add(k); else stars.delete(k);
    try { localStorage.setItem(STAR_KEY, JSON.stringify([...stars])); } catch { /* 存储不可用则只在本次有效 */ }
    setLog(lastLog);
    return on;
  };
  const setHoverRow = (i: number): void => {
    const first = Math.max(0, Math.min(lastLog.index - 3, lastLog.tracks.length - ROWS));
    const k = i < 0 ? -1 : i - first;
    if (k !== hoverRow) { hoverRow = k; setLog(lastLog); }
  };  setLog(lastLog);

  const x = LANDMARKS.notebook.x;
  const z = LANDMARKS.notebook.z;
  g.position.set(x, groundHeight(x, z), z);
  g.rotation.y = Math.atan2(-x, -z); // 阅读面（局部 +z）朝向火堆一侧：像是坐在火边的人会翻看的，而不是摆给镜头看的
  shadowed(g);
  text.castShadow = false;
  return { group: g, text, setLog, trackAt, setHoverRow, starHit, toggleStar };
}
