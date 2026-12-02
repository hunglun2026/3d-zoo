// 圖層編號（three 的 layers：相機只畫跟自己有共同圖層的物件）。全專案只在這裡定義，不會撞號。
// SKY：霧取天空顏色時，只畫天空（render/fog.ts）
// DETAIL：樹這類多又細的東西；主畫面看得到，但最遠那層陰影不畫（render/light.ts），遠處樹影看不清楚，省很多三角形
// OWN_SHADOW：沒有物件放在這層，只是給陰影相機打開當記號。three 的規則：陰影相機如果只開圖層 0，
//   會改用主相機的圖層設定（WebGLShadowMap 第 293 行），「不畫細節圖層」就失效；多開這層，它才照自己的設定
export const LAYER = { SKY: 1, DETAIL: 2, OWN_SHADOW: 3 } as const;

/** 把物件（含子物件）改放到細節圖層：只在 DETAIL，不在預設圖層 0 */
export function toDetailLayer(obj: { traverse(cb: (o: { layers: { set(n: number): void } }) => void): void }): void {
  obj.traverse((o) => o.layers.set(LAYER.DETAIL));
}
