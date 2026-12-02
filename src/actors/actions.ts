// 玩家的動作狀態機：在地上（站、走、跑、蹲）、空中（跳、落下）、坐在長椅上、做表情動作。
// player.ts 只管水平移動與碰撞；這裡決定「這格能走多快、腳離地多高、播哪個動作」。
import * as THREE from "three";
import { CLIP_SPEED, type MovingClip, type Person } from "./kids";

const WALK = 3.6;          // 走路速度（公尺／秒）：Steve 2026-12-01 要 1.8 的 2 倍
const RUN = 15;            // 跑步（按一下 Shift 切換）：Steve 要 5.0 的 3 倍
const CROUCH = 1.0;        // 蹲著走
const SKATE = 10;          // 溜滑板（按 Shift 切到跑步模式時用 RUN）
const SKATE_CLIP = 2.2;    // 滑行動作在這個速度時播原速（公尺／秒）：只是腳偶爾蹬一下，不用像走路一樣對準地面
// 照實際速度挑動作：走路動作到 WALK_TOP、小跑動作到 JOG_TOP（加速、減速途中），再快就是衝刺動作。
// WALK_TOP 在走路速度以下：3.6 公尺／秒用走路動作要播 2.8 倍，腳步碎得像快轉（Steve 2026-12-01 嫌走路怪怪的），改用小跑動作，像小朋友小步跑
const WALK_TOP = 2.2, JOG_TOP = RUN * 0.55;
const MIN_MOVE = 0.15;     // 實際速度低於這個就播站著（或蹲著）的動作
const JUMP_V = 5.2 * Math.sqrt(5); // 起跳速度（公尺／秒）：Steve 2026-12-01 要原本 5 倍高（約 3.1 公尺）；高度跟速度平方成正比
const GRAVITY = 18;        // 重力（公尺／秒²）：比真的大，跳起來比較俐落、不飄
const AIR_SPEED = 0.85;    // 空中還能控制的速度比例
const SIT_REACH = 1.3;     // 離長椅中心多近按 E 才坐得下（公尺）
const STAND_OFF = 0.7;     // 站起來時往長椅前面站多遠（公尺），不會卡在長椅碰撞裡
const CANCEL_MOVE = 0.1;   // 搖桿推超過這個就取消表情動作
const TIME_SCALE = [0.3, 3.5] as const; // 動作播放倍率的上下限：太慢像慢動作、太快腳會糊成一團

/** 表情動作：數字鍵 1、2…依序對應（小人沒有的動作會被跳過） */
export const EMOTES: readonly { clip: string; label: string }[] = [
  { clip: "wave", label: "揮手" }, { clip: "nod", label: "點頭" }, { clip: "shake", label: "搖頭" },
  { clip: "cheer", label: "歡呼" }, { clip: "dance1", label: "跳舞一" }, { clip: "dance2", label: "跳舞二" },
  { clip: "dance3", label: "跳舞三" }, { clip: "phone", label: "講電話" }, { clip: "foldArms", label: "抱胸" },
  { clip: "water", label: "澆水" }, { clip: "interact", label: "伸手" }, { clip: "pickup", label: "撿東西" },
  // 丟東西（throw）沒放：揮出去後上身前傾很多，沒有膝蓋的小人會整個趴到地上（2026-12-01 截圖確認）
];

/** 這一格按了什麼（按一下才算，取了就清掉） */
export interface ActionRequests { jump: boolean; interact: boolean; crouch: boolean; board: boolean; emote: number | null }
export const NO_REQUESTS: ActionRequests = { jump: false, interact: false, crouch: false, board: false, emote: null };
/** prefer：遊客優先坐這張（室內大廳要有人） */
export interface Seat { x: number; z: number; yaw: number; h: number; prefer?: boolean }
export type ActionState = "ground" | "air" | "sit" | "emote";

export interface Actions {
  readonly state: ActionState;
  readonly crouching: boolean;
  readonly skating: boolean;
  /** 移動之前：處理按鍵與狀態轉換。回傳這格最快能走多快（0＝不能走）；要坐下時給 sitAt（player 把人放上去） */
  begin(req: ActionRequests, person: Person, at: THREE.Vector3, run: boolean, moving: number): { speed: number; sitAt?: { x: number; z: number; yaw: number } };
  /** 移動之後：實際水平速度 → 腳離地多高（公尺），並播對的動作 */
  end(person: Person, speed: number, dt: number): number;
}

