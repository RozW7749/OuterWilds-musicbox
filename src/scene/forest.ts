import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { mulberry32, smoothstep } from './noise';
import { groundHeight, skyWindow } from './terrain';
import { EXCLUSIONS } from './landmarks';
import { conifer, applyWind } from './foliage';
import { makeFrondTexture } from './textures';

/** 基于坐标的确定性抖动，返回 -1..1。 */
function jitter(x: number, y: number, z: number, seed: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 4.1414) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

/**
 * 树干：笔直、微弯，根部外扩出粗壮的树根，顶部收细；平滑着色。
 * 顶点色：根部略暗（接地遮蔽）、中段最亮、顶部被树冠遮住而变暗；竖向树皮棱用颜色深浅表现。
 */
function trunkGeometry(seed: number): THREE.BufferGeometry {
  const RADIAL = 12;
  const g = new THREE.CylinderGeometry(0.22, 0.44, 16, RADIAL, 14);
  g.translate(0, 8, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const bendX = 0.5 + 0.35 * jitter(seed, 0, 0, 1);
  const bendZ = 0.5 + 0.35 * jitter(0, seed, 0, 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    // 根部外扩，并沿几个方位拉出树根的"脚"
    const rootLobe = 1 + 0.35 * Math.exp(-y * 1.6) * (0.5 + 0.5 * Math.sin(ang * 4 + seed));
    const flare = (1 + 0.5 * Math.exp(-y * 1.3)) * rootLobe;
    const ridge = 1 + 0.06 * jitter(Math.round(ang * 2.2), 0, 0, seed);
    pos.setX(i, x * flare * ridge + Math.sin(y * 0.18) * bendX * (y / 16));
    pos.setZ(i, z * flare * ridge + Math.cos(y * 0.16) * bendZ * (y / 16));
    const bark = 0.8 + 0.28 * (0.5 + 0.5 * jitter(Math.round(ang * 3), Math.floor(y * 0.7), 0, seed + 5));
    const v = bark * (0.72 + 0.36 * smoothstep(0, 3.5, y)) * (1 - 0.7 * smoothstep(4.5, 12, y));
    colors[i * 3] = v; colors[i * 3 + 1] = v; colors[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

const TREE_CAP = 520;

export function createForest(): THREE.Group {
  const rand = mulberry32(WORLD.seed + 2);
  const MIN_DIST = 3.4;
  const CELL = MIN_DIST;
  const grid = new Map<string, Array<[number, number]>>();
  const accepted: Array<{ x: number; z: number; k: number; wv: number; rot: number }> = [];

  const near = (x: number, z: number): boolean => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = grid.get(`${cx + i},${cz + j}`);
        if (!list) continue;
        for (const [px, pz] of list) if ((px - x) ** 2 + (pz - z) ** 2 < MIN_DIST * MIN_DIST) return true;
      }
    }
    return false;
  };
  const excluded = (x: number, z: number): boolean => EXCLUSIONS.some((e) => (e.x - x) ** 2 + (e.z - z) ** 2 < e.r * e.r);

  for (let tries = 0; tries < 12000 && accepted.length < TREE_CAP; tries++) {
    const a = rand() * Math.PI * 2;
    // 面积均匀采样；靠近空地的一圈概率低（稀疏），越往外越密
    const r = Math.sqrt(WORLD.clearingRadius ** 2 + rand() * (WORLD.forestRadius ** 2 - WORLD.clearingRadius ** 2));
    const density = 0.15 + 0.85 * smoothstep(WORLD.clearingRadius, WORLD.clearingRadius + 22, r);
    if (rand() > density) continue;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (excluded(x, z) || near(x, z)) continue;
    // 天空窗口：近处（r<45）不种树，远处的树压矮，保证主机位能看见行星
    const win = skyWindow((Math.atan2(x, -z) * 180) / Math.PI);
    if (win > 0.5 && r < 45) continue;
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const list = grid.get(key) ?? [];
    list.push([x, z]);
    grid.set(key, list);
    accepted.push({ x, z, k: (0.85 + rand() * 0.7) * (1 - 0.3 * win), wv: 0.88 + rand() * 0.28, rot: rand() * Math.PI * 2 });
  }

  const frond = makeFrondTexture();
  const trunkC = new THREE.Color(PALETTE.trunk);
  const canopyC = new THREE.Color(PALETTE.canopy);
  const canopyD = new THREE.Color(PALETTE.canopyDark);

  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();

  // 两种树形交替，避免整片森林"复制粘贴"
  for (let variant = 0; variant < 2; variant++) {
    const mine = accepted.filter((_, i) => i % 2 === variant);
    const trunks = new THREE.InstancedMesh(trunkGeometry(variant * 7 + 1), new THREE.MeshLambertMaterial({ vertexColors: true }), mine.length);
    const canopyMat = new THREE.MeshLambertMaterial({
      map: frond, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true,
    });
    applyWind(canopyMat, 0.1, 4.0, 12);
    const canopies = new THREE.InstancedMesh(conifer(variant), canopyMat, mine.length);
    mine.forEach((t, i) => {
      q.setFromAxisAngle(up, t.rot);
      p.set(t.x, groundHeight(t.x, t.z) - 0.3, t.z);
      s.set(t.k * t.wv, t.k, t.k * t.wv);
      m.compose(p, q, s);
      trunks.setMatrixAt(i, m);
      canopies.setMatrixAt(i, m);
      const v = 0.8 + rand() * 0.4;
      trunks.setColorAt(i, c.copy(trunkC).multiplyScalar(v));
      canopies.setColorAt(i, c.copy(canopyD).lerp(canopyC, 0.25 + rand() * 0.75).multiplyScalar(0.85 + rand() * 0.3));
    });
    for (const mesh of [trunks, canopies]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // 实例包围球不准，直接关闭
      group.add(mesh);
    }
  }
  return group;
}
