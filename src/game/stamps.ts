// 尋寶集章（資料與記錄，不碰畫面）：每個館區藏 STAMPS_PER_ZONE 個章，位置從候選地點（長椅旁、樹下、牌子旁、
// 圍欄外、步道盡頭、館內）用館區代號當種子挑，彼此相隔 MIN_GAP 以上，每次載入一樣。
// 撿到的記在 localStorage；任一館區集滿就解鎖金色、銀色衣服（outfits.ts 的最後兩色）。
import type { Vec2 } from "../data/geom";
import { hash01 } from "../data/random";

export const STAMPS_PER_ZONE = 5;
const MIN_GAP = [25, 15, 8] as const; // 章彼此至少相隔（公尺）：候選地點不夠時一階一階放寬
const STORE_KEY = "3dzoo-stamps";      // localStorage：{ 館區代號: [撿到的章編號] }

export interface StampSpot { id: number; at: Vec2 }

/** 從候選地點挑章的位置：用館區代號打亂順序，依序挑離已選的都夠遠的 */
export function placeStamps(zoneKey: string, candidates: Vec2[]): StampSpot[] {
  const order = candidates.map((p, i) => ({ p, k: hash01(`${zoneKey}-stamp`, i) })).sort((a, b) => a.k - b.k).map((c) => c.p);
  const picked: Vec2[] = [];
  for (const gap of MIN_GAP) {
    for (const p of order) {
      if (picked.length >= STAMPS_PER_ZONE) break;
      if (picked.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= gap)) picked.push(p);
    }
    if (picked.length >= STAMPS_PER_ZONE) break;
  }
  return picked.map((at, id) => ({ id, at }));
}

/** 這個館區撿到哪幾個 */
export function collected(zoneKey: string): number[] {
  return read()[zoneKey] ?? [];
}

/** 撿到一個：回傳這個館區現在撿到幾個、這一個是不是剛好讓獎勵解鎖 */
export function collect(zoneKey: string, id: number): { count: number; unlockedNow: boolean } {
  const all = read(), had = colorsUnlocked(all);
  const list = all[zoneKey] ?? [];
  if (!list.includes(id)) all[zoneKey] = [...list, id];
  try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { /* 存不了：這次玩完就忘記，不影響遊戲 */ }
  return { count: all[zoneKey].length, unlockedNow: !had && colorsUnlocked(all) };
}

/** 任一館區集滿就解鎖金色、銀色衣服 */
export function colorsUnlocked(all = read()): boolean {
  return Object.values(all).some((ids) => ids.length >= STAMPS_PER_ZONE);
}

/** 讀回來先檢查：每個館區只留合法的章編號 */
function read(): Record<string, number[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(v)) out[k] = [...new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < STAMPS_PER_ZONE))];
    }
    return out;
  } catch {
    return {};
  }
}
