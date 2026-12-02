// 後處理鏈：畫面 → 環境遮蔽 N8AO（牆角、樹底下變暗）→ 霧＋柔光＋調色＋暗角＋AgX 色調映射 → SMAA 抗鋸齒。
// 順序有講究：色調映射要在柔光之後（亮部先發光再壓進螢幕範圍）、SMAA 要在色調映射之後（抗鋸齒吃的是最後的顏色）。
import * as THREE from "three";
import { Effect, EffectComposer, RenderPass, EffectPass, BloomEffect, VignetteEffect, ToneMappingEffect, ToneMappingMode, SMAAEffect, SMAAPreset } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import type { Tier } from "./quality";

// 調色：色調映射之前做兩件事，模擬相機（或眼睛）依環境亮度自動調整：
// ①曝光：整個畫面亮度乘一個倍率，日落與夜晚光量少，不補就一片暗
// ②飽和度：夜裡人眼看不太出顏色，月光下的草地不該翠綠
// ③白天的對比與鮮豔度：Steve 2026-12-01 嫌畫面太白、不夠真實；參考《臺北狂飆》陰影深、綠色濃，AgX 本身會把顏色壓淡，這裡先補回來
// 數值由太陽高度決定（gradeForAltitude）。
// 降飽和只作用在暗處：畫面亮度（曝光後、色調映射前的線性值）低於 LO 全套用、高於 HI 不套用
const COLOR_SEE_LO = 0.08;
const COLOR_SEE_HI = 0.35;
const NIGHT_EXPOSURE = 2.2;  // 夜晚曝光：Steve 2026-12-01 嫌太暗（原 1.35 只看得到輪廓）；路上的暖光還是交給路燈
const DAY_EXPOSURE = 1.0;    // 白天曝光：1.2 時白牆、步道、天邊都亮到發白（2026-12-01 改回 1.0，暗部靠對比撐）
const LOW_SUN_EXPOSURE = 1.5; // 太陽 12° 時（原 1.3）
const NIGHT_SATURATION = 0.65; // 夜晚暗處的飽和度（原 0.45 灰灰的）
const DAY_VIVID = 1.22;     // 白天整體鮮豔度（1＝不變）
const DAY_CONTRAST = 1.14;  // 白天對比（以中灰 0.18 為軸的冪次，1＝不變）
const MID_GREY = 0.18;
class GradeEffect extends Effect {
  constructor() {
    super("GradeEffect", `
      uniform float exposure, saturation, vivid, contrast;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb * exposure;
        c = ${MID_GREY.toFixed(2)} * pow(max(c, 0.0) / ${MID_GREY.toFixed(2)}, vec3(contrast));
        float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = max(mix(vec3(l0), c, vivid), 0.0);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // 只有暗處看不出顏色；路燈照亮的地方（亮度高）保留原本的暖色
        float s = mix(saturation, 1.0, smoothstep(${COLOR_SEE_LO.toFixed(2)}, ${COLOR_SEE_HI.toFixed(2)}, l));
        outputColor = vec4(mix(vec3(l), c, s), inputColor.a);
      }`, { uniforms: new Map([["exposure", new THREE.Uniform(1)], ["saturation", new THREE.Uniform(1)], ["vivid", new THREE.Uniform(1)], ["contrast", new THREE.Uniform(1)]]) });
  }
  set(g: Grade): void {
    (this.uniforms.get("exposure") as THREE.Uniform).value = g.exposure;
    (this.uniforms.get("saturation") as THREE.Uniform).value = g.saturation;
    (this.uniforms.get("vivid") as THREE.Uniform).value = g.vivid;
    (this.uniforms.get("contrast") as THREE.Uniform).value = g.contrast;
  }
}

export interface Grade { exposure: number; saturation: number; vivid: number; contrast: number }

/**
 * 太陽高度 → 調色。曝光：白天 DAY_EXPOSURE，日落補到 3.2（光量少但還是黃昏），入夜後降到 NIGHT_EXPOSURE。
 * 飽和度：太陽在地平線以上維持 1，入夜後暗處降到 NIGHT_SATURATION。
 */
export function gradeForAltitude(altDeg: number): Grade {
  const a = THREE.MathUtils.clamp(altDeg, -12, 35);
  const exposure = a >= 12 ? THREE.MathUtils.lerp(LOW_SUN_EXPOSURE, DAY_EXPOSURE, (a - 12) / 23)
    : a >= 0 ? THREE.MathUtils.lerp(3.2, LOW_SUN_EXPOSURE, a / 12)
    : THREE.MathUtils.lerp(NIGHT_EXPOSURE, 3.2, (a + 12) / 12);
  const saturation = THREE.MathUtils.lerp(NIGHT_SATURATION, 1, THREE.MathUtils.smoothstep(a, -10, 0));
  const day = THREE.MathUtils.smoothstep(a, -4, 8); // 太陽升起後才加對比與鮮豔，夜裡不動
  return { exposure, saturation, vivid: THREE.MathUtils.lerp(1, DAY_VIVID, day), contrast: THREE.MathUtils.lerp(1, DAY_CONTRAST, day) };
}

export interface PostRig {
  setGrade(g: Grade): void;
  composer: EffectComposer;
  ao: N8AOPostPass;
  setSize(w: number, h: number): void;
  apply(t: Tier): void;
  render(dt: number): void;
}

/** fog：霧效果（fog.ts），放在調色之前，霧色才會跟著曝光與色調映射一起變 */
export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, tier: Tier, fog: Effect): PostRig {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));

  const ao = new N8AOPostPass(scene, camera, size.x, size.y);
  ao.configuration.aoRadius = 3.2;
  ao.configuration.distanceFalloff = 1.2;
  ao.configuration.intensity = 3.2;
  ao.configuration.color = new THREE.Color(0x1a2018);
  composer.addPass(ao);

  const bloom = new BloomEffect({ intensity: 0.5, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.28 });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
  const grade = new GradeEffect();
  // 霧自成一步：同一步裡的柔光讀的是進這一步之前的畫面，霧放一起的話遠處被霧蓋住的亮點照樣發光
  composer.addPass(new EffectPass(camera, fog));
  const main = new EffectPass(camera, bloom, grade, vignette, tone);
  composer.addPass(main);

  const smaa = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH }));
  composer.addPass(smaa);

  const rig: PostRig = {
    composer,
    setGrade: (g) => grade.set(g),
    setSize: (w, h) => composer.setSize(w, h),
    ao,
    apply(t) {
      ao.enabled = t.ao;
      ao.configuration.halfRes = t.aoHalfRes;
      bloom.blendMode.opacity.value = t.bloom ? 1 : 0;
      smaa.enabled = t.smaa;
      // 最後一個開著的步驟才畫到螢幕；關掉最後一步（例如低畫質關 SMAA）不重算的話，結果留在暫存區，畫面全黑
      const on = composer.passes.filter((p) => p.enabled);
      composer.passes.forEach((p) => { p.renderToScreen = p === on[on.length - 1]; });
    },
    render: (dt) => composer.render(dt),
  };
  rig.apply(tier);
  return rig;
}
