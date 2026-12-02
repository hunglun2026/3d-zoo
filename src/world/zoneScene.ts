// 組出一個館區：挑出範圍內的建築與步道 → 地形（含草皮＋鋪面混合）→ 建築 → 植被 → 街道小物件 → 遠景樹林。
// 只負責「組裝」，每一塊怎麼做在各自的檔案裡。
import * as THREE from "three";
import { zoneRect, type ZooMap } from "../data/zooMap";
import { bboxOf, distToPolyline, expandRect, normalizeRing, offsetRing, pointInRing, rectsOverlap, type Rect, type Vec2 } from "../data/geom";
import type { Walls } from "../data/walls";
import { createElevation, type HeightFn } from "./elevation";
import { hash01 } from "../data/random";
import { createTerrain, TERRAIN_FAR } from "./terrain";
import { rimHeight } from "./hills";
import { createPathMask } from "./pathMask";
import { createGroundMaterial } from "./groundMaterial";
import { facadeMaterial, leafMaterial, loadPBRSet, pbrMaterial } from "./materials";
import { createTrees, placeTrees, treeShape, trunkRadius, type TreeSpot } from "./vegetation";
import { createFarForest } from "./farForest";
import { createShrubs, placeShrubs } from "./shrubs";
import { createGrass, grassMaterial, placeGrass } from "./grass";
import { createSigns, loadSignFont, placeSigns } from "./signs";
import { createBins, placeBins } from "./bins";
import { propColliders } from "./propColliders";
import { BENCH_SCALE, BENCH_SEAT_H, createProps, loadProp, placeAlongPaths, propSpotFilter, type PropSpot } from "./props";
import { createLamps, LAMP_ALONG, type LampRig } from "./lamps";
import { applyWind } from "../render/wind";
import { keepFoliageNormals } from "../render/foliageNormals";
import { toDetailLayer } from "../render/layers";
import type { FacadeAtlas } from "./facade";
import { createBuildings } from "./buildings";
import { loadKids, type KidKit } from "../actors/kids";
import type { Seat } from "../actors/actions";
import { createVisitors, type Visitors } from "../actors/visitors";
import { createNightLights, type NightLights } from "./nightLights";
import { createPen, penRect, pickPenSpot, type PenSpot } from "./animalPen";
import { createHerd, penArea, ringArea, PANDA, type Herd } from "../actors/animals";
import { planInterior, type InteriorPlan } from "./interiorPlan";
import { createInterior } from "./interior";

export interface ZoneWorld {
  key: string;
  rect: Rect;
  center: Vec2;
  heightAt: HeightFn;
  lamps: LampRig;
  night: NightLights;       // 夜間燈光（光池、串燈、星星月亮、窗戶與告示牌發光）
  rings: Vec2[][];          // 建築外框（小地圖、選角色鏡頭）
  walls: Walls;             // 牆（玩家與鏡頭碰撞）：實心建築＋走得進去的建築的牆段
  /** 這一點頭上的天花板高（室外 Infinity） */
  ceilingAt(x: number, z: number): number;
  indoor: InteriorPlan | null; // 走得進去的建築的室內配置（HUD 館名、測試用）
  hideSpots: Vec2[];
  /** 新材質登記給陰影（CSM）；之後才加的物件（滑板挑戰拱門）用 */
  register: (m: THREE.Material) => void;         // 可以藏東西的地方（尋寶集章挑位置用）：樹旁、長椅旁、牌子旁、圍欄外、館內
  obstacles: Circle[];      // 樹幹、長椅、路燈、垃圾桶、牌子（玩家碰撞）
  landmarks: Landmarks;     // 任務目標用的地標位置
  paths: Path[];            // 館區內的步道（玩家出生點）
  people: Promise<KidKit>;  // 小人素材（遊客與玩家共用；失敗時由用的人處理）
  seats: Seat[];            // 沒有遊客坐的長椅（玩家按 E 坐得上去）
  /** 藏起擋住鏡頭到玩家之間的遊客（選角色用；from null＝全部顯示） */
  clearView(from: THREE.Vector3 | null, to: THREE.Vector3): void;
  /** 每格更新（遊客走路；player 給玩家位置，遊客會讓路） */
  update(dt: number, player?: THREE.Vector3): void;
  /** 走路中的遊客位置（玩家碰撞） */
  movers(): readonly { x: number; y: number }[];
}

