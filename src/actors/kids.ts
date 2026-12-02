// 小人：Kenney Mini Characters（CC0 方塊小人，tools/make-kids.mjs 壓縮）＋動作 anims.glb（同一支工具烘焙：
// Kenney 自帶的＋Quaternius 人形動作重定向到 7 根骨頭）＋程式舞步（dances.ts）。
// 組出一個人：複製骨架、掛上動作播放器；13 個小人共用同一張調色盤貼圖與同一個材質（只登記一次陰影）。
import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { createGltfLoader } from "../render/gltfLoader";
import { makeDances } from "./dances";
import { addOutline, styleKidMaterial } from "./kidLook";
import { dressBody, paintPalette } from "./outfits";
import { cuteHead, paintFaces } from "./cuteFace";

const DIR = "/models/kids";
const BOARD_URL = "/models/skate/skateboard.glb"; // Kenney Mini Skate 的滑板（tools/make-kids.mjs 複製）
const BOARD_TOP = 0.18;   // 板面高（模型原本單位，量過）：上板時身體抬這麼高
export const KID_IDS = [
  "female-a", "female-b", "female-c", "female-d", "female-e", "female-f",
  "male-a", "male-b", "male-c", "male-d", "male-e", "male-f", "male-g",
] as const;
export type KidId = typeof KID_IDS[number];
/** 一個人的長相：id＝身體；head 換頭（沒給就是自己的頭）；shirt、pants＝outfits.ts 的 OUTFIT_COLORS 第幾色（沒給就是原色） */
export interface Look { id: KidId; head?: KidId; shirt?: number; pants?: number }

const KID_HEIGHT = 1.75;   // 小人放大到多高（公尺）：Steve 2026-12-01 覺得 1.25、1.55 都太矮；頭大身小的比例照原本
const ADULT_HEIGHT = 1.7;  // Person.scale 的基準（鏡頭看的高度是照大人調的）
const CROSSFADE = 0.25;    // 換動作的淡入淡出（秒）：方塊小人動作俐落，比寫實人物短
// 會移動的動作在 timeScale 1 時對應的速度（模型原本大小的單位／秒）；timeScale＝實際速度 ÷（這個值 × Person.stride）。
// 用 gait.ts 的 measureGait 量（固定時間步、跟 FPS 無關，只取往後移的著地腳；2026-12-01，13 個小人都一樣）
export const CLIP_SPEED = { walk: 1.294, jog: 1.521, sprint: 2.657, crouchWalk: 0.387 } as const;
export type MovingClip = keyof typeof CLIP_SPEED;

interface ClipInfo { name: string; duration: number; loop: boolean; source: string }

export interface KidKit {
  models: Map<KidId, GLTF>;
  clips: Map<string, THREE.AnimationClip>;
  loops: Set<string>;               // 會循環的動作（其他的播一次就停在最後一格）
  material: THREE.Material;         // 全部小人共用
  modelScale: number;               // 模型單位 → 公尺
  sitPoses: Map<KidId, SitPose>;     // 每個小人的坐姿（第一次用到才量）
  board: THREE.Object3D;            // 滑板模型（每個人上板時複製一份，共用網格與材質）
  dressed: Map<string, THREE.BufferGeometry>; // 換過裝的身體幾何（每種組合一份）
}

/** 坐姿：屁股（腿與軀幹的最低點）離原點多高、髖關節在原點前面多遠（公尺，已放大）。坐長椅時用來對位 */
export interface SitPose { up: number; back: number }

export interface Person {
  root: THREE.Object3D;
  /** 播動作（同一個動作再叫一次只改速度）；沒有這個動作會丟錯，不確定有沒有先問 has */
  play(clip: string, timeScale?: number): void;
  has(clip: string): boolean;
  update(dt: number): void;
  /** 現在播的動作 */
  readonly clip: string;
  /** 播一次的動作播完了沒（循環的動作永遠是 false） */
  readonly done: boolean;
  /** 身高倍率（大人 1）：鏡頭看的高度要乘它 */
  readonly scale: number;
  /** 步幅倍率：會移動的動作，CLIP_SPEED 要乘它 */
  readonly stride: number;
  readonly sitPose: SitPose;
  /** 上下滑板：滑板放在腳下、身體抬到板面上 */
  setBoard(on: boolean): void;
  /** 不用了：停掉動作、釋放骨架。網格與材質是大家共用的，不釋放 */
  dispose(): void;
}

