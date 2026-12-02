// 遊客：沿真實步道走，走到路的盡頭就轉到相連的另一條路（沒有相連就回頭），走出館區範圍也回頭；
// 偶爾停下來站著看、點頭、講電話、揮手或跳舞。有幾個坐在長椅上。位置是「第幾條路、走了幾公尺」，每格往前推；人物本身在 kids.ts。
import * as THREE from "three";
import type { Seat } from "./actions"; // h：椅面高（公尺）
import type { Rect, Vec2 } from "../data/geom";
import { seededRandom } from "../data/random";
import type { HeightFn } from "../world/elevation";
import { toDetailLayer } from "../render/layers";
import { CLIP_SPEED, makeKid, type KidKit, type Look, type Person } from "./kids";
import { PLAYER_KIDS } from "./characters";
import { BASE_COLORS, canDress } from "./outfits";

const WALK_SPEED = [1.0, 1.35] as const; // 走路速度（公尺／秒）：逛動物園比上班走得慢
const STOP_RATE = 0.04;     // 每秒停下來的機率
const STOP_TIME = [3, 9] as const; // 停多久（秒）
// 停下來時做什麼：照權重抽（小人沒有的動作跳過）；大多站著看，少數揮手、跳舞，畫面才熱鬧又不吵
const STOP_ACTS: readonly [string, number][] = [["idle", 5], ["nod", 1], ["phone", 1], ["foldArms", 1], ["wave", 1], ["dance1", 0.5], ["dance2", 0.5], ["dance3", 0.5]];
const JOIN = 1.5;           // 路的盡頭離另一條路的節點多近就算相連（公尺）
const SIDE = [0.15, 0.45] as const; // 離路中心幾成路寬（靠右走：往前看的右手邊），不會全擠在中線上
const SMOOTH = 6;           // 顯示位置與朝向跟上目標的速度（每秒）：換路、回頭時不會一格跳過去
const SPAWN_TRIES = 50;     // 找館區範圍內出生點最多試幾次
const SIT_SHARE = 0.25;     // 遊客裡有幾成坐在長椅上
const SEAT_BACK = 0.05;     // 屁股落在長椅中心往椅背退多少（公尺）
const YIELD_DIST = 1.0;     // 玩家在前面多近就停下來讓（公尺）：不然遊客會直接穿過玩家
const YIELD_STOP = 0.8;     // 讓一次停多久（秒）
const MIX = { head: 0.5, shirt: 0.5, pants: 0.35 }; // 小朋友遊客換頭、換上衣、換褲子顏色的機率：同款的人不會滿場都一樣

type Path = { w: number; p: Vec2[] };

interface Walker {
  person: Person;
  path: number; s: number; dir: 1 | -1; side: number; speed: number;
  stop: number;                // 還要停幾秒（0＝在走）
  pos: THREE.Vector2; yaw: number; // 顯示用的位置與朝向（慢慢跟上目標）
}

/** 步道網：每條路的累積長度、「走了幾公尺 → 在哪裡」、路的盡頭接哪條路 */
class PathNet {
  readonly cums: number[][];
  constructor(readonly paths: Path[], private rand: () => number) {
    this.cums = paths.map((q) => {
      const out = [0];
      for (let i = 1; i < q.p.length; i++) out.push(out[i - 1] + Math.hypot(q.p[i][0] - q.p[i - 1][0], q.p[i][1] - q.p[i - 1][1]));
      return out;
    });
  }
  len(i: number): number { const c = this.cums[i]; return c[c.length - 1]; }
  pointAt(i: number, s: number): { x: number; z: number; dx: number; dz: number } {
    const p = this.paths[i].p, cum = this.cums[i];
    let k = 1;
    while (k < cum.length - 1 && cum[k] < s) k++;
    const seg = cum[k] - cum[k - 1] || 1, t = THREE.MathUtils.clamp((s - cum[k - 1]) / seg, 0, 1);
    const [ax, az] = p[k - 1], [bx, bz] = p[k];
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / seg, dz: (bz - az) / seg };
  }
  /** 隨機一個在 area 裡的位置（依路長加權） */
  spawn(area: Rect): { path: number; s: number } | null {
    const total = this.paths.reduce((a, _, i) => a + this.len(i), 0);
    for (let k = 0; k < SPAWN_TRIES && total > 0; k++) {
      let r = this.rand() * total, i = 0;
      while (i < this.paths.length - 1 && r > this.len(i)) { r -= this.len(i); i++; }
      const p = this.pointAt(i, r);
      if (inRect(area, p.x, p.z)) return { path: i, s: r };
    }
    return null;
  }
  /** 走到路的盡頭：找相連的路接著走，沒有就回頭 */
  turnAtEnd(w: Walker): void {
    const p = this.paths[w.path].p, end = w.dir > 0 ? p[p.length - 1] : p[0];
    const options: { path: number; s: number; dir: 1 | -1 }[] = [];
    this.paths.forEach((q, k) => {
      if (k === w.path) return;
      q.p.forEach((v, j) => {
        if (Math.hypot(v[0] - end[0], v[1] - end[1]) > JOIN) return;
        if (j < q.p.length - 1) options.push({ path: k, s: this.cums[k][j], dir: 1 });
        if (j > 0) options.push({ path: k, s: this.cums[k][j], dir: -1 });
      });
    });
    if (options.length) Object.assign(w, options[Math.floor(this.rand() * options.length)]);
    else w.dir = w.dir > 0 ? -1 : 1;
  }
}

