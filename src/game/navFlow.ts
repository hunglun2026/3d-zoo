// 大地圖與換館區，接到遊戲上：
// - 按 M／點小地圖／手機地圖鈕開關大地圖；地圖開著照樣可以走（Steve 2026-12-02）
// - 點館區裡的地方：地圖上沿步道畫路線、一個點跑過去（TRAVEL_SPEED），跑到就把角色放到那裡（不用真的走，省時間也省效能）
// - 點別的館區：地圖上跑完就淡出、換館區（整頁重新載入），角色在那個館區的目的地出現（交接資料 handoff.ts）
// - 走到館區範圍邊緣還往外推：外面是別的館區就換過去，不是就提示走不過去（不然像撞到看不見的牆）
import * as THREE from "three";
import type { ZooMap } from "../data/zooMap";
import { zoneRect } from "../data/zooMap";
import { pointInRing, type Rect, type Vec2 } from "../data/geom";
import { hashWith } from "../data/hashParams";
import { ZONE_NAMES } from "../data/zoneNames";
import type { ZoneWorld } from "../world/zoneScene";
import type { Input } from "../actors/input";
import { createBigMap, type MapState } from "../ui/bigMap";
import { fadeOut } from "../ui/fade";
import type { Hud } from "../ui/hud";
import { HUD_TEXT } from "../ui/hudText";
import { saveHandoff } from "./handoff";
import { buildGraph, route, routeLength, type PathGraph } from "./pathGraph";

const TRAVEL_SPEED = 120;  // 地圖上那個點跑多快（公尺／秒）
const TRAVEL_TIME = [0.8, 3] as const; // 最短、最長跑幾秒：太快看不出路線，太長等太久
const DOOR_IN = 2.5;       // 點熊貓館裡面（玻璃後的展場進不去）時停在門裡多深（公尺）
const MAP_REDRAW = 1 / 15; // 地圖開著時多久重畫一次（秒）：箭頭跟著玩家動
const EDGE = 1.0;          // 離館區範圍邊緣這麼近算走到邊緣（公尺）：玩家走不出範圍
const EDGE_PUSH = 0.5;     // 在邊緣往外推多久就換館區（秒）：只是擦過邊不算
const EDGE_LOOK = 25;      // 往前看多遠找下一個館區（公尺）
const EDGE_NEAR = 120;     // 前面沒有館區範圍時，離最近的館區範圍多近才換過去（公尺）
const EDGE_SAY = 6;        // 「走不過去」多久才再說一次（秒）

export interface NavFlow {
  readonly mapOpen: boolean;
  /** 地圖上的點正在跑（到了會把角色放過去） */
  readonly traveling: boolean;
  /** 每格：開關地圖、地圖上的路線動畫、到了放角色、走到館區邊緣換館區。moving：玩家這格有沒有在推方向 */
  update(dt: number, pos: THREE.Vector3, playerYaw: number, moving: boolean): void;
  /** 跟在大地圖上點這裡一樣（測試用） */
  travelTo(p: Vec2): void;
  /** 跟按大地圖的館區按鈕一樣（測試用） */
  travelZone(key: string): void;
  dispose(): void;
}

