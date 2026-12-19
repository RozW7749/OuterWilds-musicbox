/**
 * 场景音效：全部用 Web Audio 现场合成，不带任何素材文件。
 * 第一次交互（点击 / 按键）时才创建 AudioContext，所以不会被浏览器的自动播放策略拦下。
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

function ac(): AudioContext | null {
  if (!ctx) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { return null; }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 带包络的音高：从 f0 滑到 f1，attack/decay 指数衰减。 */
function tone(type: OscillatorType, f0: number, f1: number, t0: number, dur: number, gain: number, attack = 0.005, dest?: AudioNode): void {
  const c = ac(); if (!c || !master) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  const t = c.currentTime + t0;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest ?? master);
  o.start(t); o.stop(t + dur + 0.05);
}

/** 过滤后的噪声爆发：口感、碎裂、风声都靠它。 */
function noise(filter: BiquadFilterType, f0: number, f1: number, q: number, t0: number, dur: number, gain: number, attack = 0.003, dest?: AudioNode): void {
  const c = ac(); if (!c || !master || !noiseBuf) return;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const fl = c.createBiquadFilter();
  fl.type = filter; fl.Q.value = q;
  const g = c.createGain();
  const t = c.currentTime + t0;
  fl.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(dest ?? master);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
}

/** 五声音阶（C 大调五声）：点蘑菇时按序弹出，怎么点都好听。 */
const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

/** 环境声：很轻的风、远处的蟋蟀、篝火的噼啪。第一次交互后开始，按 M 开关。 */
let ambBus: GainNode | null = null;
let ambOn = false;
let fireLevel = 0;
export const ambience = {
  start(): void {
    if (ambBus) return;
    const c = ac(); if (!c || !master || !noiseBuf) return;
    ambBus = c.createGain();
    ambBus.gain.value = 0;
    ambBus.connect(master);
    ambBus.gain.setTargetAtTime(1, c.currentTime, 1.5);
    ambOn = true;
    // 风：带通噪声，中心频率和音量被两个慢 LFO 缓缓推拉
    const w = c.createBufferSource(); w.buffer = noiseBuf; w.loop = true;
    const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = 0.6;
    const wg = c.createGain(); wg.gain.value = 0.035;
    const l1 = c.createOscillator(); l1.frequency.value = 0.07; const l1g = c.createGain(); l1g.gain.value = 180; l1.connect(l1g); l1g.connect(wf.frequency);
    const l2 = c.createOscillator(); l2.frequency.value = 0.11; const l2g = c.createGain(); l2g.gain.value = 0.02; l2.connect(l2g); l2g.connect(wg.gain);
    w.connect(wf); wf.connect(wg); wg.connect(ambBus);
    w.start(); l1.start(); l2.start();
    const bus = ambBus;
    // 蟋蟀：隔几秒一串短促的高音颤鸣，两只音高略有不同
    const chirp = (base: number): void => {
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) { tone('sine', base, base * 1.01, i * 0.075, 0.045, 0.008, 0.004, bus); }
    };
    const loop = (base: number, lo: number, hi: number): void => {
      setTimeout(() => { if (ambOn) chirp(base); loop(base, lo, hi); }, (lo + Math.random() * (hi - lo)) * 1000);
    };
    loop(4300, 1.4, 4.2); loop(3900, 2.2, 6.5);
    // 篝火噼啪：随火势（添柴时更密）随机爆几下
    const crackle = (): void => {
      setTimeout(() => {
        if (ambOn && Math.random() < 0.45 + fireLevel * 0.5) {
          const k = 0.015 + Math.random() * 0.04;
          noise('highpass', 2200 + Math.random() * 3200, 1400, 0.8, 0, 0.02 + Math.random() * 0.03, k, 0.002, bus);
          if (Math.random() < 0.25) tone('sine', 160 + Math.random() * 80, 80, 0, 0.05, k * 0.8, 0.002, bus);
        }
        crackle();
      }, 90 + Math.random() * 260 * (1 - fireLevel * 0.6));
    };
    crackle();
  },
  /** 开 / 关环境声；返回切换后是否开着 */
  toggle(): boolean {
    const c = ac(); if (!c) return false;
    if (!ambBus) { this.start(); return true; }
    ambOn = !ambOn;
    ambBus.gain.setTargetAtTime(ambOn ? 1 : 0, c.currentTime, 0.4);
    return ambOn;
  },
  /** 火势（0..1，添柴后高）：噼啪更密 */
  setFire(v: number): void { fireLevel = Math.min(1, Math.max(0, v)); },
};

