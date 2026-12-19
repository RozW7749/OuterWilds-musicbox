import './style.css';
import { assetUrl, loadLibrary } from './library';
import { Player, type PlayerSnapshot } from './player';
import { Stage } from './scene/stage';
import { buildWorld, type ViewId, type World } from './scene/world';
import { createMusicLevel, type MusicLevel } from './audio-level';
import { hooks as sfxHooks } from './sfx';

/** 3D 场景（初始化失败时为 undefined，播放器照常工作）。 */
let sceneWorld: World | undefined;
/** 音乐起伏采样器（播放器就绪后才有）与当前是否在播放 */
let musicLevel: MusicLevel | undefined;
let isPlaying = false;

const app = document.querySelector<HTMLDivElement>('#app')!;

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function boot(): Promise<void> {
  let library;
  try {
    library = await loadLibrary();
  } catch (e) {
    app.replaceChildren(el('h1', {}, 'MUSICBOX'),
      el('p', { className: 'err' }, e instanceof Error ? e.message : String(e)));
    return;
  }
  const player = new Player(library);
  // 进入页面自动播放内置曲目；浏览器拦截自动播放时，第一次点击 / 按键后补上（空格与方向键本身就会操作播放，不重复处理）
  player.startDefault();
  const unlock = (e: Event): void => {
    if (e instanceof KeyboardEvent && (e.code === 'Space' || e.key.startsWith('Arrow'))) return;
    player.gestureStart(e instanceof KeyboardEvent ? 0 : 600);
    if (!player.isDefault || player.snapshot.playing) { window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('keydown', unlock, true); }
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  musicLevel = createMusicLevel(player.element);
  // 场景音效触发时，音乐短暂让路一点（约压到一半），音效就能在歌声里听清
  sfxHooks.onSfx = () => musicLevel?.duck(0.55, 0.5);
  if (sceneWorld) {
    sceneWorld.setPlaylistNames(library.playlists.map((p) => p.name));
    sceneWorld.events.pickPlaylist = (i) => player.selectPlaylist(i, true);
    sceneWorld.events.pickTrack = (i) => player.selectTrack(i, true);
    sceneWorld.events.player = (action, frac) => {
      const snap = player.snapshot;
      if (action === 'toggle') void player.toggle();
      else if (action === 'prev') void player.prev();
      else if (action === 'next') void player.next();
      else if (action === 'seek' && frac !== undefined && snap.duration > 0) player.seek(frac * snap.duration);
      else if (action === 'volume' && frac !== undefined) player.setVolume(frac);
    };
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (sceneWorld?.view === 'playlist' && e.key.startsWith('Arrow')) return; // 方向键留给歌单滑动
      if (e.code === 'Space') { e.preventDefault(); void player.toggle(); }
      else if (e.key === 'ArrowRight') void player.next();
      else if (e.key === 'ArrowLeft') void player.prev();
    });
  }

  // —— 构建界面（textContent 赋值，评语等用户文本不会被当成 HTML）——
  const cover = el('img', { className: 'cover', alt: '' });
  cover.addEventListener('error', () => { cover.removeAttribute('src'); });
  const title = el('p', { className: 'now-title' });
  const artist = el('p', { className: 'now-artist' });
  const comment = el('p', { className: 'comment' });
  const err = el('p', { className: 'err' });

  const playBtn = el('button', { type: 'button' }, '播放');
  const prevBtn = el('button', { type: 'button' }, '上一首');
  const nextBtn = el('button', { type: 'button' }, '下一首');
  const seek = el('input', { type: 'range', id: 'seek', min: '0', max: '1000', value: '0' });
  const cur = el('span', { className: 'time' }, '0:00');
  const dur = el('span', { className: 'time' }, '0:00');
  const vol = el('input', { type: 'range', min: '0', max: '100', value: '80' });

  const select = el('select');
  library.playlists.forEach((p, i) => select.append(el('option', { value: String(i) }, p.name)));
  const list = el('ol');

  app.replaceChildren(
    el('h1', {}, 'MUSICBOX'),
    el('div', { className: 'card' },
      el('div', { className: 'row' }, cover, el('div', {}, title, artist)),
      el('div', { className: 'row' }, prevBtn, playBtn, nextBtn, el('span', { className: 'time' }, '音量'), vol),
      el('div', { className: 'row' }, cur, seek, dur),
      err, comment),
    el('div', { className: 'card' }, select, list),
  );

  // —— 交互 ——
  playBtn.addEventListener('click', () => { void player.toggle(); });
  prevBtn.addEventListener('click', () => { void player.prev(); });
  nextBtn.addEventListener('click', () => { void player.next(); });
  vol.addEventListener('input', () => player.setVolume(Number(vol.value) / 100));
  select.addEventListener('change', () => player.selectPlaylist(Number(select.value), false));

  let seeking = false;
  seek.addEventListener('pointerdown', () => { seeking = true; });
  seek.addEventListener('change', () => {
    const d = player.snapshot.duration;
    if (d > 0) player.seek((Number(seek.value) / 1000) * d);
    seeking = false;
  });

  // —— 状态渲染：只在曲目/歌单变化时重建列表，其余只更新数字 ——
  let renderedKey = '';
  const render = (s: PlayerSnapshot): void => {
    const key = `${s.playlistIndex}:${s.trackIndex}`;
    if (key !== renderedKey) {
      renderedKey = key;
      select.value = String(s.playlistIndex);
      title.textContent = s.track.title;
      artist.textContent = s.track.artist || '—';
      comment.textContent = s.track.comment ?? '';
      if (s.track.cover) cover.src = assetUrl(s.track.cover); else cover.removeAttribute('src');
      sceneWorld?.setLog({ playlist: s.playlist.name, tracks: s.playlist.tracks, index: s.trackIndex, comment: s.track.comment });
      list.replaceChildren(...s.playlist.tracks.map((t, i) => {
        const b = el('button', { type: 'button' }, `${i + 1}. ${t.title}${t.artist ? ' — ' + t.artist : ''}`);
        b.addEventListener('click', () => player.selectTrack(i));
        return el('li', { className: i === s.trackIndex ? 'active' : '' }, b);
      }));
    }
    isPlaying = s.playing;
    sceneWorld?.setPlaying(s.playing);
    sceneWorld?.setPlayer({
      title: s.track.title, artist: s.track.artist, playlist: s.playlist.name, lyrics: s.track.lyrics,
      coverUrl: s.track.cover ? assetUrl(s.track.cover) : undefined,
      playing: s.playing, loading: s.loading, current: s.currentTime, duration: s.duration, volume: s.volume,
    });
    playBtn.textContent = s.loading && s.playing ? '加载中…' : s.playing ? '暂停' : '播放';
    err.textContent = s.error ?? '';
    cur.textContent = fmt(s.currentTime);
    dur.textContent = fmt(s.duration);
    if (!seeking) seek.value = s.duration > 0 ? String(Math.round((s.currentTime / s.duration) * 1000)) : '0';
    vol.value = String(Math.round(s.volume * 100));
    document.title = s.playing ? `${s.track.title} · OuterWilds-Musicbox` : 'OuterWilds-Musicbox';
  };
  player.subscribe(render);
}

