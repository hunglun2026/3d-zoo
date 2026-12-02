// 步道路網與找路（純計算，不碰 three）：步道折線的每個點是一個節點，相鄰點相連，
// 不同步道相接的點（距離 SNAP 以內）合成同一個節點。找路＝起點、終點各投影到最近的步道段，再用 A* 走節點。
import type { Vec2 } from "../data/geom";

const SNAP = 0.8; // 兩個步道點離這麼近就當成同一個路口（公尺）：OSM 的步道交會點座標偶爾差幾十公分
const T_JOIN = 3;  // 步道端點離別條步道中段這麼近，就在那裡插一個路口接起來（公尺）：丁字路口的端點常常不在另一條路的頂點上

export interface PathGraph {
  nodes: Vec2[];
  adj: number[][]; // 每個節點相連的節點
}

/** 步道 → 路網 */
export function buildGraph(paths: { p: Vec2[] }[]): PathGraph {
  const nodes: Vec2[] = [], adj: number[][] = [];
  const cell = new Map<string, number[]>(); // 格子 → 節點編號，找附近的點不用全部比
  const key = (x: number, z: number): string => `${Math.floor(x / SNAP)},${Math.floor(z / SNAP)}`;
  const nodeAt = (p: Vec2): number => {
    const cx = Math.floor(p[0] / SNAP), cz = Math.floor(p[1] / SNAP);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const n of cell.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(nodes[n][0] - p[0], nodes[n][1] - p[1]) < SNAP) return n;
    }
    nodes.push(p); adj.push([]);
    const k = key(p[0], p[1]);
    cell.set(k, [...(cell.get(k) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  for (const path of paths) {
    let prev = -1;
    for (const p of path.p) {
      const n = nodeAt(p);
      if (prev >= 0 && prev !== n && !adj[prev].includes(n)) { adj[prev].push(n); adj[n].push(prev); }
      prev = n;
    }
  }
  splitCrossings(nodes, adj);
  joinTees(nodes, adj);
  return { nodes, adj };
}

/** 十字交叉：兩條路段交叉但交叉點不是頂點，就在交叉點插一個節點，兩段都切開接上。
 *  路段先依外框分進 CROSS_CELL 公尺的格子，只比同一格的（全園幾千段，兩兩全比太慢） */
const CROSS_CELL = 25;
function splitCrossings(nodes: Vec2[], adj: number[][]): void {
  const edges = adj.flatMap((ns, a) => ns.filter((b) => b > a).map((b): [number, number] => [a, b]));
  const grid = new Map<string, number[]>();
  edges.forEach(([a, b], i) => {
    const A = nodes[a], B = nodes[b];
    for (let x = Math.floor(Math.min(A[0], B[0]) / CROSS_CELL); x <= Math.floor(Math.max(A[0], B[0]) / CROSS_CELL); x++) {
      for (let z = Math.floor(Math.min(A[1], B[1]) / CROSS_CELL); z <= Math.floor(Math.max(A[1], B[1]) / CROSS_CELL); z++) {
        const k = `${x},${z}`;
        grid.set(k, [...(grid.get(k) ?? []), i]);
      }
    }
  });
  const cuts: { t: number; n: number }[][] = edges.map(() => []);
  const done = new Set<string>();
  for (const list of grid.values()) {
    for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
      const i = Math.min(list[p], list[q]), j = Math.max(list[p], list[q]), key = `${i},${j}`;
      if (done.has(key)) continue;
      done.add(key);
      const [a, b] = edges[i], [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      const hit = crossPoint(nodes[a], nodes[b], nodes[c], nodes[d]);
      if (!hit) continue;
      const n = nodes.length;
      nodes.push(hit.at); adj.push([]);
      cuts[i].push({ t: hit.t, n }); cuts[j].push({ t: hit.u, n });
    }
  }
  // 有交叉的路段：拿掉原本的直連，改成 起點 → 各交叉點（照順序）→ 終點
  edges.forEach(([a, b], i) => {
    if (!cuts[i].length) return;
    adj[a] = adj[a].filter((x) => x !== b);
    adj[b] = adj[b].filter((x) => x !== a);
    const chain = [a, ...cuts[i].sort((x, y) => x.t - y.t).map((c) => c.n), b];
    for (let k = 1; k < chain.length; k++) { adj[chain[k - 1]].push(chain[k]); adj[chain[k]].push(chain[k - 1]); }
  });
}

/** 兩線段 ab、cd 在中間交叉（不含端點附近）就回傳交點與在兩段上的位置（0～1） */
function crossPoint(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { at: Vec2; t: number; u: number } | null {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  const m = 0.02; // 太靠端點的不算（那是相接，SNAP 與 joinTees 會處理）
  return t > m && t < 1 - m && u > m && u < 1 - m ? { at: [a[0] + rx * t, a[1] + rz * t], t, u } : null;
}

/** 丁字路口：只接一條路的端點，離別的路段 T_JOIN 以內就在路段上插一個節點、把端點接過去 */
function joinTees(nodes: Vec2[], adj: number[][]): void {
  const ends = adj.map((ns, i) => (ns.length === 1 ? i : -1)).filter((i) => i >= 0);
  for (const e of ends) {
    const p = nodes[e];
    let best: { a: number; b: number; at: Vec2; d: number } | null = null;
    adj.forEach((ns, a) => {
      for (const b of ns) {
        if (b < a || a === e || b === e || adj[e].includes(a) || adj[e].includes(b)) continue;
        const A = nodes[a], B = nodes[b], dx = B[0] - A[0], dz = B[1] - A[1], l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dz) / l2)) : 0;
        const at: Vec2 = [A[0] + dx * t, A[1] + dz * t], d = Math.hypot(p[0] - at[0], p[1] - at[1]);
        if (d < T_JOIN && (!best || d < best.d)) best = { a, b, at, d };
      }
    });
    if (!best) continue;
    const { a, b, at } = best, n = nodes.length;
    nodes.push(at); adj.push([a, b, e]);
    adj[a] = adj[a].map((x) => (x === b ? n : x));
    adj[b] = adj[b].map((x) => (x === a ? n : x));
    adj[e].push(n);
  }
}

