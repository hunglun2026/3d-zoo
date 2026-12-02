// 任務進行：把 missions.ts（資料與判斷）接到畫面（任務面板、小地圖目標點、導覽員字幕）。walker.ts 開始散步時 start、每格 update。
import type { Vec2 } from "../data/geom";
import type { Landmarks } from "../world/zoneScene";
import type { Hud } from "../ui/hud";
import { HUD_TEXT } from "../ui/hudText";
import { createMissionView } from "../ui/missionView";
import { isDone, runMission, zoneTour, type MissionRunner } from "./missions";

const DONE_HIDE = 6; // 任務完成後面板留幾秒（秒）

export interface MissionFlow {
  /** 進行中的任務（沒有或已做完過就是 null；測試用） */
  readonly current: MissionRunner | null;
  start(): void;
  update(dt: number, at: Vec2): void;
  dispose(): void;
}

export function createMissionFlow(zoneKey: string, marks: Landmarks, hud: Hud): MissionFlow {
  const view = createMissionView();
  const tour = zoneTour(zoneKey, marks);
  let mission: MissionRunner | null = null, hideAt = -1;
  const showStep = (): void => {
    const s = mission?.step;
    if (!mission || !s) return;
    view.show(mission.mission.title, s.text);
    hud.setTarget(s.at);
  };
  return {
    get current() { return mission; },
    start() {
      if (!tour || isDone(tour.id) || mission) return;
      mission = runMission(tour);
      showStep();
    },
    update(dt, [x, z]) {
      if (hideAt > 0 && (hideAt -= dt) <= 0) view.hide();
      if (!mission?.step) return;
      const ev = mission.update(x, z);
      if (ev === "step") {
        hud.say(HUD_TEXT.guide, `${HUD_TEXT.mission.stepDone}${mission.step?.text ?? ""}`);
        showStep();
      } else if (ev === "done") {
        hud.say(HUD_TEXT.guide, mission.mission.doneText);
        view.show(mission.mission.title, mission.mission.doneText);
        hud.setTarget(null);
        hideAt = DONE_HIDE;
      } else if (mission.step) {
        view.distance(Math.hypot(x - mission.step.at[0], z - mission.step.at[1]), dt);
      }
    },
    dispose() { view.dispose(); },
  };
}
