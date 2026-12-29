// 「上傳一張圖片」的測試。分兩部分，可以分開跑：
//   node sprite-2-5d/tests/picture.mjs pure
//       只測計算（自己做的小圖和深淺），幾秒跑完，不用網路、不開瀏覽器。
//   node sprite-2-5d/tests/picture.mjs browser <全新的輸出資料夾> <圖片路徑>... [--profile <資料夾>] [--port 8793]
//       開看不見的 Chrome 真的跑模型。第一次會下載模型；--profile 指到固定資料夾就只下載一次。
//       browser 一開始會先用假的函式庫測「下載或回答途中換圖」這類情形；加 --races 只跑這一段（不下載模型，不到一分鐘）。
//   不寫 pure 或 browser 會報錯。
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), page = join(here, '../index.html');
const html = readFileSync(page, 'utf8').replace(/\r\n/g, '\n');
const between = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); if (a < 0 || b < 0) throw new Error('網頁裡找不到這一段：' + from); return html.slice(a, b); };
const bad = [];
const must = (ok, what, detail) => { if (!ok) bad.push(what + (detail === undefined ? '' : '：' + JSON.stringify(detail))); };
const finish = () => { console.log(bad.length ? '沒通過：\n' + bad.join('\n') : '全部通過'); process.exitCode = bad.length ? 1 : 0; };

/* 每條柱子（同一個 x、z）最前面的 y；深淺較近（g 大）的柱子，前端不可以比較後面 */
function depthOrder(l) {
  const list = [];
  for (let z = 0; z < l.h; z++) for (let x = 0; x < l.w; x++) {
    let front = -1;
    for (let y = 0; y < l.d; y++) if (l.cells[(z * l.d + y) * l.w + x]) front = y;
    const g = l.g[z * l.w + x];
    must((front >= 0) === (g !== null), '有柱子和有深淺的格子對不上', { x, z, front, g });
    if (front >= 0) list.push([g, front]);
  }
  list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let wrong = 0, far = -1, before = -1, last = null;
  for (const [g, front] of list) { if (g !== last) { before = far; last = g; } if (front < before) wrong++; far = Math.max(far, front); }
  return { columns: list.length, wrong, fronts: new Set(list.map(v => v[1])).size };
}

