// 玩家輸入：鍵盤（W／S 前進後退、A／D 或左右鍵轉身、M 地圖，按一下 Shift 切換走路與跑步，空白鍵跳、C 蹲、B 滑板、E 坐下或撿東西、數字鍵表情動作）、
// 滑鼠或手指拖曳轉視角、手機左下的虛擬搖桿；手機的動作按鈕（ui/actionButtons.ts）呼叫 press。
// 只回報「想往哪走、鏡頭要轉多少、按了什麼」，不碰角色與鏡頭本身（player.ts、followCam.ts 用）。
import * as THREE from "three";
import { NO_REQUESTS, type ActionRequests } from "./actions";

const DRAG_SPEED = 0.005;   // 拖曳 1 像素轉幾弧度
const STICK_R = 56;         // 搖桿可推的半徑（CSS 像素）
const STICK_ZONE = 0.45;    // 手指按在畫面左邊幾成寬以內、下半部，才算搖桿（其餘是轉視角）
const STICK_RUN = 0.92;     // 搖桿推到幾成以上就小跑步

export interface Input {
  /** x＝往右、y＝往前，長度 0～1 */
  readonly move: THREE.Vector2;
  /** 鍵盤轉身：-1 左轉、1 右轉、0 不轉（搖桿沒有，搖桿推哪走哪） */
  readonly turn: number;
  readonly run: boolean;
  /** 從上次呼叫到現在累積的視角轉動（弧度），取了就歸零 */
  takeLook(): { yaw: number; pitch: number };
  /** 從上次呼叫到現在按了什麼（按一下才算），取了就清掉 */
  takeActions(): ActionRequests;
  /** 手機按鈕用：跟按鍵盤一樣 */
  press(kind: "jump" | "interact" | "crouch" | "board"): void;
  pressEmote(index: number): void;
  /** 從上次呼叫到現在有沒有按 M（或手機地圖鈕），取了就清掉 */
  takeMap(): boolean;
  pressMap(): void;
  /** 狀態列顯示用：現在按著哪些鍵、有沒有在拖曳轉視角（Steve 遇到方向失控時截圖看得出是哪個卡住） */
  readonly debug: string;
  dispose(): void;
}

