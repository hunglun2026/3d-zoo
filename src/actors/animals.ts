// 動物：Kenney Cube Pets（CC0）的方塊動物，跟小人同一種可愛風格。每隻在自己的家（圍欄，world/animalPen.ts）裡
// 挑一個點慢慢走過去，到了就隨機吃東西、發呆或跳舞幾秒，再挑下一個點。動作是模型自帶的（idle、walk、eat、dance）。
import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "../render/gltfLoader";
import { seededRandom } from "../data/random";
import type { HeightFn } from "../world/elevation";
import type { PenSpot } from "../world/animalPen";
import { bboxOf, distToPolyline, pointInRing, type Vec2 } from "../data/geom";
import { mergeRigidParts } from "./rigidSkin";

const DIR = "/models/cube-pets";
const KEEP_IN = 1.8;        // 離欄杆至少多遠（公尺）：身體不會穿出欄杆
const TURN = 4;             // 轉向的快慢（每秒）
const ARRIVE = 0.3;         // 離目標多近算到了（公尺）
const STAY = [3, 8] as const; // 到了之後停幾秒
const STEP_LEN = 0.9;       // 走路動作播一次（1 秒）前進幾公尺（模型原本大小，乘上縮放）：腳不在地上滑（截圖目測）
const ACTS: readonly [string, number][] = [["eat", 4], ["idle", 3], ["dance", 1]]; // 停下來做什麼（權重）

/** 每種動物：一隻大的、幾隻小的；size＝放大倍率（模型約 1.5 單位高） */
export interface AnimalKind { id: string; walk: number; herd: { size: number; speed: number }[] }
export const PANDA: AnimalKind = { id: "panda", walk: 0.7, herd: [{ size: 1.1, speed: 1 }, { size: 0.7, speed: 1.3 }, { size: 0.62, speed: 1.4 }] }; // 0.85 時跟 1.1 公尺的欄杆差不多高，看起來太小

interface Animal { root: THREE.Object3D; mixer: THREE.AnimationMixer; clips: Map<string, THREE.AnimationClip>; action: THREE.AnimationAction | null; size: number; speed: number; target: THREE.Vector2 | null; stay: number }

export interface Herd { group: THREE.Group; update(dt: number): void }

/** 在家裡挑一個點（給亂數）：圓形圍欄用 penArea、多邊形展場用 ringArea */
export type HerdArea = (rand: () => number) => THREE.Vector2;

/** 圓形圍欄：離欄杆 KEEP_IN 以內的圓裡均勻挑 */
export function penArea(pen: PenSpot): HerdArea {
  return (rand) => {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * (pen.r - KEEP_IN);
    return new THREE.Vector2(pen.x + Math.cos(a) * d, pen.z + Math.sin(a) * d);
  };
}

/** 多邊形展場（室內）：在外接矩形裡亂數挑，落在裡面、離牆 KEEP_IN 以上才算（挑不到就用中心）。
 *  用距離判斷不用往內縮外框：展場是切出來的多邊形，往內縮會在切線上長出尖刺 */
export function ringArea(ring: Vec2[]): HerdArea {
  const r = bboxOf(ring), edge = [...ring, ring[0]];
  const ok = (p: Vec2): boolean => pointInRing(p, ring) && distToPolyline(p, edge) > KEEP_IN;
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return (rand) => {
    for (let i = 0; i < 40; i++) {
      const x = r.x0 + rand() * (r.x1 - r.x0), z = r.z0 + rand() * (r.z1 - r.z0);
      if (ok([x, z])) return new THREE.Vector2(x, z);
    }
    return new THREE.Vector2(cx, cz);
  };
}

export async function createHerd(kind: AnimalKind, area: HerdArea, heightAt: HeightFn, register: (m: THREE.Material) => void, seed: number, count = kind.herd.length): Promise<Herd> {
  const gltf = await createGltfLoader().loadAsync(`${DIR}/animal-${kind.id}.glb`);
  shareLook(gltf, register);
  const clips = new Map(gltf.animations.map((c) => [c.name, c]));
  const rand = seededRandom(seed);
  const group = new THREE.Group();
  group.name = `animals-${kind.id}`;
  const spot = (): THREE.Vector2 => area(rand);
  const herd: Animal[] = kind.herd.slice(0, count).map((h) => {
    const root = gltf.scene.clone(true);
    mergeRigidParts(root); // 5 塊合成 1 次繪製（手機繪製次數預算）
    root.scale.setScalar(h.size);
    const p = spot();
    root.position.set(p.x, heightAt(p.x, p.y), p.y);
    root.rotation.y = rand() * Math.PI * 2;
    group.add(root);
    const a: Animal = { root, mixer: new THREE.AnimationMixer(root), clips, action: null, size: h.size, speed: kind.walk * h.speed, target: null, stay: rand() * STAY[1] };
    play(a, "idle");
    a.mixer.update(rand() * 2); // 動作不要整群同步
    return a;
  });
  return {
    group,
    update(dt) {
      for (const a of herd) step(a, dt, heightAt, spot, rand);
    },
  };
}

/** 所有動物共用模型自帶的材質（同一張色票）；色票一格一色，取樣不內插；登記陰影 */
function shareLook(gltf: GLTF, register: (m: THREE.Material) => void): void {
  const seen = new Set<THREE.Material>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (seen.has(mat)) return;
    seen.add(mat);
    if (mat.map) { mat.map.magFilter = mat.map.minFilter = THREE.NearestFilter; mat.map.generateMipmaps = false; }
    mat.side = THREE.FrontSide; // 模型標成雙面，方塊不需要，省一半像素
    register(mat);
  });
}

function play(a: Animal, name: string, timeScale = 1): void {
  const clip = a.clips.get(name) ?? a.clips.get("idle");
  if (!clip) return;
  const next = a.mixer.clipAction(clip);
  next.timeScale = timeScale;
  if (a.action === next) return;
  next.reset().fadeIn(0.25).play();
  a.action?.fadeOut(0.25);
  a.action = next;
}

function step(a: Animal, dt: number, heightAt: HeightFn, spot: () => THREE.Vector2, rand: () => number): void {
  const p = a.root.position;
  if (a.target) {
    const dx = a.target.x - p.x, dz = a.target.y - p.z, d = Math.hypot(dx, dz);
    if (d < ARRIVE) {
      a.target = null;
      a.stay = STAY[0] + rand() * (STAY[1] - STAY[0]);
      play(a, pick(rand));
    } else {
      const want = Math.atan2(dx, dz), y = a.root.rotation.y;
      a.root.rotation.y = y + Math.atan2(Math.sin(want - y), Math.cos(want - y)) * (1 - Math.exp(-TURN * dt));
      const s = Math.min(a.speed * dt, d);
      p.x += (dx / d) * s; p.z += (dz / d) * s;
      p.y = heightAt(p.x, p.z);
    }
  } else if ((a.stay -= dt) <= 0) {
    a.target = spot();
    play(a, "walk", a.speed / (STEP_LEN * a.size));
  }
  a.mixer.update(dt);
}

function pick(rand: () => number): string {
  let r = rand() * ACTS.reduce((s, [, w]) => s + w, 0);
  for (const [c, w] of ACTS) if ((r -= w) <= 0) return c;
  return "idle";
}
