// 告示牌：①館區名稱大牌（離館區中心最近的步道旁）②步道路口的指示牌（最近 3 個館區、箭頭、距離）。
// 牌面字用 Noto Sans TC 子集字型（public/fonts，tools/make-font.py 產生）畫在一張 canvas 圖集上；
// 所有牌子（柱子＋牌板）合成一個網格、一個材質，一次繪製。
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { distToPolyline, offsetRing, pointInRing, type Rect, type Vec2 } from "../data/geom";
import { ZONE_NAMES } from "../data/zoneNames";
import type { HeightFn } from "./elevation";

const FONT_URL = "/fonts/NotoSansTC-sign.woff2";
export const SIGN_FONT = "SignTC"; // 室內招牌（interior.ts）也用這個字型
const FONT = SIGN_FONT;
const UNIT = "公尺";
const JUNCTION_GAP = 35;   // 兩個路口指示牌至少相隔（公尺）
const MAX_POSTS = 5;       // 一個館區最多幾個路口指示牌
const TARGETS = 3;         // 指示牌列幾個館區
const SIDE_CLEAR = 0.6;    // 牌子柱子離步道邊緣至少（公尺）
const PROP_CLEAR = 1.5;    // 離長椅、路燈至少（公尺）
const WALL_CLEAR = 4.5;    // 離建築牆至少（公尺）：太近會擠在建築轉角的小草地，背後就是牆
// 尺寸（公尺）：牌板寬高比一律 2:1，跟圖集的格子一樣，字才不會被拉扁
// 指示牌板底 1.3、頂 2.05，大人小孩都看得到；名稱牌 2.4 寬
const POST = { w: 0.1, color: "#4a3a2c" };
const FINGER = { w: 1.5, h: 0.75, bottom: 1.3, t: 0.05 };
const NAME = { w: 2.4, h: 1.2, bottom: 0.6, t: 0.08 };
const BOARD_BACK = "#5b4a3a";
const INK = "#ece6d6";         // 字色（米白，不用純白）
const FINGER_BG = "#2f4a3c";   // 指示牌底色（公園常見的深綠）
// 圖集：每格 512×256 像素（牌板 2:1 左右）；第 0 格柱子色、第 1 格牌背色，之後每塊牌面一格
const CELL = { w: 512, h: 256 }, COLS = 4, ROWS = 4;

interface Face { draw(g: CanvasRenderingContext2D): void; w: number; h: number; bottom: number; t: number; posts: number }
export interface SignSpot { x: number; z: number; yaw: number; face: Face; kind: "name" | "finger" } // name＝館區名稱牌、finger＝路口指示牌

