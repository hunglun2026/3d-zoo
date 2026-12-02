// 玩家可以選的角色：Kenney 小人裡像小朋友的 9 個，各取一個小名（選角色畫面顯示）。
// 另外 4 個看起來是大人（光頭大鬍子、警察八字鬍、海盜、拄拐杖），只當遊客。
// 每個角色還能換造型（髮型＝換成另一個小朋友的頭、上衣與褲子顏色，見 outfits.ts）。
// 選過的記在 localStorage，下次預選同一個；網址 #who=<id> 直接用那個角色、不出選角色畫面（測試與老師分享連結用）。
import { type KidId, type Look } from "./kids";
import { OUTFIT_COLORS } from "./outfits";
import { hashParam } from "../data/hashParams";
import { HUD_TEXT } from "../ui/hudText";

const STORE_KEY = "3dzoo-who";
const LOOK_KEY = "3dzoo-look"; // 換過的造型（JSON 的 Look）

export interface Character { id: KidId; name: string; look: Look }

export const PLAYER_KIDS: readonly KidId[] = ["female-b", "female-c", "female-d", "female-e", "female-f", "male-a", "male-d", "male-e", "male-f"];
export const CHARACTERS: readonly Character[] = PLAYER_KIDS.map((id) => ({ id, name: HUD_TEXT.kidNames[id], look: { id } }));
const DEFAULT_ID: KidId = "female-b"; // 小美（female-a）手上有兩根長條（原模型的造型），坐下跳舞會碰地，不當第一眼看到的角色

export function characterById(id: string | null): Character | undefined {
  return CHARACTERS.find((c) => c.id === id);
}

/** 換造型後的角色（名字跟著身體） */
export function withLook(c: Character, look: Look): Character {
  return { ...c, look: { ...look, id: c.id } };
}

/** 兩個造型一樣嗎（選角色畫面判斷要不要重建小人） */
export function sameLook(a: Look, b: Look): boolean {
  return a.id === b.id && (a.head ?? a.id) === (b.head ?? b.id) && a.shirt === b.shirt && a.pants === b.pants;
}

/** 網址指定的角色（有就跳過選角色畫面） */
export function characterFromUrl(): Character | undefined {
  return characterById(hashParam("who"));
}

/** localStorage 讀回來的造型要檢查過：舊版或被改壞的不用 */
function validLook(c: Character, raw: unknown): Look {
  const o = (raw ?? {}) as Partial<Look>;
  const color = (n: unknown): number | undefined => (Number.isInteger(n) && (n as number) >= 0 && (n as number) < OUTFIT_COLORS.length ? (n as number) : undefined);
  return { id: c.id, head: PLAYER_KIDS.includes(o.head as KidId) ? o.head : undefined, shirt: color(o.shirt), pants: color(o.pants) };
}

/** 上次選的角色與造型，沒有（或是舊版的角色名稱）就預設 */
export function savedCharacter(): Character {
  let id: string | null = null, look: unknown = null;
  try {
    id = localStorage.getItem(STORE_KEY);
    look = JSON.parse(localStorage.getItem(LOOK_KEY) ?? "null");
  } catch { /* 無痕模式、被封鎖或內容壞掉：用預設 */ }
  const c = characterById(id) ?? (characterById(DEFAULT_ID) as Character);
  return withLook(c, validLook(c, look));
}

export function saveCharacter(c: Character): void {
  try {
    localStorage.setItem(STORE_KEY, c.id);
    localStorage.setItem(LOOK_KEY, JSON.stringify(c.look));
  } catch { /* 存不了就算了，下次再選一次 */ }
}