export function createInput(dom: HTMLElement): Input {
  const keys = new Set<string>();
  const look = { yaw: 0, pitch: 0 };
  const stickMove = new THREE.Vector2();
  const move = new THREE.Vector2();
  const stick = createStickUI();
  let stickId = -1, stickX = 0, stickY = 0;
  let lookId = -1, lastX = 0, lastY = 0;

  let req: ActionRequests = { ...NO_REQUESTS };
  let mapReq = false;
  let running = false; // Shift 按一下切換（Steve 2026-12-01：不用一直按住）
  const onKey = (e: KeyboardEvent): void => {
    if (e.type !== "keydown") { keys.delete(e.code); if (e.key === "Meta") keys.clear(); return; } // 按著 Windows 鍵時其他鍵的放開收不到
    keys.add(e.code);
    if (e.repeat) return; // 按住不放的自動重複不算
    const digit = /^Digit(\d)$/.exec(e.code);
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") running = !running;
    else if (e.code === "Space") { req.jump = true; e.preventDefault(); } // 空白鍵不要捲動頁面
    else if (e.code === "KeyE") req.interact = true;
    else if (e.code === "KeyC") req.crouch = true;
    else if (e.code === "KeyB") req.board = true;
    else if (e.code === "KeyM") mapReq = true;
    else if (digit) req.emote = (Number(digit[1]) + 9) % 10; // 1→0、2→1…0→9
  };
  // 放開按鍵漏接時（切走視窗、切分頁、按 Windows 鍵、跳出右鍵選單）全部當成放開，角色才不會自己一直走（Steve 2026-12-02：有時停不下來）
  const onBlur = (): void => keys.clear();
  const onVisible = (): void => { if (document.hidden) keys.clear(); };
  const onMenu = (e: Event): void => { e.preventDefault(); keys.clear(); }; // 右鍵拖曳轉視角，不跳選單
  const onDown = (e: PointerEvent): void => {
    const isStick = e.pointerType === "touch" && stickId < 0 && e.clientX < innerWidth * STICK_ZONE && e.clientY > innerHeight / 2;
    if (isStick) {
      stickId = e.pointerId; stickX = e.clientX; stickY = e.clientY;
      stick.show(stickX, stickY);
    } else if (lookId < 0) {
      lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
    } else return;
    try { dom.setPointerCapture(e.pointerId); } catch { /* 抓不到（例：指標已經離開）就算了，放開時 onMove 的 buttons 檢查會收尾 */ }
  };
  const onMove = (e: PointerEvent): void => {
    // 滑鼠其實沒按著卻還在「拖曳中」：放開的事件被吃掉了（拖曳中切視窗之類），當成放開，不然滑鼠一動視角就跟著轉
    if (e.pointerId === lookId && e.pointerType === "mouse" && e.buttons === 0) { lookId = -1; return; }
    if (e.pointerId === stickId) {
      const v = new THREE.Vector2(e.clientX - stickX, e.clientY - stickY);
      if (v.length() > STICK_R) v.setLength(STICK_R);
      stick.knob(v.x, v.y);
      stickMove.set(v.x / STICK_R, -v.y / STICK_R);
    } else if (e.pointerId === lookId) {
      look.yaw -= (e.clientX - lastX) * DRAG_SPEED;
      look.pitch += (e.clientY - lastY) * DRAG_SPEED;
      lastX = e.clientX; lastY = e.clientY;
    }
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerId === stickId) { stickId = -1; stickMove.set(0, 0); stick.hide(); }
    if (e.pointerId === lookId) lookId = -1;
  };

  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisible);
  dom.addEventListener("contextmenu", onMenu);
  dom.addEventListener("pointerdown", onDown);
  dom.addEventListener("pointermove", onMove);
  dom.addEventListener("pointerup", onUp);
  dom.addEventListener("pointercancel", onUp);
  dom.addEventListener("lostpointercapture", onUp); // 手指被別的東西搶走時，搖桿也要放開
  dom.style.touchAction = "none"; // 手指拖曳不要捲動或縮放頁面

  const key = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
  return {
    get move() {
      // 鍵盤不橫著走：A、D 是轉身（turn）。橫著走加上鏡頭跟到背後，會原地繞圈、轉不回來（Steve 2026-12-02）
      move.set(0, key("KeyW", "ArrowUp") - key("KeyS", "ArrowDown"));
      if (stickMove.lengthSq() > move.lengthSq()) move.copy(stickMove);
      return move;
    },
    get turn() { return key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft"); },
    get run() { return running || stickMove.length() > STICK_RUN; },
    takeLook() {
      const out = { ...look };
      look.yaw = look.pitch = 0;
      return out;
    },
    takeActions() {
      const out = req;
      req = { ...NO_REQUESTS };
      return out;
    },
    press(kind) { req[kind] = true; },
    pressEmote(index) { req.emote = index; },
    takeMap() { const m = mapReq; mapReq = false; return m; },
    pressMap() { mapReq = true; },
    get debug() { return `按著 ${[...keys].map((c) => c.replace(/^Key|^Arrow/, "")).join(" ") || "無"}${lookId >= 0 ? "　拖曳中" : ""}${stickId >= 0 ? "　搖桿" : ""}`; },
    dispose() {
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisible);
      dom.removeEventListener("contextmenu", onMenu);
      dom.removeEventListener("lostpointercapture", onUp);
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointercancel", onUp);
      stick.remove();
    },
  };
}

/** 搖桿外圈與圓鈕：手指按下的地方出現，放開就收起來 */
function createStickUI(): { show(x: number, y: number): void; knob(dx: number, dy: number): void; hide(): void; remove(): void } {
  const base = document.createElement("div");
  const dot = document.createElement("div");
  base.className = "stick";
  dot.className = "stick-knob";
  base.append(dot);
  base.hidden = true;
  document.body.append(base);
  return {
    show(x, y) { base.style.left = `${x}px`; base.style.top = `${y}px`; dot.style.transform = ""; base.hidden = false; },
    knob(dx, dy) { dot.style.transform = `translate(${dx}px, ${dy}px)`; },
    hide() { base.hidden = true; },
    remove() { base.remove(); },
  };
}
