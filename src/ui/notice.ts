// 畫面上方的提示條：出錯時告訴使用者發生什麼事、該怎麼做（例如人物載入失敗），不會只在主控台裡默默失敗。
import "./hud.css";

export function showNotice(text: string): void {
  const el = document.createElement("div");
  el.className = "notice";
  el.textContent = text;
  document.body.append(el);
}
