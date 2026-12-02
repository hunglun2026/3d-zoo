// 館區之間的門（純計算）：步道穿出館區範圍、外面接著別的館區的地方，在路上往內 GATE_IN 公尺立一座拱門。
// 兩個館區各自算自己的門（範圍不一樣大），從 A 的門走出去，就從 B「通往 A」的那座門走進來。
import type { ZooMap } from "../data/zooMap";
import { zoneRect } from "../data/zooMap";
import { distToPolyline, pointAlong, pointInRing, type Rect, type Vec2 } from "../data/geom";

const GATE_IN = 8;      // 拱門在館區範圍邊緣往內幾公尺（沿步道）：玩家走不出範圍，門要在走得到的地方
const LOOK = 25;        // 穿出範圍後往前看多遠，判斷通往哪個館區（公尺）
const NEAR = 60;        // 往前看的點不在任何館區裡時，離館區外框多近還算通往它（公尺）
const MERGE = 40;       // 通往同一個館區的兩座門離這麼近就只留一座（公尺）：同一條路彎出彎進會算兩次
const SPAWN_IN = 4;     // 從別的館區過來時，出生在門內幾公尺（公尺）：不會一出生就又走出去

/** at：拱門位置；out：往館區外的單位方向（沿步道）；to：通往的館區 */
export interface Gate { at: Vec2; out: Vec2; to: string }

export function zoneGates(map: ZooMap, key: string): Gate[] {
  const zone = map.zones[key];
  if (!zone) return [];
  const r = zoneRect(zone), gates: Gate[] = [];
  for (const path of map.paths) {
    const pts = path.p;
    for (let i = 0; i + 1 < pts.length; i++) {
      const aIn = inRect(pts[i], r), bIn = inRect(pts[i + 1], r);
      if (aIn === bIn) continue;
      // 從穿出點往館區裡面沿步道走：裡面那一端接著同一條路的其他點
      const inner = aIn ? pts.slice(0, i + 1).reverse() : pts.slice(i + 1);
      const outer = aIn ? pts[i + 1] : pts[i];
      const cross = exitPoint(inner[0], outer, r);
      const line = [cross, ...inner];
      const at = pointAlong(line, GATE_IN), back = pointAlong(line, GATE_IN - 1);
      const len = Math.hypot(back[0] - at[0], back[1] - at[1]);
      if (len < 0.5) continue; // 這條路在範圍裡不到 GATE_IN 公尺
      const out: Vec2 = [(back[0] - at[0]) / len, (back[1] - at[1]) / len];
      const d0 = Math.hypot(outer[0] - cross[0], outer[1] - cross[1]) || 1;
      const ahead: Vec2 = [cross[0] + (outer[0] - cross[0]) / d0 * LOOK, cross[1] + (outer[1] - cross[1]) / d0 * LOOK];
      const to = zoneAt(map, ahead, key);
      if (!to || gates.some((g) => g.to === to && Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) < MERGE)) continue;
      gates.push({ at, out, to });
    }
  }
  return gates;
}

/** 從 from 館區走進 to 館區：出生在 to「通往 from」的門內側、面向館內（離 near 最近的那座）；沒有這種門就挑 to 離 near 最近的門 */
export function arriveAt(map: ZooMap, to: string, from: string, near: Vec2): { at: Vec2; yaw: number } | null {
  const gates = zoneGates(map, to);
  const back = gates.filter((g) => g.to === from);
  const pick = closest(back.length ? back : gates, near);
  if (!pick) return null;
  const at: Vec2 = [pick.at[0] - pick.out[0] * SPAWN_IN, pick.at[1] - pick.out[1] * SPAWN_IN];
  return { at, yaw: Math.atan2(-pick.out[0], -pick.out[1]) };
}

/** p 在哪個館區（外框裡）；都不在就挑外框離 p 最近、NEAR 以內的 */
function zoneAt(map: ZooMap, p: Vec2, except: string): string | null {
  let best: string | null = null, bestD = NEAR;
  for (const key of map.zoneOrder) {
    const z = map.zones[key];
    if (!z || key === except) continue;
    if (pointInRing(p, z.poly)) return key;
    const d = distToPolyline(p, [...z.poly, z.poly[0]]);
    if (d < bestD) { bestD = d; best = key; }
  }
  return best;
}

/** 線段 a（範圍內）→ b（範圍外）穿出範圍的那一點 */
function exitPoint(a: Vec2, b: Vec2, r: Rect): Vec2 {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  let t = 1;
  if (dx > 0) t = Math.min(t, (r.x1 - a[0]) / dx); else if (dx < 0) t = Math.min(t, (r.x0 - a[0]) / dx);
  if (dz > 0) t = Math.min(t, (r.z1 - a[1]) / dz); else if (dz < 0) t = Math.min(t, (r.z0 - a[1]) / dz);
  return [a[0] + dx * t, a[1] + dz * t];
}

function closest(gates: Gate[], p: Vec2): Gate | null {
  let best: Gate | null = null, d = Infinity;
  for (const g of gates) {
    const e = Math.hypot(g.at[0] - p[0], g.at[1] - p[1]);
    if (e < d) { d = e; best = g; }
  }
  return best;
}

function inRect(p: Vec2, r: Rect): boolean {
  return p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.z0 && p[1] <= r.z1;
}
