// 路燈的點光源：點光源每多一盞，畫面上每個像素都要多算一次，所以只開少量（數量看畫質），
// 每格挑離鏡頭最近的幾盞路燈掛上。最遠那幾盞依距離淡出，換燈時不會突然跳亮或熄滅。
// 白天整組隱藏（隱藏的光不進著色器計算）；黃昏開燈那一刻著色器會重新編譯一次。
import * as THREE from "three";

const COLOR = "#ffcf96"; // 暖白（約 3000K 的鈉燈／暖色 LED）
const INTENSITY = 320;   // 全亮時的強度（燭光）：Steve 2026-12-01 嫌晚上太暗（原 200）；燈下暖色明顯
const RANGE = 14;      // 照到多遠（公尺）：超過就完全不算，也省效能
const FADE_FROM = 0.7;   // 掛燈的最遠距離乘這個比例之後開始淡出

export interface LampLights {
  setSpots(points: THREE.Vector3[]): void;
  /** 0～1，0 是白天（全部隱藏） */
  setLevel(level: number): void;
  /** 掉幀降級時減少同時開的盞數（不能超過建立時的數量） */
  setCount(n: number): void;
  /** indoors：鏡頭在室內時全部調成 0（點光源不算陰影，會穿牆照亮室內地板；只改強度不改顯示，不重新編譯著色器） */
  update(cameraPos: THREE.Vector3, indoors?: boolean): void;
}

export function createLampLights(scene: THREE.Scene, count: number): LampLights {
  const pool = Array.from({ length: count }, () => {
    const l = new THREE.PointLight(COLOR, 0, RANGE, 2);
    l.visible = false;
    scene.add(l);
    return l;
  });
  let spots: THREE.Vector3[] = [];
  let level = 0, active = count; // active：目前開幾盞（降級後變少），其餘隱藏不進著色器
  const order: { i: number; d: number }[] = [];
  const show = (): void => {
    const on = level > 0 && spots.length > 0;
    pool.forEach((l, k) => { l.visible = on && k < active; });
  };
  return {
    setSpots(p) { spots = p; show(); },
    setLevel(v) { level = v; show(); },
    setCount(n) { active = Math.min(count, Math.max(0, n)); show(); },
    update(cam, indoors = false) {
      if (level <= 0 || active === 0) return;
      if (indoors) { pool.forEach((l) => { l.intensity = 0; }); return; }
      order.length = 0;
      spots.forEach((p, i) => order.push({ i, d: p.distanceTo(cam) }));
      order.sort((a, b) => a.d - b.d);
      // 第 active+1 盞的距離當淡出終點：它下一格可能換進來，換的那一刻兩盞都接近 0
      const cut = order[active]?.d ?? Infinity;
      pool.slice(0, active).forEach((l, k) => {
        const o = order[k];
        if (!o) { l.intensity = 0; return; }
        l.position.copy(spots[o.i]);
        const fade = Number.isFinite(cut) ? 1 - THREE.MathUtils.smoothstep(o.d, cut * FADE_FROM, cut) : 1;
        l.intensity = INTENSITY * level * fade;
      });
    },
  };
}
