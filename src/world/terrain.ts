// 地形網格：館區範圍內 2 公尺一格，外圍 8 公尺一格延伸到遠處（省三角形），同一張網格所以不會裂縫。
// heightAt 讀的是「畫出來的那張網格」的高度，角色、建築、樹放上去才會剛好貼地。
// UV 用公尺（u = x、v = -z），材質用 repeat 換算成貼圖大小。
import * as THREE from "three";
import type { Rect } from "../data/geom";
import type { HeightFn } from "./elevation";

export interface Terrain {
  mesh: THREE.Mesh;
  heightAt: HeightFn;
}

/** 一條軸上的格線位置：外圍粗、中間細 */
function axis(a0: number, a1: number, fine: number, far: number, coarse: number): number[] {
  const out: number[] = [];
  for (let a = a0 - far; a < a0; a += coarse) out.push(a);
  for (let a = a0; a < a1; a += fine) out.push(a);
  for (let a = a1; a <= a1 + far; a += coarse) out.push(a);
  return out;
}

/** 在遞增陣列裡找 a 落在哪一格（回傳左邊的索引） */
function cellIndex(arr: number[], a: number): number {
  let lo = 0, hi = arr.length - 2;
  if (a <= arr[0]) return 0;
  if (a >= arr[hi + 1]) return hi;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (arr[mid] <= a) lo = mid; else hi = mid - 1; }
  return lo;
}

/** 館區內的格距（公尺）：高程資料本身很平滑，1 公尺格跟 2 公尺看起來一樣，三角形卻多四倍（實測地形曾占一次畫面 27 萬） */
const FINE_M = 2;

/** 地形從館區範圍往外延伸幾公尺（霧要在這之前把地形完全蓋住，見 render/fog.ts） */
export const TERRAIN_FAR = 800;

export function createTerrain(rect: Rect, height: HeightFn, material: THREE.Material, opts = { fine: FINE_M, far: TERRAIN_FAR, coarse: 8 }): Terrain {
  const xs = axis(rect.x0, rect.x1, opts.fine, opts.far, opts.coarse);
  const zs = axis(rect.z0, rect.z1, opts.fine, opts.far, opts.coarse);
  const nx = xs.length, nz = zs.length;
  const H = new Float32Array(nx * nz);
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = xs[i], z = zs[j], y = height(x, z);
    H[k] = y;
    pos.set([x, y, z], k * 3);
    uv.set([x, -z], k * 2);
  }
  const index: number[] = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    index.push(a, c, b, b, c, d); // 逆時針朝上
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  // 不透明物件裡最後畫：樹、草、建築先把深度寫好，地面被擋住的像素顯示晶片直接跳過不算（內建顯示晶片 1920×1080 省 5～15 毫秒，2026-12-02 量）
  mesh.renderOrder = 1;

  // 跟網格三角形一致的高度（a-c-b、b-c-d 兩個三角形）
  const heightAt: HeightFn = (x, z) => {
    const i = cellIndex(xs, x), j = cellIndex(zs, z);
    const fx = THREE.MathUtils.clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
    const fz = THREE.MathUtils.clamp((z - zs[j]) / (zs[j + 1] - zs[j]), 0, 1);
    const ha = H[j * nx + i], hb = H[j * nx + i + 1], hc = H[(j + 1) * nx + i], hd = H[(j + 1) * nx + i + 1];
    return fx + fz <= 1 ? ha + (hb - ha) * fx + (hc - ha) * fz : hd + (hc - hd) * (1 - fx) + (hb - hd) * (1 - fz);
  };
  return { mesh, heightAt };
}
