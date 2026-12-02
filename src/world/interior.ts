// 走得進去的建築：照 interiorPlan.ts 算好的配置做出室內（只做網格與材質，位置都在 plan 裡）。
// 室內牆面（朝內，門口留缺口）、門洞內側的牆厚面、天花板與燈片、大廳地磚、展場泥土地、
// 玻璃牆（下面矮牆、青綠窗框、上面補牆）、介紹牆與紀念品店招牌（字畫在 canvas）、紀念品店（櫃台、貨架、方塊布偶）、
// 玻璃前的長椅、展場裡的竹叢與石頭。同材質合成一個網格；家具用頂點色，一個材質畫好幾種顏色。
// 室內不加點光源（每多一盞全畫面都要多算，開關時還會重新編譯著色器）：牆面降低天空環境光、加一點暖色自發光，看起來像有燈照著。
import * as THREE from "three";
import { distToPolyline, pointInRing, type Vec2 } from "../data/geom";
import { seededRandom } from "../data/random";
import type { Seat } from "../actors/actions";
import { MeshBuilder } from "./meshBuilder";
import { loadPBRSet, pbrMaterial } from "./materials";
import { BENCH_FOOT, BENCH_SCALE, BENCH_SEAT_H, createProps } from "./props";
import { rowCircles } from "./propColliders";
import { createGreenery } from "./animalPen";
import { SIGN_FONT } from "./signs";
import { WALL_T, type InteriorPlan, type WallSpot } from "./interiorPlan";
import type { Circle } from "./zoneScene";

const CURB_H = 0.55;       // 玻璃下面的矮牆高（公尺）：小朋友站著剛好看得到裡面
const GLASS_TOP = 3.3;     // 玻璃上緣（離地，公尺）
const BEAM_H = 0.15;       // 玻璃上方橫樑高（公尺）
const MULLION_GAP = 2.4;   // 玻璃窗框間距（公尺）
const LIGHT_SIZE = 1.1;    // 天花板燈片邊長（公尺）
const BOARD_Y = 1.0;       // 介紹牆底離地（公尺）：小朋友抬頭就看得到
const BOARD_MAX_H = 1.9;   // 介紹牆最高（公尺）；寬高比固定 3:1，跟 canvas 那一格一樣
const SIGN = { w: 2.0, h: 0.4, y: 2.3 } as const; // 紀念品店招牌（公尺）：寬高比 5:1
const SHELF = { w: 1.7, h: 1.9, d: 0.45, gap: 1.0 } as const; // 貨架；gap＝兩座貨架中心離牆段中點多遠
const COUNTER = { w: 2.2, h: 1.0, d: 0.65, out: 2.3 } as const; // 櫃台；out＝離牆多遠
const PLUSH = 0.2;         // 方塊布偶邊長（公尺）
const PLANTER = { w: 0.9, h: 0.55, r: 0.6 } as const; // 竹子盆栽：花台寬、高，碰撞圓半徑（公尺）
const BAMBOO_CLUMPS = 6, STONES = 6;
const KEEP_WALL = 1.2;     // 竹叢、石頭離牆、離玻璃至少多遠（公尺）
const SEED = 777;
const PREFER_EVERY = 4;    // 室內長椅每幾張有一張優先給遊客坐
const LANDING_DEPTH = 1.5; // 門外平台往下埋多深（公尺）
// 顏色（sRGB）：牆面暖白、窗框跟立面一樣青綠
const COLOR = {
  plaster: "#e6e0d4", planter: "#7a7c72", curb: "#a9a59c", frame: "#2f5d55", wood: "#9a7653", woodDark: "#6e5138",
  counter: "#c9b48f", counterTop: "#e3ddcf", boardFrame: "#3d5a4f", plushW: "#ecebe6", plushB: "#2b2b2e", till: "#3a3f44",
} as const;
const INDOOR_ENV = 0.55;   // 室內材質的天空環境光倍率：屋頂擋住了天空，不降低會亮得像戶外
const INDOOR_GLOW = "#2a2316"; // 室內材質的暖色自發光：代表天花板燈的漫射光，日夜都在
const WALL_GLOW = "#3d3426";   // 室內牆面的自發光：比家具地板多一點，2026-12-02 截圖牆面灰得像水泥
const CEIL_GLOW = "#57503f";   // 天花板的自發光：朝下的面只照得到地面反射，不補會暗得像山洞（2026-12-02 截圖）
const DOOR_FRAME = { w: 0.16, d: 0.14 } as const; // 門框寬、往外凸（公尺）

