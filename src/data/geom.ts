// 純幾何小工具（只算數字，不碰 three）：矩形、多邊形方向、外擴、點到線距離、點在多邊形內。
// 座標一律是地圖的 x（東）與 z（南），單位公尺。

export type Vec2 = [number, number];
export interface Rect { x0: number; z0: number; x1: number; z1: number }

export function bboxOf(pts: Vec2[]): Rect {
  const r: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const [x, z] of pts) { r.x0 = Math.min(r.x0, x); r.z0 = Math.min(r.z0, z); r.x1 = Math.max(r.x1, x); r.z1 = Math.max(r.z1, z); }
  return r;
}

export function expandRect(r: Rect, m: number): Rect {
  return { x0: r.x0 - m, z0: r.z0 - m, x1: r.x1 + m, z1: r.z1 + m };
}

export function rectCenter(r: Rect): Vec2 {
  return [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
}

/** 兩個矩形有沒有重疊（用來挑出範圍內的建築與步道） */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0;
}

/** 有號面積：把 z 當成平面數學的 y 來算，正值＝逆時針 */
export function signedArea(pts: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
    s += x1 * z2 - x2 * z1;
  }
  return s / 2;
}

/** 去掉頭尾重複點，並統一成逆時針；之後外擴與牆面朝向都以這個方向為準 */
export function normalizeRing(pts: Vec2[]): Vec2[] {
  const ring = pts.slice();
  const [fx, fz] = ring[0], [lx, lz] = ring[ring.length - 1];
  if (ring.length > 1 && fx === lx && fz === lz) ring.pop();
  return signedArea(ring) < 0 ? ring.reverse() : ring;
}

/** 逆時針多邊形邊 a→b 的朝外法線（z 當 y 時，朝外是 (dz, -dx)） */
export function outwardNormal(a: Vec2, b: Vec2): Vec2 {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  return [dz / l, -dx / l];
}

/** 點到線段 a→b 的距離 */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

/** 點到折線的最短距離 */
export function distToPolyline(p: Vec2, line: Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, distToSegment(p, line[i], line[i + 1]));
  return d;
}

/** 沿折線走 s 公尺的位置（超過終點就停在終點） */
export function pointAlong(pts: Vec2[], s: number): Vec2 {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l) return l > 0 ? [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l] : a;
    s -= l;
  }
  return pts[pts.length - 1];
}

/** 逐段走一條折線：每段給起點 a、單位方向 d、長度 len（長度近 0 的段跳過）；closed 時最後一點接回第一點 */
export function forEachSegment(pts: Vec2[], closed: boolean, cb: (a: Vec2, d: Vec2, len: number) => void): void {
  const segs = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-3) continue;
    cb(a, [(b[0] - a[0]) / len, (b[1] - a[1]) / len], len);
  }
}

/** 點在不在多邊形裡（射線法，方向不拘） */
export function pointInRing(p: Vec2, ring: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 把逆時針多邊形往外推 d 公尺（負值往內）；尖角的延伸長度限制在 3 倍，避免刺出去 */
export function offsetRing(ring: Vec2[], d: number): Vec2[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = outwardNormal(ring[(i - 1 + n) % n], p), b = outwardNormal(p, ring[(i + 1) % n]);
    let mx = a[0] + b[0], mz = a[1] + b[1];
    const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = Math.min(3, 1 / Math.max(0.2, mx * a[0] + mz * a[1]));
    return [p[0] + mx * d * k, p[1] + mz * d * k] as Vec2;
  });
}

/** 多邊形被直線切開，留下 (q - p)·n ≤ 0 那一側（Sutherland–Hodgman；凹多邊形切完可能有沿切線的零寬連接，畫地板不受影響） */
export function clipRingHalfPlane(ring: Vec2[], p: Vec2, n: Vec2): Vec2[] {
  const side = (q: Vec2): number => (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1];
  const out: Vec2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], sa = side(a), sb = side(b);
    if (sa <= 0) out.push(a);
    if ((sa < 0 && sb > 0) || (sa > 0 && sb < 0)) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** 一條直線（過 p、方向 d）落在多邊形裡面的幾段（凹多邊形可能不只一段），由 d 方向排好 */
export function lineInsideRing(ring: Vec2[], p: Vec2, d: Vec2): [Vec2, Vec2][] {
  const ts: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ez = b[1] - a[1], den = d[0] * ez - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const ax = a[0] - p[0], az = a[1] - p[1];
    const t = (ax * ez - az * ex) / den, u = (ax * d[1] - az * d[0]) / den;
    if (u >= 0 && u < 1) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const at = (t: number): Vec2 => [p[0] + d[0] * t, p[1] + d[1] * t];
  const out: [Vec2, Vec2][] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) if (ts[i + 1] - ts[i] > 1e-3) out.push([at(ts[i]), at(ts[i + 1])]);
  return out;
}
