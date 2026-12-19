import * as THREE from 'three';
import { PALETTE } from './palette';

const bulbGeo = new THREE.SphereGeometry(0.06, 8, 6);
const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.bulb).multiplyScalar(1.9), fog: false });
const wireMat = new THREE.LineBasicMaterial({ color: '#1a1410' });

/**
 * 灯串：两点之间按悬链线下垂，挂着一串暖色小灯泡。灯泡只是自发光（会触发辉光），
 * 不是真光源——全场景的真光源仍然只有篝火。
 */
export function stringLights(a: THREE.Vector3, b: THREE.Vector3, bulbs: number, sag: number): THREE.Group {
  const g = new THREE.Group();
  const pts: THREE.Vector3[] = [];
  const SEG = 24;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
  }
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
  const mesh = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbs);
  const m = new THREE.Matrix4();
  for (let i = 0; i < bulbs; i++) {
    const t = (i + 0.5) / bulbs;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= sag * 4 * t * (1 - t) + 0.06;
    mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
  }
  mesh.frustumCulled = false;
  g.add(mesh);
  return g;
}
