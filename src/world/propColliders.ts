// 街道小物件的碰撞形狀：玩家碰撞只認圓（player.ts 的 pushOut），所以長的東西（長椅、牌子）用一排圓排滿。
// 物件模型都是「正面朝 +z」，旋轉 yaw 後沿著物件寬度的方向是 (cos yaw, -sin yaw)（bins.ts 也是這樣算）。
import type { PropSpot } from "./props";
import { BENCH_FOOT } from "./props";
import { BIN_R } from "./bins";
import { LAMP_BASE_R } from "./lamps";
import type { SignSpot } from "./signs";
import type { Circle } from "./zoneScene";

const ROW_GAP = 0.4;   // 一排圓的圓心間距（公尺）：小於玩家直徑 0.6，才不會從兩個圓中間鑽過去
const SIGN_R = 0.15;   // 牌子那排圓的半徑（公尺）：牌面很薄，只要擋得住就好

export interface PropSet { benches: PropSpot[]; lamps: PropSpot[]; bins: PropSpot[]; signs: SignSpot[] }

export function propColliders(s: PropSet): Circle[] {
  return [
    ...s.benches.flatMap((b) => rowCircles(b.x, b.z, b.yaw, BENCH_FOOT.len, BENCH_FOOT.depth / 2)),
    ...s.lamps.map((l) => ({ x: l.x, z: l.z, r: LAMP_BASE_R })),
    ...s.bins.map((b) => ({ x: b.x, z: b.z, r: BIN_R })),
    ...s.signs.flatMap((g) => rowCircles(g.x, g.z, g.yaw, g.face.w, SIGN_R)),
  ];
}

/** 沿寬度方向排一排半徑 r 的圓，頭尾的圓剛好蓋到物件兩端 */
export function rowCircles(x: number, z: number, yaw: number, width: number, r: number): Circle[] {
  const span = Math.max(0, width - 2 * r);
  const n = Math.max(1, Math.ceil(span / ROW_GAP) + 1);
  const ax = Math.cos(yaw), az = -Math.sin(yaw);
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
    return { x: x + ax * t, z: z + az * t, r };
  });
}
