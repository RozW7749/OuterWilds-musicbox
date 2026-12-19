import * as THREE from 'three';
import { mulberry32 } from './noise';

/** 单片枝叶卡片的参数。 */
export interface FrondSpec {
  base: THREE.Vector3;
  /** 水平方位角 */
  theta: number;
  /** 俯角（弧度）：正值向下垂，负值向上翘 */
  pitch: number;
  length: number;
  width: number;
  /** 绕自身轴的翻滚，让卡片朝向各异，从任何角度看都有体积 */
  roll: number;
  /** 末端额外下垂量（占长度比例） */
  droop: number;
  /** 明暗系数（写入顶点色） */
  shade: number;
}

export interface FoliageOptions {
  /** 球形法线的中心：每个顶点的法线指向"远离该点"，整个树冠像一个整体受光 */
  normalCenter: THREE.Vector3;
  /** 球形法线与朝上方向的混合（0=纯球形，1=纯朝上） */
  upBlend: number;
}

/** 把一组枝叶卡片合并成一个几何体：每片 3×5 个顶点，末端弯曲下垂。 */
export function buildFoliage(specs: FrondSpec[], opts: FoliageOptions): THREE.BufferGeometry {
  const NU = 3;
  const NV = 5;
  const vCount = specs.length * NU * NV;
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const col = new Float32Array(vCount * 3);
  const idx: number[] = [];

  const up = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3();
  const s0 = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Vector3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const cross = new THREE.Vector3();

  let vi = 0;
  specs.forEach((f) => {
    d.set(Math.cos(f.theta) * Math.cos(f.pitch), -Math.sin(f.pitch), Math.sin(f.theta) * Math.cos(f.pitch)).normalize();
    s0.crossVectors(up, d);
    if (s0.lengthSq() < 1e-4) s0.set(1, 0, 0);
    s0.normalize();
    cross.crossVectors(d, s0);
    s.copy(s0).multiplyScalar(Math.cos(f.roll)).addScaledVector(cross, Math.sin(f.roll));

    const first = vi;
    for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1);
      c.copy(f.base).addScaledVector(d, v * f.length);
      c.y -= f.droop * f.length * v * v;
      for (let i = 0; i < NU; i++) {
        const u = i / (NU - 1) - 0.5;
        p.copy(c).addScaledVector(s, u * f.width);
        pos.set([p.x, p.y, p.z], vi * 3);
        uv.set([u + 0.5, v], vi * 2);
        n.copy(p).sub(opts.normalCenter).normalize().multiplyScalar(1 - opts.upBlend).addScaledVector(up, opts.upBlend).normalize();
        nor.set([n.x, n.y, n.z], vi * 3);
        // 顶点色：根部较暗（遮蔽）、尖端略亮
        const shade = f.shade * (0.72 + 0.34 * v);
        col.set([shade, shade, shade], vi * 3);
        vi++;
      }
    }
    for (let j = 0; j < NV - 1; j++) {
      for (let i = 0; i < NU - 1; i++) {
        const a = first + j * NU + i;
        const b = a + 1;
        const cI = a + NU;
        const dI = cI + 1;
        idx.push(a, b, cI, b, dI, cI);
      }
    }
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/**
 * 针叶树树冠：多层下垂的枝叶环，下层长而垂，上层短而挺，顶部一簇向上的新枝。
 * variant 决定层数/随机抖动，保证两种树形不同。
 */
export function conifer(variant: number): THREE.BufferGeometry {
  const rand = mulberry32(900 + variant * 77);
  const specs: FrondSpec[] = [];
  const tiers = variant === 0 ? 7 : 8;
  const y0 = variant === 0 ? 4.9 : 4.4;
  const dy = variant === 0 ? 1.95 : 1.75;
  for (let k = 0; k < tiers; k++) {
    const tk = k / (tiers - 1);
    const y = y0 + k * dy;
    const r = 1 - tk * 0.82;
    const count = Math.round(11 - tk * 5);
    const L = 1.0 + 2.9 * r;
    const stagger = rand() * Math.PI;
    for (let i = 0; i < count; i++) {
      const theta = stagger + (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.35;
      specs.push({
        base: new THREE.Vector3(0, y + (rand() - 0.5) * 0.35, 0),
        theta, pitch: 0.5 - tk * 0.32 + (rand() - 0.5) * 0.18,
        length: L * (0.86 + rand() * 0.28), width: L * (0.72 + rand() * 0.2),
        roll: (rand() - 0.5) * 1.3, droop: 0.28 + rand() * 0.14, shade: 0.8 + rand() * 0.25,
      });
      // 内圈较短的补充枝，增加厚度
      specs.push({
        base: new THREE.Vector3(0, y + 0.55, 0),
        theta: theta + 0.3, pitch: 0.18 - tk * 0.2 + (rand() - 0.5) * 0.15,
        length: L * 0.62, width: L * 0.6, roll: (rand() - 0.5) * 1.6, droop: 0.2, shade: 0.9 + rand() * 0.2,
      });
    }
    // 贴树干向下垂的短枝：遮住枝层之间露出的树干，避免一截一截的树干突兀地冒出来
    for (let i = 0; i < 5; i++) {
      specs.push({
        base: new THREE.Vector3(0, y + 0.1, 0),
        theta: stagger + (i / 5) * Math.PI * 2 + rand(), pitch: 0.95 + (rand() - 0.5) * 0.2,
        length: 0.9 + 0.5 * r, width: 0.9, roll: (rand() - 0.5) * 1.2, droop: 0.15, shade: 0.7 + rand() * 0.2,
      });
    }
  }
  // 顶端新枝：向上
  const topY = y0 + (tiers - 1) * dy + 0.4;
  for (let i = 0; i < 6; i++) {
    specs.push({
      base: new THREE.Vector3(0, topY, 0), theta: (i / 6) * Math.PI * 2 + rand(), pitch: -1.15 + rand() * 0.3,
      length: 1.5 + rand() * 0.6, width: 0.9, roll: rand() * 3, droop: 0.05, shade: 1.0 + rand() * 0.15,
    });
  }
  return buildFoliage(specs, { normalCenter: new THREE.Vector3(0, y0 + (tiers * dy) / 2 - 1.5, 0), upBlend: 0.28 });
}

/** 蕨类：从根部向四周斜向上放射的羽状叶，末端弯垂。 */
export function fern(seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const specs: FrondSpec[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    specs.push({
      base: new THREE.Vector3(0, 0.05, 0),
      theta: (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.4,
      pitch: -(0.55 + rand() * 0.35),
      length: 0.85 + rand() * 0.45, width: 0.42 + rand() * 0.14,
      roll: (rand() - 0.5) * 0.5, droop: 0.55 + rand() * 0.25, shade: 0.85 + rand() * 0.2,
    });
  }
  return buildFoliage(specs, { normalCenter: new THREE.Vector3(0, -0.5, 0), upBlend: 0.35 });
}

/** 草簇：三片相交的竖直卡片。 */
export function grassTuft(seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.PlaneGeometry(0.9, 0.62);
    g.translate(0, 0.31, 0);
    g.rotateY((i / 3) * Math.PI + rand() * 0.3);
    // 顶点色：根部暗、尖端亮
    const p = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const v = 0.6 + 0.5 * (p.getY(k) / 0.62);
      colors[k * 3] = v; colors[k * 3 + 1] = v; colors[k * 3 + 2] = v;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // 法线朝上，受光柔和
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    for (let k = 0; k < nrm.count; k++) nrm.setXYZ(k, 0, 1, 0);
    parts.push(g);
  }
  // 手动合并（避免再引入工具函数）
  const total = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const attrs = { position: new Float32Array(total * 3), normal: new Float32Array(total * 3), uv: new Float32Array(total * 2), color: new Float32Array(total * 3) };
  const index: number[] = [];
  let off = 0;
  for (const g of parts) {
    attrs.position.set(g.attributes.position.array as Float32Array, off * 3);
    attrs.normal.set(g.attributes.normal.array as Float32Array, off * 3);
    attrs.uv.set(g.attributes.uv.array as Float32Array, off * 2);
    attrs.color.set(g.attributes.color.array as Float32Array, off * 3);
    for (const i of g.index!.array) index.push(i + off);
    off += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(attrs.position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(attrs.normal, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(attrs.uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(attrs.color, 3));
  out.setIndex(index);
  return out;
}

/** 全局风的时间（秒），由世界每帧更新；所有带风的材质共用。 */
export const windTime = { value: 0 };

/**
 * 给材质加上轻微的风摆：离根部越高摆得越多。位移很小，只为让森林"活着"，
 * 同时不改变阴影（阴影深度材质不含摆动，差异肉眼不可见）。
 */
export function applyWind(material: THREE.Material, amplitude: number, startHeight: number, range: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
      #else
        float ph = 0.0;
      #endif
      float sway = smoothstep(${startHeight.toFixed(2)}, ${(startHeight + range).toFixed(2)}, position.y);
      transformed.x += sin(uWindTime * 0.9 + ph) * ${amplitude.toFixed(3)} * sway;
      transformed.z += cos(uWindTime * 0.7 + ph * 1.3) * ${(amplitude * 0.7).toFixed(3)} * sway;`,
    );
  };
}
