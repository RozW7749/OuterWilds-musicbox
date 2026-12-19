import * as THREE from 'three';

/**
 * 全息"正在播放"面板：从收音机顶上的发射器升起。画在 canvas 上，用加性混合 + 扫描线着色器显示成全息光影。
 * 布局（类似常规音乐软件）：左边封面，右边歌名 / 歌手 / 歌词 / 进度条 / 上一首·播放·下一首 / 音量。
 * 面板上的控件通过 uv → 画布坐标做命中测试，所以可以直接在场景里点。
 */
export interface HoloState {
  title: string;
  artist: string;
  playlist: string;
  /** 纯文本，或带 [mm:ss.xx] 时间戳的 LRC */
  lyrics?: string;
  coverUrl?: string;
  playing: boolean;
  loading: boolean;
  current: number;
  duration: number;
  volume: number;
}

export type HoloId = 'prev' | 'toggle' | 'next' | 'seek' | 'volume';
export interface HoloHit { id: HoloId; label: string; /** seek / volume 点中位置的 0..1 比例 */ value?: number }

const W = 1024;
const H = 512;
/**
 * 版式规范（画布 1024×512，8px 网格）：外框内边距 40；左栏 x40–360 放封面 + 歌单名；右栏 x400–984（584 宽）。
 * 字号层级：标题 52 / 歌手 28 / 当前歌词 30、其余 24 / 时间与说明 18–20 / 小标签 16（加宽字距）。
 * 颜色：主文字 TEXT，次要 CYAN，强调与交互态 AMBER；次要信息一律降透明度，不另起颜色。
 */
const COL = 400;
const COLW = 584;
const REGIONS: Array<{ id: HoloId; label: string; x: number; y: number; w: number; h: number }> = [
  { id: 'prev', label: '上一首', x: COL, y: 424, w: 80, h: 56 },
  { id: 'toggle', label: '播放 / 暂停', x: COL + 88, y: 424, w: 80, h: 56 },
  { id: 'next', label: '下一首', x: COL + 176, y: 424, w: 80, h: 56 },
  { id: 'seek', label: '进度', x: COL, y: 346, w: COLW, h: 40 },
  { id: 'volume', label: '音量', x: 776, y: 436, w: 208, h: 32 },
];

const CYAN = '#9fe8e0';
const AMBER = '#ffc878';
const TEXT = '#dcfff6';

interface LyricLine { t: number; text: string }
function parseLyrics(src: string | undefined): { timed: boolean; lines: LyricLine[] } {
  if (!src) return { timed: false, lines: [] };
  const lines: LyricLine[] = [];
  let timed = false;
  for (const raw of src.split(/\r?\n/)) {
    const m = /^\s*\[(\d+):(\d+(?:\.\d+)?)\](.*)$/.exec(raw);
    // 网易云等来源会把「作词/作曲」写成 JSON 行（{"t":0,"c":[...]}），不是歌词，直接丢掉
    if (/^s*{.*}s*$/.test(raw)) continue;
    if (m) { timed = true; lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3].trim() }); }
    else if (raw.trim()) lines.push({ t: -1, text: raw.trim() });
  }
  return { timed, lines };
}

const fmt = (s: number): string => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
};

/** 组原点放在发射器镜片上（锚点下方这么多）；面板中心相对原点的高度 */
export const HOLO_LENS_DROP = 0.286;
export const HOLO_PANEL_Y = 0.9 + HOLO_LENS_DROP;

export interface Hologram {
  group: THREE.Group;
  /** 命中测试用的面板网格 */
  panel: THREE.Mesh;
  setState: (s: HoloState) => void;
  /** uv 来自射线与 panel 的交点；未点中任何控件返回 null */
  hit: (uv: THREE.Vector2) => HoloHit | null;
  setHover: (id: HoloId | null) => void;
  update: (t: number) => void;
}

