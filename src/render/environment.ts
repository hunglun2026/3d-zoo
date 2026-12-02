// 環境光（IBL）：用 Poly Haven 的 HDRI 照片當四面八方的光，金屬與光滑表面才會反射出天空與雲，物體不會像塑膠。
// HDRI 目前是白天晴時多雲那張；之後依時間混合傍晚與夜晚的 HDRI。
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

export async function loadEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, url: string): Promise<void> {
  const tex = await new HDRLoader().loadAsync(url);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(tex).texture;
  scene.environmentIntensity = 0.9;
  tex.dispose();
  pmrem.dispose();
}

const ENV_DAY = 0.75, ENV_NIGHT = 0.15; // 環境光強度：夜晚原本 0.06 太暗；HDRI 是白天的照片，夜裡留太多會讓草地照樣翠綠，像白天

/** 依太陽高度調環境光強度：白天 ENV_DAY，夜晚 ENV_NIGHT */
export function setEnvironmentByAltitude(scene: THREE.Scene, altDeg: number): void {
  scene.environmentIntensity = ENV_NIGHT + (ENV_DAY - ENV_NIGHT) * THREE.MathUtils.clamp((altDeg + 8) / 32, 0, 1);
}
