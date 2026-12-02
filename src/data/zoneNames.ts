// 館區的中文名稱與代表色（跟 lun-zoo 的 public/js/zones.js 一致；地圖資料 zoo-map.json 只有代號）。
// 改了名稱要重跑 tools/make-font.py，告示牌的字型才有新字。
export const ZONE_NAMES: Record<string, { name: string; color: string }> = {
  panda: { name: "大貓熊館", color: "#3a8fd9" },
  kids: { name: "兒童動物區", color: "#e8873a" },
  taiwan: { name: "臺灣動物區", color: "#2f8f5b" },
  pangolin: { name: "穿山甲館", color: "#8a6a3d" },
  rainforest: { name: "熱帶雨林區", color: "#1f6f43" },
  bird: { name: "鳥園區", color: "#d9a21f" },
  reptile: { name: "兩棲爬蟲動物館", color: "#6b8e23" },
  insect: { name: "昆蟲館", color: "#b455a0" },
  africa: { name: "非洲動物區", color: "#c9822b" },
  desert: { name: "沙漠動物區", color: "#c8a45a" },
  australia: { name: "澳洲動物區", color: "#d9623b" },
  temperate: { name: "溫帶動物區", color: "#5a7d9a" },
  penguin: { name: "企鵝館", color: "#2a6f9e" },
  koala: { name: "無尾熊館", color: "#7a8b99" },
};
