// 滑板挑戰（資料與記錄，不碰畫面）：在館區路網挑一段 COURSE_LEN 長、轉彎不急的步道當賽道，沿路每 STAR_GAP 一顆星星，
// 起點、終點各一個拱門。成績先比星星數、再比時間，每個館區前 RANK_KEEP 名記在 localStorage（只在這台電腦）。
import type { Rect, Vec2 } from "../data/geom";
import { hash01 } from "../data/random";
import type { PathGraph } from "./pathGraph";

const COURSE_LEN = [80, 150] as const; // 賽道長度範圍（公尺）：滑板 10 公尺／秒，約 10～15 秒
const MAX_TURN = Math.PI / 3;          // 賽道上每個轉角最多轉多少（弧度）：太急會滑出去
const EDGE = 6;                         // 賽道離館區範圍邊界至少多遠（公尺）
const STAR_GAP = 7;                     // 星星間距（公尺）
const STAR_END = 5;                     // 起點、終點前後幾公尺不放星星（拱門那裡）
const TIME_SPEED = 6;                   // 時間上限＝長度 ÷ 這個速度（公尺／秒）＋ TIME_EXTRA
const TIME_EXTRA = 10;
const TRIES = 80;                       // 最多試幾個起點
const STORE_KEY = "3dzoo-skate";        // localStorage：{ 館區代號: 成績[] }
export const RANK_KEEP = 5;

export interface Course {
  points: Vec2[];   // 賽道折線（起點到終點）
  stars: Vec2[];
  length: number;   // 公尺
  timeLimit: number; // 秒
}

export interface SkateRecord { stars: number; time: number; at: number } // at：哪時候（毫秒時間戳）

/** 挑賽道：用館區代號當種子打亂起點，每個路口挑最直的那條走，長度夠、轉彎不急、都在範圍裡、ok 站得住的第一條 */
export function pickCourse(zoneKey: string, g: PathGraph, area: Rect, ok: (x: number, z: number) => boolean): Course | null {
  const inside = (p: Vec2): boolean => p[0] > area.x0 + EDGE && p[0] < area.x1 - EDGE && p[1] > area.z0 + EDGE && p[1] < area.z1 - EDGE;
  const starts = g.nodes.map((_, i) => ({ i, k: hash01(`${zoneKey}-skate`, i) })).filter((s) => inside(g.nodes[s.i])).sort((a, b) => a.k - b.k);
  for (const { i: s } of starts.slice(0, TRIES)) {
    for (const first of g.adj[s]) {
      const pts = walkStraight(g, s, first, inside);
      if (!pts) continue;
      const length = lengthOf(pts);
      if (length < COURSE_LEN[0] || !sampled(pts, 2).every(([x, z]) => ok(x, z))) continue;
      return { points: pts, stars: sampled(pts, STAR_GAP, STAR_END), length, timeLimit: Math.round(length / TIME_SPEED + TIME_EXTRA) };
    }
  }
  return null;
}

/** 從 a 往 b 一路挑最直的鄰居走，走到 COURSE_LEN[1] 為止；轉太急、走出範圍、走回頭就停在那裡 */
function walkStraight(g: PathGraph, a: number, b: number, inside: (p: Vec2) => boolean): Vec2[] | null {
  const path = [a, b], seen = new Set(path);
  if (!inside(g.nodes[b])) return null;
  let len = dist(g.nodes[a], g.nodes[b]);
  while (len < COURSE_LEN[1]) {
    const prev = g.nodes[path[path.length - 2]], cur = g.nodes[path[path.length - 1]];
    let best = -1, bestTurn = Infinity;
    for (const n of g.adj[path[path.length - 1]]) {
      if (seen.has(n) || !inside(g.nodes[n])) continue;
      const t = turn(prev, cur, g.nodes[n]);
      if (t < bestTurn) { bestTurn = t; best = n; }
    }
    if (best < 0 || bestTurn > MAX_TURN) break;
    const add = dist(cur, g.nodes[best]);
    if (len + add > COURSE_LEN[1]) break;
    path.push(best); seen.add(best); len += add;
  }
  return path.map((n) => g.nodes[n]);
}

/** 沿折線每 step 公尺一個點（頭尾各留 margin） */
function sampled(pts: Vec2[], step: number, margin = 0): Vec2[] {
  const out: Vec2[] = [], total = lengthOf(pts);
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = dist(a, b);
    for (let s = Math.ceil((walked + margin) / step) * step - walked; s <= l; s += step) {
      if (walked + s > total - margin) break;
      out.push([a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l]);
    }
    walked += l;
  }
  return out;
}

function dist(a: Vec2, b: Vec2): number { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
function lengthOf(pts: Vec2[]): number { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; }
/** a→b→c 在 b 轉了多少（弧度，0＝直走） */
function turn(a: Vec2, b: Vec2, c: Vec2): number {
  const u = Math.atan2(b[0] - a[0], b[1] - a[1]), v = Math.atan2(c[0] - b[0], c[1] - b[1]);
  return Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u)));
}

/** 這個館區的前幾名（星星多的在前，一樣多比時間短的） */
export function records(zoneKey: string): SkateRecord[] {
  return read()[zoneKey] ?? [];
}

/** 加一筆成績：回傳名次（1 起算；沒進前幾名回 null） */
export function addRecord(zoneKey: string, rec: SkateRecord): number | null {
  const all = read();
  const list = [...(all[zoneKey] ?? []), rec].sort((a, b) => b.stars - a.stars || a.time - b.time).slice(0, RANK_KEEP);
  all[zoneKey] = list;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { /* 存不了：這次的成績只顯示不記 */ }
  const i = list.indexOf(rec);
  return i >= 0 ? i + 1 : null;
}

/** 讀回來先檢查：只留欄位對的成績 */
function read(): { [zone: string]: SkateRecord[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const out: { [zone: string]: SkateRecord[] } = {};
    for (const [k, v] of Object.entries(raw as { [k: string]: unknown })) {
      if (!Array.isArray(v)) continue;
      out[k] = v.filter((r): r is SkateRecord => !!r && typeof r === "object" && Number.isFinite((r as SkateRecord).stars) && Number.isFinite((r as SkateRecord).time) && Number.isFinite((r as SkateRecord).at)).slice(0, RANK_KEEP);
    }
    return out;
  } catch {
    return {};
  }
}