/** 載入牌子字型（要在畫牌面之前）。牌子只是裝飾：字型載不到就用系統的無襯線字，館區照常載入 */
export async function loadSignFont(): Promise<void> {
  try {
    const f = new FontFace(FONT, `url(${FONT_URL})`, { weight: "700" });
    await f.load();
    document.fonts.add(f);
  } catch (e) {
    console.warn(`告示牌字型載入失敗，改用系統字型：${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---------- 位置 ----------

type Path = { w: number; p: Vec2[] };

/** 路口：三條以上路段交會的節點，回傳位置與最寬的那條路寬 */
function junctions(paths: Path[]): { p: Vec2; w: number }[] {
  const deg = new Map<string, { p: Vec2; n: number; w: number }>();
  for (const path of paths) path.p.forEach((v, i) => {
    const k = `${v[0].toFixed(1)},${v[1].toFixed(1)}`;
    const e = deg.get(k) ?? { p: v, n: 0, w: 0 };
    e.n += (i > 0 ? 1 : 0) + (i < path.p.length - 1 ? 1 : 0);
    e.w = Math.max(e.w, path.w);
    deg.set(k, e);
  });
  return [...deg.values()].filter((e) => e.n >= 3);
}

/** 在 center 附近找一塊草地放牌子：繞一圈試 8 個方向，第一個不壓到路、牆、長椅路燈的位置 */
function findLawnSpot(center: Vec2, radius: number, paths: Path[], keepOut: Vec2[][], avoid: { x: number; z: number }[], phase: number): Vec2 | null {
  for (let k = 0; k < 8; k++) {
    const a = phase + k * Math.PI / 4;
    const p: Vec2 = [center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius];
    if (paths.some((path) => distToPolyline(p, path.p) < path.w / 2 + SIDE_CLEAR)) continue;
    if (keepOut.some((r) => pointInRing(p, r))) continue;
    if (avoid.some((s) => Math.hypot(s.x - p[0], s.z - p[1]) < PROP_CLEAR)) continue;
    return p;
  }
  return null;
}

/** 牌面朝向 look 這一點（模型牌面朝 +z） */
const yawToward = (from: Vec2, look: Vec2): number => Math.atan2(look[0] - from[0], look[1] - from[1]);

export function placeSigns(key: string, zones: Record<string, { c: Vec2 }>, area: Rect, paths: Path[], buildingRings: Vec2[][], avoid: { x: number; z: number }[]): SignSpot[] {
  const keepOut = buildingRings.map((r) => offsetRing(r, WALL_CLEAR));
  const inArea = (p: Vec2): boolean => p[0] > area.x0 && p[0] < area.x1 && p[1] > area.z0 && p[1] < area.z1;
  const c = zones[key].c, spots: SignSpot[] = [];

  // ①名稱牌：館區中心最近的步道點，往中心那側放，面向步道
  let best: { q: Vec2; w: number; d: number } | null = null;
  for (const path of paths) for (const v of path.p) {
    const d = Math.hypot(v[0] - c[0], v[1] - c[1]);
    if (!best || d < best.d) best = { q: v, w: path.w, d };
  }
  if (best && ZONE_NAMES[key]) { // 沒有中文名稱的館區不立名稱牌（代號是英文，字型子集裡沒有）
    const phase = Math.atan2(c[1] - best.q[1], c[0] - best.q[0]); // 先試往館區中心的方向
    const p = findLawnSpot(best.q, best.w / 2 + 1.6, paths, keepOut, avoid, phase);
    if (p) spots.push({ x: p[0], z: p[1], yaw: yawToward(p, best.q), face: nameFace(key), kind: "name" });
  }

  // ②路口指示牌：離館區中心近的路口優先，彼此相隔 JUNCTION_GAP
  const js = junctions(paths).filter((j) => inArea(j.p)).sort((a, b) => Math.hypot(a.p[0] - c[0], a.p[1] - c[1]) - Math.hypot(b.p[0] - c[0], b.p[1] - c[1]));
  const used: Vec2[] = [];
  for (const j of js) {
    if (used.length >= MAX_POSTS) break;
    if (used.some((u) => Math.hypot(u[0] - j.p[0], u[1] - j.p[1]) < JUNCTION_GAP)) continue;
    const p = findLawnSpot(j.p, j.w / 2 + 1.0, paths, keepOut, [...avoid, ...spots], Math.PI / 8);
    if (!p) continue;
    used.push(j.p);
    const yaw = yawToward(p, j.p);
    spots.push({ x: p[0], z: p[1], yaw, face: fingerFace(key, zones, j.p, [j.p[0] - p[0], j.p[1] - p[1]]), kind: "finger" });
  }
  return spots;
}

// ---------- 牌面 ----------

function nameFace(key: string): Face {
  const z = ZONE_NAMES[key];
  return {
    ...NAME, posts: 2,
    draw(g) {
      g.fillStyle = z.color; g.fillRect(0, 0, CELL.w, CELL.h);
      g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(0, CELL.h - 40, CELL.w, 40); // 下緣深一點，像牌子的邊框
      g.fillStyle = INK; g.textAlign = "center"; g.textBaseline = "middle";
      fitText(g, z.name, CELL.w / 2, CELL.h / 2 - 12, CELL.w - 60, 120);
    },
  };
}

/** look：觀看者從牌子前面看過去的方向（世界座標 x、z），用來算箭頭往哪指 */
function fingerFace(key: string, zones: Record<string, { c: Vec2 }>, at: Vec2, look: Vec2): Face {
  const targets = Object.keys(zones).filter((k) => k !== key && ZONE_NAMES[k])
    .map((k) => ({ k, d: Math.hypot(zones[k].c[0] - at[0], zones[k].c[1] - at[1]) }))
    .sort((a, b) => a.d - b.d).slice(0, TARGETS);
  const len = Math.hypot(look[0], look[1]) || 1, f: Vec2 = [-look[0] / len, -look[1] / len]; // 觀看者面向牌子＝往 -look 看
  const r: Vec2 = [-f[1], f[0]]; // 觀看者的右手邊（y 朝上時 f × up）
  return {
    ...FINGER, posts: 1,
    draw(g) {
      g.fillStyle = FINGER_BG; g.fillRect(0, 0, CELL.w, CELL.h);
      const rowH = CELL.h / TARGETS;
      targets.forEach((t, i) => {
        const y = rowH * (i + 0.5), c = zones[t.k].c;
        const dx = c[0] - at[0], dz = c[1] - at[1];
        drawArrow(g, 40, y, Math.atan2(dx * r[0] + dz * r[1], dx * f[0] + dz * f[1]), rowH * 0.32);
        g.fillStyle = INK; g.textBaseline = "middle"; g.textAlign = "left";
        fitText(g, ZONE_NAMES[t.k].name, 80, y, 290, rowH * 0.5);
        g.textAlign = "right";
        fitText(g, `${Math.round(t.d / 10) * 10} ${UNIT}`, CELL.w - 16, y, 130, rowH * 0.36);
        if (i > 0) { g.fillStyle = "rgba(236,230,214,0.25)"; g.fillRect(12, rowH * i - 1, CELL.w - 24, 2); }
      });
    },
  };
}

/** 箭頭：angle 0 朝上（往前），順時針為正 */
function drawArrow(g: CanvasRenderingContext2D, x: number, y: number, angle: number, s: number): void {
  g.save(); g.translate(x, y); g.rotate(angle); g.fillStyle = INK; g.beginPath();
  g.moveTo(0, -s); g.lineTo(s * 0.8, 0); g.lineTo(s * 0.3, 0); g.lineTo(s * 0.3, s);
  g.lineTo(-s * 0.3, s); g.lineTo(-s * 0.3, 0); g.lineTo(-s * 0.8, 0); g.closePath(); g.fill(); g.restore();
}

/** 字太長就縮小到放得下 */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number): void {
  let px = size;
  g.font = `700 ${px}px ${FONT}, sans-serif`;
  while (g.measureText(text).width > maxW && px > 10) { px -= 2; g.font = `700 ${px}px ${FONT}, sans-serif`; }
  g.fillText(text, x, y);
}

// ---------- 網格 ----------

function cellUV(i: number): THREE.Vector4 {
  const col = i % COLS, row = Math.floor(i / COLS);
  const pu = 2 / (CELL.w * COLS), pv = 2 / (CELL.h * ROWS); // 往內縮 2 像素，縮小版不會吃到隔壁格
  return new THREE.Vector4(col / COLS + pu, 1 - (row + 1) / ROWS + pv, (col + 1) / COLS - pu, 1 - row / ROWS - pv);
}

/** 一個方塊，六面的貼圖座標都指到 rect；frontRect 給朝 +z 那面 */
function box(w: number, h: number, d: number, rect: THREE.Vector4, frontRect: THREE.Vector4 = rect): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const r = Math.floor(i / 4) === 4 ? frontRect : rect; // BoxGeometry 第 5 面（索引 4）是 +z
    uv.setXY(i, THREE.MathUtils.lerp(r.x, r.z, uv.getX(i)), THREE.MathUtils.lerp(r.y, r.w, uv.getY(i)));
  }
  return g;
}

function signGeometry(face: Face, cell: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const top = face.bottom + face.h;
  const postXs = face.posts === 1 ? [0] : [-face.w / 2 + 0.25, face.w / 2 - 0.25];
  for (const x of postXs) parts.push(box(POST.w, top + 0.08, POST.w, cellUV(0)).translate(x, (top + 0.08) / 2 - 0.1, -face.t / 2 - POST.w / 2));
  parts.push(box(face.w, face.h, face.t, cellUV(1), cellUV(cell)).translate(0, face.bottom + face.h / 2, 0));
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

function atlasTexture(faces: Face[], renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = CELL.w * COLS; cv.height = CELL.h * ROWS;
  const g = cv.getContext("2d") as CanvasRenderingContext2D;
  const cell = (i: number, fill: (g: CanvasRenderingContext2D) => void): void => {
    g.save(); g.translate((i % COLS) * CELL.w, Math.floor(i / COLS) * CELL.h); fill(g); g.restore();
  };
  cell(0, (c) => { c.fillStyle = POST.color; c.fillRect(0, 0, CELL.w, CELL.h); });
  cell(1, (c) => { c.fillStyle = BOARD_BACK; c.fillRect(0, 0, CELL.w, CELL.h); });
  faces.forEach((f, i) => cell(i + 2, (c) => f.draw(c)));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createSigns(spots: SignSpot[], heightAt: HeightFn, renderer: THREE.WebGLRenderer, register: (m: THREE.Material) => void): THREE.Mesh {
  const max = COLS * ROWS - 2;
  if (spots.length > max) spots = spots.slice(0, max); // 圖集放不下就少放幾塊（目前最多 6 塊）
  const geos = spots.map((s, i) => signGeometry(s.face, i + 2)
    .rotateY(s.yaw).translate(s.x, heightAt(s.x, s.z), s.z));
  const face = atlasTexture(spots.map((s) => s.face), renderer);
  // 牌面也當發光圖：晚上像背光招牌（亮度由 nightLights.ts 調 emissiveIntensity，白天 0）
  const material = new THREE.MeshStandardMaterial({ map: face, roughness: 0.75, emissiveMap: face, emissive: "#ffffff", emissiveIntensity: 0 });
  register(material);
  const mesh = new THREE.Mesh(geos.length ? mergeGeometries(geos) : new THREE.BufferGeometry(), material);
  geos.forEach((g) => g.dispose());
  mesh.name = "signs";
  mesh.userData.spots = spots.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })); // 截圖腳本找牌子用
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
