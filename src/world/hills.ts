// 四周的山：真實的臺北市立動物園在木柵的山谷裡，四周都是長滿樹的山。分兩層，只做「四周有山、高低不一」的感覺，不照真實地形還原每座山：
// 1. 近山 rimHeight：館區外 150 公尺起地形本身隆起，稜線約在 450 公尺外，遠景替身樹林自然長在山坡上；
//    稜線後面往下降，地形的切邊藏在稜線後，從地面看不到（俯瞰才靠霧補滿蓋住）。
// 2. 遠山 createHills：地形外面再畫一圈山脊（250～700 公尺高，木柵一帶的山約 300～680 公尺），從近山稜線後面探出頭。
// 為什麼不寫深度：地面霧（render/fog.ts）在地形盡頭會補到全滿，山若寫深度會被當成地面整片蓋掉。
// 不寫深度，霧的後處理就把山當成天空略過，山自己用同一條霧公式（HAZE_GLSL、同一張天空貼圖）算空氣透視，兩邊才接得上。
// 代價：比山遠的東西也會畫在山上面，所以最內圈一定要在地形最遠的角落之外（innerRadius）。
// 光照用一般的 MeshStandardMaterial，跟場景同一組太陽、天光、環境光：傍晚偏橙、夜晚變暗的剪影，不必另外接。
import * as THREE from "three";
import type { Rect, Vec2 } from "../data/geom";
import type { HeightFn } from "./elevation";
import { seededRandom } from "../data/random";
import { HAZE_GLSL, hazeUniforms } from "../render/fog";
import { chainShaderPatch, replaceInclude } from "../render/shaderPatch";

const ANGLES = 384;          // 繞一圈幾格（每格約 1°；山脊的稜線靠這個細緻度）
const ROWS = 28;             // 由內往外幾圈
const GAP = 150;             // 最內圈離地形最遠角落多遠（公尺）
const DEPTH = 3200;          // 山區由內到外多深（公尺）
const SINK = 40;             // 最內圈壓到地形邊緣以下多少（公尺），從地面看不會露出山腳和天空之間的縫
// 三道山脊：在山區的第幾成深度、寬度（佔山區深度的比例）、平均高與高低變化（公尺）。近矮遠高，後面的山從前面的稜線後探出頭
const RIDGES = [
  { at: 0.12, width: 0.12, height: 250, vary: 120 },
  { at: 0.45, width: 0.18, height: 450, vary: 180 },
  { at: 0.85, width: 0.2, height: 700, vary: 220 },
] as const;
const OUTER_DROP = 0.55;     // 最外圈降到最高稜線的幾成：從上往下看，山的背面不會切成一道牆
const FREQS = [2, 3, 5, 7, 11, 17, 26, 41]; // 沿著一圈的起伏頻率（整數，繞一圈剛好接起來沒有接縫）
const BUMP = 0.08;           // 小起伏（佔稜線高度），稜線才不會太圓滑
// 樹林顏色（sRGB）：臺灣低海拔闊葉林的深綠，三色之間依雜訊混；不用純色，遠看才像一整片樹
export const FOREST = ["#3f5a30", "#4f6b38", "#5d7442"] as const;
const HIGH_TINT = "#56685a"; // 稜線頂上偏一點灰綠（風大、樹矮）
const FOOT_MIST = 70;        // 山腳往上幾公尺內霧氣漸濃：接上地形盡頭補滿的霧，不會有一條硬線
const HAZE_BOOST = 1.0;      // 遠山的空氣透視比地面霧濃多少倍（1.6 時整片灰藍、看不出綠，2026-12-01 截圖比過）
// 近山（地形隆起）：離館區範圍多遠開始升、稜線在多遠（公尺）、稜線高（公尺）；稜線後降到幾成
export const RIM_START = 150; // 步道畫到館區外 150 公尺（zoneScene PATH_REACH），山從那裡之後才升，路不會爬坡；地面也從這裡換成樹林色（groundMaterial.ts）
const RIM_AT = 450, RIM_AT_VARY = 90;
const RIM_HEIGHT = 110, RIM_VARY = 55;
const RIM_BACK = 0.35;       // 地形盡頭降到稜線高的幾成
const RIM_ROLL = 0.12;       // 山坡上的小起伏（佔稜線高）

/** 沿著一圈的起伏（-1～1，頭尾相接）：幾個整數頻率的正弦疊起來，高頻的幅度小 */
function ringNoise(seed: number): (t: number) => number {
  const rand = seededRandom(seed);
  const waves = FREQS.map((f) => ({ f, phase: rand() * Math.PI * 2, amp: 1 / Math.sqrt(f) }));
  const total = waves.reduce((s, w) => s + w.amp, 0);
  return (t) => waves.reduce((s, w) => s + w.amp * Math.sin(w.f * t + w.phase), 0) / total;
}

/** 近山：館區範圍外的地形要加多高（公尺）。館區內與步道範圍內是 0；繞一圈的變化用中心看出去的角度 */
export function rimHeight(rect: Rect, center: Vec2, terrainFar: number): (x: number, z: number) => number {
  const crest = ringNoise(211), place = ringNoise(223), roll = ringNoise(239);
  return (x, z) => {
    const d = Math.hypot(Math.max(rect.x0 - x, 0, x - rect.x1), Math.max(rect.z0 - z, 0, z - rect.z1)); // 離館區範圍多遠
    if (d <= RIM_START) return 0;
    const t = Math.atan2(z - center[1], x - center[0]);
    const h = RIM_HEIGHT + RIM_VARY * crest(t), at = RIM_AT + RIM_AT_VARY * place(t);
    const rise = THREE.MathUtils.smoothstep(d, RIM_START, at);
    const fall = 1 - (1 - RIM_BACK) * THREE.MathUtils.smoothstep(d, at, terrainFar);
    return h * rise * fall * (1 + RIM_ROLL * roll(t * 4 + d / 120));
  };
}

