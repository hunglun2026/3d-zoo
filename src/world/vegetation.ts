// 植被：在草地上種樹。挑位置（placeTrees，純計算）與做網格（createTrees）分開。
// 位置：網格加隨機偏移（間距約 SPACING），離步道邊緣至少 PATH_CLEAR、離建築牆至少 WALL_CLEAR 才種；
// 同一個館區每次都種在同樣位置（固定亂數種子）。
// 網格：幾種樹形各做一次幾何，用 InstancedMesh 重複種（每種樹形 2 次繪製：木頭＋葉子）。
import * as THREE from "three";
import { distToPolyline, offsetRing, pointInRing, type Rect, type Vec2 } from "../data/geom";
import { hash01 } from "../data/random";
import type { HeightFn } from "./elevation";
import { generateTree, type TreeParams } from "./treeGen";
import { fillInstances } from "./instances";

const SPACING = 9;       // 樹與樹的平均間距（公尺）
const DENSITY = 0.55;    // 每個網格點種樹的機率，留一些空地
const PATH_CLEAR = 1.5;  // 樹幹離步道邊緣（公尺）
const WALL_CLEAR = 3.5;  // 樹幹離建築牆（公尺）
const VARIANTS = 3;      // 幾種樹形

export interface TreeSpot { x: number; z: number; variant: number; scale: number; yaw: number }

export interface PlaceOptions { spacing?: number; density?: number; exclude?: Rect }

/** buildingRings：建築外框（已逆時針），這裡自己往外推 WALL_CLEAR 當禁區；exclude：這塊不種（遠景樹林避開近處） */
export function placeTrees(area: Rect, paths: { w: number; p: Vec2[] }[], buildingRings: Vec2[][], seedKey: string, opt: PlaceOptions = {}): TreeSpot[] {
  const spacing = opt.spacing ?? SPACING, density = opt.density ?? DENSITY, ex = opt.exclude;
  const keepOut = buildingRings.map((r) => offsetRing(r, WALL_CLEAR));
  const spots: TreeSpot[] = [];
  let n = 0;
  for (let x = area.x0; x < area.x1; x += spacing) {
    for (let z = area.z0; z < area.z1; z += spacing) {
      n++;
      if (hash01(seedKey, n * 5) > density) continue;
      const p: Vec2 = [x + (hash01(seedKey, n * 5 + 1) - 0.5) * spacing * 0.8, z + (hash01(seedKey, n * 5 + 2) - 0.5) * spacing * 0.8];
      if (ex && p[0] > ex.x0 && p[0] < ex.x1 && p[1] > ex.z0 && p[1] < ex.z1) continue;
      if (paths.some((path) => distToPolyline(p, path.p) < path.w / 2 + PATH_CLEAR)) continue;
      if (keepOut.some((r) => pointInRing(p, r))) continue;
      spots.push({ x: p[0], z: p[1], variant: Math.floor(hash01(seedKey, n * 5 + 3) * VARIANTS), scale: 0.8 + hash01(seedKey, n * 5 + 4) * 0.45, yaw: hash01(seedKey, n * 7) * Math.PI * 2 });
    }
  }
  return spots;
}

/** 第 v 種樹形的幾何（近處真樹與遠景替身共用同一個生成結果） */
/** 第 v 種樹形縮放 1 時的樹幹底部半徑（公尺），碰撞用，不必產生整棵樹 */
export function trunkRadius(v: number): number {
  return SHAPES[v % SHAPES.length].trunkR;
}

/** lite：中低畫質用的省版樹冠（卡片少、每張大一點，樹冠一樣滿但疊的層少；葉片卡片一層層疊是樹最貴的地方） */
export function treeShape(v: number, lite = false): ReturnType<typeof generateTree> {
  const s = SHAPES[v % SHAPES.length];
  return generateTree({ ...s, ...(lite ? { leafCards: Math.round(s.leafCards * LITE.cards), leafSize: s.leafSize * LITE.size } : {}), seed: 1000 + v * 77 });
}
const LITE = { cards: 0.6, size: 1.15 } as const;

const SHAPES: Omit<TreeParams, "seed">[] = [
  // 葉團卡片約 1.4 公尺：葉團圖裡約 30 片葉子，一片約 10 公分，接近真實的樟樹葉
  { height: 11, trunkR: 0.28, crownStart: 0.35, mainBranches: 7, leafSize: 1.4, leafCards: 11 },  // 樟樹型：寬圓樹冠
  { height: 9, trunkR: 0.32, crownStart: 0.3, mainBranches: 8, leafSize: 1.5, leafCards: 12 },    // 榕樹型：低矮、樹冠更寬
  { height: 13, trunkR: 0.24, crownStart: 0.45, mainBranches: 6, leafSize: 1.3, leafCards: 10 },  // 高瘦型
];

export function createTrees(spots: TreeSpot[], heightAt: HeightFn, bark: THREE.Material, leaves: THREE.Material[], lite = false): THREE.Group {
  const group = new THREE.Group();
  for (let v = 0; v < VARIANTS; v++) {
    const mine = spots.filter((t) => t.variant === v);
    if (!mine.length) continue;
    const geo = treeShape(v, lite);
    const wood = new THREE.InstancedMesh(geo.wood, bark, mine.length);
    const leaf = new THREE.InstancedMesh(geo.leaves, leaves[v % leaves.length], mine.length);
    for (const mesh of [wood, leaf]) {
      fillInstances(mesh, mine, heightAt, 0, (t) => t.scale);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}
