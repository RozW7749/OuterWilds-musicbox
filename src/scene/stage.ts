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
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - strength * smoothstep(0.35, 0.85, d);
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
      c.rgb += vec3(-0.0004, 0.0006, 0.0024) * (1.0 - smoothstep(0.0, 0.25, l));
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
  private readonly callbacks: FrameCallback[] = [];
  private readonly clock = new THREE.Clock();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly opts: StageOptions) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // ?tm=aces|agx|neutral 仅用于对比调试；默认值由美术审查选定
    const tm = new URLSearchParams(location.search).get('tm');
    this.renderer.toneMapping = tm === 'aces' ? THREE.ACESFilmicToneMapping
      : tm === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene.background = new THREE.Color(PALETTE.background);
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.012);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.6, 0.9);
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
      const time = this.opts.shot ? 12 : this.clock.elapsedTime;
      for (const fn of this.callbacks) fn(time, delta);
      this.grain.uniforms.uTime.value = time;
      this.composer.render();
    });
  }

  private readonly resize = (): void => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.grain.uniforms.uRes.value.set(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };
}
