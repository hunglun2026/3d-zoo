// 選角色畫面：底部「‹ 小名 3／13 ›」＋「開始散步」。左右切換立刻換掉場景裡的玩家（walker.ts 把鏡頭轉到玩家正面），
// 按開始才關掉。右上角另有「換角色」小鈕，走到一半也能回來換。手機上也放得下（不用排 13 個按鈕）。
// 下面一排「髮型、上衣、褲子」：每按一下換下一種（髮型＝別的小朋友的頭；顏色繞一圈回到原色），鈕上的小圓點是現在的顏色。
import { CHARACTERS, PLAYER_KIDS, withLook, type Character } from "../actors/characters";
import { noFocus } from "./noFocus";
import { BASE_COLORS, canDress, OUTFIT_COLORS } from "../actors/outfits";
import { colorsUnlocked } from "../game/stamps";
import { HUD_TEXT } from "./hudText";

export interface Chooser {
  /** 打開選角色畫面，按「開始散步」後 resolve */
  open(current: Character): Promise<void>;
  readonly isOpen: boolean;
  /** 不經過選角色畫面就開始時（網址 #who=），也要顯示右上角「換角色」 */
  showChange(): void;
  dispose(): void;
}

function button(cls: string, text: string, label?: string): HTMLButtonElement {
  const b = noFocus(document.createElement("button"));
  b.type = "button";
  b.className = cls;
  b.textContent = text;
  if (label) b.setAttribute("aria-label", label);
  return b;
}

/** onPick：換了角色（還沒按開始）；onReopen：按右上角「換角色」 */
export function createChooser(host: HTMLElement, onPick: (c: Character) => void, onReopen: () => void): Chooser {
  const panel = document.createElement("div");
  panel.className = "chooser";
  const title = document.createElement("div");
  title.className = "chooser-title";
  title.textContent = HUD_TEXT.chooseTitle;
  const row = document.createElement("div");
  row.className = "chooser-row";
  const prev = button("chooser-step", "‹", HUD_TEXT.prev), next = button("chooser-step", "›", HUD_TEXT.next);
  const who = document.createElement("div");
  who.className = "chooser-who";
  row.append(prev, who, next);
  const dressRow = document.createElement("div");
  dressRow.className = "chooser-dress";
  const headBtn = button("chooser-dress-btn", HUD_TEXT.dress.head);
  const shirtBtn = button("chooser-dress-btn", HUD_TEXT.dress.shirt);
  const pantsBtn = button("chooser-dress-btn", HUD_TEXT.dress.pants);
  dressRow.append(headBtn, shirtBtn, pantsBtn);
  const start = button("chooser-start", HUD_TEXT.start);
  panel.append(title, row, dressRow, start);
  const change = button("chooser-change", HUD_TEXT.change);
  change.addEventListener("click", onReopen);
  host.append(panel, change);

  let index = 0;
  let current: Character = CHARACTERS[0];
  const show = (): void => {
    const c = current;
    who.innerHTML = `<b>${c.name}</b><span>${index + 1}／${CHARACTERS.length}</span>`;
    who.dataset.id = c.id;
    const can = canDress(c.id);
    shirtBtn.hidden = !can.shirt;
    pantsBtn.hidden = !can.pants;
    shirtBtn.style.setProperty("--dot", c.look.shirt === undefined ? "" : OUTFIT_COLORS[c.look.shirt]);
    pantsBtn.style.setProperty("--dot", c.look.pants === undefined ? "" : OUTFIT_COLORS[c.look.pants]);
    shirtBtn.classList.toggle("dyed", c.look.shirt !== undefined);
    pantsBtn.classList.toggle("dyed", c.look.pants !== undefined);
  };
  const set = (c: Character): void => { current = c; show(); onPick(c); };
  const step = (d: number): void => {
    index = (index + d + CHARACTERS.length) % CHARACTERS.length;
    set(CHARACTERS[index]);
  };
  /** 顏色往下一個：原色 → 第 0 色 → … → 最後一色 → 原色 */
  // 原色 → 第 0 色 → … → 最後一色 → 原色；金銀（BASE_COLORS 之後）集章集滿才輪得到
  const nextColor = (n: number | undefined): number | undefined => {
    const usable = colorsUnlocked() ? OUTFIT_COLORS.length : BASE_COLORS;
    return n === undefined ? 0 : n + 1 < usable ? n + 1 : undefined;
  };
  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  headBtn.addEventListener("click", () => {
    const at = PLAYER_KIDS.indexOf(current.look.head ?? current.id);
    set(withLook(current, { ...current.look, head: PLAYER_KIDS[(at + 1) % PLAYER_KIDS.length] }));
  });
  shirtBtn.addEventListener("click", () => set(withLook(current, { ...current.look, shirt: nextColor(current.look.shirt) })));
  pantsBtn.addEventListener("click", () => set(withLook(current, { ...current.look, pants: nextColor(current.look.pants) })));
  let done: (() => void) | null = null;
  start.addEventListener("click", () => {
    panel.classList.remove("on");
    change.classList.add("on");
    document.body.classList.remove("choosing");
    done?.();
    done = null;
  });

  return {
    open(now) {
      index = Math.max(0, CHARACTERS.findIndex((c) => c.id === now.id));
      current = now;
      show();
      panel.classList.add("on");
      change.classList.remove("on");
      document.body.classList.add("choosing"); // hud.css：選角色時收掉小地圖與字幕，手機上才不會疊在面板上
      return new Promise((resolve) => { done = resolve; });
    },
    get isOpen() { return panel.classList.contains("on"); },
    showChange() { change.classList.add("on"); },
    dispose() { panel.remove(); change.remove(); document.body.classList.remove("choosing"); },
  };
}
