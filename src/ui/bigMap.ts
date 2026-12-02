// 全園大地圖（按 M、點小地圖、手機「地圖」鈕打開）：全園外牆、14 個館區（代表色＋名字）、步道、建築、
// 玩家箭頭、任務目標、滑板挑戰起點，以及點了之後沿步道畫的路線與跑過去的點。不擋操作，開著照樣走。
// 點目前館區裡的地方 → onGo；點別的館區 → 出現「去〇〇」按鈕 → onZone（路線與到達在 game/navFlow.ts）。
// 底圖先畫一次到離屏 canvas，每次 draw 只疊玩家與標記。
import type { ZooMap } from "../data/zooMap";
import { bboxOf, expandRect, pointInRing, type Vec2 } from "../data/geom";
import { ZONE_NAMES } from "../data/zoneNames";
import { HUD_TEXT } from "./hudText";
import { noFocus } from "./noFocus";
import { collected, STAMPS_PER_ZONE } from "../game/stamps";

const PAD = 30;          // 地圖四周留白（公尺）
const MAX_W = 980;       // 地圖最寬（CSS 像素）
const CHROME_H = 190;    // 面板裡地圖以外（標題列、館區按鈕、留白）大約多高（CSS 像素）：地圖高度扣掉這些，整個面板才不用捲動
const COLORS = { ground: "#5f8a4e", wall: "#46703a", path: "#e4e0d4", building: "#d8d2c4", ink: "#ffffff", player: "#e0342a", route: "#2f7de1", mission: "#f2b81d", spot: "#ffd75a" } as const;
const PHONE_W = 600;     // 比這窄當手機：面板只佔上半部（PHONE_H），下面留給搖桿和按鈕
const PHONE_H = 0.58;
const FONT = "700 %dpx SignTC, 'Noto Sans TC', sans-serif";

/** 地圖上要畫的東西：route＝點了之後的路線（藍線）、mover＝沿路線跑的點、spots＝滑板挑戰起點 */
export interface MapState { player: { x: number; z: number; yaw: number }; mission: Vec2 | null; spots: Vec2[]; route: Vec2[] | null; mover: Vec2 | null }

export interface BigMap {
  readonly isOpen: boolean;
  open(s: MapState): void;
  /** 開著時重畫（玩家在動、路線上的點在跑） */
  draw(s: MapState): void;
  close(): void;
  dispose(): void;
}

