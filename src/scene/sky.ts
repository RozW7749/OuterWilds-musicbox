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
    uniforms: { uTop: { value: new THREE.Color(PALETTE.skyTop) }, uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon; varying vec3 vDir;
      void main() {
        float t = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uTop, uHorizon, pow(1.0 - t, 3.4));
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
