import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PALETTE } from './palette';

const VignetteShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, strength: { value: 0.45 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    varying vec2 vUv;
    void main() {
      float d = distance(vUv, vec2(0.5));
      vec2 ca = (vUv - 0.5) * d * d * 0.012; // 边缘色散：红蓝通道向外错开一点点
      vec4 c = vec4(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b, 1.0);
      c.rgb *= 1.0 - strength * smoothstep(0.35, 0.85, d);
      c.rgb *= 1.0 - 0.28 * smoothstep(0.3, 0.0, vUv.y); // 画面底部再压暗一些：视线留在火光中央
      gl_FragColor = c;
    }`,
};

/** 色彩分级：暗部偏冷蓝、亮部偏暖，统一整体色调（在线性空间、色调映射之前）。 */
const GradeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: VignetteShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb += vec3(-0.0006, 0.0008, 0.0036) * (1.0 - smoothstep(0.0, 0.25, l)); // 暗部更冷更青
      c.rgb = mix(vec3(l), c.rgb, 1.0 + 0.16 * smoothstep(0.02, 0.4, l)); // 中高光饱和度略提，火光更浓
      c.rgb *= mix(vec3(1.0), vec3(1.04, 1.0, 0.94), smoothstep(0.2, 1.0, l));
      gl_FragColor = c;
    }`,
};

/** 胶片颗粒：极轻，打散暗部的色带（在显示空间、色调映射之后）。 */
const GrainShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1920, 1080) } },
  vertexShader: VignetteShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float g = hash(vUv * uRes + fract(uTime) * 61.0) - 0.5;
      c.rgb += g * 0.022;
      gl_FragColor = c;
    }`,
};

/** 场景向后期特效传递的状态（world.ts 每帧写入，Stage 每帧读取）。 */
export const postFx = {
  /** 体积光点光源：xyz 世界坐标，w 强度 */
  fire: new THREE.Vector4(0, 1.1, 0, 3),
  lamp: new THREE.Vector4(0, 3, 0, 2),
  holo: new THREE.Vector4(0, 1.5, 0, 0),
  /** 光束来源（行星）的世界坐标与强度 */
  rayWorld: new THREE.Vector3(0, 100, -100),
  rayStrength: 0,
  /** 景深：焦距（米）与强度 0..1 */
  focus: 10,
  dof: 0,
};

const VolumeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
    uTime: { value: 0 }, uL0: { value: new THREE.Vector4() }, uL1: { value: new THREE.Vector4() }, uL2: { value: new THREE.Vector4() },
  },
  vertexShader: VignetteShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uInvProj, uCamWorld; uniform vec3 uCamPos; uniform float uTime;
    uniform vec4 uL0, uL1, uL2; varying vec2 vUv;
    float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    float vnoise(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
    }
    // 贴地的雾：高度指数衰减 + 缓慢漂移的噪声团
    float dens(vec3 p) {
      float h = exp(-max(p.y, 0.0) / 1.5);
      float n = vnoise(p * vec3(0.32, 0.5, 0.32) + vec3(uTime * 0.05, 0.0, uTime * 0.03)) * 0.6 + vnoise(p * 0.85 + vec3(0.0, uTime * 0.07, 0.0)) * 0.4;
      return h * (0.3 + n * 1.0);
    }
    float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
    vec3 lightAt(vec3 p, vec3 rd, vec4 L, vec3 col) {
      vec3 d = L.xyz - p; float r2 = dot(d, d);
      return col * (L.w / (1.0 + r2 * 0.16)) * (0.3 + hg(dot(rd, normalize(d)), 0.55) * 3.5);
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float depth = texture2D(tDepth, vUv).x;
      vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0); v /= v.w;
      vec3 wp = (uCamWorld * v).xyz;
      vec3 rd = wp - uCamPos; float dist = length(rd); rd /= dist;
      float maxD = min(dist, 60.0);
      const int N = 20;
      float stepL = maxD / float(N);
      float jit = hash13(vec3(gl_FragCoord.xy, uTime * 60.0));
      float T = 1.0; vec3 S = vec3(0.0);
      for (int i = 0; i < N; i++) {
        vec3 p = uCamPos + rd * ((float(i) + jit) * stepL);
        float d = dens(p) * 0.03;
        vec3 Ls = lightAt(p, rd, uL0, vec3(1.0, 0.5, 0.18)) + lightAt(p, rd, uL1, vec3(1.0, 0.68, 0.32)) + lightAt(p, rd, uL2, vec3(0.3, 0.9, 0.85));
        S += T * d * stepL * (Ls + vec3(0.006, 0.012, 0.024));
        T *= exp(-d * stepL);
      }
      gl_FragColor = vec4(c.rgb * T + S, c.a);
    }`,
};

