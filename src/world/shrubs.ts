// 灌木：挑位置（placeShrubs，純計算）與做網格（createShrubs）分開。
// 位置兩種：①建築外圍鋪面外側種一排（基礎植栽），門口前面留空 ②步道邊隨機幾顆一叢。
// 形狀在 treeGen.ts 的 generateShrub；幾種形狀各一次繪製（InstancedMesh）。
import * as THREE from "three";
import { distToPolyline, forEachSegment, offsetRing, pointInRing, type Rect, type Vec2 } from "../data/geom";
import { fillInstances } from "./instances";
import { hash01 } from "../data/random";
import type { HeightFn } from "./elevation";
import { doorEdge } from "./facade";
import { generateShrub, type ShrubParams } from "./treeGen";

const ROW_OFFSET = 2.5;   // 灌木排離牆（公尺）：建築鋪面 1.6 公尺外再 0.9
const ROW_GAP = 1.5;      // 一排裡相鄰灌木的間距（公尺）：灌木半徑約 0.8，排起來接近綠籬又看得出一顆顆
const ROW_SKIP = 0.2;     // 一排裡每個位置不種的機率，綠籬才不會像尺量的
const DOOR_CLEAR = 3.5;   // 門口中心左右各留多少公尺不種
const PATH_CLEAR = 0.7;   // 灌木中心離步道邊緣至少（公尺）
const BUILDING_CLEAR = 2; // 離任何建築牆至少（公尺）：轉角或兩棟很近時不會種進別棟牆裡
const CLUMP_GAP = 14;     // 步道邊「一叢」的平均間距（公尺）
const CLUMP_P = 0.45;     // 每個位置種一叢的機率
const CLUMP_EDGE = 1.4;   // 一叢的中心離步道邊緣（公尺）
const PROP_CLEAR = 2;     // 離長椅、路燈中心至少（公尺）：長椅長約 1.8，灌木半徑約 0.8

const SHAPES: Omit<ShrubParams, "seed">[] = [
  // 卡片 0.45 公尺：葉子比樹冠細密，像修剪過的灌木；卡片要多才不會透出後面
  { radius: 0.8, height: 1.1, leafSize: 0.45, cards: 55 },   // 圓球型（像修剪過的杜鵑、月橘）
  { radius: 1.05, height: 0.85, leafSize: 0.45, cards: 60 }, // 扁寬型
  { radius: 0.6, height: 1.4, leafSize: 0.42, cards: 50 },   // 高窄型
];

export interface ShrubSpot { x: number; z: number; variant: number; scale: number; yaw: number }

/** avoid：已經放了東西的位置（長椅、路燈），灌木離它們至少 PROP_CLEAR */
/** doors：另外要空出來的門口（走得進去的建築，門不一定在最長那面牆的中間） */
export function placeShrubs(area: Rect, paths: { w: number; p: Vec2[] }[], buildingRings: Vec2[][], seedKey: string, avoid: { x: number; z: number }[] = [], doors: Vec2[] = []): ShrubSpot[] {
  const keepOut = buildingRings.map((r) => offsetRing(r, BUILDING_CLEAR));
  const spots: ShrubSpot[] = [];
  let n = 0;
  const tryAdd = (p: Vec2): void => {
    n++;
    if (p[0] < area.x0 || p[0] > area.x1 || p[1] < area.z0 || p[1] > area.z1) return;
    if (avoid.some((a) => Math.hypot(a.x - p[0], a.z - p[1]) < PROP_CLEAR)) return;
    if (paths.some((path) => distToPolyline(p, path.p) < path.w / 2 + PATH_CLEAR)) return;
    if (keepOut.some((r) => pointInRing(p, r))) return;
    spots.push({ x: p[0], z: p[1], variant: Math.floor(hash01(seedKey, n * 3) * SHAPES.length), scale: 0.8 + hash01(seedKey, n * 3 + 1) * 0.4, yaw: hash01(seedKey, n * 3 + 2) * Math.PI * 2 });
  };

  // ①基礎植栽：沿外推 ROW_OFFSET 的外框走一圈
  for (const ring of buildingRings) {
    const lens = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
    const d = doorEdge(lens), da = ring[d], db = ring[(d + 1) % ring.length];
    const door: Vec2 = [(da[0] + db[0]) / 2, (da[1] + db[1]) / 2];
    forEachSegment(offsetRing(ring, ROW_OFFSET), true, ([ax, az], [dx, dz], len) => {
      for (let s = ROW_GAP / 2; s < len; s += ROW_GAP) {
        const p: Vec2 = [ax + dx * s, az + dz * s];
        if (hash01(seedKey, n + 50000) < ROW_SKIP) { n++; continue; }
        if ([door, ...doors].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < DOOR_CLEAR + ROW_OFFSET)) { n++; continue; }
        tryAdd(p);
      }
    });
  }

  // ②步道邊一叢 2～4 顆
  for (const path of paths) {
    forEachSegment(path.p, false, ([ax, az], [dx, dz], len) => {
      for (let s = CLUMP_GAP * hash01(seedKey, n + 70000); s < len; s += CLUMP_GAP) {
        n++;
        if (hash01(seedKey, n + 80000) > CLUMP_P) continue;
        const side = hash01(seedKey, n + 90000) < 0.5 ? 1 : -1;
        const count = 2 + Math.floor(hash01(seedKey, n + 95000) * 3);
        const off = path.w / 2 + CLUMP_EDGE;
        for (let k = 0; k < count; k++) {
          const along = s + (k - (count - 1) / 2) * 1.3, out = off + (k % 2) * 0.9;
          tryAdd([ax + dx * along - dz * out * side, az + dz * along + dx * out * side]);
        }
      }
    });
  }
  return spots;
}

export function createShrubs(spots: ShrubSpot[], heightAt: HeightFn, leaves: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  SHAPES.forEach((shape, v) => {
    const mine = spots.filter((t) => t.variant === v);
    if (!mine.length) return;
    const mesh = new THREE.InstancedMesh(generateShrub({ ...shape, seed: 500 + v * 31 }), leaves, mine.length);
    fillInstances(mesh, mine, heightAt, -0.05, (t) => t.scale); // 底部埋 5 公分，看不到最下面那圈卡片的邊
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