export function createHologram(): Hologram {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  let state: HoloState = { title: '—', artist: '', playlist: '', playing: false, loading: false, current: 0, duration: 0, volume: 0.8 };
  let lyrics = parseLyrics(undefined);
  let hover: HoloId | null = null;
  let dirty = true;
  let lastDraw = 0;
  let cover: HTMLImageElement | null = null;
  let coverFor = '';

  const fit = (text: string, maxW: number, size: number, weight = '600'): void => {
    let s = size;
    ctx.font = `${weight} ${s}px "Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif`;
    while (ctx.measureText(text).width > maxW && s > 24) { s -= 2; ctx.font = `${weight} ${s}px "Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif`; }
  };
  const brackets = (x: number, y: number, w: number, h: number, l = 22): void => {
    ctx.beginPath();
    for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      ctx.moveTo(cx + dx * l, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * l);
    }
    ctx.stroke();
  };

  const FONT = '"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif';
  const label = (text: string, x: number, y: number, align: CanvasTextAlign = 'left', alpha = 0.7): void => {
    ctx.save(); ctx.fillStyle = CYAN; ctx.globalAlpha = alpha; ctx.font = `600 16px ${FONT}`; ctx.textAlign = align;
    (ctx as unknown as { letterSpacing: string }).letterSpacing = '3px';
    ctx.fillText(text, x, y); ctx.restore();
  };
  const draw = (): void => {
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    // 面板底：极淡的青色填充 + 外框
    ctx.fillStyle = 'rgba(40,150,150,0.10)';
    ctx.fillRect(10, 10, W - 20, H - 20);
    ctx.strokeStyle = CYAN; ctx.globalAlpha = 0.55; ctx.lineWidth = 2;
    brackets(10, 10, W - 20, H - 20, 34);
    ctx.globalAlpha = 1;

    // ── 装饰：上下刻度尺、列分隔线、歌词区点阵、音频条 ──
    ctx.save();
    ctx.strokeStyle = CYAN; ctx.fillStyle = CYAN; ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    for (let x = 40; x <= 984; x += 16) {
      const long = (x - 40) % 64 === 0;
      ctx.moveTo(x, 22); ctx.lineTo(x, long ? 31 : 27);
      ctx.moveTo(x, 490); ctx.lineTo(x, long ? 481 : 485);
    }
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(380, 56); ctx.lineTo(380, 480); ctx.stroke();
    for (let y = 56; y <= 480; y += 53) { ctx.fillRect(377, y - 1, 6, 2); }
    ctx.globalAlpha = 0.16;
    for (let x = COL; x <= COL + COLW; x += 32) for (let y = 197; y <= 333; y += 34) ctx.fillRect(x - 1, y - 1, 2.5, 2.5);
    // 音频条：只用来装饰，高度随播放秒数起伏
    ctx.globalAlpha = state.playing ? 0.75 : 0.3;
    const sec = Math.floor(state.current);
    for (let i = 0; i < 12; i++) {
      const hgt = 4 + 14 * Math.abs(Math.sin(i * 1.7 + sec * (state.playing ? 2.1 : 0)));
      ctx.fillRect(COL + COLW - 12 * 6 - 4 + i * 6 - (state.loading ? 120 : 0), 52 - hgt, 3, hgt);
    }
    ctx.restore();

    // ── 左栏：封面 + 歌单 ──
    const cx = 40, cy = 56, cs = 320;
    if (cover && cover.complete && cover.naturalWidth) {
      ctx.drawImage(cover, cx, cy, cs, cs);
      ctx.fillStyle = 'rgba(0,70,80,0.28)'; ctx.fillRect(cx, cy, cs, cs);
    } else {
      ctx.strokeStyle = CYAN; ctx.globalAlpha = 0.6; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx + cs / 2, cy + cs / 2, 70, 0, 6.3); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx + cs / 2, cy + cs / 2, 130, 30, -0.35, 0, 6.3); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = AMBER; ctx.lineWidth = 3; brackets(cx - 6, cy - 6, cs + 12, cs + 12, 26);
    label('PLAYLIST · 歌单', cx, 426);
    ctx.fillStyle = AMBER; fit(state.playlist || '—', cs, 28, '600');
    ctx.fillText(state.playlist || '—', cx, 464);

    // ── 右栏：标题区 ──
    label('NOW PLAYING · 正在播放', COL, 52);
    if (state.loading) label('LOADING…', COL + COLW, 52, 'right', 1);
    ctx.fillStyle = TEXT;
    fit(state.title, COLW, 52, '700');
    ctx.fillText(state.title, COL, 118);
    ctx.fillStyle = CYAN;
    fit(state.artist || '—', COLW, 28, '500');
    ctx.fillText(state.artist || '—', COL, 160);
    ctx.strokeStyle = CYAN; ctx.globalAlpha = 0.35; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(COL, 184); ctx.lineTo(COL + COLW, 184); ctx.stroke();
    ctx.globalAlpha = 1;

    // ── 歌词区 y200–336：带时间戳则围绕当前句滚动；纯文本显示前 4 行；没有就标「纯音乐」 ──
    if (lyrics.lines.length === 0) {
      label('♪  纯音乐  ·  INSTRUMENTAL', COL, 270, 'left', 0.6);
    } else {
      let active = 0;
      if (lyrics.timed) for (let i = 0; i < lyrics.lines.length; i++) if (lyrics.lines[i].t <= state.current) active = i;
      const first = lyrics.timed ? Math.max(0, Math.min(active - 1, lyrics.lines.length - 4)) : 0;
      for (let k = 0; k < 4; k++) {
        const line = lyrics.lines[first + k];
        if (!line) break;
        const isActive = lyrics.timed && first + k === active;
        ctx.fillStyle = isActive ? AMBER : CYAN;
        ctx.globalAlpha = isActive ? 1 : 0.6;
        fit(line.text, COLW, isActive ? 30 : 24, isActive ? '600' : '400');
        ctx.fillText(line.text, COL, 220 + k * 36);
      }
      ctx.globalAlpha = 1;
    }

    // ── 进度条 y366，时间在条下 ──
    const frac = state.duration > 0 ? Math.min(1, state.current / state.duration) : 0;
    ctx.fillStyle = 'rgba(159,232,224,0.25)'; ctx.fillRect(COL, 363, COLW, 6);
    ctx.fillStyle = hover === 'seek' ? AMBER : CYAN; ctx.fillRect(COL, 363, COLW * frac, 6);
    ctx.beginPath(); ctx.arc(COL + COLW * frac, 366, hover === 'seek' ? 10 : 7, 0, 6.3); ctx.fillStyle = AMBER; ctx.fill();
    ctx.fillStyle = CYAN; ctx.globalAlpha = 0.8; ctx.font = `500 18px ${FONT}`;
    ctx.fillText(fmt(state.current), COL, 402);
    ctx.textAlign = 'right'; ctx.fillText(fmt(state.duration), COL + COLW, 402); ctx.textAlign = 'left';
    ctx.globalAlpha = 1;

    // ── 控制键 y424–480：上一首 / 播放·暂停 / 下一首，右侧音量 ──
    const btn = (id: HoloId, x: number, drawIcon: (c: number) => void): void => {
      const on = hover === id;
      ctx.strokeStyle = on ? AMBER : CYAN; ctx.fillStyle = on ? AMBER : CYAN;
      ctx.lineWidth = 2.5; ctx.globalAlpha = on ? 1 : 0.8;
      ctx.beginPath(); ctx.roundRect(x, 424, 80, 56, 12); ctx.stroke();
      drawIcon(x + 40);
      ctx.globalAlpha = 1;
    };
    btn('prev', COL, (c) => { ctx.fillRect(c - 14, 440, 4, 24); ctx.beginPath(); ctx.moveTo(c + 14, 440); ctx.lineTo(c - 8, 452); ctx.lineTo(c + 14, 464); ctx.fill(); });
    btn('toggle', COL + 88, (c) => {
      if (state.playing) { ctx.fillRect(c - 11, 440, 7, 24); ctx.fillRect(c + 4, 440, 7, 24); }
      else { ctx.beginPath(); ctx.moveTo(c - 9, 438); ctx.lineTo(c + 14, 452); ctx.lineTo(c - 9, 466); ctx.fill(); }
    });
    btn('next', COL + 176, (c) => { ctx.fillRect(c + 10, 440, 4, 24); ctx.beginPath(); ctx.moveTo(c - 14, 440); ctx.lineTo(c + 8, 452); ctx.lineTo(c - 14, 464); ctx.fill(); });

    // 喇叭图标紧贴音量条左端（与右侧音量条成组，和左边的播放键拉开距离）
    ctx.fillStyle = hover === 'volume' ? AMBER : CYAN; ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.moveTo(738, 446); ctx.lineTo(746, 446); ctx.lineTo(756, 438); ctx.lineTo(756, 466); ctx.lineTo(746, 458); ctx.lineTo(738, 458); ctx.closePath(); ctx.fill();
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(756, 452, 8, -0.9, 0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(756, 452, 15, -0.9, 0.9); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(159,232,224,0.25)'; ctx.fillRect(776, 449, 208, 6);
    ctx.fillStyle = hover === 'volume' ? AMBER : CYAN; ctx.fillRect(776, 449, 208 * state.volume, 6);
    ctx.fillStyle = AMBER; ctx.beginPath(); ctx.arc(776 + 208 * state.volume, 452, hover === 'volume' ? 9 : 6, 0, 6.3); ctx.fill();
    tex.needsUpdate = true;
  };

  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 1.1),
    new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uTime: { value: 0 }, uOpacity: { value: 0.95 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform float uTime, uOpacity; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(map, vUv);
          float scan = 0.86 + 0.14 * sin(vUv.y * 620.0 - uTime * 2.0);
          float band = exp(-pow((fract(uTime * 0.14) - vUv.y) * 16.0, 2.0)) * 0.28;
          float flick = 0.95 + 0.05 * sin(uTime * 13.0) * sin(uTime * 5.3);
          float edge = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
          gl_FragColor = vec4(c.rgb * (scan + band) * flick * uOpacity * edge, c.a * uOpacity * edge);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }),
  );
  panel.position.y = HOLO_PANEL_Y;
  panel.renderOrder = 10;

  // 发射器镜片到面板底边之间的光束：一个开口的锥筒，根部收在镜片上（镜片在锚点下方 0.286），向上渐隐
  const bc = document.createElement('canvas');
  bc.width = 4; bc.height = 128;
  const bx = bc.getContext('2d')!;
  const bg = bx.createLinearGradient(0, 128, 0, 0);
  bg.addColorStop(0, 'rgba(150,240,225,0.55)');
  bg.addColorStop(0.3, 'rgba(127,224,208,0.16)');
  bg.addColorStop(1, 'rgba(127,224,208,0.03)');
  bx.fillStyle = bg; bx.fillRect(0, 0, 4, 128);
  const beamTex = new THREE.CanvasTexture(bc);
  const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  // 投影光幕：根部是镜片上的小圆，向上展开成与面板下沿等宽的扁椭圆，光从点光源「投」出平面屏幕
  const BEAM_H = HOLO_PANEL_Y - 0.55; // 面板下沿
  const SEG = 40;
  const pos: number[] = []; const uvs: number[] = []; const idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    pos.push(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1, Math.cos(a) * 0.62, BEAM_H, Math.sin(a) * 0.03);
    uvs.push(i / SEG, 0, i / SEG, 1);
    if (i < SEG) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const beamGeo = new THREE.BufferGeometry();
  beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  beamGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  beamGeo.setIndex(idx);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.raycast = () => undefined;
  beam.renderOrder = 9;
  group.add(beam);
  // 镜片上的一圈亮环，把光束根部「钉」在发射器上
  const foot = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.12, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#8ff0e0', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  foot.position.y = 0.004;
  foot.raycast = () => undefined;
  group.add(foot);
  group.add(panel);

  const setState = (s: HoloState): void => {
    const lyricsChanged = s.lyrics !== state.lyrics;
    const changed = s.title !== state.title || s.artist !== state.artist || s.playlist !== state.playlist || s.playing !== state.playing
      || s.loading !== state.loading || Math.floor(s.current) !== Math.floor(state.current) || s.duration !== state.duration
      || Math.abs(s.volume - state.volume) > 0.005 || lyricsChanged || s.coverUrl !== state.coverUrl;
    if (s.coverUrl !== coverFor) {
      coverFor = s.coverUrl ?? '';
      cover = null;
      if (s.coverUrl) {
        const img = new Image();
        img.onload = () => { if (coverFor === s.coverUrl) { cover = img; dirty = true; } };
        img.src = s.coverUrl;
      }
    }
    if (lyricsChanged) lyrics = parseLyrics(s.lyrics);
    state = s;
    if (changed) dirty = true;
  };

  const hit = (uv: THREE.Vector2): HoloHit | null => {
    const px = uv.x * W;
    const py = (1 - uv.y) * H;
    for (const r of REGIONS) {
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        const value = r.id === 'seek' || r.id === 'volume' ? THREE.MathUtils.clamp((px - r.x) / r.w, 0, 1) : undefined;
        return { id: r.id, label: r.label, value };
      }
    }
    return null;
  };

  const setHover = (id: HoloId | null): void => { if (id !== hover) { hover = id; dirty = true; } };

  const update = (t: number): void => {
    (panel.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    const now = performance.now();
    if (dirty && now - lastDraw > 80) { draw(); dirty = false; lastDraw = now; }
  };
  draw();
  return { group, panel, setState, hit, setHover, update };
}
