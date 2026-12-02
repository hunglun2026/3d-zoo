// 畫面上的按鈕點了不留焦點：留著的話之後按空白鍵（跳）或 Enter 會同時按到那顆按鈕（例：又跳出選角色、又換館區）。
export function noFocus<T extends HTMLElement>(b: T): T {
  b.tabIndex = -1;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  return b;
}
