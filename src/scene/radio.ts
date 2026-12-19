import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from './noise';
import { groundHeight } from './terrain';
import { LANDMARKS } from './landmarks';
import { createStump, createRecordCrate, lit, shadowed } from './props';

/** 拼凑的钣金：几块不同色的补丁板、铆钉、划痕、一道警示胶带——"很先进，但修了又修"。 */
function makeScrapTexture(seed: number, w = 512, h = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rand = mulberry32(seed);
  ctx.fillStyle = '#8c8f8c';
  ctx.fillRect(0, 0, w, h);
  const plates = ['#6f8581', '#a2a39a', '#8a5a40', '#7a8466', '#5e6a72'];
  for (let i = 0; i < 6; i++) {
    const pw = 90 + rand() * 150;
    const ph = 60 + rand() * 100;
    const x = rand() * (w - pw);
    const y = rand() * (h - ph);
    ctx.fillStyle = plates[Math.floor(rand() * plates.length)];
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, pw, ph);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (const [rx, ry] of [[x + 7, y + 7], [x + pw - 7, y + 7], [x + 7, y + ph - 7], [x + pw - 7, y + ph - 7]]) {
      ctx.beginPath(); ctx.arc(rx, ry, 2.6, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(rx - 0.8, ry - 0.8, 1, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
    }
  }
  // 焊缝与划痕
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = `rgba(0,0,0,${0.08 + rand() * 0.15})`;
    ctx.lineWidth = 1;
    const x = rand() * w;
    const y = rand() * h;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rand() - 0.5) * 80, y + (rand() - 0.5) * 20); ctx.stroke();
  }
  // 锈渍与油污
  for (let i = 0; i < 10; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 30 + rand() * 40);
    g.addColorStop(0, `rgba(90,50,24,${0.18 + rand() * 0.15})`);
    g.addColorStop(1, 'rgba(90,50,24,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // 警示胶带（黄黑斜纹）
  ctx.save();
  ctx.beginPath(); ctx.rect(w * 0.62, h * 0.72, w * 0.34, 26); ctx.clip();
  ctx.fillStyle = '#c8a43a'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#26221c';
  for (let x = -40; x < w + 40; x += 28) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + 14, h); ctx.lineTo(x + 54, 0); ctx.lineTo(x + 40, 0); ctx.fill(); }
  ctx.restore();
  // 模板喷漆编号
  ctx.fillStyle = 'rgba(230,220,190,0.75)';
  ctx.font = 'bold 34px "Arial Narrow", sans-serif';
  ctx.fillText('RX-7', w * 0.06, h * 0.9);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Radio {
  group: THREE.Group;
  /** 全息面板的锚点（radio.group 局部坐标，发射器正上方） */
  anchor: THREE.Vector3;
  update: (t: number, playing: boolean) => void;
}

/**
 * 通讯收音机：星际拓荒式的"高科技 + 废土拼凑"。补丁钣金机身、挂着的电池、绑带固定的扬声舱、外露线缆，
 * 顶上是三爪发射器——全息的"正在播放"面板就从这里升起。播放时电平灯跳动、发射器发亮。
 */
