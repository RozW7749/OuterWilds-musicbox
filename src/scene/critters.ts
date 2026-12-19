import * as THREE from 'three';
import { mulberry32 } from './noise';
import { groundHeight } from './terrain';
import { POND } from './landmarks';

/**
 * 萤火虫：三十来只，在池塘和林缘的发光植物附近慢悠悠地飘，一明一灭。
 * 鼠标靠近会被惊飞——它们被推开一小段，等你走开再慢慢飘回；点蘑菇时附近的萤火虫会被"唤"过来绕一圈。
 */
export interface Fireflies {
  points: THREE.Points;
  /** cursor：鼠标在 y≈1.3 平面上的世界坐标（无则 null）；attract：被唤来的位置 */
  update: (t: number, dt: number, px: number, cursor: THREE.Vector3 | null) => void;
  attract: (p: THREE.Vector3) => void;
}

export function createFireflies(count = 34): Fireflies {
  const rand = mulberry32(5521);
  const home: THREE.Vector3[] = [];
  const phase: number[] = [];
  for (let i = 0; i < count; i++) {
    // 约一半在池塘周围，其余散在营地外圈（避开火堆与座位正中）
    let x: number; let z: number;
    if (i % 2 === 0) {
      const a = rand() * 6.28; const r = 0.6 + rand() * 1.0;
      x = POND.x + Math.cos(a) * POND.rx * r * 1.4; z = POND.z + Math.sin(a) * POND.rz * r * 1.6;
    } else {
      const a = rand() * 6.28; const r = 5 + rand() * 6;
      x = Math.cos(a) * r; z = Math.sin(a) * r;
    }
    home.push(new THREE.Vector3(x, groundHeight(x, z) + 0.5 + rand() * 1.8, z));
    phase.push(rand() * 100);
  }
  const off = home.map(() => new THREE.Vector3());
  const vel = home.map(() => new THREE.Vector3());
  const pos = new Float32Array(count * 3);
  const aPhase = new Float32Array(phase);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: 900 } },
    vertexShader: /* glsl */ `
      attribute float aPhase; uniform float uTime, uPx; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        // 一明一灭：慢呼吸 + 偶尔熄灭一会儿
        float b = pow(0.5 + 0.5 * sin(uTime * (0.9 + fract(aPhase) * 0.8) + aPhase), 2.0);
        vA = b;
        gl_PointSize = clamp(0.085 * uPx / -mv.z, 2.0, 22.0) * (0.6 + b * 0.7);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = smoothstep(1.0, 0.0, d);
        gl_FragColor = vec4(vec3(0.75, 1.0, 0.45) * (core * core * 1.8 + 0.1) * vA, core * vA);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.raycast = () => undefined;
  const tmp = new THREE.Vector3();
  let attractAt: THREE.Vector3 | null = null;
  let attractT = 0;
  return {
    points,
    attract: (p) => { attractAt = p.clone(); attractT = 3.2; },
    update(t, dt, px, cursor) {
      dt = Math.min(dt, 0.05);
      mat.uniforms.uTime.value = t;
      mat.uniforms.uPx.value = px;
      if (attractT > 0) attractT -= dt;
      for (let i = 0; i < count; i++) {
        const h = home[i];
        const ph = phase[i];
        // 基础漂移：李萨如曲线
        tmp.set(
          h.x + Math.sin(t * 0.21 + ph) * 0.9 + Math.sin(t * 0.47 + ph * 2) * 0.3,
          h.y + Math.sin(t * 0.33 + ph * 1.3) * 0.35,
          h.z + Math.cos(t * 0.19 + ph * 0.7) * 0.9 + Math.cos(t * 0.51 + ph) * 0.3,
        );
        const o = off[i]; const v = vel[i];
        // 惊飞：鼠标在 1.6 米内就被推开
        if (cursor) {
          const dx = tmp.x + o.x - cursor.x; const dy = tmp.y + o.y - cursor.y; const dz = tmp.z + o.z - cursor.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 2.6) { const k = (1 - Math.sqrt(d2) / 1.6) * 9 * dt; const inv = 1 / (Math.sqrt(d2) + 0.01); v.x += dx * inv * k; v.y += dy * inv * k * 0.6; v.z += dz * inv * k; }
        }
        // 被唤：围绕目标点转圈
        if (attractAt && attractT > 0 && tmp.distanceTo(attractAt) < 6) {
          const a = t * 1.6 + ph * 3;
          const tx = attractAt.x + Math.cos(a) * 0.55 - tmp.x; const ty = attractAt.y + 0.3 + Math.sin(a * 1.3) * 0.2 - tmp.y; const tz = attractAt.z + Math.sin(a) * 0.55 - tmp.z;
          v.x += (tx - o.x) * 2.2 * dt; v.y += (ty - o.y) * 2.2 * dt; v.z += (tz - o.z) * 2.2 * dt;
        } else {
          v.x -= o.x * 1.1 * dt; v.y -= o.y * 1.1 * dt; v.z -= o.z * 1.1 * dt; // 慢慢飘回
        }
        v.multiplyScalar(Math.exp(-1.8 * dt));
        o.addScaledVector(v, dt);
        pos[i * 3] = tmp.x + o.x; pos[i * 3 + 1] = tmp.y + o.y; pos[i * 3 + 2] = tmp.z + o.z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
