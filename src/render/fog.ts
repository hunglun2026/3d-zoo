// 霧（空氣透視），在後處理裡做：從深度算出每個像素在世界的哪裡、從哪個方向看過去，
// 霧色取「那個方向地平線附近的天空」，所以朝夕陽那邊偏橙、背對的那邊偏藍，地形盡頭都接得上背後的天空。
// 天空每 5 秒畫進一個立方體貼圖（只畫天空、關掉太陽本體，不然朝太陽的霧會亮成一片白）。
// 邊界補滿：地形有盡頭（setBounds），離盡頭 EDGE_FADE 公尺內霧補到 100%，跟鏡頭在哪裡無關，拉遠也不會露出切線。
// 要放在柔光之前（post.ts 另成一步），柔光才讀得到上過霧的畫面，遠處被霧蓋住的亮點不會還在發光。
// TODO(M2)：半透明物件（水面、粒子、玻璃）不寫深度，這裡會拿它背後物體的距離來算霧；加水面時要給它自己的霧。
import * as THREE from "three";
import { Effect, EffectAttribute } from "postprocessing";
import type { Rect } from "../data/geom";
import type { SkyRig } from "./sky";
import { LAYER } from "./layers";

const SKY_LAYER = LAYER.SKY;
// 高度霧：霾集中在地面附近，越高越淡（每 HAZE_H 公尺淡成 1/e），沿視線把濃度加起來。
// 地面平視 300 公尺約蓋掉 14%；從 250 公尺高往下看約 6%，館區不會被吃掉。
// 實測（正午）：霧色亮度約是草地的 2.5 倍而且很藍，草地幾乎沒有藍色，10% 的霧就會明顯發白，所以霾要集中在低處。
const GROUND_DENSITY = 0.0003; // 地面高度的濃度（每公尺）：0.0005 時遠山與天邊一片白（2026-12-01 Steve 嫌畫面太白）
const HAZE_H = 80;             // 霾的厚度（公尺）
const CUBE_SIZE = 64;    // 每格約 1.4°，取 LOD 1 約 2.8°，夠柔又不會混到地平線以下
const MIN_UP = 0.05;     // 取天空顏色時至少往上看約 2.9°，模糊範圍才不會掃到地平線以下
const BLUR_LOD = 1.0;    // 取稍微模糊的那層，雲的細節不會印在霧上
const EDGE_FADE = 250;   // 離地形盡頭幾公尺內霧補滿（公尺）

/** 霧的公式（地面霧與遠山 hills.ts 共用，兩邊才接得上）：hazeAmount 沿視線積分高度霧、hazeColor 取那個方向的天空色 */
export const HAZE_GLSL = /* glsl */ `
uniform samplerCube skyCube;
uniform float fogA, fogInvH;
// 沿視線積分 a·exp(-y/H)：鏡頭高 camY、方向 dir（單位向量）、走 dist 公尺，回傳 0～1 的霧量
float hazeAmount(float camY, vec3 dir, float dist) {
  float k = fogA * exp(-camY * fogInvH);
  float dyH = dir.y * fogInvH;
  float amount = abs(dyH) < 1e-6 ? k * dist : k * (1.0 - exp(-dist * dyH)) / dyH;
  return 1.0 - exp(-max(amount, 0.0));
}
vec3 hazeColor(vec3 dir) {
  return textureLod(skyCube, vec3(dir.x, max(dir.y, ${MIN_UP.toFixed(3)}), dir.z), ${BLUR_LOD.toFixed(1)}).rgb;
}`;

/** 霧公式要的 uniform 初值（cube 是天空貼圖） */
export function hazeUniforms(cube: THREE.Texture): Record<"skyCube" | "fogA" | "fogInvH", THREE.Uniform> {
  return { skyCube: new THREE.Uniform(cube), fogA: new THREE.Uniform(GROUND_DENSITY), fogInvH: new THREE.Uniform(1 / HAZE_H) };
}