export async function loadKids(register: (m: THREE.Material) => void): Promise<KidKit> {
  const loader = createGltfLoader();
  const [anims, board, list, ...models] = await Promise.all([
    loader.loadAsync(`${DIR}/anims.glb`), loader.loadAsync(BOARD_URL),
    fetch(`${DIR}/anims.json`).then((r) => { if (!r.ok) throw new Error(`動作清單載入失敗：${r.status}`); return r.json() as Promise<ClipInfo[]>; }),
    ...KID_IDS.map((id) => loader.loadAsync(`${DIR}/${id}.glb`)),
  ]);
  const material = shareMaterial(models as GLTF[]) as THREE.MeshStandardMaterial;
  if (material.map) { // 第 0 列多了衣服顏色（outfits.ts）與可愛臉（cuteFace.ts）
    const old = material.map;
    material.map = paintPalette(old);
    old.dispose();
    paintFaces(material.map.image as HTMLCanvasElement);
    material.alphaTest = 0.5; // 臉的四邊形背景透明，丟掉透明的地方
  }
  KID_IDS.forEach((id, i) => {
    const head = (models[i] as GLTF).scene.getObjectByName("head-mesh") as THREE.Mesh | undefined;
    if (head) head.geometry = cuteHead(head.geometry, id);
  });
  register(material);
  (board as GLTF).scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { register(m.material as THREE.Material); m.castShadow = true; } });
  styleKidMaterial(material as THREE.MeshStandardMaterial); // 要在登記之後（見 kidLook.ts）
  const clips = new Map<string, THREE.AnimationClip>((anims as GLTF).animations.map((c) => [c.name, c]));
  const loops = new Set((list as ClipInfo[]).filter((c) => c.loop).map((c) => c.name));
  for (const d of makeDances()) { clips.set(d.name, d); loops.add(d.name); }
  const height = new THREE.Box3().setFromObject((models[0] as GLTF).scene).getSize(new THREE.Vector3()).y;
  const kit: KidKit = {
    models: new Map(KID_IDS.map((id, i) => [id, models[i] as GLTF])),
    clips, loops, material, modelScale: KID_HEIGHT / height, sitPoses: new Map(), board: (board as GLTF).scene, dressed: new Map(),
  };
  return kit;
}

const SIT_SETTLE = 0.6; // 坐姿動作播到第幾秒再量（秒）：一開始是從站姿坐下來的過程

const SEAT_BONES = new Set(["root", "leg-left", "leg-right", "torso"]); // 量屁股只看這些骨頭帶的頂點：手臂上的拐杖會伸得比屁股低

/** 擺一個坐姿量屁股貼椅面的高度與髖關節的前後位置；蒙皮後的頂點才是真的位置 */
function measureSit(root: THREE.Object3D, mixer: THREE.AnimationMixer, clip: THREE.AnimationClip): SitPose {
  const action = mixer.clipAction(clip);
  action.play();
  mixer.update(SIT_SETTLE);
  root.updateMatrixWorld(true);
  let low = Infinity;
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const si = m.geometry.getAttribute("skinIndex"), sw = m.geometry.getAttribute("skinWeight");
    const seat = new Set(m.skeleton.bones.map((b, i) => (SEAT_BONES.has(b.name) ? i : -1)));
    for (let i = 0; i < si.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (seat.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
      if (w > 0.5) low = Math.min(low, m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).y);
    }
  });
  const hip = root.getObjectByName("leg-left")?.getWorldPosition(new THREE.Vector3());
  action.stop();
  if (!hip || !isFinite(low)) throw new Error("量不到坐姿");
  return { up: low - root.position.y, back: -(hip.z - root.position.z) };
}

