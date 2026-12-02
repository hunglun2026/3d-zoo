// 動作按鈕：右下角「跳、蹲、坐下、滑板、動作」，按「動作」打開表情清單（揮手、點頭、跳舞…）。
// 手機沒有鍵盤靠這個；桌機也看得到、點得到，學生才知道有哪些動作可以做。按鈕只把要求送進 input，不碰角色。
import type { Input } from "../actors/input";
import { noFocus } from "./noFocus";
import { HUD_TEXT } from "./hudText";

export interface ActionButtons { dispose(): void }

/** emotes：這次載入的小人做得到的表情（順序跟數字鍵一樣） */
export function createActionButtons(input: Input, emotes: readonly { label: string }[]): ActionButtons {
  const bar = document.createElement("div");
  bar.className = "act-bar";
  const sheet = document.createElement("div");
  sheet.className = "act-sheet";
  const make = (text: string, cls: string, onTap: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    noFocus(b);
    b.addEventListener("click", onTap);
    return b;
  };
  const t = HUD_TEXT.actions;
  bar.append(
    make(t.jump, "act-btn", () => input.press("jump")),
    make(t.crouch, "act-btn", () => input.press("crouch")),
    make(t.interact, "act-btn", () => input.press("interact")),
    make(t.board, "act-btn", () => input.press("board")),
    make(t.emote, "act-btn act-emote", () => sheet.classList.toggle("on")),
    make(HUD_TEXT.map.button, "act-btn", () => input.pressMap()),
  );
  emotes.forEach((e, i) => sheet.append(make(e.label, "act-pick", () => { input.pressEmote(i); sheet.classList.remove("on"); })));
  document.body.append(bar, sheet);
  return { dispose() { bar.remove(); sheet.remove(); } };
}
