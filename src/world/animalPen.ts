// 動物的家（圍欄區）：在館區裡找一塊離步道、建築都夠遠的草地，圍一圈木頭欄杆，裡面放竹叢與石頭。
// 只管位置與場景物件；動物本身在 actors/animals.ts。欄杆變成一排碰撞圓，玩家進不去。
import * as THREE from "three";
import { distToPolyline, pointInRing, type Rect, type Vec2 } from "../data/geom";
import { seededRandom } from "../data/random";
import type { HeightFn } from "./elevation";
import type { Circle } from "./zoneScene";

const PEN_R = 9;           // 圍欄半徑（公尺）：三隻大貓熊走得開，又不會大到看不到牠們
const MIN_R = 6;           // 空地不夠大時最小縮到多少
const CLEAR = 2.5;         // 欄杆外面離步道邊、建築至少留多寬（公尺），人站得到欄杆前面看
const EDGE = 12;           // 離館區範圍邊界至少多遠
const SEARCH_STEP = 3;     // 找空地的格距（公尺）
const POST_GAP = 1.6;      // 欄杆柱子間距（公尺）
const POST = { w: 0.12, h: 1.1 } as const;            // 柱子粗細、高（公尺）：欄杆約 1.1 公尺（完成標準）
const RAILS = [0.45, 0.95] as const;                  // 兩根橫木的高度（公尺）
const RAIL = { h: 0.08, d: 0.06 } as const;           // 橫木高、厚
const WOOD = "#7a5a3c";                               // 木頭色（sRGB，不用純黑白）
const BAMBOO = { clumps: 5, stalks: 9, h: [3.2, 4.8], r: 0.045, spread: 0.6, color: "#6f9a3c" } as const; // 竹叢
const LEAVES = { perStalk: 3, size: [0.35, 0.6], color: "#4f7d2e" } as const; // 竹葉：每根竹子上半段幾團（壓扁的多面體，跟方塊小人一樣卡通）
const ROCKS = { n: 6, size: [0.5, 1.1], color: "#8a8780" } as const;
const COLLIDER_R = 0.25;   // 欄杆碰撞圓半徑；圓心間距小於玩家直徑（0.6），人鑽不過去
const COLLIDER_GAP = 0.45;

export interface PenSpot { x: number; z: number; r: number }

/** 找最靠近館區中心、四周夠空的地方；完全找不到回 null */
export function pickPenSpot(rect: Rect, center: Vec2, paths: { w: number; p: Vec2[] }[], rings: Vec2[][]): PenSpot | null {
  let best: PenSpot | null = null, bestScore = Infinity;
  for (let x = rect.x0 + EDGE; x <= rect.x1 - EDGE; x += SEARCH_STEP) {
    for (let z = rect.z0 + EDGE; z <= rect.z1 - EDGE; z += SEARCH_STEP) {
      const p: Vec2 = [x, z];
      if (rings.some((r) => pointInRing(p, r))) continue;
      const room = Math.min(
        ...paths.map((q) => distToPolyline(p, q.p) - q.w / 2),
        ...rings.map((r) => distToPolyline(p, [...r, r[0]])),
      ) - CLEAR; // 迴圈範圍已經離館區邊界 EDGE 以上
      if (room < MIN_R) continue;
      const r = Math.min(PEN_R, room);
      const score = Math.hypot(x - center[0], z - center[1]) + (PEN_R - r) * 20; // 夠大的優先，再挑近的
      if (score < bestScore) { bestScore = score; best = { x, z, r }; }
    }
  }
  return best;
}

/** 範圍（樹不要種進來） */
export function penRect(s: PenSpot): Rect {
  return { x0: s.x - s.r - 1, z0: s.z - s.r - 1, x1: s.x + s.r + 1, z1: s.z + s.r + 1 };
}

/** 欄杆、竹叢、石頭；回傳場景物件與欄杆的碰撞圓 */
export function createPen(s: PenSpot, heightAt: HeightFn, register: (m: THREE.Material) => void, seed: number): { group: THREE.Group; colliders: Circle[] } {
  const group = new THREE.Group();
  group.name = "pen";
  group.add(fence(s, heightAt, solidMat(WOOD, 0.9, register)));
  const rand = seededRandom(seed);
  // 竹叢靠欄杆內側一圈，中間留給大貓熊；石頭散在中間
  const clumps = Array.from({ length: BAMBOO.clumps }, (_, c): Vec2 => {
    const a = (c / BAMBOO.clumps) * Math.PI * 2 + rand() * 0.6, d = s.r * (0.55 + rand() * 0.3);
    return [s.x + Math.cos(a) * d, s.z + Math.sin(a) * d];
  });
  const stones = Array.from({ length: ROCKS.n }, (): Vec2 => {
    const a = rand() * Math.PI * 2, d = s.r * (0.3 + rand() * 0.55);
    return [s.x + Math.cos(a) * d, s.z + Math.sin(a) * d];
  });
  group.add(...createGreenery(clumps, stones, heightAt, register, rand));
  group.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  const n = Math.ceil((2 * Math.PI * s.r) / COLLIDER_GAP);
  const colliders = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: s.x + Math.cos(a) * s.r, z: s.z + Math.sin(a) * s.r, r: COLLIDER_R };
  });
  return { group, colliders };
}

