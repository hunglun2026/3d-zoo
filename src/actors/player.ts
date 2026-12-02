// 玩家：照鏡頭方向走（W 往鏡頭看的方向），Shift 小跑、按久了衝刺；跳、蹲、坐長椅、表情動作由 actions.ts 決定。
// 不穿建築、不穿樹幹、不走出館區；碰到牆會沿著牆滑（只擋垂直牆的那個方向），不會一碰就卡住。人物本身在 kids.ts。
import * as THREE from "three";
import type { Rect, Vec2 } from "../data/geom";
import { wallTest, type Walls } from "../data/walls";
import type { HeightFn } from "../world/elevation";
import type { Circle } from "../world/zoneScene";
import { toDetailLayer } from "../render/layers";
import { makeKid, type KidKit, type Look } from "./kids";
import { createActions, type ActionRequests, type ActionState, type Seat } from "./actions";
import { forwardOf } from "./followCam";

/** 玩家每格讀的輸入（input.ts 的 Input 符合；選角色時傳靜止的） */
export interface MoveInput { readonly move: THREE.Vector2; readonly turn?: number; readonly run: boolean; takeActions(): ActionRequests }

const ACCEL = 8;           // 速度跟上目標的快慢（每秒）：起步、停下有一點點慣性
const TURN = 10;           // 身體轉向目標方向的快慢（每秒）
const RADIUS = 0.3;        // 身體半徑（公尺），碰撞用
const MIN_TURN = 0.15;     // 實際速度低於這個就不轉身（公尺／秒）
const MAX_STEP = 0.15;     // 一次最多走多遠就檢查一次碰撞（公尺）：跑 15 公尺／秒時一格可能走半公尺，比身體半徑大，會穿過路燈、牌子

export interface Player {
  root: THREE.Object3D;
  /** 腳底位置（世界座標；跳起來時 y 是腳的高度） */
  readonly position: THREE.Vector3;
  update(dt: number, input: MoveInput, camYaw: number): void;
  /** 現在播的動作、動作狀態（測試用） */
  readonly clip: string;
  readonly state: ActionState;
  /** 在滑板上（滑板挑戰判斷中途下板用） */
  readonly skating: boolean;
  /** 身高倍率（大人 1）：鏡頭看的高度要跟著乘 */
  readonly scale: number;
  /** 換角色（位置、朝向不變），舊的人物會釋放掉 */
  setLook(look: Look): void;
  /** 原地轉向（選角色時轉到鏡頭拍得清楚的方向） */
  face(yaw: number): void;
}

/** movers：會走動的人（遊客）的位置，每格讀一次，跟玩家一樣當成圓擋住 */
export interface PlayerWorld { rect: Rect; heightAt: HeightFn; walls: Walls; obstacles: Circle[]; seats: Seat[]; movers?: () => readonly { x: number; y: number }[] }

/** 這一點站得住嗎：在館區內、不在牆裡（牆往外推 radius）、不在樹幹裡。出生點與移動共用同一個判斷 */
export function standCheck(world: Omit<PlayerWorld, "seats">, radius = RADIUS): (x: number, z: number) => boolean {
  const blocked = wallTest(world.walls, radius); // 牆往外推身體半徑，之後只要判斷「中心點在不在裡面」
  const r = world.rect;
  return (x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 &&
    !blocked(x, z) &&
    !world.obstacles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + radius);
}

