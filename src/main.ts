// 3d-zoo 入口：建立畫面引擎、天空、光、後處理與場景，跑每格更新。
// 預設第三人稱玩家（actors/player.ts）；#cam=free 改用 OrbitControls 自由看。網址 #zone=panda 指定館區（預設大貓熊館）。
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { pickTier, lowerTier, tierFixed, FPS_TARGET, type Tier } from "./render/quality";
import { createSky } from "./render/sky";
import { createLight } from "./render/light";
import { createPost, gradeForAltitude } from "./render/post";
import { loadEnvironment, setEnvironmentByAltitude } from "./render/environment";
import { createFog } from "./render/fog";
import { windTime } from "./render/wind";
import { createLampLights } from "./render/lampLights";
import { directLightFor, type DirectLight } from "./render/sunlight";
import type { ZoneWorld } from "./world/zoneScene";
import { LAYER } from "./render/layers";
import { TERRAIN_FAR } from "./world/terrain";
import { expandRect } from "./data/geom";
import { loadZooMap } from "./data/zooMap";
import { hashParam } from "./data/hashParams";
import { buildZone } from "./world/zoneScene";
import { createHills } from "./world/hills";
import { loadFacadeAtlas } from "./world/facade";
import { createWalker, type Walker } from "./actors/walker";
import { measureGait } from "./actors/gait";
import { peekHandoff } from "./game/handoff";
import { HUD_TEXT } from "./ui/hudText";
import { ZONE_NAMES } from "./data/zoneNames";

const FREE_CAM_MAX = 400; // 自由鏡頭最遠拉到離目標幾公尺

const canvas = document.getElementById("gl") as HTMLCanvasElement;
const statEl = document.getElementById("stat") as HTMLElement;
let tier: Tier = pickTier();

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.info.autoReset = false; // 後處理一格會畫好幾次，統計要自己在每格開頭歸零才算得到總數
renderer.setPixelRatio(Math.min(devicePixelRatio, tier.pixelRatio));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping; // 色調映射交給後處理的 AgX
if (tier.shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; } // three r18x 移除了 PCFSoftShadowMap（會自動退回 PCF 並印警告）

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 8000);
camera.position.set(0, 3.2, 14);
camera.layers.enable(LAYER.DETAIL); // 主畫面要看得到樹（細節圖層，見 render/layers.ts）

const skyRig = createSky(scene);
const light = createLight(scene, camera, tier);
const fogRig = createFog(renderer, scene, camera, skyRig);
const post = createPost(renderer, scene, camera, tier, fogRig.effect);
const lampLights = createLampLights(scene, tier.lampLights);
let world: ZoneWorld | null = null;

// 預設是玩家模式（第三人稱走路）；網址 #cam=free 是自由鏡頭（截圖腳本、除錯用），玩家載入失敗也退回自由鏡頭
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.495;
controls.maxDistance = FREE_CAM_MAX; // 再拉遠館區就被霧吃掉，也會看到地形盡頭
let walker: Walker | null = null;

const zoneKey = hashParam("zone") ?? "panda";
document.documentElement.dataset.zone = zoneKey; // 測試等「換到某館區的新頁面」用（換館區會整頁重新載入）
const going = peekHandoff(); // 從別的館區走過來：載入畫面接著淡出時的「前往〇〇…」
if (going?.zone === zoneKey) { const el = document.getElementById("load"); if (el) el.textContent = HUD_TEXT.map.going.replace("{名}", ZONE_NAMES[going.zone]?.name ?? going.zone); }
addEventListener("hashchange", () => location.reload()); // 畫質與館區只在啟動時讀，改了網址參數就重新載入
const zoneReady = Promise.all([loadZooMap("/data/zoo-map.json"), loadFacadeAtlas("/tex/facade/atlas.json")]).then(async ([map, atlas]) => {
  const zone = await buildZone(scene, renderer, (m) => light.setupMaterial(m), map, atlas, zoneKey, { grass: tier.grass, visitors: tier.visitors, nightDetail: tier.name !== "low", cheapGround: tier.name !== "high" });
  fogRig.setBounds(expandRect(zone.rect, TERRAIN_FAR)); // 地形盡頭前霧要補滿
  scene.add(createHills(zone.center, zone.rect, TERRAIN_FAR, zone.heightAt, fogRig.cube)); // 四周的山（自己算霧，見 hills.ts）
  lampLights.setSpots(zone.lamps.lights);
  world = zone;
  applyTime();
  const [cx, cz] = zone.center;
  // 直向手機畫面窄，左右看得到的範圍小，鏡頭要退遠一點才看得到整個館區（以 16:10 為準）
  const k = Math.max(1, 1.6 / camera.aspect) ** 0.7;
  const ox = 45 * k, oz = 60 * k;
  controls.target.set(cx, zone.heightAt(cx, cz) + 3, cz);
  camera.position.set(cx + ox, zone.heightAt(cx + ox, cz + oz) + 22 * k, cz + oz);
  controls.update();
  if (hashParam("cam") !== "free") walker = await createWalker(zone, map, scene, camera, canvas);
  controls.enabled = !walker;
  return zone;
});

