import * as THREE from 'three';

/**
 * 镜头系统：五个固定机位之间的平滑过渡。
 *  main     主画面：火堆、小屋、收音机、瞭望塔，镜头有极轻的呼吸漂移
 *  player   播放器详情：推近到收音机
 *  playlist 选歌单：仰望天空，整个天球上扬，五颗行星排成一道斜弧
 *  comment  评语：俯视笔记本
 * 位置、目标点、视场角和天球倾角一起用缓动曲线插值，所以每一次切换都是一个连贯的运镜，而不是跳切。
 */
export type ViewId = 'main' | 'player' | 'playlist' | 'comment' | 'roast';

export interface View {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  /** 天球绕 x 轴的上扬角（弧度） */
  tilt: number;
  /** 呼吸漂移幅度（米） */
  drift: number;
}

const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class CameraRig {
  private views = new Map<ViewId, View>();
  private from: View;
  private to: View;
  private t = 1;
  private duration = 1.6;
  private cur: View;
  private id: ViewId = 'main';
  onChange?: (id: ViewId) => void;

  constructor(views: Record<ViewId, View>) {
    (Object.keys(views) as ViewId[]).forEach((k) => this.views.set(k, views[k]));
    const main = views.main;
    this.cur = clone(main);
    this.from = clone(main);
    this.to = clone(main);
  }

  get view(): ViewId { return this.id; }

  /** 过渡到另一个机位。 */
  go(id: ViewId): void {
    if (id === this.id && this.t >= 1) return;
    const target = this.views.get(id);
    if (!target) return;
    this.from = clone(this.cur);
    this.to = target;
    this.t = 0;
    // 距离越远，过渡越久（1.1–1.9 秒）
    this.duration = THREE.MathUtils.clamp(0.9 + this.from.pos.distanceTo(target.pos) * 0.1 + Math.abs(this.from.tilt - target.tilt) * 0.8, 1.1, 1.9);
    this.id = id;
    this.onChange?.(id);
  }

  /** 立即到位（调试 / 截图）。 */
  snap(id: ViewId): void {
    const v = this.views.get(id);
    if (!v) return;
    this.cur = clone(v);
    this.from = clone(v);
    this.to = v;
    this.t = 1;
    this.id = id;
    this.onChange?.(id);
  }

  /** 每帧调用：写入相机与天球。 */
  update(dt: number, time: number, camera: THREE.PerspectiveCamera, sky: THREE.Object3D): void {
    if (this.t < 1) this.t = Math.min(1, this.t + dt / this.duration);
    const k = easeInOutCubic(this.t);
    this.cur.pos.lerpVectors(this.from.pos, this.to.pos, k);
    this.cur.target.lerpVectors(this.from.target, this.to.target, k);
    this.cur.fov = THREE.MathUtils.lerp(this.from.fov, this.to.fov, k);
    this.cur.tilt = THREE.MathUtils.lerp(this.from.tilt, this.to.tilt, k);
    const drift = THREE.MathUtils.lerp(this.from.drift, this.to.drift, k);
    this.cur.drift = drift; // 记下当前实际漂移幅度，下次过渡的起点才与画面一致（此前一直是旧值，起步会跳一下）

    camera.position.copy(this.cur.pos);
    camera.position.x += Math.sin(time * 0.17) * drift;
    camera.position.y += Math.sin(time * 0.23) * drift * 0.25;
    const look = this.cur.target.clone();
    look.x += Math.sin(time * 0.11) * drift * 0.8;
    camera.lookAt(look);
    if (Math.abs(camera.fov - this.cur.fov) > 1e-3) {
      camera.fov = this.cur.fov;
      camera.updateProjectionMatrix();
    }
    sky.rotation.x = this.cur.tilt;
  }
}

function clone(v: View): View {
  return { pos: v.pos.clone(), target: v.target.clone(), fov: v.fov, tilt: v.tilt, drift: v.drift };
}