/* ---------- 純計算 ---------- */
function pure() {
  const source = [between('const at = (l', 'function original('), between('const GLOW =', 'async function png('), between('// ===PICTURE-PURE-START===', '// ===PICTURE-PURE-END===')].join('\n');
  const F = new Function(source + ';return {at,pack,sheet,unsheet,fitPicture,toLayers,shrink,freeGround,findSpot,maskStats,looksLikeScene,normalizeDepth,MOST_W,MOST_H,KINDS,QUESTION,matchKind,parseAnswer,kindSettings}')();
  const draw = new Function(between('const hash =', '/* ============ 2.') + ';return {LOOP,THINGS,lamp,ground,TOP}')();
  // 和網頁一樣的可放範圍
  const [, lx, ly, lw, ld, lh] = draw.THINGS.find(t => t[0] === draw.lamp), taken = new Set();
  for (let z = 0; z < lh; z++) for (let y = 0; y < ld; y++) for (let x = 0; x < lw; x++) if (draw.lamp(x, y, z)) taken.add((ly + y) * 124 + lx + x);
  const ground = F.freeGround(124, 112, draw.LOOP, 9.5, (x, y) => taken.has(y * 124 + x) || !draw.ground(x, y, draw.TOP)), WANT = [82, 73];

  // 做一張圖：dot(x, y) 回傳 [r, g, b, a, 深淺] 或 null（透明）
  const make = (w, h, dot) => {
    const rgba = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h), depth = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = dot(x, y); if (!p) continue;
      rgba.set(p.slice(0, 4), (y * w + x) * 4); mask[y * w + x] = p[3]; depth[y * w + x] = p[4];
    }
    return { w, h, rgba, mask, depth };
  };
  const dome = (w, h) => (x, y) => { const u = (x + .5) / w * 2 - 1, v = (y + .5) / h * 2 - 1, r = u * u + v * v; return r > 1 ? null : [x * 255 / w, y * 255 / h, (x + y) % 256, 255, Math.sqrt(1 - r) * 40 + 5]; };
  const noisy = (w, h) => (x, y) => (x - w / 2) ** 2 / (w * w / 4) + (y - h / 2) ** 2 / (h * h / 4) > 1 ? null : [(x * 37) % 256, (y * 91) % 256, 90, 255, (x * 13 + y * 29) % 101 + Math.sin(x / 9) * 30];
  const cases = {
    圓丘: make(300, 400, dome(300, 400)), 寬圓丘: make(1024, 700, dome(1024, 700)), 雜訊深淺: make(500, 500, noisy(500, 500)),
    寬只有1點: make(1, 300, (x, y) => [200, 60, 60, 255, y]), 高只有1點: make(1024, 1, x => [60, 200, 60, 255, x]), 極寬: make(1024, 14, (x, y) => [60, 90, 200, 255, x + y]),
    極高: make(14, 1024, (x, y) => [90, 90, 200, 255, x + y]), 一點點: make(1, 2, (x, y) => [9, 9, 9, 255, y]),
    滿版整張: make(640, 480, (x, y) => [x % 256, y % 256, 128, 255, x + y]),
  };
  const shapes = ['round', 'box', 'flat', 'scene'], report = {};
  let checked = 0;
  for (const [name, src] of Object.entries(cases)) for (const shape of shapes) for (const thickness of [.1, .6, 1]) for (const cut of [true, false]) {
    const tag = `${name} ${shape} ${thickness} ${cut ? '主角' : '整張'}`, made = F.fitPicture(src, cut, { shape, thickness, glow: false }, ground, WANT), l = made.layers;
    checked++;
    must(l && l.w >= 1 && l.w <= 48 && l.h >= 1 && l.h <= 50 && l.d >= 1 && l.d <= 20, tag + ' 大小超出上限', [l?.w, l?.d, l?.h]);
    must(l.cells.length === l.w * l.d * l.h && l.cells.some(Boolean), tag + ' 圖層數量不對或是空的');
    must(l.cells.every(c => c === null || /^#[0-9a-f]{6}$/.test(c)), tag + ' 顏色寫法不對');
    const order = depthOrder(l);
    must(!order.wrong, tag + ' 較近的點被放到後面', order);
    // 不擋路：每一格離小路中心線超過 9 點，也不和路燈疊在一起
    let nearest = Infinity, hitLamp = 0;
    l.cells.forEach((c, i) => {
      if (!c) return;
      const X = i % l.w + made.spot.x, Y = Math.floor(i / l.w) % l.d + made.spot.y;
      for (let k = 0; k < 720; k++) nearest = Math.min(nearest, Math.hypot(draw.LOOP.x + Math.cos(k / 360 * Math.PI) * draw.LOOP.rx - X - .5, draw.LOOP.y + Math.sin(k / 360 * Math.PI) * draw.LOOP.ry - Y - .5));
      if (taken.has(Y * 124 + X) || !draw.ground(X, Y, draw.TOP)) hitLamp++;
    });
    must(nearest > 9 && !hitLamp, tag + ' 擋到小路、路燈或池塘', { nearest, hitLamp, spot: made.spot });
    // 排成精靈圖再切回來，逐點相同
    const s = F.sheet(l), back = F.unsheet({ width: s.width, height: s.height, data: s.data }, s.cols, s.rows, 1, true);
    must(back && back.w === l.w && back.d === l.d && back.h === l.h && back.cells.every((c, i) => c === l.cells[i]), tag + ' 排成圖片再切回來不一樣', back && [back.w, back.d, back.h]);
    if (thickness === 1 && cut && shape === 'box') report[name] = `${l.w}x${l.d}x${l.h}，寬上限 ${made.limit}，位置 ${made.spot.cx},${made.spot.cy}`;
  }
  // 透明的地方不能長出東西：左半透明的圖，整張圖模式下寬度只有右半
  const half = make(40, 40, (x, y) => x < 20 ? null : [200, 100, 50, 255, x + y]), h = F.fitPicture(half, false, { shape: 'round', thickness: .5 }, ground, WANT).layers;
  must(h.w === 20 && h.h === 40, '透明的地方也被疊上去了', [h.w, h.h]);
  // 不縮放的小圖，顏色原樣保留；上下左右不顛倒（左下角缺一點、右上角是紅的）
  const marks = make(6, 5, (x, y) => x === 0 && y === 4 ? null : x === 5 && y === 0 ? [255, 0, 0, 255, 9] : [0, 0, 250, 255, x]);
  const m = F.fitPicture(marks, true, { shape: 'flat', thickness: .1 }, ground, WANT).layers, seen = (x, z) => { for (let y = 0; y < m.d; y++) if (F.at(m, x, y, z)) return F.at(m, x, y, z); return null; };
  must(m.w === 6 && m.h === 5 && seen(0, 0) === null && seen(5, 4) === '#ff0000' && seen(0, 4) === '#0000fa', '小圖的方向或顏色不對', [m.w, m.h, seen(0, 0), seen(5, 4), seen(0, 4)]);
  // 孤點拿掉、顏色最多 24 種、發光只有少數點
  const speck = make(30, 30, (x, y) => (x > 8 && y > 8) || (x === 1 && y === 1) ? [x * 8, y * 8, (x * y) % 256, 255, x + y] : null);
  const k = F.fitPicture(speck, true, { shape: 'round', thickness: .6, glow: true }, ground, WANT).layers;
  must(k.g.filter(v => v !== null).length === 21 * 21, '孤點沒有拿掉', k.g.filter(v => v !== null).length);
  const colours = new Set(k.cells.filter(Boolean).map(c => c.slice(0, 7))), lit = new Set();
  k.cells.forEach((c, i) => { if (c && c.length > 7) lit.add(i % k.w + ',' + Math.floor(i / (k.w * k.d))); });
  must(colours.size <= 24, '顏色超過 24 種', colours.size);
  must(lit.size > 0 && lit.size <= 21 * 21 * .05, '會發光的點數不對', lit.size);
  const gs = F.sheet(k), gback = F.unsheet({ width: gs.width, height: gs.height, data: gs.data }, gs.cols, gs.rows, 1, true);
  must(gback.cells.every((c, i) => c === k.cells[i]), '有發光點的圖層切回來不一樣');
  // 圓的邊緣薄中間厚、方的邊緣比較厚、扁的很薄
  const d = cases.圓丘, thick = shape => { const l = F.fitPicture(d, true, { shape, thickness: 1 }, ground, WANT).layers; const n = []; for (let z = 0; z < l.h; z++) for (let x = 0; x < l.w; x++) { let c = 0; for (let y = 0; y < l.d; y++) if (F.at(l, x, y, z)) c++; if (c) n.push(c); } return [Math.min(...n), Math.max(...n)]; };
  const round = thick('round'), box = thick('box'), flat = thick('flat');
  must(round[0] < box[0] && round[1] - round[0] >= 10 && flat[1] <= 6, '三種形狀的厚度關係不對', { round, box, flat });
  // 什麼算沒有主角
  const stats = (w, h, f) => F.maskStats(Uint8Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w))), w, h);
  must(!F.looksLikeScene(stats(100, 100, (x, y) => x > 20 && x < 70 && y > 10 ? 255 : 0)), '清楚的主角被當成風景');
  must(F.looksLikeScene(stats(100, 100, (x, y) => x < 10 && y < 10 ? 255 : 0)), '主角太小沒有當成風景');
  must(F.looksLikeScene(stats(100, 100, () => 255)), '幾乎佔滿沒有當成風景');
  must(F.looksLikeScene(stats(100, 100, (x, y) => (x % 20 < 8 && y % 20 < 8) ? 255 : 0)), '散成很多塊沒有當成風景');
  must(F.looksLikeScene(stats(100, 100, x => x < 40 ? 150 : 0)), '一片半透不透沒有當成風景');
  // 沒東西可留、深淺完全沒變化：要說明原因
  const fails = f => { try { f(); return ''; } catch (e) { return e.message; } };
  must(/找不到/.test(fails(() => F.fitPicture(make(20, 20, () => null), true, { shape: 'round' }, ground, WANT))), '全透明的圖沒有說明原因');
  must(/沒有變化/.test(fails(() => F.fitPicture(make(20, 20, () => [1, 2, 3, 255, 7]), true, { shape: 'round' }, ground, WANT))), '深淺沒變化沒有說明原因');
  /* 單點凹洞：平滑的圓丘上挖幾個深洞，縮小後不可以有比四周都低一截的點 */
  const holes = [[8, 9], [20, 20], [21, 33], [12, 28]], pitted = make(36, 44, (x, y) => { const p = dome(36, 44)(x, y); if (p && holes.some(([i, j]) => i === x && j === y)) p[4] = 1; return p; });
  const pg = F.fitPicture(pitted, true, { shape: 'round', thickness: 1 }, ground, WANT).layers;
  const pits = l => { let n = 0; for (let z = 1; z < l.h - 1; z++) for (let x = 1; x < l.w - 1; x++) { const near = []; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dz) near.push(l.g[(z + dz) * l.w + x + dx]); const me = l.g[z * l.w + x]; if (me !== null && near.every(v => v !== null) && me < Math.min(...near) - .06) n++; } return n; };
  must(pg.w === 36 && pg.h === 44 && pits(pg) === 0, '單點凹洞沒有消掉', [pg.w, pg.h, pits(pg)]);
  /* Qwen 的回答怎麼讀 */
  const answers = [
    ['{"name": "teapot", "kind": "container"}', 'teapot', 'container'], ['{"name": "container", "kind": "teapot"}', 'teapot', 'container'],
    ['{"name": "hill", "kind": "landscap"}', 'hill', 'landscape'], ['<think>\n\n</think>\n{"name":"cat","kind":"Animal"}', 'cat', 'animal'],
    ['{"name": "lamp post", "kind": "lamp", "extra": "abc', 'lamp post', 'lamp'], ['I think it is a dog.', '', null], ['{"name": "x", "kind": "spaceship"}', 'x', null],
    ['{"kind": "per"}', '', null], ['', '', null], [undefined, '', null],
  ];
  for (const [raw, name, kind] of answers) { const got = F.parseAnswer(raw); must(got.name === name && got.kind === kind, '回答解析不對', { raw, got }); }
  must(F.parseAnswer('{"name":"' + 'a'.repeat(200) + '","kind":"food"}').name.length === 30, '名稱沒有限制長度');
  /* 類別對應表 */
  const want = { person: 'round .8', animal: 'round .8', plant: 'round .9', food: 'round 1', container: 'round 1', building: 'box .9', furniture: 'box .9', vehicle: 'box .9', paper: 'flat .3', lamp: 'round .6 glow', landscape: 'whole', other: '' };
  const write = v => [v.shape, v.thickness !== undefined && String(v.thickness).replace(/^0/, ''), v.glow && 'glow', v.whole && 'whole'].filter(Boolean).join(' ');
  for (const k of Object.keys(want)) must(write(F.kindSettings(k, false)) === want[k], k + ' 的設定不對', F.kindSettings(k, false));
  must(Object.keys(F.KINDS).join() === Object.keys(want).join() && Object.keys(want).every(k => F.QUESTION.includes(k)), '問 Qwen 的清單和對應表不一致');
  must(write(F.kindSettings('landscape', true)) === '' && write(F.kindSettings('lamp', true)) === 'round .6 glow', '自帶透明背景的圖不該改成整張圖');
  must(write(F.kindSettings(null, false)) === '', '認不出時不該改設定');
  console.log(`組合 ${checked} 種（大小、深淺順序、不擋路、圖片切回逐點相同）`);
  console.log('最厚的方形在小島上放得下的大小（寬x前後x高）：', JSON.stringify(report, null, 1));
  console.log(`形狀厚度（最薄、最厚）圓 ${round}，方 ${box}，扁 ${flat}`);
}