/** 任務用得到的地標（沒有就是空的）：館區名稱牌、路口指示牌、長椅 */
export interface Landmarks { nameSign: Vec2 | null; fingers: Vec2[]; benches: Vec2[]; pen: Vec2 | null; penR: number }

export interface Circle { x: number; z: number; r: number }

/** 依畫質決定要不要做的細節（只在載入時讀） */
/** nightDetail：串燈燈泡放密一點（低畫質關掉，省一半燈泡） */
/** cheapGround：地面用簡化版材質、樹用省版樹冠（中低畫質） */
export interface ZoneOptions { grass: boolean; visitors: number; nightDetail: boolean; cheapGround: boolean }

const WINDOW_GLOW = 1.6; // 夜晚窗戶最亮的發光強度：曝光 2.2 之下看得出暖黃，又不會亮成白色
const SIGN_GLOW = 0.45;  // 夜晚告示牌背光：看得清字就好，太亮會蓋過路燈

const APRON = 1.6;       // 建築四周鋪面寬（公尺）
const PATH_REACH = 150; // 步道再往外畫多遠（公尺）：館區外的路要延伸出去，不能在邊界斷掉
const TREE_REACH = 30;  // 真樹種到館區範圍外多遠（公尺），邊界外不會突然光禿
const FAR_REACH = 500;  // 遠景替身樹林種到多遠（公尺）：再遠就被霧蓋住
const FAR_SPACING = 12; // 遠景樹的間距（公尺），比近處疏一些；16 時山坡近看像果園（2026-12-01 截圖），替身樹是一次繪製的卡片，加密只多三角形
const PEN_SEED = 4242;     // 圍欄裡竹叢、石頭與動物的亂數種子
const INDOOR_SEED = 4343;  // 室內展場動物的亂數種子
const INDOOR_ANIMALS = 2;  // 室內展場幾隻動物
const HIDE_OFF = 1.0;      // 藏東西的點離樹幹、牌子多遠（公尺）
const HIDE_BENCH = 1.5;    // 離長椅中心多遠（公尺，長椅長 1.8）
const CROWN_KEEP = 6;      // 走得進去的建築外框幾公尺內不種樹（公尺，約最大樹冠半徑）
const INDOOR_SHOW = 30;    // 玩家離走得進去的建築多近（公尺）才畫室內：館外看不到裡面，省繪製次數
// 走得進去的建築（館區 → 地圖建築 id）：先只有大貓熊館的新光特展館（Steve 2026-12-02）
const ENTERABLE: Record<string, number> = { panda: 202941526 };
const VISITOR_SEED = 9001; // 遊客的亂數種子：每次載入同一群人、同樣的位置，截圖才比得了
// 葉團：public/tex/leaves/<名字>.webp（tools/make-leaves.py 產生）＋顏色微調；第 v 種樹形用第 v 個（樹形 1 是榕樹型）
const LEAF_LOOKS: { tex: string; tint: string }[] = [
  { tex: "camphor", tint: "#ffffff" },
  { tex: "banyan", tint: "#ffffff" },
  { tex: "camphor", tint: "#c9d49a" }, // 偏黃綠的第三種，樹林顏色才有變化
];
const SHRUB_LEAF = { tex: "banyan", tint: "#b4c49a" }; // 灌木：臺灣常見修剪過的榕樹綠籬，偏深綠跟樹冠分得開

type Path = { w: number; p: Vec2[] };

/** 組裝各步驟共用的東西 */
interface Ctx {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  register: (m: THREE.Material) => void;
  key: string;
  rect: Rect;
  paths: Path[];      // 範圍外推 PATH_REACH 的步道（地面遮罩用）
  zonePaths: Path[];  // 跟館區範圍重疊的步道（草叢、告示牌用）
  rings: Vec2[][];    // 建築外框（逆時針）
  aprons: Vec2[][];   // 建築鋪面外框
  plan: InteriorPlan | null; // 走得進去的建築的室內配置（沒有就 null）
  heightAt: HeightFn;
}

