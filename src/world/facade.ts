// 立面排法（純計算，不碰 three）：一面牆切成約 3.5 公尺寬的開間、約 4 公尺高的樓層，每格決定用圖集裡哪一張。
// 規則：門只在一樓、每棟只有一個（最長那面牆的中間）；一面牆不是「整排橫向長窗」就是「直窗與素牆交錯」，
// 偶爾在牆的兩端放落水管。用建築 id 當亂數種子，同一棟每次長得一樣。
import { hash01 } from "../data/random";

export type FacadeCell ="window" | "strip" | "door" | "pipe" | "plain";

export interface FacadeAtlas { cells: Record<FacadeCell, [number, number, number, number]> }

export interface Bay { s0: number; s1: number; y0: number; y1: number; cell: FacadeCell }

const BAY_W = 3.5;      // 開間寬（公尺）
const STOREY_H = 4;     // 樓層高（公尺）
const MIN_BAY = 2.2;    // 比這短的牆只放素牆，窗會被壓得太扁
const RIBBON_P = 0.3;   // 一面牆做成整排橫向長窗的機率
const PIPE_P = 0.25;    // 牆端放落水管的機率

/** 立面範圍切成幾層：回傳每層的分界高度（含頭尾），層數取最接近 STOREY_H 的整數 */
export function storeyLevels(y0: number, y1: number): number[] {
  const n = Math.max(1, Math.round((y1 - y0) / STOREY_H));
  return Array.from({ length: n + 1 }, (_, k) => y0 + ((y1 - y0) * k) / n);
}

/**
 * 一面牆的開間與樓層。len：牆長；y0、y1：立面範圍（底座頂到屋頂）；hasDoor：這面牆的一樓中間放門。
 * 回傳的 s 是沿牆距離（公尺）。
 */
export function layoutWall(id: string, edge: number, len: number, y0: number, y1: number, hasDoor: boolean): Bay[] {
  const lv = storeyLevels(y0, y1);
  if (len < MIN_BAY) return lv.slice(1).map((top, k) => ({ s0: 0, s1: len, y0: lv[k], y1: top, cell: "plain" as const }));
  const n = Math.max(1, Math.round(len / BAY_W));
  const bw = len / n;
  const ribbon = n >= 3 && hash01(id, edge * 7 + 1) < RIBBON_P;
  const pipeAt = hash01(id, edge * 7 + 2) < PIPE_P ? (hash01(id, edge * 7 + 3) < 0.5 ? 0 : n - 1) : -1;
  const doorAt = hasDoor ? doorIndex(n) : -1;
  const bays: Bay[] = [];
  for (let k = 0; k + 1 < lv.length; k++) {
    for (let i = 0; i < n; i++) {
      let cell: FacadeCell;
      if (k === 0 && i === doorAt) cell = "door";
      else if (i === pipeAt && n > 1) cell = "pipe";
      else if (ribbon) cell = "strip";
      else cell = (i + k) % 2 === 0 ? "window" : "plain";
      bays.push({ s0: i * bw, s1: (i + 1) * bw, y0: lv[k], y1: lv[k + 1], cell });
    }
  }
  return bays;
}

/** 門在第幾個開間（中間那格） */
function doorIndex(n: number): number { return Math.floor(n / 2); }

/** 一面長 len 的牆，門那格的沿牆範圍（公尺）；跟 layoutWall 切開間的方式一樣，室內配置用它對準門洞 */
export function doorBay(len: number): { s0: number; s1: number } {
  const n = Math.max(1, Math.round(len / BAY_W)), bw = len / n, i = doorIndex(n);
  return { s0: i * bw, s1: (i + 1) * bw };
}

/** 每棟只有一個門：放在最長的那面牆 */
export function doorEdge(lengths: number[]): number {
  return lengths.reduce((best, l, i) => (l > lengths[best] ? i : best), 0);
}

export async function loadFacadeAtlas(url: string): Promise<FacadeAtlas> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`立面圖集位置表載入失敗：${url} → ${r.status}`);
  return r.json() as Promise<FacadeAtlas>;
}
