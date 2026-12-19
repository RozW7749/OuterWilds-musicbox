import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './palette';
import { mulberry32 } from './noise';

/**
 * 自然风格的石头：二十面体 → 合并顶点 → 按噪声起伏位移 → 重新计算平滑法线。
 * 顶点色：底部更暗（接地遮蔽），顶部偏亮并带一点苔绿。
 */
export function makeRock(seed: number, detail = 1): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);

  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const stone = new THREE.Color(PALETTE.stone);
  const moss = new THREE.Color(PALETTE.moss);
  const c = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  // 每个方向一个固定的随机位移，保证重合顶点位移一致
  const phase = [rand() * 6, rand() * 6, rand() * 6];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const bump = 1 + 0.2 * Math.sin(v.x * 3.1 + phase[0]) * Math.cos(v.y * 2.7 + phase[1]) + 0.12 * Math.sin(v.z * 4.3 + phase[2]);
    v.multiplyScalar(bump);
    v.y *= 0.72; // 压扁，像落在地上的石头
    pos.setXYZ(i, v.x, v.y, v.z);
    const top = Math.min(1, Math.max(0, (v.y + 0.7) / 1.4));
    c.copy(stone).multiplyScalar(0.55 + 0.6 * top).lerp(moss, top * top * 0.12);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
