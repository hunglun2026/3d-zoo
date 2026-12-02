// 葉團貼圖的縮小版（mipmap）自己做：維持「不透明的比例」不變。
// 原因：葉團圖約 52% 不透明，GPU 自動縮小時透明度會被平均到 0.5 附近，剛好跨過 alphaTest 0.5，
// 遠處的卡片可能整片變實心或整片消失；自己做縮小版，遠處樹冠的疏密才跟近處一致。
// （樹頂的灰色圓膜不是這個原因，是朝天卡片反射天空，見 materials.ts 的 leafMaterial）
// 做法：每一層先縮小一半，再找一個倍率乘上透明度，讓「超過 0.5 的像素比例」跟原圖一樣。
import * as THREE from "three";

const ALPHA_TEST = 0.5;

function coverage(data: Uint8ClampedArray, scale: number): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if ((data[i] / 255) * scale >= ALPHA_TEST) n++;
  return n / (data.length / 4);
}

/** 找倍率讓這一層的不透明比例接近 target（二分搜尋） */
function fitScale(data: Uint8ClampedArray, target: number): number {
  let lo = 0, hi = 4;
  for (let k = 0; k < 16; k++) {
    const mid = (lo + hi) / 2;
    if (coverage(data, mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function loadLeafTexture(url: string, anisotropy: number): THREE.Texture {
  const tex = new THREE.Texture();
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = false; // 縮小版自己給
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const img = new Image();
  let done: () => void = () => {}, fail: (e: Error) => void = () => {};
  // 遠景替身要等葉子載好才能拍照；載入失敗要讓等的人知道，不然館區永遠載不完、也不會顯示錯誤
  tex.userData.ready = new Promise<void>((res, rej) => { done = res; fail = rej; });
  img.onload = () => {
    const levels: HTMLCanvasElement[] = [];
    let w = img.width, h = img.height, src: CanvasImageSource = img, target = 0;
    while (true) {
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const g = cv.getContext("2d", { willReadFrequently: true });
      if (!g) throw new Error("無法建立葉團貼圖畫布");
      g.drawImage(src, 0, 0, w, h);
      const id = g.getImageData(0, 0, w, h);
      if (levels.length === 0) target = coverage(id.data, 1);
      else {
        const s = fitScale(id.data, target);
        for (let i = 3; i < id.data.length; i += 4) id.data[i] = Math.min(255, id.data[i] * s);
        g.putImageData(id, 0, 0);
      }
      levels.push(cv);
      if (w === 1 && h === 1) break;
      src = cv; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    }
    tex.image = levels[0];
    tex.mipmaps = levels;
    tex.needsUpdate = true;
    done();
  };
  img.onerror = () => fail(new Error(`葉團貼圖載入失敗：${url}`));
  img.src = url;
  return tex;
}