const FRAG = /* glsl */ `
${HAZE_GLSL}
uniform mat4 fogProjInv, fogCamWorld;
uniform vec4 fogBounds; // 地形範圍 x0, z0, x1, z1
uniform float edgeFade;
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  if (depth >= 0.99999) { outputColor = inputColor; return; } // 沒畫到東西＝天空本身
  // 距離：用 postprocessing 內建的 getViewZ 取真正的視角深度，再沿這個像素的視線放大。
  // （自己用 depth*2-1 反推會偏大六成，實測：畫面中央實際 400 公尺算成 651）
  vec4 ray = fogProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 r = ray.xyz / ray.w;
  vec3 vpos = r * (getViewZ(depth) / r.z);
  float dist = length(vpos);
  vec3 dir = mat3(fogCamWorld) * (vpos / dist);
  vec3 p = fogCamWorld[3].xyz + dir * dist; // 這個像素在世界中的位置
  float toEdge = min(min(p.x - fogBounds.x, fogBounds.z - p.x), min(p.z - fogBounds.y, fogBounds.w - p.z));
  float f = max(hazeAmount(fogCamWorld[3].y, dir, dist), 1.0 - smoothstep(0.0, edgeFade, toEdge));
  outputColor = vec4(mix(inputColor.rgb, hazeColor(dir), f), inputColor.a);
}`;

class FogEffect extends Effect {
  private readonly camera: THREE.PerspectiveCamera;
  constructor(camera: THREE.PerspectiveCamera, cube: THREE.Texture) {
    super("FogEffect", FRAG, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ...Object.entries(hazeUniforms(cube)),
        ["fogProjInv", new THREE.Uniform(new THREE.Matrix4())],
        ["fogCamWorld", new THREE.Uniform(new THREE.Matrix4())],
        ["fogBounds", new THREE.Uniform(new THREE.Vector4(-1e6, -1e6, 1e6, 1e6))], // 館區載入前不補滿
        ["edgeFade", new THREE.Uniform(EDGE_FADE)],
      ]),
    });
    this.camera = camera;
  }
  setBounds(r: Rect): void { (this.uniforms.get("fogBounds") as THREE.Uniform<THREE.Vector4>).value.set(r.x0, r.z0, r.x1, r.z1); }
  override update(): void {
    (this.uniforms.get("fogProjInv") as THREE.Uniform<THREE.Matrix4>).value.copy(this.camera.projectionMatrixInverse);
    (this.uniforms.get("fogCamWorld") as THREE.Uniform<THREE.Matrix4>).value.copy(this.camera.matrixWorld);
  }
}

export interface FogRig {
  effect: Effect;              // 放進後處理鏈（post.ts）
  cube: THREE.Texture;         // 天空貼圖（遠山 hills.ts 的霧也取它）
  update(): void;              // 太陽位置變了就重畫天空盒
  setBounds(r: Rect): void;    // 地形的範圍（世界座標）
}

/** 浮點畫面舊手機不一定能畫；不行就退回一般 8 位元（夜晚暗部會有一點色階，但不會整片變黑） */
function cubeType(renderer: THREE.WebGLRenderer): THREE.TextureDataType {
  const ok = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  return ok ? THREE.HalfFloatType : THREE.UnsignedByteType;
}

export function createFog(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, skyRig: SkyRig): FogRig {
  skyRig.sky.layers.enable(SKY_LAYER);
  const rt = new THREE.WebGLCubeRenderTarget(CUBE_SIZE, {
    type: cubeType(renderer), generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cubeCam = new THREE.CubeCamera(1, 10000, rt);
  cubeCam.layers.set(SKY_LAYER);
  cubeCam.children.forEach((c) => c.layers.set(SKY_LAYER));
  const effect = new FogEffect(camera, rt.texture);

  return {
    effect,
    cube: rt.texture,
    setBounds: (r) => effect.setBounds(r),
    update() {
      const shadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false; // 只畫天空，不必重算陰影貼圖
      skyRig.setSunDisc(false);
      cubeCam.position.copy(skyRig.sky.position);
      cubeCam.update(renderer, scene);
      skyRig.setSunDisc(true);
      renderer.shadowMap.autoUpdate = shadowAuto;
    },
  };
}