const envReady = loadEnvironment(renderer, scene, "/hdr/kloofendal_48d_partly_cloudy_puresky_1k.hdr");

const moon: DirectLight = { dir: new THREE.Vector3(0, 1, 0), color: new THREE.Color(), intensity: 0 };

function applyTime(): void {
  skyRig.refresh();
  light.setSun(skyRig.sunDir, skyRig.altDeg);
  setEnvironmentByAltitude(scene, skyRig.altDeg);
  post.setGrade(gradeForAltitude(skyRig.altDeg));
  fogRig.update();
  const level = world ? world.lamps.setSun(skyRig.altDeg) : 0;
  lampLights.setLevel(level);
  world?.night.setLevel(level);
  directLightFor(skyRig.sunDir, skyRig.altDeg, moon); // 晚上算出來的就是月光方向，月亮擺在那裡
}
applyTime();
setInterval(applyTime, 5000); // 太陽慢慢走，五秒更新一次就夠

function resize(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, tier.pixelRatio));
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight);
}
addEventListener("resize", resize);
resize();

// 掉幀自動降級：前 4 秒不算（剛載入），之後每 2.5 秒量一次平均 FPS，低於 FPS_TARGET 就降一級（網址指定畫質時不降）
let last = performance.now(), warm = 0, fpsT = 0, fpsN = 0, fps = 60;
const LOCK_MS = 1000 / 30 - 4; // 鎖 30 FPS 時，離上一格不到這麼久就先不畫（留 4 毫秒誤差，60Hz 螢幕剛好每兩次更新畫一格）
function frame(now: number): void {
  if (tier.lock30 && now - last < LOCK_MS) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  warm += dt;
  if (warm > 4) {
    fpsT += dt; fpsN++;
    if (fpsT >= 2.5) {
      fps = fpsN / fpsT; fpsT = fpsN = 0;
      if (fps < FPS_TARGET && !tierFixed()) { const lower = lowerTier(tier, devicePixelRatio); if (lower) { tier = lower; post.apply(tier); lampLights.setCount(tier.lampLights); resize(); } }
    }
  }
  windTime.value += dt;
  world?.update(dt, walker && !walker.chooser.isOpen ? walker.player.position : undefined); // 遊客看到玩家擋路會停（選角色時不算）
  renderer.info.reset();
  if (walker) walker.update(dt); else controls.update();
  skyRig.update(camera);
  light.update();
  lampLights.update(camera.position, !!world && world.ceilingAt(camera.position.x, camera.position.z) < Infinity);
  world?.night.update(camera, moon.dir);
  post.render(dt);
  statEl.textContent = `${fps.toFixed(0)} FPS　畫質 ${tier.name}${tier.ao ? "+AO" : ""}×${renderer.getPixelRatio().toFixed(2)}　太陽 ${skyRig.altDeg.toFixed(0)}°　三角形 ${(renderer.info.render.triangles / 1000).toFixed(0)}k　繪製 ${renderer.info.render.calls}${walker ? "　" + walker.input.debug : ""}`;
  requestAnimationFrame(frame);
}

Promise.all([envReady, zoneReady]).then(([, zone]) => {
  debug.zone = zone;
  document.getElementById("load")?.classList.add("done");
  walker?.intro();
  document.documentElement.dataset.ready = "1";
  requestAnimationFrame(frame);
}).catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  const el = document.getElementById("load");
  if (el) el.textContent = `載入失敗：${msg}`;
  document.documentElement.dataset.ready = "error";
  console.error(e);
});

const debug: Record<string, unknown> = { THREE, renderer, scene, camera, controls, applyTime, post, light, sky: skyRig, lampLights, measureGait, get tier() { return tier; }, get walker() { return walker; } };
(window as unknown as { __z: unknown }).__z = debug; // 測試與除錯用
