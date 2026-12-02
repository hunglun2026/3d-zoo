// 跳舞動作（給 Kenney Mini Characters 方塊小人用）：程式寫的三支循環舞，不用外部動作檔。
// 寫法：每支舞是「第幾拍 → 姿勢」的函式，按固定影格率取樣成關鍵影格；函式是週期的，所以第一格＝最後一格，循環接得起來。
// 骨架（7 根）：root（腳底）、leg-left／leg-right（髖）、torso（腰）、arm-left／arm-right（肩）、head（脖子）。
// 方向：人面向 +z，+x 是人的左邊。注意綁定姿勢是 T 字：骨頭旋轉全是單位四元數時兩手水平伸直，
// Kenney 自己的站姿（idle）是兩手往下 45°，這裡的「放下」照它。
import * as THREE from "three";

const BPM = 120;          // 每分鐘拍數：兒歌常見的速度，一拍 0.5 秒，小學生跟得上
const SAMPLE_FPS = 30;    // 取樣影格率（格／秒）：動作都是平滑曲線，30 格夠順，檔案也小
// 手的方向用（往外, 往上, 往前）表示，左右自動鏡像；放下＝往外 1、往下 1（往下 45°，同 Kenney 站姿）
const ARM_REST: Dir = [1, -1, 0];
// 頭很大（寬 ±0.227、從 0.343 起），手臂長約 0.28、肩在 0.288：手舉超過水平約 35° 會插進頭，所以舉手最多到這裡
const ARM_UP_MAX: Dir = [1, 0.7, 0.15];

// 舞一：左右搖擺＋拍手
const D1_BEATS = 4;       // 一個循環 4 拍（2 秒）
const D1_SWAY = 12;       // 身體左右傾的角度（度）
const D1_HEAD = 10;       // 頭往反方向歪（度），比較可愛
const D1_BOB = 0.016;     // 拍手時整個人往上彈的高度（模型單位，腿長約 0.176）
const D1_TAP = 7;         // 拍手時另一腳往外點（度）；腳外轉內側角會往下約 0.01，所以要有上面的彈跳墊著
// 舞二：舉手揮動＋原地小跳
const D2_BEATS = 4;
const D2_HOP = 0.06;      // 跳的高度（模型單位）：約三分之一腿長，看得出在跳又不會飛走
const D2_AIR = 0.6;       // 每拍在空中的比例：剩下的時間踩在地上，落地才有頓點
const D2_WAVE = 0.45;     // 手左右揮的幅度（方向分量）
const D2_SPLAY = 8;       // 跳到最高時兩腳往外張（度）
// 舞三：手畫圓＋轉一圈
const D3_BEATS = 8;       // 一個循環 8 拍（4 秒）：前 4 拍畫圓、後 4 拍轉圈
const D3_CIRCLE = 0.45;   // 手畫圓的半徑（方向分量）
const D3_CIRCLE_BEATS = 2;// 畫一圈要幾拍
const D3_SPIN_FROM = 4;   // 第幾拍開始轉
const D3_SPIN_BEATS = 3.5;// 轉一圈用幾拍（剩半拍收回來接畫圓）
const D3_HOP = 0.03;      // 轉圈時輕輕離地的高度（模型單位）

type Dir = [out: number, up: number, fwd: number];
type Angles = [lean: number, turn: number, tilt: number]; // 度：往前傾、往左轉、往左歪
type Leg = [fwd: number, out: number];                    // 度：腳往前踢、往外張
interface Pose {
  y?: number; turn?: number;   // 整個人：離地高度（模型單位）、往左轉（度）
  body?: Angles; head?: Angles;
  armL?: Dir; armR?: Dir; legL?: Leg; legR?: Leg;
}
const BONES = ["root", "torso", "head", "arm-left", "arm-right", "leg-left", "leg-right"] as const;
type Bone = typeof BONES[number];

const D = THREE.MathUtils.DEG2RAD;
const TAU = Math.PI * 2;
const smooth = (x: number): number => { const c = THREE.MathUtils.clamp(x, 0, 1); return c * c * (3 - 2 * c); };
const mix = (a: Dir, b: Dir, w: number): Dir => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];

/** 傾、轉、歪（度）→ 四元數。往左歪＝繞 z 負轉（頭往 +x 倒） */
function angleQuat(a: Angles = [0, 0, 0]): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0] * D, a[1] * D, -a[2] * D, "YXZ"));
}
/** 手的方向 → 四元數：把綁定時水平伸直的手臂轉到指定方向（右手鏡像 x） */
function armQuat(dir: Dir, side: 1 | -1): THREE.Quaternion {
  const to = new THREE.Vector3(dir[0] * side, dir[1], dir[2]).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(side, 0, 0), to);
}
/** 腳：往前踢＝繞 x 負轉（腳底往 +z）；往外張＝左腳繞 z 正轉、右腳鏡像 */
function legQuat(leg: Leg = [0, 0], side: 1 | -1): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(-leg[0] * D, 0, leg[1] * D * side, "XYZ"));
}
function poseQuats(p: Pose): Record<Bone, THREE.Quaternion> {
  return {
    root: angleQuat([0, p.turn ?? 0, 0]), torso: angleQuat(p.body), head: angleQuat(p.head),
    "arm-left": armQuat(p.armL ?? ARM_REST, 1), "arm-right": armQuat(p.armR ?? ARM_REST, -1),
    "leg-left": legQuat(p.legL, 1), "leg-right": legQuat(p.legR, -1),
  };
}

