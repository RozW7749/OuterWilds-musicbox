import * as THREE from 'three';
import { PALETTE } from './palette';
import { createStars, createSkyDome, createAurora, createMeteors } from './sky';
import { createPlanets } from './planets';
import { createTerrain, createPebbles, groundHeight } from './terrain';
import { createForest } from './forest';
import { createUndergrowth } from './undergrowth';
import { createCampfire, createFirewood } from './camp';
import { createFireflies } from './critters';
import { createRoast } from './roast';
import { sfx, ambience } from '../sfx';
import { LANDMARKS } from './landmarks';
import { createFireFx, createGroundMist } from './fx';
import { windTime } from './foliage';
import { createTower } from './tower';
import { createCabin } from './cabin';
import { createSeatLogs, createPerson, createNotebook, type NotebookLog } from './props';
import { createRadio } from './radio';
import { createNature } from './nature';
import { createScrapDecor, createCabinScrap, createPlanetMobile } from './scrap';
import { createHologram, HOLO_LENS_DROP, HOLO_PANEL_Y, type HoloState } from './hologram';
import { postFx } from './stage';
import { CameraRig, type View, type ViewId } from './rig';

export type { ViewId } from './rig';

/** 场景向界面层发出的事件（界面层赋值即可订阅）。 */
export interface WorldEvents {
  /** 机位切换 */
  view?: (id: ViewId) => void;
  /** 指针悬停在可交互物体上：label 为提示文字，坐标为屏幕像素；移开时 label 为 null */
  hover?: (label: string | null, x: number, y: number) => void;
  /** 在选歌单机位点击了一颗有歌单的行星 */
  pickPlaylist?: (index: number) => void;
  /** 在笔记本上点了曲目表的某一行 */
  pickTrack?: (index: number) => void;
  /** 全息面板上的控件操作；frac 为 seek / volume 的 0..1 比例 */
  player?: (action: 'toggle' | 'prev' | 'next' | 'seek' | 'volume', frac?: number) => void;
}

export interface World {
  update: (time: number, delta: number) => void;
  /** 播放状态：收音机会随之亮起、扩散声波 */
  setPlaying: (playing: boolean) => void;
  /** 音乐起伏 0..1（篝火随之呼吸）；null 表示没在播放 */
  setMusicLevel: (level: number | null) => void;
  /** 全息面板显示的当前播放信息 */
  setPlayer: (s: HoloState) => void;
  /** 笔记本：当前歌单的曲目表 + 本曲评语 */
  setLog: (log: NotebookLog) => void;
  /** 歌单名按顺序对应五颗行星；超出的行星显示为"尚无歌单"且不可点击 */
  setPlaylistNames: (names: string[]) => void;
  goTo: (id: ViewId) => void;
  /** 歌单多于一屏，选歌单界面可以左右滑动 */
  readonly hasMore: boolean;
  readonly view: ViewId;
  events: WorldEvents;
}
type Target =
  | { kind: 'radio' | 'notebook' | 'holo' | 'fire' | 'person' | 'wood' | 'window' | 'beacon' | 'pond' }
  | { kind: 'planet'; index: number }
  | { kind: 'shroom'; index: number };

/** 场景小互动的光标：一圈暖色光环 + 中心亮点（SVG 内嵌，热点在圆心） */
const RING_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="#1a0f06" stroke-width="4"/><circle cx="16" cy="16" r="10" fill="none" stroke="#ffc680" stroke-width="2"/><circle cx="16" cy="16" r="2.6" fill="#ffe8b8"/></svg>')}") 16 16, pointer`;

