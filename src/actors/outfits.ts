// 換裝：頭身混搭、換上衣與褲子的顏色，讓小人有很多種組合。
// Kenney 小人的顏色全來自一張調色盤（512×512，每格 32×128 像素、16 欄 × 4 列，偶數欄平塗、奇數欄上亮下暗的漸層）。
// 直接改格子會連別人一起變色（同一格好幾個人、好幾個部位共用，見 docs/phase2-kids.md），所以：
// - 調色盤第 0 列整列沒人用：複製一份調色盤，在第 0 列畫上每種衣服顏色的漸層窄條（每色 8 像素寬）
// - 要換色的頂點（照「骨頭＋格子」挑出上衣、褲子）把 UV 搬到那條窄條，格子裡的上下位置不變，陰影照舊
// - 換頭時手、腳的皮膚也搬到新頭的膚色格，膚色才一致
// 全部人還是共用一張貼圖、一個材質，繪製次數不變；每種組合的幾何複製一份並快取。
import * as THREE from "three";
import type { KidId } from "./kids";

const SIZE = 512, COL_W = 32, ROW_H = 128; // 調色盤大小與每格大小（像素）
export const PALETTE_SIZE = SIZE;
/** 第 0 列放可愛臉的範圍（像素，cuteFace.ts 畫）：衣服顏色窄條（10 × 8 像素）後面 */
export const FACE_AREA = { x: 96, y: 0, w: 384 } as const;
const STRIP_W = 8;                         // 第 0 列每種顏色的窄條寬（像素）：頂點 u 只取窄條正中間，8 像素就夠
const PROFILE_CELL: Cell = [9, 2];          // 漸層的明暗變化照這一格（綠上衣），每種新顏色乘上它

/** 衣服顏色（可愛、彩度高；第 9、10 個是制服常見的白與深藍，最後兩個金銀是集章獎勵） */
export const OUTFIT_COLORS = [
  "#ef5f7a", "#ff9a3c", "#f7d348", "#5cc98a", "#36b7cc", "#4f7fe0", "#9268dc", "#f68fbf", "#f3efe6", "#33456e",
  "#e2b43a", "#c7cbd3", // 金、銀：尋寶集章集滿才解鎖（game/stamps.ts）
] as const;
/** 前幾色人人都能選（遊客只用這些）；後面是集章解鎖的 */
export const BASE_COLORS = 10;

type Bone = "arm" | "torso" | "leg";
type Cell = readonly [col: number, row: number];
type Part = readonly [Bone, col: number, row: number];
interface BodyParts { shirt: Part[]; pants: Part[]; skin: Part[] }

/** 每個身體的上衣、褲子、露出來的皮膚在哪些格子（tools 量的頂點分布＋截圖確認；沒列的部位不換） */
const BODY_PARTS: Partial<Record<KidId, BodyParts>> = {
  "female-b": { shirt: [["arm", 1, 3], ["torso", 1, 3]], pants: [["leg", 5, 1], ["torso", 5, 1]], skin: [["arm", 5, 2], ["torso", 5, 2]] },
  "female-c": { shirt: [["arm", 1, 1], ["torso", 1, 1]], pants: [["leg", 3, 3]], skin: [["arm", 1, 2], ["leg", 1, 2]] },
  "female-d": { shirt: [["arm", 3, 3], ["torso", 3, 3]], pants: [["leg", 3, 3]], skin: [["arm", 5, 2]] },
  "female-e": { shirt: [["arm", 15, 3], ["torso", 15, 3]], pants: [["leg", 7, 3]], skin: [] },
  "female-f": { shirt: [["arm", 7, 3], ["torso", 7, 3]], pants: [["leg", 1, 1]], skin: [["arm", 5, 2]] },
  "male-a": { shirt: [["arm", 9, 2], ["torso", 9, 2]], pants: [["leg", 1, 1]], skin: [["arm", 3, 2], ["leg", 3, 2]] },
  "male-d": { shirt: [["arm", 7, 3], ["torso", 7, 3]], pants: [], skin: [["arm", 5, 2]] },
  "male-e": { shirt: [["arm", 15, 3], ["torso", 15, 3]], pants: [["leg", 1, 3]], skin: [] }, // torso (1,3) 是吊帶，不換
  "male-f": { shirt: [["arm", 9, 2], ["torso", 9, 2]], pants: [["leg", 5, 2]], skin: [["arm", 1, 2]] }, // torso (1,2) 是吊帶，跟膚色同格
};