/** 柱子＋兩根橫木，全部併成一個網格（一次繪製） */
function fence(s: PenSpot, heightAt: HeightFn, m: THREE.Material): THREE.Mesh {
  const n = Math.max(8, Math.round((2 * Math.PI * s.r) / POST_GAP));
  const parts: THREE.BufferGeometry[] = [];
  const at = (i: number): THREE.Vector3 => {
    const a = (i / n) * Math.PI * 2, x = s.x + Math.cos(a) * s.r, z = s.z + Math.sin(a) * s.r;
    return new THREE.Vector3(x, heightAt(x, z), z);
  };
  for (let i = 0; i < n; i++) {
    const p = at(i), q = at(i + 1);
    parts.push(new THREE.BoxGeometry(POST.w, POST.h, POST.w).translate(p.x, p.y + POST.h / 2, p.z));
    const len = Math.hypot(q.x - p.x, q.z - p.z), yaw = Math.atan2(q.x - p.x, q.z - p.z);
    for (const h of RAILS) {
      const rail = new THREE.BoxGeometry(RAIL.d, RAIL.h, len).rotateY(yaw);
      parts.push(rail.translate((p.x + q.x) / 2, (p.y + q.y) / 2 + h, (p.z + q.z) / 2));
    }
  }
  const geo = mergeBoxes(parts);
  return new THREE.Mesh(geo, m);
}

/** 好幾個 BoxGeometry 併成一個（屬性都一樣，直接接起來） */
function mergeBoxes(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    pos.push(...(g.getAttribute("position").array as Float32Array));
    nor.push(...(g.getAttribute("normal").array as Float32Array));
    for (const i of g.getIndex()!.array) idx.push(base + i);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

/** 單色材質（登記陰影） */
function solidMat(color: string, rough: number, register: (m: THREE.Material) => void): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
  register(m);
  return m;
}

/** 竹叢（clumps 每叢一個位置）＋竹葉＋石頭（stones 每顆一個位置）：圍欄與室內展場共用（三個 InstancedMesh） */
export function createGreenery(clumps: Vec2[], stones: Vec2[], heightAt: HeightFn, register: (m: THREE.Material) => void, rand: () => number, maxH = Infinity): THREE.Object3D[] {
  const mat = (color: string, rough: number): THREE.MeshStandardMaterial => solidMat(color, rough, register);
  const stalks = bamboo(clumps, heightAt, mat(BAMBOO.color, 0.6), rand, maxH);
  const out = [stalks, bambooLeaves(stalks, mat(LEAVES.color, 0.8), rand), rocks(stones, heightAt, mat(ROCKS.color, 0.9), rand)];
  out.forEach((o) => { o.castShadow = true; o.receiveShadow = true; });
  return out;
}

/** 竹叢：每叢幾根細長圓柱，稍微往外歪；全部用一個 InstancedMesh */
/** maxH：竹子最高多高（公尺，室內不穿出天花板） */
function bamboo(clumps: Vec2[], heightAt: HeightFn, m: THREE.Material, rand: () => number, maxH: number): THREE.InstancedMesh {
  const geo = new THREE.CylinderGeometry(BAMBOO.r * 0.7, BAMBOO.r, 1, 6).translate(0, 0.5, 0);
  const mesh = new THREE.InstancedMesh(geo, m, clumps.length * BAMBOO.stalks);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let k = 0;
  for (const [cx, cz] of clumps) {
    for (let i = 0; i < BAMBOO.stalks; i++) {
      const ox = (rand() - 0.5) * BAMBOO.spread, oz = (rand() - 0.5) * BAMBOO.spread, h = Math.min(maxH, BAMBOO.h[0] + rand() * (BAMBOO.h[1] - BAMBOO.h[0]));
      q.setFromEuler(e.set(oz * 0.25, 0, -ox * 0.25));
      mtx.compose(new THREE.Vector3(cx + ox, heightAt(cx + ox, cz + oz) - 0.05, cz + oz), q, new THREE.Vector3(1, h, 1));
      mesh.setMatrixAt(k++, mtx);
    }
  }
  return mesh;
}

/** 竹葉：沿每根竹子上半段放幾團 */
function bambooLeaves(stalks: THREE.InstancedMesh, m: THREE.Material, rand: () => number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), m, stalks.count * LEAVES.perStalk);
  const base = new THREE.Matrix4(), mtx = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  let k = 0;
  for (let i = 0; i < stalks.count; i++) {
    stalks.getMatrixAt(i, base);
    base.decompose(p, q, sc); // sc.y 是竹子高
    for (let j = 0; j < LEAVES.perStalk; j++) {
      const t = 0.55 + (j / LEAVES.perStalk) * 0.45, sz = LEAVES.size[0] + rand() * (LEAVES.size[1] - LEAVES.size[0]);
      const at = new THREE.Vector3(0, t * sc.y, 0).applyQuaternion(q).add(p).add(new THREE.Vector3((rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4));
      mtx.compose(at, new THREE.Quaternion().setFromEuler(e.set(0, rand() * 6, 0)), new THREE.Vector3(sz * 1.4, sz * 0.6, sz * 1.4));
      mesh.setMatrixAt(k++, mtx);
    }
  }
  return mesh;
}

/** 石頭：壓扁的多面體，半埋在地裡 */
function rocks(stones: Vec2[], heightAt: HeightFn, m: THREE.Material, rand: () => number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), m, stones.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < stones.length; i++) {
    const [x, z] = stones[i];
    const sz = ROCKS.size[0] + rand() * (ROCKS.size[1] - ROCKS.size[0]);
    q.setFromEuler(e.set(rand(), rand() * 6, rand()));
    mtx.compose(new THREE.Vector3(x, heightAt(x, z) + sz * 0.15, z), q, new THREE.Vector3(sz * 1.3, sz * 0.7, sz));
    mesh.setMatrixAt(i, mtx);
  }
  return mesh;
}