// 牌面文字（tools/make-font.py 會收這個檔的字串進字型子集；改了要重跑）
const TEXT = { board: "認識大貓熊", cards: ["吃什麼", "住哪裡", "長多大", "一天做什麼"], shop: "紀念品" } as const;
// canvas 圖集：上面一格介紹牆（3:1）、下面一格招牌（5:1）
const CANVAS = { w: 1536, board: 512, sign: 307 } as const;

export interface Interior {
  group: THREE.Group;
  colliders: Circle[];   // 長椅、櫃台、貨架
  seats: Seat[];         // 玻璃前的長椅（按 E 坐得下去）
  /** 室內的地板高度函式（展場竹叢、動物用） */
  floorAt: () => number;
}

export function createInterior(plan: InteriorPlan, renderer: THREE.WebGLRenderer, register: (m: THREE.Material) => void, bench: { geometry: THREE.BufferGeometry; material: THREE.Material }): Interior {
  const group = new THREE.Group();
  group.name = "interior";
  const shell = new MeshBuilder(), ceil = new MeshBuilder(), floor = new MeshBuilder(), mud = new MeshBuilder(), props = new MeshBuilder();
  const glass = new MeshBuilder(), lamps = new MeshBuilder(), boards = new MeshBuilder();
  addShell(plan, shell, floor, props);
  ceil.cap(plan.inner, plan.ceilY, true);
  for (const span of plan.glass) addGlassWall(plan, span, shell, props, glass);
  mud.cap(plan.exhibit, plan.floorY);
  props.color(COLOR.curb);
  props.ring(plan.landing, plan.floorY - LANDING_DEPTH, plan.floorY); // 門外平台（台階）：往下埋進地裡，坡地上也不會懸空
  props.cap(plan.landing, plan.floorY);
  for (const [x, z] of plan.lights) lamps.cap(square(x, z, LIGHT_SIZE / 2), plan.ceilY - 0.02, true);
  const colliders: Circle[] = [];
  if (plan.board) addBoard(plan, plan.board, props, boards);
  if (plan.shop) colliders.push(...addShop(plan, plan.shop, props, boards));
  props.color(COLOR.planter);
  for (const [x, z] of plan.planters) {
    props.box(x, plan.floorY, z, PLANTER.w, PLANTER.h, PLANTER.w, 0);
    colliders.push({ x, z, r: PLANTER.r });
  }

  const indoor = (m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    m.envMapIntensity = INDOOR_ENV;
    m.emissive.set(INDOOR_GLOW);
    register(m);
    return m;
  };
  const mats = {
    shell: indoor(pbrMaterial(loadPBRSet("painted_plaster_wall", 3, renderer), { color: COLOR.plaster })),
    ceil: indoor(pbrMaterial(loadPBRSet("painted_plaster_wall", 3, renderer), { color: COLOR.plaster })),
    floor: indoor(pbrMaterial(loadPBRSet("marble_01", 2.4, renderer))),
    mud: indoor(pbrMaterial(loadPBRSet("brown_mud_leaves_01", 3, renderer))),
    props: indoor(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })),
    boards: indoor(new THREE.MeshStandardMaterial({ map: drawBoards(renderer), roughness: 0.85, metalness: 0 })),
    glass: new THREE.MeshStandardMaterial({ color: "#d5ebe6", transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide }),
    lamps: new THREE.MeshBasicMaterial({ color: "#fff4e2" }),
  };
  const add = (mb: MeshBuilder, m: THREE.Material, shadow = true): void => {
    const mesh = new THREE.Mesh(mb.build(), m);
    mesh.castShadow = mesh.receiveShadow = shadow;
    group.add(mesh);
  };
  mats.ceil.emissive.set(CEIL_GLOW);
  mats.shell.emissive.set(WALL_GLOW);
  add(shell, mats.shell); add(ceil, mats.ceil); add(floor, mats.floor); add(mud, mats.mud); add(props, mats.props);
  add(boards, mats.boards); add(glass, mats.glass, false); add(lamps, mats.lamps, false);

  const floorAt = (): number => plan.floorY;
  group.add(createProps("bench-indoor", bench, plan.benches, floorAt, BENCH_SCALE));
  colliders.push(...plan.benches.flatMap((b) => rowCircles(b.x, b.z, b.yaw, BENCH_FOOT.len, BENCH_FOOT.depth / 2)));
  const rand = seededRandom(SEED);
  const free = (p: Vec2, keep: number): boolean => pointInRing(p, plan.exhibit) && distToPolyline(p, [...plan.exhibit, plan.exhibit[0]]) > keep;
  const clumps = samplesIn(plan.exhibit, BAMBOO_CLUMPS, rand, (p) => free(p, KEEP_WALL));
  const stones = samplesIn(plan.exhibit, STONES, rand, (p) => free(p, KEEP_WALL * 2));
  // 大廳盆栽的竹子跟展場竹叢同一批（不多繪製），竹子底從地板長出來，被花台蓋住
  group.add(...createGreenery([...clumps, ...plan.planters], stones, floorAt, register, rand, plan.ceilY - plan.floorY - 0.3));
  // 每 PREFER_EVERY 張有一張優先給遊客坐，大廳才有人
  return { group, colliders, seats: plan.benches.map((b, i) => ({ x: b.x, z: b.z, yaw: b.yaw, h: BENCH_SEAT_H, prefer: i % PREFER_EVERY === 1 })), floorAt };
}

