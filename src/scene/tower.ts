import * as THREE from 'three';
import { PALETTE } from './palette';
import { groundHeight } from './terrain';
import { stringLights } from './lights';

const lambert = (color: THREE.ColorRepresentation, flat = false): THREE.MeshLambertMaterial =>
  new THREE.MeshLambertMaterial({ color, flatShading: flat });

/** 在两点之间放一根圆柱梁。 */
function beam(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, len, 7), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  mesh.castShadow = true;
  return mesh;
}

/**
 * 瞭望塔：四条微微收拢的木腿、层层交叉的斜撑、带护栏的平台、顶上的小木屋和一面缓缓转动的雷达天线，
 * 整座塔挂满暖色灯串。它立在林间雾里，是画面远处的第二个暖光源点，也呼应"露营 + NASA"的主题。
 */
function haloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export interface Tower {
  group: THREE.Group;
  update: (t: number) => void;
  /** 拾取用的不可见球（罩住平台与信号灯） */
  hit: THREE.Mesh;
  /** 发一串灯号：'.' 短闪 '-' 长闪，' ' 间隔；每闪一次回调一次（用来配蜂鸣） */
  signal: (pattern: string, onFlash: (long: boolean) => void) => void;
  readonly busy: boolean;
}

export function createTower(x: number, z: number): Tower {
  const g = new THREE.Group();
  const wood = lambert(PALETTE.wood);
  const dark = lambert(PALETTE.woodDark);
  const H = 10;
  const B = 1.8; // 底部半宽
  const T = 1.05; // 顶部半宽
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const base = corners.map(([sx, sz]) => new THREE.Vector3(sx * B, 0, sz * B));
  const top = corners.map(([sx, sz]) => new THREE.Vector3(sx * T, H, sz * T));

  // 四条腿
  base.forEach((b, i) => g.add(beam(b.clone().setY(-0.4), top[i], 0.15, dark)));
  // 每隔一层的水平梁与交叉斜撑
  const levels = [0.25, 0.5, 0.75, 1];
  const ringAt = (f: number): THREE.Vector3[] => corners.map(([sx, sz]) => {
    const half = THREE.MathUtils.lerp(B, T, f);
    return new THREE.Vector3(sx * half, f * H, sz * half);
  });
  let prev = base;
  levels.forEach((f) => {
    const ring = ringAt(f);
    for (let i = 0; i < 4; i++) {
      g.add(beam(ring[i], ring[(i + 1) % 4], 0.07, wood));
      g.add(beam(prev[i], ring[(i + 1) % 4], 0.045, wood)); // 斜撑
      g.add(beam(prev[(i + 1) % 4], ring[i], 0.045, wood));
    }
    prev = ring;
  });

  // 平台与护栏
  const deck = new THREE.Mesh(new THREE.BoxGeometry(T * 2 + 0.9, 0.18, T * 2 + 0.9), wood);
  deck.position.y = H + 0.1;
  deck.castShadow = true;
  g.add(deck);
  const rail = T + 0.4;
  corners.forEach(([sx, sz], i) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 6), dark);
    post.position.set(sx * rail, H + 0.6, sz * rail);
    g.add(post);
    const nx = corners[(i + 1) % 4];
    g.add(beam(new THREE.Vector3(sx * rail, H + 1.05, sz * rail), new THREE.Vector3(nx[0] * rail, H + 1.05, nx[1] * rail), 0.035, dark));
  });

  // 小木屋 + 屋顶 + 暖色小窗
  const hut = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.6), wood);
  hut.position.set(0, H + 0.85, 0);
  hut.castShadow = true;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.8, 4), lambert(PALETTE.roof, true));
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, H + 1.9, 0);
  roof.castShadow = true;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.windowGlow).multiplyScalar(1.3), fog: false }));
  glow.position.set(0, H + 0.95, 0.81);
  g.add(hut, roof, glow);

  // 天线：细桅杆 + 转动的碟形天线
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.2, 6), dark);
  mast.position.set(0, H + 2.7, 0);
  g.add(mast);
  const dishPivot = new THREE.Group();
  dishPivot.position.set(0, H + 3.35, 0);
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 20, 8, 0, Math.PI * 2, 0, 0.85),
    new THREE.MeshLambertMaterial({ color: '#8d9490', side: THREE.DoubleSide }),
  );
  dish.rotation.x = Math.PI / 2 + 0.35;
  const feed = beam(new THREE.Vector3(0, 0, 0.0), new THREE.Vector3(0, 0.1, 0.62), 0.022, dark);
  dishPivot.add(dish, feed);
  g.add(dishPivot);

  // 梯子
  const ladderX = B * 0.55;
  const ladderTop = new THREE.Vector3(ladderX, H, B - 0.15);
  const ladderBot = new THREE.Vector3(ladderX + 0.2, 0, B + 0.25);
  g.add(beam(ladderBot.clone().add(new THREE.Vector3(-0.22, 0, 0)), ladderTop.clone().add(new THREE.Vector3(-0.22, 0, 0)), 0.03, dark));
  g.add(beam(ladderBot.clone().add(new THREE.Vector3(0.22, 0, 0)), ladderTop.clone().add(new THREE.Vector3(0.22, 0, 0)), 0.03, dark));

  // 灯串：平台四角垂向地面桩子，加一圈环绕护栏
  const stakes = corners.map(([sx, sz]) => new THREE.Vector3(sx * (B + 2.4), 0.4, sz * (B + 2.4)));
  corners.forEach(([sx, sz], i) => {
    g.add(stringLights(new THREE.Vector3(sx * rail, H + 0.9, sz * rail), stakes[i], 9, 1.0));
    const nx = corners[(i + 1) % 4];
    g.add(stringLights(new THREE.Vector3(sx * rail, H + 1.05, sz * rail), new THREE.Vector3(nx[0] * rail, H + 1.05, nx[1] * rail), 6, 0.18));
  });

  // 信号灯：护栏角柱顶上一颗红色小灯 + 加性光晕，平时慢慢呼吸，点击后打一串灯号
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3a2a'), fog: false });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), beaconMat);
  beacon.position.set(rail, H + 1.2, rail);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: new THREE.Color('#ff4a30'),
  }));
  halo.position.copy(beacon.position);
  halo.raycast = () => undefined;
  beacon.raycast = () => undefined;
  g.add(beacon, halo);
  const hit = new THREE.Mesh(new THREE.SphereGeometry(2.0, 8, 6), new THREE.MeshBasicMaterial());
  hit.visible = false;
  hit.position.set(0, H + 1.2, 0);
  g.add(hit);

  g.position.set(x, groundHeight(x, z), z);
  g.rotation.y = Math.atan2(-x, -z);
  // 灯号队列
  let seq: Array<{ at: number; dur: number; long: boolean }> = [];
  let seqT0 = 0;
  let fired = 0;
  let pending: ((long: boolean) => void) | null = null;
  let level = 0;
  const signal = (pattern: string, onFlash: (long: boolean) => void): void => {
    seq = []; let at = 0.15;
    for (const ch of pattern) {
      if (ch === ' ') { at += 0.45; continue; }
      const long = ch === '-';
      const dur = long ? 0.42 : 0.14;
      seq.push({ at, dur, long }); at += dur + 0.2;
    }
    seqT0 = -1; fired = 0; pending = onFlash;
  };
  const update = (t: number): void => {
    dishPivot.rotation.y = t * 0.35;
    if (seqT0 === -1) seqT0 = t;
    let on = 0;
    if (seq.length) {
      const u = t - seqT0;
      for (let i = 0; i < seq.length; i++) {
        const s = seq[i];
        if (u >= s.at && i >= fired) { fired = i + 1; pending?.(s.long); }
        if (u >= s.at && u < s.at + s.dur) on = 1;
      }
      const last = seq[seq.length - 1];
      if (u > last.at + last.dur + 0.3) { seq = []; pending = null; }
    }
    const idle = 0.25 + 0.2 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.2), 3);
    level += ((seq.length ? on : idle) - level) * 0.4;
    beaconMat.color.set('#ff3a2a').multiplyScalar(0.5 + level * 3);
    halo.scale.setScalar(0.1 + level * 1.6);
    halo.material.opacity = Math.min(1, 0.3 + level * 0.8);
  };
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
  return { group: g, update, hit, signal, get busy() { return seq.length > 0; } };
}
