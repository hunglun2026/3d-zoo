// 風：樹枝與葉子輕輕擺動。全場共用一個時間（windTime，main.ts 每格加），材質用 applyWind 掛上頂點位移。
// 擺幅隨高度平方增加（樹根不動、樹梢動最多），每棵樹的相位由它的位置決定，不會整片同步。
// 葉子另外加一點快速抖動。只改看得到的畫面，陰影不跟著動（位移只有幾公分，看不出來）。
// 要在材質登記給陰影系統（CSM）之後再呼叫，見 render/shaderPatch.ts。
import type * as THREE from "three";
import { chainShaderPatch, replaceInclude } from "./shaderPatch";

export const windTime = { value: 0 };

export interface WindOptions {
  sway: number;    // 樹梢擺幅（公尺）
  height: number;  // 擺幅以這個高度為準（公尺）
  flutter: number; // 葉子快速抖動的幅度（公尺），樹枝給 0
}

export function applyWind(material: THREE.Material, opt: WindOptions): void {
  chainShaderPatch(material, `wind-${opt.sway}-${opt.height}-${opt.flutter}`, (s) => {
    s.uniforms.windTime = windTime;
    s.vertexShader = "uniform float windTime;\n" + replaceInclude(s.vertexShader, "begin_vertex", `
      #include <begin_vertex>
      {
        vec3 root = vec3(0.0);
        #ifdef USE_INSTANCING
          root = instanceMatrix[3].xyz; // 每棵樹的位置當相位，避免整片一起擺
        #endif
        float k = clamp(position.y / ${opt.height.toFixed(1)}, 0.0, 1.5);
        float phase = root.x * 0.13 + root.z * 0.17;
        float sway = (sin(windTime * 0.9 + phase) * 0.7 + sin(windTime * 2.1 + phase * 1.7) * 0.3) * ${opt.sway.toFixed(3)} * k * k;
        transformed.x += sway;
        transformed.z += sway * 0.6;
        ${opt.flutter > 0 ? `transformed += normal * sin(windTime * 6.0 + dot(position, vec3(3.1, 1.7, 2.3))) * ${opt.flutter.toFixed(3)};` : ""}
      }`);
  });
}
