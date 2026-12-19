import * as THREE from 'three';
import { PALETTE } from './palette';
import { mulberry32 } from './noise';
import { groundHeight } from './terrain';
import { POND } from './landmarks';
import { makeRock } from './rocks';
import { makeBark } from './craft';

/**
 * 夜里的自然造景（克制，只放在主画面的空隙里）：
 * 一汪映着星光的小水塘（岸边石圈、芦苇、睡莲叶）、几丛会发光的蘑菇和月光花、蕨丛、长着苔的圆石。
 */
export interface ShroomCluster {
  /** 不可见的拾取球 */
  hit: THREE.Mesh;
  caps: THREE.Mesh[];
  mat: THREE.MeshBasicMaterial;
  base: THREE.Color;
  glow: THREE.Mesh;
  pulse: number;
  /** 世界坐标中心（萤火虫被吸引时用） */
  center: THREE.Vector3;
}
export interface Nature {
  group: THREE.Group;
  update: (t: number, dt: number) => void;
  shrooms: ShroomCluster[];
  /** 池塘的不可见拾取面，uv 即水面圆盘坐标 */
  pondHit: THREE.Mesh;
  /** 在水面圆盘 uv 处激起一圈涟漪 */
  ripple: (uv: THREE.Vector2) => void;
  /** 让某簇蘑菇亮一下 */
  pulse: (i: number) => void;
}

const rnd = mulberry32(9917);

function pondWaterY(): number { return groundHeight(POND.x, POND.z) + 0.15; }