/** 依拍取樣姿勢函式，做成循環動作：每根骨頭一條旋轉軌道＋root 位置軌道 */
function sampleClip(name: string, beats: number, poseAt: (beat: number) => Pose): THREE.AnimationClip {
  const duration = beats * 60 / BPM;
  const frames = Math.round(duration * SAMPLE_FPS);
  const times: number[] = [];
  const pos: number[] = [];
  const rot = new Map<Bone, number[]>(BONES.map((b) => [b, []]));
  for (let i = 0; i <= frames; i++) {
    const t = (i / frames) * duration;
    const beat = i === frames ? 0 : (t * BPM) / 60; // 最後一格直接用第一格的姿勢，保證接得起來
    const pose = poseAt(beat);
    const q = poseQuats(pose);
    times.push(t);
    pos.push(0, pose.y ?? 0, 0);
    for (const b of BONES) rot.get(b)!.push(q[b].x, q[b].y, q[b].z, q[b].w);
  }
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack("root.position", times, pos)];
  for (const b of BONES) tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, rot.get(b)!));
  return new THREE.AnimationClip(name, duration, tracks);
}

/** 舞一：每兩拍往左再往右搖，搖到最邊拍一次手（兩手在胸前碰），另一腳往外點 */
function dance1(beat: number): Pose {
  const s = Math.sin(Math.PI * beat);          // 左右搖：+1 左、-1 右，一拍搖到一邊
  const clap = Math.pow(Math.abs(s), 4);       // 搖到最邊才合掌（次方讓合掌短促、有拍點）
  const open: Dir = [0.9, -0.2, 0.8];          // 手打開：斜前方
  const shut: Dir = [-0.1, -0.05, 1];          // 合掌：往前、稍微往內
  const arm = mix(open, shut, clap);
  const tapL = s < 0 ? clap * D1_TAP : 0;      // 往右搖時左腳點出去
  const tapR = s > 0 ? clap * D1_TAP : 0;
  return {
    y: D1_BOB * clap,
    body: [3 * clap, 0, D1_SWAY * s],
    head: [-4 * clap, 0, -D1_HEAD * s],
    armL: arm, armR: arm,
    legL: [0, tapL], legR: [0, tapR],
  };
}

/** 舞二：每拍原地小跳，兩手舉高左右揮（兩拍揮一次），身體跟著歪 */
function dance2(beat: number): Pose {
  const f = beat % 1;
  const air = f < D2_AIR ? f / D2_AIR : 0;     // 這拍在空中的進度（0～1），其餘時間踩地
  const hop = 4 * air * (1 - air);             // 拋物線：起跳、最高、落地
  const w = Math.sin(Math.PI * beat);          // 揮手：+1 往左、-1 往右
  const lean = (d: number): Dir => [ARM_UP_MAX[0] + D2_WAVE * d, ARM_UP_MAX[1] - 0.3 * Math.abs(d), ARM_UP_MAX[2]];
  return {
    y: D2_HOP * hop,
    body: [-3 * hop, 0, 8 * w],
    head: [0, 12 * w, -6 * w],
    armL: lean(w), armR: lean(-w),             // 往左揮時左手往外倒、右手往頭靠
    legL: [4 * hop, D2_SPLAY * hop], legR: [-4 * hop, D2_SPLAY * hop],
  };
}

/** 舞三：前 4 拍兩手在胸前畫圓（左右鏡像），後 4 拍張開雙手轉一圈、輕輕離地，最後半拍收回來 */
function dance3(beat: number): Pose {
  const phi = (TAU * beat) / D3_CIRCLE_BEATS;
  const circle: Dir = [0.35 + D3_CIRCLE * Math.cos(phi), D3_CIRCLE * Math.sin(phi), 1];
  const spread: Dir = [1, 0.25, 0.1];          // 轉圈時兩手張開
  const k = (beat - D3_SPIN_FROM) / D3_SPIN_BEATS; // 轉圈進度（0～1）
  const w = smooth((beat - D3_SPIN_FROM + 0.5) * 2) * (1 - smooth((beat - D3_BEATS + 0.5) * 2)); // 張手的比重
  const spin = smooth(k);
  const bob = Math.abs(Math.sin(Math.PI * beat)) * (1 - w); // 畫圓時每拍點頭
  return {
    y: D3_HOP * Math.sin(Math.PI * THREE.MathUtils.clamp(k, 0, 1)),
    turn: (360 * spin) % 360,
    body: [4 * bob, 0, 6 * Math.sin(phi) * (1 - w)],
    head: [8 * bob - 6 * w, 0, 0],
    armL: mix(circle, spread, w), armR: mix(circle, spread, w),
  };
}

/** 三支循環舞：dance1 搖擺拍手（2 秒）、dance2 舉手小跳（2 秒）、dance3 畫圓轉圈（4 秒） */
export function makeDances(): THREE.AnimationClip[] {
  return [
    sampleClip("dance1", D1_BEATS, dance1),
    sampleClip("dance2", D2_BEATS, dance2),
    sampleClip("dance3", D3_BEATS, dance3),
  ];
}
