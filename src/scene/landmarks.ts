import * as THREE from 'three';

/**
 * 场景中的关键地点。镜头系统（P4）据此规划机位，物件建造也用同一份坐标，
 * 保证"镜头去的地方"和"物件摆的地方"始终一致。坐标为世界坐标，y 在建造时按地形高度补。
 */
export const LANDMARKS = {
  fire: new THREE.Vector3(0, 0, 0),
  /** 留声机（播放详情页的目标） */
  gramophone: new THREE.Vector3(3.1, 0, 3.0),
  /** 笔记本（评语页的目标） */
  notebook: new THREE.Vector3(-3.0, 0, 2.8),
  /** 小屋中心；小屋正面朝向火堆 */
  cabin: new THREE.Vector3(-10.6, 0, -9.0),
  /** 占位人物所坐的原木；人物始终正对火堆 */
  seat: new THREE.Vector3(-2.2, 0, -3.0),
} as const;

/** 营地左侧的小水塘（椭圆，半轴 rx/rz）。地形在此处下凹，水面是一张略高于凹底的着色器面片。 */
export const POND = { x: -6.3, z: -2.5, rx: 2.2, rz: 1.3 } as const;

/** 小屋门前的踏步位置：从这里到火堆踩出一条小径。 */
export const CABIN_DOOR = LANDMARKS.cabin.clone()
  .addScaledVector(new THREE.Vector3(-LANDMARKS.cabin.x, 0, -LANDMARKS.cabin.z).normalize(), 5.6);

/** 需要避开树木的圆形禁区（小屋、瞭望塔、营地中心的小径）。 */
export const EXCLUSIONS: ReadonlyArray<{ x: number; z: number; r: number }> = [
  { x: LANDMARKS.cabin.x, z: LANDMARKS.cabin.z, r: 11 },
  { x: CABIN_DOOR.x * 0.5, z: CABIN_DOOR.z * 0.5, r: 5 },
  { x: 17, z: -17, r: 6 }, // 瞭望塔
];