export function createActions(seats: Seat[]): Actions {
  let state: ActionState = "ground", crouching = false, skating = false, airTrick = 0, height = 0, vy = 0;
  let seat: Seat | null = null;
  const toGround = (): void => { state = "ground"; seat = null; };
  return {
    get state() { return state; },
    get crouching() { return crouching; },
    get skating() { return skating; },
    begin(req, person, at, run, moving) {
      if (state === "ground" && (req.board || (skating && req.interact))) {
        skating = !skating; crouching = false; person.setBoard(skating);
        req = { ...req, interact: false }; // 在板上按 E 是下板，不是坐下
      }
      if (skating) {
        if (state === "ground" && req.jump) { state = "air"; vy = JUMP_V; person.play(airTrick++ % 2 ? "skateGrab" : "skateAir"); }
        return { speed: (run ? RUN : SKATE) * (state === "air" ? AIR_SPEED : 1) };
      }
      if (req.crouch && state === "ground") crouching = !crouching;
      if (state === "sit") {
        if (!(req.interact || req.jump || moving > CANCEL_MOVE) || !seat) return { speed: 0 };
        const s = seat;
        toGround();
        return { speed: 0, sitAt: { x: s.x + Math.sin(s.yaw) * STAND_OFF, z: s.z + Math.cos(s.yaw) * STAND_OFF, yaw: s.yaw } };
      }
      if (state === "emote" && (moving > CANCEL_MOVE || req.jump || person.done)) toGround();
      if (state === "ground" && req.jump) { state = "air"; vy = JUMP_V; crouching = false; person.play("jump"); }
      if (state === "ground" && req.interact) {
        const near = nearestSeat(seats, at);
        if (near) {
          seat = near; state = "sit"; crouching = false; person.play("sit");
          // 人物原點往長椅前面放，屁股才會落在椅面上（person.sitPose 是坐姿裡屁股相對原點的位置）
          const b = person.sitPose.back;
          return { speed: 0, sitAt: { x: near.x + Math.sin(near.yaw) * b, z: near.z + Math.cos(near.yaw) * b, yaw: near.yaw } };
        }
        if (person.has("pickup")) { state = "emote"; person.play("pickup"); }
      }
      if (state === "ground" && req.emote !== null) {
        const list = EMOTES.filter((e) => person.has(e.clip));
        const e = list[req.emote % list.length];
        if (e) { state = "emote"; crouching = false; person.play(e.clip); }
      }
      if (state === "emote") return { speed: 0 };
      const base = crouching ? CROUCH : run ? RUN : WALK;
      return { speed: state === "air" ? base * AIR_SPEED : base };
    },
    end(person, speed, dt) {
      if (state === "sit") return seat ? seat.h - person.sitPose.up : 0;
      if (state === "air") {
        vy -= GRAVITY * dt;
        height += vy * dt;
        if (!skating && vy < 0 && person.has("fall") && person.clip === "jump" && person.done) person.play("fall");
        if (height <= 0) { height = 0; vy = 0; toGround(); }
        return height;
      }
      if (state === "ground" && skating) person.play(speed < MIN_MOVE ? "skateStand" : "skate", THREE.MathUtils.clamp(speed / SKATE_CLIP, 0.5, 2));
      else if (state === "ground") groundClip(person, speed, crouching);
      return 0;
    },
  };
}

function nearestSeat(seats: Seat[], at: THREE.Vector3): Seat | null {
  let best: Seat | null = null, d = SIT_REACH;
  for (const s of seats) { const e = Math.hypot(s.x - at.x, s.z - at.z); if (e < d) { d = e; best = s; } }
  return best;
}

/** 在地上：照實際速度挑走、小跑、衝刺或蹲著走，播放倍率照實際速度換算（腳不在地上滑） */
function groundClip(person: Person, v: number, crouching: boolean): void {
  if (v < MIN_MOVE) { person.play(crouching ? "crouch" : "idle"); return; }
  const clip: MovingClip = crouching ? (person.has("crouchWalk") ? "crouchWalk" : "walk")
    : v <= WALK_TOP ? "walk" : v <= JOG_TOP ? "jog" : "sprint";
  person.play(clip, THREE.MathUtils.clamp(v / (CLIP_SPEED[clip] * person.stride), TIME_SCALE[0], TIME_SCALE[1]));
}
