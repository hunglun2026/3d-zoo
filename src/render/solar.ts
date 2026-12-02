// 太陽位置：動物園的緯度經度、今天是一年的第幾天、臺北現在幾點 → 太陽高度與方位。
// 公式沿用 lun-zoo 的 zoo-sky.js（赤緯加時差 equation of time），改寫成 TypeScript。
import { hashParam } from "../data/hashParams";

const RAD = Math.PI / 180;
const LAT = 24.998;
const LON = 121.581;

export interface Sun {
  altDeg: number;  // 高度，度（負的＝在地平線下）
  azRad: number;   // 方位，從北順時針，弧度
}

// 臺北現在的分鐘數（0～1440），不管這台電腦在哪個時區；#t=1430 可指定
export function taipeiMinutes(): number {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(hashParam("t") ?? "");
  if (m) return (+m[1] % 24) * 60 + Math.min(59, +m[2]);
  const p = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Taipei", hour12: false }).split(" ")[1].split(":");
  return +p[0] * 60 + +p[1] + +p[2] / 60;
}

export function sunAt(minTW: number, date = new Date()): Sun {
  const doy = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5);
  const B = (2 * Math.PI * (doy - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B); // 時差（分鐘）
  const decl = 23.44 * RAD * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const solar = (minTW - 8 * 60) / 60 + LON / 15 + eot / 60;                    // 太陽時（小時）
  const H = (solar - 12) * 15 * RAD, phi = LAT * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return { altDeg: alt / RAD, azRad: az };
}

// 世界座標的太陽方向（東 +x、北 -z、上 +y）
export function sunDirection(s: Sun, out: { x: number; y: number; z: number }): void {
  const a = s.altDeg * RAD;
  out.x = Math.cos(a) * Math.sin(s.azRad);
  out.y = Math.sin(a);
  out.z = -Math.cos(a) * Math.cos(s.azRad);
}
