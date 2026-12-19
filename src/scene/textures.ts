import * as THREE from 'three';
import { mulberry32 } from './noise';

/**
 * 全部程序生成的"手绘质感"贴图。贴图画成偏亮的灰度，实际颜色由顶点色/实例色相乘，
 * 这样同一张贴图可以服务于不同色调的树和蕨类，整体色彩仍受调色板统一控制。
 */

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const gray = (v: number): string => {
  const n = Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgb(${n},${n},${n})`;
};

/** 下垂的针叶枝：中轴 + 两侧向上弯曲的小叶，越靠近尖端越短越亮。尖端在画布顶部。 */
export function makeFrondTexture(): THREE.CanvasTexture {
  const S = 256;
  const [canvas, ctx] = makeCanvas(S, S);
  const rand = mulberry32(501);
  ctx.lineCap = 'round';

  // 中轴
  ctx.strokeStyle = gray(0.45);
  ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2, S * 0.03); ctx.stroke();

  // 第一遍：粗而互相重叠的小叶，形成饱满的整体块面，只有最外缘留下扇贝形的缺口
  const N = 17;
  const leaflets: Array<{ x0: number; y0: number; cx: number; cy: number; x1: number; y1: number; tone: number }> = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const y = S * (0.97 - 0.9 * t);
    const len = S * 0.48 * (1 - t * 0.8) * (0.9 + rand() * 0.2);
    const lift = 0.5 + 0.5 * t; // 越靠尖端越向上
    for (const side of [-1, 1]) {
      const tone = 0.6 + 0.36 * t + (rand() - 0.5) * 0.1;
      leaflets.push({
        x0: S / 2, y0: y, cx: S / 2 + side * len * 0.55, cy: y - len * 0.02,
        x1: S / 2 + side * len, y1: y - len * (0.25 + 0.55 * lift), tone,
      });
    }
  }
  for (const l of leaflets) {
    const t = 1 - l.y0 / S;
    ctx.strokeStyle = gray(l.tone);
    ctx.lineWidth = 24 * (1 - t * 0.45);
    ctx.beginPath(); ctx.moveTo(l.x0, l.y0); ctx.quadraticCurveTo(l.cx, l.cy, l.x1, l.y1); ctx.stroke();
  }
  // 不再叠加叶脉细线：重复的弧线放大后会形成同心环（"指纹"），
  // 小叶之间的分层只靠每片小叶自己的明暗差。
  const tex = finish(canvas);
  tex.generateMipmaps = true;
  return tex;
}

/** 草簇：从底部中央向外放射的细长叶片，尖端偏亮。 */
export function makeGrassTexture(): THREE.CanvasTexture {
  const S = 128;
  const [canvas, ctx] = makeCanvas(S, S);
  const rand = mulberry32(502);
  for (let i = 0; i < 16; i++) {
    const baseX = S / 2 + (rand() - 0.5) * S * 0.28;
    const ang = (rand() - 0.5) * 1.0;
    const len = S * (0.55 + rand() * 0.4);
    const tipX = baseX + Math.sin(ang) * len;
    const tipY = S - Math.cos(ang) * len;
    const w = 3.2 + rand() * 3;
    const g = ctx.createLinearGradient(baseX, S, tipX, tipY);
    g.addColorStop(0, gray(0.5));
    g.addColorStop(1, gray(0.95));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(baseX - w, S);
    ctx.quadraticCurveTo(baseX + Math.sin(ang) * len * 0.3 - w * 0.5, S - len * 0.55, tipX, tipY);
    ctx.quadraticCurveTo(baseX + Math.sin(ang) * len * 0.3 + w * 0.5, S - len * 0.55, baseX + w, S);
    ctx.closePath();
    ctx.fill();
  }
  return finish(canvas);
}

/** 地面细节：可平铺的柔和斑块 + 针叶短划 + 零星小石子，叠在顶点色上形成泥土的手绘质感。 */
export function makeGroundDetailTexture(): THREE.CanvasTexture {
  const S = 512;
  const [canvas, ctx] = makeCanvas(S, S);
  const rand = mulberry32(503);
  ctx.fillStyle = gray(0.86);
  ctx.fillRect(0, 0, S, S);

  // 在 3x3 偏移处重复绘制，保证接缝无痕
  const wrapDraw = (x: number, y: number, r: number, draw: (x: number, y: number) => void): void => {
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = x + ox * S;
        const py = y + oy * S;
        if (px < -r || px > S + r || py < -r || py > S + r) continue;
        draw(px, py);
      }
    }
  };

  // 大斑块
  for (let i = 0; i < 70; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 30 + rand() * 80;
    const dark = rand() < 0.55;
    wrapDraw(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      const a = 0.08 + rand() * 0.1;
      g.addColorStop(0, dark ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  // 针叶/枯枝短划
  ctx.lineCap = 'round';
  for (let i = 0; i < 1100; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const a = rand() * Math.PI;
    const len = 5 + rand() * 12;
    const light = rand() < 0.4;
    ctx.strokeStyle = light ? `rgba(255,255,255,${0.1 + rand() * 0.12})` : `rgba(0,0,0,${0.14 + rand() * 0.18})`;
    ctx.lineWidth = 1 + rand() * 1.4;
    wrapDraw(x, y, len, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  // 小石子：暗色投影 + 亮色顶面
  for (let i = 0; i < 55; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 2 + rand() * 4;
    wrapDraw(x, y, r + 3, (px, py) => {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(px + 1.5, py + 1.5, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    });
  }
  return finish(canvas, true);
}

/** 黑胶唱片：同心的细密纹路，带一圈稍宽的曲间空白，中央留给标签。 */
export function makeVinylTexture(): THREE.CanvasTexture {
  const S = 512;
  const [canvas, ctx] = makeCanvas(S, S);
  const rand = mulberry32(504);
  ctx.fillStyle = '#17181d';
  ctx.fillRect(0, 0, S, S);
  const cx = S / 2;
  for (let r = 70; r < S / 2 - 6; r += 2.2) {
    const gap = (r > 150 && r < 156) || (r > 205 && r < 210);
    ctx.strokeStyle = gap ? 'rgba(0,0,0,0.5)' : `rgba(${70 + rand() * 40},${72 + rand() * 40},${82 + rand() * 40},${0.18 + rand() * 0.2})`;
    ctx.lineWidth = gap ? 3 : 1;
    ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2); ctx.stroke();
  }
  // 一道斜向反光，让唱片看起来有光泽而不是一块黑盘
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0.35, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.16)');
  g.addColorStop(0.65, 'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(canvas);
}

/** 树桩切面：同心年轮 + 中心的髓 + 几道放射状裂纹，木色深浅交替。 */
export function makeStumpTopTexture(): THREE.CanvasTexture {
  const S = 256;
  const [canvas, ctx] = makeCanvas(S, S);
  const rand = mulberry32(505);
  ctx.fillStyle = '#c9b08c';
  ctx.fillRect(0, 0, S, S);
  const c = S / 2;
  for (let r = 4; r < c; r += 3 + rand() * 3) {
    ctx.strokeStyle = `rgba(90,58,36,${0.25 + rand() * 0.35})`;
    ctx.lineWidth = 1 + rand() * 1.6;
    ctx.beginPath();
    ctx.ellipse(c + (rand() - 0.5) * 3, c + (rand() - 0.5) * 3, r, r * (0.94 + rand() * 0.1), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(50,30,18,0.55)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 4; i++) {
    const a = rand() * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(c + Math.cos(a) * c * (0.5 + rand() * 0.45), c + Math.sin(a) * c * (0.5 + rand() * 0.45)); ctx.stroke();
  }
  return finish(canvas);
}

/** 窗玻璃：中心暖亮、边缘渐暗，并带一道窗棂的暗影，比纯色块更像"屋里亮着灯"。 */
export function makeWindowGlowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [canvas, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S * 0.55, 6, S / 2, S / 2, S * 0.75);
  g.addColorStop(0, '#fff2c8');
  g.addColorStop(0.55, '#ffc070');
  g.addColorStop(1, '#a8602a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // 窗帘的垂直暗影
  const c1 = ctx.createLinearGradient(0, 0, S * 0.22, 0);
  c1.addColorStop(0, 'rgba(60,25,10,0.6)'); c1.addColorStop(1, 'rgba(60,25,10,0)');
  ctx.fillStyle = c1; ctx.fillRect(0, 0, S * 0.22, S);
  const c2 = ctx.createLinearGradient(S, 0, S * 0.78, 0);
  c2.addColorStop(0, 'rgba(60,25,10,0.6)'); c2.addColorStop(1, 'rgba(60,25,10,0)');
  ctx.fillStyle = c2; ctx.fillRect(S * 0.78, 0, S * 0.22, S);
  return finish(canvas);
}