/** 场景音效触发时的回调（用来短暂压低音乐，让音效听得清） */
export const hooks: { onSfx: (() => void) | null } = { onSfx: null };

export type EatState = 'raw' | 'golden' | 'charred';

export interface Sizzle { set: (level: number) => void; stop: () => void }

export const sfx = {
  /** 添柴：木头落进火里 —— 一记闷响 + 一阵噼啪 + 火苗呼的一声 */
  log(): void {
    tone('sine', 140, 60, 0, 0.18, 0.4);
    noise('lowpass', 500, 200, 0.7, 0, 0.12, 0.35);
    for (let i = 0; i < 9; i++) noise('highpass', 2500 + Math.random() * 3000, 1500, 0.8, 0.1 + i * 0.07 + Math.random() * 0.05, 0.03, 0.08 + Math.random() * 0.1);
    noise('bandpass', 400, 1400, 0.6, 0.08, 0.6, 0.22, 0.12);
  },
  /** 蘑菇：第 n 个音阶音，带一点空灵的泛音 */
  chime(n: number): void {
    const f = PENTA[((n % PENTA.length) + PENTA.length) % PENTA.length];
    tone('sine', f, f, 0, 1.4, 0.18, 0.004);
    tone('sine', f * 2, f * 2, 0, 0.7, 0.05, 0.004);
    tone('triangle', f * 3.01, f * 3.01, 0, 0.35, 0.02, 0.004);
  },
  /** 开关灯 / 开关：干脆的机械"嗒" */
  click(on: boolean): void {
    noise('bandpass', 2600, 2600, 3, 0, 0.025, 0.22);
    tone('square', on ? 900 : 600, on ? 1300 : 380, 0, 0.05, 0.05);
    if (on) tone('sine', 120, 120, 0.02, 0.5, 0.025); // 灯丝通电的低嗡
  },
  /** 信号灯：电子哔声（长短由调用者给） */
  beep(long: boolean): void {
    const d = long ? 0.36 : 0.12;
    tone('square', 760, 760, 0, d, 0.07, 0.004);
    tone('sine', 1520, 1520, 0, d, 0.04, 0.004);
  },
  /** 水塘：石子落水"扑通" + 一圈细碎水声 */
  splash(): void {
    tone('sine', 520, 110, 0, 0.22, 0.32);
    noise('bandpass', 1800, 700, 1.2, 0, 0.25, 0.18);
    tone('sine', 900, 400, 0.11, 0.12, 0.08);
    for (let i = 0; i < 4; i++) noise('highpass', 3500, 3500, 1, 0.12 + i * 0.09, 0.04, 0.05);
  },
  /** 笔记本标星：一声清亮的小铃 */
  star(on: boolean): void {
    if (on) { tone('sine', 1318, 1318, 0, 0.6, 0.1); tone('sine', 1975, 1975, 0.07, 0.8, 0.07); tone('sine', 2637, 2637, 0.14, 0.9, 0.04); }
    else { tone('sine', 880, 660, 0, 0.18, 0.07); }
  },
  /** 棉花糖遇火：连续的"滋滋"，level 越高越尖越脆；返回控制柄 */
  sizzle(): Sizzle {
    const c = ac();
    if (!c || !master || !noiseBuf) return { set: () => undefined, stop: () => undefined };
    const s = c.createBufferSource();
    s.buffer = noiseBuf; s.loop = true;
    const fl = c.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 3200; fl.Q.value = 0.9;
    const g = c.createGain(); g.gain.value = 0;
    s.connect(fl); fl.connect(g); g.connect(master);
    s.start();
    let pops: ReturnType<typeof setInterval> | null = null;
    let lv = 0;
    pops = setInterval(() => { if (lv > 0.05 && Math.random() < 0.3 + lv * 0.5) noise('highpass', 4000 + Math.random() * 3000, 3000, 1, 0, 0.02, 0.05 + lv * 0.12); }, 90);
    return {
      set(level: number): void {
        lv = level;
        const t = c.currentTime;
        g.gain.setTargetAtTime(0.02 + level * 0.07, t, 0.08);
        fl.frequency.setTargetAtTime(2600 + level * 3600, t, 0.1);
      },
      stop(): void {
        if (pops) clearInterval(pops);
        pops = null;
        const t = c.currentTime;
        g.gain.setTargetAtTime(0, t, 0.05);
        s.stop(t + 0.4);
      },
    };
  },
  /** 吃棉花糖：入口 → 咀嚼 → 收尾，三种烤制程度各一组 */
  eat(state: EatState): void {
    if (state === 'raw') {
      // 软、闷、黏：轻轻一口的"噗"，拉丝的"啵"，几下很轻的咀嚼，音调偏高偏暖
      noise('lowpass', 900, 500, 0.7, 0, 0.12, 0.22, 0.02);
      tone('sine', 240, 170, 0, 0.18, 0.2, 0.02);
      tone('sine', 560, 330, 0.2, 0.08, 0.1);
      [0.38, 0.56, 0.72].forEach((t, i) => noise('bandpass', 520 - i * 40, 400, 1, t, 0.11, 0.1));
      tone('sine', 520, 600, 0.85, 0.25, 0.04, 0.05);
    } else if (state === 'golden') {
      // 最好吃的一档：外脆内软——清脆的"咔"，"咕啾"，满足的上扬音，更满更脆的咀嚼
      noise('highpass', 3600, 3600, 0.8, 0, 0.045, 0.28);
      tone('sine', 420, 250, 0.04, 0.12, 0.2);
      tone('sine', 250, 430, 0.15, 0.12, 0.2);
      [0.34, 0.5, 0.64, 0.8].forEach((t, i) => noise('bandpass', 1800 + (i % 2) * 300, 1400, 2, t, 0.09, 0.14));
      tone('triangle', 392, 523, 0.5, 0.5, 0.09, 0.08);
      tone('triangle', 784, 1046, 0.62, 0.4, 0.03, 0.08);
    } else {
      // 焦炭：干脆的"咔嚓"碎裂，低沉带苦味的下行"呃…"，一声小小的咳嗽
      noise('highpass', 2500, 2500, 0.7, 0, 0.1, 0.38);
      [0.05, 0.1, 0.16].forEach((t) => noise('bandpass', 1200 + Math.random() * 600, 900, 3, t, 0.035, 0.2));
      const c = ac();
      if (c && master) {
        const o = c.createOscillator(); const lp = c.createBiquadFilter(); const g = c.createGain();
        o.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 600;
        const t = c.currentTime + 0.3;
        o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.5);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
        o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.6);
      }
      [0.85, 0.99].forEach((t) => { noise('bandpass', 700, 500, 1.5, t, 0.08, 0.14); tone('sine', 180, 120, t, 0.08, 0.06); });
    }
  },
  /** 落地的闷响（柴落地、弹跳） */
  thud(): void { tone('sine', 120, 55, 0, 0.14, 0.2); noise('lowpass', 700, 250, 0.8, 0, 0.08, 0.16); },
  /** 新棉花糖递到手里的小声响 */
  fresh(): void { tone('sine', 700, 900, 0, 0.1, 0.05); noise('lowpass', 900, 900, 0.7, 0, 0.06, 0.06); },
};

// 除了持续的滋滋声，每个一次性的场景音效触发时先通知一下（压低音乐）
for (const k of Object.keys(sfx) as Array<keyof typeof sfx>) {
  if (k === 'sizzle') continue;
  const fn = sfx[k] as (...a: never[]) => void;
  (sfx as Record<string, unknown>)[k] = (...a: never[]) => { hooks.onSfx?.(); fn.apply(sfx, a); };
}
