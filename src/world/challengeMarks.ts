// 滑板挑戰的起點、終點拱門：兩根柱子＋橫樑橫跨步道，橫樑上掛布條（「起點」「終點」畫在 canvas）。
// 兩座拱門的柱子橫樑合成一個網格（頂點色），布條一個網格，共 2 次繪製。位置與方向由 game/challengeFlow.ts 給。
import * as THREE from "three";
import type { Vec2 } from "../data/geom";
import type { HeightFn } from "./elevation";
import { MeshBuilder } from "./meshBuilder";
import { SIGN_FONT } from "./signs";

const SPAN = 4.6;          // 拱門寬（公尺）：步道約 3～4 公尺，柱子站在路邊
const HEIGHT = 3.2;        // 拱門高（公尺）：小朋友跳起來也不會撞到
const POST = 0.22;         // 柱子粗（公尺）
const BEAM_H = 0.3;        // 橫樑高（公尺）
const BANNER = { w: 2.4, h: 0.6 } as const; // 布條（公尺），寬高比 4:1，跟 canvas 每格一樣
const COLORS = { start: "#3aa564", finish: "#e0503a", post: "#f3efe6" } as const;
const TEXT = { start: "起點", finish: "終點" } as const; // tools/make-font.py 會收這個檔的字串
const CANVAS = { w: 512, h: 128 } as const;

export interface ArchSpot { at: Vec2; yaw: number; kind: "start" | "finish" } // yaw：賽道往前的方向（sin, cos）

export function createChallengeMarks(arches: ArchSpot[], heightAt: HeightFn, register: (m: THREE.Material) => void): THREE.Group {
  const frame = new MeshBuilder(), banners = new MeshBuilder();
  for (const a of arches) addArch(frame, banners, a, heightAt);
  const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  const bannerMat = new THREE.MeshStandardMaterial({ map: drawBanners(), roughness: 0.8, metalness: 0, emissive: "#ffffff", emissiveIntensity: 0.15 });
  bannerMat.emissiveMap = bannerMat.map;
  register(frameMat); register(bannerMat);
  const group = new THREE.Group();
  group.name = "challenge-marks";
  const f = new THREE.Mesh(frame.build(), frameMat), b = new THREE.Mesh(banners.build(), bannerMat);
  f.castShadow = f.receiveShadow = true;
  group.add(f, b);
  return group;
}

/** 一座拱門：寬的方向跟賽道垂直（box 的寬沿 (cos yaw, -sin yaw)，正好橫跨步道） */
function addArch(frame: MeshBuilder, banners: MeshBuilder, a: ArchSpot, heightAt: HeightFn): void {
  const [x, z] = a.at, ax = Math.cos(a.yaw), az = -Math.sin(a.yaw);
  const y = heightAt(x, z);
  frame.color(COLORS.post);
  for (const k of [-1, 1]) {
    const px = x + ax * k * SPAN / 2, pz = z + az * k * SPAN / 2;
    frame.box(px, heightAt(px, pz) - 0.3, pz, POST, HEIGHT + 0.3, POST, a.yaw);
  }
  frame.color(COLORS[a.kind]);
  frame.box(x, y + HEIGHT - BEAM_H, z, SPAN + POST, BEAM_H, POST * 1.2, a.yaw);
  // 布條：掛在橫樑下，正反兩面各一片（各自朝外，字從兩邊看都是正的；一片雙面的話反面字會左右顛倒）；圖集上半「起點」、下半「終點」
  const half = BANNER.w / 2, top = y + HEIGHT - BEAM_H, bottom = top - BANNER.h;
  const p0: Vec2 = [x - ax * half, z - az * half], p1: Vec2 = [x + ax * half, z + az * half];
  const v = a.kind === "start" ? [0.5, 1] : [0, 0.5];
  for (const [a0, a1] of [[p0, p1], [p1, p0]] as const) banners.panel(a0, a1, 0, BANNER.w, bottom, top, [1, v[0], 0, v[1]], 0); // u 從 1 到 0：從正面看才是由左到右
}

function drawBanners(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = CANVAS.w; c.height = CANVAS.h * 2;
  const g = c.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas，畫不了拱門布條");
  g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `700 84px ${SIGN_FONT}, sans-serif`;
  (["start", "finish"] as const).forEach((k, i) => {
    g.fillStyle = COLORS[k];
    g.fillRect(0, i * CANVAS.h, CANVAS.w, CANVAS.h);
    g.fillStyle = "#ffffff";
    g.fillText(TEXT[k], CANVAS.w / 2, i * CANVAS.h + CANVAS.h / 2 + 4);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
