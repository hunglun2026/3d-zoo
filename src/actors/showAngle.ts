// 選角色時玩家面向哪裡：鏡頭在玩家斜前方拍，出生點旁邊常有告示牌、牆、樹幹擋掉半個畫面。
// 試 12 個方向，從那個方向的鏡頭位置往畫面左右掃幾條水平射線（地圖上的 2D，用碰撞資料：牌子、樹幹、長椅是圓，建築是外框），
// 數有幾條在到玩家之前就撞到東西，挑最少的；一樣少就挑最接近原本（沿步道）的方向。
import type { Vec2 } from "../data/geom";
import type { Circle } from "../world/zoneScene";

const TRIES = 12;      // 試幾個方向（每 30°）
const RAYS = 9;        // 畫面左右掃幾條
const MARGIN = 0.3;    // 撞到的點比玩家遠這麼多以內也算擋（公尺）：擋在玩家正旁邊的也是一大塊
const TURN_COST = 0.1; // 每偏離原本方向 1 弧度扣幾條射線的分（同分時留在步道方向）

/** 射線（起點 o、方向 d 長度 1）撞到圓的距離，沒撞到回 Infinity */
function hitCircle(o: Vec2, d: Vec2, c: Circle): number {
  const fx = o[0] - c.x, fz = o[1] - c.z;
  const b = fx * d[0] + fz * d[1], cc = fx * fx + fz * fz - c.r * c.r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : cc < 0 ? 0 : Infinity; // 起點在圓裡面＝馬上撞到
}

/** 射線撞到線段 a→b 的距離 */
function hitSegment(o: Vec2, d: Vec2, a: Vec2, b: Vec2): number {
  const ex = b[0] - a[0], ez = b[1] - a[1];
  const den = d[0] * ez - d[1] * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const ax = a[0] - o[0], az = a[1] - o[1];
  const t = (ax * ez - az * ex) / den, s = (ax * d[1] - az * d[0]) / den;
  return t >= 0 && s >= 0 && s <= 1 ? t : Infinity;
}

/**
 * at：玩家位置；yaw：原本的朝向；camOffset：鏡頭在玩家朝向再轉多少（followCam 的 yaw 定義）；
 * dist：鏡頭離玩家多遠；hfov：水平視角（弧度）。回傳玩家該面向的 yaw。
 */
export function clearestYaw(at: Vec2, yaw: number, camOffset: number, dist: number, hfov: number, circles: Circle[], rings: Vec2[][]): number {
  let best = yaw, bestScore = Infinity;
  for (let k = 0; k < TRIES; k++) {
    const turn = (k <= TRIES / 2 ? k : k - TRIES) * (Math.PI * 2 / TRIES); // 0、+30°、-30°… 輪流往兩邊
    const y = yaw + turn, cy = y + camOffset;
    const cam: Vec2 = [at[0] + Math.sin(cy) * dist, at[1] + Math.cos(cy) * dist];
    const look = Math.atan2(at[0] - cam[0], at[1] - cam[1]);
    let blocked = 0;
    for (let i = 0; i < RAYS; i++) {
      const a = look + (i / (RAYS - 1) - 0.5) * hfov;
      const d: Vec2 = [Math.sin(a), Math.cos(a)];
      let near = Infinity;
      for (const c of circles) near = Math.min(near, hitCircle(cam, d, c));
      for (const r of rings) for (let j = 0; j < r.length; j++) near = Math.min(near, hitSegment(cam, d, r[j], r[(j + 1) % r.length]));
      if (near < dist + MARGIN) blocked++;
    }
    const score = blocked + Math.abs(turn) * TURN_COST;
    if (score < bestScore) { bestScore = score; best = y; }
  }
  return best;
}