const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** 往目標角度轉，走最短的方向 */
function turnToward(from: number, to: number, k: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * k;
}

/** takenSeats：有遊客坐的長椅（seats 的編號），玩家不會坐上去 */
export interface Visitors {
  group: THREE.Group; takenSeats: number[];
  /** player：玩家的位置（遊客看到玩家擋在前面會停下來讓） */
  update(dt: number, player?: THREE.Vector3): void;
  /** 走路中的遊客站在哪裡（玩家碰撞用，坐著的人由長椅擋） */
  bodies(): readonly THREE.Vector2[];
  /** 藏起站在 from 到 to 這段線附近的遊客（選角色時不擋鏡頭）；from 傳 null 全部顯示 */
  clearView(from: THREE.Vector3 | null, to: THREE.Vector3): void;
}

const VIEW_CLEAR = 0.8; // 離鏡頭到玩家那條線多近就藏起來（公尺）
const NEAR_CAMERA = 2.5; // 離鏡頭多近也藏起來（公尺）：走到鏡頭旁邊的人不在線上，但在畫面裡是一大塊

/** area：遊客活動範圍（館區），走出去就回頭；seats：長椅（第一張一定有人坐，截圖看得到） */
export function createVisitors(kit: KidKit, paths: Path[], area: Rect, heightAt: HeightFn, count: number, seed: number, seats: Seat[] = []): Visitors {
  const rand = seededRandom(seed);
  const net = new PathNet(paths.filter((p) => p.p.length >= 2), rand);
  const group = new THREE.Group();
  group.name = "visitors"; // 截圖腳本找遊客用
  const newPerson = (): Person => {
    const person = makeKid(kit, randomLook(rand));
    toDetailLayer(person.root);
    group.add(person.root);
    return person;
  };
  const preferred = seats.filter((s) => s.prefer).length; // 優先的長椅另外加人，戶外坐著的人數不變
  const { sitters, taken } = placeSitters(seats, Math.min(seats.length, Math.floor(count * SIT_SHARE) + preferred), newPerson, heightAt, rand);
  const walkers = spawnWalkers(net, area, count - sitters.length, newPerson, rand);
  return {
    group,
    takenSeats: taken,
    clearView(from, to) {
      const line = from ? new THREE.Line3(from, to) : null, q = new THREE.Vector3();
      for (const o of group.children) {
        o.visible = !line || (line.closestPointToPoint(o.position, true, q).distanceTo(o.position) > VIEW_CLEAR && o.position.distanceTo(line.start) > NEAR_CAMERA);
      }
    },
    update(dt, player) {
      for (const s of sitters) s.update(dt);
      for (const w of walkers) stepWalker(w, net, area, heightAt, dt, rand, player);
    },
    bodies: () => walkers.map((w) => w.pos),
  };
}

function placeSitters(seats: Seat[], n: number, newPerson: () => Person, heightAt: HeightFn, rand: () => number): { sitters: Person[]; taken: number[] } {
  const first = seats.map((_, i) => i).filter((i) => seats[i].prefer); // 優先的先坐，再坐第一張、其他隨機
  const free = seats.map((_, i) => i).filter((i) => !seats[i].prefer);
  const sitters: Person[] = [], taken: number[] = [];
  for (let k = 0; k < n; k++) {
    const index = k < first.length ? first[k] : free.splice(k === first.length ? 0 : Math.floor(rand() * free.length), 1)[0];
    const seat = seats[index];
    const person = newPerson();
    // 人物原點往前放，屁股才會落在椅面中間偏後（模型 +z 是正面）；身體最低點貼椅面
    const fwd = person.sitPose.back - SEAT_BACK;
    const x = seat.x + Math.sin(seat.yaw) * fwd, z = seat.z + Math.cos(seat.yaw) * fwd;
    person.root.position.set(x, heightAt(seat.x, seat.z) + seat.h - person.sitPose.up, z);
    person.root.rotation.y = seat.yaw;
    person.play("sit");
    person.update(rand() * 3); // 動作從不同的地方開始
    sitters.push(person);
    taken.push(index);
  }
  return { sitters, taken };
}