/** 景深：焦点在篝火。近处（前景蕨丛）与远处（森林、星空）柔化，焦面附近保持锐利；高亮处散景略偏重。 */
const DofShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    uFocus: { value: 10 }, uNear: { value: 0.1 }, uFar: { value: 2000 }, uMaxPx: { value: 0 }, uRes: { value: new THREE.Vector2(1920, 1080) },
  },
  vertexShader: VignetteShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tDepth; uniform float uFocus, uNear, uFar, uMaxPx; uniform vec2 uRes; varying vec2 vUv;
    float linZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (uMaxPx < 0.01) { gl_FragColor = c; return; }
      float z = linZ(texture2D(tDepth, vUv).x);
      float coc = z < uFocus ? (uFocus - z) / uFocus : 0.16 * (z - uFocus) / z * (1.0 - step(250.0, z));
      float r = clamp(coc * 1.3, 0.0, 1.0) * uMaxPx;
      if (r < 0.4) { gl_FragColor = c; return; }
      vec3 acc = c.rgb; float ws = 1.0;
      for (int i = 0; i < 16; i++) {
        float a = float(i) * 2.39996 + hash(vUv * 811.0) * 6.28;
        vec2 o = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 16.0) * r / uRes;
        vec3 s = texture2D(tDiffuse, vUv + o).rgb;
        float w = 1.0 + dot(s, vec3(0.35));
        acc += s * w; ws += w;
      }
      gl_FragColor = vec4(acc / ws, c.a);
    }`,
};

/** 行星光束：从屏幕上的光源点向每个像素回溯，累积沿途"天空"的亮度——树冠的缝隙就成了一道道光柱。 */
const RaysShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    uLight: { value: new THREE.Vector2(0.5, 0.8) }, uStrength: { value: 0 }, uNear: { value: 0.1 }, uFar: { value: 2000 }, uTime: { value: 0 },
  },
  vertexShader: VignetteShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tDepth; uniform vec2 uLight; uniform float uStrength, uNear, uFar, uTime; varying vec2 vUv;
    float linZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (uStrength < 0.001) { gl_FragColor = c; return; }
      vec2 dir = uLight - vUv; float dist = length(dir);
      vec2 stepv = dir / 36.0;
      vec2 uv = vUv + stepv * hash(vUv * 977.0 + uTime);
      float acc = 0.0, w = 1.0;
      for (int i = 0; i < 36; i++) {
        uv += stepv;
        vec2 q = clamp(uv, 0.001, 0.999);
        float sky = step(250.0, linZ(texture2D(tDepth, q).x));
        float lum = dot(texture2D(tDiffuse, q).rgb, vec3(0.3, 0.55, 0.15));
        acc += sky * min(lum, 1.5) * w;
        w *= 0.96;
      }
      acc /= 36.0;
      float own = step(250.0, linZ(texture2D(tDepth, vUv).x)); // 天空本身不叠加，只在遮挡物前方形成光柱
      c.rgb += vec3(0.55, 1.0, 0.85) * acc * uStrength * (1.0 - 0.85 * own) * smoothstep(1.4, 0.05, dist);
      gl_FragColor = c;
    }`,
};

export type FrameCallback = (time: number, delta: number) => void;

