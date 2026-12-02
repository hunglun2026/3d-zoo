// 改內建材質著色器的共用工具。
// 為什麼要「串接」：CSM 陰影的 setupMaterial 會直接覆蓋 material.onBeforeCompile，
// 誰後設定誰贏。所有改著色器的地方都走 chainShaderPatch，保留前一個再接自己的，就不會互相蓋掉。
import type * as THREE from "three";

export type CompiledShader = THREE.WebGLProgramParametersWithUniforms;

export function chainShaderPatch(material: THREE.Material, cacheKey: string, patch: (shader: CompiledShader) => void): void {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => { prev.call(material, shader, renderer); patch(shader); };
  const prevKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${prevKey()}|${cacheKey}`;
}

/** 把著色器裡的一個 #include 換成自己的程式碼；找不到就直接丟錯（three 改版時馬上知道，不會默默失效） */
export function replaceInclude(src: string, chunk: string, code: string): string {
  const tag = `#include <${chunk}>`;
  if (!src.includes(tag)) throw new Error(`著色器裡找不到 ${tag}`);
  return src.replace(tag, code);
}