/** 停下來時抽一個動作（照 STOP_ACTS 的權重，小人沒有的跳過） */
function stopAct(person: Person, rand: () => number): string {
  const ok = STOP_ACTS.filter(([c]) => person.has(c));
  let r = rand() * ok.reduce((a, [, w]) => a + w, 0);
  for (const [c, w] of ok) { if ((r -= w) <= 0) return c; }
  return "idle";
}

function spawnWalkers(net: PathNet, area: Rect, n: number, newPerson: () => Person, rand: () => number): Walker[] {
  const out: Walker[] = [];
  for (let i = 0; i < n; i++) {
    const at = net.spawn(area);
    if (!at) break;
    const person = newPerson();
    const dir: 1 | -1 = rand() < 0.5 ? 1 : -1;
    const p = net.pointAt(at.path, at.s);
    const w: Walker = { person, ...at, dir, side: SIDE[0] + rand() * (SIDE[1] - SIDE[0]), speed: WALK_SPEED[0] + rand() * (WALK_SPEED[1] - WALK_SPEED[0]), stop: 0,
      pos: new THREE.Vector2(p.x, p.z), yaw: Math.atan2(p.dx * dir, p.dz * dir) };
    person.play("walk", w.speed / (CLIP_SPEED.walk * w.person.stride));
    person.update(rand() * 2); // 動作從不同的地方開始，不會整群同步踏步
    out.push(w);
  }
  return out;
}

function stepWalker(w: Walker, net: PathNet, area: Rect, heightAt: HeightFn, dt: number, rand: () => number, player?: THREE.Vector3): void {
  if (w.stop <= 0 && player && blockedBy(w, player)) { w.stop = YIELD_STOP; w.person.play("idle"); }
  if (w.stop > 0) {
    w.stop -= dt;
    if (w.person.done) w.person.play("idle"); // 點頭、揮手這種播一次的動作做完就站著
    if (w.stop <= 0) w.person.play("walk", w.speed / (CLIP_SPEED.walk * w.person.stride));
  } else {
    w.s += w.speed * dt * w.dir;
    const len = net.len(w.path);
    if (w.s < 0 || w.s > len) { w.s = THREE.MathUtils.clamp(w.s, 0, len); net.turnAtEnd(w); }
    const here = net.pointAt(w.path, w.s);
    if (!inRect(area, here.x, here.z)) { w.dir = w.dir > 0 ? -1 : 1; w.s += w.speed * dt * w.dir * 2; } // 走出館區就回頭
    if (rand() < STOP_RATE * dt) {
      w.stop = STOP_TIME[0] + rand() * (STOP_TIME[1] - STOP_TIME[0]);
      w.person.play(stopAct(w.person, rand));
    }
  }
  const p = net.pointAt(w.path, w.s);
  const dx = p.dx * w.dir, dz = p.dz * w.dir;
  const off = w.side * net.paths[w.path].w / 2; // 靠右走：往前看的右手邊是 (-dz, dx)；回頭時自動換到另一邊，由 SMOOTH 慢慢移過去
  const tx = p.x - dz * off, tz = p.z + dx * off;
  const k = 1 - Math.exp(-SMOOTH * dt);
  w.pos.x += (tx - w.pos.x) * k; w.pos.y += (tz - w.pos.y) * k;
  if (w.stop <= 0) w.yaw = turnToward(w.yaw, Math.atan2(dx, dz), k);
  w.person.root.position.set(w.pos.x, heightAt(w.pos.x, w.pos.y), w.pos.y);
  w.person.root.rotation.y = w.yaw;
  w.person.update(dt);
}

/** 玩家擋在這個遊客前面嗎（前方 ±60° 內、YIELD_DIST 以內） */
function blockedBy(w: Walker, p: THREE.Vector3): boolean {
  const dx = p.x - w.pos.x, dz = p.z - w.pos.y, d = Math.hypot(dx, dz);
  return d < YIELD_DIST && d > 1e-3 && (dx * Math.sin(w.yaw) + dz * Math.cos(w.yaw)) / d > 0.5;
}

/** 隨機一個遊客的長相：只用 9 個小朋友（4 個大人的臉換不了可愛臉，Steve 嫌可怕），有機會換頭、換衣服顏色（outfits.ts） */
function randomLook(rand: () => number): Look {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const id = pick(PLAYER_KIDS);
  const can = canDress(id), color = (): number => Math.floor(rand() * BASE_COLORS); // 金銀是集章獎勵，遊客不穿
  return {
    id,
    head: rand() < MIX.head ? pick(PLAYER_KIDS) : undefined,
    shirt: can.shirt && rand() < MIX.shirt ? color() : undefined,
    pants: can.pants && rand() < MIX.pants ? color() : undefined,
  };
}
