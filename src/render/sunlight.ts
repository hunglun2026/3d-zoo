// 直射光（太陽或月亮）的方向、顏色、強度；只算數字，不碰場景。
// 規則：
// - 太陽高於 8°：太陽直射，越高越白越亮。
// - 太陽 0°～8°：直射光淡出到 0。真實的低角度陽光本來就弱，而且光線貼地時陰影貼圖精度很差（牆上會出現方塊陰影），交給天空與環境光照亮。
// - 太陽 -4° 以下：換成月光，方向在太陽對面的天上（不會從地底往上照），強度從 0 漸入。
// 切換方向的那一刻強度剛好是 0，畫面不會跳。
import * as THREE from "three";

export interface DirectLight { dir: THREE.Vector3; color: THREE.Color; intensity: number }

const NOON = new THREE.Color("#fff1d6"), LOW = new THREE.Color("#ffb070"), MOON = new THREE.Color("#8fa4e0");
const smooth = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);
const MOON_INTENSITY = 0.7; // 月光全亮時的強度（原 0.45 太暗）

/** sunDir：指向太陽的單位向量；altDeg：太陽高度角 */
export function directLightFor(sunDir: THREE.Vector3, altDeg: number, out: DirectLight): DirectLight {
  if (altDeg >= 0) {
    out.dir.copy(sunDir);
    out.color.copy(LOW).lerp(NOON, smooth(8, 30, altDeg));
    out.intensity = smooth(0, 8, altDeg) * THREE.MathUtils.lerp(1.8, 3.4, smooth(8, 30, altDeg));
    return out;
  }
  // 月光：太陽對面的方位、仰角固定 45°
  out.dir.set(-sunDir.x, 0, -sunDir.z);
  if (out.dir.lengthSq() < 1e-6) out.dir.set(0, 0, 1);
  out.dir.normalize().multiplyScalar(Math.SQRT1_2).setY(Math.SQRT1_2);
  out.color.copy(MOON);
  out.intensity = smooth(4, 12, -altDeg) * MOON_INTENSITY; // 太陽 -4° 開始漸入、-12° 全亮
  return out;
}
