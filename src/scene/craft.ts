import * as THREE from 'three';
import { mulberry32, smoothstep } from './noise';

/**
 * 手作材质库：给近景道具（人物、树桩、箱子、喇叭、纸、帆布…）用的程序贴图。
 * 约定与 textures.ts 一致——贴图画成中灰（亮度 0.45–0.75），实际色调由材质 color 相乘，
 * 这样调色板仍然统一管控；需要凹凸的贴图同时提供 bump 版本（不带 sRGB）。
 */

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const grey = (v: number, a = 1): string => {
  const n = Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgba(${n},${n},${n},${a})`;
};

/** 同一张图 → 凹凸贴图（线性色彩空间）。 */
export function bumpOf(c: HTMLCanvasElement): THREE.CanvasTexture {
  return toTexture(c, { srgb: false });
}

export interface Surface {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

function surface(c: HTMLCanvasElement, repeat = true): Surface {
  return { map: toTexture(c, { repeat }), bump: toTexture(c, { repeat, srgb: false }) };
}

/** 树皮：竖向裂纹 + 两侧亮脊 + 地衣斑；左右无缝。 */
export function makeBark(seed: number): Surface {
  const W = 256;
  const H = 512;
  const [c, ctx] = canvas2d(W, H);
  const rand = mulberry32(seed * 131 + 7);
  ctx.fillStyle = grey(0.58);
  ctx.fillRect(0, 0, W, H);
  // 低频明暗
  for (let i = 0; i < 18; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 70 + rand() * 50);
    g.addColorStop(0, grey(rand() > 0.5 ? 0.8 : 0.35, 0.18));
    g.addColorStop(1, grey(0.5, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  const crack = (x0: number, y0: number, len: number, wd: number): void => {
    for (const dx of [-W, 0, W]) {
      ctx.beginPath();
      let x = x0 + dx;
      let y = y0;
      ctx.moveTo(x, y);
      for (let s = 0; s < 8; s++) { x += (rand() - 0.5) * 6; y += len / 8; ctx.lineTo(x, y); }
      ctx.strokeStyle = `rgba(0,0,0,${0.35 + rand() * 0.25})`;
      ctx.lineWidth = wd;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.translate(wd + 1, 0); ctx.stroke(); ctx.translate(-(wd + 1), 0);
    }
  };
  for (let i = 0; i < 70; i++) crack(rand() * W, rand() * H, 80 + rand() * 220, 3 + rand() * 6);
  for (let i = 0; i < 10; i++) {
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    const y = rand() * H;
    const x = rand() * W;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20 + rand() * 40, y + (rand() - 0.5) * 6); ctx.stroke();
  }
  for (let i = 0; i < 25; i++) {
    ctx.fillStyle = 'rgba(160,170,120,0.12)';
    ctx.beginPath(); ctx.arc(rand() * W, rand() * H, 4 + rand() * 6, 0, 6.3); ctx.fill();
  }
  return surface(c);
}

/** 木板：沿木纹方向的细线、节疤、板缝、钉头。vertical=true 时木纹竖向。 */
export function makeWoodPlank(seed: number, opts: { planks?: number; vertical?: boolean } = {}): Surface {
  const planks = opts.planks ?? 4;
  const S = 256;
  const [c, ctx] = canvas2d(S, S);
  const rand = mulberry32(seed * 977 + 3);
  const pw = S / planks;
  for (let p = 0; p < planks; p++) {
    const base = 0.5 + rand() * 0.2;
    ctx.fillStyle = grey(base);
    ctx.fillRect(p * pw, 0, pw, S);
    for (let i = 0; i < 40 / planks + 6; i++) {
      const x0 = p * pw + rand() * pw;
      const ph = rand() * 6;
      ctx.strokeStyle = `rgba(0,0,0,${0.12 + rand() * 0.13})`;
      ctx.lineWidth = 1 + rand();
      ctx.beginPath();
      for (let y = 0; y <= S; y += 16) {
        const x = x0 + Math.sin(y * 0.03 + ph) * 2.4;
        if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    if (rand() > 0.35) {
      const kx = p * pw + pw * (0.3 + rand() * 0.4);
      const ky = rand() * S;
      const g = ctx.createRadialGradient(kx, ky, 1, kx, ky, 11);
      g.addColorStop(0, grey(0.2, 0.8));
      g.addColorStop(0.55, grey(0.3, 0.55));
      g.addColorStop(1, grey(0.5, 0));
      ctx.fillStyle = g;
      ctx.save(); ctx.translate(kx, ky); ctx.scale(0.55, 1.3); ctx.translate(-kx, -ky);
      ctx.beginPath(); ctx.arc(kx, ky, 11, 0, 6.3); ctx.fill(); ctx.restore();
    }
    if (p > 0) { ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(p * pw - 1.5, 0, 3, S); }
    for (const y of [10, S - 10]) {
      ctx.fillStyle = '#1e1e22';
      ctx.beginPath(); ctx.arc(p * pw + pw / 2, y, 2.5, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fillRect(p * pw + pw / 2 - 1, y - 1.5, 1.2, 1.2);
    }
  }
  if (!opts.vertical) {
    // 横向木纹：把画布旋转 90°
    const [c2, ctx2] = canvas2d(S, S);
    ctx2.translate(S / 2, S / 2); ctx2.rotate(Math.PI / 2); ctx2.drawImage(c, -S / 2, -S / 2);
    return surface(c2);
  }
  return surface(c);
}

/** 织物：经纬线 + 低频污斑。 */
export function makeFabric(seed: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas2d(S, S);
  const rand = mulberry32(seed * 53 + 11);
  ctx.fillStyle = grey(0.62);
  ctx.fillRect(0, 0, S, S);
  for (let p = 0; p < S; p += 4) {
    ctx.fillStyle = `rgba(0,0,0,${rand() < 0.12 ? 0.14 : 0.06})`;
    ctx.fillRect(0, p, S, 1);
    ctx.fillRect(p, 0, 1, S);
  }
  for (let i = 0; i < 6; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 60 + rand() * 40);
    g.addColorStop(0, `rgba(0,0,0,${0.04 + rand() * 0.03})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  return toTexture(c);
}

