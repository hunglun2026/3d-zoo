// 天空：three 內建的大氣散射 Sky 著色器，太陽位置由臺北真實時間算出（solar.ts）。
// 環境光（IBL）另外由 HDRI 提供（見 environment.ts）；這裡只管看得見的天空與太陽方向。
import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { sunAt, sunDirection, taipeiMinutes } from "./solar";
import { replaceInclude } from "./shaderPatch";

// 天空亮度比例：現實中地平線天空約是陽光下草地的 1.5～2 倍；0.45 時量到約 4 倍，遠景一點點霧就發白
const SKY_SCALE = 0.3;
const NIGHT_SKY = new THREE.Color().setRGB(0.016, 0.03, 0.075); // 線性亮度，乘上夜晚曝光後是深藍（原 0.012,0.02,0.05 接近黑）

export interface SkyRig {
  sky: Sky;
  sunDir: THREE.Vector3;
  altDeg: number;
  update(camera: THREE.Camera): void;
  refresh(): void; // 依現在時間重算太陽
  /** 太陽本體顯示與否（霧取天空顏色時要關，不然朝太陽的霧會亮成一片白） */
  setSunDisc(on: boolean): void;
}

export function createSky(scene: THREE.Scene): SkyRig {
  const sky = new Sky();
  sky.scale.setScalar(6000);
  scene.add(sky);
  const u = sky.material.uniforms;
  // 夜空底色：大氣散射公式在太陽下山後只剩全黑，真實夜空是深藍、靠地平線較亮（城市光、散射）
  // 天空亮度比例：大氣散射公式算出的地平線比陽光下的白牆還亮一倍，跟場景的光量不搭；
  // 霧色取自天空，天空太亮的話遠方一點點霧就整片發白
  u.nightSky = { value: new THREE.Color() };
  u.skyScale = { value: SKY_SCALE };
  sky.material.fragmentShader = `uniform vec3 nightSky;\nuniform float skyScale;\n` + replaceInclude(sky.material.fragmentShader, "tonemapping_fragment", `
    gl_FragColor.rgb = gl_FragColor.rgb * skyScale + nightSky * (1.0 - 0.7 * clamp(direction.y, 0.0, 1.0));
    #include <tonemapping_fragment>`);
  u.turbidity.value = 4;
  u.rayleigh.value = 1.6;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.82;

  const rig: SkyRig = {
    sky,
    sunDir: new THREE.Vector3(0, 1, 0),
    altDeg: 45,
    update(camera) { sky.position.copy(camera.position); },
    refresh() {
      const s = sunAt(taipeiMinutes());
      rig.altDeg = s.altDeg;
      sunDirection(s, rig.sunDir);
      u.sunPosition.value.copy(rig.sunDir);
      // 日落前後天空更紅（瑞利散射加強），正午淡藍
      u.rayleigh.value = THREE.MathUtils.lerp(2.6, 1.3, THREE.MathUtils.clamp(s.altDeg / 40, 0, 1));
      // 太陽 0° 到 -10° 之間夜空底色慢慢出現
      u.nightSky.value.copy(NIGHT_SKY).multiplyScalar(THREE.MathUtils.smoothstep(-s.altDeg, 0, 10));
    },
    setSunDisc(on) { u.showSunDisc.value = on ? 1 : 0; },
  };
  rig.refresh();
  return rig;
}
