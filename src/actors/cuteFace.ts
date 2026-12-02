// 可愛的臉：Kenney 小人原本的眼睛、嘴巴是貼在臉前面的深色小方塊，眼睛細細斜斜的，看起來很兇；
// 戴眼鏡的兩個（小明、小凱）鏡片是不透明的白片，整個看不到眼睛，更可怕（Steve 2026-12-01：人物很可怕、一點也不可愛）。
// 參考兒童動畫常見的可愛畫法：大大的橢圓眼睛加兩個白色反光點、粉紅腮紅、小小的笑嘴，女生多兩根睫毛、男生張嘴笑。
// 做法（不多繪製次數，全部人還是一張貼圖一個材質）：
// 1. 載入時把頭上原本的眼睛、嘴巴三角形拿掉（不畫）；眼鏡整副拿掉（只留框會橫在新眼睛前面或額頭上，2026-12-01 截圖看過）
// 2. 在臉前面加一片四邊形，貼到調色盤第 0 列空白處畫的臉（背景透明，材質用 alphaTest 把透明處丟掉）
import * as THREE from "three";
import { HEAD_SKIN, FACE_AREA, PALETTE_SIZE } from "./outfits";
import type { KidId } from "./kids";

const FRONT_TOL = 0.04;   // 離臉的正面多近（模型單位，頭寬約 2）算貼在臉上的五官；瀏海更前面，不會被算進來
const FACE_GAP = 0.012;   // 新的臉放在臉的正面前面多遠：在原本五官（約 0.008）之前
const FACE_SCALE = 1.5;   // 新臉比原本五官的範圍寬多少倍（1.3 時眼睛偏小，不夠可愛）
const GLASSES: Partial<Record<KidId, string[]>> = { "male-a": ["5,3", "15,3"], "male-e": ["5,3", "15,3"] }; // 戴眼鏡的頭：框、鏡片的顏色格整個拿掉
// 臉的配色（sRGB）：眼睛深紫褐比純黑柔和；腮紅、嘴巴偏粉
const EYE = "#2b1f33", SHINE = "#ffffff", BLUSH = "#ff9db0", MOUTH = "#9a3346", TONGUE = "#f2788a";

type Style = "girl" | "boy";
const STYLES: Style[] = ["girl", "boy"];

/** 第幾種臉在調色盤上的位置（像素）：第 0 列、衣服顏色窄條後面，每張寬是高的兩倍 */
function faceRect(style: Style): { x: number; y: number; w: number; h: number } {
  const w = FACE_AREA.w / STYLES.length;
  return { x: FACE_AREA.x + STYLES.indexOf(style) * w, y: FACE_AREA.y, w, h: w / 2 };
}

/** 在調色盤上畫兩種臉（背景透明） */
export function paintFaces(canvas: HTMLCanvasElement): void {
  const g = canvas.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas");
  for (const style of STYLES) {
    const { x, y, w, h } = faceRect(style);
    g.clearRect(x, y, w, h);
    g.save();
    g.translate(x, y);
    const ellipse = (cx: number, cy: number, rx: number, ry: number, color: string): void => {
      g.fillStyle = color;
      g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
    };
    for (const side of [-1, 1]) {
      const ex = w / 2 + side * w * 0.2, ey = h * 0.42, rx = w * 0.075, ry = h * 0.2;
      ellipse(w / 2 + side * w * 0.33, h * 0.7, w * 0.075, h * 0.085, BLUSH);
      ellipse(ex, ey, rx, ry, EYE);
      ellipse(ex - rx * 0.32, ey - ry * 0.38, rx * 0.4, ry * 0.32, SHINE);
      ellipse(ex + rx * 0.35, ey + ry * 0.35, rx * 0.18, ry * 0.15, SHINE);
      if (style === "girl") { // 外眼角兩根睫毛
        g.strokeStyle = EYE; g.lineWidth = h * 0.045; g.lineCap = "round";
        for (const k of [0, 1]) {
          const a = -0.9 + k * 0.45;
          const sx = ex + side * rx * Math.cos(a), sy = ey + ry * Math.sin(a);
          g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + side * w * 0.035, sy - h * 0.06 + k * h * 0.03); g.stroke();
        }
      }
    }
    if (style === "girl") { // 小小的彎嘴
      g.strokeStyle = MOUTH; g.lineWidth = h * 0.05; g.lineCap = "round";
      g.beginPath(); g.arc(w / 2, h * 0.66, w * 0.045, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    } else { // 張嘴笑（半圓）＋舌頭
      g.fillStyle = MOUTH;
      g.beginPath(); g.moveTo(w / 2 - w * 0.06, h * 0.67); g.arc(w / 2, h * 0.67, w * 0.06, 0, Math.PI); g.closePath(); g.fill();
      ellipse(w / 2, h * 0.75, w * 0.03, h * 0.035, TONGUE);
    }
    g.restore();
  }
}

