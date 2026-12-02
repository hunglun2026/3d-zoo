// 地面材質：草皮與鋪面依步道遮罩混合（遮罩白＝鋪面）。
// 草皮用材質本身的 map／normalMap／roughnessMap；鋪面貼圖當額外 uniform，用世界座標取樣。
// 館區外的近山（hills.ts）地面換成深綠樹林色：山坡上只有稀疏的替身樹，底下是草皮會像一大片高爾夫球場，夜裡也會亮成一片。
// 要先 register（交給 CSM 設陰影）再串接自己的修改，順序見 render/shaderPatch.ts。
import * as THREE from "three";
import type { Rect } from "../data/geom";
import { FOREST, RIM_START } from "./hills";
import { chainShaderPatch, replaceInclude } from "../render/shaderPatch";
import type { PBRSet } from "./materials";
import type { PathMask } from "./pathMask";

const MASK_FADE_M = 30; // 遮罩範圍最外圈多寬（公尺）讓步道慢慢淡掉，不會在邊界一刀切斷
const FOREST_FADE = 120; // 從草皮換到樹林色要多寬（公尺）：山腳慢慢變深，沒有交界線
const FOREST_NIGHT = 0.45; // 夜晚樹林地面亮度剩幾成：夜晚曝光 2.2，山坡又正對月光，不壓會亮得比館區還亮（2026-12-02 截圖）

/** 地面材質＋晚上壓暗館外樹林地面的開關（nightLights 的 onLevel 呼叫） */
export interface GroundMaterial { material: THREE.MeshStandardMaterial; setNight(level: number): void }

/** zone：館區範圍，離它 RIM_START 公尺外開始換成樹林色 */
/** cheap：中低畫質用的簡化版（草皮只取一次貼圖、明暗只算一次雜訊）：地面占滿畫面，內建顯示晶片上一格省好幾毫秒（2026-12-02 量地形約占 5 毫秒） */
export function createGroundMaterial(lawn: PBRSet, paving: PBRSet, mask: PathMask, zone: Rect, register: (m: THREE.Material) => void, cheap = false): GroundMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: lawn.map, normalMap: lawn.normalMap, roughnessMap: lawn.roughnessMap,
    roughness: 1, metalness: 0,
  });
  register(mat);
  const r = mask.rect;
  const forestNight = { value: 1 }; // 1＝白天原色
  chainShaderPatch(mat, "ground-splat", (s) => {
    Object.assign(s.uniforms, {
      maskMap: { value: mask.texture },
      maskRect: { value: new THREE.Vector4(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0) },
      paveMap: { value: paving.map },
      paveNor: { value: paving.normalMap },
      paveRough: { value: paving.roughnessMap },
      paveScale: { value: 1 / paving.tileMeters },
      maskFade: { value: MASK_FADE_M },
      zoneRect: { value: new THREE.Vector4(zone.x0, zone.z0, zone.x1, zone.z1) },
      forestFrom: { value: new THREE.Vector2(RIM_START, FOREST_FADE) },
      forestA: { value: new THREE.Color(FOREST[0]) },
      forestB: { value: new THREE.Color(FOREST[2]) },
      forestNight,
    });
    s.vertexShader = "varying vec2 vGroundXZ;\n" + replaceInclude(s.vertexShader, "begin_vertex",
      "#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    s.fragmentShader = `varying vec2 vGroundXZ;
uniform sampler2D maskMap, paveMap, paveNor, paveRough;
uniform vec4 maskRect;
uniform float paveScale, maskFade;
uniform vec4 zoneRect;
uniform vec2 forestFrom;
uniform vec3 forestA, forestB;
uniform float forestNight;
// 值雜訊：做大範圍的明暗變化，打散草皮貼圖的重複感
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
}
` + s.fragmentShader;
    s.fragmentShader = replaceInclude(s.fragmentShader, "map_fragment", `
      vec2 maskUv = (vGroundXZ - maskRect.xy) / maskRect.zw;
      vec2 toEdge = min(vGroundXZ - maskRect.xy, maskRect.xy + maskRect.zw - vGroundXZ); // 離遮罩邊界幾公尺，外面是負的
      float paveK = smoothstep(0.4, 0.6, texture2D(maskMap, clamp(maskUv, 0.0, 1.0)).r); // 交界收窄：兩種法線各混一半的範圍太寬，會變成一圈發白的光暈
      paveK *= smoothstep(0.0, maskFade, min(toEdge.x, toEdge.y));
      vec2 paveUv = vec2(vGroundXZ.x, -vGroundXZ.y) * paveScale; // 跟地形 UV 同方向（u = x、v = -z），法線方向才一致
      // 草皮：兩種尺寸混合＋約 25 公尺的明暗與色偏，遠看才不會一格一格
#ifdef GROUND_CHEAP
      vec4 lawnC = texture2D(map, vMapUv);
      float macro = gNoise(vGroundXZ / 25.0);
#else
      vec4 lawnC = mix(texture2D(map, vMapUv), texture2D(map, vMapUv * 0.27 + vec2(0.31, 0.17)), 0.45);
      float macro = gNoise(vGroundXZ / 25.0) * 0.65 + gNoise(vGroundXZ / 7.0) * 0.35;
#endif
      lawnC.rgb *= mix(vec3(0.66, 0.78, 0.66), vec3(0.88, 0.97, 0.86), macro); // 偏深、少一點黃：加了白天鮮豔度之後原本的草皮會變螢光綠（2026-12-01）
      diffuseColor *= mix(lawnC, texture2D(paveMap, paveUv) * vec4(vec3(0.86), 1.0), paveK); // 水泥磚壓暗一成多：太陽下整條路亮成白色
      // 近山的樹林地面：深淺兩種綠依 60 與 18 公尺的雜訊混，像一叢叢樹冠
      vec2 outZ = max(max(zoneRect.xy - vGroundXZ, vGroundXZ - zoneRect.zw), 0.0);
      float wild = smoothstep(forestFrom.x, forestFrom.x + forestFrom.y, length(outZ));
      if (wild > 0.0) { // 館區裡（大部分畫面）不用算樹林色的兩次雜訊
        vec3 canopy = mix(forestA, forestB, gNoise(vGroundXZ / 60.0) * 0.6 + gNoise(vGroundXZ / 18.0) * 0.4) * forestNight;
        diffuseColor.rgb = mix(diffuseColor.rgb, canopy, wild);
      }`);
    if (cheap) s.fragmentShader = "#define GROUND_CHEAP\n" + s.fragmentShader;
    s.fragmentShader = replaceInclude(s.fragmentShader, "roughnessmap_fragment", `
      float roughnessFactor = roughness * mix(texture2D(roughnessMap, vRoughnessMapUv).g, texture2D(paveRough, paveUv).g, paveK);`);
    s.fragmentShader = replaceInclude(s.fragmentShader, "normal_fragment_maps", `
      vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(paveNor, paveUv).xyz, paveK) * 2.0 - 1.0;
      mapN.xy *= normalScale;
      normal = normalize(tbn * mapN);`);
  });
  return { material: mat, setNight: (level) => { forestNight.value = THREE.MathUtils.lerp(1, FOREST_NIGHT, level); } };
}
