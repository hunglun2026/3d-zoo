// 換館區的交接資料：換館區前存起來（sessionStorage，關掉分頁就消失），整頁重新載入後讀出來，
// 角色在交接點出生、面向 yaw。有交接資料就不出選角色畫面（用上次選的角色）。
import type { Vec2 } from "../data/geom";

const KEY = "3dzoo-handoff";

export interface Handoff {
  zone: string; // 要載入的館區
  at: Vec2;     // 出生點
  yaw: number;  // 面向
}

export function saveHandoff(h: Handoff): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(h)); } catch { /* 存不了：載入後從館區中心開始，頂多再選一次角色 */ }
}

/** 看一下有沒有交接資料（不清掉；載入畫面顯示「前往〇〇」用） */
export function peekHandoff(): Handoff | null {
  try {
    const h = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Handoff | null;
    return h && typeof h.zone === "string" && Array.isArray(h.at) && h.at.length === 2 && Number.isFinite(h.yaw) ? h : null;
  } catch {
    return null;
  }
}

/** 讀出來就清掉；資料不是給這個館區的就當沒有 */
export function takeHandoff(zone: string): Handoff | null {
  const h = peekHandoff();
  try { sessionStorage.removeItem(KEY); } catch { /* 清不掉也沒關係，下次 zone 對不上就不用 */ }
  return h && h.zone === zone ? h : null;
}
