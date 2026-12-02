// 發光、可以撿的小東西：尋寶集章的「章」（圓徽章，正面大貓熊臉＋館區代表色外圈）與滑板挑戰的「星星」。
// 會轉、上下浮動，地上一圈淡淡的光；撿走時彈一下再消失。東西本身一個 InstancedMesh、光圈一個，共 2 次繪製。
// 只管樣子與動畫；撿到沒有、記錄在 game/stampFlow.ts、game/challengeFlow.ts。
import * as THREE from "three";

export type PickupKind = "stamp" | "star";

const HOVER = 1.0;        // 離地多高（公尺）：小朋友（1.0 公尺高）看過去在眼睛的高度
const BOB = 0.12;         // 上下浮動幅度（公尺）
const SPIN = 1.6;         // 轉的速度（弧度／秒）
const POP_TIME = 0.35;    // 撿到後彈一下的時間（秒）
const GLOW_R = 0.9;       // 地上光圈半徑（公尺）
const STAMP_SEE = 15;     // 章的光圈在幾公尺內才出現（遠處不提示，要自己找）
const LOOK: Record<PickupKind, { size: number; glow: string; emissive: number }> = {
  stamp: { size: 0.34, glow: "#ffe9a8", emissive: 0.35 },
  star: { size: 0.3, glow: "#ffd75a", emissive: 0.7 },
};

export interface Pickups {
  group: THREE.Group;
  readonly count: number;
  /** 撿走第 i 個（彈一下再消失；instant：直接消失，載入時已經撿過的） */
  take(i: number, instant?: boolean): void;
  /** 全部重新出現（滑板挑戰重來） */
  reset(): void;
  /** 每格：轉、浮、彈；player：玩家位置（章離太遠不顯示光圈） */
  update(dt: number, player: THREE.Vector3): void;
}

/** ground：每個的地面位置；ring：章外圈的顏色（館區代表色） */
export function createPickups(kind: PickupKind, ground: THREE.Vector3[], ring: string): Pickups {
  const look = LOOK[kind];
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: kind === "star" ? 0.3 : 0 });
  if (kind === "stamp") {
    const tex = drawStamp(ring);
    mat.map = tex; mat.emissiveMap = tex; mat.emissive.set("#ffffff");
  } else {
    mat.color.set("#ffcf3a"); mat.emissive.set("#b07d00");
  }
  mat.emissiveIntensity = look.emissive;
  const things = new THREE.InstancedMesh(kind === "stamp" ? stampGeometry(look.size) : starGeometry(look.size), mat, ground.length);
  const glow = new THREE.InstancedMesh(
    new THREE.CircleGeometry(GLOW_R, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: look.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    ground.length,
  );
  things.name = `pickups-${kind}`;
  const group = new THREE.Group();
  group.add(glow, things);
  const state = ground.map((_, i) => ({ taken: false, pop: 0, phase: i * 1.7 }));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let time = 0;
  const api: Pickups = {
    group,
    count: ground.length,
    take(i, instant = false) { if (state[i] && !state[i].taken) { state[i].taken = true; state[i].pop = instant ? 0 : POP_TIME; } },
    reset() { state.forEach((st) => { st.taken = false; st.pop = 0; }); },
    update(dt, player) {
      time += dt;
      ground.forEach((g, i) => {
        const st = state[i];
        if (st.pop > 0) st.pop = Math.max(0, st.pop - dt);
        // 撿到：先放大一點再縮成 0；沒撿到：1
        const k = st.taken ? (st.pop > 0 ? Math.sin((st.pop / POP_TIME) * Math.PI) * 1.6 : 0) : 1;
        p.set(g.x, g.y + HOVER + Math.sin(time * 2 + st.phase) * BOB + (st.taken ? (POP_TIME - st.pop) * 1.5 : 0), g.z);
        q.setFromAxisAngle(up, time * SPIN + st.phase);
        things.setMatrixAt(i, m.compose(p, q, s.setScalar(k)));
        const near = kind === "star" || Math.hypot(player.x - g.x, player.z - g.z) < STAMP_SEE;
        const gk = st.taken || !near ? 0 : 0.85 + Math.sin(time * 3 + st.phase) * 0.15;
        glow.setMatrixAt(i, m.compose(p.set(g.x, g.y + 0.04, g.z), q.identity(), s.setScalar(gk)));
      });
      things.instanceMatrix.needsUpdate = true;
      glow.instanceMatrix.needsUpdate = true;
    },
  };
  api.update(0, ground[0] ?? new THREE.Vector3());
  return api;
}

/** 薄圓餅，正面朝 +z（圓柱轉 90 度，兩個圓面貼圖案） */
function stampGeometry(r: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, 0.06, 32).rotateX(Math.PI / 2);
}

/** 五角星，有一點厚度 */
function starGeometry(r: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
    if (i) shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  return new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 }).center();
}

/** 章的圖案：外圈館區代表色、米白底、大貓熊臉（256×256） */
function drawStamp(ring: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas，畫不了章");
  const dot = (x: number, y: number, r: number, color: string): void => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  const ellipse = (x: number, y: number, rx: number, ry: number, rot: number, color: string): void => {
    g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill();
  };
  g.fillStyle = ring; g.fillRect(0, 0, 256, 256);
  dot(128, 128, 104, "#f6f1e4");
  const ink = "#2b2b2e";
  dot(78, 78, 26, ink); dot(178, 78, 26, ink);       // 耳朵
  dot(128, 136, 62, "#ffffff");                       // 臉
  ellipse(103, 130, 15, 21, 0.5, ink); ellipse(153, 130, 15, 21, -0.5, ink); // 眼罩
  dot(106, 128, 5, "#ffffff"); dot(150, 128, 5, "#ffffff");                 // 眼睛反光
  ellipse(128, 160, 10, 7, 0, ink);                   // 鼻子
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 光圈：中間亮、往外淡掉的圓（64×64） */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (!g) throw new Error("瀏覽器不支援 canvas，畫不了光圈");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
