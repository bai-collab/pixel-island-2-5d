# 2.5D 像素小島和精靈圖工具

兩個雙擊就能開的網頁，不用安裝，也不用網路。

![像素小島的畫面](docs/island.png)

## 像素小島

像素風的小場景。房子、樹和女孩都不是立體模型，而是很多張橫切面的小圖，由下往上一層一層疊起來，鏡頭轉動時就有立體感。可以轉鏡頭、換白天晚上、移動燈光，也可以把房子、樹、女孩存成圖片，改好再放回去。

打開 [sprite-2-5d](sprite-2-5d/) 資料夾裡的 index.html。詳細用法看[說明](sprite-2-5d/README.md)。

## 精靈圖工具

精靈圖是把一個動作的每一格畫面排在同一張圖上。這個工具把它切成一格一格，讓你播放、對齊腳底，再匯出成圖片和座標檔。小島存出來的圖也能用它打開。

打開 [sprite-sheet-tool](sprite-sheet-tool/) 資料夾裡的 index.html。詳細用法看[說明](sprite-sheet-tool/README.md)。

## 怎麼玩

- 直接玩：點 GitHub 專案頁右邊「About」下面的網址，再點上面的 sprite-2-5d 或 sprite-sheet-tool。
- 下載回去玩：按專案頁上方綠色的「Code」，選「Download ZIP」，解壓縮後雙擊 index.html。

需要新版的 Chrome 或 Edge。

## 測試

需要 Node.js 22 以上。小島的測試會開一個看不見的 Chrome，約一分鐘。輸出資料夾要給一個新的：

```text
node --test sprite-sheet-tool/tests/core.test.mjs
node sprite-2-5d/tests/layers.mjs <輸出資料夾>
```
