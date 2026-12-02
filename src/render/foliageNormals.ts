// 葉片與草葉的法線：兩面都用幾何上寫好的那個方向。
// three 的雙面材質（DoubleSide）看到背面時會把法線翻過來；葉團卡片的法線刻意設成「從樹冠中心往外」、
// 草葉設成「朝上」，翻過來就變成朝內、朝下，背對鏡頭的那一半會變暗，樹冠與草叢一片亮一片暗。
// 要在材質登記給陰影系統（CSM）之後再呼叫（見 shaderPatch.ts）。
import type * as THREE from "three";
import { chainShaderPatch, replaceInclude } from "./shaderPatch";

export function keepFoliageNormals(material: THREE.Material): void {
  chainShaderPatch(material, "foliage-normals", (s) => {
    s.fragmentShader = replaceInclude(s.fragmentShader, "normal_fragment_begin", `
      #include <normal_fragment_begin>
      normal = normalize( vNormal ); // 不套用背面翻轉
      nonPerturbedNormal = normal;`);
  });
}
