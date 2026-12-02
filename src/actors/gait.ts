// 量步伐（測試用）：不看畫面 FPS，用固定時間步把動作播一段，量「踩地那隻腳相對身體往後退多快」。
// 身體用這個速度前進，腳剛好不滑；除以 Person.stride 就是 CLIP_SPEED 該填的值。
// 在畫面上邊走邊量會受 FPS 影響（公司電腦 27～48 FPS 時同一版量兩次差 0.1 以上），所以改用這個。
import * as THREE from "three";
import { CLIP_SPEED, makeKid, type KidKit, type Look, type MovingClip } from "./kids";

const STEP = 1 / 120;        // 固定時間步（秒）
const WARMUP = 1;            // 先播這麼久再開始量（秒）
const CYCLES = 3;            // 量幾個動作循環
const LEGS = ["leg-left", "leg-right"]; // 小人的腿是一整根：著地點是腿骨頭的末端（腳底），兩隻腳取低的那個
const GROUND_BAND = 0.025;   // 比最低點高不到這麼多（公尺，大人尺寸）才算踩在地上

/** off：量到的 CLIP_SPEED 跟程式裡設定的差幾成（0.03＝設定偏小 3%，動作播太快、腳往後滑） */
export interface GaitResult { natural: number; stride: number; clipSpeed: number; off: number; samples: number }

export function measureGait(kit: KidKit, look: Look, clip: MovingClip): GaitResult {
  const p = makeKid(kit, look);
  // 腳底＝腿骨頭往下一個「腿長」（綁定姿勢裡腿從骨頭位置直直往下到地面）
  const points = LEGS.map((n) => {
    const b = p.root.getObjectByName(n);
    if (!b) throw new Error(`小人沒有 ${n}`);
    return { b, tip: new THREE.Vector3(0, -b.position.y, 0) };
  });
  p.play(clip, 1);
  for (let t = 0; t < WARMUP; t += STEP) p.update(STEP);

  const duration = kit.clips.get(clip)?.duration ?? 1;
  const v = new THREE.Vector3();
  const rec: { y: number; vz: number }[] = [];
  let prev: { i: number; z: number } | null = null;
  for (let t = 0; t < duration * CYCLES; t += STEP) {
    p.update(STEP);
    p.root.updateMatrixWorld(true);
    let low = 0, lowY = Infinity, lowZ = 0;
    points.forEach(({ b, tip }, i) => { v.copy(tip).applyMatrix4(b.matrixWorld); if (v.y < lowY) { low = i; lowY = v.y; lowZ = v.z; } });
    if (prev && prev.i === low) rec.push({ y: lowY, vz: (lowZ - prev.z) / STEP }); // 人物面向 +z
    prev = { i: low, z: lowZ };
  }
  p.dispose();

  const minY = Math.min(...rec.map((r) => r.y));
  // 踩地的腳一定相對身體往後移（vz < 0）：小人的腿是一整根、沒膝蓋，往前擺的腳經過身體正下方時也一樣低，
  // 只看高度會抓到往前擺的腳（小跑、衝刺量出負值）
  const grounded = rec.filter((r) => r.y < minY + GROUND_BAND * p.scale && r.vz < 0);
  const natural = -grounded.reduce((s, r) => s + r.vz, 0) / grounded.length;
  const clipSpeed = natural / p.stride;
  return { natural, stride: p.stride, clipSpeed, off: clipSpeed / CLIP_SPEED[clip] - 1, samples: grounded.length };
}
