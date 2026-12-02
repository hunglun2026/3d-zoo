// 任務面板（左上，換角色鈕下面）：任務名稱、現在這一步、離目標幾公尺。資料與判斷在 game/missions.ts，這裡只顯示。
import { HUD_TEXT } from "./hudText";

const DIST_EVERY = 0.25; // 距離數字幾秒更新一次（秒）：每格改字會一直閃

export interface MissionView {
  show(title: string, step: string): void;
  /** 每格呼叫：更新距離（公尺） */
  distance(m: number, dt: number): void;
  hide(): void;
  dispose(): void;
}

export function createMissionView(): MissionView {
  const box = document.createElement("div");
  box.className = "mission";
  const head = document.createElement("div");
  head.className = "mission-head";
  const text = document.createElement("div");
  text.className = "mission-step";
  const dist = document.createElement("div");
  dist.className = "mission-dist";
  box.append(head, text, dist);
  document.body.append(box);
  let wait = 0;
  return {
    show(title, step) {
      head.textContent = `${HUD_TEXT.mission.label}｜${title}`;
      text.textContent = step;
      dist.textContent = "";
      wait = 0;
      box.classList.add("on");
    },
    distance(m, dt) {
      if ((wait -= dt) > 0) return;
      wait = DIST_EVERY;
      dist.textContent = `${HUD_TEXT.mission.left} ${Math.round(m)} ${HUD_TEXT.mission.meters}`;
    },
    hide() { box.classList.remove("on"); },
    dispose() { box.remove(); },
  };
}