/** 牆上兩點之間沿牆 t（0～1）的位置 */
function lerp2(a: Vec2, b: Vec2, t: number): Vec2 { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
function push(p: Vec2, d: Vec2, k: number): Vec2 { return [p[0] + d[0] * k, p[1] + d[1] * k]; }
function square(x: number, z: number, h: number): Vec2[] { return [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]]; }
/** box() 的 yaw：讓方塊的寬沿 a→b（寬的方向是 (cos yaw, -sin yaw)） */
function yawAlong(a: Vec2, b: Vec2): number { return Math.atan2(-(b[1] - a[1]), b[0] - a[0]); }

/** 室內牆面（朝內，門口那面留門洞）、門洞內側三面、門檻、外面的門框 */
function addShell(plan: InteriorPlan, shell: MeshBuilder, floor: MeshBuilder, props: MeshBuilder): void {
  const { inner, outer, door, floorY, ceilY } = plan;
  const e = door.edge, a = outer[e], b = outer[(e + 1) % outer.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const o0 = lerp2(a, b, door.s0 / len), o1 = lerp2(a, b, door.s1 / len);
  const g0 = push(o0, door.inward, WALL_T), g1 = push(o1, door.inward, WALL_T);
  inner.forEach((p, i) => {
    const q = inner[(i + 1) % inner.length];
    if (i !== e) { shell.wall(q, p, floorY, ceilY); return; } // 反過來走，法線朝室內
    shell.wall(g0, p, floorY, ceilY);
    shell.wall(g1, g0, door.top, ceilY);
    shell.wall(q, g1, floorY, ceilY);
  });
  shell.wall(o0, g0, floorY, door.top); // 門洞兩側：法線朝門洞中間
  shell.wall(g1, o1, floorY, door.top);
  shell.cap([o0, o1, g1, g0], door.top, true); // 門洞上緣
  floor.cap([o0, o1, g1, g0], floorY);         // 門檻（牆厚那一段地板）
  floor.cap(plan.hall, floorY);
  // 門框（外牆面上，青綠色跟窗框一樣）：兩根立柱＋上面一根橫的
  const t: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], out: Vec2 = [-door.inward[0], -door.inward[1]], yaw = yawAlong(a, b), fw = DOOR_FRAME.w;
  props.color(COLOR.frame);
  for (const [o, k] of [[o0, -1], [o1, 1]] as const) {
    const c = push(push(o, t, (k * fw) / 2), out, DOOR_FRAME.d / 2 - 0.02);
    props.box(c[0], floorY, c[1], fw, door.top - floorY + fw, DOOR_FRAME.d, yaw);
  }
  const h = push(lerp2(o0, o1, 0.5), out, DOOR_FRAME.d / 2 - 0.02);
  props.box(h[0], door.top, h[1], door.s1 - door.s0 + fw * 2, fw, DOOR_FRAME.d, yaw);
}

