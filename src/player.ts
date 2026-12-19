import { assetUrl, DEFAULT_PLAYLIST, type Library, type Playlist, type Track } from './library';

export interface PlayerSnapshot {
  playlistIndex: number;
  trackIndex: number;
  playlist: Playlist;
  track: Track;
  playing: boolean;
  loading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  error: string | null;
}

type Listener = (s: PlayerSnapshot) => void;

/** 连续加载失败超过该数量就停止自动跳过，避免整个歌单都缺文件时死循环。 */
const MAX_SKIPS = 5;

export class Player {
  private readonly audio = new Audio();
  private readonly listeners = new Set<Listener>();
  private playlistIndex = 0;
  private trackIndex = 0;
  private playing = false;
  private loading = false;
  private error: string | null = null;
  private skips = 0;
  /** 用户是否处于"想听歌"的状态；仅在此状态下，某首加载失败才会自动跳到下一首。 */
  private wantPlay = false;
  /** 每次切歌自增；用来丢弃已过期的 play() 结果，防止快速连点导致状态错乱。 */
  private token = 0;
  /** 用户设定的音量；实际 audio.volume = userVolume × fadeK（淡入淡出时 fadeK 在 0..1 之间变化） */
  private userVolume = 0.45;
  private fadeK = 1;
  private fadeRaf = 0;
  /** 正在播放内置兜底曲目（不属于任何导入歌单） */
  private useDefault = false;
  /** 在此时间之前忽略 toggle：开场首次手势已经替用户启动了播放，随后到达的同一次点击不应再把它暂停 */
  private ignoreToggleUntil = 0;

  constructor(private readonly library: Library) {
    this.audio.preload = 'auto';
    this.audio.volume = this.userVolume; // 默认音量：温和，留出空间给场景里的音效

    const emit = () => this.emit();
    this.audio.addEventListener('timeupdate', emit);
    this.audio.addEventListener('durationchange', emit);
    this.audio.addEventListener('volumechange', emit);
    this.audio.addEventListener('waiting', () => { this.loading = true; this.emit(); });
    this.audio.addEventListener('canplay', () => { this.loading = false; this.emit(); });
    this.audio.addEventListener('playing', () => {
      this.playing = true; this.loading = false; this.error = null; this.skips = 0; this.emit();
    });
    this.audio.addEventListener('pause', () => {
      // 切歌时浏览器也会触发 pause；此时 this.playing 由 loadCurrent 管理
      if (!this.audio.ended) { this.playing = false; this.emit(); }
    });
    this.audio.addEventListener('ended', () => { void this.next(true); });
    this.audio.addEventListener('error', () => this.onAudioError());

    this.setupMediaSession();
    this.loadCurrent(false);
  }

  private get current(): Playlist {
    return this.useDefault || this.library.playlists.length === 0 ? DEFAULT_PLAYLIST : this.library.playlists[this.playlistIndex];
  }

  /** 进入页面时播放内置曲目；被浏览器拦下时保持待播状态，等首次手势再启动。 */
  startDefault(): void {
    this.useDefault = true;
    this.trackIndex = 0;
    this.loadCurrent(true);
  }
  get isDefault(): boolean { return this.useDefault; }
  /** 首次用户手势：若内置曲目因自动播放限制还没响，就让它响起来。 */
  gestureStart(guardMs: number): void {
    if (!this.useDefault || !this.audio.paused || !this.wantPlay) return;
    this.ignoreToggleUntil = performance.now() + guardMs;
    void this.play();
  }

