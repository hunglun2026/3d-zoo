// 滑板挑戰接到遊戲上：挑賽道（skateChallenge.ts）、放拱門（world/arches.ts）與星星（world/pickups.ts）。
// 走進起點拱門 → 沒在板上就自動上板、站到起點 → 倒數 3、2、1 → 計時、吃星星 → 滑到終點出成績面板（前五名）。
// 中途下板、離路線太遠、超過時間，就叫你再試一次。倒數與看成績時角色不動（walker.ts 讓這裡先接手輸入）。
import * as THREE from "three";
import type { Vec2 } from "../data/geom";
import { distToPolyline } from "../data/geom";
import type { ZoneWorld } from "../world/zoneScene";
import { createPickups } from "../world/pickups";
import { createArches } from "../world/arches";
import { standCheck, type MoveInput, type Player } from "../actors/player";
import type { Input } from "../actors/input";
import { NO_REQUESTS } from "../actors/actions";
import type { Hud } from "../ui/hud";
import { HUD_TEXT } from "../ui/hudText";
import { createChallengeView } from "../ui/challengeView";
import type { PathGraph } from "./pathGraph";
import { addRecord, pickCourse, records, type Course, type SkateRecord } from "./skateChallenge";

const START_R = 2.2;     // 離起點多近算走進拱門（公尺）
const FINISH_R = 2.6;    // 離終點多近算到了（公尺）
const ARCH_COLOR = { start: "#3aa564", finish: "#e0503a" } as const; // 起點綠、終點紅
const STAR_R = 1.6;      // 離星星多近算吃到（公尺）
const STAR_Y = 3;        // 高度差超過這個不算（公尺）：板上跳起來也吃得到
const TOO_FAR = 15;      // 離賽道超過這麼遠算跑掉了（公尺）
const COUNT = 3;         // 倒數幾秒
const GO_SHOW = 0.7;     // 「出發！」留幾秒
const OFF_GRACE = 0.6;   // 出發後幾秒內下板不算（剛上板動作還在切換）
const NEAR_HINT = 14;    // 第一次走到起點附近幾公尺內，導覽員介紹一次（公尺）
const STAND_R = 0.5;     // 賽道每一點都要站得到（離牆、樹幹、長椅至少這麼遠，公尺）

type State = "idle" | "countdown" | "run" | "result";

export interface ChallengeFlow {
  readonly course: Course | null;
  readonly state: State;
  /** 開始散步時：小地圖標起點 */
  start(): void;
  /** 每格：倒數與看成績時回傳靜止的輸入（角色不動），其他時候 null */
  update(dt: number, player: Player): MoveInput | null;
  dispose(): void;
}

/** place：把玩家放到某點、面向 yaw（鏡頭在背後） */
export function createChallengeFlow(zone: ZoneWorld, graph: PathGraph, scene: THREE.Scene, hud: Hud, input: Input, register: (m: THREE.Material) => void, place: (x: number, z: number, yaw: number) => void): ChallengeFlow {
  const course = pickCourse(zone.key, graph, zone.rect, standCheck(zone, STAND_R));
  let mount = false; // 走進起點時沒在板上：倒數那幾格給玩家的輸入裡送一次「上板」（不走按鍵佇列，倒數時會清掉按鍵）
  const still: MoveInput = { move: new THREE.Vector2(), run: false, takeActions: () => (mount ? ((mount = false), { ...NO_REQUESTS, board: true }) : NO_REQUESTS) };
  if (!course) return { course: null, state: "idle", start() {}, update: () => null, dispose() {} };

  const pts = course.points, first = pts[0], last = pts[pts.length - 1];
  const yaw = (a: Vec2, b: Vec2): number => Math.atan2(b[0] - a[0], b[1] - a[1]);
  const startYaw = yaw(first, pts[1]);
  const marks = createArches([
    { at: first, yaw: startYaw, label: HUD_TEXT.challenge.start, color: ARCH_COLOR.start },
    { at: last, yaw: yaw(pts[pts.length - 2], last), label: HUD_TEXT.challenge.finish, color: ARCH_COLOR.finish },
  ], zone.heightAt, register, "challenge-marks");
  const ground = course.stars.map(([x, z]) => new THREE.Vector3(x, zone.heightAt(x, z), z));
  const stars = createPickups("star", ground, "#ffd75a");
  scene.add(marks, stars.group);
  const view = createChallengeView();
  let state: State = "idle", timer = 0, got = new Set<number>(), wasIn = true, hinted = false;
  const dist = (p: THREE.Vector3, q: Vec2): number => Math.hypot(p.x - q[0], p.z - q[1]);

  const begin = (player: Player): void => {
    mount = !player.skating;
    place(first[0], first[1], startYaw);
    state = "countdown"; timer = COUNT; got = new Set(); stars.reset();
    view.hideResult();
  };
  const stop = (text: string): void => {
    hud.say(HUD_TEXT.guide, text);
    state = "idle"; view.hideBar(); view.big(null); stars.reset();
  };
  const finish = (): void => {
    const mine: SkateRecord = { stars: got.size, time: Math.round(timer * 10) / 10, at: Date.now() };
    const rank = addRecord(zone.key, mine);
    const list = records(zone.key);
    state = "result"; view.hideBar();
    view.result({ stars: mine.stars, total: ground.length, time: mine.time, rank, list, mine: list.find((r) => r.at === mine.at) ?? mine },
      () => { view.hideResult(); state = "idle"; pendingAgain = true; },
      () => { view.hideResult(); state = "idle"; wasIn = true; });
  };
  let pendingAgain = false;

  return {
    course,
    get state() { return state; },
    start() { hud.setSpots([first]); },
    update(dt, player) {
      const p = player.position;
      stars.update(dt, p);
      if (pendingAgain) { pendingAgain = false; begin(player); }
      if (state === "idle") {
        const inside = dist(p, first) < START_R;
        if (!hinted && dist(p, first) < NEAR_HINT) { hinted = true; hud.say(HUD_TEXT.guide, HUD_TEXT.challenge.near); }
        const enter = inside && !wasIn;
        wasIn = inside;
        if (!enter) return null;
        begin(player);
        return still;
      }
      if (state === "countdown") {
        timer -= dt;
        view.big(timer > 0 ? String(Math.ceil(timer)) : HUD_TEXT.challenge.go);
        if (timer <= 0) { state = "run"; timer = 0; view.bar(0, ground.length, 0); }
        input.takeActions(); // 倒數時按的鍵不算
        return still;
      }
      if (state === "result") { input.takeActions(); return still; }
      // 比賽中
      timer += dt;
      if (timer > GO_SHOW) view.big(null);
      ground.forEach((g, i) => {
        if (got.has(i) || dist(p, [g.x, g.z]) > STAR_R || Math.abs(p.y - g.y) > STAR_Y) return;
        got.add(i); stars.take(i);
      });
      view.bar(got.size, ground.length, timer);
      if (dist(p, last) < FINISH_R) finish();
      else if (!player.skating && timer > OFF_GRACE) stop(HUD_TEXT.challenge.offBoard);
      else if (distToPolyline([p.x, p.z], pts) > TOO_FAR) stop(HUD_TEXT.challenge.tooFar);
      else if (timer > course.timeLimit) stop(HUD_TEXT.challenge.timeUp);
      return null;
    },
    dispose() { view.dispose(); scene.remove(marks, stars.group); },
  };
}