/** 一段玻璃牆：矮牆、玻璃、窗框、橫樑、橫樑上面到天花板補牆（兩面） */
function addGlassWall(plan: InteriorPlan, [p, q]: [Vec2, Vec2], shell: MeshBuilder, props: MeshBuilder, glass: MeshBuilder): void {
  const y = plan.floorY, len = Math.hypot(q[0] - p[0], q[1] - p[1]), yaw = yawAlong(p, q), m = lerp2(p, q, 0.5);
  props.color(COLOR.curb);
  props.box(m[0], y, m[1], len, CURB_H, 0.3, yaw);
  glass.wall(p, q, y + CURB_H, y + GLASS_TOP);
  props.color(COLOR.frame);
  const n = Math.max(1, Math.round(len / MULLION_GAP));
  for (let k = 0; k <= n; k++) {
    const c = lerp2(p, q, k / n);
    props.box(c[0], y + CURB_H, c[1], 0.1, GLASS_TOP - CURB_H, 0.14, yaw);
  }
  props.box(m[0], y + GLASS_TOP, m[1], len, BEAM_H, 0.3, yaw);
  shell.wall(p, q, y + GLASS_TOP + BEAM_H, plan.ceilY);
  shell.wall(q, p, y + GLASS_TOP + BEAM_H, plan.ceilY);
}

/** 介紹牆：深綠外框＋牌面（canvas 上面那格） */
function addBoard(plan: InteriorPlan, s: WallSpot, props: MeshBuilder, boards: MeshBuilder): void {
  const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), h = Math.min(BOARD_MAX_H, len / 3), w = h * 3;
  const m = lerp2(s.a, s.b, 0.5), t: Vec2 = [(s.b[0] - s.a[0]) / len, (s.b[1] - s.a[1]) / len];
  const a = push(push(m, t, -w / 2), s.inward, 0.05), b = push(push(m, t, w / 2), s.inward, 0.05);
  const y0 = plan.floorY + BOARD_Y;
  props.color(COLOR.boardFrame);
  const f = push(m, s.inward, 0.02);
  props.box(f[0], y0 - 0.06, f[1], w + 0.12, h + 0.12, 0.04, yawAlong(s.a, s.b));
  boards.panel(b, a, 0, w, y0, y0 + h, [1, 1 - CANVAS.board / (CANVAS.board + CANVAS.sign), 0, 1], 0); // u 反過來：從室內看，沿 b→a 是由左到右
}

/** 紀念品店：牆邊兩座貨架（擺方塊布偶）、招牌、前面一個櫃台；回傳碰撞圓 */
function addShop(plan: InteriorPlan, s: WallSpot, props: MeshBuilder, boards: MeshBuilder): Circle[] {
  const y = plan.floorY, len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  const t: Vec2 = [(s.b[0] - s.a[0]) / len, (s.b[1] - s.a[1]) / len], yaw = yawAlong(s.a, s.b), m = lerp2(s.a, s.b, 0.5);
  for (const side of [-1, 1]) {
    const c = push(push(m, t, side * SHELF.gap), s.inward, SHELF.d / 2 + 0.02);
    props.color(COLOR.wood);
    props.box(c[0], y, c[1], SHELF.w, SHELF.h, SHELF.d, yaw);
    for (let row = 0; row < 3; row++) {
      const sy = y + 0.45 + row * 0.5, front = push(c, s.inward, SHELF.d / 2);
      props.color(COLOR.woodDark);
      props.box(front[0], sy - 0.03, front[1], SHELF.w, 0.03, 0.08, yaw); // 層板前緣
      for (let k = 0; k < 4; k++) addPlush(props, push(push(c, t, (k - 1.5) * 0.38), s.inward, SHELF.d / 2 + 0.06), sy, yaw);
    }
  }
  const sa = push(push(m, t, -SIGN.w / 2), s.inward, 0.05), sb = push(push(m, t, SIGN.w / 2), s.inward, 0.05);
  boards.panel(sb, sa, 0, SIGN.w, y + SIGN.y, y + SIGN.y + SIGN.h, [1, 0, 0, CANVAS.sign / (CANVAS.board + CANVAS.sign)], 0);
  const c = push(m, s.inward, COUNTER.out);
  props.color(COLOR.counter);
  props.box(c[0], y, c[1], COUNTER.w, COUNTER.h, COUNTER.d, yaw);
  props.color(COLOR.counterTop);
  props.box(c[0], y + COUNTER.h, c[1], COUNTER.w + 0.08, 0.05, COUNTER.d + 0.08, yaw);
  props.color(COLOR.till);
  const till = push(c, t, COUNTER.w * 0.3);
  props.box(till[0], y + COUNTER.h + 0.05, till[1], 0.35, 0.22, 0.3, yaw);
  const wall = push(m, s.inward, SHELF.d / 2);
  return [...rowCircles(c[0], c[1], yaw, COUNTER.w, COUNTER.d / 2), ...rowCircles(wall[0], wall[1], yaw, SHELF.gap * 2 + SHELF.w, SHELF.d / 2 + 0.05)];
}

