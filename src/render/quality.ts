// 畫質分級：高（桌機）、中（手機平板、內建顯示晶片的電腦）、低（舊裝置）。網址 #q=low|mid|high 可指定（指定了就不自動降級）。
// 掉幀時 main.ts 會呼叫 lowerTier() 往下降一級，把最吃效能的先關掉。
import { hashParam } from "../data/hashParams";

export type TierName = "low" | "mid" | "high";

export interface Tier {
  name: TierName;
  pixelRatio: number;   // 解析度倍率上限（可以小於 1：畫小一點再放大，內建顯示晶片才跑得動）
  shadows: boolean;
  cascades: number;     // 級聯陰影的層數（近處細、遠處粗）
  shadowMap: number;    // 每層陰影貼圖邊長
  ao: boolean;          // 環境遮蔽（牆角、樹底下變暗）
  aoHalfRes: boolean;
  bloom: boolean;
  smaa: boolean;
  lampLights: number;   // 夜晚同時開幾盞真的點光源（其餘路燈只有燈罩發光）
  grass: boolean;       // 種草叢（交界的草葉，約 15 萬個三角形）；只在載入時讀，降級不影響
  visitors: number;     // 遊客人數：每人約 8 次繪製（身體、頭髮、眼睛、眉毛＋近處陰影）；只在載入時讀
  lock30: boolean;      // 鎖 30 FPS（每兩次螢幕更新畫一格）：降到最低還趕不上 60 時，穩定的 30 比 16、33 毫秒交替順
}

const TIERS: Record<TierName, Tier> = {
  // 高畫質的 AO 也用半解析度：全解析度在內建顯示晶片 1920×1080 一格要多 45 毫秒，截圖上幾乎看不出差別（2026-12-02 量）
  high: { name: "high", pixelRatio: 2, shadows: true, cascades: 3, shadowMap: 2048, ao: true, aoHalfRes: true, bloom: true, smaa: true, lampLights: 12, grass: true, visitors: 14, lock30: false },
  mid: { name: "mid", pixelRatio: 1.5, shadows: true, cascades: 2, shadowMap: 1024, ao: true, aoHalfRes: true, bloom: true, smaa: true, lampLights: 6, grass: true, visitors: 8, lock30: false },
  low: { name: "low", pixelRatio: 1, shadows: false, cascades: 1, shadowMap: 512, ao: false, aoHalfRes: true, bloom: false, smaa: false, lampLights: 3, grass: false, visitors: 4, lock30: false },
};

// 內建顯示晶片（跟處理器共用記憶體，像素算得慢）：AMD 處理器內建的 Radeon(TM) Graphics、Intel 內建顯示
const INTEGRATED_GPU = /Radeon\(TM\) Graphics|Radeon Graphics|Intel.*(UHD|HD|Iris|Graphics)/i;
// 平均 FPS 低於這個就降一級：原本 26，內建顯示晶片會一直卡在 10～20 降不下來；45 以上看起來才順
export const FPS_TARGET = 45;

/** 網址指定了畫質（測試、截圖用）：照指定的跑，不自動降級 */
export function tierFixed(): boolean {
  const q = hashParam("q");
  return q === "low" || q === "mid" || q === "high";
}

export function pickTier(): Tier {
  const q = hashParam("q");
  if (q === "low" || q === "mid" || q === "high") return { ...TIERS[q] };
  const coarse = matchMedia("(any-pointer: coarse)").matches;
  if (integratedGpu()) return { ...TIERS.mid, ...INTEGRATED_START };
  return { ...TIERS[coarse ? "mid" : "high"] };
}

// 內建顯示晶片一開始就用降完的設定（關 AO、柔光、SMAA，解析度 0.6）：從高設定一階一階降，一開始那十幾秒只有 25～33 FPS（Steve 2026-12-02 嫌太 lag）；
// 這台 Ryzen 內建晶片最後都停在這裡，穩定約 57 FPS。還不夠快會再鎖 30 FPS
const INTEGRATED_START: Partial<Tier> = { ao: false, bloom: false, smaa: false, pixelRatio: 0.6 };

/** 讀顯示晶片名稱（另開一個小 canvas 問完就釋放）；瀏覽器不給名稱就當成不是內建的 */
function integratedGpu(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return INTEGRATED_GPU.test(name);
  } catch {
    return false;
  }
}

// 往下降一級，回傳新的等級；已經最低就回 null。順序照內建顯示晶片 1920×1080 中畫質量到的（2026-12-02，一格毫秒）：
// 全開 56 → 關 AO 39 → 解析度 0.7 再關 AO 23 → 0.6 再關 AO 18；陰影、草、天空、小人各只占 0～5。
// AO 半解析度 → 關 AO → 解析度 1＋路燈點光源 → 0.85 → 0.7 → 關 SMAA → 0.6 → 關柔光（柔光關了還是照算，省不到）→ 鎖 30 FPS。
// 解析度看「實際用的」（螢幕倍率跟上限取小的）：螢幕本來就 1 倍時，「降到 1」什麼都沒變，不能白等一輪量測。
// 點光源跟解析度同一步：白天點光源本來就關著，單獨一步等於白等一輪量測。陰影層數改了要重建光源，所以不動陰影。
const MIN_LAMP_LIGHTS = 2;
const SCALES = [1, 0.85, 0.7, 0.6] as const; // 解析度的幾階：再低畫面會糊成一片
const SMAA_FROM = 0.7; // 解析度要降到比這低之前，先關 SMAA
export function lowerTier(t: Tier, screenRatio = 1): Tier | null {
  if (t.ao && !t.aoHalfRes) return { ...t, aoHalfRes: true };
  if (t.ao) return { ...t, ao: false };
  const now = Math.min(t.pixelRatio, screenRatio);
  const next = SCALES.find((s) => s < now - 1e-3);
  if (next !== undefined && next < SMAA_FROM && t.smaa) return { ...t, smaa: false }; // 降到 0.6 之前先關 SMAA（省約 4 毫秒，比再降解析度好看）
  if (next !== undefined) return { ...t, pixelRatio: next, lampLights: Math.min(t.lampLights, MIN_LAMP_LIGHTS) };
  if (t.bloom) return { ...t, bloom: false };
  if (!t.lock30) return { ...t, lock30: true };
  return null;
}
