import * as THREE from 'three';
import { PALETTE, WORLD } from './palette';
import { mulberry32 } from './noise';

/**
 * 星空：写实克制。稀疏小点、白色为主夹少量暖橙、极轻微闪烁。
 * 不做银河带、星云、极光。
 */
export function createStars(pixelRatio: number): { points: THREE.Points; update: (t: number) => void } {
  const COUNT = 1100;
  const rand = mulberry32(WORLD.seed + 1);
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const cool = new THREE.Color(PALETTE.starCool);
  const warm = new THREE.Color(PALETTE.starWarm);
  const c = new THREE.Color();

  for (let i = 0; i < COUNT; i++) {
    // 只生成地平线以上的星星（略低于地平线留余量）：地面以下的永远被挡住，不必浪费
    const u = rand() * 2 - 1; // 全球面：天球旋转（选歌单机位）后前下方也不会出现空洞
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const R = 1200;
    pos[i * 3] = Math.cos(a) * r * R;
    pos[i * 3 + 1] = u * R;
    pos[i * 3 + 2] = Math.sin(a) * r * R;

    // 绝大多数是 1.6–2.4px 的小点；只有 8 颗亮星（5–6px，带柔光，不做十字芒）
    const isBright = i < 8;
    const bright = isBright ? 1 : Math.pow(rand(), 3) * 0.5;
    size[i] = isBright ? 5 + rand() : 1.6 + bright * 1.6;
    const tint = rand();
    c.set(tint < 0.12 ? '#ffc890' : tint < 0.2 ? '#b8ccff' : '#dfe8ff').multiplyScalar(0.7 + bright * 0.8);
    void warm; void cool;
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    phase[i] = rand();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('phase', new THREE.BufferAttribute(phase, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPR: { value: pixelRatio } },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float phase;
      varying vec3 vColor;
      varying float vTw;
      varying float vSize;
      uniform float uTime;
      uniform float uPR;
      void main() {
        vColor = color;
        vSize = size;
        vTw = 0.9 + 0.1 * sin(uTime * 1.2 + phase * 6.2831);
        gl_PointSize = size * uPR;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTw;
      varying float vSize;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.12, d);
        a += smoothstep(0.5, 0.0, d) * 0.12 * step(4.0, vSize); // 亮星的软光晕
        gl_FragColor = vec4(vColor * vTw, a);
      }`,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -10;
  return { points, update: (t) => { mat.uniforms.uTime.value = t; } };
}

/** 夜空穹顶：天顶近黑，向地平线渐变为靛蓝微光——树冠剪影因此有了衬底，远景层次更清楚。 */
export function createSkyDome(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTop: { value: new THREE.Color(PALETTE.skyTop) }, uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) }, uSkyInv: { value: new THREE.Matrix3() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon; uniform mat3 uSkyInv; varying vec3 vDir;
      float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm3(vec3 p) { return n3(p) * 0.5 + n3(p * 2.1) * 0.27 + n3(p * 4.3) * 0.15 + n3(p * 8.7) * 0.08; }
      void main() {
        float t = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uTop, uHorizon, pow(1.0 - t, 3.4));
        // 银河：斜跨天空的一条宽光带，带暗尘埃缝与亮核团块，青蓝偏冷，贴近地平线渐隐
        vec3 d = uSkyInv * normalize(vDir);   // 随天球一起转动，和星星、行星同一层
        float dist = dot(d, normalize(vec3(0.75, 0.25, -0.15)));
        float warp = (fbm3(d * 3.0) - 0.5) * 0.22;
        float band = exp(-pow((dist + warp) / 0.2, 2.0));
        float core = exp(-pow((dist + warp) / 0.07, 2.0));
        float clump = smoothstep(0.35, 0.8, fbm3(d * 6.0 + 4.0));
        float dust = smoothstep(0.45, 0.7, fbm3(d * 9.0 + 11.0)) * band;
        float fade = smoothstep(0.02, 0.28, vDir.y);
        vec3 mw = (vec3(0.10, 0.17, 0.28) * band * (0.5 + clump * 0.8) + vec3(0.28, 0.30, 0.38) * core * clump * 0.7) * (1.0 - dust * 0.75);
        col += mw * fade * 0.65;
        // 远日在右侧地平线下（方位 85°）：只让那一侧的地平线极淡地发亮，不变橙——暖光只属于火
        col += pow(max(dot(normalize(vDir.xz), vec2(0.996, -0.087)), 0.0), 3.0) * pow(1.0 - t, 7.0) * vec3(0.05, 0.09, 0.12);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
  dome.renderOrder = -20;
  dome.frustumCulled = false;
  return dome;
}

/**
 * 极光：天窗方向（方位 −70°…+40°、仰角约 6°…42°）一幅缓慢飘动的光幕。
 * 着色器圆柱面片：折叠的帘子（下沿清晰、向上渐隐）+ 不规则的竖直光丝 + 翠绿到紫的渐变。加性混合、很淡。
 */
export function createAurora(): THREE.Mesh {
  const R = 900;
  const lo = Math.tan(THREE.MathUtils.degToRad(6));
  const hi = Math.tan(THREE.MathUtils.degToRad(42));
  const geo = new THREE.CylinderGeometry(R, R, R * (hi - lo), 200, 1, true, Math.PI - THREE.MathUtils.degToRad(40), THREE.MathUtils.degToRad(110));
  geo.translate(0, (R * (hi + lo)) / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.03) * 0.3 + noise(p * 4.1) * 0.15; }
      // 一层光幕：phase 决定位置与折叠
      float layer(float x, float y, float phase, float t) {
        float fold = fbm(vec2(x * 2.4 + phase, t * 0.03)) * 2.0 - 1.0;       // 缓慢的折叠
        float xx = x + fold * 0.09;
        float base = 0.14 + fbm(vec2(xx * 3.0 + phase * 3.0, t * 0.02)) * 0.3;
        float h = y - base;
        float curtain = smoothstep(0.0, 0.05, h) * exp(-h * 3.0);
        float streak = pow(fbm(vec2(xx * 60.0 + phase * 9.0, h * 1.8 - t * 0.06)), 2.2) * 2.6;  // 不规则光丝
        float soft = 0.35 + 0.65 * fbm(vec2(xx * 7.0, t * 0.05 + phase));
        return curtain * (0.25 + streak) * soft;
      }
      void main() {
        float x = vUv.x, y = vUv.y;
        float ends = smoothstep(0.0, 0.22, x) * smoothstep(1.0, 0.7, x);
        float a1 = layer(x, y, 0.0, uTime), a2 = layer(x, y - 0.06, 3.7, uTime * 0.8) * 0.6;
        float v = (a1 + a2) * ends * (0.7 + 0.3 * sin(uTime * 0.3 + x * 4.0));
        float hgt = smoothstep(0.1, 0.8, y);
        vec3 col = mix(vec3(0.1, 1.0, 0.5), vec3(0.45, 0.28, 1.0), hgt);
        col = mix(col, vec3(0.1, 0.85, 0.95), 0.3 * fbm(vec2(x * 5.0, y * 3.0 + uTime * 0.02)));
        float a = v * 0.34;
        gl_FragColor = vec4(col * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -8;
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  mesh.onBeforeRender = () => { mat.uniforms.uTime.value = performance.now() / 1000; };
  return mesh;
}
/**
 * 流星：很少出现（平均 40 秒左右一颗），从天空上部斜着划过，拖一条渐隐的细尾。
 * 固定在世界坐标里（不随天球转动）。每次出现会回调 onSpawn，人物据此抬头看一眼。
 */
export interface Meteors { mesh: THREE.Mesh; update: (t: number, camPos: THREE.Vector3) => void; spawn: () => void }
export function createMeteors(onSpawn: (az: number) => void, first = 14): Meteors {
  const R = 800;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(4 * 3);
  const alpha = new Float32Array([1, 1, 0, 0]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
    uniforms: { uK: { value: 0 } },
    vertexShader: /* glsl */ `attribute float aAlpha; varying float vA; void main() { vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uK; varying float vA; void main() { gl_FragColor = vec4(vec3(0.82, 0.92, 1.0) * vA * uK * 1.6, vA * uK); }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = -5;
  mesh.raycast = () => undefined;
  let az0 = 0; let el0 = 0; let dAz = 0; let dEl = 0; let t0 = -1; let dur = 1;
  let nextAt = first;
  let force = false;
  const dir = (az: number, el: number, out: THREE.Vector3): THREE.Vector3 =>
    out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(R);
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const side = new THREE.Vector3(); const view = new THREE.Vector3();
  const start = (t: number): void => {
    az0 = THREE.MathUtils.degToRad(-55 + Math.random() * 90);
    el0 = THREE.MathUtils.degToRad(28 + Math.random() * 28);
    const ang = THREE.MathUtils.degToRad(15 + Math.random() * 40);
    const len = THREE.MathUtils.degToRad(22 + Math.random() * 16);
    const sgn = Math.random() < 0.5 ? -1 : 1;
    dAz = Math.cos(ang) * len * sgn; dEl = -Math.sin(ang) * len;
    dur = 0.7 + Math.random() * 0.4;
    t0 = t;
    onSpawn(az0);
  };
  return {
    mesh,
    spawn: () => { force = true; },
    update(t, camPos) {
      if (t0 < 0 && (t >= nextAt || force)) { force = false; start(t); }
      if (t0 < 0) { mesh.visible = false; return; }
      const u = (t - t0) / dur;
      if (u >= 1.25) { t0 = -1; mesh.visible = false; nextAt = t + 28 + Math.random() * 55; return; }
      mesh.visible = true;
      const head = Math.min(1, u); const tail = Math.max(0, u - 0.28);
      dir(az0 + dAz * head, el0 + dEl * head, a);
      dir(az0 + dAz * tail, el0 + dEl * tail, b);
      view.copy(a).sub(camPos);
      side.copy(a).sub(b).cross(view).normalize().multiplyScalar(2.2);
      const w = 0.5;
      pos.set([a.x + side.x * w, a.y + side.y * w, a.z + side.z * w, a.x - side.x * w, a.y - side.y * w, a.z - side.z * w,
        b.x, b.y, b.z, b.x, b.y, b.z]);
      geo.attributes.position.needsUpdate = true;
      // 头部亮、尾部渐隐；整体淡入淡出
      mat.uniforms.uK.value = Math.sin(Math.min(1, Math.max(0, u / 1.25)) * Math.PI) ** 0.5;
    },
  };
}