/** 頂點在調色盤的哪一格（"欄,列"） */
const cellOf = (u: number, v: number): string => `${Math.floor(u * 16)},${Math.floor(v * 4)}`;

/** 換上可愛臉的頭部幾何（原本的不動）。找不到五官（例如大人的頭）就回傳原本的 */
export function cuteHead(src: THREE.BufferGeometry, id: KidId): THREE.BufferGeometry {
  const skin = HEAD_SKIN[id], index = src.getIndex();
  if (!skin || !index) return src;
  const pos = src.getAttribute("position"), nor = src.getAttribute("normal"), uv = src.getAttribute("uv");
  const skinKey = `${skin[0]},${skin[1]}`, glasses = new Set(GLASSES[id] ?? []);
  const facing = (i: number): boolean => nor.getZ(i) > 0.9;
  let front = -Infinity; // 臉的正面在哪（皮膚朝前的面）
  for (let i = 0; i < pos.count; i++) if (facing(i) && cellOf(uv.getX(i), uv.getY(i)) === skinKey) front = Math.max(front, pos.getZ(i));
  const onFace = (i: number): boolean => {
    const c = cellOf(uv.getX(i), uv.getY(i));
    return facing(i) && c !== skinKey && !glasses.has(c) && pos.getZ(i) > front - 1e-4 && pos.getZ(i) <= front + FRONT_TOL;
  };
  const isGlasses = (i: number): boolean => glasses.has(cellOf(uv.getX(i), uv.getY(i)));
  const keep: number[] = [], box = new THREE.Box2();
  let ref = -1;
  for (let t = 0; t < index.count; t += 3) {
    const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (tri.every(onFace)) {
      for (const i of tri) box.expandByPoint(new THREE.Vector2(pos.getX(i), pos.getY(i)));
      ref = tri[0];
    } else if (!tri.every(isGlasses)) keep.push(...tri);
  }
  if (ref < 0) return src;
  return withFaceQuad(src, keep, ref, box, front + FACE_GAP, id.startsWith("female") ? "girl" : "boy");
}

/** 原本的頂點（拿掉五官三角形）＋臉上一片四邊形；新頂點的骨頭權重等其他屬性抄五官的一個頂點 */
function withFaceQuad(src: THREE.BufferGeometry, keep: number[], ref: number, box: THREE.Box2, z: number, style: Style): THREE.BufferGeometry {
  const center = box.getCenter(new THREE.Vector2()), size = box.getSize(new THREE.Vector2());
  const hw = (size.x * FACE_SCALE) / 2, hh = hw / 2; // 貼圖寬是高的兩倍
  const r = faceRect(style), n = src.getAttribute("position").count;
  const u0 = r.x / PALETTE_SIZE, u1 = (r.x + r.w) / PALETTE_SIZE, v0 = r.y / PALETTE_SIZE, v1 = (r.y + r.h) / PALETTE_SIZE; // v 小＝圖的上方（glTF 貼圖不翻轉）
  const corners = [[-hw, hh, u0, v0], [hw, hh, u1, v0], [-hw, -hh, u0, v1], [hw, -hh, u1, v1]];
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    // 模型壓縮過（meshopt）：屬性是交錯、量化的，用 getComponent 逐一讀出真正的值，存成一般浮點數
    const attr = a as THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size = attr.itemSize;
    const arr = new Float32Array((n + 4) * size);
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) arr[i * size + c] = attr.getComponent(i, c);
    for (let k = 0; k < 4; k++) for (let c = 0; c < size; c++) arr[(n + k) * size + c] = attr.getComponent(ref, c);
    const out = new THREE.BufferAttribute(arr, size);
    corners.forEach(([x, y, u, v], k) => {
      if (name === "position") out.setXYZ(n + k, center.x + x, center.y + y, z);
      else if (name === "normal") out.setXYZ(n + k, 0, 0, 1);
      else if (name === "uv") out.setXY(n + k, u, v);
    });
    g.setAttribute(name, out);
  }
  g.setIndex([...keep, n, n + 2, n + 1, n + 1, n + 2, n + 3]); // 朝 +z（臉的正面）
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