export function buildWorld(scene: THREE.Scene, camera: THREE.PerspectiveCamera, pixelRatio: number, dom: HTMLElement): World {
  // 光：冷蓝环境光很弱，火是唯一的暖色主光
  scene.add(new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.9));
  // "星光"：模拟星空漫射下来的冷蓝弱光，让林间的树干和雾气能被分辨
  const moon = new THREE.DirectionalLight(PALETTE.moon, 1.0);
  moon.position.set(25, 55, 40);
  scene.add(moon);

  const dome = createSkyDome();
  scene.add(dome);
  scene.add(createTerrain());
  scene.add(createPebbles());
  scene.add(createForest());
  scene.add(createUndergrowth());
  const mist = createGroundMist();
  scene.add(mist.points);

  const campfire = createCampfire();
  scene.add(campfire.group);
  const firewood = createFirewood(2.9, -1.9, () => sfx.thud());
  scene.add(firewood.group);
  const fireflies = createFireflies();
  scene.add(fireflies.points);
  const roast = createRoast();
  { const qp = new URLSearchParams(location.search); if (qp.get('cook')) roast.setCook(Number(qp.get('cook'))); if (qp.get('hold') === '1') roast.press(true); }
  camera.add(roast.group);
  scene.add(camera); // 第一人称的棍子与棉花糖挂在相机下面，相机要在场景图里
  // 篝火的拾取球（点火堆 = 烤棉花糖）
  const fireHit = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), new THREE.MeshBasicMaterial());
  fireHit.visible = false;
  fireHit.position.set(0, groundHeight(0, 0) + 0.8, 0);
  scene.add(fireHit);
  const fireFx = createFireFx();
  fireFx.group.position.y = groundHeight(0, 0);
  scene.add(fireFx.group);

  const cabin = createCabin();
  scene.add(cabin.group);
  const tower = createTower(17, -17);
  scene.add(tower.group);
  scene.add(createSeatLogs());
  const person = createPerson();
  scene.add(person.group);
  const radio = createRadio();
  scene.add(radio.group);
  scene.updateMatrixWorld(true);
  scene.add(createScrapDecor());
  const nature = createNature();
  scene.add(nature.group);
  cabin.group.add(createCabinScrap());
  const mobile = createPlanetMobile();
  mobile.group.position.set(-1.1, 3.62, 4.65);
  cabin.group.add(mobile.group);
  const params = new URLSearchParams(location.search);
  const forcePlay = params.get('on') === '1'; // 调试：?on=1 强制显示播放状态
  let playing = forcePlay;
  const notebook = createNotebook();
  scene.add(notebook.group);

  // 天球：星空 + 五颗原创行星同在一个组里，选歌单机位时整体绕 x 轴上扬，相位与远日方向一起转
  const stars = createStars(pixelRatio);
  const planets = createPlanets();
  const skyGroup = new THREE.Group();
  skyGroup.add(stars.points, planets.group);
  scene.add(skyGroup);
  // 极光固定在北面地平线上方的世界坐标里：不随天球（黄道面）的上仰或偏航移动，抬头看时它留在地平线之上
  const auroraGroup = new THREE.Group();
  auroraGroup.add(createAurora());
  scene.add(auroraGroup);
  // 流星：低频，固定在世界坐标；出现时人物会抬头看一眼
  const meteors = createMeteors(() => { if (!person.busy && rig.view === 'main') person.play('lookUp'); }, params.get('meteor') ? 2 : 16);
  auroraGroup.add(meteors.mesh);
  const skyInv = (dome.material as THREE.ShaderMaterial).uniforms.uSkyInv.value as THREE.Matrix3;
  // 平滑阻尼：起步和收尾都柔和，替代原先「一开始就最快」的指数逼近
  let scrollVel = 0;
  const smoothDamp = (cur: number, goal: number, smooth: number, dt: number): number => {
    const w = 2 / smooth, x = w * dt;
    const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const ch = cur - goal, tmp = (scrollVel + w * ch) * dt;
    scrollVel = (scrollVel - w * tmp) * e;
    return goal + (ch + tmp) * e;
  };
  let holoK = 1;
  let holoBase = 0.34;

  // 全息面板：升在收音机发射器上方，面朝播放机位
  scene.updateMatrixWorld(true);
  const anchorW = radio.group.localToWorld(radio.anchor.clone());
  const holo = createHologram();
  holo.group.position.copy(anchorW).y -= HOLO_LENS_DROP; // 原点在发射器镜片上：缩放时光束根部不会离开发射器
  scene.add(holo.group);
  const panelC = anchorW.clone().add(new THREE.Vector3(0, 0.9, 0));
  const awayDir = new THREE.Vector3(0.9, 0, 5.4).sub(new THREE.Vector3(anchorW.x, 0, anchorW.z)).normalize();
  const playerPos = panelC.clone().addScaledVector(awayDir, 2.9).add(new THREE.Vector3(0, -0.2, 0));
  holo.group.rotation.y = Math.atan2(awayDir.x, awayDir.z);

  // —— 机位 ——
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const views: Record<ViewId, View> = {
    main: { pos: V(0.9, 1.7, 10.6), target: V(0.3, 4.6, -1.0), fov: 60, tilt: 0, drift: 0.25 },
    player: { pos: playerPos, target: panelC.clone().add(V(0, -0.3, 0)), fov: 45, tilt: 0, drift: 0.03 },
    playlist: { pos: V(0.2, 1.2, 4.2), target: V(-3.7, 84.1, -51.6), fov: 66, tilt: THREE.MathUtils.degToRad(30), drift: 0.08 },
    comment: { pos: V(-2.05, 1.7, 1.9), target: V(-3.07, 0.5, 2.87), fov: 38, tilt: 0, drift: 0.03 },
    // 第一人称：从人物的座位（头盔的位置）望向火堆
    roast: (() => {
      const sx = LANDMARKS.seat.x; const sz = LANDMARKS.seat.z;
      const d = new THREE.Vector2(-sx, -sz).normalize();
      const eye = groundHeight(sx, sz) + 0.56 + 1.0 + 0.04;
      // 握棍的手在人物身体偏一侧（相对头部 0.24 米）；镜头再往那一侧让出一点，棍子就从画面右下方伸向中央
      const lat = new THREE.Vector2(d.y, -d.x).multiplyScalar(0.42);
      return { pos: V(sx + d.x * 0.22 + lat.x, eye, sz + d.y * 0.22 + lat.y), target: V(0, groundHeight(0, 0) + 0.75, 0), fov: 62, tilt: 0, drift: 0.02 } as View;
    })(),
  };
  const rig = new CameraRig(views);
  const events: WorldEvents = {};
  let enterPlaylist: () => void = () => undefined;
  rig.onChange = (id) => { if (id === 'playlist') enterPlaylist(); events.view?.(id); };
  const startView = params.get('view') as ViewId | null;
  rig.snap(startView && startView in views ? startView : 'main');

  // —— 可交互物体：收音机/全息面板 → 播放器；笔记本 → 曲目表与评语；行星 → 选歌单 ——
  // 发光的叠加面片（光晕、声波）不参与拾取，免得空处也能点中收音机
  radio.group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m && m.blending === THREE.AdditiveBlending) o.raycast = () => undefined;
  });
  const pickables = new Map<THREE.Object3D, Target>();
  pickables.set(radio.group, { kind: 'radio' });
  pickables.set(notebook.group, { kind: 'notebook' });
  pickables.set(holo.panel, { kind: 'holo' });
  planets.planets.forEach((p, i) => pickables.set(p.sphere, { kind: 'planet', index: i }));
  pickables.set(fireHit, { kind: 'fire' });
  pickables.set(person.group, { kind: 'person' });
  pickables.set(firewood.group, { kind: 'wood' });
  pickables.set(cabin.windowHit, { kind: 'window' });
  pickables.set(tower.hit, { kind: 'beacon' });
  pickables.set(nature.pondHit, { kind: 'pond' });
  nature.shrooms.forEach((s, i) => pickables.set(s.hit, { kind: 'shroom', index: i }));
  const roots = [...pickables.keys()];
  let playlistNames: string[] = [];
  let chimeN = 0;

  // —— 选歌单界面的左右滑动：整个天球绕竖轴转动，把后面的行星带到眼前 ——
  // 拖动 / 滚轮 / ← → 可以无限旋转，转满 360° 回到起点（星位总数有限，空位显示「尚无歌单」）
  const slotAz = planets.planets.map((p) => p.spec.az);
  // 天球可以无限转：转满一圈（360°）回到原来的星球；角度不做上下限，只在选定歌单时取最短路径
  let scrollTarget = Number(params.get('scroll')) || 0;
  let scrollCur = scrollTarget;
  const nudge = (deg: number): void => { scrollTarget += deg; };
  const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
  // 选定歌单后，天空停在那颗行星所在的位置（主视图 / 播放器里也保持），不再弹回默认
  let homeScroll = scrollTarget;
  enterPlaylist = () => { scrollTarget = homeScroll; };
  const lockSkyTo =(index: number): void => {
    // 始终把选中的行星转到默认主视角里绿色巨行星所在的位置（视觉中心），不再「够近就不动」
    // 天空绕 y 轴转 s 度后，行星视方位 = az - s，所以 s = az + 20
    scrollTarget += wrap180(slotAz[index] + 20 - scrollTarget); // 走最短的那一边
    homeScroll = scrollTarget;
  };
  let dragX: number | null = null;
  dom.addEventListener('pointerdown', (e) => { dragX = e.clientX; });
  dom.addEventListener('pointermove', (e) => {
    if (dragX === null || (e.buttons & 1) === 0) { dragX = null; return; }
    if (rig.view === 'playlist') nudge(-(e.clientX - dragX) * 0.07);
    dragX = e.clientX;
  });
  window.addEventListener('pointerup', () => { dragX = null; });
  dom.addEventListener('wheel', (e) => { if (rig.view === 'playlist') { e.preventDefault(); nudge(-(e.deltaY + e.deltaX) * 0.04); } }, { passive: false });

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  interface Pick { target: Target; uv?: THREE.Vector2; object: THREE.Object3D }
  const pickAt = (clientX: number, clientY: number): Pick | null => {
    const r = dom.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // 全息面板只在主/播放机位可点（其余机位它是隐藏的）
    const hit = ray.intersectObjects(roots, true).find((h) => h.object !== holo.panel || holo.group.visible);
    if (!hit) return null;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      const t = pickables.get(o);
      if (t) return { target: t, uv: hit.uv, object: hit.object };
    }
    return null;
  };
  /** 当前机位下这个目标能做什么：返回提示文字与点击动作；不可交互返回 null。 */
  const actionFor = (p: Pick): { label: string; run: () => void; quiet?: boolean } | null => {
    const t = p.target;
    const v = rig.view;
    if (t.kind === 'planet') {
      const has = t.index < playlistNames.length;
      if (v === 'playlist') return has ? { label: playlistNames[t.index], run: () => { lockSkyTo(t.index); events.pickPlaylist?.(t.index); rig.go('player'); } } : { label: '尚无歌单', run: () => undefined };
      return v === 'main' ? { label: '选歌单', run: () => rig.go('playlist') } : null;
    }
    if (t.kind === 'holo') {
      if (v === 'main') return { label: '播放器', run: () => rig.go('player') };
      if (v !== 'player' || !p.uv) return null;
      const h = holo.hit(p.uv);
      if (!h) return null;
      return { label: h.label, run: () => events.player?.(h.id, h.value) };
    }
    if (t.kind === 'fire' || t.kind === 'person') return v === 'main' ? { label: '烤棉花糖', run: () => rig.go('roast') } : null;
    if (t.kind === 'wood') return v === 'main' ? { label: '添柴', quiet: true, run: () => firewood.toss(() => { campfire.flare(); sfx.log(); }) } : null;
    if (t.kind === 'window') return v === 'main' ? { label: '开关窗灯', quiet: true, run: () => sfx.click(cabin.toggleWindow()) } : null;
    if (t.kind === 'beacon') return v === 'main' ? { label: '信号灯', quiet: true, run: () => { if (!tower.busy) tower.signal('... --- ...', (long) => sfx.beep(long)); } } : null;
    if (t.kind === 'pond') {
      return v === 'main' && p.uv ? { label: '丢颗石子', quiet: true, run: () => { nature.ripple(p.uv!); sfx.splash(); } } : null;
    }
    if (t.kind === 'shroom') {
      const i = t.index;
      return v === 'main' ? { label: '拨一下', quiet: true, run: () => { nature.pulse(i); sfx.chime(chimeN++); fireflies.attract(nature.shrooms[i].center); } } : null;
    }
    if (t.kind === 'notebook') {
      if (v === 'main') return { label: '笔记本', run: () => rig.go('comment') };
      if (v !== 'comment' || p.object !== notebook.text || !p.uv) return null;
      if (notebook.starHit(p.uv)) { const uv = p.uv; return { label: '标星 ★', quiet: true, run: () => sfx.star(notebook.toggleStar(uv)) }; }
      const row = notebook.trackAt(p.uv);
      return row >= 0 ? { label: '翻到这首', run: () => events.pickTrack?.(row) } : null;
    }
    return v === 'main' ? { label: '播放器', run: () => rig.go('player') } : null;
  };
  /** 主视角下，画面中间偏上的一块天空没点到任何物体 = 点天空，进选歌单 */
  const skyAt = (p: Pick | null, clientX: number, clientY: number): boolean => {
    if (p || rig.view !== 'main' || (clientX === 0 && clientY === 0)) return false; // (0,0) 是「清除悬停」的约定值
    const r = dom.getBoundingClientRect();
    const fx = (clientX - r.left) / r.width;
    return (clientY - r.top) / r.height < 0.38 && fx > 0.25 && fx < 0.75; // 只认屏幕中间偏上的一块天空
  };
  let hovered: Target | null = null;
  const setHover = (p: Pick | null, x: number, y: number): void => {
    if (skyAt(p, x, y)) { dom.style.cursor = 'pointer'; hovered = null; holo.setHover(null); notebook.setHoverRow(-1); events.hover?.('选歌单', x, y); return; }
    const a = p ? actionFor(p) : null;
    // 切换镜头的交互显示文字提示；场景里的小互动（添柴、开灯、丢石子…）不出文字，只把光标换成「光环」
    dom.style.cursor = a ? (a.quiet ? RING_CURSOR : 'pointer') : '';
    hovered = a && p ? p.target : null;
    const hh = p && a && p.target.kind === 'holo' && rig.view === 'player' && p.uv ? holo.hit(p.uv) : null;
    holo.setHover(hh ? hh.id : null);
    notebook.setHoverRow(p && a && p.target.kind === 'notebook' && rig.view === 'comment' && p.uv ? notebook.trackAt(p.uv) : -1);
    events.hover?.(a && !a.quiet ? a.label : null, x, y);
  };
  let lastInput = 0;
  let nowT = 0;
  const cursor = { x: -1, y: -1, on: false };
  let hoverAt: [number, number] | null = null;
  let hoverQueued = false;
  dom.addEventListener('pointermove', (e) => {
    lastInput = nowT; cursor.x = e.clientX; cursor.y = e.clientY; cursor.on = true;
    if (rig.view === 'roast') { setHover(null, 0, 0); return; }
    // 射线拾取要遍历整个场景：同一帧内的多次移动只做最后一次
    hoverAt = [e.clientX, e.clientY];
    if (!hoverQueued) {
      hoverQueued = true;
      requestAnimationFrame(() => {
        hoverQueued = false;
        if (hoverAt && cursor.on && rig.view !== 'roast') setHover(pickAt(hoverAt[0], hoverAt[1]), hoverAt[0], hoverAt[1]);
      });
    }
  });
  dom.addEventListener('pointerdown', (e) => { lastInput = nowT; ambience.start(); if (rig.view === 'roast' && e.button === 0) roast.press(); });
  window.addEventListener('pointerup', () => roast.release());
  window.addEventListener('blur', () => roast.release());
  dom.addEventListener('pointerleave', () => { cursor.on = false; setHover(null, 0, 0); });
  let downAt: [number, number] | null = null;
  dom.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  dom.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) { downAt = null; return; }
    downAt = null;
    const p = pickAt(e.clientX, e.clientY);
    if (skyAt(p, e.clientX, e.clientY)) { rig.go('playlist'); setHover(null, 0, 0); return; }
    const a = p ? actionFor(p) : null;
    if (a) { a.run(); if (rig.view !== 'player' && rig.view !== 'comment') setHover(null, 0, 0); }
    else if (rig.view !== 'main' && rig.view !== 'roast' && !p) rig.go('main'); // 点空白处返回（烤棉花糖时点击是"伸棍子"，不返回）
  });
  window.addEventListener('keydown', (e) => {
    lastInput = nowT;
    ambience.start();
    if (e.key === 'm' || e.key === 'M') ambience.toggle();
    if (e.key === 'Escape') rig.go('main');
    else if (rig.view === 'roast' && (e.key === 'e' || e.key === 'E')) roast.eat();
    else if (rig.view === 'playlist' && e.key === 'ArrowRight') nudge(-14);
    else if (rig.view === 'playlist' && e.key === 'ArrowLeft') nudge(14);
  });
  // 调试：?cam=x,y,z,tx,ty,tz 固定机位，用于近距离检查美术细节
  const camParam = params.get('cam')?.split(',').map(Number);
  const debugCam = camParam && camParam.length === 6 && camParam.every(Number.isFinite) ? camParam : null;
  const hoverK = new Map<number, number>();
  let nextIdle = 0;
  const roastAim = new THREE.Vector3();
  const handW = new THREE.Vector3();
  const tipW = new THREE.Vector3();
  const roastUp = new THREE.Vector3(0, 0.45, 0);
  const cursorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.3);
  const cursorHit = new THREE.Vector3();
  const lampW = cabin.group.localToWorld(new THREE.Vector3(-0.6, 3.3, 4.65));
  const holoW = new THREE.Vector3();
  return {
    update(time, delta) {
      nowT = time;
      campfire.update(time, delta);
      ambience.setFire(campfire.flareK);
      person.setMusic(campfire.musicK);
      firewood.update(time, delta);
      windTime.value = time;
      // 粒子大小的透视系数：视口像素高度 / (2·tan(fov/2))
      const px = (window.innerHeight * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      fireFx.update(time, px);
      mist.update(time, px);
      cabin.update(time, px);
      tower.update(time);
      person.update(time);
      // 待机一阵后，人物偶尔做个小动作（抬头 / 打盹 / 晃棉花糖棍）
      if (rig.view === 'main' && !person.busy && time - lastInput > 20 && time > nextIdle) {
        person.play((['lookUp', 'nod', 'wave'] as const)[Math.floor(Math.random() * 3)]);
        nextIdle = time + 16 + Math.random() * 22;
      }
      // 第一人称时人物隐藏（相机就在头盔里），镜头进入 1.3 米内才隐藏，离开后再显示
      const headW = person.group.position;
      const dHead = camera.position.distanceTo(headW);
      person.setBodyVisible(dHead > 1.5);
      // 镜头几乎到位（离最终位置约 8 厘米内）才切到第一人称的棍子；那一刻两根完全重合
      const roastOn = rig.view === 'roast' && dHead < 1.22;
      radio.update(time, playing);
      mobile.update(time);
      nature.update(time, delta);
      meteors.update(time, camera.position);
      holo.update(time);
      const inPlayer = rig.view === 'player';
      // 全息面板淡入淡出式缩放出现/消失，而不是机位一变就瞬间弹出
      const showHolo = rig.view === 'main' || inPlayer;
      holoK += ((showHolo ? 1 : 0) - holoK) * Math.min(1, delta * (showHolo ? 2.2 : 6));
      holo.group.visible = holoK > 0.02;
      holoBase += ((inPlayer ? 1 : 0.34) - holoBase) * Math.min(1, delta * 3);
      holo.group.scale.setScalar(Math.max(0.001, holoBase * holoK * holoK));
      stars.update(time);
      // 行星悬停：边缘光增强 + 略微放大
      planets.planets.forEach((p, i) => {
        const want = hovered && hovered.kind === 'planet' && hovered.index === i ? 1 : 0;
        const k = (hoverK.get(i) ?? 0) + (want - (hoverK.get(i) ?? 0)) * Math.min(1, delta * 8);
        hoverK.set(i, k);
        p.uniforms.uHover.value = k;
        p.group.scale.setScalar(1 + 0.04 * k);
      });
      if (debugCam) {
        skyGroup.rotation.x = 0;
        camera.position.set(debugCam[0], debugCam[1], debugCam[2]);
        camera.lookAt(debugCam[3], debugCam[4], debugCam[5]);
      } else {
        rig.update(delta, time, camera, skyGroup);
        const want = rig.view === 'playlist' ? scrollTarget : homeScroll;
        scrollCur = smoothDamp(scrollCur, want, rig.view === 'playlist' ? 0.28 : 0.7, Math.min(delta, 0.05));
        skyGroup.rotation.y = THREE.MathUtils.degToRad(scrollCur);
      }
      skyGroup.updateMatrix();
      skyInv.setFromMatrix4(skyGroup.matrix).transpose();
      // 萤火虫：鼠标射线与 y=1.3 平面的交点作为"惊扰源"
      let curP: THREE.Vector3 | null = null;
      if (cursor.on && rig.view === 'main') {
        const r = dom.getBoundingClientRect();
        ndc.set(((cursor.x - r.left) / r.width) * 2 - 1, -((cursor.y - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        curP = ray.ray.intersectPlane(cursorPlane, cursorHit);
      }
      fireflies.update(time, delta, (window.innerHeight * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)), curP);
      person.handAnchor.getWorldPosition(handW);
      person.tipAnchor.getWorldPosition(tipW);
      roast.update(delta, time, roastOn, camera, roastAim.copy(fireHit.position).add(roastUp), handW, tipW);
      person.setStickVisible(!roast.shown);
      person.setMarshmallow(roast.color, roast.present);
      planets.update(time, camera, skyGroup);
      // —— 后期特效的输入 ——
      const flick = 1 + 0.09 * Math.sin(time * 11.3) * Math.sin(time * 4.1) + 0.05 * Math.sin(time * 23.7);
      postFx.fire.set(0, 1.1, 0, 2.6 * flick * (1 + campfire.flareK * 0.7) * (0.6 + 0.4 * campfire.musicK));
      postFx.lamp.set(lampW.x, lampW.y, lampW.z, 1.6);
      const inMain = rig.view === 'main';
      holoW.copy(holo.group.position).y += HOLO_PANEL_Y * holo.group.scale.x;
      postFx.holo.set(holoW.x, holoW.y, holoW.z, inPlayer ? 1.4 : inMain ? 0.35 : 0);
      planets.planets[0].group.getWorldPosition(postFx.rayWorld);
      postFx.rayStrength = THREE.MathUtils.lerp(postFx.rayStrength, inMain ? 2.2 : rig.view === 'playlist' ? 0.5 : 0, Math.min(1, delta * 1.6));
      postFx.focus = camera.position.length() > 0 ? Math.hypot(camera.position.x, camera.position.y - 1, camera.position.z) : 10;
      postFx.dof = THREE.MathUtils.lerp(postFx.dof, inMain ? 1 : 0, Math.min(1, delta * 1.8));
    },
    setPlaying: (p) => { playing = p || forcePlay; },
    setMusicLevel: (l) => campfire.setMusic(l),
    setPlayer: holo.setState,
    setLog: notebook.setLog,
    setPlaylistNames: (names) => { playlistNames = names;  },
    get hasMore() { return true; },
    goTo: (id) => rig.go(id),
    get view() { return rig.view; },
    events,
  };
}
