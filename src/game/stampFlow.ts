// 尋寶集章接到遊戲上：從館區的藏東西地點（ZoneWorld.hideSpots，站得到的）挑章的位置（stamps.ts）、
// 放上發光的章（world/pickups.ts）、走近就撿起來、左上計數、導覽員字幕；集滿解鎖金銀衣服。walker.ts 開始散步時 start、每格 update。
import * as THREE from "three";
import type { ZoneWorld } from "../world/zoneScene";
import { createPickups, type Pickups } from "../world/pickups";
import { standCheck } from "../actors/player";
import { ZONE_NAMES } from "../data/zoneNames";
import type { Hud } from "../ui/hud";
import { HUD_TEXT } from "../ui/hudText";
import { createStampView, type StampView } from "../ui/stampView";
import { collect, collected, placeStamps, type StampSpot } from "./stamps";

const REACH = 1.2;       // 離章多近算撿到（公尺）
const REACH_Y = 2.5;     // 高度差超過這個不算（跳很高經過、或在別層）
const HINT_AT = 14;      // 開始散步後幾秒提示「這裡藏了 5 個章」（秒）：要等操作說明字幕講完
const STAND_R = 0.5;     // 章的位置要站得到：離牆、樹幹、長椅至少這麼遠（公尺）

export interface StampFlow {
  /** 這個館區的章（測試用） */
  readonly spots: readonly StampSpot[];
  start(): void;
  update(dt: number, pos: THREE.Vector3): void;
  dispose(): void;
}

export function createStampFlow(zone: ZoneWorld, scene: THREE.Scene, hud: Hud): StampFlow {
  const r = zone.rect, ok = standCheck(zone, STAND_R);
  const spots = placeStamps(zone.key, zone.hideSpots.filter(([x, z]) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && ok(x, z)));
  const ground = spots.map((s) => new THREE.Vector3(s.at[0], zone.heightAt(s.at[0], s.at[1]), s.at[1]));
  const have = new Set(collected(zone.key));
  const items: Pickups = createPickups("stamp", ground, ZONE_NAMES[zone.key]?.color ?? "#3a8fd9");
  spots.forEach((s, i) => { if (have.has(s.id)) items.take(i, true); });
  scene.add(items.group);
  let view: StampView | null = null, hintAt = -1;
  const count = (): number => spots.filter((s) => have.has(s.id)).length;
  return {
    spots,
    start() {
      if (view || !spots.length) return;
      view = createStampView();
      view.set(count(), spots.length);
      if (count() < spots.length) hintAt = HINT_AT;
    },
    update(dt, pos) {
      items.update(dt, pos);
      if (!view) return;
      if (hintAt > 0 && (hintAt -= dt) <= 0) hud.say(HUD_TEXT.guide, HUD_TEXT.stamps.hint);
      spots.forEach((s, i) => {
        if (have.has(s.id) || Math.hypot(pos.x - s.at[0], pos.z - s.at[1]) > REACH || Math.abs(pos.y - ground[i].y) > REACH_Y) return;
        have.add(s.id);
        items.take(i);
        const res = collect(zone.key, s.id), n = count();
        view?.set(n, spots.length);
        const text = res.unlockedNow ? HUD_TEXT.stamps.unlock : n >= spots.length ? HUD_TEXT.stamps.allHere : HUD_TEXT.stamps.found.replace("{n}", String(n));
        hud.say(HUD_TEXT.guide, text);
      });
    },
    dispose() { view?.dispose(); scene.remove(items.group); },
  };
}