export function createPlayer(kit: KidKit, world: PlayerWorld, start: { x: number; z: number; yaw: number }, look: Look): Player {
  // 外層 group 管位置與朝向，裡面的人物可以整個換掉（選角色）
  const root = new THREE.Group();
  let person = makeKid(kit, look);
  const wear = (): void => { toDetailLayer(person.root); root.add(person.root); person.play("idle"); };
  wear();
  const actions = createActions(world.seats);
  const blocked = wallTest(world.walls, RADIUS);
  const pos = new THREE.Vector3(start.x, world.heightAt(start.x, start.z), start.z);
  const vel = new THREE.Vector2();
  const want = new THREE.Vector2();
  const fwd = new THREE.Vector2();
  let yaw = start.yaw;
  root.position.copy(pos);
  root.rotation.y = yaw; // 一建立就擺好，鏡頭對位（walker.ts 的 snap）才讀得到正確朝向

  const moveTo = (nx: number, nz: number): void => {
    const r = world.rect, ox = pos.x, oz = pos.z;
    nx = THREE.MathUtils.clamp(nx, r.x0, r.x1);
    nz = THREE.MathUtils.clamp(nz, r.z0, r.z1);
    // 沿牆滑：整步過不去就只走 x 或只走 z
    if (!blocked(nx, nz)) { pos.x = nx; pos.z = nz; }
    else if (!blocked(nx, pos.z)) pos.x = nx;
    else if (!blocked(pos.x, nz)) pos.z = nz;
    for (const c of world.obstacles) pushOut(pos, c.x, c.z, c.r + RADIUS);
    // 遊客（Vector2：x、y＝世界 x、z）跟玩家一樣寬；只擋「玩家自己走過去」，遊客走過來不推玩家，不然玩家會被推著滑走、停不下來
    for (const m of world.movers?.() ?? []) {
      if (Math.hypot(pos.x - m.x, pos.z - m.y) < Math.hypot(ox - m.x, oz - m.y)) pushOut(pos, m.x, m.y, RADIUS * 2);
    }
    if (blocked(pos.x, pos.z)) { pos.x = ox; pos.z = oz; } // 樹幹貼著牆時，推開可能推進牆裡：這一步不走
  };

  return {
    root,
    position: pos,
    get clip() { return person.clip; },
    get state() { return actions.state; },
    get skating() { return actions.skating; },
    get scale() { return person.scale; },
    setLook(next) {
      root.remove(person.root);
      person.dispose();
      person = makeKid(kit, next);
      wear();
    },
    face(y) { yaw = y; root.rotation.y = y; },
    update(dt, input, camYaw) {
      const m = input.move;
      const c = actions.begin(input.takeActions(), person, pos, input.run, m.length());
      if (c.sitAt) { pos.x = c.sitAt.x; pos.z = c.sitAt.z; yaw = c.sitAt.yaw; vel.set(0, 0); }
      forwardOf(camYaw, fwd);
      // 往前 = 鏡頭看的方向；往右 = 往前轉 90 度
      want.set(fwd.x * m.y - fwd.y * m.x, fwd.y * m.y + fwd.x * m.x).multiplyScalar(c.speed);
      vel.lerp(want, 1 - Math.exp(-ACCEL * dt));
      const ox = pos.x, oz = pos.z;
      if (actions.state !== "sit") {
        const steps = Math.max(1, Math.ceil((vel.length() * dt) / MAX_STEP));
        for (let i = 0; i < steps; i++) moveTo(pos.x + (vel.x * dt) / steps, pos.z + (vel.y * dt) / steps);
      }
      // 速度改成「實際走了多少」：撞牆時被擋的方向歸零，動作跟著停，不會原地踏步
      if (dt > 0) vel.set((pos.x - ox) / dt, (pos.z - oz) / dt);
      const v = vel.length();
      // 面向：在走就朝走的方向；站著按轉身（鍵盤 A、D）就朝鏡頭看的方向，原地轉身
      const turning = v <= MIN_TURN && !!input.turn && actions.state === "ground";
      if (v > MIN_TURN || turning) {
        const to = turning ? Math.atan2(fwd.x, fwd.y) : Math.atan2(vel.x, vel.y);
        yaw += Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * (1 - Math.exp(-TURN * dt));
      }
      pos.y = world.heightAt(pos.x, pos.z) + actions.end(person, v, dt);
      root.position.copy(pos);
      root.rotation.y = yaw;
      person.update(dt);
    },
  };
}

/** 圓形障礙物：點在圓裡就沿徑向推到圓外 */
function pushOut(p: THREE.Vector3, cx: number, cz: number, r: number): void {
  const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
  if (d >= r || d === 0) return;
  p.x = cx + (dx / d) * r;
  p.z = cz + (dz / d) * r;
}

const SPAWN_SAMPLES = [0.5, 0.25, 0.75, 0]; // 出生點：每段路試的位置（0＝起點、0.5＝中點）

/** 出生點：離館區中心最近、ok（standCheck）站得住的步道點，面向那段路；一個都沒有才用館區中心 */
export function spawnPoint(paths: { p: Vec2[] }[], center: Vec2, ok: (x: number, z: number) => boolean): { x: number; z: number; yaw: number } {
  let best = { x: center[0], z: center[1], yaw: 0 }, bestD = Infinity;
  for (const path of paths) {
    for (let i = 0; i < path.p.length - 1; i++) {
      const [ax, az] = path.p[i], [bx, bz] = path.p[i + 1];
      const yaw = Math.atan2(bx - ax, bz - az);
      for (const t of SPAWN_SAMPLES) { // 每段路試幾個點，中點剛好被樹或牆擋住時還有別的選擇
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, d = Math.hypot(x - center[0], z - center[1]);
        if (d < bestD && ok(x, z)) { bestD = d; best = { x, z, yaw }; }
      }
    }
  }
  return best;
}