/** place：把玩家放到某點、面向 yaw；graph：這個館區的步道路網；mission、spots：大地圖上要標的任務目標、滑板挑戰起點 */
export function createNavFlow(map: ZooMap, zone: ZoneWorld, graph: PathGraph, input: Input, hud: Hud, place: (x: number, z: number, yaw: number) => void, mission: () => Vec2 | null, spots: () => Vec2[]): NavFlow {
  const r = zone.rect;
  let here: Vec2 = [0, 0], hereYaw = 0;
  let world: PathGraph | null = null; // 全園路網：第一次要用才建（全園步道幾千段）
  const worldGraph = (): PathGraph => (world ??= buildGraph(map.paths));
  let travel: { route: Vec2[]; len: number; t: number; dur: number; arrive: () => void } | null = null;
  let leaving = false, redraw = 0, push = 0, saidAt = -Infinity, clock = 0;

  const startTravel = (pts: Vec2[], arrive: () => void): void => {
    const len = routeLength(pts);
    travel = { route: pts, len, t: 0, dur: Math.min(TRAVEL_TIME[1], Math.max(TRAVEL_TIME[0], len / TRAVEL_SPEED)), arrive };
    hud.setGoal(pts[pts.length - 1]);
  };
  const travelTo = (p: Vec2): void => {
    const { points, goal } = planRoute(here, p);
    startTravel(points, () => {
      const n = points.length, a = points[Math.max(0, n - 2)];
      place(goal[0], goal[1], n > 1 ? Math.atan2(goal[0] - a[0], goal[1] - a[1]) : hereYaw);
      bigMap.close();
      hud.say(HUD_TEXT.guide, HUD_TEXT.map.arrived);
    });
  };
  const travelZone = (key: string): void => {
    const z = map.zones[key];
    if (!z) return;
    const g = worldGraph(), dest = nearestNode(g, z.c, zoneRect(z));
    const pts = route(g, here, dest) ?? [here, dest];
    const a = pts[Math.max(0, pts.length - 2)];
    startTravel(pts, () => switchZone(key, dest, Math.atan2(dest[0] - a[0], dest[1] - a[1])));
  };
  /** 換館區：存交接資料、淡出、改網址（main.ts 會整頁重新載入） */
  const switchZone = (key: string, at: Vec2, yaw: number): void => {
    if (leaving) return;
    leaving = true;
    saveHandoff({ zone: key, at, yaw });
    void fadeOut(HUD_TEXT.map.going.replace("{名}", ZONE_NAMES[key]?.name ?? key)).then(() => { location.hash = hashWith("zone", key); });
  };
  const bigMap = createBigMap(map, zone.key, (p) => inRect(p, r), travelTo, travelZone);
  hud.onMinimapTap(() => input.pressMap());
  const mapState = (): MapState => ({
    player: { x: here[0], z: here[1], yaw: hereYaw }, mission: mission(), spots: spots(),
    route: travel?.route ?? null, mover: travel ? pointAlong(travel.route, travel.len * (travel.t / travel.dur)) : null,
  });

  /** 地圖上的路線與到達點：館內外經過門口；點到建築或障礙物裡就停在最近的步道 */
  function planRoute(from: Vec2, to: Vec2): { points: Vec2[]; goal: Vec2 } {
    const ind = zone.indoor;
    if (ind && pointInRing(to, ind.outer)) {
      const c = ind.door.center, n = ind.door.inward, inside: Vec2 = [c[0] + n[0] * DOOR_IN, c[1] + n[1] * DOOR_IN];
      const goal = pointInRing(to, ind.hall) ? to : inside; // 展場在玻璃後面進不去，停在門裡
      return { points: [...(route(graph, from, c) ?? [from, c]), inside, goal], goal };
    }
    const blocked = zone.walls.solid.some((ring) => pointInRing(to, ring)) || zone.obstacles.some((o) => Math.hypot(o.x - to[0], o.z - to[1]) < o.r + 0.4);
    const pts = route(graph, from, to) ?? [from, to];
    if (!blocked) return { points: pts, goal: to };
    const near = pts.slice(0, -1); // 最後一點在建築裡：停在前一點（最近的步道）
    return { points: near, goal: near[near.length - 1] };
  }

  /** 走到館區邊緣還往前推：前面是別的館區就換過去 */
  function edgeCheck(dt: number, moving: boolean): void {
    const atEdge = here[0] < r.x0 + EDGE || here[0] > r.x1 - EDGE || here[1] < r.z0 + EDGE || here[1] > r.z1 - EDGE;
    push = atEdge && moving ? push + dt : 0;
    if (push < EDGE_PUSH) return;
    push = 0;
    const ahead: Vec2 = [here[0] + Math.sin(hereYaw) * EDGE_LOOK, here[1] + Math.cos(hereYaw) * EDGE_LOOK];
    if (inRect(ahead, r)) return; // 是沿著邊走，不是往外推
    const key = nextZone(map, zone.key, ahead);
    if (key) {
      const at = nearestNode(worldGraph(), ahead, zoneRect(map.zones[key]));
      switchZone(key, at, hereYaw);
    } else if (clock - saidAt > EDGE_SAY) {
      saidAt = clock;
      hud.say(HUD_TEXT.guide, HUD_TEXT.map.edge);
    }
  }

  return {
    get mapOpen() { return bigMap.isOpen; },
    get traveling() { return !!travel; },
    travelTo,
    travelZone,
    update(dt, pos, playerYaw, moving) {
      clock += dt;
      here = [pos.x, pos.z]; hereYaw = playerYaw;
      if (leaving) return;
      if (input.takeMap()) {
        if (bigMap.isOpen) { bigMap.close(); travel = null; hud.setGoal(null); } // 關地圖就不去了
        else { bigMap.open(mapState()); redraw = 0; }
      }
      if (travel) {
        travel.t += dt;
        if (travel.t >= travel.dur) { const go = travel.arrive; travel = null; hud.setGoal(null); go(); }
      }
      if (bigMap.isOpen && (redraw -= dt) <= 0) { redraw = MAP_REDRAW; bigMap.draw(mapState()); }
      if (!bigMap.isOpen && travel) { travel = null; hud.setGoal(null); } // 地圖被點外面、Esc 關掉也一樣
      edgeCheck(dt, moving);
    },
    dispose() { bigMap.dispose(); },
  };
}

/** 前面那一點是哪個館區：在誰的範圍裡；都不在就挑範圍最近、EDGE_NEAR 以內的 */
function nextZone(map: ZooMap, current: string, p: Vec2): string | null {
  let best: string | null = null, bestD = EDGE_NEAR;
  for (const key of map.zoneOrder) {
    const z = map.zones[key];
    if (!z || key === current) continue;
    const rr = zoneRect(z);
    const d = Math.hypot(Math.max(rr.x0 - p[0], 0, p[0] - rr.x1), Math.max(rr.z0 - p[1], 0, p[1] - rr.z1));
    if (d < bestD) { bestD = d; best = key; }
  }
  return best;
}

function inRect(p: Vec2, r: Rect): boolean {
  return p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.z0 && p[1] <= r.z1;
}

/** 路網上離 p 最近、而且在 area 範圍裡的節點（範圍裡沒有就不管範圍） */
function nearestNode(g: PathGraph, p: Vec2, area: Rect): Vec2 {
  let best: Vec2 | null = null, d = Infinity;
  for (const n of g.nodes) {
    if (!inRect(n, area)) continue;
    const e = Math.hypot(n[0] - p[0], n[1] - p[1]);
    if (e < d) { d = e; best = n; }
  }
  return best ?? p;
}

/** 沿折線走 s 公尺的位置 */
function pointAlong(pts: Vec2[], s: number): Vec2 {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l) return l > 0 ? [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l] : a;
    s -= l;
  }
  return pts[pts.length - 1];
}
