# 素材來源與授權表

規則：只用 CC0 或 CC-BY（CC-BY 要在站內「來源聲明」頁標示作者與連結）；CC-BY-NC 不用。進專案前先 `skillspector scan`。不複製《臺北狂飆》的任何素材。
下載工具 `tools/fetch-polyhaven.mjs` 會自動新增或更新 Poly Haven 的列；其他來源手動補。不再使用的素材連檔案和這裡的列一起刪。

| 名稱 | 類型 | 來源 | 授權 | 下載日期 | 檔案 |
|---|---|---|---|---|---|
| Kloofendal 48d Partly Cloudy (Pure Sky) | HDRI 1k | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 | 2026-12-01 | public/hdr/kloofendal_48d_partly_cloudy_puresky_1k.hdr |
| Brick Pavement 02 | PBR 貼圖 1k | https://polyhaven.com/a/brick_pavement_02 | CC0 | 2026-12-01 | public/tex/brick_pavement_02/{diff,nor,arm}.webp |
| Painted Plaster Wall | PBR 貼圖 1k | https://polyhaven.com/a/painted_plaster_wall | CC0 | 2026-12-01 | public/tex/painted_plaster_wall/{diff,nor,arm}.webp |
| Stone Tiles 02 | PBR 貼圖 1k | https://polyhaven.com/a/stone_tiles_02 | CC0 | 2026-11-30 | public/tex/stone_tiles_02/{diff,nor,arm}.webp |
| Concrete Wall 008 | PBR 貼圖 1k | https://polyhaven.com/a/concrete_wall_008 | CC0 | 2026-11-30 | public/tex/concrete_wall_008/{diff,nor,arm}.webp |
| lawn_gemini | PBR 貼圖 1k（Gemini 帳號 B 生成，原圖 圖片/gemini-raw/lawn_01.png，已裁掉浮水印角、做無縫、法線由亮度推算） | 自產 | 無外部授權限制 | 2026-12-01 | public/tex/lawn_gemini/ |
| zoo-map.json | 地圖資料（複製自 school/lun-zoo/public/js/walk-map.json，由 lun-zoo 的 scripts/build-walk-map.py 產生） | OpenStreetMap；Copernicus DEM GLO-90 | 地圖 ODbL；地形須附 Copernicus 來源聲明 | 2026-12-01 | public/data/zoo-map.json |
| Bark Brown 02 | PBR 貼圖 1k | https://polyhaven.com/a/bark_brown_02 | CC0 | 2026-11-30 | public/tex/bark_brown_02/{diff,nor,arm}.webp |
| leaves/camphor | 葉團貼圖 512（Gemini 帳號 B 生成，圖片/gemini-raw/leaves_camphor_01.png，tools/make-leaves.py 去背） | 自產 | 無外部授權限制 | 2026-12-01 | public/tex/leaves/camphor.webp |
| leaves/banyan | 榕樹葉團貼圖 512（Gemini 帳號 B 生成，圖片/gemini-raw/leaves_banyan_01.png，看過無浮水印，tools/make-leaves.py 去背） | 自產 | 無外部授權限制 | 2026-12-01 | public/tex/leaves/banyan.webp（榕樹型樹、灌木） |
| Noto Sans TC（子集，粗細 700） | 告示牌字型，只留牌子用到的字（tools/make-font.py 產生，約 10 KB） | https://fonts.google.com/noto/specimen/Noto+Sans+TC | SIL Open Font License 1.1（字型檔名稱表第 13 欄確認；可嵌入、可改，不單獨販售字型） | 2026-12-01 | public/fonts/NotoSansTC-sign.woff2 |
| Painted Wooden Bench | 模型 glTF 1k | https://polyhaven.com/a/painted_wooden_bench | CC0 | 2026-11-30 | public/models/bench.glb（2026-12-01 用 gltf-transform optimize 壓成 meshopt＋WebP 1024，1.99 MB → 0.26 MB，形狀沒簡化） |
| Kenney Mini Characters 2.0 | 方塊小人 13 個（character-female-a～f、character-male-a～g，7 根骨頭）＋自帶動作 11 個；tools/make-kids.mjs 拿掉人物檔裡的動作、meshopt 壓縮（約 270 KB → 25 KB 一個），貼圖不嵌入、共用一張 | https://kenney.nl/assets/mini-characters | CC0 1.0（壓縮檔內 License.txt 確認） | 2026-12-01 | public/models/kids/{female-a…male-g}.glb、Textures/colormap.png；動作進 anims.glb |
| Quaternius Universal Animation Library 1 Standard | 動作 2 個（Jog_Fwd_Loop→jog、Crouch_Fwd_Loop→crouchWalk）；OpenGameArt 版是 Rigify 骨架、自帶 A_TPose；tools/retarget-kid.mjs 重定向到小人 7 根骨頭 | https://opengameart.org/content/universal-animation-library（直連 https://opengameart.org/sites/default/files/universal_animation_librarystandard.zip） | CC0 1.0（頁面標示＋壓縮檔內 License.txt 確認） | 2026-12-01 | public/models/kids/anims.glb |
| Universal Animation Library 2 Standard | 動作 6 個（Idle_FoldArms_Loop、Idle_TalkingPhone_Loop、OverhandThrow、Farm_Watering、Walk_Carry_Loop、NinjaJump_Start）；Unreal 骨架，tools/retarget-kid.mjs 重定向到小人 7 根骨頭 | https://opengameart.org/sites/default/files/universal_animation_library_2standard.zip | CC0 1.0（壓縮檔內 License.txt 確認） | 2026-12-01 | public/models/kids/anims.glb |
| Kenney Mini Skate 2.0 | 滑板模型 1 個＋滑板角色身上的 4 個滑板動作（skate、skate-stand、skate-air、skate-grab，跟小人同一副 7 根骨頭，tools/make-kids.mjs 直接搬進 anims.glb） | https://kenney.nl/assets/mini-skate（Steve 2026-12-01 下載） | CC0（壓縮檔內 License.txt 確認） | 2026-12-01 | public/models/skate/、public/models/kids/anims.glb |
| facade（2026-12-01 改版） | 立面圖集 2046×1364：清水混凝土牆＋青綠色窗框（Gemini 帳號 A 生成 5 張：圖片/gemini-raw/real_facade_window_01、strip_01、door_01、pipe_01、plain_01（素牆右下殘留浮水印，裁左上 880×880）；tools/make-facade.py --wall=205,204,200）；外觀參考維基共享資源的臺北市立動物園照片（只看、寫成文字提示詞，照片沒有進專案也沒有給 Gemini） | 自產 | 無外部授權限制 | 2026-12-01 | public/tex/facade/ |
| real_pavement | 步道淺灰水泥磚 PBR 1k（Gemini 帳號 A 生成，圖片/gemini-raw/real_pavement_01.png，浮水印已修補、在裁切範圍外，make-pbr.py --flatten）；參考同上 | 自產 | 無外部授權限制 | 2026-12-01 | public/tex/real_pavement/（取代 brick_pavement_02） |
| 參考照片（不在專案內） | Wikimedia Commons 分類 Taipei Zoo 的照片縮圖，例：Giant Panda House, Taipei Zoo, Dec 2024 (1)～(3)（CC BY-SA 4.0）；清單與授權存在 圖片/ref-commons/sources.json（本機） | https://commons.wikimedia.org/wiki/Category:Taipei_Zoo | 各張 CC BY／BY-SA／CC0 | 2026-12-01 | 只當參考，沒有用進遊戲 |
| Kenney Cube Pets 2.0 | 大貓熊 1 隻（方塊動物，跟小人同風格；動作 idle、walk、run、eat、dance、gesture-positive/negative）＋共用色票 colormap.png；包裡另有企鵝、大象、長頸鹿、老虎、獅子、猴子、無尾熊、北極熊等 24 隻，之後其他館區用 | https://kenney.nl/assets/cube-pets（2026-12-01 下載） | CC0（壓縮檔內 License.txt 確認） | 2026-12-01 | public/models/cube-pets/ |
| Brown Mud Leaves 01 | PBR 貼圖 1k | https://polyhaven.com/a/brown_mud_leaves_01 | CC0 | 2026-12-02 | public/tex/brown_mud_leaves_01/{diff,nor,arm}.webp |
| Marble 01 | PBR 貼圖 1k | https://polyhaven.com/a/marble_01 | CC0 | 2026-12-02 | public/tex/marble_01/{diff,nor,arm}.webp |
