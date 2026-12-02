// 步道遮罩：把範圍內的步道（照實際寬度）與建築周圍的鋪面畫成一張黑白圖，白＝鋪面、黑＝草地。
// 地面材質依這張圖混合草皮與磚面；邊緣稍微模糊，交界才不會像刀切。
import * as THREE from "three";
import type { Rect, Vec2 } from "../data/geom";

export interface PathMask { texture: THREE.CanvasTexture; rect: Rect }

const MAX_PX_PER_M = 6;  // 近處步道邊緣清楚所需的密度（每公尺 6 像素）
const MAX_SIDE = 4096;   // 手機也吃得下的貼圖邊長上限；範圍太大就降低密度

// anisotropy：地面多半是斜著看，不開的話遮罩一斜就糊掉，步道邊緣看起來像起霧
export function createPathMask(rect: Rect, paths: { w: number; p: Vec2[] }[], aprons: Vec2[][], anisotropy: number): PathMask {
  const pxPerMeter = Math.min(MAX_PX_PER_M, MAX_SIDE / Math.max(rect.x1 - rect.x0, rect.z1 - rect.z0));
  const w = Math.round((rect.x1 - rect.x0) * pxPerMeter), h = Math.round((rect.z1 - rect.z0) * pxPerMeter);
  const raw = document.createElement("canvas");
  raw.width = w; raw.height = h;
  const g = raw.getContext("2d");
  if (!g) throw new Error("無法建立步道遮罩畫布");
  const px = (x: number): number => (x - rect.x0) * pxPerMeter;
  const pz = (z: number): number => (z - rect.z0) * pxPerMeter;

  g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "#fff"; g.fillStyle = "#fff";
  g.lineCap = "round"; g.lineJoin = "round";
  for (const path of paths) {
    g.lineWidth = path.w * pxPerMeter;
    g.beginPath();
    path.p.forEach(([x, z], i) => (i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))));
    g.stroke();
  }
  // 建築四周的鋪面（已經外擴過的外框）
  for (const ring of aprons) {
    g.beginPath();
    ring.forEach(([x, z], i) => (i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))));
    g.closePath(); g.fill();
  }
  // 全部畫完才整張模糊一次：每筆都帶 filter 的話，每畫一條路就對整張圖做一次模糊，
  // 大館區（雨林、非洲，三四千像素見方、上百條路）會讓顯示晶片卡 20～50 秒（2026-12-02 量）
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const out = cv.getContext("2d");
  if (!out) throw new Error("無法建立步道遮罩畫布");
  out.fillStyle = "#000"; out.fillRect(0, 0, w, h); // 模糊會讓最外圈變半透明，底下先塗黑
  out.filter = `blur(${(0.12 * pxPerMeter).toFixed(1)}px)`; // 只柔化一點點，邊緣仍清楚
  out.drawImage(raw, 0, 0);

  const texture = new THREE.CanvasTexture(cv);
  texture.flipY = false; // 第 0 列對應 rect.z0，著色器直接用 (z - z0) / 高 取樣
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = anisotropy;
  return { texture, rect };
}
