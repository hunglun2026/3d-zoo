// 程序樹：主幹往上長，沿途分出主枝、再分出細枝（每段是漸細的多邊形管），枝端與主枝上段長出一片片葉團卡片。
// 回傳兩個幾何：木頭（樹皮材質）、葉子（帶透明的葉團貼圖）。同一棵的幾何給 InstancedMesh 重複種很多棵。
// 葉片法線不用卡片本身的方向，而是「從樹冠中心往外」，整個樹冠的明暗才像一團圓圓的樹，不會一片一片閃。
// 灌木（generateShrub）用同一套葉團卡片，只是沒有枝幹、堆成貼地的半橢圓球。
import * as THREE from "three";
import { seededRandom } from "../data/random";

export interface TreeParams {
  seed: number;
  height: number;      // 樹高（公尺）
  trunkR: number;      // 樹幹底部半徑（公尺）
  crownStart: number;  // 樹冠從樹高的幾成開始（0～1）
  mainBranches: number;
  leafSize: number;    // 葉團卡片邊長（公尺）
  leafCards: number;   // 每根細枝末端的卡片數
}

export interface TreeGeometry { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry }

const TRUNK_RADIAL = 8; // 主幹截面邊數
const RADIAL = 6;      // 主枝的截面邊數
const SEGMENTS = 4;    // 主幹與主枝分幾節（可以彎）
const FLAT_CARD = 0.85;   // 卡片法線朝上超過這個值（約傾斜 32° 以內）算太平，要轉
const SHRUB_MIN_Y = 0.15; // 灌木最低的卡片中心高（公尺）：再低卡片會插進地面
const SHRUB_CORE = 0.55;  // 灌木內部實心球是外殼的幾倍大：藏在卡片後面，只從縫裡看得到
const CORE_UV = 0.28;     // 實心球用葉團圖中央多大一塊（貼圖座標）：±0.28 內不透明（淡出從 0.35 開始），範圍大葉子才細
const TWIG = { segments: 2, radial: 3 }; // 細枝很細又多、藏在葉子裡，三角形截面就看不出差別

class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): number {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** 一片葉團卡片：中心 c、隨機朝向、邊長約 size，法線從 center 往外（整團明暗才像一顆球） */
function addLeafCard(leaves: Builder, rand: () => number, c: THREE.Vector3, center: THREE.Vector3, size: number): void {
  const n = c.clone().sub(center).normalize();
  const a = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
  const b = new THREE.Vector3().crossVectors(a, new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5)).normalize();
  // 接近水平的卡片從側面看只剩一條細邊，像飛碟浮在樹冠上；轉成含垂直方向
  if (Math.abs(new THREE.Vector3().crossVectors(a, b).normalize().y) > FLAT_CARD) {
    b.set(0, 1, 0).addScaledVector(a, -a.y).normalize();
  }
  const s = size * (0.75 + rand() * 0.5) / 2;
  const i0 = leaves.pos.length / 3;
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    leaves.vert(c.clone().addScaledVector(a, (u * 2 - 1) * s).addScaledVector(b, (v * 2 - 1) * s), n, u, v);
  }
  leaves.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
}

export interface ShrubParams {
  seed: number;
  radius: number;   // 灌木半徑（公尺）
  height: number;   // 灌木高（公尺）
  leafSize: number; // 葉團卡片邊長（公尺）
  cards: number;    // 卡片數
}

/** 灌木：沒有看得到的枝幹，葉團卡片撒在「坐在地上的橢圓球」外殼；回傳葉子幾何 */
export function generateShrub(p: ShrubParams): THREE.BufferGeometry {
  const rand = seededRandom(p.seed);
  const leaves = new Builder();
  const ry = p.height / 2;
  const center = new THREE.Vector3(0, ry, 0);
  const d = new THREE.Vector3();
  for (let k = 0; k < p.cards; k++) {
    // 球面上均勻取方向，放在外殼 0.6～1 倍半徑處（外殼才是看得到的部分）；最低貼近地面，底部不浮空
    const y = rand() * 2 - 1, az = rand() * Math.PI * 2, rr = Math.sqrt(1 - y * y);
    d.set(Math.cos(az) * rr, y, Math.sin(az) * rr);
    const r = 0.6 + 0.4 * Math.sqrt(rand());
    const c = new THREE.Vector3(d.x * p.radius * r, Math.max(SHRUB_MIN_Y, ry + d.y * ry * r), d.z * p.radius * r);
    addLeafCard(leaves, rand, c, center, p.leafSize);
  }
  addShrubCore(leaves, center, p.radius * SHRUB_CORE, ry * SHRUB_CORE);
  return leaves.geometry();
}

/** 灌木內部的實心橢圓球：卡片之間的縫看進去是深色葉子，不會透出後面的草地與牆。
 *  貼圖座標只用葉團圖正中央一小塊（那裡全是葉子、不透明），跟卡片同一個材質、同一次繪製。 */
