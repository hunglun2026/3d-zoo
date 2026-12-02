// HUD：右上時間與館區名、載入完的館區開場大字、底部字幕（say）、右下小地圖。只管畫面上的字與框，不碰 3D 場景。
// 樣式在 hud.css。時間跟天空同一個來源（solar.ts 的 taipeiMinutes，#t= 指定時也一致）。
import "./hud.css";
import { taipeiMinutes } from "../render/solar";
import { createMinimap, type Minimap } from "./minimap";
import { HUD_TEXT } from "./hudText";
import type { Rect, Vec2 } from "../data/geom";

const TITLE_SHOW = 3.2;      // 開場大字停多久（秒）
const SAY_PER_CHAR = 0.12;   // 字幕每個字多停幾秒（讀得完）
const SAY_MIN = 3;           // 字幕至少停幾秒
const CLOCK_EVERY = 5;       // 時間幾秒更新一次

export interface Hud {
  /** 館區開場大字：主標（館區名）＋副標 */
  title(main: string, sub: string, color?: string): void;
  /** 底部字幕；who 是說話的人（空字串就只顯示內容） */
  say(who: string, text: string): void;
  update(dt: number, x: number, z: number, camYaw: number, playerYaw: number): void;
  /** 跑步模式的提示（Shift 切換） */
  setRunning(on: boolean): void;
  /** 小地圖上標的任務目標（null＝不標） */
  setTarget(t: Vec2 | null): void;
  /** 小地圖上標的自動走目的地（null＝不標） */
  setGoal(t: Vec2 | null): void;
  /** 小地圖上固定要標的地方（滑板挑戰起點） */
  setSpots(s: Vec2[]): void;
  /** 點小地圖時呼叫（打開大地圖） */
  onMinimapTap(fn: () => void): void;
  dispose(): void;
}

export function createHud(zoneName: string, map: { rect: Rect; paths: { w: number; p: Vec2[] }[]; rings: Vec2[][] } | null): Hud {
  const root = el("div", "hud");
  const corner = el("div", "hud-corner");
  const clock = el("div", "hud-clock");
  const place = el("div", "hud-place", zoneName);
  const run = el("div", "hud-run", HUD_TEXT.running);
  corner.append(clock, place, run);
  const banner = el("div", "hud-title");
  const sub = el("div", "hud-title-sub");
  const main = el("div", "hud-title-main");
  banner.append(sub, main);
  const line = el("div", "hud-say");
  root.append(corner, banner, line);
  const minimap: Minimap | null = map ? createMinimap(map.rect, map.paths, map.rings) : null;
  if (minimap) root.append(minimap.el);
  document.body.append(root);

  let titleLeft = 0, sayLeft = 0, clockLeft = 0;
  let target: Vec2 | null = null;
  let goal: Vec2 | null = null;
  let spots: Vec2[] = [];
  const showClock = (): void => {
    const m = Math.floor(taipeiMinutes());
    clock.textContent = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  showClock();

  return {
    title(text, subText, color = "#ffffff") {
      main.textContent = text;
      sub.textContent = subText;
      main.style.borderBottomColor = color; // 館區代表色只當底線：藍綠色字壓在天空上對比不夠（截圖看過）
      banner.classList.add("on");
      titleLeft = TITLE_SHOW;
    },
    setRunning(on) { run.classList.toggle("on", on); },
    say(who, text) {
      line.replaceChildren(...(who ? [el("b", "", who)] : []), document.createTextNode(text));
      line.classList.add("on");
      sayLeft = Math.max(SAY_MIN, text.length * SAY_PER_CHAR);
    },
    update(dt, x, z, camYaw, playerYaw) {
      if (titleLeft > 0 && (titleLeft -= dt) <= 0) banner.classList.remove("on");
      if (sayLeft > 0 && (sayLeft -= dt) <= 0) line.classList.remove("on");
      if ((clockLeft -= dt) <= 0) { clockLeft = CLOCK_EVERY; showClock(); }
      minimap?.draw(x, z, camYaw, playerYaw, target, goal, spots);
    },
    setTarget(t) { target = t; },
    setGoal(t) { goal = t; },
    setSpots(s) { spots = s; },
    onMinimapTap(fn) { minimap?.el.addEventListener("click", fn); },
    dispose() { minimap?.dispose(); root.remove(); },
  };
}

function el(tag: string, cls: string, text = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
