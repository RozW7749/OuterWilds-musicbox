import * as THREE from 'three';
import { sfx, type EatState, type Sizzle } from '../sfx';

/**
 * 第一人称烤棉花糖。整套东西挂在相机下面（相机坐标系）：右下角伸出的一根长棍，棍头插着一颗棉花糖。
 *  - 按住左键：棍子伸向火堆，棉花糖悬在火焰上方，逐渐从白色烤成金黄、再烤成焦炭（连续渐变）
 *  - 松开左键：收回到嘴边，颜色停在收回时的那一刻（不再继续烤）
 *  - 收回后按 E：吃掉，按当时的烤制程度（生 / 金黄 / 焦炭）播放对应的一组音效，随后递来一颗新的
 * 视觉上的取巧：伸出时棉花糖沿"相机→火焰"的视线停在约 1.4 米处（而不是真去到 3 米外的火堆里），
 * 这样它在屏幕上恰好盖在火舌上方，又足够大、看得清颜色。
 */
export interface Roast {
  group: THREE.Group;
  /** 每帧调用；active=当前机位是否为 roast */
  update: (dt: number, t: number, active: boolean, camera: THREE.PerspectiveCamera, firePoint: THREE.Vector3, handW: THREE.Vector3, tipW: THREE.Vector3) => void;
  /** 当前棉花糖表面颜色 / 是否在棍上（回到主视角时，人物手里的那一颗据此显示） */
  readonly color: THREE.Color;
  readonly present: boolean;
  /** 第一人称的棍子当前是否在画面里（此时人物手里的那根要隐藏） */
  readonly shown: boolean;
  press: (instant?: boolean) => void;
  release: () => void;
  eat: () => void;
  /** 调试：直接设定烤制程度 */
  setCook: (v: number) => void;
  /** 0..1，伸出程度 */
  readonly extend: number;
}

// 烤制程度 c(0..1) → 表面颜色：奶白 → 淡黄 → 金黄 → 焦褐 → 炭黑
const STOPS: Array<[number, string]> = [[0, '#f4efe2'], [0.22, '#f0e0bd'], [0.46, '#d9a650'], [0.68, '#9a5c24'], [0.86, '#40240f'], [1, '#151110']];
const stopCols = STOPS.map(([, c]) => new THREE.Color(c));
function cookColor(c: number, out: THREE.Color): THREE.Color {
  for (let i = 1; i < STOPS.length; i++) {
    if (c <= STOPS[i][0]) {
      const k = (c - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0]);
      return out.copy(stopCols[i - 1]).lerp(stopCols[i], k * k * (3 - 2 * k));
    }
  }
  return out.copy(stopCols[STOPS.length - 1]);
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);

