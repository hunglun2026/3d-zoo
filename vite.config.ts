import { defineConfig } from "vite";

// 單頁應用。three 與 postprocessing 各自拆成獨立區塊，瀏覽器快取更有效。
export default defineConfig({
  build: {
    target: "es2022",
    // Vite 8（rolldown）的 manualChunks 只收函式，舊的物件寫法會讓打包直接失敗
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/node_modules[\\/]three[\\/]/.test(id)) return "three";
          if (/node_modules[\\/](postprocessing|n8ao)[\\/]/.test(id)) return "post";
          return undefined;
        },
      },
    },
  },
});