export interface StageOptions {
  /** 截图模式：时间冻结在固定值，保证每次画面一致 */
  shot: boolean;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grain: ShaderPass;
  private readonly volume: ShaderPass;
  private readonly dof: ShaderPass;
  private readonly rays: ShaderPass;
  private readonly callbacks: FrameCallback[] = [];
  private readonly clock = new THREE.Clock();
  private basePr = 1;
  private curPr = 1;
  private frame = 0;
  private slowFor = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly opts: StageOptions) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 阴影图隔帧重绘（篝火点光源是 6 面立方体阴影，最贵的一项）；场景里动的东西很少，肉眼看不出
    this.renderer.shadowMap.autoUpdate = false;
    this.basePr = pr;
    this.curPr = pr;
    // ?tm=aces|agx|neutral 仅用于对比调试；默认值由美术审查选定
    const tm = new URLSearchParams(location.search).get('tm');
    this.renderer.toneMapping = tm === 'aces' ? THREE.ACESFilmicToneMapping
      : tm === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene.background = new THREE.Color(PALETTE.background);
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.012);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    target.depthTexture = new THREE.DepthTexture(1, 1);
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.volume = new ShaderPass(VolumeShader);
    this.dof = new ShaderPass(DofShader);
    this.rays = new ShaderPass(RaysShader);
    // 全屏通道不能写深度：后面的通道还要读 renderTarget2 上的场景深度
    for (const pass of [this.volume, this.rays, this.dof]) { pass.material.depthTest = false; pass.material.depthWrite = false; }
    // ?fx=novol,nodof,norays 可单独关闭某个特效（调试 / 低配机器）
    const off = (new URLSearchParams(location.search).get('fx') ?? '').split(',');
    this.volume.enabled = !off.includes('novol');
    this.dof.enabled = !off.includes('nodof');
    this.rays.enabled = !off.includes('norays');
    this.composer.addPass(this.volume);
    this.composer.addPass(this.rays);
    this.composer.addPass(this.dof);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.7, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new ShaderPass(VignetteShader));
    this.composer.addPass(new ShaderPass(GradeShader));
    this.composer.addPass(new OutputPass());
    this.grain = new ShaderPass(GrainShader);
    this.composer.addPass(this.grain);

    window.addEventListener('resize', this.resize);
    this.resize();
  }

  onFrame(fn: FrameCallback): void { this.callbacks.push(fn); }

  start(): void {
    this.renderer.setAnimationLoop(() => {
      const delta = this.clock.getDelta();
      this.renderer.shadowMap.needsUpdate = this.opts.shot || (this.frame++ & 1) === 0;
      if (!this.opts.shot) this.adaptResolution(delta);
      const time = this.opts.shot ? 12 : this.clock.elapsedTime;
      for (const fn of this.callbacks) fn(time, delta);
      this.grain.uniforms.uTime.value = time;
      this.updatePostFx(time);
      this.composer.render();
    });
  }

  /**
   * 自适应分辨率：开场 5 秒后，连续约 2 秒低于 40fps 就把像素比降一档（最低 1）。
   * 性能够用的机器不会触发，画面完全不变；只降不升，避免来回抖动。
   */
  private adaptResolution(delta: number): void {
    if (this.clock.elapsedTime < 5 || delta <= 0 || delta > 0.5) return; // 加载期 / 切标签页回来的那一帧不算
    this.slowFor = delta > 1 / 40 ? this.slowFor + delta : 0;
    if (this.slowFor < 2) return;
    this.slowFor = 0;
    const steps = [this.basePr, 1.5, 1.25, 1].filter((v, i, arr) => v <= this.basePr && arr.indexOf(v) === i);
    const next = steps[steps.indexOf(this.curPr) + 1];
    if (next === undefined) return;
    this.curPr = next;
    this.renderer.setPixelRatio(next);
    this.composer.setPixelRatio(next);
    this.resize();
  }

  private readonly tmp = new THREE.Vector3();
  private updatePostFx(time: number): void {
    this.camera.updateMatrixWorld();
    // RenderPass 始终渲染进 renderTarget2（后续每帧交换次数为偶数），深度贴图在它上面
    const depth = this.composer.renderTarget2.depthTexture;
    const v = this.volume.uniforms;
    v.tDepth.value = depth;
    v.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    v.uCamWorld.value.copy(this.camera.matrixWorld);
    v.uCamPos.value.copy(this.camera.position);
    v.uTime.value = time;
    v.uL0.value.copy(postFx.fire);
    v.uL1.value.copy(postFx.lamp);
    v.uL2.value.copy(postFx.holo);
    const r = this.rays.uniforms;
    r.tDepth.value = depth;
    r.uTime.value = time;
    this.tmp.copy(postFx.rayWorld).project(this.camera);
    r.uLight.value.set(this.tmp.x * 0.5 + 0.5, this.tmp.y * 0.5 + 0.5);
    r.uStrength.value = this.tmp.z < 1 ? postFx.rayStrength : 0;
    const d = this.dof.uniforms;
    d.tDepth.value = depth;
    d.uFocus.value = postFx.focus;
    d.uMaxPx.value = postFx.dof * 5.0 * this.renderer.getPixelRatio();
  }

  private readonly resize = (): void => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.dof.uniforms.uRes.value.set(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
    this.grain.uniforms.uRes.value.set(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };
}
