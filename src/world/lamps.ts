// 路燈：沿步道立燈桿，燈臂伸向路面。燈桿與燈罩各一個 InstancedMesh（全部路燈兩次繪製）。
// 晚上燈罩發光（亮度跟太陽高度走，柔光效果會做出光暈）；真正照亮地面的點光源在 render/lampLights.ts，
// 這裡只回傳每盞燈的發光點位置給它挑。
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PropSpot, AlongOptions } from "./props";
import type { HeightFn } from "./elevation";
import { spotMatrix } from "./instances";

// 公園步道燈：高約 4.3 公尺（人約 1.7），燈臂 0.9 公尺伸向路
export const LAMP_ALONG: AlongOptions = { gap: 18, edgeGap: 0.6, skip: 0.15 }; // 間距 18 公尺（原 30）：晚上路才夠亮，串燈也掛得上
const POLE_H = 4.3;     // 燈桿高（公尺）
export const LAMP_BASE_R = 0.15; // 底座半徑（公尺），碰撞也用這個
const ARM = 0.9;        // 燈臂長（公尺）
const HEAD_Y = 4.15;    // 燈罩中心高（公尺）
const LIGHT_DROP = 0.2; // 光源在燈罩下方多少（公尺）：避免點光源卡在燈罩幾何裡
const GLOW = 5;         // 夜晚燈罩亮度倍率：要高過柔光門檻才有光暈，又不能暈成一大團
const GLASS_DAY = "#6e6c66"; // 白天燈罩底面（在燈罩陰影裡，偏暗的乳白玻璃）
const GLASS_ON = "#ffd29a";  // 亮燈時的顏色（乘上 GLOW）
const ON_ALT = 2;      // 太陽低於幾度開始亮（度）
const FULL_ALT = -8;    // 太陽低於幾度全亮（度）：剛日落時曝光還補得很高，燈全亮光暈會太大

export interface LampRig {
  group: THREE.Group;
  /** 每盞燈的光源位置（世界座標） */
  lights: THREE.Vector3[];
  /** 依太陽高度開關，回傳亮度 0～1（給點光源用） */
  setSun(altDeg: number): number;
}

/** 太陽高度 → 路燈亮度 0～1 */
export function lampLevel(altDeg: number): number {
  return THREE.MathUtils.clamp((ON_ALT - altDeg) / (ON_ALT - FULL_ALT), 0, 1);
}

function poleGeometry(): THREE.BufferGeometry {
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry => g.translate(x, y, z);
  const parts = [
    at(new THREE.CylinderGeometry(0.12, LAMP_BASE_R, 0.45, 10), 0, 0.225, 0),                 // 底座
    at(new THREE.CylinderGeometry(0.055, 0.075, POLE_H, 10), 0, POLE_H / 2, 0),         // 桿身
    at(new THREE.CylinderGeometry(0.035, 0.035, ARM, 6).rotateX(Math.PI / 2), 0, HEAD_Y + 0.12, ARM / 2), // 燈臂
    at(new THREE.CylinderGeometry(0.08, 0.26, 0.18, 14, 1, true), 0, HEAD_Y + 0.05, ARM), // 燈罩（下緣開口）
    at(new THREE.CylinderGeometry(0.05, 0.08, 0.08, 10), 0, HEAD_Y + 0.17, ARM),        // 燈罩頂蓋
  ];
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  parts.forEach((p) => p.dispose());
  return g;
}

export function createLamps(spots: PropSpot[], heightAt: HeightFn, register: (m: THREE.Material) => void): LampRig {
  const poleMat = new THREE.MeshStandardMaterial({ color: "#2f3336", metalness: 0.5, roughness: 0.55, side: THREE.DoubleSide });
  // 燈罩玻璃不受光照：點光源就在它正下方，會把自己照到過曝、暈成一大團；顏色直接由開關決定
  const glassMat = new THREE.MeshBasicMaterial({ color: GLASS_DAY });
  const glassDay = new THREE.Color(GLASS_DAY), glassOn = new THREE.Color(GLASS_ON).multiplyScalar(GLOW);
  register(poleMat);
  const pole = new THREE.InstancedMesh(poleGeometry(), poleMat, spots.length);
  const glass = new THREE.InstancedMesh(new THREE.CircleGeometry(0.24, 14).rotateX(Math.PI / 2).translate(0, HEAD_Y - 0.035, ARM), glassMat, spots.length);
  pole.name = "lamp";
  const lights: THREE.Vector3[] = [];
  spots.forEach((s, i) => {
    const m = spotMatrix(s, heightAt);
    pole.setMatrixAt(i, m); glass.setMatrixAt(i, m);
    lights.push(new THREE.Vector3(0, HEAD_Y - LIGHT_DROP, ARM).applyMatrix4(m));
  });
  pole.castShadow = pole.receiveShadow = true;
  glass.castShadow = false;
  pole.computeBoundingSphere(); glass.computeBoundingSphere();
  const group = new THREE.Group();
  group.add(pole, glass);
  return {
    group, lights,
    setSun(alt) {
      const level = lampLevel(alt);
      glassMat.color.copy(glassDay).lerp(glassOn, level);
      return level;
    },
  };
}
