// 牆的碰撞（純計算）：玩家、鏡頭、出生點共用同一份判斷。
// 兩種牆：實心建築（外框整塊進不去）、一段一段有厚度的牆（走得進去的建築：外牆留門口、玻璃牆）。
import { distToSegment, offsetRing, pointInRing, type Vec2 } from "./geom";

/** 一段牆：a→b 的中心線，half＝半個牆厚（公尺） */
export interface WallSeg { a: Vec2; b: Vec2; half: number }

export interface Walls {
  /** 實心建築外框（逆時針） */
  solid: Vec2[][];
  segs: WallSeg[];
}

/** 這一點離牆少於 clear 公尺（或在實心建築裡）就算擋住。外框外推一次先算好，之後每次只判斷點 */
export function wallTest(w: Walls, clear: number): (x: number, z: number) => boolean {
  const solid = w.solid.map((r) => offsetRing(r, clear));
  return (x, z) => solid.some((r) => pointInRing([x, z], r)) || w.segs.some((s) => distToSegment([x, z], s.a, s.b) < s.half + clear);
}
