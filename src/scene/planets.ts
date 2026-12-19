import * as THREE from 'three';

/**
 * 原创的"歌单行星"，画风与地面一致：大块柔边色域（与树冠、岩石同样的"少量色阶 + 柔和渐变"），
 * 低频特征、无细碎噪点、无土星式的环。每颗只有一个醒目特征（风暴眼 / 峡谷 / 云带 / 冰裂 / 雾带），
 * 调色取自场景本身（橄榄绿、赭土、深青、暖金点缀），由同一个看不见的远日照亮，相位自洽。
 * 方位角 az：以 −z 为 0°、向右（+x）为正；仰角 el 自地平线起。
 */
export const SUN_AZ = 85;
export const SUN_EL = -6;
const DIST = 1000;

export function dirFromAzEl(azDeg: number, elDeg: number): THREE.Vector3 {
  const az = THREE.MathUtils.degToRad(azDeg);
  const el = THREE.MathUtils.degToRad(elDeg);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
  vec2 voro(vec3 p) {
    vec3 i = floor(p), f = fract(p); float f1 = 8.0, f2 = 8.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 g = vec3(float(x), float(y), float(z));
      vec3 o = vec3(hash(i + g), hash(i + g + 7.3), hash(i + g + 13.7));
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return vec2(f1, f2);
  }
  // 四级色阶：每级之间是一小段柔边，而不是连续渐变——这是"手绘色块"的来源
  vec3 ramp4(float s, vec3 a, vec3 b, vec3 c, vec3 d) {
    s = clamp(s, 0.0, 1.0);
    vec3 col = a;
    col = mix(col, b, smoothstep(0.22, 0.32, s));
    col = mix(col, c, smoothstep(0.50, 0.60, s));
    col = mix(col, d, smoothstep(0.76, 0.86, s));
    return col;
  }
`;

const PLANET_VERT = /* glsl */ `
  varying vec3 vObjN; varying vec3 vWN; varying vec3 vWP; varying vec3 vVN; varying vec3 vVP;
  void main() {
    vObjN = normal;
    vWN = normalize(mat3(modelMatrix) * normal);
    vWP = (modelMatrix * vec4(position, 1.0)).xyz;
    vVN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vVP = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;

const PLANET_FRAG = /* glsl */ `
  uniform int uKind; uniform float uSeed, uTime, uGain, uRimStrength, uLimb, uHover, uBump, uR, uSpec, uDetail;
  uniform vec3 uColA, uColB, uColC, uColD, uRimColor, uSunDir;
  uniform vec2 uSoft;
  varying vec3 vObjN; varying vec3 vWN; varying vec3 vWP; varying vec3 vVN; varying vec3 vVP;
  ${NOISE}
  float wrapAng(float a) { return atan(sin(a), cos(a)); }

  vec3 gas(vec3 n, float lat, float lon) {                 // 宽带 + 一只风暴眼
    float s = 0.5 + 0.5 * sin(lat * (4.2 + 2.2 * fract(uSeed * 0.37)) + fbm(n * 1.3 + uSeed) * 3.6 - uTime * 0.002);
    vec3 c = ramp4(s, uColA, uColB, uColC, uColC);
    c = mix(c, uColA, smoothstep(0.7, 0.98, abs(lat)) * 0.6);
    float dl = wrapAng(lon - 0.4 - uTime * 0.002);
    vec2 q = vec2(dl * cos(lat), lat + 0.3) / vec2(0.36, 0.17);
    float sd = length(q);
    c = mix(c, uColA * 0.9, (1.0 - smoothstep(0.85, 1.12, sd)) * 0.7);          // 暗外圈
    c = mix(c, uColD, 1.0 - smoothstep(0.35, 0.62, sd));                         // 暖金风暴眼
    return c;
  }
  vec3 desert(vec3 n, float lat, float lon) {              // 赭土 + 一道大峡谷 + 极冠
    float f = fbm(n * 1.5 + uSeed);
    vec3 c = ramp4(f * 1.25 - 0.1, uColA, uColB, uColC, uColC);
    float cn = abs(lat + 0.1 * sin(lon * 2.0 + f * 3.0));
    c = mix(c, uColA * 0.35, 1.0 - smoothstep(0.015, 0.05, cn));
    float cap = 0.74 + 0.05 * fbm(n * 3.0);
    return mix(c, uColD, smoothstep(cap, cap + 0.05, abs(lat)));
  }
  vec3 ocean(vec3 n, float lat, float lon) {               // 深浅海 + 几块岛 + 横向云带
    float f = fbm(n * 1.6 + uSeed);
    vec3 c = ramp4(f * 1.3 - 0.1, uColA, uColB, uColB, uColC);
    c = mix(c, vec3(0.30, 0.30, 0.19), smoothstep(0.60, 0.64, fbm(n * 2.0 + 7.0)));
    float cl = smoothstep(0.52, 0.66, fbm(vec3(n.x, n.y * 3.0, n.z) * 1.7 + 3.0 + uTime * 0.004));
    c = mix(c, uColD, cl * 0.85);
    return mix(c, uColD, smoothstep(0.82, 0.92, abs(lat)));
  }
  vec3 ice(vec3 n, float lat, float lon) {                 // 破碎冰壳：粗裂纹 + 板块色差
    vec2 v = voro(n * 1.7 + fbm(n * 1.5) * 0.3);
    vec3 c = mix(uColA, uColB, smoothstep(0.15, 0.7, v.x));
    c = mix(c, uColC, smoothstep(0.55, 0.9, fbm(n * 2.0 + uSeed)) * 0.5);
    return mix(c, uColD, (1.0 - smoothstep(0.0, 0.09, v.y - v.x)) * 0.75);
  }
  vec3 mist(vec3 n, float lat, float lon) {                // 雾化巨行星：几乎没有对比的宽带
    float s = 0.5 + 0.5 * sin(lat * 4.0 + fbm(n * 1.2) * 2.5);
    vec3 c = ramp4(s, uColA, uColB, uColC, uColD);
    return mix(c, uColD, smoothstep(0.75, 1.0, lat) * 0.5);
  }
  vec3 moon(vec3 n) {                                      // 小卫星：两个灰阶 + 几个暗坑
    vec3 c = mix(uColA * 0.85, uColA * 1.1, smoothstep(0.4, 0.6, fbm(n * 2.0 + uSeed)));
    vec2 v = voro(n * 3.0);
    return mix(c * 0.6, c, smoothstep(0.14, 0.2, v.x));
  }

  void main() {
    vec3 n0 = normalize(vObjN);
    float lat = n0.y;
    float lon = atan(n0.z, n0.x);
    // 每颗行星把噪声域旋转 + 缩放一次，同一类型的行星也不会长得一样
    float ra = uSeed * 2.399, rb = uSeed * 1.713;
    vec3 n = vec3(cos(ra) * n0.x - sin(ra) * n0.z, n0.y, sin(ra) * n0.x + cos(ra) * n0.z);
    n = vec3(n.x, cos(rb) * n.y - sin(rb) * n.z, sin(rb) * n.y + cos(rb) * n.z);
    n *= 0.85 + 0.35 * fract(uSeed * 0.618);
    vec3 albedo;
    if (uKind == 0) albedo = gas(n, lat, lon);
    else if (uKind == 1) albedo = desert(n, lat, lon);
    else if (uKind == 2) albedo = ocean(n, lat, lon);
    else if (uKind == 3) albedo = ice(n, lat, lon);
    else if (uKind == 4) albedo = mist(n, lat, lon);
    else albedo = moon(n);

    // 细节层：高频的明暗起伏，让表面不再是几大块平涂（岩质更重、气态更轻）
    float det = fbm(n * 3.2 + uSeed * 3.1);
    albedo *= mix(1.0, 0.86 + 0.28 * det, uDetail);

    // 浮雕：把颜色明度当作高度，用屏幕空间导数扰动法线——山脊、冰缝、云带边缘会被斜射的光勾出立体感
    vec3 Nw = normalize(vWN);
    float hgt = dot(albedo, vec3(0.3, 0.5, 0.2)) + det * 0.1;
    vec3 dpx = dFdx(vWP), dpy = dFdy(vWP);
    vec3 r1 = cross(dpy, Nw), r2 = cross(Nw, dpx);
    float dt = dot(dpx, r1);
    vec3 grad = sign(dt) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
    vec3 Nb = normalize(mix(Nw, normalize(abs(dt) * Nw - uBump * uR * grad), 0.3)); // 只取三成力度：导数是 2×2 像素一组算的，力度大了小球上会出现方块噪点

    float ndlGeo = dot(Nw, uSunDir);                         // 几何法线：决定昼夜界线的整体形状
    float ndl = mix(ndlGeo, dot(Nb, uSunDir), smoothstep(-0.05, 0.3, ndlGeo)); // 浮雕只在受光一侧起作用
    float lit = smoothstep(uSoft.x, uSoft.y, ndl);          // 柔和的明暗交界线
    const vec3 amb = vec3(0.045, 0.055, 0.085);
    vec3 col = albedo * (amb + (vec3(1.0) - amb) * lit);
    // 晨昏线上一圈暖色的"日落带"（大气散射），让球体有厚度感
    float tw = exp(-pow((ndlGeo - 0.05) / 0.11, 2.0));
    col += uRimColor * tw * (0.025 + 0.05 * uRimStrength) * smoothstep(-0.2, 0.3, ndlGeo + 0.3);
    // 海面的太阳反光
    vec3 V = normalize(cameraPosition - vWP);
    float glintMask = 1.0 - smoothstep(0.32, 0.5, hgt);
    float spec = pow(max(dot(Nb, normalize(uSunDir + V)), 0.0), 48.0) * uSpec * glintMask * lit;
    col += vec3(1.0, 0.94, 0.82) * spec;
    float mu = clamp(dot(normalize(vVN), normalize(-vVP)), 0.0, 1.0);
    col *= mix(uLimb, 1.0, pow(mu, 0.7));                   // 轻微的临边变暗
    float rim = pow(1.0 - mu, 3.0) * smoothstep(-0.2, 0.5, ndl);
    col += uRimColor * rim * uRimStrength * 0.6 * (1.0 + uHover * 0.5);
    float el = clamp(normalize(vWP).y, 0.0, 1.0);           // 地平线消光 + 靛蓝雾
    col = mix(col, vec3(0.04, 0.07, 0.16), 0.45 * exp(-degrees(asin(el)) / 14.0));
    gl_FragColor = vec4(col * uGain, 1.0);
  }`;

const HALO_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uStrength; uniform vec2 uSunScreen;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float edge = 1.0 / 1.55;
    float a = exp(-pow((r - edge) * 9.0, 2.0)) * uStrength;
    float side = smoothstep(-0.6, 0.8, dot(normalize(p + 1e-5), uSunScreen));
    a *= 0.25 + 0.75 * side;
    a *= 1.0 - smoothstep(0.98, 1.0, r);
    gl_FragColor = vec4(uColor * a, a);
  }`;

interface PlanetSpec {
  id: string;
  name: string;
  az: number;
  el: number;
  diam: number; // 角直径（度）
  kind: number;
  colors: [string, string, string, string];
  rim: string;
  rimStrength: number;
  gain: number;
  soft: [number, number];
  limb: number;
  halo: number;
  seed: number;
  moon?: boolean;
}

/** 各类星球的浮雕强度 / 表面细节强度（按 kind：0 气态 1 荒漠 2 海洋 3 冰 4 雾 5 卫星） */
const BUMP = [0.0, 0.7, 0.2, 0.8, 0.0, 0.9];
const DETAIL = [0.25, 0.55, 0.3, 0.45, 0.1, 0.5];

export const PLANET_SPECS: PlanetSpec[] = [
  // 槽位顺序 = 歌单顺序：第 1 个是默认的绿色巨行星，之后依次向右；10 颗在 360° 上均匀分布（相邻 36°）。
  // 靠近远日（方位 85°）的几颗会呈现月牙相位，所以放轮廓和边缘光最强的；背向远日的几颗是满相。
  { id: 'A', name: 'Halcyon', az: -20, el: 30, diam: 8.5, kind: 0, colors: ['#2f4846', '#4d7566', '#8fa882', '#d6c08a'], rim: '#a8c4b8', rimStrength: 0.5, gain: 1.0, soft: [-0.04, 0.34], limb: 0.65, halo: 0.1, seed: 2.0, moon: true },
  { id: 'B', name: 'Rustmoor', az: 6, el: 29, diam: 3.6, kind: 1, colors: ['#6a4636', '#8a5a42', '#b07a58', '#d8d0c0'], rim: '#c89a78', rimStrength: 0.3, gain: 0.85, soft: [-0.04, 0.34], limb: 0.65, halo: 0.08, seed: 5.0 },
  { id: 'C', name: 'Tidewater', az: 30, el: 32, diam: 4.4, kind: 2, colors: ['#243f52', '#37697a', '#6f9e98', '#cfd8d2'], rim: '#8cc4cc', rimStrength: 0.75, gain: 1.0, soft: [-0.04, 0.34], limb: 0.65, halo: 0.16, seed: 9.0 },
  { id: 'H', name: 'Ember', az: -120, el: 24, diam: 7.0, kind: 0, colors: ['#6a3a2a', '#a8643a', '#d89a58', '#f0d8a0'], rim: '#e0a878', rimStrength: 0.45, gain: 1.0, soft: [-0.04, 0.34], limb: 0.65, halo: 0.12, seed: 17.0 },
  { id: 'E', name: 'Mauve', az: 47, el: 31, diam: 5.8, kind: 4, colors: ['#4e4560', '#6e5f7e', '#8d7c9c', '#b09cc0'], rim: '#b8a0c8', rimStrength: 0.22, gain: 1.0, soft: [-0.3, 0.55], limb: 0.8, halo: 0.2, seed: 7.0 },
  { id: 'F', name: 'Olivine', az: -68, el: 27, diam: 5.0, kind: 2, colors: ['#33382a', '#5d6a44', '#9aa070', '#d8d0a0'], rim: '#b8c890', rimStrength: 0.5, gain: 1.0, soft: [-0.04, 0.34], limb: 0.65, halo: 0.12, seed: 11.0 },
  { id: 'G', name: 'Slate', az: -94, el: 33, diam: 3.2, kind: 1, colors: ['#3c3a46', '#58566a', '#8a88a0', '#c8c4d0'], rim: '#a09cc0', rimStrength: 0.35, gain: 0.9, soft: [-0.04, 0.34], limb: 0.65, halo: 0.08, seed: 13.0 },
  { id: 'D', name: 'Frostline', az: -42, el: 20, diam: 2.4, kind: 3, colors: ['#8d9fae', '#b4c4d0', '#d6e2ea', '#5e5048'], rim: '#c4d4e0', rimStrength: 0.0, gain: 0.85, soft: [-0.03, 0.26], limb: 0.75, halo: 0.0, seed: 3.0 },
  { id: 'I', name: 'Glacier', az: -146, el: 30, diam: 2.8, kind: 3, colors: ['#486a70', '#78a0a4', '#b8d4d0', '#3a3836'], rim: '#a8d4d0', rimStrength: 0.0, gain: 0.85, soft: [-0.03, 0.26], limb: 0.75, halo: 0.0, seed: 19.0 },
  { id: 'J', name: 'Dusk', az: -172, el: 22, diam: 4.6, kind: 4, colors: ['#5a3a4a', '#80566a', '#a87c8c', '#d0a8b0'], rim: '#d0a0b0', rimStrength: 0.25, gain: 1.0, soft: [-0.3, 0.55], limb: 0.8, halo: 0.16, seed: 23.0 },
];
// 方位角在 360° 上均分，从绿色巨行星（−20°，默认主视图里的位置）开始向右
PLANET_SPECS.forEach((sp, i) => { sp.az = ((((-20 + i * 36) + 180) % 360) + 360) % 360 - 180; });

export interface SkyPlanet {
  spec: PlanetSpec;
  group: THREE.Group;
  sphere: THREE.Mesh;
  halo: THREE.Mesh | null;
  uniforms: Record<string, THREE.IUniform>;
}

export interface Planets {
  /** 随天球一起旋转的所有行星（含光晕、卫星）。 */
  group: THREE.Group;
  planets: SkyPlanet[];
  update: (t: number, camera: THREE.Camera, sky: THREE.Object3D) => void;
}

export function createPlanets(): Planets {
  const group = new THREE.Group();
  const sunLocalDir = dirFromAzEl(SUN_AZ, SUN_EL);
  const planets: SkyPlanet[] = [];
  const toView = new THREE.Vector3();

  const makeMaterial = (spec: PlanetSpec, kind: number, colors: string[], R: number): { mat: THREE.ShaderMaterial; uniforms: Record<string, THREE.IUniform> } => {
    const uniforms: Record<string, THREE.IUniform> = {
      uKind: { value: kind }, uSeed: { value: spec.seed }, uTime: { value: 0 }, uGain: { value: spec.gain },
      uRimStrength: { value: spec.rimStrength }, uLimb: { value: spec.limb }, uHover: { value: 0 },
      uColA: { value: new THREE.Color(colors[0]) }, uColB: { value: new THREE.Color(colors[1]) },
      uColC: { value: new THREE.Color(colors[2]) }, uColD: { value: new THREE.Color(colors[3] ?? colors[2]) },
      uRimColor: { value: new THREE.Color(spec.rim) }, uSunDir: { value: new THREE.Vector3() },
      uSoft: { value: new THREE.Vector2(spec.soft[0], spec.soft[1]) },
      uBump: { value: BUMP[kind] }, uDetail: { value: DETAIL[kind] }, uSpec: { value: kind === 2 ? 0.55 : 0 }, uR: { value: R },
    };
    return { mat: new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VERT, fragmentShader: PLANET_FRAG, fog: false }), uniforms };
  };

  PLANET_SPECS.forEach((spec, i) => {
    const R = DIST * Math.tan(THREE.MathUtils.degToRad(Math.max(spec.diam * 1.15, 3.6) / 2)); // 略放大：占天空更多，360° 上的空档显得更满
    const pos = dirFromAzEl(spec.az, spec.el).multiplyScalar(DIST);
    const pg = new THREE.Group();
    pg.position.copy(pos);
    pg.lookAt(0, 0, 0);
    pg.rotateX(THREE.MathUtils.degToRad(22 - i * 4));
    pg.rotateZ(-0.25 + i * 0.12);
    const { mat, uniforms } = makeMaterial(spec, spec.kind, spec.colors, R);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), mat);
    sphere.renderOrder = -5;
    pg.add(sphere);

    if (spec.moon) {
      // 卫星 Pebble：慢轨道，同一个太阳
      const mR = DIST * Math.tan(THREE.MathUtils.degToRad(0.8));
      const { mat: mm, uniforms: mu } = makeMaterial({ ...spec, rimStrength: 0, gain: 0.9, limb: 0.75, seed: 1.3 }, 5, ['#8a8480', '#8a8480', '#8a8480', '#8a8480'], mR);
      const moon = new THREE.Mesh(new THREE.SphereGeometry(mR, 32, 24), mm);
      moon.renderOrder = -5;
      pg.add(moon);
      pg.userData.moon = { mesh: moon, uniforms: mu, R };
    }
    group.add(pg);

    let halo: THREE.Mesh | null = null;
    if (spec.halo > 0) {
      halo = new THREE.Mesh(
        new THREE.PlaneGeometry(2 * 1.55 * R, 2 * 1.55 * R),
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color(spec.rim) }, uStrength: { value: spec.halo }, uSunScreen: { value: new THREE.Vector2(1, 0) } },
          vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        }),
      );
      halo.position.copy(pos);
      halo.renderOrder = -6;
      group.add(halo);
    }
    planets.push({ spec, group: pg, sphere, halo, uniforms });
  });

  const sunWorld = new THREE.Vector3();
  const qInv = new THREE.Quaternion();
  const update = (t: number, camera: THREE.Camera, sky: THREE.Object3D): void => {
    sunWorld.copy(sunLocalDir).applyQuaternion(sky.quaternion);
    qInv.copy(sky.quaternion).invert().multiply(camera.quaternion);
    for (const p of planets) {
      p.uniforms.uTime.value = t;
      p.sphere.rotation.y = t * (0.006 + (p.spec.seed % 5) * 0.0015); // 缓慢自转：表面特征会随时间移过晨昏线
      (p.uniforms.uSunDir.value as THREE.Vector3).copy(sunWorld);
      const moon = p.group.userData.moon as { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform>; R: number } | undefined;
      if (moon) {
        const a = t * 0.002 + 0.9;
        moon.mesh.position.set(Math.cos(a) * 2.6 * moon.R, 0.05 * moon.R, Math.sin(a) * 2.6 * moon.R);
        moon.uniforms.uTime.value = t;
        (moon.uniforms.uSunDir.value as THREE.Vector3).copy(sunWorld);
      }
      if (p.halo) {
        p.halo.quaternion.copy(qInv);
        toView.copy(sunWorld).transformDirection(camera.matrixWorldInverse);
        (p.halo.material as THREE.ShaderMaterial).uniforms.uSunScreen.value.set(toView.x, toView.y).normalize();
      }
    }
  };
  return { group, planets, update };
}
