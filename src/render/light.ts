// 直射光與陰影。高畫質／中畫質用級聯陰影 CSM（近處陰影細、遠處粗，一套光顧全場景）；低畫質只有無陰影的平行光。
// 光從哪裡來、多亮、什麼顏色由 sunlight.ts 決定；這裡只負責把它套到燈上。
// 環境光由 HDRI（environment.ts）提供，這裡另加一盞很弱的半球光補暗部的色溫。
import * as THREE from "three";
import { CSM } from "three/addons/csm/CSM.js";
import type { Tier } from "./quality";
import { directLightFor, type DirectLight } from "./sunlight";
import { LAYER } from "./layers";

export interface LightRig {
  /** 材質要先登記，陰影才會正確（CSM 會改材質的著色器） */
  setupMaterial(m: THREE.Material): void;
  setSun(dir: THREE.Vector3, altDeg: number): void;
  update(): void;
}

const HEMI_NIGHT = 0.15;

export function createLight(scene: THREE.Scene, camera: THREE.PerspectiveCamera, tier: Tier): LightRig {
  const hemi = new THREE.HemisphereLight("#cfe6ff", "#7a8a5a", 0.35);
  scene.add(hemi);
  const L: DirectLight = { dir: new THREE.Vector3(), color: new THREE.Color(), intensity: 0 };
  // 半球光：白天 0.45、黃昏 0.2、入夜後 HEMI_NIGHT（原 0.05 太暗；藍色月光還是主角）
  const setHemi = (alt: number): void => {
    hemi.intensity = THREE.MathUtils.lerp(HEMI_NIGHT, 0.2, THREE.MathUtils.clamp((alt + 8) / 8, 0, 1)) + 0.25 * THREE.MathUtils.clamp(alt / 30, 0, 1);
  };

  if (tier.shadows) {
    const csm = new CSM({
      maxFar: 240, cascades: tier.cascades, mode: "practical", parent: scene, camera,
      shadowMapSize: tier.shadowMap, lightDirection: new THREE.Vector3(-1, -1, -1).normalize(), lightIntensity: 3,
      // 光源往後退的距離：光線越斜，陰影要涵蓋的範圍越長；太小的話遠處遮擋物被切掉，牆上會出現方塊狀的錯誤陰影
      lightMargin: 400,
    });
    csm.fade = true;
    // 陰影偏移：預防 shadow acne（表面誤判自己遮住自己）；遠層級聯的貼圖格子較大，偏移跟著放大
    csm.lights.forEach((l, i) => { l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03 * (i + 1); });
    // 細節圖層（樹）只畫進近處幾層陰影；最遠那層涵蓋一兩百公尺外，樹影看不清楚，不畫省下大量三角形
    csm.lights.forEach((l, i) => {
      l.shadow.camera.layers.enable(LAYER.OWN_SHADOW); // 照自己的圖層設定畫（見 layers.ts）
      if (i < csm.lights.length - 1 || csm.lights.length === 1) l.shadow.camera.layers.enable(LAYER.DETAIL);
    });
    return {
      setupMaterial: (m) => csm.setupMaterial(m),
      setSun(dir, alt) {
        directLightFor(dir, alt, L);
        csm.lightDirection.copy(L.dir).negate();
        csm.lights.forEach((l) => { l.color.copy(L.color); l.intensity = L.intensity; });
        setHemi(alt);
      },
      update: () => csm.update(),
    };
  }
  const sun = new THREE.DirectionalLight("#ffffff", 3);
  scene.add(sun, sun.target);
  return {
    setupMaterial: () => {},
    setSun(dir, alt) {
      directLightFor(dir, alt, L);
      sun.position.copy(L.dir).multiplyScalar(200);
      sun.color.copy(L.color); sun.intensity = L.intensity;
      setHemi(alt);
    },
    update: () => {},
  };
}
