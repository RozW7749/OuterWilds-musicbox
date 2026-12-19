import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { fbm2D, mulberry32, smoothstep } from './noise';
import { CABIN_DOOR, POND } from './landmarks';
import { makeRock } from './rocks';
import { makeGroundDetailTexture } from './textures';

/** 天空窗口权重（0..1）：方位角（度）落在 −46°…+16° 内为 1，两侧柔化。 */
export function skyWindow(bearingDeg: number): number {
  return smoothstep(-52, -40, bearingDeg) * (1 - smoothstep(10, 22, bearingDeg));
}

/** 地面高度：中央是平整空地，向外逐渐隆起成环形盆地（类似村庄所在的陨石坑），树冠剪影因此衬在天空前。 */
export function groundHeight(x: number, z: number): number {
  const d = Math.hypot(x, z);
  // 天空窗口：方位 −46°…+16°（−z 为 0°，向右为正）压低盆地边缘，让天空与行星露出来
  const bearing = (Math.atan2(x, -z) * 180) / Math.PI;
  const window = skyWindow(bearing);
  const rim = smoothstep(WORLD.clearingRadius - 4, WORLD.forestRadius - 10, d) * (1 - 0.55 * window);
  const hills = (fbm2D(x * 0.035, z * 0.035, 4, 7) - 0.5) * 2; // -1..1
  const bumps = (fbm2D(x * 0.25, z * 0.25, 2, 13) - 0.5) * 0.25;
  const pe = Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
  const pondDip = 0.22 * (1 - smoothstep(0.55, 1.3, pe));
  return rim * rim * 24 + hills * 4.5 * smoothstep(6, 30, d) + bumps * smoothstep(2, 8, d) - pondDip;
}

/** 点到线段距离，用于小径。 */
function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz)));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/** 小径权重 0..1：门前到火堆的一条被踩实的泥路，火堆周围一圈也被踩平。 */
export function pathWeight(x: number, z: number): number {
  const wobble = (fbm2D(x * 0.4, z * 0.4, 2, 31) - 0.5) * 0.5;
  const line = 1 - smoothstep(0.35, 1.15, distToSegment(x, z, CABIN_DOOR.x, CABIN_DOOR.z, 0, 0) + wobble);
  const ring = 1 - smoothstep(1.8, 3.4, Math.hypot(x, z) + wobble * 1.5);
  return Math.max(line * 0.85, ring);
}

export function createTerrain(): THREE.Mesh {
  const SIZE = 300;
  const SEG = 420;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const soil = new THREE.Color(PALETTE.soil);
  const dark = new THREE.Color(PALETTE.soilDark);
  const litter = new THREE.Color(PALETTE.litter);
  const moss = new THREE.Color(PALETTE.moss);
  const path = new THREE.Color(PALETTE.path);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));

    // 土色三色混合：赭褐泥土 / 深色落叶层 / 苔藓，大尺度斑块决定谁占主导
    const patchA = fbm2D(x * 0.07, z * 0.07, 3, 21);
    const patchB = fbm2D(x * 0.13 + 40, z * 0.13 - 20, 3, 22);
    c.copy(dark).lerp(soil, 0.3 + patchA * 0.7);
    c.lerp(litter, smoothstep(0.45, 0.8, patchB) * 0.8);
    c.lerp(moss, smoothstep(0.62, 0.9, fbm2D(x * 0.09 - 15, z * 0.09 + 8, 3, 23)) * 0.55);
    // 小径：偏亮的踩实泥土
    c.lerp(path, pathWeight(x, z) * 0.75);
    // 离营地越远越暗，沉入森林的阴影
    c.multiplyScalar(1 - 0.22 * smoothstep(6, 45, Math.hypot(x, z)));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const detail = makeGroundDetailTexture();
  detail.repeat.set(75, 75);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: detail, bumpMap: detail, bumpScale: 1.6 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** 散落在营地周围的石子与石块：近处多而小，偶有较大的圆石。 */
export function createPebbles(): THREE.Group {
  const group = new THREE.Group();
  const variants = [makeRock(71), makeRock(72), makeRock(73)];
  const COUNT = 90;
  const rand = mulberry32(WORLD.seed + 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();

  variants.forEach((geo, vi) => {
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), COUNT);
    for (let i = 0; i < COUNT; i++) {
      const a = rand() * Math.PI * 2;
      const r = 2.4 + Math.sqrt(rand()) * (WORLD.clearingRadius + 8);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const size = 0.06 + Math.pow(rand(), 3.5) * (vi === 2 ? 0.55 : 0.3);
      p.set(x, groundHeight(x, z) + size * 0.2, z);
      e.set(0, rand() * 6.28, 0);
      q.setFromEuler(e);
      s.set(size * (0.9 + rand() * 0.5), size * (0.8 + rand() * 0.4), size * (0.9 + rand() * 0.5));
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.setScalar(0.75 + rand() * 0.5));
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
