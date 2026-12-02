// 把物件放到地形上的共用小工具：位置（x、z、朝向）→ InstancedMesh 用的變換矩陣，高度取地形。
import * as THREE from "three";
import type { HeightFn } from "./elevation";

const UP = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();

/** dy：往上（正）或往下埋（負）多少公尺；scale：數字等比，或 [x, y, z] */
export function spotMatrix(spot: { x: number; z: number; yaw: number }, heightAt: HeightFn, dy = 0, scale: number | [number, number, number] = 1): THREE.Matrix4 {
  p.set(spot.x, heightAt(spot.x, spot.z) + dy, spot.z);
  if (typeof scale === "number") s.setScalar(scale); else s.set(...scale);
  return new THREE.Matrix4().compose(p, q.setFromAxisAngle(UP, spot.yaw), s);
}

/** 把每個位置寫進 InstancedMesh，順便算好包圍球（不算的話整組會被錯誤裁掉） */
export function fillInstances<T extends { x: number; z: number; yaw: number }>(mesh: THREE.InstancedMesh, spots: T[], heightAt: HeightFn, dy = 0, scale: (s: T, i: number) => number | [number, number, number] = () => 1): void {
  spots.forEach((spot, i) => mesh.setMatrixAt(i, spotMatrix(spot, heightAt, dy, scale(spot, i))));
  mesh.computeBoundingSphere();
}
