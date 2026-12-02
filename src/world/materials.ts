// PBR 材質載入：反照率（顏色）、法線（凹凸）、粗糙度、AO（縫隙陰影）。
// 貼圖放 public/tex/<名字>/{diff,nor,arm}.webp：arm 的 R＝AO、G＝粗糙度（three.js 本來就這樣讀），一張圖兩個欄位共用。
// 下載用 tools/fetch-polyhaven.mjs（或 make-pbr.py 自己做），再跑 tools/pack-tex.py 轉成 WebP。
// 約定：所有幾何的 UV 單位是公尺，貼圖 repeat = 1 / 一張貼圖代表幾公尺。同一組貼圖只載一次（快取）。
import * as THREE from "three";
import { loadLeafTexture } from "./leafTexture";
import { chainShaderPatch, replaceInclude } from "../render/shaderPatch";

const WINDOW_GLOW = "#ffcf8a"; // 夜晚窗戶透出來的燈光（暖黃）；亮度由 nightLights.ts 調 emissiveIntensity

export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
  tileMeters: number;
}

const loader = new THREE.TextureLoader();
const cache = new Map<string, PBRSet>();

export function loadPBRSet(name: string, tileMeters: number, renderer: THREE.WebGLRenderer): PBRSet {
  const key = `${name}|${tileMeters}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = (file: string, srgb: boolean): THREE.Texture => {
    const t = loader.load(`/tex/${name}/${file}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tileMeters, 1 / tileMeters);
    t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  const arm = tex("arm", false);
  const set: PBRSet = { map: tex("diff", true), normalMap: tex("nor", false), roughnessMap: arm, aoMap: arm, tileMeters };
  cache.set(key, set);
  return set;
}

/**
 * 立面材質：顏色與粗糙度來自立面圖集（第 0 組 UV，由 tools/make-facade.py 產生），
 * 凹凸借灰泥貼圖組的法線（第 1 組 UV，公尺），近看牆面才有灰泥質感。
 */
/** 立面整體再壓暗一點（乘色）：圖集牆色約 sRGB 205～228，太陽一照就是一片白；清水混凝土實際是淺灰（2026-12-01 Steve 嫌畫面太白） */
const FACADE_TINT = "#d6d3cc";

export function facadeMaterial(dir: string, detail: PBRSet, renderer: THREE.WebGLRenderer): THREE.MeshStandardMaterial {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const atlasTex = (file: string, srgb: boolean): THREE.Texture => {
    const t = loader.load(`${dir}/${file}.jpg`);
    t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  const nor = detail.normalMap.clone(); // 共用同一份圖片，只改成讀第 1 組 UV
  nor.channel = 1;
  const m = new THREE.MeshStandardMaterial({
    map: atlasTex("diff", true), color: FACADE_TINT, roughnessMap: atlasTex("rough", false), normalMap: nor,
    normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1, metalness: 0,
    emissiveMap: atlasTex("glow", false), emissive: WINDOW_GLOW, emissiveIntensity: 0,
  });
  // 窗戶玻璃的位置在 glow 圖（tools/make-glow.py）；哪一格亮、亮多少在網格的 lit 屬性（buildings.ts 每格抽）
  chainShaderPatch(m, "window-lit", (shader) => {
    shader.vertexShader = "attribute float lit;\nvarying float vLit;\n" +
      replaceInclude(shader.vertexShader, "uv_vertex", "#include <uv_vertex>\n  vLit = lit;");
    shader.fragmentShader = "varying float vLit;\n" +
      replaceInclude(shader.fragmentShader, "emissivemap_fragment", "#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vLit;");
  });
  return m;
}

/** 葉團材質：帶透明的葉團貼圖（tools/make-leaves.py 產生），透明處直接丟掉（alphaTest），兩面都畫 */
export function leafMaterial(url: string, renderer: THREE.WebGLRenderer, tint = "#ffffff"): THREE.MeshStandardMaterial {
  // 同一張葉團圖只載一次，不同顏色共用；縮小版維持不透明比例（見 leafTexture.ts）
  const t = leafCache.get(url) ?? loadLeafTexture(url, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  leafCache.set(url, t);
  // 霧面、環境反射壓低：樹頂朝天的卡片原本會反射一大片天空，看起來像一層半透明的灰膜（實測：粗糙度 1＋環境反射 0.35 就消失）
  return new THREE.MeshStandardMaterial({ map: t, color: tint, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.35 });
}
const leafCache = new Map<string, THREE.Texture>();

export function pbrMaterial(set: PBRSet, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, aoMap: set.aoMap,
    roughness: 1, metalness: 0, ...extra,
  });
}
