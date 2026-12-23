// 執行：node --test sprite-sheet-tool/tests/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const Core = new Function(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1] + '\nreturn Core;')();

// 用文字畫圖：'.' 透明、'M' 洋紅、其他字元是不透明的深色
const paint = rows => {
  const width = rows[0].length, height = rows.length, data = new Uint8ClampedArray(width * height * 4);
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    if (ch !== '.') data.set(ch === 'M' ? [255, 0, 255, 255] : [20, 40, 60, 255], (y * width + x) * 4);
  }));
  return { width, height, data };
};
const alpha = (img, x, y) => img.data[(y * img.width + x) * 4 + 3];
const F = (src, more) => ({ src, dx: 0, dy: 0, on: true, ...more });

test('切格：除得盡、除不盡、有留邊與空隙', () => {
  const a = Core.grid(776, 136, { by: 'count', cols: 8, rows: 1 });
  assert.deepEqual([a.cellW, a.cellH, a.restX, a.restY, a.cells[7].x], [97, 136, 0, 0, 679]);
  assert.equal(Core.grid(776, 136, { by: 'count', cols: 7, rows: 1 }).restX, 6);
  const b = Core.grid(2 + 3 * 10 + 2 * 4, 10, { by: 'size', cellW: 10, cellH: 10, mx: 2, gx: 4 });
  assert.deepEqual([b.cols, b.restX, b.cells.map(c => c.x)], [3, 0, [2, 16, 30]]);
  assert.equal(Core.grid(4, 4, { by: 'size', cellW: 10, cellH: 10 }), null);
});

test('自動猜格數：看空隙；看不出空隙時猜正方形', () => {
  const cell = '..xxxx..';
  assert.deepEqual(Core.guess(paint(Array(8).fill(cell.repeat(4)))), { cols: 4, rows: 1 });
  const row = ['........', ...Array(6).fill(cell), '........'];
  assert.deepEqual(Core.guess(paint([...row, ...row, ...row].map(r => r.repeat(2)))), { cols: 2, rows: 3 });
  assert.deepEqual(Core.guess(paint(Array(8).fill('x'.repeat(24)))), { cols: 3, rows: 1 });
});

test('自動猜格數：格線沒對準、寬度除不盡也猜得到；跨過格線的格子會列出來', () => {
  const pad = (n, ch = '.') => ch.repeat(n);
  const line = pad(6) + pad(20, 'x') + pad(14) + pad(26, 'x') + pad(15) + pad(18, 'x') + pad(2); // 寬 101，三個角色，第二個壓在格線附近
  assert.deepEqual(Core.guess(paint([pad(101), ...Array(38).fill(line), pad(101)])), { cols: 3, rows: 1 });
  const over = paint(['..xxxx....', '..xxxxx...', '..xxxx....', '..........']);
  assert.deepEqual(Core.crossing(over, Core.grid(10, 4, { by: 'count', cols: 2, rows: 1 })), [0, 1]);
  assert.deepEqual(Core.crossing(over, Core.grid(10, 4, { by: 'count', cols: 1, rows: 1 })), []);
});

test('收回超出格線的部分：掉到隔壁的一小塊會回家，橫跨全圖的地面線照格線切，像素一個都不少', () => {
  const img = paint(['..........', '.xx.yyyyy.', '.xx...yyy.', '..........', 'zzzzzzzzzz']); // y 的左端掉進第 1 格
  const g = Core.grid(10, 5, { by: 'count', cols: 2, rows: 1 }), r = Core.regroup(img, g);
  assert.deepEqual([r.moved, r.cellW, r.cellH, r.img.width], [1, 7, 5, 14]);
  const text = Array.from({ length: 5 }, (_, y) => Array.from({ length: 14 }, (_, x) => alpha(r.img, x, y) ? '#' : '.').join(''));
  assert.deepEqual(text, ['..............', '..##...#####..', '..##.....###..', '..............', '.#####..#####.']);
  const count = i => i.data.filter((v, k) => k % 4 === 3 && v).length;
  assert.equal(count(r.img), count(img));
  assert.equal(Core.regroup(img, Core.grid(10, 5, { by: 'count', cols: 1, rows: 1 })).moved, 0);
});