export async function buildZone(scene: THREE.Scene, renderer: THREE.WebGLRenderer, register: (m: THREE.Material) => void, map: ZooMap, atlas: FacadeAtlas, key: string, opt: ZoneOptions): Promise<ZoneWorld> {
  const zone = map.zones[key];
  if (!zone) throw new Error(`地圖裡沒有館區 ${key}`);
  // 人物檔案先開始下載，跟地形、建築、植被同時進行（最後才用到；玩家也要用，所以一定載）
  const peopleReady = loadKids(register);
  peopleReady.catch(() => {}); // 失敗在 addVisitors 與玩家那邊處理；先接住，下載途中不會跳出「沒處理的錯誤」
  const rect = zoneRect(zone);
  const pick = expandRect(rect, 10); // 跨過邊界的建築也收進來，邊緣才不會突然斷掉
  const maskRect = expandRect(rect, PATH_REACH);
  const buildings = map.buildings.filter((b) => rectsOverlap(bboxOf(b.p), pick));
  const paths = map.paths.filter((p) => rectsOverlap(bboxOf(p.p), maskRect));

  // 高度以館區中心為 0，除錯與相機好設定；館區外加上四周的近山（hills.ts）
  const elev = createElevation(map.elev);
  const h0 = elev(zone.c[0], zone.c[1]);
  const rim = rimHeight(rect, zone.c, TERRAIN_FAR);
  const height: HeightFn = (x, z) => elev(x, z) - h0 + rim(x, z);

  const rings = buildings.map((b) => normalizeRing(b.p));
  const aprons = rings.map((r) => offsetRing(r, APRON));
  const mask = createPathMask(maskRect, paths, aprons, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const ground = createGroundMaterial(loadPBRSet("lawn_gemini", 3, renderer), loadPBRSet("real_pavement", 2.4, renderer) /* 淺灰水泥磚，照臺北市立動物園真實步道（2026-12-01 參考維基共享資源照片） */, mask, rect, register, opt.cheapGround);
  const terrain = createTerrain(rect, height, ground.material);
  scene.add(terrain.mesh);

  const mats = {
    wall: facadeMaterial("/tex/facade", loadPBRSet("painted_plaster_wall", 3, renderer), renderer),
    plinth: pbrMaterial(loadPBRSet("stone_tiles_02", 2, renderer)),
    cornice: pbrMaterial(loadPBRSet("concrete_wall_008", 3, renderer)),
  };
  Object.values(mats).forEach(register);
  // 走得進去的建築：先算室內配置，門那格挖空（buildings.ts）、外框改成一段一段的牆（walls）
  const enter = buildings.find((bd) => bd.id === ENTERABLE[key]);
  const plan = enter ? planInterior(normalizeRing(enter.p), roofOf(enter.p, enter.h, terrain.heightAt), terrain.heightAt, paths) : null;
  const doors = new Map(plan && enter ? [[enter.id, { edge: plan.door.edge, s0: plan.door.s0, s1: plan.door.s1, top: plan.door.top }]] : []);
  const b = createBuildings(buildings, terrain.heightAt, mats, atlas, doors);
  scene.add(b.walls, b.plinth, b.cornice);

  const zonePaths = paths.filter((p) => rectsOverlap(bboxOf(p.p), rect));
  // 站在哪裡：走得進去的建築裡面與門外平台是地板高，其他地方是地形
  const onFloor = (x: number, z: number): boolean => !!plan && (pointInRing([x, z], plan.outer) || pointInRing([x, z], plan.landing));
  const standAt: HeightFn = (x, z) => (plan && onFloor(x, z) ? plan.floorY : terrain.heightAt(x, z));
  const ctx: Ctx = { scene, renderer, register, key, rect, paths, zonePaths, rings, aprons, plan, heightAt: standAt }; // 館外跟地形一樣；室內（遊客坐室內長椅）是地板高
  const pen = key === "panda" ? pickPenSpot(rect, zone.c, zonePaths, rings) : null; // 動物先只有大貓熊館（MVP）
  const { treeSpots, near, leaves } = addTrees(ctx, opt, pen);
  const { lamps, signs, benchSpots, colliders, landmarks, bench } = await addStreetProps(ctx, map.zones, treeSpots);
  const indoor = plan ? await addInterior(ctx, plan, bench) : null;
  const animals = pen ? await addAnimals(ctx, pen) : null;
  landmarks.pen = pen ? [pen.x, pen.z] : null;
  landmarks.penR = pen?.r ?? 0;
  const night = createNightLights(lamps.lights, terrain.heightAt, opt.nightDetail);
  night.addGlow(mats.wall, WINDOW_GLOW);
  night.onLevel(ground.setNight);
  night.addGlow(signs.material as THREE.MeshStandardMaterial, SIGN_GLOW);
  scene.add(night.group);
  await addFarForest(ctx, map.paths, near, leaves[0]);
  const allSeats: Seat[] = [...benchSpots.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw, h: BENCH_SEAT_H })), ...(indoor?.seats ?? [])]; // 室內長椅也有遊客坐，大廳才有人
  const visitors = await addVisitors(ctx, peopleReady, opt.visitors, allSeats);
  const taken = new Set(visitors?.takenSeats ?? []);
  const obstacles = [...treeSpots.map((t) => ({ x: t.x, z: t.z, r: trunkRadius(t.variant) * t.scale })), ...colliders, ...(animals?.colliders ?? []), ...(indoor?.colliders ?? [])];
  const walls: Walls = { solid: plan ? rings.filter((_, i) => buildings[i] !== enter) : rings, segs: plan?.segs ?? [] };
  return {
    key, rect, center: zone.c, heightAt: standAt, lamps, night, rings, walls, obstacles, landmarks, paths: zonePaths, people: peopleReady,
    indoor: plan,
    register,
    hideSpots: hideSpots(key, treeSpots, benchSpots, landmarks, pen, plan),
    ceilingAt: (x, z) => (plan && pointInRing([x, z], plan.outer) ? plan.ceilY : Infinity),
    seats: allSeats.filter((_, i) => !taken.has(i)),
    update: (dt, player) => { visitors?.update(dt, player); animals?.herd?.update(dt); indoor?.update(dt, player); },
    movers: () => visitors?.bodies() ?? [],
    clearView: (from, to) => visitors?.clearView(from, to),
  };
}

