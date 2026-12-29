# 2.5D 像素小島和精靈圖工具

兩個雙擊就能開的網頁，不用安裝。只有小島的「上傳圖片」和選用的「請 AI 認圖」第一次使用要連網路下載模型，圖片不會離開你的電腦。

![像素小島的畫面](docs/island.png)

## 像素小島

像素風的小場景。房子、樹和女孩都不是立體模型，而是很多張橫切面的小圖，由下往上一層一層疊起來，鏡頭轉動時就有立體感。可以轉鏡頭、換白天晚上、移動燈光，也可以把房子、樹、女孩存成圖片，改好再放回去。

- **物理**：木箱、木桶、石頭可以直接按住拖動、丟出去，會掉進池塘、浮起來或沉下去。樹會在風裡搖，用力丟東西可以撞倒。
- **公式卡**：對著東西點一下，會看到它正在受哪些力、用哪些公式，並代入當下的數字。
- **上傳圖片**：放一張自己的圖，網頁會去掉背景、猜遠近，疊成有深淺的像素風立體圖。第一次要下載約 120 MB。

打開 [sprite-2-5d](sprite-2-5d/) 資料夾裡的 index.html。詳細用法看[說明](sprite-2-5d/README.md)。

## 精靈圖工具

精靈圖是把一個動作的每一格畫面排在同一張圖上。這個工具把它切成一格一格，讓你播放、對齊腳底，再匯出成圖片和座標檔。小島存出來的圖也能用它打開。

打開 [sprite-sheet-tool](sprite-sheet-tool/) 資料夾裡的 index.html。詳細用法看[說明](sprite-sheet-tool/README.md)。

## 怎麼玩

- 直接玩：點 GitHub 專案頁右邊「About」下面的網址，再點上面的 sprite-2-5d 或 sprite-sheet-tool。
- 下載回去玩：按專案頁上方綠色的「Code」，選「Download ZIP」，解壓縮後雙擊 index.html。

需要新版的 Chrome 或 Edge。

## 測試

需要 Node.js 22 以上。小島的圖層測試會開一個看不見的 Chrome，約一分鐘，輸出資料夾要給一個新的。最後兩支只測計算，物理那支約 2 到 3 分鐘，其中「計算時間」那一項會受電腦快慢影響：

```text
node --test sprite-sheet-tool/tests/core.test.mjs
node sprite-2-5d/tests/layers.mjs <輸出資料夾>
node sprite-2-5d/tests/physics.mjs pure
node sprite-2-5d/tests/picture.mjs pure
```
