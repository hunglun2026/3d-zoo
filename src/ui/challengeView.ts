// 滑板挑戰的畫面：上方計時列（星星 7／15　12.3 秒）、中間倒數大字（3、2、1、出發）、結束時的成績面板（前幾名排行）。
// 只管顯示，流程在 game/challengeFlow.ts。面板是自己做的，不用瀏覽器內建對話框。
import { HUD_TEXT } from "./hudText";
import { noFocus } from "./noFocus";
import type { SkateRecord } from "../game/skateChallenge";

export interface ChallengeResult { stars: number; total: number; time: number; rank: number | null; list: SkateRecord[]; mine: SkateRecord }

export interface ChallengeView {
  bar(stars: number, total: number, sec: number): void;
  hideBar(): void;
  /** 中間大字（null＝收起） */
  big(text: string | null): void;
  result(r: ChallengeResult, onAgain: () => void, onClose: () => void): void;
  hideResult(): void;
  readonly resultOpen: boolean;
  dispose(): void;
}

export function createChallengeView(): ChallengeView {
  const t = HUD_TEXT.challenge;
  const barEl = div("chal-bar"), bigEl = div("chal-big"), panel = div("chal-result");
  document.body.append(barEl, bigEl, panel);
  const fmt = (s: number): string => s.toFixed(1);
  return {
    bar(stars, total, sec) {
      barEl.textContent = `${t.stars} ${stars}／${total}　${fmt(sec)} ${t.sec}`;
      barEl.classList.add("on");
      document.body.classList.add("racing"); // 比賽中收掉任務面板、寶藏章計數（手機上會跟計時列擠在一起）
    },
    hideBar() { barEl.classList.remove("on"); document.body.classList.remove("racing"); },
    big(text) {
      bigEl.textContent = text ?? "";
      bigEl.classList.toggle("on", !!text);
    },
    result(r, onAgain, onClose) {
      const rows = r.list.map((x, i) => {
        const li = document.createElement("li");
        li.textContent = `${t.place.replace("{n}", String(i + 1))}　${t.stars} ${x.stars}　${fmt(x.time)} ${t.sec}`;
        if (x === r.mine) li.className = "mine";
        return li;
      });
      const ol = document.createElement("ol");
      ol.append(...rows);
      const again = noFocus(document.createElement("button")), close = noFocus(document.createElement("button"));
      again.textContent = t.again; close.textContent = t.close;
      again.className = "chal-btn primary"; close.className = "chal-btn";
      again.onclick = onAgain; close.onclick = onClose;
      const head = div("chal-head"); head.textContent = t.title;
      const score = div("chal-score"); score.textContent = `${t.stars} ${r.stars}／${r.total}　${fmt(r.time)} ${t.sec}`;
      const rank = div("chal-rank"); rank.textContent = r.rank === 1 ? t.best : r.rank ? t.place.replace("{n}", String(r.rank)) : t.noRank;
      const top = div("chal-top"); top.textContent = t.top;
      const btns = div("chal-btns"); btns.append(again, close);
      panel.replaceChildren(head, score, rank, top, ol, btns);
      panel.classList.add("on");
    },
    hideResult() { panel.classList.remove("on"); },
    get resultOpen() { return panel.classList.contains("on"); },
    dispose() { barEl.remove(); bigEl.remove(); panel.remove(); },
  };
}

function div(cls: string): HTMLDivElement {
  const e = document.createElement("div");
  e.className = cls;
  return e;
}