function addShrubCore(b: Builder, center: THREE.Vector3, rx: number, ry: number): void {
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const pos = ico.getAttribute("position");
  const base = b.pos.length / 3;
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const p = new THREE.Vector3(center.x + d.x * rx, Math.max(SHRUB_MIN_Y * 0.5, center.y + d.y * ry), center.z + d.z * rx);
    // 法線朝內：受光像灌木內部的陰影一樣暗，只當縫裡的深色底
    b.vert(p, d.clone().negate(), 0.5 + d.x * CORE_UV, 0.5 + d.z * CORE_UV);
    b.idx.push(base + i); // IcosahedronGeometry 本身沒有索引，三個一組就是一個三角形
  }
  ico.dispose();
}

export function generateTree(p: TreeParams): TreeGeometry {
  const rand = seededRandom(p.seed);
  const wood = new Builder(), leaves = new Builder();
  const crownCenter = new THREE.Vector3(0, p.height * (p.crownStart + 1) / 2, 0);
  const tmp = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();

  /** 一根枝條：從 start 沿 dir 長 len，半徑 r0→r1；回傳每節的位置與方向，給子枝與葉子用 */
  function branch(start: THREE.Vector3, dir: THREE.Vector3, len: number, r0: number, r1: number, bend: number, segs = SEGMENTS, radial = RADIAL): { pts: THREE.Vector3[]; dirs: THREE.Vector3[] } {
    const pts = [start.clone()], dirs = [dir.clone()];
    const d = dir.clone();
    for (let s = 1; s <= segs; s++) {
      d.x += (rand() - 0.5) * bend; d.z += (rand() - 0.5) * bend; d.y += bend * 0.15; d.normalize(); // 微彎、稍微往上找光
      pts.push(pts[s - 1].clone().addScaledVector(d, len / segs)); dirs.push(d.clone());
    }
    const base = wood.pos.length / 3;
    pts.forEach((c, s) => {
      const r = THREE.MathUtils.lerp(r0, r1, s / segs);
      side.set(1, 0, 0); if (Math.abs(dirs[s].x) > 0.9) side.set(0, 0, 1);
      side.crossVectors(dirs[s], side).normalize(); up.crossVectors(dirs[s], side).normalize();
      for (let k = 0; k <= radial; k++) {
        const a = (k / radial) * Math.PI * 2;
        tmp.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        wood.vert(c.clone().addScaledVector(tmp, r), tmp, k / radial * Math.max(1, r * 6), (s / segs) * len); // 樹皮 UV 約以公尺計
      }
    });
    for (let s = 0; s < segs; s++) for (let k = 0; k < radial; k++) {
      const a = base + s * (radial + 1) + k, b = a + radial + 1;
      wood.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { pts, dirs };
  }

  const leafCard = (c: THREE.Vector3): void => addLeafCard(leaves, rand, c, crownCenter, p.leafSize);

  // 主幹：直的，稍微晃一點
  // 主幹 8 邊：最粗、最靠近視線，六邊形接地時會看出尖角
  const trunk = branch(new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, 1, 0), p.height * 0.75, p.trunkR, p.trunkR * 0.45, 0.12, SEGMENTS, TRUNK_RADIAL);
  for (let i = 0; i < p.mainBranches; i++) {
    const t = p.crownStart + (1 - p.crownStart) * 0.75 * (i / p.mainBranches) + rand() * 0.05;
    const s = Math.min(SEGMENTS - 1, Math.floor(t * SEGMENTS)), f = t * SEGMENTS - s;
    const start = trunk.pts[s].clone().lerp(trunk.pts[s + 1], f);
    const az = i * 2.4 + rand() * 0.6, tilt = 0.6 + rand() * 0.5; // 黃金角分布，不會全擠在同一邊
    const dir = new THREE.Vector3(Math.cos(az) * Math.sin(tilt), Math.cos(tilt), Math.sin(az) * Math.sin(tilt)).normalize();
    const len = p.height * (0.32 + rand() * 0.12) * (1 - t * 0.4);
    const main = branch(start, dir, len, p.trunkR * 0.4, p.trunkR * 0.1, 0.35);
    for (let j = 1; j <= SEGMENTS; j++) {
      // 細枝與葉團：主枝後半段每節一根細枝，細枝末端放一叢卡片
      if (j < 2) continue;
      const az2 = rand() * Math.PI * 2;
      const d2 = main.dirs[j].clone().add(new THREE.Vector3(Math.cos(az2), 0.4, Math.sin(az2)).multiplyScalar(0.8)).normalize();
      const twig = branch(main.pts[j], d2, len * 0.35, p.trunkR * 0.1, p.trunkR * 0.03, 0.5, TWIG.segments, TWIG.radial);
      const tip = twig.pts[TWIG.segments];
      for (let k = 0; k < p.leafCards; k++) {
        leafCard(tip.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.4, rand() - 0.5).multiplyScalar(p.leafSize * 1.2)));
      }
    }
  }
  // 樹頂一叢：往下收到樹冠裡（原本整叢在主幹頂上方，側看像一片浮在空中的圓盤）
  for (let k = 0; k < p.leafCards * 2; k++) {
    leafCard(trunk.pts[SEGMENTS].clone().add(new THREE.Vector3(rand() - 0.5, rand() * 0.6 - 0.45, rand() - 0.5).multiplyScalar(p.leafSize * 1.3)));
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}
