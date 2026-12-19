import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { mulberry32, smoothstep } from './noise';
import { groundHeight } from './terrain';
import { makeRock } from './rocks';
import { makeBark, makeEmberCracks } from './craft';

function radialTexture(size: number, stops: Array<[number, string]>): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const makeAshTexture = (): THREE.CanvasTexture => radialTexture(128, [[0, '#2b2622'], [0.7, 'rgba(43,38,34,0.85)'], [1, 'rgba(43,38,34,0)']]);
const makeScorchTexture = (): THREE.CanvasTexture => radialTexture(128, [[0, 'rgba(10,6,4,0.55)'], [0.6, 'rgba(10,6,4,0.3)'], [1, 'rgba(10,6,4,0)']]);

/** 三脚架 + 铁水壶：营地的"有人住过"的第一个痕迹。放在火堆左后方。 */
function createKettleRig(): THREE.Group {
  const g = new THREE.Group();
  const iron = new THREE.MeshLambertMaterial({ color: '#25201c', emissive: '#0a0807' });
  const apex = new THREE.Vector3(-0.55, 1.45, -0.35);
  const feet = [new THREE.Vector3(-1.35, 0, -0.9), new THREE.Vector3(-0.2, 0, -1.4), new THREE.Vector3(-1.1, 0, 0.6)];
  for (const f of feet) {
    const len = apex.distanceTo(f);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, len, 6), iron);
    leg.position.copy(apex).add(f).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), apex.clone().sub(f).normalize());
    leg.castShadow = true;
    g.add(leg);
  }
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 4), iron);
  chain.position.set(apex.x, apex.y - 0.25, apex.z);
  g.add(chain);
  const profile = [[0.1, 0], [0.125, 0.04], [0.12, 0.14], [0.07, 0.19], [0.03, 0.2]].map(([r, y]) => new THREE.Vector2(r, y));
  const kettle = new THREE.Mesh(new THREE.LatheGeometry(profile, 16), new THREE.MeshLambertMaterial({ color: '#25201c', emissive: '#3a1a0a', emissiveIntensity: 0.6, side: THREE.DoubleSide }));
  kettle.position.set(apex.x, apex.y - 0.72, apex.z);
  kettle.castShadow = true;
  const spout = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 8), iron);
  spout.position.set(0.14, 0.12, 0);
  spout.rotation.z = -1.0;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 16, Math.PI), iron);
  handle.position.y = 0.16;
  kettle.add(spout, handle);
  g.add(kettle);
  return g;
}

/**
 * 火舌：一对相交的竖直面片，片元着色器画出泪滴形火焰——
 * 外缘随噪声飘动，芯部由浅黄渐变到橙，尖端细而透明。加性混合，不写深度。
 */
