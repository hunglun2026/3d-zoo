// 夜間燈光：讓晚上的動物園有「夜間開放」的感覺，亮度都跟著路燈的亮度（lamps.ts 的 lampLevel，0＝白天、1＝全黑夜）。
// - 光池：每盞路燈腳下一圈暖光貼在地面，遠處沒分到真的點光源（lampLights.ts）的燈也看得到照亮地面
// - 串燈：相鄰兩盞路燈之間掛一條下垂的小燈泡串（暖白為主、少量彩色）；白天燈泡是不亮的玻璃
// - 星星與月亮：不寫深度，霧（fog.ts）把它們當成天空，不會被霧蓋掉
// - 發光材質：窗戶、告示牌登記進來（addGlow），晚上一起調亮
// 每一樣都是一次繪製（InstancedMesh／Points）。
import * as THREE from "three";
import type { HeightFn } from "./elevation";

const POOL_R = 5;            // 光池半徑（公尺）
const POOL_COLOR = "#ffb862";
const POOL_STRENGTH = 0.35;  // 光池最亮處（加在原本顏色上）：最近幾盞還有真的點光源，太強會過曝
const POOL_LIFT = 0.05;      // 光池離地（公尺）：避免跟地面閃爍重疊
const STRING_GAP = [6, 30] as const; // 兩盞路燈相距這個範圍內才掛串燈（公尺）：太近太擠、太遠代表不在同一條路
const STRING_DROP = 0.35;    // 串燈掛點在燈頭下方多少（公尺）
const SAG = 0.8;             // 串燈中間下垂多少（公尺）
const BULB_STEP = 0.45;      // 燈泡間距（公尺）；低畫質加倍
const BULB_R = 0.05;         // 燈泡半徑（公尺）
const BULB_GLOW = 3.5;       // 夜晚燈泡亮度倍率：要高過柔光門檻才有光暈；6 時靠近鏡頭的燈泡暈成白色大球
const BULB_DAY = "#cfcac0";  // 白天燈泡（乳白玻璃，不亮）
const WARM = "#ffd9a0";      // 暖白燈泡
const COLORS = ["#ff8a8a", "#ffd166", "#8fe388", "#8ab8ff", "#e29bff"]; // 少量彩色燈泡（小朋友喜歡）
const COLOR_SHARE = 0.3;     // 幾成燈泡是彩色
const WIRE = "#2a2a2a";
const STARS = 1400;          // 星星數
const STAR_R = 3000;         // 星空半徑（公尺）：在相機遠平面 8000 以內
const STAR_SIZE = 2.2;       // 星星大小（像素）
const STAR_MIN_UP = 0.08;    // 星星只放在這個仰角以上（地平線附近被霾蓋掉）
const MOON_R = 70;           // 月亮半徑（公尺，放在 STAR_R 遠處，看起來約 2.7°，比真的大，好看）
const MOON_COLOR = "#fff6dc";
const MOON_GLOW = 4;

export interface NightLights {
  group: THREE.Group;
  /** 晚上要一起亮的材質（窗戶、告示牌）：emissiveIntensity 會在 0～max 之間跟著夜晚 */
  addGlow(m: THREE.MeshStandardMaterial, max: number): void;
  /** 其他跟著夜晚程度變的東西（例：館外樹林地面晚上壓暗），setLevel 時一起呼叫 */
  onLevel(fn: (level: number) => void): void;
  /** 夜晚程度 0～1（跟路燈一樣） */
  setLevel(level: number): void;
  /** 每格：星空與月亮跟著相機（月亮方向＝月光方向） */
  update(camera: THREE.Camera, moonDir: THREE.Vector3): void;
}

export function createNightLights(lamps: THREE.Vector3[], heightAt: HeightFn, dense: boolean): NightLights {
  const group = new THREE.Group();
  group.name = "night-lights";
  const pools = createPools(lamps, heightAt);
  const strings = createStrings(lamps, dense ? BULB_STEP : BULB_STEP * 2);
  const sky = createSkyLights();
  group.add(pools.mesh, strings.bulbs, strings.wire, sky.stars, sky.moon);
  const glows: { m: THREE.MeshStandardMaterial; max: number }[] = [];
  const hooks: ((level: number) => void)[] = [];
  return {
    group,
    addGlow(m, max) { glows.push({ m, max }); },
    onLevel(fn) { hooks.push(fn); },
    setLevel(level) {
      pools.setLevel(level);
      strings.setLevel(level);
      sky.setLevel(level);
      for (const g of glows) g.m.emissiveIntensity = g.max * level;
      for (const fn of hooks) fn(level);
    },
    update(camera, moonDir) { sky.follow(camera.position, moonDir); },
  };
}

