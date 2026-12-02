// 垃圾桶：公園常見的圓筒形垃圾桶（墨綠烤漆桶身＋圓頂蓋＋投入口），放在部分長椅旁邊。
// 程式做幾何，全部一次繪製（InstancedMesh）。
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { hash01 } from "../data/random";
import type { Vec2 } from "../data/geom";
import type { PropSpot } from "./props";
import type { HeightFn } from "./elevation";
import { fillInstances } from "./instances";

const BIN_P = 0.5;      // 每張長椅旁邊放垃圾桶的機率
const BESIDE = 1.35;    // 垃圾桶中心離長椅中心（公尺，沿步道方向）：長椅長約 1.8
// 尺寸（公尺）：高約 0.95（成人腰部），直徑約 0.5
export const BIN_R = 0.25; // 桶身半徑（公尺），碰撞也用這個
const R = BIN_R, BODY_H = 0.8, LID_H = 0.15, OPENING = 0.09;

/** 長椅旁邊的位置：沿步道方向（長椅朝向的垂直方向）偏 BESIDE，左右隨機；
 *  ok：位置檢查（props.ts 的 propSpotFilter），轉角處偏出去落在路上或牆邊的就先試另一邊，都不行就不放 */
export function placeBins(benches: PropSpot[], seedKey: string, ok: (p: Vec2) => boolean): PropSpot[] {
  const spots: PropSpot[] = [];
  benches.forEach((b, i) => {
    if (hash01(seedKey, i * 2) > BIN_P) return;
    const first = hash01(seedKey, i * 2 + 1) < 0.5 ? 1 : -1;
    for (const side of [first, -first]) {
      // 長椅模型正面朝 +z，旋轉 yaw 後的 +x 方向就是沿步道方向
      const p: Vec2 = [b.x + Math.cos(b.yaw) * BESIDE * side, b.z - Math.sin(b.yaw) * BESIDE * side];
      if (ok(p)) { spots.push({ x: p[0], z: p[1], yaw: b.yaw }); return; }
    }
  });
  return spots;
}

function binGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(R, R * 0.92, BODY_H, 16).translate(0, BODY_H / 2, 0),               // 桶身（上寬下窄一點）
    new THREE.TorusGeometry(R, 0.018, 6, 16).rotateX(Math.PI / 2).translate(0, BODY_H, 0),         // 桶口的捲邊
    new THREE.CylinderGeometry(R * 0.55, R * 1.04, LID_H - OPENING * 0.5, 16).translate(0, BODY_H + OPENING + (LID_H - OPENING * 0.5) / 2, 0), // 圓頂蓋
    new THREE.CylinderGeometry(0.03, 0.03, OPENING, 6).translate(R * 0.7, BODY_H + OPENING / 2, 0),  // 蓋子撐柱（投入口兩側）
    new THREE.CylinderGeometry(0.03, 0.03, OPENING, 6).translate(-R * 0.7, BODY_H + OPENING / 2, 0),
  ].map((g) => g.toNonIndexed());
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

export function createBins(spots: PropSpot[], heightAt: HeightFn, register: (m: THREE.Material) => void): THREE.InstancedMesh {
  // 墨綠烤漆：半光澤金屬漆，不用純黑
  const mat = new THREE.MeshStandardMaterial({ color: "#2c4636", metalness: 0.35, roughness: 0.5 });
  register(mat);
  const mesh = new THREE.InstancedMesh(binGeometry(), mat, spots.length);
  mesh.name = "bin";
  fillInstances(mesh, spots, heightAt, -0.02); // 底部埋 2 公分，坡地上不會浮空
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
