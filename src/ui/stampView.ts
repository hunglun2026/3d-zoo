// 寶藏章計數（左上「換角色」旁邊的小標籤：寶藏章 2／5）。只管顯示，撿章在 game/stampFlow.ts。
import { HUD_TEXT } from "./hudText";

export interface StampView { set(n: number, total: number): void; dispose(): void }

export function createStampView(): StampView {
  const el = document.createElement("div");
  el.className = "stamp-count";
  document.body.append(el);
  return {
    set(n, total) {
      el.textContent = `${HUD_TEXT.stamps.label} ${n}／${total}`;
      el.classList.toggle("full", n >= total);
    },
    dispose() { el.remove(); },
  };
}