/** 光池：中間亮、往外淡掉的圓，加法混合貼在地面 */
function createPools(lamps: THREE.Vector3[], heightAt: HeightFn): { mesh: THREE.InstancedMesh; setLevel(l: number): void } {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const mat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c), color: POOL_COLOR, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true,
  });
  const mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(POOL_R, 24).rotateX(-Math.PI / 2), mat, Math.max(1, lamps.length));
  mesh.count = lamps.length;
  const m = new THREE.Matrix4();
  lamps.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, heightAt(p.x, p.z) + POOL_LIFT, p.z)));
  mesh.computeBoundingSphere();
  mesh.castShadow = mesh.receiveShadow = false;
  const warm = new THREE.Color(POOL_COLOR);
  return {
    mesh,
    setLevel(l) { mesh.visible = l > 0; mat.color.copy(warm).multiplyScalar(POOL_STRENGTH * l); },
  };
}

/** 兩點之間下垂的串燈：拋物線近似懸鏈線；回傳燈泡位置與電線線段 */
function hang(a: THREE.Vector3, b: THREE.Vector3, step: number, bulbs: THREE.Vector3[], wire: number[]): void {
  const len = a.distanceTo(b), n = Math.max(2, Math.round(len / step));
  let prev: THREE.Vector3 | null = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= SAG * 4 * t * (1 - t);
    if (i > 0 && i < n) bulbs.push(p.clone().setY(p.y - BULB_R)); // 燈泡掛在電線下面一點
    if (prev) wire.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
    prev = p;
  }
}

function createStrings(lamps: THREE.Vector3[], step: number): { bulbs: THREE.InstancedMesh; wire: THREE.LineSegments; setLevel(l: number): void } {
  const spots: THREE.Vector3[] = [], wire: number[] = [];
  for (let i = 0; i + 1 < lamps.length; i++) {
    const a = lamps[i], b = lamps[i + 1], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d < STRING_GAP[0] || d > STRING_GAP[1]) continue; // 路燈是沿著每條路依序排的；跳到另一條路時距離會很大
    hang(a.clone().setY(a.y - STRING_DROP), b.clone().setY(b.y - STRING_DROP), step, spots, wire);
  }
  const mat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(BULB_R, 8, 6), mat, Math.max(1, spots.length));
  bulbs.count = spots.length;
  const m = new THREE.Matrix4(), on: THREE.Color[] = [];
  spots.forEach((p, i) => {
    bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
    // 固定的「亂數」：照位置算，每次載入一樣
    const r = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453) % 1;
    on.push(new THREE.Color(r < COLOR_SHARE ? COLORS[Math.floor((r / COLOR_SHARE) * COLORS.length)] : WARM));
  });
  bulbs.computeBoundingSphere();
  bulbs.castShadow = bulbs.receiveShadow = false;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  const wireLine = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: WIRE }));
  const day = new THREE.Color(BULB_DAY), c = new THREE.Color();
  const setLevel = (l: number): void => {
    on.forEach((col, i) => bulbs.setColorAt(i, c.copy(day).lerp(col.clone().multiplyScalar(BULB_GLOW), l)));
    if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
  };
  setLevel(0);
  return { bulbs, wire: wireLine, setLevel };
}

/** 星空與月亮：都不寫深度（霧把它們當天空），夜晚才看得到 */
function createSkyLights(): { stars: THREE.Points; moon: THREE.Mesh; setLevel(l: number): void; follow(at: THREE.Vector3, moonDir: THREE.Vector3): void } {
  const pos: number[] = [], col: number[] = [];
  let seed = 7;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < STARS; i++) {
    const y = STAR_MIN_UP + (1 - STAR_MIN_UP) * rnd() ** 0.7; // 頭頂多一點
    const a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * STAR_R, y * STAR_R, Math.sin(a) * r * STAR_R);
    const b = 0.35 + 0.65 * rnd() ** 3; // 大多暗、少數亮
    col.push(b, b, b * (0.9 + 0.2 * rnd()));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const starMat = new THREE.PointsMaterial({ size: STAR_SIZE, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false });
  const stars = new THREE.Points(g, starMat);
  const moonMat = new THREE.MeshBasicMaterial({ color: MOON_COLOR, depthWrite: false, fog: false, transparent: true });
  const moon = new THREE.Mesh(new THREE.CircleGeometry(MOON_R, 32), moonMat);
  stars.frustumCulled = moon.frustumCulled = false; // 跟著相機走，包圍球沒意義
  const moonColor = new THREE.Color(MOON_COLOR).multiplyScalar(MOON_GLOW);
  return {
    stars, moon,
    setLevel(l) {
      stars.visible = moon.visible = l > 0;
      starMat.opacity = l;
      moonMat.opacity = l;
      moonMat.color.copy(moonColor);
    },
    follow(at, moonDir) {
      stars.position.copy(at);
      moon.position.copy(at).addScaledVector(moonDir, STAR_R * 0.98);
      moon.lookAt(at);
    },
  };
}