function flameTex():THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 40, 2, 32, 36, 30);
  g.addColorStop(0, 'rgba(255,240,180,1)'); g.addColorStop(0.35, 'rgba(255,150,40,0.7)'); g.addColorStop(1, 'rgba(255,80,10,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createRoast(): Roast {
  const group = new THREE.Group();
  group.visible = false;

  // 棍子：一头在右下角画外，一头在棉花糖里；每帧按两端重新摆放
  const stickMat = new THREE.MeshLambertMaterial({ color: '#2a2420', emissive: '#2a2420', emissiveIntensity: 0.08 }); // 与人物手里那根同色同粗，交接时看不出换了
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 1, 6).rotateX(Math.PI / 2), stickMat);
  const asm = new THREE.Group(); // 整套「棍 + 手套 + 棉花糖 + 火苗」：换新棍时整体滑出 / 滑入画面
  group.add(asm);
  asm.add(stick);
  // 握棍的手套
  const glove = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshLambertMaterial({ color: '#6a5844', emissive: '#1a120a' }));
  glove.scale.set(1, 0.9, 1.5);
  asm.add(glove);
  // 前臂：袖子从画面右下角伸到手套——换棍时整条手臂连同棍子一起滑出 / 滑入，不会有东西凭空冒出来
  const sleeveMat = new THREE.MeshLambertMaterial({ color: '#6d6a4e', emissive: '#6d6a4e', emissiveIntensity: 0.1 });
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.062, 1, 10).rotateX(Math.PI / 2), sleeveMat);
  asm.add(sleeve);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.014, 6, 14), new THREE.MeshLambertMaterial({ color: '#3b2a1e', emissive: '#1a0f08' }));
  asm.add(cuff);

  // 棉花糖：圆柱形的小软垫（胶囊近似），轴线沿棍子方向
  const mmMat = new THREE.MeshLambertMaterial({ color: '#f4efe2', emissive: '#f4efe2', emissiveIntensity: 0.28 });
  const mm = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.04, 6, 12).rotateX(Math.PI / 2), mmMat);
  mm.add(body);
  asm.add(mm);
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  flame.visible = false;
  flame.raycast = () => undefined;
  asm.add(flame);

  const A = new THREE.Vector3(); // 握棍的手（来自人物的右手，相机坐标）
  const CLOSE = new THREE.Vector3(0.17, -0.16, -0.52); // 待机时棉花糖停靠的位置：离自己近一些、在右下方
  let settle = 0;
  const REST = new THREE.Vector3(); // 静止时的棉花糖位置（来自人物手里那根棍的顶端，相机坐标）
  const ARM_BACK = new THREE.Vector3(0.2, -0.62, 0.34); // 手 → 肘（相机坐标：右下方、靠近镜头）
  const elbow = new THREE.Vector3();
  const armDir = new THREE.Vector3();
  const shownColor = new THREE.Color('#f4efe2');
  const SWAP_OFFSET = new THREE.Vector3(0.5, -0.65, 0.12); // 换棍时棍子滑出的方向（右下）
  const MOUTH = new THREE.Vector3(0, -0.075, -0.2); // 吃的时候送到这里
  const over = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const dirV = new THREE.Vector3();
  const handle = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const tmpC = new THREE.Color();

  let holding = false;
  let e = 0; // 伸出程度
  let c = 0; // 烤制程度
  let present = true;
  let eatT = -1; // ≥0 吃的动画进行中
  let swap = 0; // 0 正常；1 空棍滑出；2 等待；3 新棍滑入
  let swapK = 1; // 1 = 棍在画面里
  let wait = 0;
  let showK = 0;
  let sizzle: Sizzle | null = null;
  let eatState: EatState = 'raw';

  const stopSizzle = (): void => { sizzle?.stop(); sizzle = null; };

  const update: Roast['update'] = (dt, t, active, camera, firePoint, handW, tipW) => {
    dt = Math.min(dt, 0.05);
    // 进入：镜头到位的那一刻与人物手里的棍子无缝交接（两者位置、颜色一致）；
    // 退出：先把棍子收回嘴边（或把吃 / 换棍的动作做完），再交还给人物手里的那一根
    if (active) { showK = 1; group.visible = true; }
    else {
      holding = false; stopSizzle();
      const busy = e > 0.03 || eatT >= 0 || swap !== 0 || settle > 0.02;
      if (group.visible && !busy) { group.visible = false; showK = 0; e = 0; }
      if (!group.visible) return;
    }
    group.position.y = 0;

    // 伸缩：按住 → 1，松开 → 0；吃的时候不能伸
    const goal = holding && present && eatT < 0 && swap === 0 ? 1 : 0;
    e += (goal - e) * Math.min(1, dt * (goal > e ? 3.2 : 4.5));
    if (Math.abs(goal - e) < 0.002) e = goal;
    const ee = e * e * (3 - 2 * e);

    // 视线方向上的"火焰上方"点
    camera.updateMatrixWorld();
    A.copy(handW); camera.worldToLocal(A);
    REST.copy(tipW); camera.worldToLocal(REST);
    // 交接完成后，待机的棉花糖从人物手里的位置平滑拉近到自己面前；退出前先送回去再交还
    settle += ((active ? 1 : 0) - settle) * Math.min(1, dt * 3.2);
    REST.lerp(CLOSE, settle * settle * (3 - 2 * settle));
    over.copy(firePoint).applyMatrix4(camera.matrixWorldInverse).normalize().multiplyScalar(1.4);
    tip.lerpVectors(REST, over, ee);
    // 手持的细微晃动；伸到火上时热气让它微微颤
    const hot = e > 0.9;
    tip.x += Math.sin(t * 1.3) * 0.004 + (hot ? Math.sin(t * 7.1) * 0.003 : 0);
    tip.y += Math.sin(t * 1.7) * 0.004 + (hot ? Math.sin(t * 9.3) * 0.003 : 0);

    // 烤：只有伸到火上才升温；颜色是 c 的连续函数，松手后 c 不再变
    if (present && hot && holding) {
      c = Math.min(1, c + dt / (c < 0.46 ? 5.0 : c < 0.8 ? 4.2 : 3.0));
    }
    // 嘴边的"吃"动画；吃完后空棍滑向右下角画外，伸手"掏"出一根插着新棉花糖的棍子滑回来
    let scale = 1;
    if (eatT >= 0) {
      eatT += dt / 0.55;
      const k = Math.min(1, eatT);
      tip.lerp(MOUTH, k * k * (3 - 2 * k));
      scale = 1 - 0.85 * Math.max(0, (k - 0.35) / 0.65);
      if (eatT >= 1) { eatT = -1; present = false; swap = 1; }
    }
    if (swap === 1) { swapK -= dt / 0.5; if (swapK <= 0) { swapK = 0; swap = 2; wait = 0.45; } }
    else if (swap === 2) { wait -= dt; if (wait <= 0) { swap = 3; present = true; c = 0; sfx.fresh(); } }
    else if (swap === 3) { swapK += dt / 0.65; if (swapK >= 1) { swapK = 1; swap = 0; } }
    const sk = swapK * swapK * (3 - 2 * swapK);
    asm.position.copy(SWAP_OFFSET).multiplyScalar(1 - sk);

    // 滋滋声：伸在火上时才有，越焦越尖
    if (active && present && hot && holding) {
      if (!sizzle) sizzle = sfx.sizzle();
      sizzle.set(0.25 + 0.75 * c);
    } else stopSizzle();

    // —— 摆放：棍子（手 → 棉花糖，向后延伸到画面外）——
    dirV.copy(tip).sub(A).normalize();
    handle.copy(A).addScaledVector(dirV, -0.65);
    const end = tip.clone().addScaledVector(dirV, 0.05);
    mid.copy(handle).add(end).multiplyScalar(0.5);
    stick.position.copy(mid);
    stick.scale.z = handle.distanceTo(end);
    stick.quaternion.setFromUnitVectors(Z_AXIS, dirV);
    glove.position.copy(A);
    glove.quaternion.copy(stick.quaternion);
    // 前臂：从手套向右下后方（画外）延伸
    elbow.copy(A).add(ARM_BACK);
    armDir.copy(A).sub(elbow);
    const armLen = armDir.length();
    armDir.divideScalar(armLen);
    sleeve.position.copy(elbow).addScaledVector(armDir, armLen / 2);
    sleeve.scale.z = armLen;
    sleeve.quaternion.setFromUnitVectors(Z_AXIS, armDir);
    cuff.position.copy(A).addScaledVector(armDir, -0.07);
    cuff.quaternion.copy(sleeve.quaternion);

    // 棉花糖：位置、朝向、颜色、受热膨胀/焦后收缩
    mm.visible = present && scale > 0.01;
    mm.position.copy(tip);
    mm.quaternion.copy(stick.quaternion);
    const swell = 1 + 0.1 * Math.sin(Math.min(1, c / 0.55) * Math.PI * 0.5) - 0.12 * THREE.MathUtils.smoothstep(c, 0.7, 1);
    mm.scale.setScalar(scale * swell * 1.25);
    cookColor(c, tmpC);
    mmMat.color.copy(tmpC);
    shownColor.copy(tmpC);
    // 自发光：随自身颜色（夜里也读得出来）+ 受热时的橙红辉光，焦炭时炭块内部透出暗红
    const glow = hot && holding ? 0.35 : 0.08;
    mmMat.emissive.copy(tmpC).multiplyScalar(0.62).lerp(tmpC.set('#ff6a20'), glow * (c > 0.8 ? 0.8 : 0.4) + 0);
    mmMat.emissiveIntensity = 0.6 + glow;
    // 烤到焦炭还不收手：棉花糖着火，冒一小朵火苗
    const burning = present && holding && hot && c > 0.97;
    flame.visible = burning;
    if (burning) {
      flame.position.copy(tip).add(new THREE.Vector3(0, 0.05, 0));
      const f = 0.11 + 0.025 * Math.sin(t * 17) + 0.015 * Math.sin(t * 29);
      flame.scale.set(f, f * 1.5, 1);
    }
    eatState = c < 0.3 ? 'raw' : c < 0.72 ? 'golden' : 'charred';
  };

  return {
    group,
    update,
    press: (instant = false) => { holding = true; if (instant) e = 1; },
    setCook: (v) => { c = v; },
    release: () => { holding = false; },
    eat: () => {
      // 只有缩回到嘴边、手里有糖、没在吃的时候才能吃
      if (!present || eatT >= 0 || swap !== 0 || e > 0.12 || showK < 0.9) return;
      eatT = 0;
      sfx.eat(eatState);
    },
    get extend() { return e; },
    get color() { return shownColor; },
    get present() { return present; },
    get shown() { return group.visible; },
  };
}
