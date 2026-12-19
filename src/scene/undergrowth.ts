import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { mulberry32, fbm2D, smoothstep } from './noise';
import { groundHeight, pathWeight } from './terrain';
import { fern, grassTuft, applyWind } from './foliage';
import { makeFrondTexture, makeGrassTexture } from './textures';
import { makeRock } from './rocks';
import { EXCLUSIONS } from './landmarks';

/** 林下植被：蕨类、草簇、以及林缘的大石块。越靠近营地越稀疏，越靠近树林越密。 */
export function createUndergrowth(): THREE.Group {
  const group = new THREE.Group();
  const rand = mulberry32(WORLD.seed + 8);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();

  const inExclusion = (x: number, z: number): boolean =>
    EXCLUSIONS.some((e, i) => i !== 1 && (e.x - x) ** 2 + (e.z - z) ** 2 < (e.r * 0.45) ** 2);

  // 通用撒点：在环形区域内按密度函数拒绝采样
  const scatter = (count: number, rMin: number, rMax: number, density: (x: number, z: number, r: number) => number,
    place: (x: number, z: number, i: number) => void): void => {
    let placed = 0;
    for (let tries = 0; tries < count * 12 && placed < count; tries++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rMin * rMin + rand() * (rMax * rMax - rMin * rMin));
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (inExclusion(x, z)) continue;
      if (rand() > density(x, z, r)) continue;
      place(x, z, placed++);
    }
  };

  // —— 蕨类 ——
  const fernTex = makeFrondTexture();
  [3, 4].forEach((variant) => {
    const mat = new THREE.MeshLambertMaterial({ map: fernTex, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true });
    applyWind(mat, 0.05, 0.1, 0.8);
    const COUNT = 130;
    const mesh = new THREE.InstancedMesh(fern(variant * 13), mat, COUNT);
    const fernC = new THREE.Color(PALETTE.fern);
    let n = 0;
    scatter(COUNT, 3.5, 34, (x, z, r) => {
      const wet = smoothstep(0.35, 0.7, fbm2D(x * 0.1 + 9, z * 0.1, 3, 41));
      return (0.12 + 0.88 * smoothstep(8, 20, r)) * (0.35 + 0.65 * wet) * (1 - pathWeight(x, z));
    }, (x, z) => {
      q.setFromAxisAngle(up, rand() * 6.28);
      p.set(x, groundHeight(x, z), z);
      const k = 0.8 + rand() * 0.8;
      s.set(k, k * (0.85 + rand() * 0.3), k);
      m.compose(p, q, s);
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, c.copy(fernC).multiplyScalar(0.55 + rand() * 0.5).lerp(new THREE.Color(PALETTE.moss), rand() * 0.3));
      n++;
    });
    mesh.count = n;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  });

  // —— 草簇 ——
  const grassMat = new THREE.MeshLambertMaterial({
    map: makeGrassTexture(), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: true,
  });
  applyWind(grassMat, 0.06, 0.1, 0.5);
  const GRASS = 520;
  const grass = new THREE.InstancedMesh(grassTuft(77), grassMat, GRASS);
  const grassC = new THREE.Color(PALETTE.grass);
  let gn = 0;
  scatter(GRASS, 3.8, 30, (x, z, r) => {
    const field = smoothstep(0.3, 0.65, fbm2D(x * 0.12 - 7, z * 0.12 + 3, 3, 43));
    // 镜头前方的走廊（z>4.5）保持干净：前景杂草会遮住火堆这个视觉焦点
    const foreground = z > 4.5 && Math.abs(x) < 9 ? 0.04 : 1;
    return (0.2 + 0.8 * smoothstep(5, 14, r)) * (0.25 + 0.75 * field) * (1 - pathWeight(x, z)) * foreground;
  }, (x, z) => {
    q.setFromAxisAngle(up, rand() * 6.28);
    p.set(x, groundHeight(x, z) - 0.02, z);
    const k = 0.45 + rand() * 0.6;
    s.set(k, k * (0.8 + rand() * 0.6), k);
    m.compose(p, q, s);
    grass.setMatrixAt(gn, m);
    grass.setColorAt(gn, c.copy(grassC).multiplyScalar(0.5 + rand() * 0.55).lerp(new THREE.Color(PALETTE.litter), rand() * 0.35));
    gn++;
  });
  grass.count = gn;
  grass.receiveShadow = true;
  grass.frustumCulled = false;
  group.add(grass);

  // —— 林缘大石块：成团出现，给森林边缘增加体量和停顿 ——
  const rockGeos = [makeRock(201, 2), makeRock(202, 2)];
  rockGeos.forEach((geo, gi) => {
    const COUNT = 16;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), COUNT);
    let n = 0;
    scatter(COUNT, 9, 40, (x, z, r) => 0.1 + 0.9 * smoothstep(10, 22, r) * smoothstep(0.4, 0.7, fbm2D(x * 0.07 + gi * 30, z * 0.07, 3, 47)), (x, z) => {
      q.setFromAxisAngle(up, rand() * 6.28);
      const k = 0.7 + rand() * 1.6;
      p.set(x, groundHeight(x, z) + k * 0.15, z);
      s.set(k * (1 + rand() * 0.5), k * (0.8 + rand() * 0.5), k * (1 + rand() * 0.5));
      m.compose(p, q, s);
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, c.setScalar(0.65 + rand() * 0.5));
      n++;
    });
    mesh.count = n;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  });

  return group;
}