/** 方塊大貓熊布偶：白色身體＋黑耳朵＋黑眼罩 */
function addPlush(props: MeshBuilder, at: Vec2, y: number, yaw: number): void {
  const s = PLUSH, ex = Math.cos(yaw) * s * 0.3, ez = -Math.sin(yaw) * s * 0.3;
  props.color(COLOR.plushW);
  props.box(at[0], y, at[1], s, s, s, yaw);
  props.color(COLOR.plushB);
  for (const k of [-1, 1]) props.box(at[0] + ex * k, y + s, at[1] + ez * k, s * 0.28, s * 0.22, s * 0.2, yaw);
}

/** 在多邊形外接矩形裡亂數挑 n 個合格的點（挑不夠就少放） */
function samplesIn(ring: Vec2[], n: number, rand: () => number, ok: (p: Vec2) => boolean): Vec2[] {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const out: Vec2[] = [];
  for (let i = 0; i < n * 30 && out.length < n; i++) {
    const p: Vec2 = [x0 + rand() * (x1 - x0), z0 + rand() * (z1 - z0)];
    if (ok(p)) out.push(p);
  }
  return out;
}

/** 牌面 canvas：上面介紹牆（標題＋四張小卡，內容之後放），下面紀念品店招牌 */
function drawBoards(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = CANVAS.w;
  cv.height = CANVAS.board + CANVAS.sign;
  const g = cv.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas 2D，畫不了室內牌面");
  const font = (px: number): string => `700 ${px}px ${SIGN_FONT}, sans-serif`;
  g.fillStyle = "#f1ece0";
  g.fillRect(0, 0, CANVAS.w, CANVAS.board);
  g.fillStyle = COLOR.boardFrame;
  g.fillRect(0, 0, CANVAS.w, 120);
  g.fillStyle = "#f3ecd9";
  g.font = font(76);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(TEXT.board, CANVAS.w / 2, 62);
  // TODO(教學)：四張小卡現在只有標題，內容（動物小知識）等教學內容階段再放
  const cw = (CANVAS.w - 60 * 5) / 4;
  TEXT.cards.forEach((label, i) => {
    const x = 60 + i * (cw + 60);
    g.fillStyle = "#e3dccb";
    g.fillRect(x, 160, cw, 300);
    g.fillStyle = "#ffffff";
    g.beginPath(); g.arc(x + cw / 2, 290, 62, 0, Math.PI * 2); g.fill(); // 大貓熊臉
    g.fillStyle = COLOR.plushB;
    for (const k of [-1, 1]) {
      g.beginPath(); g.arc(x + cw / 2 + k * 48, 238, 22, 0, Math.PI * 2); g.fill(); // 耳朵
      g.beginPath(); g.ellipse(x + cw / 2 + k * 24, 288, 15, 20, k * 0.5, 0, Math.PI * 2); g.fill(); // 眼罩
    }
    g.fillStyle = "#3a3a36";
    g.font = font(44);
    g.fillText(label, x + cw / 2, 410);
  });
  const sy = CANVAS.board;
  g.fillStyle = COLOR.frame;
  g.fillRect(0, sy, CANVAS.w, CANVAS.sign);
  g.fillStyle = "#f3ecd9";
  g.font = font(190);
  g.fillText(TEXT.shop, CANVAS.w / 2, sy + CANVAS.sign / 2 + 8);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}
