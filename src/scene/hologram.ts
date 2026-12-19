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
const REGIONS: Array<{ id: HoloId; label: string; x: number; y: number; w: number; h: number }> = [
  { id: 'prev', label: '上一首', x: 410, y: 450, w: 88, h: 56 },
  { id: 'toggle', label: '播放 / 暂停', x: 506, y: 450, w: 88, h: 56 },
  { id: 'next', label: '下一首', x: 602, y: 450, w: 88, h: 56 },
  { id: 'seek', label: '进度', x: 410, y: 392, w: 574, h: 36 },
  { id: 'volume', label: '音量', x: 760, y: 458, w: 224, h: 40 },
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
    if (m) { timed = true; lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3].trim() }); }
    else if (raw.trim()) lines.push({ t: -1, text: raw.trim() });
  }
  return { timed, lines };
}

const fmt = (s: number): string => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
};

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

  const draw = (): void => {
    ctx.clearRect(0, 0, W, H);
    // 面板底：极淡的青色填充 + 外框
    ctx.fillStyle = 'rgba(40,150,150,0.10)';
    ctx.fillRect(10, 10, W - 20, H - 20);
    ctx.strokeStyle = CYAN; ctx.globalAlpha = 0.55; ctx.lineWidth = 2;
    brackets(10, 10, W - 20, H - 20, 34);
    ctx.globalAlpha = 1;
    ctx.fillStyle = CYAN; ctx.globalAlpha = 0.7;
    ctx.font = '600 18px "Noto Sans SC",sans-serif';
    ctx.fillText('NOW PLAYING · 正在播放 · 再生中', 410, 44);
    ctx.globalAlpha = 1;

    // 封面
    const cx = 40, cy = 60, cs = 330;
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

    // 歌单 / 歌名 / 歌手
    ctx.fillStyle = AMBER;
    ctx.font = '600 22px "Noto Sans SC",sans-serif';
    ctx.fillText(`▸ ${state.playlist}`, 410, 84);
    ctx.fillStyle = TEXT;
    fit(state.title, 574, 52, '700');
    ctx.fillText(state.title, 410, 144);
    ctx.fillStyle = CYAN;
    fit(state.artist || '—', 574, 30, '500');
    ctx.fillText(state.artist || '—', 410, 186);
    ctx.strokeStyle = CYAN; ctx.globalAlpha = 0.35; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(410, 206); ctx.lineTo(984, 206); ctx.stroke();
    ctx.globalAlpha = 1;

    // 歌词：带时间戳则围绕当前句滚动；纯文本显示前 4 行；没有就标"纯音乐"
    ctx.textBaseline = 'alphabetic';
    if (lyrics.lines.length === 0) {
      ctx.fillStyle = CYAN; ctx.globalAlpha = 0.55; ctx.font = '500 26px "Noto Sans SC",sans-serif';
      ctx.fillText('♪  纯音乐  ·  INSTRUMENTAL', 410, 270);
      ctx.globalAlpha = 1;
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
        fit(line.text, 574, isActive ? 32 : 26, isActive ? '600' : '400');
        ctx.fillText(line.text, 410, 240 + k * 40);
      }
      ctx.globalAlpha = 1;
    }

    // 进度条
    const frac = state.duration > 0 ? Math.min(1, state.current / state.duration) : 0;
    ctx.fillStyle = 'rgba(159,232,224,0.25)'; ctx.fillRect(410, 406, 574, 7);
    ctx.fillStyle = hover === 'seek' ? AMBER : CYAN; ctx.fillRect(410, 406, 574 * frac, 7);
    ctx.beginPath(); ctx.arc(410 + 574 * frac, 409.5, hover === 'seek' ? 11 : 8, 0, 6.3); ctx.fillStyle = AMBER; ctx.fill();
    ctx.fillStyle = CYAN; ctx.font = '500 20px "Noto Sans SC",sans-serif';
    ctx.fillText(fmt(state.current), 410, 440);
    ctx.textAlign = 'right'; ctx.fillText(fmt(state.duration), 984, 440); ctx.textAlign = 'left';

    // 控制键：上一首 / 播放·暂停 / 下一首
    const btn = (id: HoloId, x: number, drawIcon: (c: number) => void): void => {
      const on = hover === id;
      ctx.strokeStyle = on ? AMBER : CYAN; ctx.fillStyle = on ? AMBER : CYAN;
      ctx.lineWidth = 2.5; ctx.globalAlpha = on ? 1 : 0.8;
      ctx.beginPath(); ctx.roundRect(x, 452, 84, 52, 12); ctx.stroke();
      drawIcon(x + 42);
      ctx.globalAlpha = 1;
    };
    btn('prev', 410, (c) => { ctx.fillRect(c - 14, 466, 4, 24); ctx.beginPath(); ctx.moveTo(c + 14, 466); ctx.lineTo(c - 8, 478); ctx.lineTo(c + 14, 490); ctx.fill(); });
    btn('toggle', 506, (c) => {
      if (state.playing) { ctx.fillRect(c - 11, 466, 7, 24); ctx.fillRect(c + 4, 466, 7, 24); }
      else { ctx.beginPath(); ctx.moveTo(c - 9, 464); ctx.lineTo(c + 14, 478); ctx.lineTo(c - 9, 492); ctx.fill(); }
    });
    btn('next', 602, (c) => { ctx.fillRect(c + 10, 466, 4, 24); ctx.beginPath(); ctx.moveTo(c - 14, 466); ctx.lineTo(c + 8, 478); ctx.lineTo(c - 14, 490); ctx.fill(); });
    if (state.loading) { ctx.fillStyle = AMBER; ctx.font = '500 18px "Noto Sans SC",sans-serif'; ctx.textAlign = 'right'; ctx.fillText('LOADING…', 984, 44); ctx.textAlign = 'left'; }

    // 音量
    ctx.fillStyle = CYAN; ctx.font = '500 18px "Noto Sans SC",sans-serif'; ctx.fillText('VOL', 706, 484);
    ctx.fillStyle = 'rgba(159,232,224,0.25)'; ctx.fillRect(760, 474, 224, 6);
    ctx.fillStyle = hover === 'volume' ? AMBER : CYAN; ctx.fillRect(760, 474, 224 * state.volume, 6);
    ctx.fillStyle = AMBER; ctx.beginPath(); ctx.arc(760 + 224 * state.volume, 477, hover === 'volume' ? 9 : 6, 0, 6.3); ctx.fill();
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
  panel.position.y = 0.9;
  panel.renderOrder = 10;

  // 发射器到面板之间的光束
  const bc = document.createElement('canvas');
  bc.width = 64; bc.height = 128;
  const bx = bc.getContext('2d')!;
  const bg = bx.createLinearGradient(0, 128, 0, 0);
  bg.addColorStop(0, 'rgba(127,224,208,0.35)');
  bg.addColorStop(1, 'rgba(127,224,208,0)');
  bx.fillStyle = bg; bx.fillRect(0, 0, 64, 128);
bx.globalCompositeOperation = 'destination-in';
const hg = bx.createLinearGradient(0, 0, 64, 0);
hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(0.5, 'rgba(0,0,0,1)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
bx.fillStyle = hg; bx.fillRect(0, 0, 64, 128);
  const beamTex = new THREE.CanvasTexture(bc);
  const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  for (const ry of [0, Math.PI / 2]) {
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.55), beamMat);
    beam.position.y = 0.2;
    beam.rotation.y = ry;
    beam.raycast = () => undefined;
    group.add(beam);
  }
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