/**
 * 黄铜（给旋转体）：u=环向，横向渐变里有两条窄高光带，再叠几块铜绿；
 * 用作 map 与 emissiveMap，在没有镜面反射的 Lambert 下模拟金属光泽。
 */
export function makeBrass(): THREE.CanvasTexture {
  const W = 256;
  const H = 64;
  const [c, ctx] = canvas2d(W, H);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  const stops: Array<[number, string]> = [
    [0, '#4a3818'], [0.06, '#8a6a30'], [0.12, '#d8b866'], [0.2, '#7a5a28'], [0.34, '#3a2a12'],
    [0.5, '#a8863c'], [0.62, '#f0d79a'], [0.7, '#5a4220'], [1, '#4a3818'],
  ];
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const rand = mulberry32(404);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = 'rgba(79,107,90,0.25)';
    ctx.beginPath(); ctx.arc(rand() * W, rand() * H * 0.3, 6 + rand() * 8, 0, 6.3); ctx.fill();
  }
  return toTexture(c);
}

/** 旧纸：暗角、横格、边距线、中缝阴影、咖啡渍、角落涂鸦。不含文字。 */
export function makePaper(seed: number): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const [c, ctx] = canvas2d(W, H);
  const rand = mulberry32(seed * 17 + 5);
  const g = ctx.createRadialGradient(W * 0.55, H / 2, 20, W * 0.55, H / 2, W * 0.8);
  g.addColorStop(0, '#b6a982');
  g.addColorStop(1, '#8c7e5c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(110,95,70,0.30)';
  ctx.lineWidth = 1;
  for (let y = 34; y < H; y += 26) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(138,74,58,0.40)';
  ctx.beginPath(); ctx.moveTo(40, 0); ctx.lineTo(40, H); ctx.moveTo(W / 2 + 40, 0); ctx.lineTo(W / 2 + 40, H); ctx.stroke();
  const s = ctx.createLinearGradient(W / 2 - 40, 0, W / 2 + 40, 0);
  s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(0.5, 'rgba(0,0,0,0.35)'); s.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = s;
  ctx.fillRect(W / 2 - 40, 0, 80, H);
  ctx.strokeStyle = 'rgba(90,60,30,0.14)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(W * 0.78, H * 0.3, 38, 0, 6.3); ctx.stroke();
  ctx.strokeStyle = 'rgba(59,47,34,0.55)';
  ctx.lineWidth = 1.5;
  // 小行星（带环）、星星、箭头
  ctx.beginPath(); ctx.arc(W * 0.86, H * 0.84, 9, 0, 6.3); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(W * 0.86, H * 0.84, 18, 5, -0.3, 0, 6.3); ctx.stroke();
  for (const [x, y] of [[W * 0.7, H * 0.86], [W * 0.93, H * 0.7]]) {
    ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(W * 0.6, H * 0.9); ctx.lineTo(W * 0.66, H * 0.86); ctx.lineTo(W * 0.64, H * 0.93); ctx.stroke();
  ctx.strokeStyle = 'rgba(150,120,60,0.25)';
  ctx.lineWidth = 12;
  ctx.strokeRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(90,70,40,${0.03 + rand() * 0.05})`;
    ctx.beginPath(); ctx.arc(rand() * W, rand() * H, 1 + rand() * 3, 0, 6.3); ctx.fill();
  }
  return toTexture(c, { repeat: false });
}

/** 缝线：沿矩形四边画虚线。 */
function stitchRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col: string): void {
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
  ctx.restore();
}

/** 绗缝宇航服：填充格 + 缝线 + 补丁 + 污渍 + 反光带 + 任务贴章。 */
export function makeSuit(): Surface {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const rand = mulberry32(2026);
  ctx.fillStyle = '#b8b8a0';
  ctx.fillRect(0, 0, S, S);
  for (let p = 0; p < S; p += 4) {
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, p, S, 1);
    ctx.fillRect(p, 0, 1, S);
  }
  // 绗缝格
  for (let y = 0; y < S; y += 56) {
    for (let x = (y / 56) % 2 ? -50 : 0; x < S; x += 100) {
      const g = ctx.createLinearGradient(0, y, 0, y + 48);
      g.addColorStop(0, 'rgba(255,255,255,0.12)');
      g.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x + 4, y + 4, 92, 48, 14);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, y + 52, S, 3);
    ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(230,220,180,0.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, y + 49.5); ctx.lineTo(S, y + 49.5); ctx.moveTo(0, y + 58.5); ctx.lineTo(S, y + 58.5); ctx.stroke(); ctx.restore();
  }
  // 补丁
  for (const [x, y] of [[40, 90], [330, 200], [170, 380], [420, 440]]) {
    ctx.fillStyle = 'rgba(60,45,30,0.55)';
    ctx.fillRect(x, y, 56, 44);
    stitchRect(ctx, x, y, 56, 44, 'rgba(230,220,180,0.5)');
  }
  // 底部污渍
  const dirt = ctx.createLinearGradient(0, S * 0.75, 0, S);
  dirt.addColorStop(0, 'rgba(40,25,10,0)');
  dirt.addColorStop(1, 'rgba(40,25,10,0.45)');
  ctx.fillStyle = dirt;
  ctx.fillRect(0, S * 0.75, S, S * 0.25);
  for (let i = 0; i < 14; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 20 + rand() * 30);
    g.addColorStop(0, `rgba(40,25,10,${0.06 + rand() * 0.06})`);
    g.addColorStop(1, 'rgba(40,25,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  // 反光带
  ctx.fillStyle = 'rgba(230,220,170,0.55)';
  ctx.fillRect(0, S * 0.62, S, 14);
  // 任务贴章 + 名牌
  ctx.fillStyle = '#8a4a2a';
  ctx.beginPath(); ctx.arc(110, 250, 24, 0, 6.3); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = 'rgba(240,230,200,0.9)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(110, 250, 7, 0, 6.3); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(110, 250, 15, 4, -0.4, 0, 6.3); ctx.stroke();
  ctx.fillStyle = '#d8cfae';
  ctx.fillRect(150, 242, 60, 16);
  ctx.strokeStyle = 'rgba(40,30,20,0.7)'; ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(154 + i * 9, 246); ctx.lineTo(154 + i * 9 + 5, 254); ctx.stroke(); }
  return surface(c);
}

/** 面罩玻璃：深蓝底 + 冷色天空反射 + 暖色火焰反射——两种反射同时存在才读作"玻璃"。 */
export function makeVisor(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas2d(S, S);
  const g = ctx.createRadialGradient(S * 0.5, S * 0.35, 4, S * 0.5, S * 0.35, S * 0.75);
  g.addColorStop(0, '#1b2c42'); g.addColorStop(0.5, '#0a131f'); g.addColorStop(1, '#05090f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const rand = mulberry32(88);
  ctx.save();
  ctx.filter = 'blur(4px)';
  ctx.translate(S * 0.3, S * 0.25); ctx.rotate(-0.5);
  ctx.fillStyle = 'rgba(190,215,255,0.38)';
  ctx.beginPath(); ctx.ellipse(0, 0, S * 0.22, S * 0.09, 0, 0, 6.3); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 12; i++) ctx.fillRect(S * (0.1 + rand() * 0.5), S * (0.08 + rand() * 0.4), 1.5, 1.5);
  ctx.save();
  ctx.filter = 'blur(6px)';
  const f = ctx.createLinearGradient(S * 0.5, S * 0.8, S * 0.85, S * 0.65);
  f.addColorStop(0, 'rgba(255,190,100,0.9)'); f.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = f;
  ctx.beginPath(); ctx.ellipse(S * 0.66, S * 0.72, S * 0.2, S * 0.1, -0.3, 0, 6.3); ctx.fill();
  ctx.fillStyle = 'rgba(255,236,170,0.9)';
  ctx.beginPath(); ctx.arc(S * 0.66, S * 0.72, S * 0.045, 0, 6.3); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 12;
  ctx.strokeRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(127,184,200,0.5)';
  for (let i = 0; i < 3; i++) ctx.fillRect(S * (0.42 + i * 0.08), S * 0.9, 4, 3);
  return toTexture(c, { repeat: false });
}

/** 胸前仪表板：三个表盘、两盏指示灯、一排拨钮。 */
export function makeGauge(): THREE.CanvasTexture {
  const [c, ctx] = canvas2d(128, 96);
  ctx.fillStyle = '#2a2a22';
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = '#8a7a58'; ctx.lineWidth = 2;
  [24, 64, 104].forEach((x, i) => {
    ctx.beginPath(); ctx.arc(x, 30, 14, 0, 6.3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, 30); ctx.lineTo(x + Math.cos(i * 1.3 - 1) * 11, 30 + Math.sin(i * 1.3 - 1) * 11); ctx.stroke();
  });
  ctx.fillStyle = '#ffb866'; ctx.beginPath(); ctx.arc(26, 62, 5, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#7fb8c8'; ctx.beginPath(); ctx.arc(102, 62, 5, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#6a6048';
  for (let i = 0; i < 5; i++) ctx.fillRect(24 + i * 18, 78, 8, 10);
  return toTexture(c, { repeat: false });
}

/** 格纹毯子。 */
export function makeBlanket(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = canvas2d(S, S);
  ctx.fillStyle = '#6a4a3a'; ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(79,90,72,0.8)';
  for (let i = 0; i < S; i += 36) { ctx.fillRect(i, 0, 18, S); }
  ctx.fillStyle = 'rgba(79,90,72,0.8)';
  for (let i = 0; i < S; i += 36) { ctx.fillRect(0, i, S, 18); }
  ctx.fillStyle = 'rgba(201,180,138,0.7)';
  ctx.fillRect(0, 12, S, 3); ctx.fillRect(12, 0, 3, S);
  return toTexture(c);
}

/** 唱片封套：5 种图案循环。 */
export function makeSleeve(i: number): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = canvas2d(S, S);
  const hues = [38, 150, 200, 20, 270, 90];
  const hue = hues[i % hues.length];
  const base = `hsl(${hue},28%,38%)`;
  const light = `hsl(${hue},30%,62%)`;
  const dark = `hsl(${hue},25%,22%)`;
  const grad = ctx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, light); grad.addColorStop(1, base);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, S, S);
  switch (i % 5) {
    case 0: ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(S / 2, S * 0.5, 30, 0, 6.3); ctx.fill(); break;
    case 1: for (let k = 0; k < 3; k++) { ctx.fillStyle = k % 2 ? light : dark; ctx.fillRect(0, 24 + k * 30, S, 20); } break;
    case 2: ctx.fillStyle = dark; ctx.beginPath(); ctx.moveTo(S / 2, 24); ctx.lineTo(S - 28, S - 34); ctx.lineTo(28, S - 34); ctx.fill();
      ctx.fillStyle = light; ctx.beginPath(); ctx.arc(S * 0.75, 30, 9, 0, 6.3); ctx.fill(); break;
    case 3: ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(S / 2, S / 2, 22, 0, 6.3); ctx.fill();
      ctx.strokeStyle = light; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(S / 2, S / 2, 40, 10, -0.4, 0, 6.3); ctx.stroke(); break;
    default: ctx.fillStyle = dark; for (let x = 20; x < S; x += 22) for (let y = 20; y < S; y += 22) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 6.3); ctx.fill(); }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 12; ctx.strokeRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.arc(S / 2, S * 0.62, 40, 0, 6.3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (const [x, y, dx, dy] of [[0, 0, 1, 1], [S, 0, -1, 1], [0, S, 1, -1], [S, S, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * 8, y); ctx.lineTo(x, y + dy * 8); ctx.fill();
  }
  return toTexture(c, { repeat: false });
}

/** 木柴裂缝自发光：黑底 + 橙色细裂（配合 emissiveMap，随火光闪烁）。 */
export function makeEmberCracks(): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const [c, ctx] = canvas2d(W, H);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const rand = mulberry32(777);
  ctx.strokeStyle = '#d4601c';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    let x = rand() * W;
    let y = rand() * H;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) { x += (rand() - 0.5) * 8; y += 10 + rand() * 18; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return toTexture(c);
}

/** 烘焙环境光遮蔽：给顶点色写入"越靠近地面越暗"。几何体需已有 color 属性，否则先创建为白色。 */
export function bakeAO(geo: THREE.BufferGeometry, groundY = 0, strength = 0.45): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  let col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) {
    col = new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
    geo.setAttribute('color', col);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let k = 1 - strength * (1 - smoothstep(groundY, groundY + 0.25, pos.getY(i)));
    if (nrm.getY(i) < -0.5) k *= 0.85;
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  col.needsUpdate = true;
}
