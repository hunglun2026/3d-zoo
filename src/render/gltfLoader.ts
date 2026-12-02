// 全專案共用的 glTF 載入器：裝好 meshopt 解壓（gltf-transform optimize --compress meshopt 壓過的模型要它才讀得出來）。
// 沒壓過的模型照樣讀得到，所以人物、小物件、動物都用這一個。
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export function createGltfLoader(): GLTFLoader {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}