/** 點投影到路網上最近的那一段：回傳投影點與那一段的兩個端點 */
function nearestEdge(g: PathGraph, p: Vec2): { at: Vec2; a: number; b: number; d: number } | null {
  let best: { at: Vec2; a: number; b: number; d: number } | null = null;
  g.adj.forEach((ns, a) => {
    for (const b of ns) {
      if (b < a) continue;
      const A = g.nodes[a], B = g.nodes[b], dx = B[0] - A[0], dz = B[1] - A[1], l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dz) / l2)) : 0;
      const at: Vec2 = [A[0] + dx * t, A[1] + dz * t], d = Math.hypot(p[0] - at[0], p[1] - at[1]);
      if (!best || d < best.d) best = { at, a, b, d };
    }
  });
  return best;
}

/**
 * 從 from 走到 to 的路線（含頭尾）：先走到最近的步道，沿路網 A* 最短路，再走到 to。
 * 兩邊不相連（目標在分開的一小段步道上）就走到相連的路網裡離目標最近的點，再直線過去；路網是空的回 null
 */
export function route(g: PathGraph, from: Vec2, to: Vec2): Vec2[] | null {
  const s = nearestEdge(g, from), e = nearestEdge(g, to);
  if (!s || !e) return null;
  if (s.a === e.a && s.b === e.b) return [from, s.at, e.at, to]; // 同一段路
  const dist = (i: number, j: number): number => Math.hypot(g.nodes[i][0] - g.nodes[j][0], g.nodes[i][1] - g.nodes[j][1]);
  const h = (i: number): number => Math.hypot(g.nodes[i][0] - e.at[0], g.nodes[i][1] - e.at[1]);
  const cost = new Map<number, number>(), came = new Map<number, number>(), open = new Set<number>();
  const startCost = (n: number): number => Math.hypot(g.nodes[n][0] - s.at[0], g.nodes[n][1] - s.at[1]);
  for (const n of [s.a, s.b]) { cost.set(n, startCost(n)); open.add(n); }
  const goals = new Set([e.a, e.b]);
  while (open.size) {
    let cur = -1, bestF = Infinity;
    for (const n of open) { const f = (cost.get(n) ?? Infinity) + h(n); if (f < bestF) { bestF = f; cur = n; } }
    if (goals.has(cur)) {
      const nodes: Vec2[] = [];
      for (let n: number | undefined = cur; n !== undefined; n = came.get(n)) nodes.unshift(g.nodes[n]);
      return [from, s.at, ...nodes, e.at, to];
    }
    open.delete(cur);
    for (const nb of g.adj[cur]) {
      const c = (cost.get(cur) ?? Infinity) + dist(cur, nb);
      if (c < (cost.get(nb) ?? Infinity)) { cost.set(nb, c); came.set(nb, cur); open.add(nb); }
    }
  }
  // 走不到：cost 裡是所有走得到的節點，挑離目標最近的
  let near = -1;
  for (const n of cost.keys()) if (near < 0 || h(n) < h(near)) near = n;
  const nodes: Vec2[] = [];
  for (let n: number | undefined = near; n !== undefined && n >= 0; n = came.get(n)) nodes.unshift(g.nodes[n]);
  return [from, s.at, ...nodes, to];
}

/** 路線總長（公尺） */
export function routeLength(r: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < r.length; i++) s += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
  return s;
}
