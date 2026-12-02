// 任務：一串「走到某個地點」的步驟。只管資料與判斷（玩家到了沒、輪到第幾步），不碰畫面；畫面在 ui/missionView.ts。
// 現在只有「認識這個館區」（長椅 → 動物的家 → 路口指示牌）；之後其他動物、教學內容用同一套步驟。
// 做完的任務記在 localStorage，下次不再出現。
import type { Vec2 } from "../data/geom";
import type { Landmarks } from "../world/zoneScene";
import { HUD_TEXT } from "../ui/hudText";

const STORE_KEY = "3dzoo-missions"; // localStorage：做完的任務 id（JSON 陣列）
const NEAR_SIGN = 3.2;              // 離牌子多近算到了（公尺）：牌子有碰撞，人走不到正下方
const NEAR_BENCH = 1.6;             // 離長椅多近算到了（公尺）
const NEAR_PEN = 3.5;               // 站在圍欄外多近算到了（公尺，從欄杆算）：欄杆擋住進不去
const TOUR_VERSION = 2;             // 任務內容改了就加 1（2026-12-01 加了看大貓熊），做過舊版的人會再看到新的

export interface Step { text: string; at: Vec2; radius: number }
export interface Mission { id: string; title: string; steps: Step[]; doneText: string }

/** 「認識這個館區」：地標缺哪個就跳過那一步；一步都沒有就回 null。
 * 不放「走到名稱牌」：出生點就在名稱牌旁邊（兩個都是離館區中心最近的步道點），一開始就算完成，沒有意義（實測過）；
 * 名稱牌只當起點，挑離它最近的長椅 */
export function zoneTour(zoneKey: string, marks: Landmarks): Mission | null {
  const t = HUD_TEXT.mission;
  const steps: Step[] = [];
  const from = (): Vec2 | null => (steps.length ? steps[steps.length - 1].at : marks.nameSign);
  const bench = nearest(marks.benches, from());
  if (bench) steps.push({ text: t.toBench, at: bench, radius: NEAR_BENCH });
  if (marks.pen) steps.push({ text: t.toPen, at: marks.pen, radius: marks.penR + NEAR_PEN });
  const finger = nearest(marks.fingers, from());
  if (finger) steps.push({ text: t.toFinger, at: finger, radius: NEAR_SIGN });
  return steps.length ? { id: `tour-${zoneKey}-v${TOUR_VERSION}`, title: t.tourTitle, steps, doneText: t.allDone } : null;
}

export type MissionEvent = "step" | "done" | null;

export interface MissionRunner {
  readonly mission: Mission;
  /** 現在這一步（做完了就是 null） */
  readonly step: Step | null;
  readonly index: number;
  /** 每格呼叫：玩家到了就前進一步，回傳發生什麼事 */
  update(x: number, z: number): MissionEvent;
}

export function runMission(mission: Mission): MissionRunner {
  let index = 0;
  return {
    mission,
    get step() { return mission.steps[index] ?? null; },
    get index() { return index; },
    update(x, z) {
      const s = mission.steps[index];
      if (!s || Math.hypot(x - s.at[0], z - s.at[1]) > s.radius) return null;
      index++;
      if (index < mission.steps.length) return "step";
      markDone(mission.id);
      return "done";
    },
  };
}

export function isDone(id: string): boolean {
  return readDone().includes(id);
}

function markDone(id: string): void {
  const done = readDone();
  if (done.includes(id)) return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify([...done, id])); } catch { /* 存不了：下次再做一次 */ }
}

function readDone(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

function nearest(points: Vec2[], to: Vec2 | null): Vec2 | null {
  if (!points.length) return null;
  if (!to) return points[0];
  return points.reduce((a, b) => (Math.hypot(b[0] - to[0], b[1] - to[1]) < Math.hypot(a[0] - to[0], a[1] - to[1]) ? b : a));
}