/** 動物的家：圍欄、竹叢、石頭，加上動物（動物載入失敗時圍欄照樣有，主控台記錯誤） */
async function addAnimals(ctx: Ctx, pen: PenSpot): Promise<{ colliders: Circle[]; herd: Herd | null }> {
  const { group, colliders } = createPen(pen, ctx.heightAt, ctx.register, PEN_SEED);
  ctx.scene.add(group);
  try {
    const herd = await createHerd(PANDA, penArea(pen), ctx.heightAt, ctx.register, PEN_SEED);
    ctx.scene.add(herd.group);
    return { colliders, herd };
  } catch (e) {
    console.error("動物載入失敗，圍欄照常顯示", e);
    return { colliders, herd: null };
  }
}

/** 可以藏東西的地方：樹旁、長椅旁、路口牌子旁、圍欄外一圈、館內大廳（站不站得到由用的人再篩） */
function hideSpots(key: string, trees: TreeSpot[], benches: PropSpot[], marks: Landmarks, pen: PenSpot | null, plan: InteriorPlan | null): Vec2[] {
  const out: Vec2[] = [];
  trees.forEach((t, i) => {
    const a = hash01(`${key}-hide`, i) * Math.PI * 2, d = trunkRadius(t.variant) * t.scale + HIDE_OFF;
    out.push([t.x + Math.cos(a) * d, t.z + Math.sin(a) * d]);
  });
  for (const b of benches) out.push([b.x + Math.cos(b.yaw) * HIDE_BENCH, b.z - Math.sin(b.yaw) * HIDE_BENCH]); // 長椅的一端旁邊（寬的方向）
  for (const [x, z] of marks.fingers) out.push([x + HIDE_OFF, z + HIDE_OFF]);
  if (pen) for (let k = 0; k < 4; k++) out.push([pen.x + Math.cos(k * Math.PI / 2) * (pen.r + 2), pen.z + Math.sin(k * Math.PI / 2) * (pen.r + 2)]);
  if (plan) out.push(...plan.lights.filter((_, i) => i % 9 === 4)); // 館內大廳挑幾個（燈的格點，地上站得到）
  return out;
}

/** 點在外框裡、或離外框不到 d 公尺 */
function nearRing(p: Vec2, ring: Vec2[], d: number): boolean {
  return pointInRing(p, ring) || distToPolyline(p, [...ring, ring[0]]) < d;
}