/** 每個頭的膚色格 */
export const HEAD_SKIN: Partial<Record<KidId, Cell>> = {
  "female-b": [5, 2], "female-c": [1, 2], "female-d": [5, 2], "female-e": [5, 2], "female-f": [5, 2],
  "male-a": [3, 2], "male-d": [5, 2], "male-e": [5, 2], "male-f": [1, 2],
};

export interface Dress { body: KidId; head: KidId; shirt?: number; pants?: number }

/** 這個身體能不能換上衣／褲子顏色（選角色畫面決定要不要顯示按鈕） */
export function canDress(body: KidId): { shirt: boolean; pants: boolean } {
  const p = BODY_PARTS[body];
  return { shirt: !!p?.shirt.length, pants: !!p?.pants.length };
}

/** 複製一份調色盤，第 0 列畫上每種衣服顏色的漸層窄條；之後全部小人用這張 */
export function paintPalette(src: THREE.Texture): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("瀏覽器不支援 canvas");
  g.drawImage(src.image as CanvasImageSource, 0, 0, SIZE, SIZE);
  const px = g.getImageData(PROFILE_CELL[0] * COL_W + COL_W / 2, PROFILE_CELL[1] * ROW_H, 1, ROW_H).data;
  const lum = (i: number): number => 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
  const mid = lum(ROW_H / 2);
  const out = g.createImageData(STRIP_W, ROW_H), col = new THREE.Color();
  if (OUTFIT_COLORS.length * STRIP_W > FACE_AREA.x) throw new Error("衣服顏色太多：窄條會蓋到可愛臉（調色盤第 0 列）");
  OUTFIT_COLORS.forEach((hex, k) => {
    col.set(hex);
    const [r, gg, b] = [col.r, col.g, col.b].map((v) => Math.round(THREE.MathUtils.clamp(Math.pow(v, 1 / 2.2), 0, 1) * 255));
    for (let y = 0; y < ROW_H; y++) {
      const f = lum(y) / mid; // 跟原本的漸層一樣上亮下暗
      for (let x = 0; x < STRIP_W; x++) {
        const i = (y * STRIP_W + x) * 4;
        out.data[i] = Math.min(255, r * f); out.data[i + 1] = Math.min(255, gg * f); out.data[i + 2] = Math.min(255, b * f); out.data[i + 3] = 255;
      }
    }
    g.putImageData(out, k * STRIP_W, 0);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = src.colorSpace;
  t.flipY = src.flipY;
  t.magFilter = t.minFilter = THREE.NearestFilter; // 一格一色，不內插
  t.generateMipmaps = false;
  return t;
}

const boneKind = (name: string): Bone | null =>
  name.startsWith("arm") ? "arm" : name.startsWith("leg") ? "leg" : name === "torso" ? "torso" : null;

/**
 * 身體幾何換裝：挑出的頂點 UV 搬到新的格子（格子裡的相對位置不變）。
 * bones：這個網格骨架的骨頭名稱（skinIndex 對應）；回傳新的幾何，原本的不動。
 */
export function dressBody(src: THREE.BufferGeometry, bones: string[], d: Dress): THREE.BufferGeometry {
  const parts = BODY_PARTS[d.body];
  if (!parts) return src;
  const skin = HEAD_SKIN[d.head], ownSkin = HEAD_SKIN[d.body];
  const moves: { from: Part[]; to: (u: number, v: number) => [number, number] }[] = [];
  const toStrip = (k: number) => (_u: number, v: number): [number, number] =>
    [(k * STRIP_W + STRIP_W / 2) / SIZE, v - Math.floor(v * 4) / 4]; // 留在格子裡的高度、搬到第 0 列
  if (d.shirt !== undefined) moves.push({ from: parts.shirt, to: toStrip(d.shirt) });
  if (d.pants !== undefined) moves.push({ from: parts.pants, to: toStrip(d.pants) });
  if (skin && ownSkin && (skin[0] !== ownSkin[0] || skin[1] !== ownSkin[1])) {
    moves.push({ from: parts.skin, to: (_u, v) => [(skin[0] * COL_W + COL_W / 2) / SIZE, v - Math.floor(v * 4) / 4 + skin[1] / 4] });
  }
  if (!moves.length) return src;
  const g = src.clone();
  const uv = g.getAttribute("uv") as THREE.BufferAttribute, si = g.getAttribute("skinIndex");
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i), bone = boneKind(bones[si.getX(i)] ?? "");
    const col = Math.floor(u * 16), row = Math.floor(v * 4);
    const m = moves.find((mv) => mv.from.some(([b, c, r]) => b === bone && c === col && r === row));
    if (m) uv.setXY(i, ...m.to(u, v));
  }
  uv.needsUpdate = true;
  return g;
}