/** 13 個檔各自載入了一份調色盤：統一換成第一個的材質，貼圖只上傳一次 */
function shareMaterial(models: GLTF[]): THREE.Material {
  let shared: THREE.MeshStandardMaterial | null = null;
  for (const g of models) {
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = m.material as THREE.MeshStandardMaterial;
      if (!shared) {
        shared = own;
        // 調色盤一格一個顏色：取樣不內插，遠處縮小也不會混到隔壁格
        if (own.map) { own.map.magFilter = THREE.NearestFilter; own.map.minFilter = THREE.NearestFilter; own.map.generateMipmaps = false; }
      } else if (own !== shared) { own.map?.dispose(); own.dispose(); }
      m.material = shared;
    });
  }
  if (!shared) throw new Error("小人模型裡沒有網格");
  return shared;
}

/** 換頭、換衣服顏色：只換網格的幾何（骨頭、綁定矩陣 13 個小人都一樣，見 docs/phase2-kids.md） */
function dress(kit: KidKit, body: THREE.Object3D, look: Look): void {
  const head = look.head ?? look.id;
  if (head !== look.id) {
    const from = kit.models.get(head)?.scene.getObjectByName("head-mesh") as THREE.SkinnedMesh | undefined;
    const to = body.getObjectByName("head-mesh") as THREE.SkinnedMesh | undefined;
    if (!from || !to) throw new Error(`換不了頭：${head}`);
    to.geometry = from.geometry;
  }
  const mesh = body.getObjectByName("body-mesh") as THREE.SkinnedMesh | undefined;
  if (!mesh) throw new Error(`找不到身體：${look.id}`);
  const key = `${look.id}|${head}|${look.shirt ?? ""}|${look.pants ?? ""}`;
  let g = kit.dressed.get(key);
  if (!g) {
    g = dressBody(mesh.geometry, mesh.skeleton.bones.map((b) => b.name), { body: look.id, head, shirt: look.shirt, pants: look.pants });
    kit.dressed.set(key, g);
  }
  mesh.geometry = g;
}

export function makeKid(kit: KidKit, look: Look): Person {
  const src = kit.models.get(look.id);
  if (!src) throw new Error(`沒有這個小人：${look.id}`);
  // 外層 root 給外面擺位置；裡面 body 是小人本身，上滑板時只抬 body
  const body = SkeletonUtils.clone(src.scene);
  dress(kit, body, look);
  const root = new THREE.Group();
  root.add(body);
  root.scale.setScalar(kit.modelScale);
  let board: THREE.Object3D | null = null;
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  addOutline(root);
  const mixer = new THREE.AnimationMixer(root);
  let sitPose = kit.sitPoses.get(look.id);
  if (!sitPose) {
    const sit = kit.clips.get("sit");
    if (!sit) throw new Error("沒有坐姿動作");
    sitPose = measureSit(root, mixer, sit);
    kit.sitPoses.set(look.id, sitPose);
  }
  let current: THREE.AnimationAction | null = null;
  return {
    sitPose,
    setBoard(on) {
      if (on === !!board) return;
      if (on) {
        board = kit.board.clone();
        board.traverse((o) => { o.layers.mask = root.layers.mask; }); // 跟人同一個圖層（玩家在細節圖層）
        root.add(board);
        body.position.y = BOARD_TOP;
      } else if (board) {
        root.remove(board);
        board = null;
        body.position.y = 0;
      }
    },
    root,
    has: (name) => kit.clips.has(name),
    play(name, timeScale = 1) {
      const clip = kit.clips.get(name);
      if (!clip) throw new Error(`沒有動作 ${name}`);
      const next = mixer.clipAction(clip);
      next.timeScale = timeScale;
      if (next === current) return;
      const loop = kit.loops.has(name);
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      next.clampWhenFinished = !loop;
      next.reset().play();
      if (current) next.crossFadeFrom(current, CROSSFADE, false);
      current = next;
    },
    update(dt) { mixer.update(dt); },
    get clip() { return current?.getClip().name ?? ""; },
    get done() { return !!current && !kit.loops.has(current.getClip().name) && !current.isRunning(); },
    scale: KID_HEIGHT / ADULT_HEIGHT,
    stride: kit.modelScale,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose(); });
    },
  };
}