/** 山區最內圈要在地形（館區範圍往外 terrainFar）最遠的角落之外 */
function innerRadius(center: Vec2, rect: Rect, terrainFar: number): number {
  const xs = [rect.x0 - terrainFar, rect.x1 + terrainFar], zs = [rect.z0 - terrainFar, rect.z1 + terrainFar];
  let far = 0;
  for (const x of xs) for (const z of zs) far = Math.max(far, Math.hypot(x - center[0], z - center[1]));
  return far + GAP;
}

/** 環狀網格：位置、顏色、山腳霧氣（mist） */
function buildGeometry(center: Vec2, r0: number, edgeHeight: HeightFn): THREE.BufferGeometry {
  const ridgeNoise = RIDGES.map((_, i) => ringNoise(101 + i));
  const bump = ringNoise(907), tone = ringNoise(503), tone2 = ringNoise(577);
  const forest = FOREST.map((c) => new THREE.Color(c)), high = new THREE.Color(HIGH_TINT), c = new THREE.Color();
  const n = (ANGLES + 1) * ROWS;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), mist = new Float32Array(n);
  for (let a = 0; a <= ANGLES; a++) {
    const t = (a / ANGLES) * Math.PI * 2, dx = Math.cos(t), dz = Math.sin(t);
    const base = edgeHeight(center[0] + dx * r0, center[1] + dz * r0) - SINK;
    const peak = Math.max(...RIDGES.map((r, i) => r.height + r.vary * ridgeNoise[i](t)));
    for (let j = 0; j < ROWS; j++) {
      const u = j / (ROWS - 1), r = r0 + u * DEPTH;
      let h = 0;
      RIDGES.forEach((rg, i) => { h = Math.max(h, (rg.height + rg.vary * ridgeNoise[i](t)) * Math.exp(-(((u - rg.at) / rg.width) ** 2))); });
      h = j === 0 ? 0 : Math.max(h * (1 + BUMP * bump(t * 3 + u * 7)), j === ROWS - 1 ? peak * OUTER_DROP : 0);
      const k = a * ROWS + j;
      pos.set([center[0] + dx * r, base + h, center[1] + dz * r], k * 3);
      const m = 0.5 + 0.5 * tone(t * 5 + u * 11), m2 = 0.5 + 0.5 * tone2(t * 9 - u * 13);
      c.copy(forest[0]).lerp(forest[1], m).lerp(forest[2], m2 * 0.6).lerp(high, THREE.MathUtils.smoothstep(h / peak, 0.6, 1) * 0.5);
      col.set([c.r, c.g, c.b], k * 3);
      mist[k] = 1 - THREE.MathUtils.smoothstep(h, 0, FOOT_MIST);
    }
  }
  const index: number[] = [];
  for (let a = 0; a < ANGLES; a++) for (let j = 0; j < ROWS - 1; j++) {
    const p = a * ROWS + j, q = p + ROWS;
    index.push(p, p + 1, q, q, p + 1, q + 1); // 從圓心往外看是正面
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("mist", new THREE.BufferAttribute(mist, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** 山的材質：一般受光材質，最後補上空氣透視與山腳霧氣 */
function hillMaterial(skyCube: THREE.Texture): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, depthWrite: false, side: THREE.FrontSide });
  chainShaderPatch(mat, "hills", (shader) => {
    Object.assign(shader.uniforms, hazeUniforms(skyCube), { hazeBoost: new THREE.Uniform(HAZE_BOOST) });
    shader.vertexShader = "attribute float mist;\nvarying float vMist;\nvarying vec3 vHillWorld;\n" +
      replaceInclude(shader.vertexShader, "project_vertex", "#include <project_vertex>\nvMist = mist;\nvHillWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = `${HAZE_GLSL}\nuniform float hazeBoost;\nvarying float vMist;\nvarying vec3 vHillWorld;\n` +
      replaceInclude(shader.fragmentShader, "dithering_fragment", `{
        vec3 toHill = vHillWorld - cameraPosition;
        float dist = length(toHill);
        vec3 dir = toHill / dist;
        float f = max(hazeAmount(cameraPosition.y, dir, dist * hazeBoost), vMist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(dir), f);
      }
      #include <dithering_fragment>`);
  });
  return mat;
}

/** 在館區外圍畫一圈山。edgeHeight 給地形高度（館區中心為 0），山腳從地形邊緣的高度起算 */
export function createHills(center: Vec2, rect: Rect, terrainFar: number, edgeHeight: HeightFn, skyCube: THREE.Texture): THREE.Mesh {
  const mesh = new THREE.Mesh(buildGeometry(center, innerRadius(center, rect, terrainFar), edgeHeight), hillMaterial(skyCube));
  mesh.name = "hills";
  mesh.frustumCulled = false; // 一整圈包住鏡頭，包圍球永遠在畫面裡，省掉檢查
  return mesh;
}