/* ---------- 搶時間差和出錯的情形：把函式庫換成假的，不下載模型 ---------- */
// 假函式庫。每一步都經過 FK.gate，測試可以讓它停住、放行或丟錯。和真的一樣：一次推論失敗，同一份函式庫之後的推論都失敗
const FAKE_LIB = `
let poisoned = false;
async function infer(name, value) {
  if (poisoned) throw new Error('chain poisoned');
  try { await FK.gate(name); return value; } catch (e) { poisoned = true; throw e; }
}
export const env = {};
export class RawImage { constructor(data, width, height) { Object.assign(this, { data, width, height }); } rgb() { return this; } async resize() { return this; } }
export class InterruptableStoppingCriteria { interrupt() { FK.log.push('interrupt'); } reset() {} }
export const AutoModel = { async from_pretrained(id, o) { await FK.gate('matte', o.progress_callback); return () => infer('matteRun', { alphas: { data: FK.alpha, dims: [1, 1, 16, 16] } }); } };
export const AutoProcessor = { async from_pretrained() {
  const p = async () => ({ pixel_values: 1, input_ids: { dims: [1, 1] } });
  p.apply_chat_template = () => ''; p.batch_decode = () => [FK.answer]; return p; } };
export async function pipeline(task, id, o) { await FK.gate('depth', o.progress_callback); return () => infer('depthRun', { predicted_depth: { data: FK.depth, dims: [16, 16] } }); }
export const Qwen3_5ForConditionalGeneration = { async from_pretrained() {
  await FK.gate('qwen'); FK.live++; FK.most = Math.max(FK.most, FK.live); FK.log.push('load');
  let running = 0, gone = false;
  return {
    async generate() { running++; try { await infer('qwenRun'); return { slice: () => null }; } finally { running--; } },
    async dispose() { if (running) FK.log.push('dispose-while-running'); if (gone) FK.log.push('dispose-twice'); gone = true; FK.log.push('dispose'); await FK.gate('dispose'); FK.live--; },
  };
} };
`;
const PAGE_HELPERS = `
  window.FK = { log: [], calls: [], live: 0, most: 0, answer: '{"name": "pot", "kind": "container"}', plan: {}, held: {}, progress: {},
    alpha: Float32Array.from({ length: 256 }, (_, i) => Math.abs(i % 16 - 7.5) < 5 && Math.abs((i >> 4) - 7.5) < 6 ? 1 : 0),
    depth: Float32Array.from({ length: 256 }, (_, i) => 20 - Math.hypot(i % 16 - 7.5, (i >> 4) - 7.5)),
    async gate(name, progress) {
      this.calls.push(name); if (progress) this.progress[name] = progress;
      if (this.plan[name] === 'throw') { delete this.plan[name]; throw new Error('boom ' + name); }
      if (this.plan[name] === 'hold') await new Promise((ok, no) => (this.held[name] ||= []).push([ok, no]));
    },
    release(name, fail) { delete this.plan[name]; for (const [ok, no] of this.held[name] || []) fail ? no(new Error(fail)) : ok(); delete this.held[name]; },
    emit(name, pct) { this.progress[name]?.({ status: 'progress', file: 'model.onnx', progress: pct }); },
  };
  window.tPic = async clear => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    if (!clear) { g.fillStyle = '#357'; g.fillRect(0, 0, 64, 64); } g.fillStyle = '#d63'; g.fillRect(16, 8, 32, 48);
    return new File([await new Promise(r => c.toBlob(r))], 'x.png'); };
  window.tBad = () => new File(['hello'], 'x.png');
  window.tNap = ms => new Promise(r => setTimeout(r, ms));
  window.tUntil = async f => { for (let i = 0; i < 800; i++) { if (f()) return; await tNap(10); } throw new Error('等太久：' + f); };
  window.tSaid = () => $('pSaid').textContent;
  window.tAsked = () => tUntil(() => __picture.state().ai?.done);
  window.tMenu = v => { $('ai').value = v; $('ai').onchange(); };
`;