/** 屋頂高：外框最高點的地面＋建築高（跟 buildings.ts 一樣算） */
function roofOf(p: Vec2[], h: number, heightAt: HeightFn): number {
  return Math.max(...p.map(([x, z]) => heightAt(x, z))) + h;
}

/** 走得進去的建築：室內（玩家靠近才畫）＋展場裡的動物（動物載入失敗時室內照樣有，主控台記錯誤） */
async function addInterior(ctx: Ctx, plan: InteriorPlan, bench: { geometry: THREE.BufferGeometry; material: THREE.Material }): Promise<{ colliders: Circle[]; seats: Seat[]; update(dt: number, player?: THREE.Vector3): void }> {
  const room = createInterior(plan, ctx.renderer, ctx.register, bench);
  ctx.scene.add(room.group);
  let herd: Herd | null = null;
  try {
    herd = await createHerd(PANDA, ringArea(plan.exhibit), room.floorAt, ctx.register, INDOOR_SEED, INDOOR_ANIMALS);
    room.group.add(herd.group);
  } catch (e) {
    console.error("室內動物載入失敗，室內照常顯示", e);
  }
  // 室內都不投影：太陽被屋頂和外牆擋住，室內的影子本來就畫不出來，投影只是讓每層陰影多畫一次（手機繪製次數預算）；照樣接收陰影，屋頂的影子才蓋得住室內
  room.group.traverse((o) => { o.castShadow = false; });
  const near = expandRect(bboxOf(plan.outer), INDOOR_SHOW);
  return {
    colliders: room.colliders,
    seats: room.seats,
    update(dt, player) {
      // 沒有玩家（自由鏡頭截圖）就一直畫
      if (player) room.group.visible = player.x >= near.x0 && player.x <= near.x1 && player.z >= near.z0 && player.z <= near.z1;
      if (room.group.visible) herd?.update(dt);
    },
  };
}

/** 遊客：館區範圍內的步道上走動，有幾個坐在長椅上 */
async function addVisitors(ctx: Ctx, peopleReady: Promise<KidKit>, count: number, seats: Seat[]): Promise<Visitors | null> {
  if (count <= 0) return null;
  let kit: KidKit;
  try {
    kit = await peopleReady;
  } catch (e) {
    console.error("遊客載入失敗，館區照常顯示（沒有遊客）", e);
    return null;
  }
  const v = createVisitors(kit, ctx.zonePaths, ctx.rect, ctx.heightAt, count, VISITOR_SEED, seats);
  ctx.scene.add(v.group);
  return v;
}

/** 葉子類材質：登記陰影、掛風、兩面法線一致（順序不能換：登記一定在最前面） */
function foliage(ctx: Ctx, m: THREE.Material, wind: Parameters<typeof applyWind>[1]): void {
  ctx.register(m);
  applyWind(m, wind);
  keepFoliageNormals(m);
}

/** 近處真樹與草叢 */
function addTrees(ctx: Ctx, opt: ZoneOptions, pen: PenSpot | null): { treeSpots: TreeSpot[]; near: Rect; leaves: THREE.MeshStandardMaterial[] } {
  const bark = pbrMaterial(loadPBRSet("bark_brown_02", 1.5, ctx.renderer));
  ctx.register(bark);
  applyWind(bark, { sway: 0.12, height: 11, flutter: 0 });
  const leaves = LEAF_LOOKS.map((l) => leafMaterial(`/tex/leaves/${l.tex}.webp`, ctx.renderer, l.tint));
  leaves.forEach((l) => foliage(ctx, l, { sway: 0.12, height: 11, flutter: 0.03 }));
  const near = expandRect(ctx.rect, TREE_REACH);
  const treeSpots = placeTrees(near, ctx.paths, ctx.rings, ctx.key, { exclude: pen ? penRect(pen) : undefined }) // 圍欄裡不種樹
    .filter((t) => !ctx.plan || !nearRing([t.x, t.z], ctx.plan.outer, CROWN_KEEP)); // 樹冠不能伸進走得進去的建築（室內看得到）
  const trees = createTrees(treeSpots, ctx.heightAt, bark, leaves, opt.cheapGround);
  toDetailLayer(trees);
  ctx.scene.add(trees);

  if (opt.grass) {
    const grassMat = grassMaterial();
    foliage(ctx, grassMat, { sway: 0.05, height: 0.4, flutter: 0 });
    const grass = createGrass(placeGrass(ctx.rect, ctx.zonePaths, ctx.aprons, treeSpots, `${ctx.key}-grass`), ctx.heightAt, grassMat);
    toDetailLayer(grass);
    ctx.scene.add(grass);
  }
  return { treeSpots, near, leaves };
}