  get snapshot(): PlayerSnapshot {
    const playlist = this.current;
    const track = playlist.tracks[this.trackIndex];
    const d = this.audio.duration;
    return {
      playlistIndex: this.playlistIndex,
      trackIndex: this.trackIndex,
      playlist,
      track,
      playing: this.playing,
      loading: this.loading,
      currentTime: this.audio.currentTime || 0,
      duration: Number.isFinite(d) ? d : 0,
      volume: this.userVolume,
      error: this.error,
    };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  /** 当前音频元素，P6 用于接入 Web Audio 分析器。 */
  get element(): HTMLAudioElement { return this.audio; }

  async toggle(): Promise<void> {
    if (performance.now() < this.ignoreToggleUntil) return;
    // 正在淡出（wantPlay 已为 false、音频还没真正暂停）时再点，等于「又想听了」：从当前音量淡回来
    if (!this.audio.paused && this.wantPlay) this.pause(); else await this.play();
  }

  async play(): Promise<void> {
    this.wantPlay = true;
    const my = this.token;
    try {
      if (this.audio.paused) this.setFade(0); // 从静音起步，再渐强
      await this.audio.play();
      this.fadeTo(1, 1400);
    } catch (e) {
      if (my !== this.token) return; // 已切歌，忽略旧结果
      if (e instanceof DOMException && e.name === 'AbortError') return;
      this.playing = false;
      this.error = e instanceof DOMException && e.name === 'NotAllowedError'
        ? (this.useDefault ? null : '浏览器阻止了自动播放，请点击播放按钮')
        : '播放失败';
      this.emit();
    }
  }

  pause(): void {
    this.wantPlay = false;
    if (this.audio.paused) return;
    // 先把界面状态切到「已暂停」，声音用 0.8 秒渐弱，淡完再真正暂停
    this.playing = false;
    this.emit();
    this.fadeTo(0, 800, () => { if (!this.wantPlay) { this.audio.pause(); this.setFade(1); } });
  }

  async next(auto = false): Promise<void> {
    if (!auto) this.skips = 0;
    const tracks = this.current.tracks;
    this.trackIndex = (this.trackIndex + 1) % tracks.length;
    this.loadCurrent(true);
  }

  async prev(): Promise<void> {
    // 播放超过 3 秒时，"上一首"先回到曲首，与常见播放器行为一致
    if (this.audio.currentTime > 3) { this.seek(0); return; }
    const tracks = this.current.tracks;
    this.trackIndex = (this.trackIndex - 1 + tracks.length) % tracks.length;
    this.loadCurrent(true);
  }

  selectPlaylist(index: number, autoplay = true): void {
    if (index < 0 || index >= this.library.playlists.length) return;
    this.useDefault = false;
    this.playlistIndex = index;
    this.trackIndex = 0;
    this.loadCurrent(autoplay);
  }

  selectTrack(index: number, autoplay = true): void {
    const tracks = this.current.tracks;
    if (index < 0 || index >= tracks.length) return;
    this.trackIndex = index;
    this.loadCurrent(autoplay);
  }

  seek(seconds: number): void {
    if (!Number.isFinite(this.audio.duration)) return;
    this.audio.currentTime = Math.min(Math.max(0, seconds), this.audio.duration);
    this.emit();
  }

  setVolume(v: number): void { this.userVolume = Math.min(1, Math.max(0, v)); this.applyVolume(); }

  private applyVolume(): void { this.audio.volume = this.userVolume * this.fadeK * this.fadeK; } // 平方：渐变在听感上更均匀
  private setFade(k: number): void { cancelAnimationFrame(this.fadeRaf); this.fadeK = k; this.applyVolume(); }
  private fadeTo(target: number, ms: number, done?: () => void): void {
    cancelAnimationFrame(this.fadeRaf);
    const from = this.fadeK;
    const t0 = performance.now();
    const step = (now: number): void => {
      const u = Math.min(1, (now - t0) / (ms * Math.max(0.15, Math.abs(target - from))));
      this.fadeK = from + (target - from) * u;
      this.applyVolume();
      if (u < 1) this.fadeRaf = requestAnimationFrame(step); else done?.();
    };
    this.fadeRaf = requestAnimationFrame(step);
  }

  private loadCurrent(autoplay: boolean): void {
    this.token++;
    this.wantPlay = autoplay;
    if (!autoplay) this.setFade(1);
    const track = this.current.tracks[this.trackIndex];
    this.error = null;
    this.loading = true;
    this.playing = false;
    this.audio.src = assetUrl(track.file);
    this.audio.load();
    this.updateMediaSession(track);
    this.emit();
    if (autoplay) void this.play();
  }

  private onAudioError(): void {
    const track = this.current.tracks[this.trackIndex];
    this.loading = false;
    this.playing = false;
    this.error = `无法加载：${track.title}（${track.file}）`;
    this.emit();
    const tracks = this.current.tracks;
    // 只有用户处于"想听歌"状态才自动跳过；刚打开页面时加载失败不跳，避免乱跳
    if (this.wantPlay && tracks.length > 1 && this.skips < MAX_SKIPS) {
      this.skips++;
      void this.next(true);
    }
  }

  private emit(): void {
    const s = this.snapshot;
    this.listeners.forEach((fn) => fn(s));
  }

  private setupMediaSession(): void {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => { void this.play(); });
    ms.setActionHandler('pause', () => this.pause());
    ms.setActionHandler('previoustrack', () => { void this.prev(); });
    ms.setActionHandler('nexttrack', () => { void this.next(); });
  }

  private updateMediaSession(track: Track): void {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      artwork: track.cover ? [{ src: assetUrl(track.cover) }] : [],
    });
  }
}
