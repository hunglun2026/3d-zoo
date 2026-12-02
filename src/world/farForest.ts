// 遠景樹林（替身）：遠處的樹用「兩片交叉的直立卡片」代替，卡片上貼的是開場時把程序樹拍成的一張照片。
// 每棵 10 個三角形（交叉兩片 × 正反兩面，加一片朝上的俯視卡片）、不投影，幾千棵只要一次繪製；光照照常算，夜裡一樣會暗。
// 照片只拍顏色（不打光），光影交給場景，近處真樹和遠處替身的明暗才一致。
import * as THREE from "three";
import type { HeightFn } from "./elevation";
import type { TreeGeometry } from "./treeGen";
import type { TreeSpot } from "./vegetation";
import { fillInstances } from "./instances";

const SNAP = 256; // 替身照片每個視角的邊長（像素）；照片左半是側面、右半是俯視
const IMPOSTOR_SHADE = 0.65; // 替身顏色倍率（截圖並排比對近處真樹後定的）
const CROWN_AT = 0.62; // 水平卡片放在樹高的幾成（樹冠中段），從上往下看才不會看到交叉的十字

export interface ImpostorLooks { bark: THREE.Texture | null; leaves: THREE.Texture | null; leafTint: THREE.Color }

/** 把一棵樹從側面拍成帶透明的照片（只有顏色），回傳照片與樹的寬高 */
function snapshot(renderer: THREE.WebGLRenderer, tree: TreeGeometry, looks: ImpostorLooks): { tex: THREE.Texture; w: number; h: number } {
  const scene = new THREE.Scene();
  const wood = new THREE.Mesh(tree.wood, new THREE.MeshBasicMaterial({ map: looks.bark, color: "#6b5a48" }));
  const leaf = new THREE.Mesh(tree.leaves, new THREE.MeshBasicMaterial({ map: looks.leaves, color: looks.leafTint, alphaTest: 0.5, side: THREE.DoubleSide }));
  scene.add(wood, leaf);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const w = Math.max(size.x, size.z), h = size.y;
  const s = Math.max(w, h) / 2;
  const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2;
  const side = new THREE.OrthographicCamera(cx - s, cx + s, cy + s, cy - s, -100, 100);
  side.position.set(0, 0, 50); side.lookAt(0, 0, 0);
  const t = w / 2; // 俯視：以樹幹為中心、邊長 w 的正方形
  const top = new THREE.OrthographicCamera(-t, t, t, -t, -100, 100);
  top.position.set(0, 50, 0); top.up.set(0, 0, -1); top.lookAt(0, 0, 0);
  const rt = new THREE.WebGLRenderTarget(SNAP * 2, SNAP, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const prevTarget = renderer.getRenderTarget(), prevAlpha = renderer.getClearAlpha(), prevColor = renderer.getClearColor(new THREE.Color());
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  rt.viewport.set(0, 0, SNAP, SNAP); renderer.setRenderTarget(rt); renderer.render(scene, side);
  rt.viewport.set(SNAP, 0, SNAP, SNAP); renderer.setRenderTarget(rt); renderer.render(scene, top);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  // 側面照片的取景是 2s×2s 的正方形（只佔左半），記下樹在照片裡的範圍，卡片才不會變形
  rt.texture.userData.frame = { u0: (box.min.x - (cx - s)) / (2 * s) / 2, u1: (box.max.x - (cx - s)) / (2 * s) / 2, v0: (box.min.y - (cy - s)) / (2 * s), v1: (box.max.y - (cy - s)) / (2 * s) };
  return { tex: rt.texture, w, h };
}

/** 兩片交叉卡片（每片正反兩面各自朝外，法線帶一點往上，樹冠頂比較亮） */
function crossCards(w: number, h: number, bottom: number, frame: { u0: number; u1: number; v0: number; v1: number }): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const ang of [0, Math.PI / 2]) {
    for (const face of [1, -1]) {
      const dx = Math.cos(ang) * w / 2, dz = Math.sin(ang) * w / 2;
      const n = new THREE.Vector3(-Math.sin(ang) * face, 0.6, Math.cos(ang) * face).normalize();
      const i0 = pos.length / 3;
      const corners: [number, number, number, number][] = [[-1, 0, frame.u0, frame.v0], [1, 0, frame.u1, frame.v0], [1, 1, frame.u1, frame.v1], [-1, 1, frame.u0, frame.v1]];
      for (const [sx, sy, u, v] of corners) {
        pos.push(sx * dx, bottom + sy * h, sx * dz); nor.push(n.x, n.y, n.z); uv.push(face > 0 ? u : frame.u1 + frame.u0 - u, v);
      }
      if (face > 0) idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3); else idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
    }
  }
  // 水平卡片（俯視照片，在貼圖右半），朝上
  const y = bottom + h * CROWN_AT, i0 = pos.length / 3, r = w / 2;
  for (const [sx, sz, u, v] of [[-1, 1, 0.5, 0], [1, 1, 1, 0], [1, -1, 1, 1], [-1, -1, 0.5, 1]] as const) {
    pos.push(sx * r, y, sz * r); nor.push(0, 1, 0); uv.push(u, v);
  }
  idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function createFarForest(renderer: THREE.WebGLRenderer, tree: TreeGeometry, looks: ImpostorLooks, spots: TreeSpot[], heightAt: HeightFn, register: (m: THREE.Material) => void): THREE.InstancedMesh {
  const snap = snapshot(renderer, tree, looks);
  const frame = snap.tex.userData.frame as { u0: number; u1: number; v0: number; v1: number };
  const geo = crossCards(snap.w, snap.h, -0.3, frame);
  // 顏色壓暗：真樹樹冠裡有自己的陰影與 AO，替身是平的、整片受光，不壓暗的話遠近交界看得出來
  const mat = new THREE.MeshStandardMaterial({ map: snap.tex, color: new THREE.Color().setScalar(IMPOSTOR_SHADE), alphaTest: 0.5, roughness: 1, metalness: 0, envMapIntensity: 0.35 });
  register(mat);
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  fillInstances(mesh, spots, heightAt, 0, (t) => t.scale);
  mesh.receiveShadow = true;
  return mesh;
}