/** current：目前的館區代號；inZone：點的地方在不在目前館區（走得到） */
export function createBigMap(map: ZooMap, current: string, inZone: (p: Vec2) => boolean, onGo: (p: Vec2) => void, onZone: (key: string) => void): BigMap {
  const area = expandRect(bboxOf([...map.wall, ...Object.values(map.zones).flatMap((z) => z.poly)]), PAD);
  const ew = area.x1 - area.x0, eh = area.z1 - area.z0;
  const root = el("div", "bigmap");
  const panel = el("div", "bigmap-panel");
  const bar = el("div", "bigmap-bar");
  const close = el("button", "bigmap-btn", HUD_TEXT.map.close) as HTMLButtonElement;
  bar.append(el("b", "", HUD_TEXT.map.title), el("span", "bigmap-hint", HUD_TEXT.map.hint), close);
  const canvas = document.createElement("canvas");
  const go = el("button", "bigmap-btn bigmap-go") as HTMLButtonElement;
  go.hidden = true;
  const chips = el("div", "bigmap-chips");
  const chipFor: { key: string; name: string; b: HTMLElement }[] = [];
  for (const key of map.zoneOrder) {
    const z = ZONE_NAMES[key];
    if (!z) continue;
    const b = el("button", "bigmap-chip" + (key === current ? " here" : ""), z.name) as HTMLButtonElement;
    b.style.setProperty("--c", z.color);
    b.addEventListener("click", () => (key === current ? api.close() : onZone(key))); // 別的館區：地圖不關，看點跑過去
    chipFor.push({ key, name: z.name, b });
    chips.append(b);
  }
  const credit = el("div", "bigmap-credit", map.credit); // 地圖資料的授權要求標示來源（OpenStreetMap ODbL、Copernicus 地形）
  panel.append(bar, canvas, go, chips, credit);
  root.append(panel);
  document.body.append(root);
  let isOpen = false, base: HTMLCanvasElement | null = null;
  let last: MapState | null = null;

  const toWorld = (ev: MouseEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return [area.x0 + ((ev.clientX - r.left) / r.width) * ew, area.z0 + ((ev.clientY - r.top) / r.height) * eh];
  };
  canvas.addEventListener("click", (ev) => {
    const p = toWorld(ev);
    if (inZone(p)) { go.hidden = true; onGo(p); return; } // 地圖不關：看那個點沿路線跑過去
    const key = map.zoneOrder.find((k) => map.zones[k] && pointInRing(p, map.zones[k].poly));
    const z = key ? ZONE_NAMES[key] : null;
    go.hidden = !key || !z || key === current;
    if (key && z) { go.textContent = HUD_TEXT.map.goZone.replace("{名}", z.name); go.onclick = () => { go.hidden = true; onZone(key); }; }
  });
  close.addEventListener("click", () => api.close());
  const onEsc = (ev: KeyboardEvent): void => { if (ev.code === "Escape" && isOpen) api.close(); };
  addEventListener("keydown", onEsc);

  const paint = (): void => {
    if (!last) return;
    const fitH = Math.max(140, (innerWidth <= PHONE_W ? innerHeight * PHONE_H : innerHeight - 32) - CHROME_H); // 依面板能用的高度限制地圖寬度
    const w = Math.min(MAX_W, Math.floor(panel.clientWidth || innerWidth * 0.9), Math.floor((fitH * ew) / eh));
    const h = Math.round((w * eh) / ew);
    const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); base = null; }
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    base ??= paintBase(map, current, area, canvas.width, canvas.height);
    const g = canvas.getContext("2d") as CanvasRenderingContext2D;
    const k = canvas.width / ew, at = (x: number, z: number): [number, number] => [(x - area.x0) * k, (z - area.z0) * k];
    g.drawImage(base, 0, 0);
    const dot = (p: Vec2 | null, color: string): void => {
      if (!p) return;
      const [x, y] = at(p[0], p[1]);
      g.fillStyle = color; g.strokeStyle = COLORS.ink; g.lineWidth = 2 * dpr;
      g.beginPath(); g.arc(x, y, 7 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
    };
    if (last.route && last.route.length > 1) {
      g.strokeStyle = COLORS.route; g.lineWidth = 4 * dpr; g.lineCap = g.lineJoin = "round";
      g.beginPath();
      last.route.forEach(([x, z], i) => { const [px, py] = at(x, z); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
      g.stroke();
    }
    for (const s of last.spots) dot(s, COLORS.spot);
    dot(last.mission, COLORS.mission);
    dot(last.mover, COLORS.route);
    const [px, py] = at(last.player.x, last.player.z), r = 9 * dpr;
    g.save(); g.translate(px, py); g.rotate(Math.PI - last.player.yaw); // yaw 0 朝 +z（畫面下方）
    g.fillStyle = COLORS.player; g.strokeStyle = COLORS.ink; g.lineWidth = 2 * dpr;
    g.beginPath(); g.moveTo(0, -r * 1.4); g.lineTo(r, r); g.lineTo(0, r * 0.4); g.lineTo(-r, r); g.closePath(); g.fill(); g.stroke();
    g.restore();
  };

  const api: BigMap = {
    get isOpen() { return isOpen; },
    open(s) {
      last = s;
      isOpen = true; go.hidden = true;
      // 館區按鈕顯示寶藏章找到幾個（有找到才顯示）
      for (const c of chipFor) { const n = collected(c.key).length; c.b.textContent = n ? `${c.name} ${n}／${STAMPS_PER_ZONE}` : c.name; }
      root.classList.add("on");
      paint();
    },
    draw(s) { last = s; if (isOpen) paint(); },
    close() {
      isOpen = false;
      root.classList.remove("on");
    },
    dispose() { removeEventListener("keydown", onEsc); root.remove(); },
  };
  return api;
}

/** 底圖：外牆裡的草地、館區色塊與名字、步道、建築（只畫一次） */
function paintBase(map: ZooMap, current: string, area: { x0: number; z0: number; x1: number; z1: number }, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  const k = w / (area.x1 - area.x0);
  const poly = (pts: Vec2[]): void => {
    g.beginPath();
    pts.forEach(([x, z], i) => { const px = (x - area.x0) * k, py = (z - area.z0) * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.closePath();
  };
  g.fillStyle = COLORS.wall; g.fillRect(0, 0, w, h);
  poly(map.wall); g.fillStyle = COLORS.ground; g.fill();
  for (const key of map.zoneOrder) {
    const z = map.zones[key], n = ZONE_NAMES[key];
    if (!z || !n) continue;
    poly(z.poly);
    g.globalAlpha = key === current ? 0.5 : 0.3; g.fillStyle = n.color; g.fill();
    g.globalAlpha = 0.9; g.strokeStyle = n.color; g.lineWidth = key === current ? 4 : 2; g.stroke();
    g.globalAlpha = 1;
  }
  g.strokeStyle = COLORS.path; g.lineCap = g.lineJoin = "round";
  for (const p of map.paths) {
    g.lineWidth = Math.max(1, p.w * k);
    g.beginPath();
    p.p.forEach(([x, z], i) => { const px = (x - area.x0) * k, py = (z - area.z0) * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.stroke();
  }
  g.fillStyle = COLORS.building;
  for (const b of map.buildings) { poly(b.p); g.fill(); }
  g.textAlign = "center"; g.textBaseline = "middle";
  const px = Math.max(12, Math.round(w / 60));
  for (const key of map.zoneOrder) {
    const z = map.zones[key], n = ZONE_NAMES[key];
    if (!z || !n) continue;
    const x = (z.c[0] - area.x0) * k, y = (z.c[1] - area.z0) * k;
    g.font = FONT.replace("%d", String(key === current ? Math.round(px * 1.25) : px));
    g.lineWidth = px / 4; g.strokeStyle = "rgba(0,0,0,.55)"; g.strokeText(n.name, x, y);
    g.fillStyle = COLORS.ink; g.fillText(n.name, x, y);
  }
  return c;
}

function el(tag: string, cls: string, text = ""): HTMLElement {
  const e = document.createElement(tag);
  if (tag === "button") noFocus(e);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
