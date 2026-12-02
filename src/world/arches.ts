// 拱門：兩根柱子＋橫樑橫跨步道，橫樑下掛布條（字與底色畫在 canvas）。滑板挑戰的起點終點、館區之間的門共用。
// 一組拱門的柱子橫樑合成一個網格（頂點色），布條一個網格，共 2 次繪製。位置與方向由呼叫的一方給。
import * as THREE from "three";
import type { Vec2 } from "../data/geom";
import type { HeightFn } from "./elevation";
import { MeshBuilder } from "./meshBuilder";
import { SIGN_FONT } from "./signs";

export const ARCH_SPAN = 4.6; // 拱門寬（公尺）：步道約 3～4 公尺，柱子站在路邊
const HEIGHT = 3.2;        // 拱門高（公尺）：小朋友跳起來也不會撞到
const POST = 0.22;         // 柱子粗（公尺）
const BEAM_H = 0.3;        // 橫樑高（公尺）
const BANNER_H = 0.6;      // 布條高（公尺）
const BANNER_W = [2.4, ARCH_SPAN - 0.4] as const; // 布條最窄、最寬（公尺）：字多就加寬，不超過兩根柱子
const BANNER_PER_CHAR = 0.5; // 每個字要多寬（公尺）
const POST_COLOR = "#f3efe6";
const ROW = { w: 1024, h: 128 } as const; // canvas 每條布條一列（像素），寬高比 8:1 放得下最寬的布條（4.2÷0.6＝7）

/** yaw：步道往前的方向（sin, cos）；拱門橫跨步道、布條正反兩面都看得到 */
export interface Arch { at: Vec2; yaw: number; label: string; color: string }

export function createArches(arches: Arch[], heightAt: HeightFn, register: (m: THREE.Material) => void, name: string): THREE.Group {
  const frame = new MeshBuilder(), banners = new MeshBuilder();
  const widths = arches.map((a) => Math.min(BANNER_W[1], Math.max(BANNER_W[0], a.label.length * BANNER_PER_CHAR + 0.6)));
  arches.forEach((a, i) => addArch(frame, banners, a, heightAt, widths[i], i, arches.length));
  const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  const bannerMat = new THREE.MeshStandardMaterial({ map: drawBanners(arches, widths), roughness: 0.8, metalness: 0, emissive: "#ffffff", emissiveIntensity: 0.15 });
  bannerMat.emissiveMap = bannerMat.map;
  register(frameMat); register(bannerMat);
  const group = new THREE.Group();
  group.name = name;
  const f = new THREE.Mesh(frame.build(), frameMat), b = new THREE.Mesh(banners.build(), bannerMat);
  f.castShadow = f.receiveShadow = true;
  group.add(f, b);
  return group;
}

/** 一座拱門：寬的方向跟步道垂直（box 的寬沿 (cos yaw, -sin yaw)，正好橫跨步道）；row：布條在圖集第幾列 */
function addArch(frame: MeshBuilder, banners: MeshBuilder, a: Arch, heightAt: HeightFn, bw: number, row: number, rows: number): void {
  const [x, z] = a.at, ax = Math.cos(a.yaw), az = -Math.sin(a.yaw);
  const y = heightAt(x, z);
  frame.color(POST_COLOR);
  for (const k of [-1, 1]) {
    const px = x + ax * k * ARCH_SPAN / 2, pz = z + az * k * ARCH_SPAN / 2;
    frame.box(px, heightAt(px, pz) - 0.3, pz, POST, HEIGHT + 0.3, POST, a.yaw);
  }
  frame.color(a.color);
  frame.box(x, y + HEIGHT - BEAM_H, z, ARCH_SPAN + POST, BEAM_H, POST * 1.2, a.yaw);
  // 布條：掛在橫樑下，正反兩面各一片（各自朝外，字從兩邊看都是正的；一片雙面的話反面字會左右顛倒）
  const half = bw / 2, top = y + HEIGHT - BEAM_H, bottom = top - BANNER_H;
  const p0: Vec2 = [x - ax * half, z - az * half], p1: Vec2 = [x + ax * half, z + az * half];
  const du = bw / BANNER_H * ROW.h / ROW.w / 2; // 布條在這一列裡佔的寬度（u 的一半），置中
  const v0 = 1 - (row + 1) / rows, v1 = 1 - row / rows; // 第 0 列在 canvas 最上面（貼圖 v 由下往上）
  for (const [a0, a1] of [[p0, p1], [p1, p0]] as const) banners.panel(a0, a1, 0, bw, bottom, top, [0.5 + du, v0, 0.5 - du, v1], 0); // u 由大到小：從正面看才是由左到右
}

function drawBanners(arches: Arch[], widths: number[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = ROW.w; c.height = ROW.h * arches.length;
  const g = c.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas，畫不了拱門布條");
  g.textAlign = "center"; g.textBaseline = "middle";
  arches.forEach((a, i) => {
    const w = widths[i] / BANNER_H * ROW.h, x0 = (ROW.w - w) / 2;
    g.fillStyle = a.color;
    g.fillRect(x0, i * ROW.h, w, ROW.h);
    g.fillStyle = "#ffffff";
    g.font = `700 84px ${SIGN_FONT}, sans-serif`;
    const fit = Math.min(1, (w - 32) / g.measureText(a.label).width); // 字太多就縮小
    g.font = `700 ${Math.floor(84 * fit)}px ${SIGN_FONT}, sans-serif`;
    g.fillText(a.label, ROW.w / 2, i * ROW.h + ROW.h / 2 + 4);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
