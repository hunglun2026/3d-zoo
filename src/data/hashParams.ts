// 網址 # 後面的參數（#t=1430&q=low&zone=panda）。全專案只從這裡讀，寫法才不會各自不同。
// 參數在啟動時讀一次；改了 # 就整頁重新載入（main.ts），所有參數一起生效。
export function hashParam(name: string): string | null {
  return new URLSearchParams(location.hash.slice(1)).get(name);
}

/** 改一個參數、其他保留，回傳新的 #…（例：大地圖換館區 hashWith("zone", "penguin")） */
export function hashWith(name: string, value: string): string {
  const q = new URLSearchParams(location.hash.slice(1));
  q.set(name, value);
  return "#" + q.toString();
}
