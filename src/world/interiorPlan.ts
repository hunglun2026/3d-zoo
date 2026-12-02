// 走得進去的建築：室內配置（純計算，不碰 three）。從建築外框算出：
// 門（門外地面跟地板差不多高的牆裡，離步道最近的那面；立面門那一格）、地板與天花板高（地板高過館內所有地形，坡地不會從地板冒出來；門外一塊平台當台階）、牆厚往內縮的室內外框、
// 一道跟門那面牆平行的玻璃牆（前面是參觀大廳、後面是動物室內展場）、
// 大廳裡的長椅（面向玻璃）、天花板燈、介紹牆、紀念品店的位置，以及碰撞用的牆段。
import { bboxOf, clipRingHalfPlane, distToPolyline, distToSegment, lineInsideRing, normalizeRing, offsetRing, outwardNormal, pointInRing, type Vec2 } from "../data/geom";
import type { WallSeg } from "../data/walls";
import type { HeightFn } from "./elevation";
import { doorBay } from "./facade";

export const WALL_T = 0.35;   // 牆厚（公尺）：外牆往內縮這麼多是室內牆面
const CEIL_H = 4.2;           // 天花板高（公尺）：一樓挑高，大人小孩都不覺得壓迫
const ROOF_KEEP = 0.6;        // 天花板至少比屋頂低多少（公尺），不然會穿出屋頂
export const DOOR_H = 2.8;    // 門洞高（公尺）：比一般門 2.1 高，像展館的大門
const MIN_DOOR_WALL = 5;      // 門那面牆至少多長（公尺）
const MAX_STEP = 0.35;        // 門外地面跟地板最多差多少（公尺）：大約一階台階；坡地上的建築門要開在高的那側
const DOOR_OUT = 1.5;         // 量門外地面的點離牆多遠（公尺）
const FLOOR_LIFT = 0.03;      // 地板比館內最高的地形再高多少（公尺）
const FLOOR_SAMPLE = 1;       // 量館內地形最高點的格距（公尺），比地形網格 2 公尺細
const LANDING = { extra: 1.0, depth: 1.6 } as const; // 門外平台：比門洞寬多少、往外伸多深（公尺）
const GLASS_AT = 0.5;         // 玻璃牆切在從門往裡深度的幾成：前面參觀、後面展場
const GLASS_HALF = 0.15;      // 玻璃牆（含下面的矮牆）半個厚度（公尺），碰撞用
const BENCH_BACK = 2.6;       // 長椅離玻璃多遠（公尺）：中間留走道，坐著也看得到大貓熊
const BENCH_GAP = 4.5;        // 長椅間距（公尺）
const WALL_KEEP = 1.4;        // 長椅、燈離牆至少多遠（公尺）
const DOOR_KEEP = 4;          // 長椅離門口至少多遠（公尺），進門不會被擋
const LIGHT_GAP = 4.5;        // 天花板燈的間距（公尺）
const BOARD_W = 6;            // 介紹牆最寬（公尺）
const SHOP_W = 4.2;           // 紀念品店貨架那面牆最寬（公尺）
const SIDE_MIN = 4.5;         // 介紹牆、紀念品店要的牆至少多長（公尺）
const SHOP_FAR = 6;           // 紀念品店離介紹牆至少多遠（公尺），不擠在一起
const PLANTER = { gap: 7, inset: 1.0, keep: 3.5, max: 10 } as const; // 大廳竹子盆栽：沿牆間距、離牆、離門口介紹牆小店長椅多遠、最多幾座（公尺）

export interface WallSpot { a: Vec2; b: Vec2; inward: Vec2 } // 牆上一段（室內牆面上），inward 朝房間裡
export interface Spot { x: number; z: number; yaw: number }   // yaw：正面朝 (sin, cos)

export interface InteriorPlan {
  outer: Vec2[];          // 建築外框（逆時針）
  inner: Vec2[];          // 室內牆面（外框往內縮 WALL_T）
  floorY: number;
  ceilY: number;
  door: { edge: number; s0: number; s1: number; top: number; inward: Vec2; center: Vec2 };
  landing: Vec2[];        // 門外平台（頂面＝地板高，逆時針）
  glass: [Vec2, Vec2][];  // 玻璃牆（可能不只一段：凹進去的外框會把直線切斷）
  hall: Vec2[];           // 參觀大廳地板範圍
  exhibit: Vec2[];        // 動物展場地板範圍
  benches: Spot[];
  lights: Vec2[];
  planters: Vec2[];       // 大廳靠牆的竹子盆栽（大廳太空，2026-12-02）
  board: WallSpot | null;
  shop: WallSpot | null;
  segs: WallSeg[];        // 碰撞：外牆（門口斷開）＋玻璃牆
}

