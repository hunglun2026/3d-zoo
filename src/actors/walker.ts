// 玩家模式整組：玩家角色＋輸入＋跟拍鏡頭＋HUD＋選角色。main.ts 只建立一次、每格呼叫 update。
// 人物素材載入失敗就回 null（main.ts 留在自由鏡頭，館區照常顯示）。
// 流程：載入完 → 選角色（鏡頭在玩家正面，玩家站著）→ 開始散步（鏡頭轉到背後）→ 館區大字＋任務面板 → 操作說明。
import * as THREE from "three";
import type { ZoneWorld } from "../world/zoneScene";
import { ZONE_NAMES } from "../data/zoneNames";
import { createPlayer, spawnPoint, standCheck, type MoveInput, type Player } from "./player";
import { createInput, type Input } from "./input";
import { createFollowCam, type FollowCam } from "./followCam";
import { clearestYaw } from "./showAngle";
import { characterFromUrl, sameLook, saveCharacter, savedCharacter, type Character } from "./characters";
import { takeHandoff } from "../game/handoff";
import { createHud, type Hud } from "../ui/hud";
import { createChooser, type Chooser } from "../ui/chooser";
import { HUD_TEXT } from "../ui/hudText";
import { showNotice } from "../ui/notice";
import type { KidKit } from "./kids";
import { EMOTES, NO_REQUESTS } from "./actions";
import { createActionButtons, type ActionButtons } from "../ui/actionButtons";
import { createMissionFlow, type MissionFlow } from "../game/missionFlow";
import { pointInRing } from "../data/geom";
import type { ZooMap } from "../data/zooMap";
import { createNavFlow, type NavFlow } from "../game/navFlow";
import { createGateFlow, type GateFlow } from "../game/gateFlow";
import { createStampFlow, type StampFlow } from "../game/stampFlow";
import { createChallengeFlow, type ChallengeFlow } from "../game/challengeFlow";
import { buildGraph } from "../game/pathGraph";

const HINT_DELAY = 3.6;  // 開場大字收掉後才出操作說明（秒）
const HIDE_NEAR = 0.9;   // 鏡頭離玩家看的點這麼近就把玩家藏起來（公尺）：貼牆時鏡頭會被牆推到肩膀旁，不藏會看到頭的內側
const SHOW_DIST = 3.4;   // 選角色時鏡頭離玩家多遠（公尺，大人；小人乘身高倍率）：全身看得到、臉也看得清楚，太遠中間容易有遊客擋住
const SHOW_AIM = 0.4;    // 選角色時鏡頭看玩家的哪裡（平常看的高度的幾成）：看低一點，人物在畫面偏上，不被底部的選角色面板擋到腳
const SHOW_ANGLE = 0.45; // 選角色時鏡頭偏到玩家斜前方多少（弧度）：正對著拍很平，斜一點才看得出立體
const KEY_TURN = 2.4;    // 鍵盤 A、D 轉身的速度（弧度／秒）：約 2.6 秒轉一圈，小朋友按得準又不會太慢
// 鏡頭只在「大致往前走」時跟到背後：往前的比例低於 CHASE_FROM 不跟，到 1（正前方）跟滿。
// 橫著推搖桿也跟的話，鏡頭一轉「右邊」就跟著變，小朋友會原地繞圈、轉不回來（Steve 2026-12-02）
const CHASE_FROM = 0.6;
const STILL: MoveInput = { move: new THREE.Vector2(), run: false, takeActions: () => NO_REQUESTS };

export interface Walker {
  player: Player; input: Input; cam: FollowCam; hud: Hud; chooser: Chooser;
  missions: MissionFlow;
  nav: NavFlow;
  gates: GateFlow;
  stamps: StampFlow;
  challenge: ChallengeFlow;
  /** 載入畫面收掉時呼叫：網址有 #who 就直接開始，否則先選角色 */
  intro(): void;
  update(dt: number): void;
}

