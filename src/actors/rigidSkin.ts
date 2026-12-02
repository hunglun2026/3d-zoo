// 把「一塊一塊各自動的網格」（Kenney Cube Pets：身體、四隻腳是 5 個節點，動畫直接改節點位置轉動）
// 合成一個有骨架的網格：每塊變成一根骨頭（原本的節點留著當骨頭，動畫照樣推它），頂點只綁那一根、權重 1。
// 5 次繪製變 1 次，動作完全一樣。所有塊要用同一個材質。
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** root 底下的網格合成一個 SkinnedMesh，掛在 root 上；原本的網格不再畫、只當骨頭。回傳合成的網格（沒有網格就 null） */
export function mergeRigidParts(root: THREE.Object3D): THREE.SkinnedMesh | null {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const parts: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
  if (parts.length === 0) return null;
  const geos = parts.map((m, i) => {
    const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld));
    const n = g.getAttribute("position").count;
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0).map((_, k) => (k % 4 === 0 ? i : 0)), 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Array(n * 4).fill(0).map((_, k) => (k % 4 === 0 ? 1 : 0)), 4));
    return g;
  });
  const geometry = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  if (!geometry) throw new Error("合併動物網格失敗：各塊的頂點屬性不一樣");
  const mesh = new THREE.SkinnedMesh(geometry, parts[0].material);
  mesh.castShadow = parts[0].castShadow;
  mesh.receiveShadow = parts[0].receiveShadow;
  root.add(mesh);
  mesh.updateMatrixWorld(true);
  // 骨頭的「綁定時位置」＝現在（靜止姿勢）的世界位置；之後動畫改節點，頂點跟著那一塊走
  mesh.bind(new THREE.Skeleton(parts as unknown as THREE.Bone[]), mesh.matrixWorld);
  for (const p of parts) {
    p.visible = false;
    p.castShadow = false;
  }
  return mesh;
}
