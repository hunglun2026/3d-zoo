// 小人的外觀：Kenney 方塊小人放進寫實場景會「顏色髒、輪廓糊」，這裡補兩件事：
// 1. 材質：顏色飽和度提高（場景的 AgX 調色會把鮮豔色壓灰）、暗部補一點自發光（背光面不會變成泥巴色）、表面帶一點柔光
// 2. 描邊：反轉外殼（inverted hull），每個網格多一層沿法線往外撐、只畫背面的深色殼，邊緣就出現卡通輪廓線
//    方塊模型是硬邊，同一個角的頂點法線各朝各的方向，直接撐開角會裂開；所以另外算一組「同位置平均」的法線給描邊用
import * as THREE from "three";
import { chainShaderPatch, replaceInclude } from "../render/shaderPatch";

const SATURATION = 1.25;  // 顏色飽和度倍率
const LIFT = 0.22;        // 暗部補光：自發光＝顏色 × 這個值
const ROUGHNESS = 0.6;    // 原本 1（完全霧面），低一點有柔和的反光，比較像塑膠玩具
const OUTLINE_W = 0.012;  // 描邊寬度（模型原本單位；小人放大約 2 倍，實際約 2.4 公分）
const OUTLINE_COLOR = "#2a2230"; // 深紫灰，比純黑柔和

/** 調整共用材質（要在登記給陰影 CSM 之後呼叫：CSM 會覆蓋 onBeforeCompile，chainShaderPatch 會接在它後面） */
export function styleKidMaterial(m: THREE.MeshStandardMaterial): void {
  m.roughness = ROUGHNESS;
  m.emissive.setScalar(1);
  m.emissiveMap = m.map;
  m.emissiveIntensity = LIFT;
  chainShaderPatch(m, "kid-saturate", (shader) => {
    shader.fragmentShader = replaceInclude(shader.fragmentShader, "map_fragment", `#include <map_fragment>
  { float g = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = max(mix(vec3(g), diffuseColor.rgb, ${SATURATION.toFixed(2)}), 0.0); }`);
  });
}

const smoothCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** 同一個位置的頂點共用一個平均法線（存成 outlineNormal），描邊撐開時角才不會裂 */
function withSmoothNormals(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const hit = smoothCache.get(src);
  if (hit) return hit;
  const g = src.clone();
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  const sum = new Map<string, THREE.Vector3>(), key = (i: number): string =>
    `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const v = sum.get(k) ?? new THREE.Vector3();
    v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i);
    sum.set(k, v);
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = sum.get(key(i))!.clone().normalize();
    out.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute("outlineNormal", new THREE.BufferAttribute(out, 3));
  smoothCache.set(src, g);
  return g;
}

let outlineMaterial: THREE.MeshBasicMaterial | null = null;

/** 全部小人共用一個描邊材質：只畫背面，頂點沿 outlineNormal 往外推（推在蒙皮之前，跟著骨頭一起動） */
function getOutlineMaterial(): THREE.MeshBasicMaterial {
  if (outlineMaterial) return outlineMaterial;
  const m = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = "attribute vec3 outlineNormal;\n" +
      replaceInclude(shader.vertexShader, "begin_vertex", `#include <begin_vertex>\n  transformed += outlineNormal * ${OUTLINE_W.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => "kid-outline";
  outlineMaterial = m;
  return m;
}

/** 給一個小人加描邊：每個蒙皮網格旁邊多一個共用骨架的描邊網格（不投影、不接受陰影） */
export function addOutline(root: THREE.Object3D): void {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  for (const src of meshes) {
    const shell = new THREE.SkinnedMesh(withSmoothNormals(src.geometry), getOutlineMaterial());
    shell.bind(src.skeleton, src.bindMatrix);
    shell.castShadow = shell.receiveShadow = false;
    shell.frustumCulled = src.frustumCulled;
    shell.name = `${src.name}-outline`;
    src.parent?.add(shell);
    shell.position.copy(src.position); shell.quaternion.copy(src.quaternion); shell.scale.copy(src.scale);
  }
}