export async function createWalker(zone: ZoneWorld, map: ZooMap, scene: THREE.Scene, camera: THREE.PerspectiveCamera, dom: HTMLElement): Promise<Walker | null> {
  let kit: KidKit;
  try { kit = await zone.people; } catch (e) {
    console.error("玩家載入失敗，改用自由鏡頭", e); // 用 error 不用 warn：測試腳本的「主控台 0 錯誤」才抓得到（2026-12-01 曾默默失敗）
    showNotice(HUD_TEXT.loadFail);
    return null;
  }
  const fromUrl = characterFromUrl();
  const who = fromUrl ?? savedCharacter();
  // 從別的館區過來（handoff.ts）：在交接點出生，不選角色；站不住就照平常出生
  const hand = takeHandoff(zone.key);
  const ok = standCheck(zone);
  const at = hand ? nearStand(hand.at, ok) : null;
  const start = hand && at ? { x: at[0], z: at[1], yaw: hand.yaw } : spawnPoint(zone.paths, zone.center, ok);
  const player = createPlayer(kit, zone, start, who.look);
  scene.add(player.root);
  const input = createInput(dom);
  const cam = createFollowCam(camera, zone.heightAt, zone.walls, zone.ceilingAt);
  cam.setScale(player.scale);
  const behind = (): void => cam.snap(player.position, player.root.rotation.y + Math.PI);
  behind();
  const name = ZONE_NAMES[zone.key];
  const hud = createHud(name?.name ?? "", zone);
  let hintAt = -1;
  let indoors = false; // 上一格在不在走得進去的建築裡（走進去那一刻出館名大字）
  const missions = createMissionFlow(zone.key, zone.landmarks, hud);
  const graph = buildGraph(zone.paths); // 館區步道路網：自動走與滑板挑戰共用
  const stamps = createStampFlow(zone, scene, hud);
  /** 把玩家放到某點、面向 yaw，鏡頭在背後（滑板挑戰回到起點用） */
  const place = (x: number, z: number, yaw: number): void => {
    player.position.set(x, zone.heightAt(x, z), z);
    player.face(yaw);
    cam.snap(player.position, yaw + Math.PI);
  };
  const challenge = createChallengeFlow(zone, graph, scene, hud, input, zone.register, place);
  const nav = createNavFlow(map, zone, graph, input, hud, place, () => missions.current?.step?.at ?? null, () => (challenge.course ? [challenge.course.points[0]] : []));
  const gates = createGateFlow(map, zone, scene, hud, zone.register, nav.leave); // 館區之間的拱門
  /** 選角色前轉到鏡頭拍得清楚的方向（不被告示牌、牆擋住，見 showAngle.ts） */
  const face = (): void => {
    const p = player.position, hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
    player.face(clearestYaw([p.x, p.z], player.root.rotation.y, SHOW_ANGLE, SHOW_DIST * player.scale, hfov, zone.obstacles, zone.rings));
  };
  const { chooser, choose } = setupChooser(who, player, cam, input, behind, face);

  const head = new THREE.Vector3();
  const aim = new THREE.Vector3();
  let buttons: ActionButtons | null = null;
  return {
    player, input, cam, hud, chooser,
    missions, nav, gates, stamps, challenge,
    intro() {
      const go = (): void => {
        if (name) hud.title(name.name, HUD_TEXT.titleSub, name.color);
        buttons ??= createActionButtons(input, EMOTES.filter((e) => kit.clips.has(e.clip)));
        hintAt = HINT_DELAY;
        missions.start();
        stamps.start();
        challenge.start();
      };
      if (fromUrl || hand) { chooser.showChange(); go(); return; } // 網址指定角色、或從別的館區過來：不再選角色
      void choose().then(go);
    },
    update(dt) {
      if (chooser.isOpen) {
        player.update(dt, STILL, cam.yaw);
        const p = player.position;
        cam.snap(aim.set(p.x, p.y - cam.lookH * (1 - SHOW_AIM), p.z), player.root.rotation.y + SHOW_ANGLE, SHOW_DIST * player.scale);
      } else {
        const look = input.takeLook();
        look.yaw -= input.turn * KEY_TURN * dt; // 往右轉＝yaw 變小（跟往右拖曳同方向）
        // 滑板挑戰倒數與看成績時角色不動（hold），其他時候照鍵盤搖桿；大地圖開著也照樣走
        const hold = challenge.update(dt, player);
        const move = hold ?? input, m = move.move, len = m.length();
        player.update(dt, move, cam.yaw + look.yaw);
        nav.update(dt, player.position, player.root.rotation.y, len > 0.1);
        gates.update(dt, player.position, player.root.rotation.y, len > 0.1, challenge.state !== "idle");
        // 往後退、橫著走都不跟，不然鏡頭會繞到前面或一直繞圈
        const ahead = len > 0 ? THREE.MathUtils.clamp((m.y / len - CHASE_FROM) / (1 - CHASE_FROM), 0, 1) : 0;
        cam.update(player.position, dt, look, { heading: player.root.rotation.y, strength: ahead * len });
        hud.setRunning(input.run);
        const inside = !!zone.indoor && pointInRing([player.position.x, player.position.z], zone.indoor.inner);
        if (inside && !indoors && name) hud.title(name.name, HUD_TEXT.indoor, name.color);
        indoors = inside;
        missions.update(dt, [player.position.x, player.position.z]);
      }
      const p = player.position;
      stamps.update(dt, p); // 選角色時章也照樣轉（還沒 start 不會被撿）
      zone.clearView(camera.position, p); // 鏡頭旁邊、鏡頭到玩家之間的遊客藏起來，不會一大塊擋住畫面（選角色與走路都一樣）
      player.root.visible = camera.position.distanceTo(head.set(p.x, p.y + cam.lookH, p.z)) > HIDE_NEAR;
      if (hintAt > 0 && (hintAt -= dt) <= 0) {
        hud.say(HUD_TEXT.guide, matchMedia("(pointer: coarse)").matches ? HUD_TEXT.hintTouch : HUD_TEXT.hintDesktop);
      }
      hud.update(dt, player.position.x, player.position.z, cam.yaw, player.root.rotation.y);
    },
  };
}

/** 選角色：按角色鈕當場換人，按開始散步後記住選擇、鏡頭轉回玩家背後 */
function setupChooser(first: Character, player: Player, cam: FollowCam, input: Input, behind: () => void, face: () => void): { chooser: Chooser; choose(): Promise<void> } {
  let who = first;
  const pick = (c: Character): void => {
    if (sameLook(c.look, who.look)) return;
    who = c;
    player.setLook(c.look);
    cam.setScale(player.scale);
  };
  const choose = async (): Promise<void> => {
    face();
    await chooser.open(who);
    saveCharacter(who);
    input.takeLook(); // 選角色時在畫面上拖過的不算
    behind();
  };
  const chooser = createChooser(document.body, pick, () => { void choose(); });
  return { chooser, choose };
}

const NEAR_STAND = 6; // 交接點站不住（剛好是樹幹、長椅、路燈）時，往外找多遠（公尺）

/** p 附近最近站得住的點：一圈一圈往外找，每圈 12 個方向；都站不住回 null */
function nearStand(p: [number, number], ok: (x: number, z: number) => boolean): [number, number] | null {
  if (ok(p[0], p[1])) return p;
  for (let r = 0.5; r <= NEAR_STAND; r += 0.5) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, x = p[0] + Math.cos(a) * r, z = p[1] + Math.sin(a) * r;
      if (ok(x, z)) return [x, z];
    }
  }
  return null;
}