function createFlameMaterial(seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uOuter: { value: new THREE.Color(PALETTE.fire) },
      uMid: { value: new THREE.Color(PALETTE.fireMid) },
      uCore: { value: new THREE.Color(PALETTE.fireCore) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed;
      uniform vec3 uOuter, uMid, uCore;
      varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float v = vUv.y;
        float x = vUv.x - 0.5;
        x += (n(vec2(v * 3.0 - uTime * 2.6, uSeed)) - 0.5) * 0.38 * v;      // 越往上摆得越厉害
        float width = 0.5 * pow(sin(3.14159 * pow(v, 0.5)), 0.75) * (1.0 - 0.3 * v);   // 圆头泪滴，最宽处约在 v≈0.27
        float edge = width * (0.82 + 0.36 * n(vec2(v * 5.0 - uTime * 3.4, uSeed * 3.1)));
        float d = abs(x);
        float a = smoothstep(edge, edge * 0.5, d) * smoothstep(0.0, 0.07, v);
        a *= 1.0 - smoothstep(0.78, 1.0, v) * step(0.5, n(vec2(v * 8.0 - uTime * 5.0, uSeed)));   // 顶端断裂出飘离的小火苗
        float core = smoothstep(edge * 0.7, 0.0, d) * (1.0 - v * 0.85);
        vec3 col = mix(uOuter, uMid, smoothstep(0.0, 0.6, core + (1.0 - v) * 0.25));
        col = mix(col, uCore, smoothstep(0.5, 1.0, core));
        gl_FragColor = vec4(col * 1.25, a * (0.92 - 0.3 * v));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
}

/** 炭床：贴地的一圈暗红色发光，中心更亮，带噪声闪烁。 */
function createEmberBed(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uEmber: { value: new THREE.Color(PALETTE.ember) }, uFire: { value: new THREE.Color(PALETTE.fire) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uEmber, uFire; varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float pulse = 0.7 + 0.3 * n(vUv * 9.0 + uTime * 1.3);
        float a = smoothstep(1.0, 0.1, r) * pulse;
        gl_FragColor = vec4(mix(uEmber, uFire, smoothstep(0.7, 0.0, r) * pulse), a * 0.85);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.85, 24), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.04;
  return mesh;
}

/**
 * 营地中心：石圈 + 炭化木柴 + 分层火舌 + 炭床 + 会闪烁的暖色点光源。
 * 火星与烟由 fx.ts 的粒子负责。
 */
export interface Campfire { group: THREE.Group; update: (t: number, dt?: number) => void; /** 添柴后火势蹿高一阵再回落 */ flare: () => void; readonly flareK: number }

export function createCampfire(): Campfire {
  let flare = 0;
  const group = new THREE.Group();
  const rand = mulberry32(WORLD.seed + 4);
  group.position.y = groundHeight(0, 0);

  // 石圈：14 颗棱面分明的冷灰石，其中 3 处叠石；火口一侧内壁更黑
  const rockGeos = [makeRock(301, 1), makeRock(302, 1), makeRock(303, 1)];
  const stoneMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const STONES = 14;
  const placeStone = (a: number, rad: number, k: number, lift: number, i: number): void => {
    const stone = new THREE.Mesh(rockGeos[i % 3], stoneMat);
    stone.position.set(Math.cos(a) * rad, k * 0.18 + lift, Math.sin(a) * rad);
    stone.scale.set(k * (1 + rand() * 0.3), k * (0.85 + rand() * 0.3), k * (1 + rand() * 0.3));
    stone.rotation.y = rand() * 6.28;
    stone.castShadow = true;
    stone.receiveShadow = true;
    group.add(stone);
  };
  for (let i = 0; i < STONES; i++) {
    const a = (i / STONES) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const k = 0.2 + rand() * 0.16;
    const rad = 1.0 + rand() * 0.12;
    placeStone(a, rad, k, 0, i);
    if (i % 5 === 2) placeStone(a + 0.12, rad + 0.02, k * 0.7, 0.18, i + 1); // 叠石
  }

  // 灰烬盘 + 地面灼痕：让火堆"落"在地上
  const ash = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32), new THREE.MeshBasicMaterial({ map: makeAshTexture(), transparent: true, depthWrite: false, fog: false }));
  ash.rotation.x = -Math.PI / 2;
  ash.position.y = 0.02;
  group.add(ash);
  const scorch = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: makeScorchTexture(), transparent: true, depthWrite: false, fog: false }));
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.012;
  group.add(scorch);

  // 木柴：5 根斜靠（teepee）+ 2 根横木，上端未烧、下端炭化；裂缝里透出橙红
  const bark = makeBark(9);
  const crackTex = makeEmberCracks();
  const logMat = new THREE.MeshLambertMaterial({
    map: bark.map, bumpMap: bark.bump, bumpScale: 0.6, vertexColors: true,
    emissive: new THREE.Color(PALETTE.ember), emissiveMap: crackTex, emissiveIntensity: 0.9,
  });
  const logGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.0, 12, 4);
  {
    const pos = logGeo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const top = new THREE.Color('#6a4a34');
    const burnt = new THREE.Color('#2a1a12');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.copy(top).lerp(burnt, 1 - smoothstep(-0.5, -0.12, pos.getY(i)));
      col.set([c.r, c.g, c.b], i * 3);
    }
    logGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  for (let i = 0; i < 5; i++) {
    const log = new THREE.Mesh(logGeo, logMat);
    const a = (i / 5) * Math.PI * 2 + 0.4 + (rand() - 0.5) * 0.2;
    const baseR = 0.5 + rand() * 0.12; // 下端离圆心的距离：越远越平，倾角约 28–38°
    log.position.set(Math.cos(a) * baseR * 0.5, 0.5 - rand() * 0.06, Math.sin(a) * baseR * 0.5);
    log.lookAt(0, 0.95, 0);
    log.rotateX(Math.PI / 2); // 圆柱的 y 轴转向圆心上方；下端（炭化端）落在外侧
    group.add(log);
  }
  for (const [ry, y] of [[0.3, 0.13], [1.7, 0.27]] as const) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.9, 12, 3), logMat);
    log.rotation.set(0, ry, Math.PI / 2);
    log.position.y = y;
    group.add(log);
  }

  // 炭点：20 颗会呼吸的小红炭
  const coalGeo = new THREE.SphereGeometry(0.025, 6, 5);
  const coals = new THREE.InstancedMesh(coalGeo, new THREE.MeshBasicMaterial({ color: '#ff7a30', fog: false }), 20);
  const cm = new THREE.Matrix4();
  for (let i = 0; i < 20; i++) {
    const a = rand() * 6.28;
    const r = Math.sqrt(rand()) * 0.75;
    cm.makeTranslation(Math.cos(a) * r, 0.05 + rand() * 0.04, Math.sin(a) * r);
    coals.setMatrixAt(i, cm);
    coals.setColorAt(i, new THREE.Color('#ff7a30'));
  }
  group.add(coals);
  const coalBase = new THREE.Color('#ff7a30');
  const tmpC = new THREE.Color();

  const bed = createEmberBed();
  group.add(bed);
  group.add(createKettleRig());

  // 火舌：一主四辅，每条是一对相交面片
  const flameMats: THREE.ShaderMaterial[] = [];
  const flames: THREE.Group[] = [];
  const specs: Array<[x: number, z: number, h: number, w: number, lean: number]> = [
    [0, 0, 1.2, 1.1, 0],
    [0.26, 0.1, 0.85, 0.7, 0.35],
    [-0.24, 0.14, 0.7, 0.6, -0.4],
    [0.06, -0.28, 0.9, 0.7, 0.12],
    [-0.12, 0.28, 0.55, 0.5, -0.15],
  ];
  specs.forEach(([x, z, h, w, lean], i) => {
    const mat = createFlameMaterial(i * 7.31 + 1.7);
    flameMats.push(mat);
    const holder = new THREE.Group();
    holder.position.set(x, 0.18, z);
    holder.rotation.set(lean * 0.5, rand() * 3, lean);
    for (const rotY of [0, Math.PI / 3, (2 * Math.PI) / 3]) { // 3 片面片，侧看不再是一根尖刺
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), mat);
      plane.rotation.y = rotY;
      holder.add(plane);
    }
    flames.push(holder);
    group.add(holder);
  });

  // 全场景唯一的主光源；衰减比物理平方反比缓，让光能舔到树干和树冠
  const light = new THREE.PointLight(PALETTE.fire, 38, 80, 1.5);
  light.position.set(0, 1.7, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.camera.near = 0.4;
  light.shadow.camera.far = 60;
  light.shadow.bias = -0.002;
  light.shadow.intensity = 0.72; // 阴影不全黑：夜里背火面仍有环境星光反射
  light.shadow.normalBias = 0.05;
  group.add(light);

  let lastT = 0;
  const update = (t: number, dt = t - lastT): void => {
    lastT = t;
    flare = Math.max(0, flare - Math.min(dt, 0.1) * 0.45);
    const fk = flare * flare * (3 - 2 * flare);
    const f = 0.8 + 0.12 * Math.sin(t * 9.1) + 0.08 * Math.sin(t * 15.7 + 1.3) + 0.06 * Math.sin(t * 23.3 + 4.1);
    light.intensity = 38 * f * (1 + fk * 0.9);
    flameMats.forEach((m) => { m.uniforms.uTime.value = t; });
    flames.forEach((fl, i) => {
      const k = (0.92 + 0.16 * Math.sin(t * (7 + i * 2.3) + i * 2.1)) * (1 + fk * 0.55);
      fl.scale.set(1 + fk * 0.2, k, 1 + fk * 0.2);
    });
    (bed.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    logMat.emissiveIntensity = 0.9 * (0.85 + 0.3 * f);
    for (let i = 0; i < 20; i++) {
      const v = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * (1.1 + (i % 5) * 0.37) + i * 1.9));
      coals.setColorAt(i, tmpC.copy(coalBase).multiplyScalar(v));
    }
    if (coals.instanceColor) coals.instanceColor.needsUpdate = true;
  };
  return { group, update, flare: () => { flare = 1; }, get flareK() { return flare; } };
}

