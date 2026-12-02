// 小物件：沿步道擺長椅（路燈的位置也用這裡的 placeAlongPaths，燈本身在 lamps.ts）。
// 位置（placeAlongPaths，純計算）：沿每條步道每隔 gap 公尺，放在路邊、面向步道，避開建築與別條路。
// 模型（loadProp）：Poly Haven 的 glTF，整個模型只有一個網格時直接拿來做 InstancedMesh，一種物件一次繪製。
import * as THREE from "three";
import { createGltfLoader } from "../render/gltfLoader";
import { distToPolyline, forEachSegment, offsetRing, pointInRing, type Rect, type Vec2 } from "../data/geom";
import { hash01 } from "../data/random";
import type { HeightFn } from "./elevation";
import { fillInstances } from "./instances";

const WALL_CLEAR = 2.5; // 離建築牆至少（公尺）
const PATH_CLEAR = 0.3; // 物件中心離任何步道邊緣至少（公尺）：轉角處偏移出去的點不會落在隔壁那條路上

export interface PropSpot { x: number; z: number; yaw: number }

export interface AlongOptions {
  gap: number;     // 同一條步道上兩個物件的間距（公尺）
  edgeGap: number; // 物件中心離步道邊緣（公尺）
  skip: number;    // 每個位置有機率不放（0～1），排列才不會像尺量的
}
// 長椅：深約 0.5 公尺，中心離路邊 0.9，椅腳踩在草地上、正面朝路
export const BENCH_ALONG: AlongOptions = { gap: 25, edgeGap: 0.9, skip: 0.35 };
// Poly Haven 這張長椅的椅面高 0.65 公尺（量的：從上往下打射線），真實公園長椅約 0.45；只壓高度，椅面變 0.49
export const BENCH_SCALE: [number, number, number] = [1, 0.75, 1];
export const BENCH_FOOT = { len: 1.8, depth: 0.6 }; // 長椅占地（公尺）：沿步道方向的長度、前後深度，碰撞用
export const BENCH_SEAT_H = 0.65 * BENCH_SCALE[1];

/** 小物件能不能放在 p：在範圍內、不在任何步道上、離建築牆夠遠 */
export function propSpotFilter(area: Rect, paths: { w: number; p: Vec2[] }[], buildingRings: Vec2[][]): (p: Vec2) => boolean {
  const keepOut = buildingRings.map((r) => offsetRing(r, WALL_CLEAR));
  return (p) => p[0] >= area.x0 && p[0] <= area.x1 && p[1] >= area.z0 && p[1] <= area.z1 &&
    !paths.some((path) => distToPolyline(p, path.p) < path.w / 2 + PATH_CLEAR) &&
    !keepOut.some((r) => pointInRing(p, r));
}

export function placeAlongPaths(paths: { w: number; p: Vec2[] }[], area: Rect, buildingRings: Vec2[][], seedKey: string, opt: AlongOptions = BENCH_ALONG): PropSpot[] {
  const ok = propSpotFilter(area, paths, buildingRings);
  const spots: PropSpot[] = [];
  let n = 0;
  for (const path of paths) {
    let carry = opt.gap / 2; // 每條路從半個間距開始，路口附近不會擠在一起
    forEachSegment(path.p, false, ([ax, az], [dx, dz], len) => {
      for (let s = carry; s < len; s += opt.gap) {
        n++;
        if (hash01(seedKey, n) < opt.skip) continue;
        const side = hash01(seedKey, n + 9999) < 0.5 ? 1 : -1;
        const off = path.w / 2 + opt.edgeGap;
        const p: Vec2 = [ax + dx * s - dz * off * side, az + dz * s + dx * off * side];
        if (!ok(p)) continue;
        // 模型正面朝 +z；轉到朝向步道（往路中心的方向）
        spots.push({ x: p[0], z: p[1], yaw: Math.atan2(dz * side, -dx * side) });
      }
      carry = ((carry - len) % opt.gap + opt.gap) % opt.gap;
    });
  }
  return spots;
}

/** 載入只有一個網格的 glTF，回傳它的幾何與材質（材質交給 register 給陰影系統登記） */
export async function loadProp(url: string): Promise<{ geometry: THREE.BufferGeometry; material: THREE.Material }> {
  const gltf = await createGltfLoader().loadAsync(url);
  const meshes: THREE.Mesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  if (meshes.length !== 1) throw new Error(`${url} 有 ${meshes.length} 個網格，目前只支援一個`);
  const geometry = meshes[0].geometry.clone().applyMatrix4(meshes[0].matrixWorld);
  return { geometry, material: meshes[0].material as THREE.Material };
}

/** name：給測試與除錯找得到（例：截圖腳本用 "bench" 找長椅）；scale：[x, y, z] 縮放（模型比例不對時用） */
export function createProps(name: string, prop: { geometry: THREE.BufferGeometry; material: THREE.Material }, spots: PropSpot[], heightAt: HeightFn, scale: [number, number, number] = [1, 1, 1]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(prop.geometry, prop.material, spots.length);
  mesh.name = name;
  fillInstances(mesh, spots, heightAt, 0, () => scale);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
