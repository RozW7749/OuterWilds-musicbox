import * as THREE from 'three';
import { PALETTE } from './palette';
import { groundHeight } from './terrain';
import { stringLights } from './lights';

const lambert = (color: THREE.ColorRepresentation, flat = false): THREE.MeshLambertMaterial =>
  new THREE.MeshLambertMaterial({ color, flatShading: flat });

/** 在两点之间放一根圆柱梁。 */
function beam(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, len, 7), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  mesh.castShadow = true;
  return mesh;
}

/**
 * 瞭望塔：四条微微收拢的木腿、层层交叉的斜撑、带护栏的平台、顶上的小木屋和一面缓缓转动的雷达天线，
 * 整座塔挂满暖色灯串。它立在林间雾里，是画面远处的第二个暖光源点，也呼应"露营 + NASA"的主题。
 */
export function createTower(x: number, z: number): { group: THREE.Group; update: (t: number) => void } {
  const g = new THREE.Group();
  const wood = lambert(PALETTE.wood);
  const dark = lambert(PALETTE.woodDark);
  const H = 10;
  const B = 1.8; // 底部半宽
  const T = 1.05; // 顶部半宽
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const base = corners.map(([sx, sz]) => new THREE.Vector3(sx * B, 0, sz * B));
  const top = corners.map(([sx, sz]) => new THREE.Vector3(sx * T, H, sz * T));

  // 四条腿
  base.forEach((b, i) => g.add(beam(b.clone().setY(-0.4), top[i], 0.15, dark)));
  // 每隔一层的水平梁与交叉斜撑
  const levels = [0.25, 0.5, 0.75, 1];
  const ringAt = (f: number): THREE.Vector3[] => corners.map(([sx, sz]) => {
    const half = THREE.MathUtils.lerp(B, T, f);
    return new THREE.Vector3(sx * half, f * H, sz * half);
  });
  let prev = base;
  levels.forEach((f) => {
    const ring = ringAt(f);
    for (let i = 0; i < 4; i++) {
      g.add(beam(ring[i], ring[(i + 1) % 4], 0.07, wood));
      g.add(beam(prev[i], ring[(i + 1) % 4], 0.045, wood)); // 斜撑
      g.add(beam(prev[(i + 1) % 4], ring[i], 0.045, wood));
    }
    prev = ring;
  });

  // 平台与护栏
  const deck = new THREE.Mesh(new THREE.BoxGeometry(T * 2 + 0.9, 0.18, T * 2 + 0.9), wood);
  deck.position.y = H + 0.1;
  deck.castShadow = true;
  g.add(deck);
  const rail = T + 0.4;
  corners.forEach(([sx, sz], i) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 6), dark);
    post.position.set(sx * rail, H + 0.6, sz * rail);
    g.add(post);
    const nx = corners[(i + 1) % 4];
    g.add(beam(new THREE.Vector3(sx * rail, H + 1.05, sz * rail), new THREE.Vector3(nx[0] * rail, H + 1.05, nx[1] * rail), 0.035, dark));
  });

  // 小木屋 + 屋顶 + 暖色小窗
  const hut = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.6), wood);
  hut.position.set(0, H + 0.85, 0);
  hut.castShadow = true;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.8, 4), lambert(PALETTE.roof, true));
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, H + 1.9, 0);
  roof.castShadow = true;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.windowGlow).multiplyScalar(1.3), fog: false }));
  glow.position.set(0, H + 0.95, 0.81);
  g.add(hut, roof, glow);

  // 天线：细桅杆 + 转动的碟形天线
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.2, 6), dark);
  mast.position.set(0, H + 2.7, 0);
  g.add(mast);
  const dishPivot = new THREE.Group();
  dishPivot.position.set(0, H + 3.35, 0);
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 20, 8, 0, Math.PI * 2, 0, 0.85),
    new THREE.MeshLambertMaterial({ color: '#8d9490', side: THREE.DoubleSide }),
  );
  dish.rotation.x = Math.PI / 2 + 0.35;
  const feed = beam(new THREE.Vector3(0, 0, 0.0), new THREE.Vector3(0, 0.1, 0.62), 0.022, dark);
  dishPivot.add(dish, feed);
  g.add(dishPivot);

  // 梯子
  const ladderX = B * 0.55;
  const ladderTop = new THREE.Vector3(ladderX, H, B - 0.15);
  const ladderBot = new THREE.Vector3(ladderX + 0.2, 0, B + 0.25);
  g.add(beam(ladderBot.clone().add(new THREE.Vector3(-0.22, 0, 0)), ladderTop.clone().add(new THREE.Vector3(-0.22, 0, 0)), 0.03, dark));
  g.add(beam(ladderBot.clone().add(new THREE.Vector3(0.22, 0, 0)), ladderTop.clone().add(new THREE.Vector3(0.22, 0, 0)), 0.03, dark));

  // 灯串：平台四角垂向地面桩子，加一圈环绕护栏
  const stakes = corners.map(([sx, sz]) => new THREE.Vector3(sx * (B + 2.4), 0.4, sz * (B + 2.4)));
  corners.forEach(([sx, sz], i) => {
    g.add(stringLights(new THREE.Vector3(sx * rail, H + 0.9, sz * rail), stakes[i], 9, 1.0));
    const nx = corners[(i + 1) % 4];
    g.add(stringLights(new THREE.Vector3(sx * rail, H + 1.05, sz * rail), new THREE.Vector3(nx[0] * rail, H + 1.05, nx[1] * rail), 6, 0.18));
  });

  g.position.set(x, groundHeight(x, z), z);
  g.rotation.y = Math.atan2(-x, -z);
  const update = (t: number): void => { dishPivot.rotation.y = t * 0.35; };
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
  return { group: g, update };
}