export function createRadio(): Radio {
  const g = new THREE.Group();
  const topY = 0.5;
  g.add(createStump(0.55, 0.5, 3));

  const scrap = makeScrapTexture(77);
  const caseMat = lit('#c8c8c4', 0.13, { map: scrap });
  const darkMetal = lit('#2a2e30', 0.08);
  const rubber = lit('#17191a', 0.05);
  const strap = lit('#4a3a2c', 0.1);
  const glowTeal = new THREE.Color('#7fe0d0');
  const glowAmber = new THREE.Color('#ffb866');

  // 机身：下箱体 + 略歪的上盖（后来加装的）
  const lower = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.3, 0.62, 3, 0.04), caseMat);
  lower.position.y = topY + 0.05 + 0.15;
  const upper = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.14, 0.5, 3, 0.03), lit('#c8c8c4', 0.13, { map: makeScrapTexture(41) }));
  upper.position.set(0.02, topY + 0.35 + 0.07, -0.02);
  upper.rotation.y = 0.04;
  g.add(lower, upper);
  const midY = topY + 0.25;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.06, 8), darkMetal);
    foot.position.set(sx * 0.42, topY + 0.03, sz * 0.22);
    g.add(foot);
  }

  // 扬声舱：凸出的圆筒，中间是格栅，两道绑带箍着
  const podC = new THREE.Vector3(-0.3, midY + 0.01, 0.32);
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 24).rotateX(Math.PI / 2), darkMetal);
  pod.position.copy(podC);
  g.add(pod);
  const grille = new THREE.Mesh(new THREE.CircleGeometry(0.19, 28), lit('#0e1112', 0.05));
  grille.position.copy(podC); grille.position.z += 0.072;
  g.add(grille);
  for (const r of [0.06, 0.1, 0.14, 0.18]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 5, 30), lit('#6f7b7a', 0.2));
    ring.position.copy(podC); ring.position.z += 0.076;
    g.add(ring);
  }
  const cone = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), lit('#7fb8b0', 0.3));
  cone.scale.set(1, 1, 0.5);
  cone.position.copy(podC); cone.position.z += 0.08;
  g.add(cone);
  for (const dx of [-0.1, 0.1]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.5, 0.2), strap);
    band.position.set(podC.x + dx * 1.7, midY + 0.01, 0.28);
    band.rotation.z = 0.05;
    g.add(band);
  }

  // 右侧：电平灯条（8 格）+ 挂在侧面的电池
  const leds: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.012), new THREE.MeshBasicMaterial({ color: glowTeal.clone().multiplyScalar(0.2), fog: false }));
    m.position.set(0.0 + i * 0.058, midY + 0.07, 0.317);
    g.add(m);
    leds.push(m);
  }
  const battery = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.26, 0.2, 2, 0.02), lit('#58645f', 0.12, { map: makeScrapTexture(9, 128, 128) }));
  battery.position.set(0.6, midY - 0.03, 0.02);
  const cell = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.16), new THREE.MeshBasicMaterial({ color: glowTeal.clone().multiplyScalar(0.9), fog: false }));
  cell.position.set(0.7, midY - 0.03, 0.02);
  cell.rotation.y = Math.PI / 2;
  g.add(battery, cell);
  for (const y of [-0.08, 0.08]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.22), strap);
    b.position.set(0.6, midY - 0.03 + y, 0.02);
    g.add(b);
  }
  // 旋钮：两枚凸出的黄铜钮 + 一枚红色拨杆
  for (const [x, c] of [[0.1, '#b8934a'], [0.22, '#8a7a58']] as const) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.04, 14).rotateX(Math.PI / 2), lit(c, 0.25));
    k.position.set(x, midY - 0.06, 0.33);
    g.add(k);
  }
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.02), lit('#c8502e', 0.3));
  lever.position.set(0.36, midY - 0.04, 0.34);
  lever.rotation.z = -0.4;
  g.add(lever);

  // 顶部发射器：底座 + 发光环 + 三根向内收拢的支爪 + 中心透镜
  const emitY = topY + 0.35 + 0.14 + 0.03;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.06, 20), darkMetal);
  base.position.set(0.02, emitY, -0.02);
  const ringMat = new THREE.MeshBasicMaterial({ color: glowAmber.clone().multiplyScalar(0.6), fog: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 32).rotateX(Math.PI / 2), ringMat);
  ring.position.set(0.02, emitY + 0.035, -0.02);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.07, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: glowTeal.clone().multiplyScalar(0.7), fog: false }));
  lens.position.set(0.02, emitY + 0.034, -0.02);
  g.add(base, ring, lens);
  const tips: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const prong = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.26, 6), darkMetal);
    prong.position.set(0.02 + Math.cos(a) * 0.14, emitY + 0.15, -0.02 + Math.sin(a) * 0.14);
    prong.rotation.z = -Math.cos(a) * 0.35;
    prong.rotation.x = Math.sin(a) * 0.35;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ color: glowAmber.clone().multiplyScalar(1.1), fog: false }));
    tip.position.set(0.02 + Math.cos(a) * 0.09, emitY + 0.27, -0.02 + Math.sin(a) * 0.09);
    g.add(prong, tip);
    tips.push(tip);
  }

  // 天线：弯折的杆 + 一个小抛物面，朝向天空
  const antCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, topY + 0.42, -0.18), new THREE.Vector3(-0.46, topY + 0.7, -0.2),
    new THREE.Vector3(-0.38, topY + 0.92, -0.14), new THREE.Vector3(-0.3, topY + 1.02, -0.08),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(antCurve, 12, 0.012, 6), darkMetal));
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), lit('#a2a39a', 0.2, { side: THREE.DoubleSide }));
  dish.position.set(-0.3, topY + 1.03, -0.08);
  dish.rotation.set(-0.9, 0.5, 0.3);
  const feed = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: glowTeal.clone().multiplyScalar(1.2), fog: false }));
  feed.position.copy(dish.position).add(new THREE.Vector3(0.04, 0.07, 0.04));
  g.add(dish, feed);

  // 线缆：从侧面垂到树桩上、再滑下地面
  const cable = (pts: THREE.Vector3[], mat: THREE.Material, r = 0.012): void => { g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 6), mat)); };
  cable([new THREE.Vector3(0.7, midY - 0.1, 0.05), new THREE.Vector3(0.78, topY + 0.04, 0.2), new THREE.Vector3(0.62, topY + 0.015, 0.42), new THREE.Vector3(0.74, 0.12, 0.6), new THREE.Vector3(1.0, 0.02, 0.7)], rubber);
  cable([new THREE.Vector3(-0.53, midY - 0.1, 0.0), new THREE.Vector3(-0.66, topY + 0.03, -0.1), new THREE.Vector3(-0.7, 0.2, -0.3), new THREE.Vector3(-0.9, 0.02, -0.4)], lit('#1f4f4a', 0.1), 0.01);

  // 旁边的唱片箱
  const crate = createRecordCrate();
  crate.position.set(-1.15, 0, 0.5);
  g.add(crate);

  const x = LANDMARKS.gramophone.x;
  const z = LANDMARKS.gramophone.z;
  g.position.set(x, groundHeight(x, z), z);
  g.rotation.y = -0.3;
  g.scale.setScalar(1.25); // 比其它道具大一档：它是音乐的来源
  shadowed(g);

  // 背后的暖光晕
  const hc = document.createElement('canvas');
  hc.width = hc.height = 128;
  const hx = hc.getContext('2d')!;
  const hg = hx.createRadialGradient(64, 64, 4, 64, 64, 62);
  hg.addColorStop(0, 'rgba(255,190,110,0.5)');
  hg.addColorStop(1, 'rgba(255,190,110,0)');
  hx.fillStyle = hg; hx.fillRect(0, 0, 128, 128);
  const haloTex = new THREE.CanvasTexture(hc);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.2), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.12 }));
  halo.position.set(0, midY + 0.05, -0.4);
  halo.raycast = () => undefined;
  g.add(halo);

  let on = 0;
  const update = (t: number, playing: boolean): void => {
    on += ((playing ? 1 : 0) - on) * 0.06;
    const beat = 0.5 + 0.5 * Math.sin(t * 6.0);
    cone.scale.set(1 + 0.15 * on * beat, 1 + 0.15 * on * beat, 0.5 + 0.4 * on * beat);
    // 电平灯：播放时各格随伪随机节拍跳动，暂停时只剩最底一格微亮
    leds.forEach((m, i) => {
      const level = on * (0.5 + 0.5 * Math.sin(t * (3.1 + i * 0.37) + i * 1.7)) * (1 - i / 11);
      (m.material as THREE.MeshBasicMaterial).color.copy(i < 2 ? glowTeal : i < 6 ? glowAmber : new THREE.Color('#ff7a50')).multiplyScalar(0.12 + 0.95 * Math.max(level, i === 0 ? 0.1 : 0));
    });
    ringMat.color.copy(glowAmber).multiplyScalar(0.35 + 0.9 * on);
    tips.forEach((tp, i) => (tp.material as THREE.MeshBasicMaterial).color.copy(glowAmber).multiplyScalar(0.4 + 0.9 * on * (0.7 + 0.3 * Math.sin(t * 5 + i * 2))));
    (feed.material as THREE.MeshBasicMaterial).color.copy(glowTeal).multiplyScalar(0.5 + 0.8 * (0.5 + 0.5 * Math.sin(t * 2.2)));
    (halo.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.25 * on;
  };
  return { group: g, anchor: new THREE.Vector3(0.02, emitY + 0.32, -0.02), update };
}
