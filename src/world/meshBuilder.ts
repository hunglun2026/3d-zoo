// 累積三角形再一次變成一個 BufferGeometry：很多物件共用同一材質時合成一個網格，繪製次數少。
// 法線自己給（牆朝外、頂面朝上），不靠 computeVertexNormals 去平均，轉角才會是銳利的邊。
// 兩組 UV：uv（第 0 組）給顏色貼圖，uv1（第 1 組）一律是公尺，給材質細節（灰泥凹凸）。
// ring／cap 兩組相同；panel 的 uv 是立面圖集的某一格、uv1 仍是公尺。
// 另有 lit 屬性（每個頂點一個數字）：牆板夜晚窗戶亮多少（0＝不亮），整片牆板一樣，窗戶才不會亮一半；ring／cap 都是 0。
// color 屬性（頂點色）：box 用（室內家具一個材質畫好幾種顏色），其他都是白色；材質沒開 vertexColors 就不影響。
import * as THREE from "three";
import { ShapeUtils } from "three";
import type { Vec2 } from "../data/geom";
import { outwardNormal } from "../data/geom";

export type UVRect = [number, number, number, number]; // u0, v0, u1, v1
/** 牆上的缺口（門洞）：第 edge 面牆、沿牆 s0～s1 公尺、top 以下不蓋 */
export interface WallGap { edge: number; s0: number; s1: number; top: number }

export class MeshBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private uv1: number[] = [];
  private lit: number[] = [];
  private col: number[] = [];
  private tint: [number, number, number] = [1, 1, 1];

  private vert(x: number, y: number, z: number, n: THREE.Vector3Like, u: number, v: number, u1 = u, v1 = v, lit = 0): void {
    this.pos.push(x, y, z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.uv1.push(u1, v1); this.lit.push(lit); this.col.push(...this.tint);
  }

  /**
   * 一片朝外的牆板：從 a 往 b 方向的牆上，沿牆 s0～s1 公尺、高度 y0～y1，貼上圖集的 cell 那一格。
   * sBase：這面牆在整圈外框的起點累計公尺（uv1 用，灰泥紋理跨牆板才連續）。lit：夜晚這格窗戶亮多少（0～1）。
   */
  panel(a: Vec2, b: Vec2, s0: number, s1: number, y0: number, y1: number, cell: UVRect, sBase: number, lit = 0): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    const [nx, nz] = outwardNormal(a, b), n = { x: nx, y: 0, z: nz };
    const p0 = [a[0] + dx * s0, a[1] + dz * s0], p1 = [a[0] + dx * s1, a[1] + dz * s1];
    const [u0, v0, u1, v1] = cell, m0 = sBase + s0, m1 = sBase + s1;
    this.vert(p0[0], y0, p0[1], n, u0, v0, m0, y0, lit); this.vert(p0[0], y1, p0[1], n, u0, v1, m0, y1, lit); this.vert(p1[0], y1, p1[1], n, u1, v1, m1, y1, lit);
    this.vert(p0[0], y0, p0[1], n, u0, v0, m0, y0, lit); this.vert(p1[0], y1, p1[1], n, u1, v1, m1, y1, lit); this.vert(p1[0], y0, p1[1], n, u1, v0, m1, y0, lit);
  }

  /** 一面牆 a→b、高 y0～y1，法線朝 a→b 的右手邊（逆時針外框的外面）；u：這面牆起點的累計公尺 */
  wall(a: Vec2, b: Vec2, y0: number, y1: number, u = 0): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, nz] = outwardNormal(a, b), n = { x: nx, y: 0, z: nz };
    // (a下, a上, b上)、(a下, b上, b下)：這個順序法線朝外
    this.vert(a[0], y0, a[1], n, u, y0); this.vert(a[0], y1, a[1], n, u, y1); this.vert(b[0], y1, b[1], n, u + len, y1);
    this.vert(a[0], y0, a[1], n, u, y0); this.vert(b[0], y1, b[1], n, u + len, y1); this.vert(b[0], y0, b[1], n, u + len, y0);
  }

  /**
   * 沿逆時針外框立起一圈牆，y0～y1；UV：u＝沿牆累計公尺、v＝高度公尺。
   * gap：第 edge 面牆沿牆 s0～s1 那段只蓋 top 以上（門洞）
   */
  ring(ring: Vec2[], y0: number, y1: number, gap?: WallGap): void {
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (gap && gap.edge === i) {
        const at = (s: number): Vec2 => [a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len];
        const g0 = at(gap.s0), g1 = at(gap.s1);
        this.wall(a, g0, y0, y1, u);
        if (gap.top < y1) this.wall(g0, g1, Math.max(y0, gap.top), y1, u + gap.s0);
        this.wall(g1, b, y0, y1, u + gap.s1);
      } else this.wall(a, b, y0, y1, u);
      u += len;
    }
  }

  /** 在高度 y 蓋一片朝上的平頂（可凹多邊形，用耳切法切三角形）；UV＝世界公尺 (x, -z)。down：朝下（天花板） */
  cap(ring: Vec2[], y: number, down = false): void {
    const up = { x: 0, y: down ? -1 : 1, z: 0 };
    const tris = ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const t of tris) {
      let [a, b, c] = t.map((k) => ring[k]);
      // 三角形要從上往下看是逆時針（法線朝上）；不是就對調
      if (((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0) !== down) [b, c] = [c, b];
      for (const p of [a, b, c]) this.vert(p[0], y, p[1], up, p[0], -p[1]);
    }
  }

  /** 之後加的頂點用這個顏色（sRGB 十六進位，box 用） */
  color(hex: string): void {
    const c = new THREE.Color(hex);
    this.tint = [c.r, c.g, c.b];
  }

  /** 一個方塊：底面中心 (x, y, z)、寬 w（沿 yaw 的右手方向）、高 h、深 d（沿 yaw 正面方向），顏色用 color() 設的 */
  box(x: number, y: number, z: number, w: number, h: number, d: number, yaw: number): void {
    const g = new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y + h / 2, z).toNonIndexed();
    const p = g.getAttribute("position"), n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      this.vert(p.getX(i), p.getY(i), p.getZ(i), { x: n.getX(i), y: n.getY(i), z: n.getZ(i) }, p.getX(i), p.getY(i));
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("uv1", new THREE.Float32BufferAttribute(this.uv1, 2));
    g.setAttribute("lit", new THREE.Float32BufferAttribute(this.lit, 1));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}