async function races({ send, js, open, sleep, must, errors, paused, hold, step }) {
  const report = {};
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*cdn.jsdelivr.net/npm/*' }] });
  const request = async () => { for (let i = 0; i < 400 && !paused.length; i++) await sleep(10); if (!paused.length) throw new Error('等不到函式庫的下載'); return paused.shift(); };
  const give = r => send('Fetch.fulfillRequest', { requestId: r.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/javascript' }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.from(FAKE_LIB).toString('base64') });
  hold.give = give;
  /* 一個情境：重開頁面、裝好假函式庫；主控台只可以有這個情境故意弄出來的訊息 */
  const scene = async (name, expected, run) => {
    step('時間差：' + name);
    hold.library = false; paused.length = 0;
    await open(); await js(PAGE_HELPERS);
    errors.length = 0;
    try { report[name] = await run(); } catch (e) { must(false, name + ' 跑不完', e.message.split('\n')[0]); }
    await sleep(100);
    const odd = errors.filter(e => !expected || !expected.test(e));
    must(!odd.length, name + ' 主控台有不該有的錯誤', odd);
    errors.length = 0;
  };

  for (const then of ['壞檔', '拿掉圖片']) await scene('函式庫下載途中改傳' + then, null, async () => {
    hold.library = true;
    await js(`window.a = __picture.load(await tPic())`);
    const lib = await request();
    await js(then === '壞檔' ? `await __picture.load(tBad())` : `__picture.remove()`);
    const before = await js('return tSaid()');
    await give(lib);
    const r = await js(`await a; await tNap(150); return { said: tSaid(), calls: FK.calls }`);
    must(r.said === before, '舊圖的訊息蓋掉了新結果（' + then + '）', [before, r.said]);
    must(!r.calls.includes('matte'), '換掉之後還開始下載去背模型（' + then + '）', r.calls);
    return r;
  });
  for (const then of ['透明圖', '壞檔', '拿掉圖片']) await scene('去背模型下載途中改傳' + then, null, async () => {
    const r = await js(`FK.plan.matte = 'hold'; const a = __picture.load(await tPic()); await tUntil(() => FK.calls.includes('matte'));
      FK.emit('matte', 20); const shown = tSaid();
      ${then === '透明圖' ? 'await __picture.load(await tPic(true));' : then === '壞檔' ? 'await __picture.load(tBad());' : '__picture.remove();'}
      const before = tSaid(); FK.emit('matte', 40); const during = tSaid(); FK.release('matte'); await a; await tNap(100);
      return { shown, before, during, after: tSaid() }`);
    must(/20%/.test(r.shown), '下載中沒有顯示進度', r.shown);
    must(r.during === r.before && r.after === r.before, '舊下載的進度蓋掉了新結果（' + then + '）', r);
    return r;
  });
  await scene('估深淺模型下載途中拿掉圖片', null, async () => {
    const r = await js(`FK.plan.depth = 'hold'; const a = __picture.load(await tPic(true)); await tUntil(() => FK.calls.includes('depth'));
      FK.emit('depth', 30); const shown = tSaid(); __picture.remove(); FK.emit('depth', 60); const during = tSaid(); FK.release('depth'); await a; await tNap(100);
      return { shown, during, after: tSaid(), loaded: __picture.state().loaded }`);
    must(/30%/.test(r.shown) && !r.during && !r.after && !r.loaded, '拿掉圖片後，舊下載的訊息又跑出來', r);
    return r;
  });
  await scene('新圖接著等同一個模型', null, async () => {
    const r = await js(`FK.plan.matte = 'hold'; const a = __picture.load(await tPic()); await tUntil(() => FK.calls.includes('matte'));
      const b = __picture.load(await tPic()); await tUntil(() => /載入去背模型/.test(tSaid())); FK.emit('matte', 55); const during = tSaid();
      FK.release('matte'); const [x, y] = await Promise.all([a, b]); return { during, first: x.ok, second: y.ok }`);
    must(/55%/.test(r.during) && !r.first && r.second, '新圖接著等同一個模型時看不到進度', r);
    return r;
  });

  await scene('函式庫重試也失敗', /boom|Failed to (fetch|load)|ERR_FAILED/, async () => {
    hold.library = true;
    const fail = r => send('Fetch.failRequest', { requestId: r.requestId, errorReason: 'Failed' });
    await js(`window.a = __picture.load(await tPic()); await tNap(300); window.b = __picture.load(await tPic()); await tNap(300)`);
    await fail(await request());
    await fail(await request());
    await js(`await a; window.second = await b`);
    hold.library = false;
    const r = await js(`const c = await __picture.load(await tPic()); return { second: second.error, third: c.ok, error: c.error, said: tSaid() }`);
    must(/下載不到/.test(r.second), '重試失敗沒有整理成中文訊息', r);
    must(r.third, '網路好了之後，下一張圖還是失敗', r);
    return r;
  });

  await scene('看圖回答途中另一張圖去背失敗', /boom|chain poisoned/, async () => {
    const r = await js(`tMenu('T'); FK.plan.qwenRun = 'hold'; await __picture.load(await tPic(true)); await tUntil(() => FK.calls.includes('qwenRun'));
      FK.plan.matteRun = 'throw'; const out = await __picture.load(await tPic()); await tNap(100); const before = FK.log.slice();
      FK.release('qwenRun'); await tUntil(() => FK.log.includes('dispose')); await tNap(100);
      return { failed: !out.ok, before, log: FK.log, live: FK.live }`);
    must(r.failed && !r.log.includes('dispose-while-running') && !r.log.includes('dispose-twice') && r.live === 0, '推論還沒收尾就釋放了看圖的模型', r);
    return r;
  });
  await scene('準備問看圖時函式庫被重設', /boom|chain poisoned/, async () => {
    const r = await js(`__picture.qwen.timeout = 400; tMenu('T'); await __picture.load(await tPic(true)); await tAsked();
      FK.plan.matteRun = 'hold'; const b = __picture.load(await tPic()); await tUntil(() => FK.calls.includes('matteRun'));
      const watch = new MutationObserver(() => { if (/請 Qwen 看圖/.test($('aiSaid').textContent)) { watch.disconnect(); FK.release('matteRun', 'boom'); } });
      watch.observe($('aiSaid'), { childList: true, characterData: true, subtree: true });
      await __picture.load(await tPic(true)); await b; await tAsked(); await tNap(700);
      return { ai: __picture.state().ai, log: FK.log, live: FK.live }`);
    must(r.ai.kind === 'container' && !r.ai.error && r.live === 1, '函式庫重設後，這次的 Qwen 沒有正常回答', r);
    return r;
  });
  await scene('看圖推論丟錯後馬上再問', /boom|chain poisoned/, async () => {
    const r = await js(`tMenu('T'); FK.plan.qwenRun = 'hold'; await __picture.load(await tPic(true)); await tUntil(() => FK.calls.includes('qwenRun'));
      FK.plan.dispose = 'hold'; const next = __picture.askAI(); FK.release('qwenRun', 'boom'); await tNap(300); const most = FK.most;
      FK.release('dispose'); const out = await next; return { most, ok: out.ok, log: FK.log, live: FK.live }`);
    must(r.most === 1 && r.ok && r.live === 1, '舊模型還沒釋放完就載了新的', r);
    return r;
  });
  await scene('逾時後推論晚一點才停', /超過/, async () => {
    const r = await js(`__picture.qwen.timeout = 300; tMenu('T'); FK.plan.qwenRun = 'hold'; await __picture.load(await tPic(true));
      await tUntil(() => /超過/.test($('aiSaid').textContent)); __picture.qwen.timeout = 5000; const next = __picture.askAI(); await tNap(300); const most = FK.most;
      FK.release('qwenRun'); const out = await next; return { most, ok: out.ok, log: FK.log, live: FK.live }`);
    must(r.most === 1 && r.ok && r.live === 1 && !r.log.includes('dispose-while-running'), '逾時的模型還在算就載了新的', r);
    return r;
  });
  await scene('逾時後推論一直停不下來', /超過/, async () => {
    const r = await js(`__picture.qwen.timeout = 200; __picture.qwen.grace = 300; tMenu('T'); FK.plan.qwenRun = 'hold'; await __picture.load(await tPic(true)); await tAsked();
      __picture.qwen.timeout = 5000;
      const next = await Promise.race([__picture.askAI(), tNap(3000).then(() => 'hang')]);
      const said = $('aiSaid').textContent, most = FK.most, picture = (await __picture.load(await tPic())).ok;
      await tAsked(); FK.release('qwenRun'); await tUntil(() => FK.log.includes('dispose')); await tNap(100);
      const again = await __picture.askAI();
      return { next, said, most, picture, again: again.ok, live: FK.live, log: FK.log }`);
    must(r.next !== 'hang' && r.next.ok === false && /停不下來|還沒停/.test(r.said), '推論停不下來時，後面的詢問沒有回覆原因', r);
    must(r.most === 1 && r.live === 1, '推論停不下來時載了第二份模型', r);
    must(r.picture && r.again, '推論停不下來後，上傳或收尾後的認圖壞掉了', r);
    return r;
  });

  await scene('要不到顯示卡時問看圖', null, async () => {
    const r = await js(`navigator.gpu.requestAdapter = async () => null; tMenu('T'); const a = await __picture.load(await tPic()); await tAsked(); const said = $('aiSaid').textContent;
      const b = await __picture.load(await tPic()); await tAsked(); await tNap(100);
      return { first: a.ok, second: b.ok, said, matte: FK.calls.filter(c => c === 'matte').length, qwen: FK.calls.includes('qwen') }`);
    must(/沒有可用的 WebGPU/.test(r.said) && r.first && r.second && r.matte === 1 && !r.qwen, '要不到顯示卡時問看圖，把已經載好的去背模型丟掉重載了', r);
    return r;
  });
  await send('Fetch.disable');
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  return report;
}

