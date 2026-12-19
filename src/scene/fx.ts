import * as THREE from 'three';
import { PALETTE } from './palette';
import { mulberry32 } from './noise';

interface ParticleOpts {
  count: number;
  seed: number;
  /** 寿命范围（秒） */
  life: [number, number];
  /** 上升高度（米） */
  rise: number;
  /** 出生半径（米） */
  spread: number;
  /** 横向飘摆幅度（米） */
  sway: number;
  /** 粒子直径（米）：出生时 → 消散时 */
  size: [number, number];
  colors: [string, string, string];
  opacity: number;
  additive: boolean;
  /** 距镜头 [近, 远] 米之间渐显，近于"近"则完全透明；用于大型雾气精灵，避免糊脸 */
  nearFade?: [number, number];
}

export interface ParticleSystem {
  points: THREE.Points;
  update: (time: number, pxPerMeterAtOne: number) => void;
}

/**
 * GPU 粒子：位置、颜色、大小全在顶点着色器里按时间算出来，CPU 每帧只更新两个 uniform。
 * 粒子是点精灵，大小随距离透视缩放。
 */
export function createParticles(o: ParticleOpts): ParticleSystem {
  const rand = mulberry32(o.seed);
  const seeds = new Float32Array(o.count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(o.count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 900 },
      uLife: { value: new THREE.Vector2(o.life[0], o.life[1]) },
      uRise: { value: o.rise },
      uSpread: { value: o.spread },
      uSway: { value: o.sway },
      uSize: { value: new THREE.Vector2(o.size[0], o.size[1]) },
      uC0: { value: new THREE.Color(o.colors[0]) },
      uC1: { value: new THREE.Color(o.colors[1]) },
      uC2: { value: new THREE.Color(o.colors[2]) },
      uOpacity: { value: o.opacity },
      uNear: { value: new THREE.Vector2(o.nearFade?.[0] ?? 0, o.nearFade?.[1] ?? 0) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uScale, uRise, uSpread, uSway, uOpacity;
      uniform vec2 uLife, uSize, uNear;
      uniform vec3 uC0, uC1, uC2;
      varying float vAlpha;
      varying vec3 vCol;
      void main() {
        float life = mix(uLife.x, uLife.y, aSeed.x);
        float t = fract(uTime / life + aSeed.y);
        float ang = aSeed.z * 6.2831853;
        float rad = sqrt(aSeed.w) * uSpread * (1.0 - 0.7 * t);
        vec3 p = vec3(cos(ang) * rad, t * uRise, sin(ang) * rad);
        p.x += sin(uTime * 1.7 + aSeed.y * 20.0 + t * 6.0) * uSway * t;
        p.z += cos(uTime * 1.3 + aSeed.x * 20.0 + t * 5.0) * uSway * t;
        vAlpha = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.5, 1.0, t)) * uOpacity;
        vCol = t < 0.5 ? mix(uC0, uC1, t * 2.0) : mix(uC1, uC2, (t - 0.5) * 2.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        if (uNear.y > 0.0) vAlpha *= smoothstep(uNear.x, uNear.y, -mv.z);
        gl_PointSize = mix(uSize.x, uSize.y, t) * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vCol;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vCol, a * vAlpha);
      }`,
    transparent: true,
    depthWrite: false,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points,
    update(time, px) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uScale.value = px;
    },
  };
}

/** 篝火的三层粒子：火焰体积光、火星、烟。 */
export function createFireFx(): { group: THREE.Group; update: (t: number, px: number) => void } {
  const group = new THREE.Group();
  const body = createParticles({
    count: 70, seed: 11, life: [0.6, 1.1], rise: 1.5, spread: 0.35, sway: 0.12,
    size: [0.55, 0.12], colors: [PALETTE.fireCore, PALETTE.fire, PALETTE.ember], opacity: 0.35, additive: true,
  });
  const embers = createParticles({
    count: 55, seed: 12, life: [2.0, 4.2], rise: 6.5, spread: 0.5, sway: 1.3,
    size: [0.07, 0.03], colors: [PALETTE.fireCore, PALETTE.fire, PALETTE.ember], opacity: 1.0, additive: true,
  });
  const smoke = createParticles({
    count: 26, seed: 13, life: [6, 9], rise: 9, spread: 0.45, sway: 1.8,
    size: [0.6, 2.6], colors: [PALETTE.smoke, PALETTE.smoke, PALETTE.smoke], opacity: 0.16, additive: false,
  });
  smoke.points.position.y = 1.2;
  group.add(smoke.points, body.points, embers.points);
  body.points.position.y = 0.35;
  embers.points.position.y = 0.8;
  return {
    group,
    update(t, px) { body.update(t, px); embers.update(t, px); smoke.update(t, px); },
  };
}

/**
 * 贴地雾气：数十个大型柔边精灵在林间缓慢漂移。它制造"林间雾气"的层次，
 * 让树干在不同距离上被一层层淡蓝的雾隔开（空气透视）。
 */
export function createGroundMist(): ParticleSystem {
  const sys = createParticles({
    count: 70, seed: 21, life: [26, 40], rise: 1.6, spread: 38, sway: 4,
    size: [9, 12], colors: [PALETTE.mist, PALETTE.mist, PALETTE.mist], opacity: 0.1, additive: false,
    nearFade: [5, 14],
  });
  sys.points.position.y = 0.4;
  return sys;
}

/** 烟囱的炊烟：细而淡，向上飘散。 */
export function createChimneySmoke(): ParticleSystem {
  return createParticles({
    count: 16, seed: 31, life: [5, 8], rise: 6, spread: 0.12, sway: 1.4,
    size: [0.35, 1.8], colors: [PALETTE.smoke, PALETTE.smoke, PALETTE.smoke], opacity: 0.22, additive: false,
  });
}
