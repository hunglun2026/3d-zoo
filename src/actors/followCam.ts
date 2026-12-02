// 第三人稱跟拍鏡頭：在玩家背後偏上，拖曳轉方向與俯仰；不鑽進地面、不穿進建築（牆擋在中間就把鏡頭拉到牆前）。
// 平滑只有一層：「看的點」慢慢跟上玩家，鏡頭每格直接擺在看的點後方（拖曳轉向時不會跳）。
// yaw＝鏡頭在玩家的哪個方向（0：在 +z 那邊，往 -z 看）。玩家「往前」就是鏡頭看的方向（player.ts 用 forwardOf）。
import * as THREE from "three";
import { wallTest, type Walls } from "../data/walls";
import type { HeightFn } from "../world/elevation";

const DIST = 4.6;              // 鏡頭離看的點多遠（公尺）
const MIN_DIST = 0.3;          // 被牆擋住時最近拉到多近（公尺）：玩家貼牆時牆離看的點只剩 0.3，下限再大就會被推進牆裡（實測過）
const LOOK_H = 1.45;           // 看大人的哪個高度（公尺，約肩膀）；學生乘身高倍率
const PITCH = [-0.12, 1.05] as const; // 俯仰範圍（弧度）：0 是平視，往上拉看得到更多地面
const PITCH_START = 0.22;
const GROUND_CLEAR = 0.45;     // 鏡頭至少離地多高（公尺）
const CEIL_CLEAR = 0.3;        // 室內時鏡頭至少離天花板多遠（公尺）
const WALL_CLEAR = 0.2;        // 鏡頭離牆至少多遠（公尺）：要小於玩家半徑 0.3，看的點本身才不會被當成在牆裡
const RAY_STEP = 0.2;          // 從看的點往鏡頭方向檢查牆的步距（公尺）
const FOLLOW = 9;              // 看的點跟上玩家的速度（每秒）
// 自動跟到背後：沒有拖曳視角 CHASE_DELAY 秒後，玩家在走（不是往後退），鏡頭慢慢轉到玩家背後。
// 不然只用鍵盤的小朋友按 A、D 會一直橫著走，看不到前面（Steve 2026-12-01 嫌走路控制怪怪的）
const CHASE_DELAY = 1.2;       // 放開拖曳後幾秒才開始自動轉（秒）
const CHASE_RATE = 1.6;        // 轉到背後的快慢（每秒）：太快會暈，太慢像沒效果

export interface FollowCam {
  readonly yaw: number;
  /** 現在看玩家的哪個高度（公尺）：LOOK_H × 身高倍率 */
  readonly lookH: number;
  /** 玩家換角色時呼叫（學生比較矮，鏡頭看的高度跟著降） */
  setScale(scale: number): void;
  /** look：這一格拖曳的轉動量（input.takeLook）；chase：玩家面向（heading）與要跟多用力（0～1，0＝不跟，例如沒在走、往後退） */
  update(target: THREE.Vector3, dt: number, look: { yaw: number; pitch: number }, chase?: { heading: number; strength: number }): void;
  /** 瞬間移到目標的 yaw 方向（出生、傳送、選角色時用，不會從遠處飛過來）；dist 只用在這一格，下一次 update 回到 DIST */
  snap(target: THREE.Vector3, yaw: number, dist?: number): void;
}

/** 鏡頭 yaw 對應的「往前」方向（水平、長度 1） */
export function forwardOf(yaw: number, out = new THREE.Vector2()): THREE.Vector2 {
  return out.set(-Math.sin(yaw), -Math.cos(yaw));
}

/** ceilingAt：這一點頭上的天花板高（室外是 Infinity），鏡頭在室內不穿上去 */
export function createFollowCam(camera: THREE.PerspectiveCamera, heightAt: HeightFn, walls: Walls, ceilingAt: (x: number, z: number) => number = () => Infinity): FollowCam {
  const inWall = wallTest(walls, WALL_CLEAR);
  let yaw = 0, pitch = PITCH_START, lookH = LOOK_H, dist = DIST, idle = 0;
  const focus = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const place = (): void => {
    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // 從看的點往後走，碰到牆就停在牆前（建築都比鏡頭高，只看水平位置就夠）
    let d = dist;
    for (let s = RAY_STEP; s <= dist; s += RAY_STEP) {
      if (inWall(focus.x + dir.x * s, focus.z + dir.z * s)) { d = Math.max(MIN_DIST, s - RAY_STEP); break; }
    }
    camera.position.copy(focus).addScaledVector(dir, d);
    const c = camera.position;
    c.y = Math.max(c.y, heightAt(c.x, c.z) + GROUND_CLEAR);
    c.y = Math.min(c.y, ceilingAt(c.x, c.z) - CEIL_CLEAR);
    camera.lookAt(focus);
  };
  return {
    get yaw() { return yaw; },
    get lookH() { return lookH; },
    setScale(scale) { lookH = LOOK_H * scale; },
    update(target, dt, look, chase) {
      yaw += look.yaw;
      idle = look.yaw || look.pitch ? 0 : idle + dt;
      if (chase && chase.strength > 0 && idle > CHASE_DELAY) {
        const to = chase.heading + Math.PI; // 鏡頭在玩家背後
        yaw += Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * (1 - Math.exp(-CHASE_RATE * chase.strength * dt));
      }
      pitch = THREE.MathUtils.clamp(pitch + look.pitch, PITCH[0], PITCH[1]);
      dist = DIST;
      focus.lerp(dir.set(target.x, target.y + lookH, target.z), 1 - Math.exp(-FOLLOW * dt));
      place();
    },
    snap(target, y, d = DIST) {
      yaw = y;
      dist = d;
      focus.set(target.x, target.y + lookH, target.z);
      place();
    },
  };
}