/* ---------- 瀏覽器 ---------- */
async function browser(args) {
  const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
  const port = +option('--port', 8793), profileArg = option('--profile', '');
  const onlyRaces = args.includes('--races') && !!args.splice(args.indexOf('--races'), 1); // 只跑時間差那一段，不下載模型
  const [outArg, ...images] = args;
  if (!outArg || !images.length && !onlyRaces) throw new Error('用法：picture.mjs browser <輸出資料夾> <圖片>...');
  const out = resolve(outArg), down = join(out, 'downloads'), shots = join(out, 'shots');
  if (existsSync(down)) throw new Error('輸出資料夾裡已經有上一次的結果，請換一個新的資料夾');
  for (const d of [down, shots]) mkdirSync(d, { recursive: true });
  const server = createServer((q, r) => { if (q.url.split('?')[0] !== '/index.html') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); r.end(readFileSync(page)); });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  const exe = [process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe', process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
  if (!exe) throw new Error('找不到 Chrome 或 Edge');
  const chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${resolve(profileArg || join(out, 'profile'))}`, '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((ok, no) => {
    let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+(?=\s)/); if (m) ok(m[0]); });
    setTimeout(() => no(new Error('Chrome 沒有啟動（設定檔資料夾是不是被別的測試用著？）')), 15000).unref();
  });
  const ws = new WebSocket(wsUrl); await new Promise(r => { ws.onopen = r; });
  let seq = 0, sessionId, chooser = null; const waiting = new Map(), errors = [], requests = [], paused = [], hold = { library: false };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
    else if (m.method === 'Page.fileChooserOpened') chooser = m.params;
    else if (m.method === 'Fetch.requestPaused') { if (hold.library || !hold.give) paused.push(m.params); else hold.give(m.params); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    else if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const js = async code => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, what, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('等太久：' + what); await sleep(50); } };
  const shot = async name => { await sleep(500); writeFileSync(join(shots, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
  const choose = async (selector, file) => { const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector }); await send('DOM.setFileInputFiles', { nodeId, files: [resolve(file)] }); };
  const said = () => js(`return $('pSaid').textContent`);
  const DONE = /^(完成|沒辦法)/;
  const upload = async file => { // 走真的選檔欄位，等到出現結果
    await js(`$('pSaid').textContent=''`); await choose('#photoFile', file);
    return until(async () => { const t = await said(); return DONE.test(t) && t; }, '處理 ' + basename(file), 600000);
  };
  const state = () => js('return __picture.state()');
  const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const open = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` }); await sleep(200);
    await until(() => js('return document.readyState==="complete" && !!window.__picture'), '開啟頁面');
    await js(`window.base = island; window.diff = () => ['color','normal','info'].reduce((n, k) => n + (island[k].some((v, i) => v !== base[k][i]) ? 1 : 0), 0);
      $('walk').checked = false; she.u = 5.6; she.step = .1; advance(0); dirty = true;`);
  };
  const view = async (turn, tilt) => js(`cam.turn=${turn};cam.tilt=${tilt};dirty=true`);
  const result = { images: {}, checks: {}, errors: [] };
  const checkErrors = (where, allowed) => { // 檢查完才清掉；allowed 是這一步故意弄出來的訊息
    const odd = errors.filter(e => !allowed || !allowed.test(e));
    must(!odd.length, where + '：主控台有錯誤', odd);
    errors.length = 0;
  };
  const began = Date.now(), step = what => console.log(`[${Math.round((Date.now() - began) / 1000)} 秒] ${what}`); // 哪一步卡住看得出來
  try {
    result.chrome = (await send('Browser.getVersion')).product;
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    for (const d of ['Page', 'Runtime', 'DOM', 'Network']) await send(d + '.enable');
    await size(1440, 900);
    await open(); await sleep(1500);
    const outside = () => requests.filter(u => /^https?:/.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`));
    must(!outside().length, '還沒上傳就連到外面', outside());
    result.checks.gpu = await js(`const a=await navigator.gpu?.requestAdapter();return a?a.info.vendor+' '+a.info.architecture+' f16='+a.features.has('shader-f16'):'沒有 WebGPU'`);

    result.checks.races = await races({ send, js, open, sleep, must, errors, paused, hold, step });
    if (onlyRaces) throw 'races';
    await open();

    checkErrors('開頁');
    /* 連不到函式庫：說明原因、場景不動；解除後同一頁直接重試要成功 */
    await send('Network.setBlockedURLs', { urls: ['*cdn.jsdelivr.net*'] });
    const blocked = await upload(images[0]);
    must(/^沒辦法/.test(blocked) && /場景沒有變動/.test(blocked) && !(await state()).loaded && await js('return island===base'), '沒網路時沒有好好說明', blocked);
    await send('Network.setBlockedURLs', { urls: [] });
    result.checks.blocked = blocked;
    checkErrors('封鎖函式庫', /Failed to fetch|ERR_BLOCKED|dynamically imported/);

    for (const file of images) {
      const name = basename(file).replace(/\.[^.]+$/, ''), r = result.images[name] = {};
      step(name);
      r.said = await upload(file);
      must(/^完成/.test(r.said), name + ' 沒有成功', r.said);
      if (!/^完成/.test(r.said)) continue;
      const s = await state(), l = s;
      Object.assign(r, { ms: s.ms, cut: s.cut, own: s.own, stats: s.stats, size: `${s.w}x${s.d}x${s.h}`, spot: s.spot, limit: s.limit, device: s.matteDevice });
      must(s.w <= 48 && s.h <= 50 && s.d <= 20, name + ' 大小超出上限', r.size);
      r.order = depthOrder(l);
      must(!r.order.wrong, name + ' 較近的點被放到後面', r.order);
      // 網頁真的放上去的點，要和 state 的圖層一樣
      r.placed = await js(`const s=__picture.state(), id=THINGS.findIndex(t=>t[0]===tree)+1; let n=0, want=s.cells.filter(Boolean).length; for(let i=0;i<island.info.length;i+=2) if(island.info[i]===id) n++; return {n, want}`);
      must(r.placed.n === r.placed.want, name + ' 小島上的點數和圖層不同（有點跑到島外或被蓋掉）', r.placed);
      await js(`document.querySelector('.panel').style.visibility='hidden'`);
      for (const [turn, tilt, label] of [[.62, .66, 'default'], [0, .5, 'front'], [-.75, .8, 'left'], [1.35, .55, 'side']]) { await view(turn, tilt); await shot(`${name}-${label}.png`); }
      await js(`document.querySelector('.panel').style.visibility=''; cam.turn=.62; cam.tilt=.66; dirty=true`);
      await shot(name + '-panel.png');
      // 存成圖片 → 用原本的「讀入圖片」換到大樹上 → 逐點相同
      await js(`$('pSave').click()`);
      const saved = (await until(async () => { const t = await said(); return /已存成/.test(t) && t; }, '存成圖片')).match(/「(.+?)」/)[1];
      await until(() => existsSync(join(down, saved)) && statSync(join(down, saved)).size && !existsSync(join(down, saved + '.crdownload')), '下載 ' + saved);
      const kept = join(out, name + '__' + saved); renameSync(join(down, saved), join(down, saved.replace('我的圖', name)));
      const file2 = join(down, saved.replace('我的圖', name));
      must(/^我的圖-\d+欄\d+列\.png$/.test(saved), '檔名格式不對', saved);
      await js(`$('swapBox').open=true; const k=$('kind'); k.value=[...k.options].find(o=>o.text==='樹').value; k.onchange(); $('said').textContent=''`);
      await choose('#file', file2);
      r.swapSaid = await until(() => js(`return $('said').textContent`), '讀入圖片');
      r.roundTrip = await js(`const a=__picture.state(), b=swapped.get(tree); return !!b && b.w===a.w && b.d===a.d && b.h===a.h && b.cells.every((c,i)=>c===a.cells[i])`);
      must(r.roundTrip, name + ' 存出去再讀回來不一樣', r.swapSaid);
      await js(`$('undo').click(); $('swapBox').open=false`);
    }

    must(images.some(f => { const r = result.images[basename(f).replace(/\.[^.]+$/, '')]; return r && !r.own; }), '測試圖片裡至少要有一張沒有透明背景的圖', images.map(f => basename(f)));
    step('滑桿和選單');
    /* 之後的檢查用第一張 */
    const T = result.checks;
    await upload(images[0]);
    let before = await state(), count = outside().length;
    T.sliders = {};
    for (const [label, code] of [['厚度最小', `$('thick').value=.1;$('thick').onchange()`], ['厚度最大', `$('thick').value=1;$('thick').onchange()`], ['方的', `$('shape').value='box';$('shape').onchange()`], ['扁的', `$('shape').value='flat';$('shape').onchange()`], ['整張圖', `$('keep').value='whole';$('keep').onchange()`], ['留下主角', `$('keep').value='subject';$('keep').onchange()`], ['自動', `$('shape').value='round';$('shape').onchange();$('keep').value='auto';$('keep').onchange();$('thick').value=.8;$('thick').onchange()`]]) {
      await js(code); const s = await state();
      T.sliders[label] = `${s.w}x${s.d}x${s.h} ${s.cut ? '主角' : '整張'} ${s.ms.layers}ms`;
      must(s.ms.matte === before.ms.matte && s.ms.depth === before.ms.depth, label + ' 重跑了模型', s.ms);
      must(!depthOrder(s).wrong, label + ' 深淺順序錯了');
    }
    must(outside().length === count, '改滑桿和選單時又連網', outside().slice(count));
    must(T.sliders.厚度最小 !== T.sliders.厚度最大, '厚度滑桿沒有作用', T.sliders);
    await js(`__picture.set({glow:true})`);
    T.glow = await js(`return __picture.state().cells.filter(c=>c&&c.length>7).length`);
    must(T.glow > 0, 'glow 沒有讓任何點發光');
    await js(`setNight(true); document.querySelector('.panel').style.visibility='hidden'`); await shot('night.png'); await js(`setNight(false); __picture.set({glow:false}); document.querySelector('.panel').style.visibility=''`);

    await js(`$('pDrop').click()`);
    must(await js('return diff()===0 && !__picture.state().loaded && $("pTools").hidden'), '拿掉圖片後場景沒有恢復');

    step('讀不出來的檔案');
    /* 讀不出來的檔案：場景不動 */
    writeFileSync(join(out, '不是圖片.png'), 'hello');
    T.notImage = await upload(join(out, '不是圖片.png'));
    must(/讀不出/.test(T.notImage) && await js('return diff()===0'), '不是圖片時沒有說明', T.notImage);

    step('連續兩張');
    /* 連續兩張：第一張還在算的時候給第二張，只有第二張生效 */
    const solid = images.find(f => !result.images[basename(f).replace(/\.[^.]+$/, '')]?.own), second = images.find(f => f !== solid);
    if (solid && second) {
      const url = f => 'data:image/png;base64,' + readFileSync(resolve(f)).toString('base64');
      T.twice = await js(`const a = __picture.load('${url(solid)}');
        while (!/去背/.test($('pSaid').textContent)) await new Promise(r => setTimeout(r, 5));
        const b = __picture.load('${url(second)}');
        const [x, y] = await Promise.all([a, b]); return { first: x.ok, second: y.ok, w: __picture.state().w, h: __picture.state().h };`);
      const want = result.images[basename(second).replace(/\.[^.]+$/, '')];
      must(!T.twice.first && T.twice.second && want.size.startsWith(T.twice.w + 'x') && want.size.endsWith('x' + T.twice.h), '連續兩張時不是最後一張生效', [T.twice, want.size]);
    }

    step('請 AI 認圖');
    /* 「請 AI 認圖」：換成假的 Qwen，不下載大模型，只測流程 */
    const bare = f => basename(f).replace(/\.[^.]+$/, '');
    const plain = images.find(f => !result.images[bare(f)]?.own), cutImage = images.find(f => result.images[bare(f)]?.own);
    if (plain) {
      const data = f => 'data:image/png;base64,' + readFileSync(resolve(f)).toString('base64'), ai = T.ai = {};
      await js(`$('pDrop').click(); window.fake = { log: [], raw: '{"name": "teapot", "kind": "container"}', delay: 0, mode: 'ok' };
        window.real = { ...__picture.qwen };
        Object.assign(__picture.qwen, {
          load: async report => { report(50); fake.log.push('load'); return {}; },
          ask: async () => { fake.log.push('ask');
            if (fake.mode === 'throw') throw new Error('boom'); if (fake.mode === 'hang') return new Promise(r => { fake.unhang = r; }); // 被叫停才收尾，和真的一樣
            const raw = fake.raw; await new Promise(r => setTimeout(r, fake.delay)); fake.log.push('done'); return raw; },
          stop: () => { fake.log.push('stop'); fake.unhang?.(''); },
          free: async () => fake.log.push('free'),
        });
        window.answered = async () => { const t = Date.now(); while (!__picture.state().ai?.done) if (Date.now() - t > 60000) throw new Error('等不到 Qwen 的結果：' + $('aiSaid').textContent); else await new Promise(r => setTimeout(r, 20)); const s = __picture.state();
          return { params: s.params, used: s.used, cut: s.cut, held: s.held, size: s.w + 'x' + s.d + 'x' + s.h, ai: s.ai, said: $('aiSaid').textContent, bad: $('aiSaid').className === 'bad', log: fake.log.splice(0) }; };
        window.pickAI = v => { $('ai').value = v; $('ai').onchange(); };
        window.url = ${JSON.stringify(data(plain))};`);
      const run = code => js(code + '; return answered()');
      const base = { shape: 'round', thickness: .8, glow: false }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const steps = log => log.filter(t => t !== 'stop' && t !== 'done'); // 只看載入、提問、釋放的順序
      const asked = `for (let i = 0; !fake.log.includes('ask') && i < 3000; i++) await new Promise(r => setTimeout(r, 20))`; // 等到真的問出去

      let r = ai.看圖 = await run(`pickAI('T'); await __picture.load(url)`);
      must(r.used.thickness === 1 && same(r.params, base) && /「teapot」（容器）/.test(r.said) && same(steps(r.log), ['load', 'ask']), '看圖的答案沒有套上', r);
      r = ai.不用再切回看圖 = await run(`fake.raw = '{"name": "hut", "kind": "building"}'; pickAI('none'); await new Promise(r => setTimeout(r, 100));
        const s = __picture.state(); window.off = { used: s.used, held: s.held, hidden: $('aiSaid').hidden }; pickAI('T')`);
      const off = await js('return window.off');
      must(same(off.used, base) && off.held === false && off.hidden, '切到「不用」沒有還原和釋放', off);
      must(r.used.shape === 'box' && r.used.thickness === .9 && r.held === true && /看圖認為/.test(r.said) && same(steps(r.log), ['free', 'load', 'ask']), '切回看圖時沒有重新載入、直接問', r);
      r = await js(`$('thick').value = .5; $('thick').onchange(); return { used: __picture.state().used }`);
      must(r.used.thickness === .5 && r.used.shape === 'box', '自己改厚度後，厚度要聽自己的、形狀照舊', r);
      r = ai.認不出 = await run(`fake.raw = 'I do not know'; await __picture.load(url)`);
      must(r.used.shape === 'round' && r.used.thickness === .5 && /認不出/.test(r.said), '新圖沒有清掉上一張的 Qwen 設定或沒有保留自己調的', r);
      await js(`__picture.set({ thickness: .8 })`);
      checkErrors('失敗之前的步驟');
      r = ai.失敗 = await run(`fake.mode = 'throw'; await __picture.load(url)`);
      must(r.bad && r.ai.error && same(r.used, base) && /維持不用 Qwen/.test(r.said) && r.held === false && r.log.includes('free'), 'Qwen 失敗時沒有好好說明', r);
      r = ai.逾時 = await run(`fake.mode = 'hang'; __picture.qwen.timeout = 300; await __picture.askAI()`);
      must(r.bad && /超過/.test(r.ai.error) && same(r.used, base) && r.log.includes('stop') && r.log.includes('free'), 'Qwen 逾時沒有處理', r);
      checkErrors('失敗和逾時', /boom|超過/);
      r = ai.途中換圖 = await run(`__picture.qwen.timeout = 120000; fake.mode = 'ok'; fake.delay = 6000; fake.raw = '{"name": "lantern", "kind": "lamp"}';
        await __picture.load(url); ${asked};
        fake.delay = 0; fake.raw = '{"name": "card", "kind": "paper"}'; await __picture.load(url)`);
      must(r.used.shape === 'flat' && r.used.thickness === .3 && !r.used.glow && r.log.filter(t => t === 'ask').length === 2 && r.log.includes('stop'), '途中換圖，舊答案沒有丟掉', r);
      r = ai.途中自己改 = await run(`fake.delay = 1500; fake.raw = '{"name": "lantern", "kind": "lamp"}';
        await __picture.load(url); ${asked};
        $('thick').value = .4; $('thick').onchange()`);
      must(r.used.thickness === .4 && !r.used.glow && r.used.shape === 'round' && /自己改了設定/.test(r.said), '途中自己改設定，Qwen 的答案蓋掉了', r);
      await js(`__picture.set({ thickness: .8 }); fake.delay = 0`);
      r = ai.風景 = await run(`fake.raw = '{"name": "hills", "kind": "landscape"}'; await __picture.load(url)`);
      must(r.cut === false && /立著的浮雕板/.test(r.said), '風景沒有改成整張圖', r);
      if (cutImage) {
        r = ai.透明圖遇到風景 = await run(`await __picture.load(${JSON.stringify(data(cutImage))})`);
        must(r.cut === true && /維持圓的/.test(r.said), '自帶透明背景的圖被改成整張圖', r);
      }
      r = await js(`fake.raw = '{"name": "pot", "kind": "container"}'; await __picture.load(url); await answered(); pickAI('none'); await new Promise(r => setTimeout(r, 100)); const s = __picture.state(); return { used: s.used, held: s.held, ai: s.ai, said: $('aiSaid').hidden, log: fake.log.splice(0) }`);
      must(same(r.used, base) && r.held === false && !r.ai && r.said && r.log.includes('free'), '選回「不用」沒有還原和釋放', r);
      /* 回答途中拿掉圖片、換另一個 Qwen */
      r = ai.途中拿掉圖片 = await js(`fake.delay = 800; fake.raw = '{"name": "lantern", "kind": "lamp"}'; pickAI('T'); await __picture.load(url); ${asked};
        $('pDrop').click(); await new Promise(r => setTimeout(r, 1500)); const s = __picture.state(); return { loaded: s.loaded, ai: s.ai, hidden: $('aiSaid').hidden, shown: !!shown, pSaid: $('pSaid').textContent, log: fake.log.splice(0) }`);
      must(!r.loaded && !r.shown && !r.ai && r.hidden && !r.pSaid && r.log.includes('stop'), '回答途中拿掉圖片，答案又跑出來', r);
      r = ai.途中切到不用 = await js(`fake.log.length = 0; await __picture.load(url); ${asked};
        pickAI('none'); await new Promise(r => setTimeout(r, 1500)); const s = __picture.state(); return { loaded: s.loaded, used: s.used, held: s.held, ai: s.ai, hidden: $('aiSaid').hidden, log: fake.log.splice(0) }`);
      must(r.loaded && same(r.used, base) && r.held === false && !r.ai && r.hidden && r.log.includes('stop') && same(r.log.filter(t => t !== 'stop').slice(-3), ['ask', 'done', 'free']), '回答途中切到「不用」：答案要丟掉，推論收尾後才釋放', r);
      r = ai.途中不用又切回 = await run(`pickAI('T'); await answered(); fake.log.length = 0; fake.delay = 800; await __picture.load(url); ${asked};
        fake.delay = 0; fake.raw = '{"name": "teapot", "kind": "container"}'; pickAI('none'); pickAI('T')`);
      must(r.held === true && /看圖認為/.test(r.said) && r.used.thickness === 1 && !r.used.glow && r.log.includes('stop') && same(r.log.filter(t => t !== 'stop'), ['ask', 'done', 'ask', 'done']), '回答途中切到「不用」又馬上切回時不對', r);
      await js(`pickAI('none'); Object.assign(__picture.qwen, real); $('pDrop').click()`);
      checkErrors('請 AI 認圖');
    }

    step('模擬顯示卡出錯');
    /* 模型算到一半壞掉（模擬顯示卡出錯）：說明原因、場景不動，再試一次要成功 */
    const opaque = images.find(f => !result.images[basename(f).replace(/\.[^.]+$/, '')]?.own);
    if (opaque) {
      await js(`$('pDrop').click(); const real = window.realSubmit = GPUQueue.prototype.submit; GPUQueue.prototype.submit = function () { GPUQueue.prototype.submit = real; throw new Error('模擬的顯示卡錯誤'); };`);
      try {
        T.broken = await upload(opaque);
        checkErrors('模擬顯示卡出錯', /模擬的顯示卡錯誤|^Inputs given to model/);
        T.retry = await upload(opaque);
      } finally { await js('GPUQueue.prototype.submit = window.realSubmit'); }
      must(/^沒辦法/.test(T.broken), '顯示卡出錯時沒有說明', T.broken);
      must(/^完成/.test(T.retry), '出錯之後重試沒有成功', T.retry);
      checkErrors('出錯後重試');
    }

    step('畫面重置');
    /* 顯示卡畫面重置後，上傳的圖還在：畫布上的每一點要和重置前相同 */
    const frame = () => js(`draw(); draw(); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      let hash = 0, lit = 0; for (let i = 0; i < a.length; i += 4) { hash = (Math.imul(hash, 31) + a[i] + a[i + 1] * 7 + a[i + 2] * 13) | 0; if (a[i] | a[i + 1] | a[i + 2]) lit++; }
      return { hash, lit: lit / (w * h), lost: gl.isContextLost() }`);
    const before_ = await frame();
    await js(`const x=gl.getExtension('WEBGL_lose_context');x.loseContext();await new Promise(r=>setTimeout(r,300));x.restoreContext();await new Promise(r=>setTimeout(r,500))`);
    T.restored = { before: before_, after: await frame() };
    await shot('restored.png');
    must(await js('return __picture.state().loaded && !!shown'), '重置後圖不見了');
    must(!T.restored.after.lost && T.restored.after.lit > .9 && T.restored.after.hash === before_.hash, '重置後畫面和重置前不一樣', T.restored);
    checkErrors('畫面重置');

    step('按鈕、拖放、極端尺寸');
    /* 按鈕、拖放、很扁和很瘦的圖、沒有 WebGPU、第一次下載的進度 */
    const log = () => js(`window.said = []; new MutationObserver(() => said.push($('pSaid').textContent)).observe($('pSaid'), { childList: true, characterData: true, subtree: true })`);
    const finished = what => until(async () => { const s = await said(); return DONE.test(s) && s; }, what, 600000);
    await size(1440, 900); await open();
    await send('Page.setInterceptFileChooserDialog', { enabled: true }); chooser = null;
    const at = await js(`const e = $('upload'), r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, hit: document.elementFromPoint(x, y) === e }`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await until(() => chooser, '按「上傳圖片」要跳出選檔視窗');
    T.click = at.hit && !!chooser;
    must(T.click, '「上傳圖片」按鈕點不到', at);
    await send('Page.setInterceptFileChooserDialog', { enabled: false });
    await js(`$('pSaid').textContent = ''`);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type, x: 900, y: 400, data: { items: [], files: [resolve(images[0])], dragOperationsMask: 1 } });
    T.drop = await finished('把檔案拖進畫面');
    must(/^完成/.test(T.drop), '拖放沒有成功', T.drop);
    T.shapes = {};
    for (const [w, h] of [[1024, 60], [60, 1024]]) {
      const r = await js(`const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d');
        const f = g.createLinearGradient(0, 0, ${w}, ${h}); f.addColorStop(0, '#246'); f.addColorStop(1, '#fc8'); g.fillStyle = f; g.fillRect(0, 0, ${w}, ${h});
        g.fillStyle = '#d33'; g.beginPath(); g.arc(${w / 2}, ${h / 2}, 24, 0, 7); g.fill();
        const out = await __picture.load(new File([await new Promise(r => c.toBlob(r))], 'x.png')); const s = __picture.state();
        return { ok: out.ok, error: out.error, size: s.w + 'x' + s.d + 'x' + s.h, cut: s.cut };`);
      T.shapes[w + 'x' + h] = r;
      must(r.ok, `${w}x${h} 的圖沒有成功`, r);
    }
    const solidImage = images.find(f => !result.images[basename(f).replace(/\.[^.]+$/, '')]?.own);
    if (solidImage) {
      await open(); await log();
      await js(`Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true })`);
      T.wasm = { said: await upload(solidImage) };
      Object.assign(T.wasm, await js(`const s = __picture.state(); return { device: s.matteDevice, matteMs: s.ms && s.ms.matte, warned: said.some(t => /沒有可用的 WebGPU/.test(t)) }`));
      must(/^完成/.test(T.wasm.said) && T.wasm.device === 'wasm' && T.wasm.warned, '沒有 WebGPU 時的退路不對', T.wasm);

      await open(); await log();
      await js(`for (const k of await caches.keys()) await caches.delete(k)`);
      T.progress = await js(`const url = '${'data:image/png;base64,' + readFileSync(resolve(solidImage)).toString('base64')}';
        const a = __picture.load(url);
        while (!said.some(t => t.includes('%'))) await new Promise(r => setTimeout(r, 5));
        const from = said.length, b = __picture.load(url);
        const [x, y] = await Promise.all([a, b]);
        const pct = list => list.filter(t => t.includes('%'));
        return { first: x.ok, second: y.ok, sample: [pct(said)[0], pct(said).at(-1)], count: pct(said).length, afterSecond: pct(said.slice(from)).length };`);
      must(!T.progress.first && T.progress.second && T.progress.afterSecond > 0, '第一次下載的進度文字不對', T.progress);
    }
    checkErrors('按鈕、拖放、極端尺寸');

    step('手機寬度');
    /* 沒有 WebGPU：開頁前就拿掉，「請 AI 認圖」要停用並說明 */
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true })` });
    await open();
    T.noGpuMenu = await js(`return { disabled: $('ai').disabled, note: $('aiNote').textContent }`);
    must(T.noGpuMenu.disabled && /沒有 WebGPU/.test(T.noGpuMenu.note), '沒有 WebGPU 時認圖選單沒有停用', T.noGpuMenu);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await open(); await upload(images[0]);

    /* 手機寬度 */
    await size(375, 812); await sleep(500); await shot('mobile.png');
    T.mobile = await js(`const p=$('panel').getBoundingClientRect();return {scroll:document.documentElement.scrollWidth,left:p.left,right:p.right,top:p.top,height:p.height,fits:$('panel').scrollWidth<=$('panel').clientWidth}`);
    must(T.mobile.scroll <= 375 && T.mobile.fits && T.mobile.left >= 0 && T.mobile.right <= 375 && T.mobile.top >= 0, '手機寬度面板超出畫面', T.mobile);
    await js(`$('pDrop').click()`); await sleep(300); await shot('mobile-empty.png');
    must(!errors.length, '主控台有錯誤', errors);
    const qwenAsked = outside().filter(u => /qwen|web-llm|mlc/i.test(u));
    must(!qwenAsked.length, '沒有真的用 Qwen，卻下載了它', qwenAsked.slice(0, 5));
    result.hosts = [...new Set(outside().map(u => new URL(u).host))];
  } catch (e) { if (e !== 'races') bad.push('中斷：' + e.stack); } finally {
    result.errors = errors;
    sessionId = undefined;
    await send('Browser.close').catch(() => chrome.kill());
    ws.close(); server.close();
  }
  result.bad = bad;
  writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
  for (const [n, r] of Object.entries(result.images)) console.log(`${n}：${r.cut ? '主角' : '整張'}${r.own ? '（自帶透明）' : ''} ${r.size}，寬上限 ${r.limit}，毫秒 ${JSON.stringify(r.ms)}，遮罩 ${JSON.stringify(r.stats, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v)}，深淺順序 ${JSON.stringify(r.order)}，存讀相同 ${r.roundTrip}`);
  console.log(JSON.stringify(result.checks, null, 1));
  console.log('連到外面的主機：', result.hosts);
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'pure') pure(); else if (mode === 'browser') await browser(rest); else throw new Error('請寫 pure 或 browser');
finish();
