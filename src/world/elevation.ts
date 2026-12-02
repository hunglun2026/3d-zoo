// 高程：資料是約 40 公尺一點的粗格，先模糊兩次去掉階梯感，再用三次內插（Catmull-Rom）算任一點的高度。
// 高度乘 HSCALE 縮小起伏：真實坡度照搬會太陡、不好走，但仍看得出山坡。
import type { Elevation } from "../data/zooMap";

const HSCALE = 0.55;

const catmullRom = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

function blur(v: Float32Array, nx: number, ny: number): Float32Array {
  const out = new Float32Array(v.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let s = 0, c = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const w = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1;
      s += v[jj * nx + ii] * w; c += w;
    }
    out[j * nx + i] = s / c;
  }
  return out;
}

export type HeightFn = (x: number, z: number) => number;

export function createElevation(E: Elevation): HeightFn {
  const v = blur(blur(Float32Array.from(E.v), E.nx, E.ny), E.nx, E.ny);
  const at = (i: number, j: number): number =>
    v[Math.max(0, Math.min(E.ny - 1, j)) * E.nx + Math.max(0, Math.min(E.nx - 1, i))];
  return (x, z) => {
    const u = ((x - E.x0) / (E.x1 - E.x0)) * (E.nx - 1), w = ((z - E.z0) / (E.z1 - E.z0)) * (E.ny - 1);
    const i = Math.floor(u), j = Math.floor(w), fu = u - i, fw = w - j;
    const row = (jj: number): number => catmullRom(at(i - 1, jj), at(i, jj), at(i + 1, jj), at(i + 2, jj), fu);
    return catmullRom(row(j - 1), row(j), row(j + 1), row(j + 2), fw) * HSCALE;
  };
}
