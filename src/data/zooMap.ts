// 動物園地圖資料（OpenStreetMap 轉出，來源見 docs/ASSETS.md）的型別與載入。
// 只宣告目前用得到的欄位；要用新欄位時再補，不預先全列。
import { bboxOf, expandRect, type Rect, type Vec2 } from "./geom";

const ZONE_MARGIN = 40; // 館區外框往外多做幾公尺的細地形與建築（館區範圍＝這個；玩家走不出去）

/** 館區範圍：外框的外接矩形往外 ZONE_MARGIN（載入館區、判斷走出館區都用這個） */
export function zoneRect(z: Zone): Rect {
  return expandRect(bboxOf(z.poly), ZONE_MARGIN);
}

export interface Zone { c: Vec2; poly: Vec2[] }
export interface Building { id: number; n?: string; h: number; p: Vec2[] }
export interface PathLine { k: string; w: number; p: Vec2[] }
/** 高程粗格：x0～x1、z0～z1 範圍內 nx×ny 個點，v 是公尺 */
export interface Elevation { x0: number; x1: number; z0: number; z1: number; nx: number; ny: number; v: number[] }

export interface ZooMap {
  zones: Record<string, Zone>;
  zoneOrder: string[];   // 館區順序（大地圖的館區按鈕）
  wall: Vec2[];          // 全園外牆（大地圖底圖）
  buildings: Building[];
  paths: PathLine[];
  elev: Elevation;
  credit: string;
}

export async function loadZooMap(url: string): Promise<ZooMap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`地圖資料載入失敗：${res.status} ${url}`);
  return (await res.json()) as ZooMap;
}