/** 鼠标图标（左键高亮）：用来标注「点击」 */
function mouseIcon(): HTMLElement {
  const s = el('span', { className: 'kmouse' });
  s.innerHTML = '<svg viewBox="0 0 16 22" width="15" height="20"><rect x="1" y="1" width="14" height="20" rx="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1v8M1 9h14" stroke="currentColor" stroke-width="1.3" fill="none"/><path d="M8 1A7 7 0 0 0 1 8v1h7z" fill="#ffb35a"/></svg>';
  return s;
}

/** 游戏式操作提示：[按键帽] + 说明，集中在左下角；悬停标签带一个小箭头与发光边。 */
type Prompt = [keys: string[], label: string, en?: string];
function wireViewUi(world: World): void {
  const tip = el('div', { className: 'tip' });
  const panel = el('div', { className: 'keys' });
  document.body.append(tip, panel);
  const ESC: Prompt = [['Esc'], '返回', 'BACK'];
  const prompts: Record<ViewId, () => Prompt[]> = {
    main: () => [[['点击'], '交互'], [['Space'], '播放 / 暂停'], [['←', '→'], '切歌'], [['M'], '环境声']],
    player: () => [[['点击'], '交互'], ESC],
    playlist: () => [[['点击'], '交互'], [['←', '→'], world.hasMore ? '浏览更多' : '浏览'], [['滚轮'], '旋转星空'], ESC],
    comment: () => [[['点击'], '交互'], ESC],
    roast: () => [[['按住左键'], '伸向火堆'], [['E'], '吃掉'], ESC],
  };
  const render = (id: ViewId): void => {
    document.body.dataset.view = id;
    panel.replaceChildren(...prompts[id]().map(([keys, label, en]) => {
      const row = el('div', { className: 'krow' + (label === '返回' ? ' back' : '') },
        ...keys.map((k) => (k === '点击' ? mouseIcon() : el('kbd', {}, k))), el('span', { className: 'klabel' }, label));
      if (en) row.append(el('span', { className: 'ken' }, en));
      if (label === '返回') row.addEventListener('click', () => world.goTo('main'));
      return row;
    }));
  };
  render(world.view);
  world.events.view = render;
  world.events.hover = (label, x, y) => {
    tip.classList.toggle('on', label !== null);
    if (label !== null) { tip.textContent = label; tip.style.left = `${x}px`; tip.style.top = `${y}px`; }
  };
}

function bootScene(): void {
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot') === '1';
  if (params.get('ui') === '0') document.body.classList.add('no-ui');
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
  try {
    const stage = new Stage(canvas, { shot });
    const world = buildWorld(stage.scene, stage.camera, stage.renderer.getPixelRatio(), canvas);
    wireViewUi(world);
    sceneWorld = world;
    document.body.classList.add('scene-ui');
    stage.onFrame((t, d) => { world.setMusicLevel(musicLevel ? musicLevel.sample(isPlaying, d) : null); world.update(t, d); });
    stage.start();
  } catch (e) {
    // 没有 WebGL 等情况下，播放器仍然可用
    console.error('3D 场景初始化失败', e);
  }
}

bootScene();
void boot();