/** 外框（逆時針）＋步道 → 室內配置；找不到夠長的牆開門（MIN_DOOR_WALL）回 null */
export function planInterior(outer: Vec2[], roofY: number, heightAt: HeightFn, paths: { p: Vec2[] }[]): InteriorPlan | null {
  const floorY = Math.max(...[...outer, ...gridIn(outer, FLOOR_SAMPLE)].map(([x, z]) => heightAt(x, z))) + FLOOR_LIFT;
  const edge = pickDoorEdge(outer, paths, floorY, heightAt);
  if (edge < 0) return null;
  const a = outer[edge], b = outer[(edge + 1) % outer.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const out = outwardNormal(a, b), inward: Vec2 = [-out[0], -out[1]];
  const { s0, s1 } = doorBay(len);
  const sm = (s0 + s1) / 2;
  const center: Vec2 = [a[0] + along[0] * sm, a[1] + along[1] * sm];
  const ceilY = Math.min(floorY + CEIL_H, roofY - ROOF_KEEP);
  const inner = offsetRing(outer, -WALL_T);

  // 玻璃牆：從門往裡的深度切在 GLASS_AT
  const depth = Math.max(...inner.map((q) => (q[0] - center[0]) * inward[0] + (q[1] - center[1]) * inward[1]));
  const g: Vec2 = [center[0] + inward[0] * depth * GLASS_AT, center[1] + inward[1] * depth * GLASS_AT];
  const glass = lineInsideRing(inner, g, along);
  const hall = clipRingHalfPlane(inner, g, inward);
  const exhibit = clipRingHalfPlane(inner, g, [-inward[0], -inward[1]]);

  const nearWall = (p: Vec2, keep: number): boolean => distToPolyline(p, [...inner, inner[0]]) < keep;
  const benches = placeBenches(glass, inward, hall, center, nearWall);
  const lights = gridIn(hall, LIGHT_GAP).filter((p) => !nearWall(p, WALL_KEEP * 0.7));
  const { board, shop } = pickSideWalls(inner, edge, g, inward);
  const mid = (w: WallSpot | null): Vec2[] => (w ? [[(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]] : []);
  const planters = placePlanters(inner, edge, g, inward, [center, ...mid(board), ...mid(shop), ...benches.map((b): Vec2 => [b.x, b.z])]);
  return {
    outer, inner, floorY, ceilY,
    door: { edge, s0, s1, top: floorY + DOOR_H, inward, center },
    landing: landingRing(center, along, out, s1 - s0),
    glass, hall, exhibit, benches, lights, planters, board, shop,
    segs: [...outerSegs(outer, edge, s0, s1), ...glass.map(([p, q]) => ({ a: p, b: q, half: GLASS_HALF }))],
  };
}

/**
 * 門開在哪面牆：夠長的牆，門外地面跟地板差 MAX_STEP 以內的裡面挑離步道最近的（一樣近挑長的）；
 * 沒有一面差得夠小，就挑差最少的。都太短回 -1
 */
function pickDoorEdge(ring: Vec2[], paths: { p: Vec2[] }[], floorY: number, heightAt: HeightFn): number {
  let best = -1, bestScore = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < MIN_DOOR_WALL) return;
    const n = outwardNormal(a, b), m: Vec2 = [(a[0] + b[0]) / 2 + n[0] * DOOR_OUT, (a[1] + b[1]) / 2 + n[1] * DOOR_OUT];
    const step = Math.abs(floorY - heightAt(m[0], m[1]));
    const d = paths.length ? Math.min(...paths.map((p) => distToPolyline(m, p.p))) : 0;
    const score = step <= MAX_STEP ? d - len * 0.01 : 1e6 + step; // 台階太高的只在全部都太高時才選
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

/** 門外平台：門口中心往外，寬＝門洞＋LANDING.extra、深 LANDING.depth（逆時針） */
function landingRing(c: Vec2, along: Vec2, out: Vec2, doorW: number): Vec2[] {
  const hw = (doorW + LANDING.extra) / 2, d = LANDING.depth;
  const at = (u: number, v: number): Vec2 => [c[0] + along[0] * u + out[0] * v, c[1] + along[1] * u + out[1] * v];
  return normalizeRing([at(-hw, 0), at(hw, 0), at(hw, d), at(-hw, d)]);
}

/** 外牆碰撞：中心線在外框往內半個牆厚，門那面牆在門洞處斷開 */
function outerSegs(outer: Vec2[], door: number, s0: number, s1: number): WallSeg[] {
  const half = WALL_T / 2, mid = offsetRing(outer, -half), segs: WallSeg[] = [];
  mid.forEach((p, i) => {
    const q = mid[(i + 1) % mid.length];
    if (i !== door) { segs.push({ a: p, b: q, half }); return; }
    // 門洞兩端：外框上的點往內推半個牆厚，落在中心線上
    const a = outer[i], b = outer[(i + 1) % outer.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = outwardNormal(a, b), at = (s: number): Vec2 => [a[0] + ((b[0] - a[0]) * s) / len - n[0] * half, a[1] + ((b[1] - a[1]) * s) / len - n[1] * half];
    segs.push({ a: p, b: at(s0), half }, { a: at(s1), b: q, half });
  });
  return segs;
}

/** 玻璃前一排長椅，面向玻璃；離牆、離門口太近的不放 */
function placeBenches(glass: [Vec2, Vec2][], inward: Vec2, hall: Vec2[], door: Vec2, nearWall: (p: Vec2, keep: number) => boolean): Spot[] {
  const yaw = Math.atan2(inward[0], inward[1]);
  const out: Spot[] = [];
  for (const [p, q] of glass) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.floor(len / BENCH_GAP);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = p[0] + (q[0] - p[0]) * t - inward[0] * BENCH_BACK, z = p[1] + (q[1] - p[1]) * t - inward[1] * BENCH_BACK;
      if (!pointInRing([x, z], hall) || nearWall([x, z], WALL_KEEP) || Math.hypot(x - door[0], z - door[1]) < DOOR_KEEP) continue;
      out.push({ x, z, yaw });
    }
  }
  return out;
}

/** 大廳這一側（整面牆都在玻璃前面）的室內牆，每隔 PLANTER.gap 公尺離牆 inset 放一座；離 avoid 太近的跳過 */
function placePlanters(inner: Vec2[], door: number, g: Vec2, inward: Vec2, avoid: Vec2[]): Vec2[] {
  const front = (p: Vec2): boolean => (p[0] - g[0]) * inward[0] + (p[1] - g[1]) * inward[1] < -1;
  const out: Vec2[] = [];
  inner.forEach((a, i) => {
    const b = inner[(i + 1) % inner.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (i === door || !front(a) || !front(b) || len < PLANTER.gap) return;
    const n = outwardNormal(a, b), k = Math.floor(len / PLANTER.gap);
    for (let j = 0; j < k; j++) {
      const t = (j + 0.5) / k;
      const p: Vec2 = [a[0] + (b[0] - a[0]) * t - n[0] * PLANTER.inset, a[1] + (b[1] - a[1]) * t - n[1] * PLANTER.inset];
      if (avoid.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < PLANTER.keep)) continue;
      out.push(p);
    }
  });
  return out.slice(0, PLANTER.max);
}

/** 多邊形裡每隔 gap 公尺一個點（格子對齊外接矩形的中心） */
function gridIn(ring: Vec2[], gap: number): Vec2[] {
  const r = bboxOf(ring), out: Vec2[] = [];
  const nx = Math.floor((r.x1 - r.x0) / gap), nz = Math.floor((r.z1 - r.z0) / gap);
  const ox = (r.x0 + r.x1 - nx * gap) / 2, oz = (r.z0 + r.z1 - nz * gap) / 2;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const p: Vec2 = [ox + i * gap, oz + j * gap];
    if (pointInRing(p, ring)) out.push(p);
  }
  return out;
}

