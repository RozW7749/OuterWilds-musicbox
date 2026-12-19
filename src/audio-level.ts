/**
 * 音乐强度：从播放器的 <audio> 取一个 0..1 的"起伏"值，给篝火做呼吸用。
 * 取低频到中频的能量（鼓点和旋律主体），按近期峰值自适应归一——所以小声的歌也会有起伏，
 * 再叠一点"超出慢速均值"的瞬时量，让节拍有跳动感。第一次播放时才创建 AudioContext（需要用户手势）。
 */
export interface MusicLevel {
  sample: (playing: boolean, dt: number) => number | null;
  /** 短暂压低音乐（场景音效触发时）：depth 为压到的倍数，hold 秒后缓缓恢复 */
  duck: (depth?: number, hold?: number) => void;
}

export function createMusicLevel(el: HTMLAudioElement): MusicLevel {
  let ctx: AudioContext | null = null;
  let an: AnalyserNode | null = null;
  let data: Uint8Array<ArrayBuffer> | null = null;
  let failed = false;
  let gain: GainNode | null = null;
  let restore: ReturnType<typeof setTimeout> | null = null;
  let peak = 0.15; let slow = 0; let out = 0;
  const init = (): void => {
    try {
      ctx = new AudioContext();
      const src = ctx.createMediaElementSource(el);
      an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.55;
      gain = ctx.createGain();
      src.connect(an);
      an.connect(gain);
      gain.connect(ctx.destination);
      data = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
    } catch { failed = true; }
  };
  return {
    duck(depth = 0.5, hold = 0.45) {
      if (!ctx || !gain) return;
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setTargetAtTime(depth, ctx.currentTime, 0.03);
      if (restore) clearTimeout(restore);
      restore = setTimeout(() => { if (ctx && gain) gain.gain.setTargetAtTime(1, ctx.currentTime, 0.35); }, hold * 1000);
    },
    sample(playing, dt) {
      if (!playing || failed) { out += (0 - out) * Math.min(1, dt * 3); return playing || out > 0.02 ? out : null; }
      if (!an) init();
      if (!an || !data) return null;
      if (ctx && ctx.state === 'suspended') void ctx.resume();
      an.getByteFrequencyData(data);
      let bass = 0; let mid = 0;
      for (let i = 1; i <= 5; i++) bass += data[i];
      for (let i = 6; i <= 30; i++) mid += data[i];
      const e = (bass / 5 * 0.65 + mid / 25 * 0.35) / 255;
      peak = Math.max(e, peak * Math.exp(-dt * 0.12), 0.1);
      const n = e / peak;
      slow += (n - slow) * Math.min(1, dt * 0.9);
      const beat = Math.max(0, n - slow) * 2.2;
      const target = Math.min(1, 0.55 * n + 0.45 * beat);
      out += (target - out) * (target > out ? 1 - Math.exp(-dt * 16) : 1 - Math.exp(-dt * 5));
      return out;
    },
  };
}