function createPond(group: THREE.Group, uniforms: { uTime: { value: number }; uRip: { value: THREE.Vector3[] } }): THREE.Mesh {
  const y = pondWaterY();
  const geo = new THREE.CircleGeometry(1, 48);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uRip[4]; varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec2 q = vUv * 2.0 - 1.0;
        float r = length(q);
        float edge = smoothstep(1.0, 0.8, r);
        // 深青蓝的水面，靠岸略浅
        vec3 col = mix(vec3(0.035, 0.085, 0.12), vec3(0.07, 0.16, 0.19), smoothstep(0.2, 1.0, r));
        // 倒映的星点：格子里随机亮起并闪烁
        vec2 g = vUv * vec2(70.0, 46.0);
        vec2 id = floor(g);
        float s = step(0.965, h(id)) * smoothstep(0.35, 0.0, length(fract(g) - 0.5));
        s *= 0.6 + 0.4 * sin(uTime * 1.5 + h(id + 3.0) * 20.0);
        col += vec3(0.75, 0.85, 1.0) * s * 0.9;
        // 缓慢扩散的涟漪
        float rip = sin(r * 26.0 - uTime * 1.2) * 0.5 + 0.5;
        col += vec3(0.05, 0.1, 0.12) * pow(rip, 8.0) * smoothstep(0.9, 0.2, r) * 0.6;
        // 靠火堆一侧（局部 +x 方向）泛一点暖色倒影
        col += vec3(0.35, 0.16, 0.05) * smoothstep(0.1, 0.9, q.x) * 0.35 * (0.8 + 0.2 * sin(uTime * 3.0 + q.y * 9.0));
        // 点击激起的涟漪：以米为单位的圆环向外扩散并衰减
        for (int i = 0; i < 4; i++) {
          vec3 rp = uRip[i];
          float age = uTime - rp.z;
          if (age > 0.0 && age < 4.5) {
            float d = length((q - rp.xy) * vec2(2.46, 1.46));
            float fade = 1.0 - age / 4.5;
            col += vec3(0.32, 0.5, 0.56) * exp(-pow((d - age * 0.9) * 5.0, 2.0)) * fade * 0.9;
            col += vec3(0.16, 0.28, 0.33) * exp(-pow((d - age * 0.6) * 7.0, 2.0)) * fade * 0.6;
          }
        }
        gl_FragColor = vec4(col, edge * 0.94);
      }`,
  });
  const water = new THREE.Mesh(geo, mat);
  water.rotation.x = -Math.PI / 2;
  water.scale.set(POND.rx * 1.12, POND.rz * 1.12, 1);
  water.position.set(POND.x, y, POND.z);
  water.renderOrder = 2;
  water.raycast = () => undefined;
  group.add(water);
  const hit = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  hit.visible = false;
  hit.rotation.copy(water.rotation);
  hit.scale.copy(water.scale);
  hit.position.copy(water.position);
  group.add(hit);

  // 岸边石圈
  const rockGeo = makeRock(911, 1);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), 18);
  const m = new THREE.Matrix4(); const qn = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.2;
    const k = 1.18 + rnd() * 0.12;
    const x = POND.x + Math.cos(a) * POND.rx * k;
    const z = POND.z + Math.sin(a) * POND.rz * k;
    const sc = 0.18 + rnd() * 0.22;
    qn.setFromAxisAngle(up, rnd() * 6.28);
    m.compose(new THREE.Vector3(x, groundHeight(x, z) + sc * 0.1, z), qn, new THREE.Vector3(sc * 1.3, sc * 0.8, sc));
    rocks.setMatrixAt(i, m);
    rocks.setColorAt(i, new THREE.Color(PALETTE.stone).multiplyScalar(0.7 + rnd() * 0.5));
  }
  rocks.castShadow = rocks.receiveShadow = true;
  group.add(rocks);

  // 睡莲叶
  const padGeo = new THREE.CircleGeometry(0.16, 10, 0.4, 5.6);
  const padMat = new THREE.MeshLambertMaterial({ color: '#2d5a3c', emissive: '#0c2014', side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const a = rnd() * 6.28; const rr = rnd() * 0.7;
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.rotation.x = -Math.PI / 2; pad.rotation.z = rnd() * 6.28;
    pad.scale.setScalar(0.7 + rnd() * 0.8);
    pad.position.set(POND.x + Math.cos(a) * POND.rx * rr, y + 0.012, POND.z + Math.sin(a) * POND.rz * rr);
    group.add(pad);
  }

  // 芦苇 / 香蒲：几簇，竖直细杆，顶端一截深色穗
  const stemGeo = new THREE.CylinderGeometry(0.008, 0.014, 1, 4).translate(0, 0.5, 0);
  const headGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.16, 6);
  const stemMat = new THREE.MeshLambertMaterial({ color: '#3a5430', emissive: '#0c1608' });
  const headMat = new THREE.MeshLambertMaterial({ color: '#4a3020', emissive: '#150c06' });
  const reeds = new THREE.Group();
  for (const [ca, cn] of [[2.6, 9], [3.5, 7], [0.4, 6]] as Array<[number, number]>) {
    for (let i = 0; i < cn; i++) {
      const a = ca + (rnd() - 0.5) * 0.7; const k = 1.05 + rnd() * 0.3;
      const x = POND.x + Math.cos(a) * POND.rx * k; const z = POND.z + Math.sin(a) * POND.rz * k;
      const hgt = 0.7 + rnd() * 0.6;
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.scale.y = hgt;
      stem.position.set(x, groundHeight(x, z), z);
      stem.rotation.set((rnd() - 0.5) * 0.25, 0, (rnd() - 0.5) * 0.25);
      reeds.add(stem);
      if (rnd() < 0.6) {
        const head = new THREE.Mesh(headGeo, headMat);
        head.position.set(0, hgt, 0);
        stem.add(head);
        head.scale.y = 1 / hgt;
        head.scale.set(1, 1 / hgt, 1);
      }
    }
  }
  group.add(reeds);
  return hit;
}

/** 发光蘑菇丛：茎 + 半球伞盖，伞盖自发光（会触发辉光）；颜色在青绿和琥珀之间。 */
function createGlowShrooms(group: THREE.Group, clusters: Array<[number, number, number]>, lights: THREE.Mesh[]): ShroomCluster[] {
  const out: ShroomCluster[] = [];
  const stemGeo = new THREE.CylinderGeometry(0.018, 0.026, 1, 6).translate(0, 0.5, 0);
  const capGeo = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const stemMat = new THREE.MeshLambertMaterial({ color: '#b8c4b0', emissive: '#2a342a' });
  for (const [cx, cz, n] of clusters) {
    const teal = rnd() < 0.7;
    const capCol = new THREE.Color(teal ? '#5fe0c8' : '#ffb868').multiplyScalar(teal ? 1.25 : 1.15);
    const capMat = new THREE.MeshBasicMaterial({ color: capCol, fog: false });
    const myCaps: THREE.Mesh[] = [];
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28; const r = rnd() * 0.45;
      const x = cx + Math.cos(a) * r; const z = cz + Math.sin(a) * r;
      const h = 0.08 + rnd() * 0.22;
      const cr = 0.05 + rnd() * 0.07;
      const g = new THREE.Group();
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.scale.set(1, h, 1);
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.scale.set(cr, cr * 0.7, cr);
      cap.position.y = h;
      g.add(stem, cap);
      g.position.set(x, groundHeight(x, z) - 0.01, z);
      g.rotation.set((rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4);
      cap.raycast = () => undefined;
      lights.push(cap);
      myCaps.push(cap);
      group.add(g);
    }
    // 地面上一圈淡淡的光晕（加性）
    const gl = document.createElement('canvas');
    gl.width = gl.height = 64;
    const gx = gl.getContext('2d')!;
    const rg = gx.createRadialGradient(32, 32, 2, 32, 32, 30);
    const col = teal ? '95,224,200' : '255,184,104';
    rg.addColorStop(0, `rgba(${col},0.5)`); rg.addColorStop(1, `rgba(${col},0)`);
    gx.fillStyle = rg; gx.fillRect(0, 0, 64, 64);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gl), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(cx, groundHeight(cx, cz) + 0.03, cz);
    glow.raycast = () => undefined;
    group.add(glow);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial());
    hit.visible = false;
    hit.position.set(cx, groundHeight(cx, cz) + 0.15, cz);
    group.add(hit);
    out.push({ hit, caps: myCaps, mat: capMat, base: capCol.clone(), glow, pulse: 0, center: hit.position.clone() });
  }
  return out;
}

/** 月光花：细茎顶端一朵小小的蓝白色发光花。 */
function createMoonbloom(group: THREE.Group, spots: Array<[number, number, number]>): void {
  const stemGeo = new THREE.CylinderGeometry(0.006, 0.01, 1, 4).translate(0, 0.5, 0);
  const stemMat = new THREE.MeshLambertMaterial({ color: '#3f5a3a', emissive: '#10200e' });
  const bloomGeo = new THREE.OctahedronGeometry(0.035, 0);
  const bloomMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#b8d8ff').multiplyScalar(1.4), fog: false });
  for (const [cx, cz, n] of spots) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28; const r = rnd() * 0.8;
      const x = cx + Math.cos(a) * r; const z = cz + Math.sin(a) * r;
      const h = 0.25 + rnd() * 0.3;
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.scale.y = h;
      stem.position.set(x, groundHeight(x, z), z);
      stem.rotation.set((rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3);
      const bloom = new THREE.Mesh(bloomGeo, bloomMat);
      bloom.position.y = h;
      bloom.scale.set(1, 1 / h, 1);
      bloom.scale.set(1, 1 / h, 1).multiplyScalar(1);
      bloom.raycast = () => undefined;
      stem.add(bloom);
      group.add(stem);
    }
  }
}

/** 蕨丛：每丛 7 片弯曲的羽状叶，实例化。 */
function createFerns(group: THREE.Group, spots: Array<[number, number, number]>): void {
  const tex = (() => {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 256;
    const c = cv.getContext('2d')!;
    c.strokeStyle = '#ffffff'; c.lineCap = 'round'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(32, 256); c.lineTo(32, 6); c.stroke();
    c.lineWidth = 4;
    for (let y = 20; y < 250; y += 12) {
      const len = 26 * Math.sin(Math.PI * (1 - (y - 6) / 250)) + 4;
      c.beginPath(); c.moveTo(32, y); c.lineTo(32 - len, y - len * 0.7); c.moveTo(32, y); c.lineTo(32 + len, y - len * 0.7); c.stroke();
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const frond = new THREE.PlaneGeometry(0.55, 1.0, 1, 6);
  frond.translate(0, 0.5, 0);
  const fp = frond.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) { const y = fp.getY(i); fp.setZ(i, y * y * 0.5); fp.setY(i, y * (1 - y * 0.18)); }
  frond.computeVertexNormals();
  const total = spots.reduce((a, s) => a + s[2] * 7, 0);
  const mesh = new THREE.InstancedMesh(frond, new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, emissive: '#0e2616', color: '#4f8a52' }), total);
  const m = new THREE.Matrix4(); const qn = new THREE.Quaternion(); const e = new THREE.Euler();
  let k = 0;
  for (const [cx, cz, n] of spots) {
    for (let j = 0; j < n; j++) {
      const bx = cx + (rnd() - 0.5) * 1.6; const bz = cz + (rnd() - 0.5) * 1.6;
      const sc = 0.5 + rnd() * 0.55;
      for (let f = 0; f < 7; f++) {
        e.set((rnd() - 0.5) * 0.3, (f / 7) * 6.28 + rnd() * 0.4, 0, 'YXZ');
        qn.setFromEuler(e);
        m.compose(new THREE.Vector3(bx, groundHeight(bx, bz) - 0.02, bz), qn, new THREE.Vector3(sc, sc * (0.8 + rnd() * 0.4), sc));
        mesh.setMatrixAt(k, m);
        mesh.setColorAt(k, new THREE.Color().setScalar(0.7 + rnd() * 0.6));
        k++;
      }
    }
  }
  mesh.castShadow = false;
  group.add(mesh);
}

/** 长着苔的圆石：几块大的，让地面有起伏的"景"。 */
function createMossBoulders(group: THREE.Group, spots: Array<[number, number, number]>): void {
  const geo = makeRock(931, 1);
  for (const [x, z, s] of spots) {
    const rock = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#101216' }));
    rock.scale.set(s * 1.3, s * 0.85, s);
    rock.rotation.y = rnd() * 6.28;
    rock.position.set(x, groundHeight(x, z) + s * 0.2, z);
    rock.castShadow = rock.receiveShadow = true;
    group.add(rock);
    const mossCap = new THREE.Mesh(new THREE.SphereGeometry(s * 0.62, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshLambertMaterial({ color: PALETTE.moss, emissive: '#0c1608', flatShading: true }));
    mossCap.scale.set(1.3, 0.55, 1);
    mossCap.position.set(x - s * 0.05, groundHeight(x, z) + s * 0.52, z);
    mossCap.rotation.y = rock.rotation.y;
    group.add(mossCap);
  }
}

/** 倒伏的朽木：横在前景右侧，顶上长苔、侧面挂几朵琥珀色的小蘑菇，让前景有"景"。 */
function createFallenLog(group: THREE.Group, x: number, z: number, yaw: number): void {
  const bark = makeBark(77);
  bark.map.repeat.set(2, 4);
  bark.bump.repeat.set(2, 4);
  const len = 2.2;
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, len, 12).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ map: bark.map, bumpMap: bark.bump, bumpScale: 2, color: '#a98562', emissive: '#2a1b10' }));
  g.add(body);
  const mossMat = new THREE.MeshLambertMaterial({ color: PALETTE.moss, emissive: '#0c1608', flatShading: true });
  for (const [mx, ms] of [[-0.9, 0.5], [0.2, 0.7], [1.0, 0.45]] as Array<[number, number]>) {
    const mp = new THREE.Mesh(new THREE.SphereGeometry(0.3 * ms * 1.6, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mossMat);
    mp.scale.set(1.8, 0.5, 1);
    mp.position.set(mx * 0.8, 0.19, 0.02);
    g.add(mp);
  }
  const cut = new THREE.Mesh(new THREE.CircleGeometry(0.27, 14), new THREE.MeshLambertMaterial({ color: '#9a7a56', emissive: '#22170d' }));
  cut.rotation.y = Math.PI / 2;
  cut.position.x = len / 2 + 0.005;
  g.add(cut);
  g.position.set(x, groundHeight(x, z) + 0.22, z);
  g.rotation.y = yaw;
  g.rotation.z = 0.04;
  g.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = o.receiveShadow = true; } });
  group.add(g);
  const stemGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.1, 5).translate(0, 0.05, 0);
  const capGeo = new THREE.SphereGeometry(0.05, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  const capMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb868').multiplyScalar(1.2), fog: false });
  const stemMat = new THREE.MeshLambertMaterial({ color: '#c8b896', emissive: '#2a2418' });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Group();
    const st = new THREE.Mesh(stemGeo, stemMat);
    const cp = new THREE.Mesh(capGeo, capMat);
    cp.position.y = 0.1; cp.raycast = () => undefined;
    m.add(st, cp);
    const a = 0.9 + rnd() * 0.7;
    const px = (rnd() - 0.5) * len * 0.8;
    m.position.set(px, Math.cos(a) * 0.24, Math.sin(a) * 0.24);
    m.rotation.x = a; // 菌柄沿径向朝外
    m.scale.setScalar(0.9 + rnd() * 0.8);
    g.add(m);
  }
}

export function createNature(): Nature {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uRip: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, -100)) } };
  const pondHit = createPond(group, uniforms);
  let ripN = 0;
  let now = 0;
  const caps: THREE.Mesh[] = [];
  const shrooms = createGlowShrooms(group, [
    [POND.x + 2.4, POND.z + 1.0, 7],
    [POND.x - 2.3, POND.z - 0.6, 5],
    [-7.8, -4.0, 5],
    [3.9, -3.2, 5],
    [-1.0, -6.2, 6],
  ], caps);
  createMoonbloom(group, [[POND.x + 0.4, POND.z + 1.9, 9], [POND.x - 1.8, POND.z + 1.4, 6], [3.6, -4.5, 6], [-6.0, 4.6, 5]]);
  createFerns(group, [[POND.x - 2.9, POND.z + 0.4, 3], [POND.x + 0.8, POND.z - 2.0, 3], [-7.4, 2.2, 3], [5.6, 6.0, 2], [8.5, -1.5, 3], [-2.0, -7.0, 3], [3.0, -6.5, 3]]);
  createFallenLog(group, 8.6, 1.4, 0.35);
  createMossBoulders(group, [[POND.x - 3.4, POND.z - 0.2, 0.8], [6.8, 3.4, 0.7], [1.8, -6.2, 0.9], [-8.8, 1.0, 0.65]]);
  return {
    group,
    shrooms,
    pondHit,
    ripple: (uv) => { uniforms.uRip.value[ripN++ % 4].set(uv.x * 2 - 1, uv.y * 2 - 1, now); },
    pulse: (i) => { if (shrooms[i]) shrooms[i].pulse = 1; },
    update: (t, dt) => {
      now = t;
      uniforms.uTime.value = t;
      // 蘑菇伞盖缓慢"呼吸"
      caps.forEach((c, i) => { c.scale.y = (c.scale.x * 0.7) * (1 + Math.sin(t * 0.8 + i) * 0.04); });
      // 被点到的蘑菇丛：亮度冲高再缓缓回落，地面光晕随之涨一下
      for (const s of shrooms) {
        if (s.pulse <= 0.001) { if (s.pulse !== 0) { s.pulse = 0; s.mat.color.copy(s.base); s.glow.scale.setScalar(1); } continue; }
        s.pulse = Math.max(0, s.pulse - dt * 0.9);
        s.mat.color.copy(s.base).multiplyScalar(1 + s.pulse * 1.6);
        s.glow.scale.setScalar(1 + s.pulse * 0.7);
      }
    },
  };
}
