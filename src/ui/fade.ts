// 換館區的淡出：全畫面慢慢變成跟載入畫面（index.html 的 #load）一樣的深色並寫「前往〇〇…」，
// 淡完才整頁重新載入，載入畫面接著顯示同一句，看起來是連續的。
const FADE_MS = 600; // 淡出多久（毫秒），要跟 hud.css 的 .fade transition 一樣

/** 淡出並顯示文字，淡完才 resolve */
export function fadeOut(text: string): Promise<void> {
  const el = document.createElement("div");
  el.className = "fade";
  el.textContent = text;
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add("on")); // 下一格才加，transition 才會動
  return new Promise((r) => setTimeout(r, FADE_MS));
}