/**
 * 火边的柴堆：几根劈好的木柴叠成小垛，最上面一根可以被「扔」进火里（点击触发）。
 * 扔出去的木柴走一道抛物线、边飞边转，落进火堆后消失，过几秒新的一根又摆回垛上。
 */
export interface Firewood { group: THREE.Group; update: (t: number, dt: number) => void; toss: (onLand: () => void) => void; readonly busy: boolean }
export function createFirewood(x: number, z: number): Firewood {
  const group = new THREE.Group();
  const bark = makeBark(23);
  const mat = new THREE.MeshLambertMaterial({ map: bark.map, bumpMap: bark.bump, bumpScale: 1.2, color: '#9a7656', emissive: '#22150c' });
  const endMat = new THREE.MeshLambertMaterial({ color: '#8a6a48', emissive: '#150c06' });
  const geo = new THREE.CylinderGeometry(0.09, 0.1, 0.8, 8).rotateZ(Math.PI / 2);
  const cap = new THREE.CircleGeometry(0.09, 8).rotateY(Math.PI / 2);
  const mk = (): THREE.Group => {
    const l = new THREE.Group();
    l.add(new THREE.Mesh(geo, mat));
    const e1 = new THREE.Mesh(cap, endMat); e1.position.x = 0.401;
    const e2 = new THREE.Mesh(cap, endMat); e2.position.x = -0.401; e2.rotation.y = Math.PI;
    l.add(e1, e2);
    l.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = o.receiveShadow = true; } });
    return l;
  };
  const gy = groundHeight(x, z);
  // 底层 3 根，中层 2 根，所有木柴沿同一方向、略有错落
  const spots: Array<[number, number, number, number]> = [[0, 0.1, -0.2, 0.05], [0.03, 0.1, 0, -0.04], [-0.02, 0.1, 0.2, 0.08], [0.02, 0.27, -0.1, -0.06], [-0.03, 0.27, 0.1, 0.04]];
  for (const [dx, y, dz, yaw] of spots) {
    const l = mk();
    l.position.set(dx, y, dz);
    l.rotation.y = yaw;
    group.add(l);
  }
  const spare = mk();
  const home = new THREE.Vector3(0.0, 0.43, 0.0);
  spare.position.copy(home);
  spare.rotation.y = 0.1;
  group.add(spare);
  // 拾取用的大包围盒（不可见）
  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.9), new THREE.MeshBasicMaterial());
  hit.visible = false;
  hit.position.y = 0.3;
  group.add(hit);
  group.position.set(x, gy, z);
  group.rotation.y = Math.atan2(-x, -z) + 0.25; // 木柴大致沿「绕火堆切线」的方向摆，侧面朝向镜头
  // 抛物线：局部坐标 → 世界火堆
  let phase = 0; // 0 空闲；0..1 飞行；>1 等待复位
  let cb: (() => void) | null = null;
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const FLIGHT = 0.75;
  let timer = 0;
  const toss = (onLand: () => void): void => {
    if (phase !== 0) return;
    group.updateMatrixWorld(true);
    from.copy(home);
    to.copy(group.worldToLocal(new THREE.Vector3(0, groundHeight(0, 0) + 0.45, 0)));
    cb = onLand;
    phase = 0.0001;
    timer = 0;
  };
  const update = (_t: number, dt: number): void => {
    if (phase === 0) return;
    timer += dt;
    if (timer < FLIGHT) {
      const u = timer / FLIGHT;
      tmp.lerpVectors(from, to, u);
      tmp.y += Math.sin(u * Math.PI) * 1.6;
      spare.position.copy(tmp);
      spare.rotation.set(u * 3.2, 0.1 + u * 2.4, u * 5.0);
    } else if (timer < FLIGHT + 2.6) {
      if (cb) { const f = cb; cb = null; spare.visible = false; f(); }
    } else {
      // 复位：新的一根摆回垛上
      spare.visible = true;
      spare.position.copy(home);
      spare.rotation.set(0, 0.1, 0);
      phase = 0;
    }
  };
  group.userData.hit = hit;
  return { group, update, toss, get busy() { return phase !== 0; } };
}
