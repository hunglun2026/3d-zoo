// 草叢：沿著草地跟步道、建築鋪面的交界種一撮撮草葉，把貼圖交界那條硬直線打散；樹根旁也種幾撮。
// 草葉用程式做（每片一個細長三角形，根部深、葉尖亮，顏色取自草皮貼圖），不用貼圖。
// 法線全部朝上：受光跟地面草皮一樣，草叢才融進草地，不會一撮撮發亮。草叢小，不投影。
import * as THREE from "three";
import { distToPolyline, forEachSegment, pointInRing, type Rect, type Vec2 } from "../data/geom";
import { fillInstances } from "./instances";
import { hash01, seededRandom } from "../data/random";
import type { HeightFn } from "./elevation";

const EDGE_GAP = 0.45;    // 沿交界每隔多少公尺一撮（公尺）：要密到連成一條毛邊，交界的直線才會被打散
const EDGE_SKIP = 0.15;   // 每個位置不種的機率
const EDGE_IN = [0.0, 0.4] as const; // 草叢中心在交界往草地內多遠（公尺，隨機範圍）
const TREE_TUFTS = 6;     // 每棵樹根旁幾撮
const BLADES = 28;        // 每撮幾片草葉
const BLADE_H = [0.12, 0.32] as const; // 草葉高（公尺）：比修剪的草皮高一點才看得出來
const BLADE_W = 0.028;    // 草葉根部寬（公尺）：再寬近看像龍舌蘭
const SPREAD = 0.24;      // 一撮的半徑（公尺）
// 顏色：草皮貼圖最暗 10% 約 (47,82,3)、平均 (107,143,48)、最亮 10% (163,198,101)。
// 根部取平均（草叢跟草皮接得上），葉尖取亮
const ROOT = new THREE.Color().setRGB(100 / 255, 136 / 255, 44 / 255, THREE.SRGBColorSpace);
const TIP = new THREE.Color().setRGB(160 / 255, 192 / 255, 92 / 255, THREE.SRGBColorSpace);

export interface TuftSpot { x: number; z: number; yaw: number; scale: number }

/** paths：步道；aprons：建築鋪面外框（逆時針）；trees：樹的位置 */
export function placeGrass(area: Rect, paths: { w: number; p: Vec2[] }[], aprons: Vec2[][], trees: { x: number; z: number }[], seedKey: string): TuftSpot[] {
  const spots: TuftSpot[] = [];
  let n = 0;
  const onLawn = (p: Vec2): boolean =>
    p[0] > area.x0 && p[0] < area.x1 && p[1] > area.z0 && p[1] < area.z1 &&
    !paths.some((path) => distToPolyline(p, path.p) < path.w / 2) && !aprons.some((r) => pointInRing(p, r));
  const add = (p: Vec2): void => {
    n++;
    if (!onLawn(p)) return;
    spots.push({ x: p[0], z: p[1], yaw: hash01(seedKey, n * 2) * Math.PI * 2, scale: 0.7 + hash01(seedKey, n * 2 + 1) * 0.6 });
  };
  /** 沿一條折線兩側、往外 EDGE_IN 撒草叢；落在步道或鋪面上的由 onLawn 濾掉（外框的內側就是這樣濾掉的） */
  const alongLine = (pts: Vec2[], halfW: number, closed: boolean): void => {
    forEachSegment(pts, closed, ([ax, az], [dx, dz], len) => {
      for (let s = hash01(seedKey, n + 1e5) * EDGE_GAP; s < len; s += EDGE_GAP) {
        for (const side of [1, -1]) {
          n++;
          if (hash01(seedKey, n + 2e5) < EDGE_SKIP) continue;
          const off = halfW + EDGE_IN[0] + hash01(seedKey, n + 3e5) * (EDGE_IN[1] - EDGE_IN[0]);
          add([ax + dx * s - dz * off * side, az + dz * s + dx * off * side]);
        }
      }
    });
  };
  for (const path of paths) alongLine(path.p, path.w / 2, false);
  for (const ring of aprons) alongLine(ring, 0, true);
  for (const t of trees) {
    for (let k = 0; k < TREE_TUFTS; k++) {
      const a = hash01(seedKey, n + 4e5) * Math.PI * 2, r = 0.35 + hash01(seedKey, n + 5e5) * 0.5;
      add([t.x + Math.cos(a) * r, t.z + Math.sin(a) * r]);
    }
  }
  return spots;
}

/** 一撮草：BLADES 片細長三角形，從根部往外微微傾斜 */
function tuftGeometry(): THREE.BufferGeometry {
  const rand = seededRandom(4242);
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  for (let i = 0; i < BLADES; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * SPREAD;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const h = BLADE_H[0] + rand() * (BLADE_H[1] - BLADE_H[0]);
    const lean = 0.3 + rand() * 0.5, la = a + (rand() - 0.5); // 往外傾，方向帶一點亂；直挺挺的像劍
    const tx = bx + Math.cos(la) * h * lean, tz = bz + Math.sin(la) * h * lean;
    const w = BLADE_W * (0.7 + rand() * 0.6), fa = rand() * Math.PI; // 葉面朝向隨機
    const wx = Math.cos(fa) * w / 2, wz = Math.sin(fa) * w / 2;
    pos.push(bx - wx, 0, bz - wz, bx + wx, 0, bz + wz, tx, h, tz);
    const tip = TIP.clone().multiplyScalar(0.85 + rand() * 0.3);
    col.push(ROOT.r, ROOT.g, ROOT.b, ROOT.r, ROOT.g, ROOT.b, tip.r, tip.g, tip.b);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function grassMaterial(): THREE.MeshStandardMaterial {
  // 粗糙、環境反射低：跟葉子一樣，避免反射天空變灰白
  return new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.35 });
}

export function createGrass(spots: TuftSpot[], heightAt: HeightFn, material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(tuftGeometry(), material, spots.length);
  mesh.name = "grass";
  // 高度另外乘一個 0.8～1.2 的變化（黃金比例序列，不用亂數也不會規律）
  fillInstances(mesh, spots, heightAt, -0.02, (t, i) => [t.scale, t.scale * (0.8 + 0.4 * ((i * 0.618) % 1)), t.scale]);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
