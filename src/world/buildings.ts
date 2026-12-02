// 建築：照 OSM 外框與高度擠出。每棟分四層讓輪廓不像積木：
// 石材底座（貼地、略外凸）→ 立面（窗、門、素牆，見 facade.ts）→ 頂端清水混凝土簷口（外凸一圈）→ 平屋頂。
// 樓層交界加一圈細腰帶，樓層貼圖上下接起來的地方不會看到接縫，看起來也像真的建築線腳。
// 山坡上的建築從外框最低點往下多埋 0.5 公尺，不會懸空；屋頂高度以最高點起算。
// 所有建築的同一部位合成一個網格，繪製次數不隨棟數增加。
import * as THREE from "three";
import type { Building } from "../data/zooMap";
import { normalizeRing, offsetRing, type Vec2 } from "../data/geom";
import type { HeightFn } from "./elevation";
import { MeshBuilder, type WallGap } from "./meshBuilder";
import { hash01 } from "../data/random";
import { doorEdge, layoutWall, storeyLevels, type FacadeAtlas } from "./facade";

const PLINTH_H = 0.55;    // 底座露出地面的高度（公尺），約小腿高
const PLINTH_OUT = 0.06;  // 底座比牆面外凸（公尺），石材貼面的厚度
const CORNICE_H = 0.45;   // 簷口高度（公尺）
const CORNICE_OUT = 0.25; // 簷口外凸（公尺），在牆上投出一條陰影，輪廓才有層次
const BAND_H = 0.18, BAND_OUT = 0.05; // 樓層腰帶高度與外凸（公尺）
const BURY = 0.5;         // 往地下多埋（公尺），坡地上不會露出縫

export interface BuildingMaterials { wall: THREE.Material; plinth: THREE.Material; cornice: THREE.Material }
export interface BuildingMeshes { walls: THREE.Mesh; plinth: THREE.Mesh; cornice: THREE.Mesh }

/** doors：走得進去的建築（id → 門洞），門那格挖空、底座斷開；其他建築照舊是實心 */
export function createBuildings(list: Building[], heightAt: HeightFn, mats: BuildingMaterials, atlas: FacadeAtlas, doors = new Map<number, WallGap>()): BuildingMeshes {
  const walls = new MeshBuilder(), plinth = new MeshBuilder(), cornice = new MeshBuilder();
  for (const b of list) {
    const ring = normalizeRing(b.p);
    if (ring.length < 3) continue;
    const gs = ring.map(([x, z]) => heightAt(x, z));
    const gMin = Math.min(...gs), gMax = Math.max(...gs);
    const top = gMax + b.h;
    // 立面從底座頂（稍微伸進底座）到屋頂（簷口裡面那段被擋住，但從下往上看才不會透出天空）
    const f0 = gMax + PLINTH_H - 0.05;
    const gap = doors.get(b.id);
    addFacade(walls, ring, String(b.id), f0, top, atlas, gap);
    plinth.ring(offsetRing(ring, PLINTH_OUT), gMin - BURY, gMax + PLINTH_H, gap);
    // 底座頂以下的牆被底座蓋住，只補一圈素牆避免底座外凸處看到縫
    walls.ring(ring, gMin - BURY, f0, gap);
    const levels = storeyLevels(f0, top - CORNICE_H);
    for (const y of levels.slice(1, -1)) cornice.ring(offsetRing(ring, BAND_OUT), y - BAND_H / 2, y + BAND_H / 2);
    const edge = offsetRing(ring, CORNICE_OUT);
    cornice.ring(edge, top - CORNICE_H, top);
    cornice.cap(edge, top);
  }
  const mk = (builder: MeshBuilder, mat: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(builder.build(), mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  return { walls: mk(walls, mats.wall), plinth: mk(plinth, mats.plinth), cornice: mk(cornice, mats.cornice) };
}

const WINDOW_OFF = 0.3;            // 夜晚幾成窗戶不亮（有的房間沒開燈）
const WINDOW_LIT = [0.55, 1] as const; // 亮的窗戶亮度範圍

/** 每格窗戶夜晚亮多少：固定亂數，每次載入一樣 */
function windowLit(key: string): number {
  return hash01(key, 0) < WINDOW_OFF ? 0 : WINDOW_LIT[0] + (WINDOW_LIT[1] - WINDOW_LIT[0]) * hash01(key, 1);
}

/** 一棟的立面：每面牆切成開間與樓層，各貼圖集的一格；門放在最長那面牆（有門洞時放門洞那面，門那格只蓋門洞上方的素牆） */
function addFacade(mb: MeshBuilder, ring: Vec2[], id: string, y0: number, y1: number, atlas: FacadeAtlas, gap?: WallGap): void {
  const lens = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
  const door = gap?.edge ?? doorEdge(lens);
  let sBase = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    for (const bay of layoutWall(id, i, lens[i], y0, y1, i === door)) {
      if (gap && bay.cell === "door") {
        if (gap.top < bay.y1) mb.panel(a, b, bay.s0, bay.s1, Math.max(bay.y0, gap.top), bay.y1, atlas.cells.plain, sBase);
        continue;
      }
      mb.panel(a, b, bay.s0, bay.s1, bay.y0, bay.y1, atlas.cells[bay.cell], sBase, windowLit(`${id}-${i}-${bay.s0.toFixed(1)}-${bay.y0.toFixed(1)}`));
    }
    sBase += lens[i];
  });
}