test('去背：只清外圍會保留身上同色，全清則不保留；角色像素不變', () => {
  const img = paint(['MMMMM', 'MxxxM', 'MxMxM', 'MxxxM', 'MMMMM']);
  assert.deepEqual(Core.backdrop(img), [255, 0, 255]);
  const outer = Core.keyOut(img, [255, 0, 255], 60, true), all = Core.keyOut(img, [255, 0, 255], 60, false);
  assert.deepEqual([alpha(outer, 0, 0), alpha(outer, 2, 2), alpha(all, 2, 2)], [0, 255, 0]);
  assert.deepEqual([...outer.data.slice(24, 28)], [20, 40, 60, 255]);
  assert.equal(img.data[3], 255, '不可改到原圖');
  assert.equal(Core.backdrop(paint(['.M', 'MM'])), null);
});

test('對齊：每格貼線會拉平，整組貼線保留騰空；沒用到的格子不動', () => {
  const boxes = [{ x0: 1, x1: 4, y0: 0, y1: 9 }, { x0: 3, x1: 6, y0: 0, y1: 5 }, null];
  const frames = [F(0), F(1), F(2, { on: false })];
  assert.deepEqual(Core.alignFeet(frames, boxes, 11, 'each').map(f => f.dy), [2, 6, 0]);
  assert.deepEqual(Core.alignFeet(frames, boxes, 11, 'group').map(f => f.dy), [2, 2, 0]);
  assert.deepEqual(Core.centerX(frames, boxes, 10).map(f => f.dx), [2, 0, 0]);
});

test('輸出排版：超出格子會列出來，裁到剛好就不會切到，定位點跟著換算', () => {
  const boxes = [{ x0: 1, x1: 4, y0: 0, y1: 9 }, { x0: 3, x1: 6, y0: 0, y1: 5 }];
  const frames = [F(0), F(1, { dy: -3 })];
  const keep = Core.layout(frames, boxes, 10, 10, 9, 'keep', 8);
  assert.deepEqual([keep.cut, keep.width, keep.height, keep.anchor], [[1], 20, 10, { x: .5, y: 1 }]);
  const fit = Core.layout(frames, boxes, 10, 10, 9, 'fit', 1);
  assert.deepEqual([fit.cut, fit.w, fit.h, fit.ox, fit.oy], [[], 10, 17, -1, -5]);
  assert.deepEqual([fit.width, fit.height, fit.at(1)], [10, 34, { x: 0, y: 17 }]);
  assert.deepEqual([fit.anchor.x * fit.w + fit.ox, fit.anchor.y * fit.h + fit.oy], [5, 10]);
  assert.equal(Core.layout([F(0, { on: false })], boxes, 10, 10, 9, 'keep', 8), null);
});

test('座標檔與 CSS：來回播放的順序、只播一次停在最後一格', () => {
  const boxes = Array(4).fill({ x0: 0, x1: 9, y0: 0, y1: 9 });
  const lay = Core.layout([0, 1, 2, 3].map(i => F(i)), boxes, 10, 10, 9, 'keep', 2);
  const j = Core.toJson(lay, 'run', 12, 'pingpong');
  assert.deepEqual(j.animations.run, ['run_00', 'run_01', 'run_02', 'run_03', 'run_02', 'run_01']);
  assert.deepEqual(j.frames.run_03.frame, { x: 10, y: 10, w: 10, h: 10 });
  assert.deepEqual(j.meta.size, { w: 20, h: 20 });
  const once = Core.toCss(lay, 'run', 8, 'once');
  assert.match(once, /0\.5s step-end 1 forwards/);
  assert.match(once, /100% \{ background-position:-10px -10px \}/);
  assert.equal(Core.safeName('  我的 角色/walk.v1 '), '我的-角色-walk-v1');
  assert.equal(Core.safeName('***'), 'sprite');
});