/** 介紹牆、紀念品店：大廳這一側（整面牆都在玻璃前面）夠長的室內牆，介紹牆挑最長、小店挑離介紹牆夠遠裡最長的 */
function pickSideWalls(inner: Vec2[], door: number, g: Vec2, inward: Vec2): { board: WallSpot | null; shop: WallSpot | null } {
  const front = (p: Vec2): boolean => (p[0] - g[0]) * inward[0] + (p[1] - g[1]) * inward[1] < -1;
  const cands = inner.map((a, i) => ({ a, b: inner[(i + 1) % inner.length], i }))
    .filter(({ a, b, i }) => i !== door && front(a) && front(b) && Math.hypot(b[0] - a[0], b[1] - a[1]) >= SIDE_MIN)
    .sort((x, y) => Math.hypot(y.b[0] - y.a[0], y.b[1] - y.a[1]) - Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]));
  const spot = (c: { a: Vec2; b: Vec2 }, w: number): WallSpot => {
    const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), use = Math.min(w, len - 1), t0 = (len - use) / 2 / len, t1 = 1 - t0;
    const n = outwardNormal(c.a, c.b);
    const at = (t: number): Vec2 => [c.a[0] + (c.b[0] - c.a[0]) * t, c.a[1] + (c.b[1] - c.a[1]) * t];
    return { a: at(t0), b: at(t1), inward: [-n[0], -n[1]] };
  };
  const first = cands[0];
  if (!first) return { board: null, shop: null };
  const board = spot(first, BOARD_W);
  const mid = (s: WallSpot): Vec2 => [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
  const bm = mid(board);
  const second = cands.slice(1).find((c) => distToSegment(bm, c.a, c.b) > SHOP_FAR);
  return { board, shop: second ? spot(second, SHOP_W) : null };
}
