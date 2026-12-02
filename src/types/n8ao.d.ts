// n8ao 套件沒有附型別，這裡只宣告用到的部分。
declare module "n8ao" {
  import type * as THREE from "three";
  import type { Pass } from "postprocessing";
  export class N8AOPostPass extends Pass {
    constructor(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number);
    configuration: {
      aoRadius: number;
      distanceFalloff: number;
      intensity: number;
      color: THREE.Color;
      halfRes: boolean;
      aoSamples: number;
      denoiseSamples: number;
      gammaCorrection: boolean;
    };
  }
}
