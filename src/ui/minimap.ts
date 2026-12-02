// 圓形小地圖：步道、建築先畫一次到離屏 canvas（世界座標 → 像素），每格只做「以玩家為中心、鏡頭朝上」的旋轉與裁切。
// 世界座標：x 往東、z 往南（canvas 的 y 也是往下），所以不旋轉時北朝上。
import type { Rect, Vec2 } from "../data/geom";

const PX_PER_M = 3;           // 離屏圖每公尺幾像素（顯示時會縮放）
const RANGE = 55;             // 小地圖半徑代表幾公尺
const PAD = 60;               // 離屏圖比館區範圍多畫幾公尺（走到邊上周圍不會空白）
const ARROW = 0.06;           // 玩家箭頭大小（小地圖直徑的幾成）
const ARROW_LINE = 0.008;     // 箭頭黑邊粗細（小地圖直徑的幾成）
const TARGET_R = 0.035;      // 任務目標圓點半徑（小地圖直徑的幾成）
const TARGET_EDGE = 0.44;    // 目標在範圍外時，圓點貼在離中心多遠（小地圖直徑的幾成）
const NORTH_INSET = 11;       // 「北」字圓心離小地圖邊緣多遠（CSS 像素，字的圓直徑 20）
const COLORS = { ground: "#3d5a3a", path: "#d9cfb8", building: "#f2efe8", buildingEdge: "#8b8579", player: "#ffb43a", north: "#ffffff", target: "#ff5a4f", goal: "#2f7de1", spot: "#ffd75a" };

/** target：任務目標（紅）；goal：自動走的目的地（藍）；spots：固定要標的地方（滑板挑戰起點，黃） */
export interface Minimap { el: HTMLElement; draw(x: number, z: number, camYaw: number, playerYaw: number, target?: Vec2 | null, goal?: Vec2 | null, spots?: readonly Vec2[]): void; dispose(): void }

export function createMinimap(rect: Rect, paths: { w: number; p: Vec2[] }[], rings: Vec2[][]): Minimap {
  const area = { x0: rect.x0 - PAD, z0: rect.z0 - PAD, x1: rect.x1 + PAD, z1: rect.z1 + PAD };
  const base = paintBase(area, paths, rings);
  const el = document.createElement("div");
  el.className = "hud-map";
  const canvas = document.createElement("canvas");
  const north = document.createElement("span");
  north.className = "hud-map-north";
  north.textContent = "北";
  el.append(canvas, north);
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;

  return {
    el,
    draw(x, z, camYaw, playerYaw, target, goal, spots = []) {
      const size = Math.round(el.clientWidth * devicePixelRatio);
      if (!size) return;
      if (canvas.width !== size) canvas.width = canvas.height = size;
      const k = size / 2 / RANGE / PX_PER_M; // 離屏像素 → 小地圖像素
      // 鏡頭看的方向朝上：往前 =（-sin, -cos），在 canvas 上的角度是 atan2(-cos, -sin)，要轉到 -90 度
      const turn = -Math.PI / 2 - Math.atan2(-Math.cos(camYaw), -Math.sin(camYaw));
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = COLORS.ground;
      g.fillRect(0, 0, size, size);
      g.translate(size / 2, size / 2);
      g.rotate(turn);
      g.scale(k, k);
      g.drawImage(base, -(x - area.x0) * PX_PER_M, -(z - area.z0) * PX_PER_M);
      // 任務目標、自動走的目的地：範圍內畫在實際位置，範圍外貼在圓邊上（指出方向）
      const mark = (p: Vec2 | null | undefined, color: string): void => {
        if (!p) return;
        const dx = p[0] - x, dz = p[1] - z, d = Math.hypot(dx, dz);
        const far = d * PX_PER_M * k > size * TARGET_EDGE;
        const s = far ? (size * TARGET_EDGE) / (d * PX_PER_M * k) : 1;
        g.setTransform(1, 0, 0, 1, size / 2, size / 2);
        g.rotate(turn);
        g.beginPath();
        g.arc(dx * PX_PER_M * k * s, dz * PX_PER_M * k * s, size * TARGET_R, 0, Math.PI * 2);
        g.fillStyle = color; g.strokeStyle = "#fff"; g.lineWidth = size * ARROW_LINE;
        g.fill(); g.stroke();
      };
      for (const s of spots) mark(s, COLORS.spot);
      mark(target, COLORS.target);
      mark(goal, COLORS.goal);
      // 玩家箭頭：身體朝向（模型 +z 是正面；yaw 0 往 +z ＝ canvas 往下）
      g.setTransform(1, 0, 0, 1, size / 2, size / 2);
      g.rotate(turn - playerYaw);
      const s = size * ARROW;
      g.beginPath();
      g.moveTo(0, s * 1.3); g.lineTo(s * 0.8, -s * 0.8); g.lineTo(0, -s * 0.3); g.lineTo(-s * 0.8, -s * 0.8); g.closePath();
      g.fillStyle = COLORS.player; g.strokeStyle = "#000"; g.lineWidth = size * ARROW_LINE;
      g.fill(); g.stroke();
      // 「北」字貼在圓周上，跟著地圖轉
      const r = el.clientWidth / 2 - NORTH_INSET;
      north.style.transform = `translate(${Math.sin(turn) * r}px, ${-Math.cos(turn) * r}px)`;
    },
    dispose() { el.remove(); base.width = base.height = 0; },
  };
}

function paintBase(area: Rect, paths: { w: number; p: Vec2[] }[], rings: Vec2[][]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.ceil((area.x1 - area.x0) * PX_PER_M);
  c.height = Math.ceil((area.z1 - area.z0) * PX_PER_M);
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.scale(PX_PER_M, PX_PER_M);
  g.translate(-area.x0, -area.z0);
  g.lineCap = g.lineJoin = "round";
  g.strokeStyle = COLORS.path;
  for (const p of paths) {
    g.lineWidth = Math.max(2, p.w);
    g.beginPath();
    p.p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    g.stroke();
  }
  g.fillStyle = COLORS.building; g.strokeStyle = COLORS.buildingEdge; g.lineWidth = 0.6;
  for (const r of rings) {
    g.beginPath();
    r.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    g.closePath(); g.fill(); g.stroke();
  }
  return c;
}