/** 長椅、路燈、垃圾桶、灌木、告示牌：先挑好所有位置，後放的避開先放的 */
async function addStreetProps(ctx: Ctx, zones: ZooMap["zones"], treeSpots: TreeSpot[]): Promise<{ lamps: LampRig; signs: THREE.Mesh; benchSpots: PropSpot[]; colliders: Circle[]; landmarks: Landmarks; bench: { geometry: THREE.BufferGeometry; material: THREE.Material } }> {
  const { rect, paths, key, heightAt, plan } = ctx;
  const rings = plan ? [...ctx.rings, offsetRing(plan.landing, 1)] : ctx.rings; // 門外平台前面也不放東西
  const benchSpots = placeAlongPaths(paths, rect, rings, `${key}-bench`);
  const lampSpots = placeAlongPaths(paths, rect, rings, `${key}-lamp`, LAMP_ALONG);
  const binSpots = placeBins(benchSpots, `${key}-bin`, propSpotFilter(rect, paths, rings));
  const propSpots = [...benchSpots, ...lampSpots, ...binSpots];
  const shrubSpots = placeShrubs(rect, paths, ctx.rings, `${key}-shrub`, propSpots, plan ? [plan.door.center] : []);
  const signSpots = placeSigns(key, zones, rect, ctx.zonePaths, rings, [...propSpots, ...shrubSpots, ...treeSpots]);

  const shrubLeaf = leafMaterial(`/tex/leaves/${SHRUB_LEAF.tex}.webp`, ctx.renderer, SHRUB_LEAF.tint);
  foliage(ctx, shrubLeaf, { sway: 0.03, height: 1.2, flutter: 0.02 });
  const shrubs = createShrubs(shrubSpots, heightAt, shrubLeaf);
  toDetailLayer(shrubs);

  const bench = await loadProp("/models/bench.glb");
  ctx.register(bench.material);
  const lamps = createLamps(lampSpots, heightAt, ctx.register);
  await loadSignFont();
  const signs = createSigns(signSpots, heightAt, ctx.renderer, ctx.register);
  ctx.scene.add(shrubs, createProps("bench", bench, benchSpots, heightAt, BENCH_SCALE), lamps.group, createBins(binSpots, heightAt, ctx.register), signs);
  const colliders = propColliders({ benches: benchSpots, lamps: lampSpots, bins: binSpots, signs: signSpots });
  const at = (s: { x: number; z: number }): Vec2 => [s.x, s.z];
  const nameSign = signSpots.find((s) => s.kind === "name");
  const landmarks: Landmarks = {
    nameSign: nameSign ? at(nameSign) : null,
    fingers: signSpots.filter((s) => s.kind === "finger").map(at),
    benches: benchSpots.map(at),
    pen: null, penR: 0, // 圍欄在 addAnimals 之後補上
  };
  return { lamps, signs, benchSpots, colliders, landmarks, bench };
}

/** 遠景樹林：近處真樹外圍到 FAR_REACH，用替身卡片；要等葉子貼圖載好才能拍替身照片 */
async function addFarForest(ctx: Ctx, allPaths: Path[], near: Rect, leaf: THREE.MeshStandardMaterial): Promise<void> {
  const farArea = expandRect(ctx.rect, FAR_REACH);
  const farPaths = allPaths.filter((p) => rectsOverlap(bboxOf(p.p), farArea));
  const farSpots = placeTrees(farArea, farPaths, ctx.rings, `${ctx.key}-far`, { spacing: FAR_SPACING, density: 0.6, exclude: near });
  const leafTex = leaf.map as THREE.Texture;
  await (leafTex.userData.ready as Promise<void>);
  ctx.scene.add(createFarForest(ctx.renderer, treeShape(0), { bark: null, leaves: leafTex, leafTint: leaf.color }, farSpots, ctx.heightAt, ctx.register));
}
