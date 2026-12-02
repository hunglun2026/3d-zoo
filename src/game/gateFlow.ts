// 館區之間的門接到遊戲上（Steve 2026-12-02：跨區要有門，不然莫名其妙就換區了）：
// 門的位置與通往哪裡看 zoneGates.ts；這裡擺拱門（布條「往〇〇」、通往館區的代表色）、走近時導覽員提示、
// 朝外穿過拱門就換館區（淡出與交接由 navFlow 的 leave 做），到了從那個館區通往這裡的門走進去。
import * as THREE from "three";
import type { ZooMap } from "../data/zooMap";
import type { Vec2 } from "../data/geom";
import { ZONE_NAMES } from "../data/zoneNames";
import type { ZoneWorld } from "../world/zoneScene";
import { ARCH_SPAN, createArches } from "../world/arches";
import type { Hud } from "../ui/hud";
import { HUD_TEXT } from "../ui/hudText";
import { arriveAt, zoneGates, type Gate } from "./zoneGates";

const PASS = [0.4, 6] as const; // 穿過拱門往外多遠之間算出門（公尺）：剛好站在拱門下不算，繞過拱門走到範圍邊緣也不算
const PASS_SIDE = ARCH_SPAN / 2 + 0.3; // 離拱門中線多遠以內算從拱門底下過（公尺）
const FACING = 0.3;     // 面向跟門外方向的夾角餘弦要大於這個才算往外走（約 70 度內）
const HINT_R = 12;      // 離拱門多近、朝著拱門走時導覽員提示（公尺）
const HINT_AGAIN = 20;  // 同一座門多久才再提示一次（秒）

export interface GateFlow {
  readonly gates: readonly Gate[];
  /** 每格：走近提示、穿過去就 leave。paused：滑板挑戰比賽中，不出門也不提示 */
  update(dt: number, pos: THREE.Vector3, yaw: number, moving: boolean, paused: boolean): void;
}

/** leave：換到 key 館區、在 at 出生面向 yaw（navFlow 的淡出、存交接、重新載入） */
export function createGateFlow(map: ZooMap, zone: ZoneWorld, scene: THREE.Scene, hud: Hud, register: (m: THREE.Material) => void, leave: (key: string, at: Vec2, yaw: number) => void): GateFlow {
  const gates = zoneGates(map, zone.key);
  const nameOf = (key: string): string => ZONE_NAMES[key]?.name ?? key;
  if (gates.length) {
    scene.add(createArches(gates.map((g) => ({
      at: g.at, yaw: Math.atan2(g.out[0], g.out[1]),
      label: HUD_TEXT.map.gate.replace("{名}", nameOf(g.to)), color: ZONE_NAMES[g.to]?.color ?? "#3a7a5a",
    })), zone.heightAt, register, "zone-gates"));
  }
  const saidAt = gates.map(() => -Infinity);
  let clock = 0;

  return {
    gates,
    update(dt, pos, yaw, moving, paused) {
      clock += dt;
      if (paused) return;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      gates.forEach((g, i) => {
        const dx = pos.x - g.at[0], dz = pos.z - g.at[1];
        const along = dx * g.out[0] + dz * g.out[1], side = Math.abs(dx * g.out[1] - dz * g.out[0]);
        const facing = fx * g.out[0] + fz * g.out[1];
        if (moving && facing > FACING && along > PASS[0] && along < PASS[1] && side < PASS_SIDE) {
          const there = arriveAt(map, g.to, zone.key, g.at);
          leave(g.to, there?.at ?? map.zones[g.to].c, there?.yaw ?? yaw);
        } else if (along < 0 && Math.hypot(dx, dz) < HINT_R && facing > FACING && clock - saidAt[i] > HINT_AGAIN) {
          saidAt[i] = clock;
          hud.say(HUD_TEXT.guide, HUD_TEXT.map.gateHint.replace("{名}", nameOf(g.to)));
        }
      });
    },
  };
}
