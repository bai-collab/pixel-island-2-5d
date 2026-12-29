// 在真的 Chrome 裡把圖層的匯出與讀入跑一輪：下載到硬碟 → 用 Node 自己解檔，和畫物件的函式逐點比 → 讀回網頁再比 → 用精靈圖工具打開再比。
// 執行：node sprite-2-5d/tests/layers.mjs <輸出資料夾>
// 分成四段，各開一個 Chrome 同時跑；只想跑一段就在最後加段名（objects、scene、tool、others）。
// 下載的圖、截圖和 result.json 都放在輸出資料夾裡各段自己的資料夾。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';

if (!process.argv[2]) throw new Error('請指定輸出資料夾');
const here = dirname(fileURLToPath(import.meta.url)), page = join(here, '../index.html'), tool = join(here, '../../sprite-sheet-tool/index.html');
const PARTS = ['objects', 'scene', 'tool', 'others'], part = process.argv[3];
if (!part) { // 四段一起跑，全部跑完再印結果；有一段沒過或沒跑完，整體就不算過
  const runs = await Promise.all(PARTS.map(p => new Promise(done => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), process.argv[2], p]), t = Date.now(); let text = '';
    child.stdout.on('data', d => { text += d; }); child.stderr.on('data', d => { text += d; });
    child.on('close', code => done({ p, code, text, sec: Math.round((Date.now() - t) / 1000) }));
  })));
  for (const r of runs) console.log(`【${r.p}】${r.sec} 秒\n${r.text.trim()}\n`);
  const failed = runs.filter(r => r.code !== 0 || !r.text.trim().endsWith('全部通過')).map(r => r.p);
  console.log(failed.length ? '沒通過的段落：' + failed.join('、') : `四段全部通過`);
  process.exit(failed.length ? 1 : 0);
}
if (!PARTS.includes(part)) throw new Error('沒有這一段：' + part);
const out = join(resolve(process.argv[2]), part), down = join(out, 'downloads');
if (existsSync(down)) throw new Error('輸出資料夾裡已經有上一次的結果，請換一個新的資料夾');
for (const d of ['downloads', 'made', 'shots', 'profile']) mkdirSync(join(out, d), { recursive: true });

/* ---------- 自己解 PNG，不靠網頁的程式 ---------- */
function decode(file) {
  const b = readFileSync(file), parts = []; let width, height, size;
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + n);
    if (crc32(b.subarray(p + 4, p + 8 + n)) !== b.readUInt32BE(p + 8 + n)) throw new Error('PNG 檢查碼錯誤：' + type);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); size = { 2: 3, 6: 4 }[body[9]]; if (body[8] !== 8 || !size || body[12]) throw new Error('看不懂的 PNG：' + [...body.subarray(8)]); }
    if (type === 'IDAT') parts.push(body);
    p += n + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), row = width * size, px = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) for (let x = 0, f = raw[y * (row + 1)]; x < row; x++) {
    const a = x >= size ? px[y * row + x - size] : 0, u = y ? px[(y - 1) * row + x] : 0, c = x >= size && y ? px[(y - 1) * row + x - size] : 0, q = a + u - c, qa = Math.abs(q - a), qu = Math.abs(q - u), qc = Math.abs(q - c);
    px[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, u, (a + u) >> 1, qa <= qu && qa <= qc ? a : qu <= qc ? u : c][f];
  }
  if (size === 4) return { width, height, data: px };
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) data.set(px.subarray(i * 3, i * 3 + 3), i * 4);
  return { width, height, data };
}
function encode(name, width, height, dot) { // 做測試用的圖
  const raw = Buffer.alloc((width * 4 + 1) * height), chunk = (t, d) => { const h = Buffer.alloc(8), e = Buffer.alloc(4); h.writeUInt32BE(d.length); h.write(t, 4, 'latin1'); e.writeUInt32BE(crc32(Buffer.concat([h.subarray(4), d]))); return Buffer.concat([h, d, e]); };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(dot(x, y) || [0, 0, 0, 0], y * (width * 4 + 1) + 1 + x * 4);
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  const file = join(out, 'made', name);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  return file;
}
const gridOf = file => file.match(/([0-9]+)欄([0-9]+)列/).slice(1).map(Number);

/* ---------- 正確答案：只取網頁裡畫物件的那幾個函式 ---------- */
const html = readFileSync(page, 'utf8');
const draw = new Function(html.slice(html.indexOf('const hash ='), html.indexOf('/* ============ 2.')) + ';return {THINGS,girl,GW,GH,FRAMES}')();
const NAME = { house: '房子', tree: '樹', pine: '松樹', bush: '灌木', lamp: '路燈', barrel: '木桶', crate: '木箱', rock: '石頭', flowers: '花', ground: '地面', girl: '女孩' };
const objects = Object.entries(NAME).map(([id, name]) => {
  if (id === 'girl') return { id, name, w: draw.GW, d: draw.GW, h: draw.GH - 1, frames: draw.FRAMES, f: (x, y, z, k) => draw.girl(x, y, z, k / draw.FRAMES) };
  const [f, , , w, d, h] = draw.THINGS.find(t => t[0].name === id); return { id, name, w, d, h, frames: 1, f };
});
const hex = v => v.toString(16).padStart(2, '0');
function check(img, cols, rows, o) { // 每一點都要在該在的位置、顏色相同、發光的記號相同；多出來的點也算錯
  const cw = img.width / cols, cd = img.height / rows, per = o.frames > 1 ? cols * rows / o.frames : o.h, ox = (cw - o.w) / 2, oy = (cd - o.d) / 2; let voxels = 0, wrong = 0, glow = 0, painted = 0;
  for (let k = 0; k < o.frames; k++) for (let z = 0; z < o.h; z++) for (let y = 0; y < o.d; y++) for (let x = 0; x < o.w; x++) {
    const c = o.f(x, y, z, k), n = k * per + z, X = x + ox, Y = y + oy; if (!c) continue;
    voxels++; if (c.length > 7) glow++;
    if (X < 0 || Y < 0 || X >= cw || Y >= cd || n >= cols * rows || z >= per) { wrong++; continue; }
    const i = ((Math.floor(n / cols) * cd + Y) * img.width + n % cols * cw + X) * 4, want = [1, 3, 5].map(q => parseInt(c.slice(q, q + 2), 16)).concat(c.length > 7 ? 254 : 255);
    if (want.some((v, q) => v !== img.data[i + q])) wrong++;
  }
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) painted++;
  return { voxels, glow, wrong, extra: painted - voxels };
}

/* ---------- 控制 Chrome ---------- */
const exe = [process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe', process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
if (!exe) throw new Error('找不到 Chrome 或 Edge');
const chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(out, 'profile')}`, '--no-first-run', '--window-size=1440,1000', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, no) => {
  let s = ''; chrome.stderr.on('data', d => { s += d; const i = s.indexOf('ws://'), j = s.indexOf('\n', i); if (i >= 0 && j > i) ok(s.slice(i, j).trim()); });
  setTimeout(() => no(new Error('Chrome 沒有啟動')), 15000).unref();
});
const ws = new WebSocket(wsUrl);
await new Promise(r => { ws.onopen = r; });
let seq = 0, sessionId, chooser = null; const waiting = new Map(), errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
  else if (m.method === 'Page.fileChooserOpened') chooser = m.params;
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
  else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) errors.push(m.params.entry.text.slice(0, 300));
};
const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const js = async code => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('等太久：' + what); await sleep(30); } };
const goto = async file => { await send('Page.navigate', { url: pathToFileURL(file).href }); await until(() => js('return document.readyState==="complete"'), '開啟頁面'); };
const shot = async name => { await sleep(500); writeFileSync(join(out, 'shots', name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
const choose = async file => { const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' }); await send('DOM.setFileInputFiles', { nodeId, files: [file] }); };
const click = async id => { // 真的用滑鼠點，按鈕被蓋住就會點不到
  const p = await js(`const e=document.getElementById('${id}');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:document.elementFromPoint(x,y)===e}`);
  if (!p.hit) throw new Error('點不到：' + id);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
};
const pickKind = name => js(`const s=$('kind');s.value=[...s.options].find(o=>o.text==='${name}').value;s.onchange()`);
const said = () => js(`return $('said').textContent`), hush = () => js(`$('said').textContent=''`);
const arrived = async (file, folder) => { // 等檔案真的寫到硬碟，再搬到自己的資料夾，下次同名才不會混在一起
  const from = join(down, file), to = join(out, 'made', folder, file);
  await until(() => existsSync(from) && statSync(from).size && !existsSync(from + '.crdownload'), '下載 ' + file);
  mkdirSync(dirname(to), { recursive: true }); renameSync(from, to); return to;
};
const save = async (name, folder) => { await hush(); await click('save'); const text = await until(said, '存成圖片 ' + name); return arrived(text.match(/「(.+?)」/)[1], folder); };
const load = async file => { await hush(); await choose(file); return until(said, '讀入 ' + file); };

// 網頁裡的比對：島直接比整個陣列；女孩的外框可能去掉空邊，所以照中心點對齊再比
const READY = `
  window.base = { island, walker };
  window.islandDiff = () => { const n = { color: 0, normal: 0, info: 0 }; for (const k in n) for (let i = 0; i < base.island[k].length; i++) if (base.island[k][i] !== island[k][i]) n[k]++; return n; };
  window.girlDiff = () => { const a = base.walker, b = walker, ox = (a.w - b.w) / 2, oy = (a.d - b.d) / 2; let wrong = 0, seen = 0;
    for (let k = 0; k < 8; k++) for (let z = 0; z < Math.max(a.tall, b.tall); z++) for (let y = 0; y < a.d; y++) for (let x = 0; x < a.w; x++) {
      const X = x - ox, Y = y - oy, i = ((k * a.tall + z) * a.d + y) * a.w + x, j = ((k * b.tall + z) * b.d + Y) * b.w + X, inB = X >= 0 && Y >= 0 && X < b.w && Y < b.d && z < b.tall, inA = z < a.tall;
      if (inA && a.color[i * 4 + 3]) seen++;
      for (let c = 0; c < 4; c++) if ((inA ? a.color[i * 4 + c] : 0) !== (inB ? b.color[j * 4 + c] : 0) || (inA ? a.normal[i * 4 + c] : 0) !== (inB ? b.normal[j * 4 + c] : 0)) { wrong++; break; } }
    return { wrong, seen }; };
  $('swapBox').open = true; $('walk').checked = false; she.u = 5.6; she.step = .1; advance(0); dirty = true;`;
const PINE = ['75,17,48', '75,17,49']; // 小松樹本來少最上面兩點，和大松樹共用一張圖之後會長高，只准差在這兩點
const pineTop = async (what, r) => {
  r.where = await js(`const s=[];for(let i=0;i<base.island.color.length;i+=4)if([0,1,2,3].some(c=>base.island.color[i+c]!==island.color[i+c])){const v=i/4;s.push([v%W,Math.floor(v/W)%D,Math.floor(v/W/D)].join())}return s`);
  must(r.where.join(' ') === PINE.join(' '), what + '，除了小松樹樹頂還有別的地方不同', r.where);
};
const swappedIn = (o, text) => must(/換好了/.test(text), o.name + ' 沒有真的換上去', text); // 沒換上去的話，後面和原本比對也會是 0
const back = o => js(o.id === 'girl' ? 'return girlDiff()' : 'return islandDiff()');
const clean = d => !d.wrong && !d.color && !d.normal && !d.info;

const result = { objects: {}, tool: {}, others: {}, errors }, bad = [];
const must = (ok, what, detail) => { if (!ok) bad.push(what + (detail === undefined ? '' : '：' + JSON.stringify(detail))); };
try {
  result.chrome = (await send('Browser.getVersion')).product;
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  for (const d of ['Page', 'Runtime', 'DOM', 'Log']) await send(d + '.enable');
  const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await size(1440, 900); await goto(page); await js(READY); await shot('panel.png');

  /* 1. 每樣東西：存出去 → Node 解檔比函式 → 讀回來比陣列 → 再存一次，檔案要一模一樣 → 換回原本的 */
  const files = {}, grab = async ids => { for (const o of objects) if (!ids || ids.includes(o.id)) { await pickKind(o.name); files[o.name] = await save(o.name, 'first'); } }; // 其他段要用的圖，自己先存一次
  if (part === 'objects') for (const o of objects) {
    const r = result.objects[o.name] = {};
    await pickKind(o.name);
    const file = files[o.name] = await save(o.name, 'first'), [cols, rows] = gridOf(file), img = decode(file);
    Object.assign(r, { size: `${img.width}x${img.height}`, grid: `${cols}x${rows}`, ...check(img, cols, rows, o) });
    must(!r.wrong && !r.extra && r.voxels, o.name + ' 存出去的圖和原本不同', r);
    r.said = await load(file); swappedIn(o, r.said); r.back = await back(o);
    if (o.id === 'pine') await pineTop('松樹讀回後', r); else must(clean(r.back), o.name + ' 讀回來和原本不同', r.back);
    r.again = readFileSync(await save(o.name, 'again')).equals(readFileSync(file)); must(r.again, o.name + ' 讀回後再存一次，檔案不一樣');
    await click('undo'); r.undo = { ...await js('return islandDiff()'), ...await js('return girlDiff()') }; must(clean(r.undo), o.name + ' 換回原本的之後不同', r.undo);
  }

  /* 2. 除了松樹，全部同時換成存出去的圖，畫面要和原本一點不差，白天晚上都一樣。
        女孩另外比：她的外框變小，顯示卡在兩格交界處的四捨五入會不同，准許零星幾點、顏色差很小 */
  const far = (a, b) => { const p = decode(join(out, 'shots', a)), q = decode(join(out, 'shots', b)); let n = 0, most = 0; for (let i = 0; i < p.data.length; i += 4) { const e = Math.max(...[0, 1, 2].map(c => Math.abs(p.data[i + c] - q.data[i + c]))); if (e) n++; most = Math.max(most, e); } return { n, most }; }, same = (a, b) => far(a, b).n;
  if (part === 'scene') {
  await grab();
  const alone = on => js(`document.querySelector('.panel').style.visibility='${on ? 'hidden' : ''}'`);
  await alone(true); await shot('a-day.png'); await js('setNight(true)'); await shot('a-night.png'); await js('setNight(false)'); await alone(false);
  for (const o of objects) if (o.id !== 'pine' && o.id !== 'girl') { await pickKind(o.name); swappedIn(o, await load(files[o.name])); }
  await alone(true); await shot('b-day.png'); await js('setNight(true)'); await shot('b-night.png');
  result.all = { day: same('a-day.png', 'b-day.png'), night: same('a-night.png', 'b-night.png'), dayNight: same('a-day.png', 'a-night.png'), lights: await js('return JSON.stringify([lampAt,roomAt])===JSON.stringify([LAMP_AT,ROOM_AT])') };
  must(!result.all.day && !result.all.night && result.all.dayNight > 1000 && result.all.lights, '全部換成自己存的圖之後，畫面和原本不同', result.all);
  await alone(false); await pickKind('女孩'); swappedIn({ name: '女孩' }, await load(files['女孩'])); await alone(true); await shot('c-night.png'); await js('setNight(false)'); await shot('c-day.png'); await js('setNight(true)');
  result.girl = { day: far('b-day.png', 'c-day.png'), night: far('b-night.png', 'c-night.png') };
  must([result.girl.day, result.girl.night].every(d => d.n <= 90 && d.most <= 8), '女孩換成自己存的圖之後，畫面差太多', result.girl);
  await js(`const x=gl.getExtension('WEBGL_lose_context');x.loseContext();await new Promise(r=>setTimeout(r,300));x.restoreContext();await new Promise(r=>setTimeout(r,500))`);
  await shot('restored.png'); result.restored = same('c-night.png', 'restored.png'); must(!result.restored, '顯示卡重置後畫面不同', result.restored);

  /* 滾輪：往滑鼠指的地方放大、那一點留在原位；有上下限；縮回去回到正中間；在面板上滾不會動到畫面 */
  const wheel = async (x, y, deltaY, more = {}) => { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, ...more }); await sleep(120); };
  const under = (x, y) => js(`const z=view.zoom,c=Math.cos(cam.turn),s=Math.sin(cam.turn),a=(${x}/view.big-canvas.width/2)/z,b=(${y}/view.big-canvas.height/2+view.low/2)/z/Math.sin(cam.tilt);return [cam.x+c*a+s*b,cam.y-s*a+c*b,cam.zoom]`);
  const zoomed = result.wheel = {};
  for (const [name, w, h, x, y] of [['wide', 1440, 900, 800, 330], ['phone', 390, 844, 215, 60]]) {
    await size(w, h); await js(`setNight(false);$('spin').checked=$('follow').checked=$('walk').checked=false;cam.zoom=1;cam.panX=cam.panY=0;dirty=true`); await sleep(300);
    const r = zoomed[name] = { from: await under(x, y) };
    await wheel(x, y, -100); await wheel(x, y, -100); await wheel(x, y, -100); r.near = await under(x, y);
    must(r.near[2] > 1.4 && Math.hypot(r.near[0] - r.from[0], r.near[1] - r.from[1]) < .01, '滾輪放大後，滑鼠指的地方跑掉了', r); await shot('wheel-' + name + '.png');
    for (let i = 0; i < 20; i++) await wheel(x, y, -100); r.most = await js('return cam.zoom'); await shot('wheel-' + name + '-most.png');
    await wheel(x, y, 30, { modifiers: 2 }); r.pinch = await js('return cam.zoom'); must(r.pinch < r.most, '觸控板兩指縮小沒有反應', r);
    for (let i = 0; i < 30; i++) await wheel(x, y, 100); r.least = await js('return [cam.zoom,cam.panX,cam.panY]'); await shot('wheel-' + name + '-least.png');
    must(r.most === 6 && r.least[0] === .5 && !r.least[1] && !r.least[2], '滾輪的上下限不對，或縮回去沒有回到正中間', r);
  }
  await size(1440, 900); await js(`cam.zoom=1;$('follow').checked=true;dirty=true`); await sleep(1800); await wheel(800, 330, -100);
  zoomed.follow = await js('return [cam.zoom,cam.panX,cam.panY,Math.hypot(cam.x-she.x,cam.y-she.y)]'); must(zoomed.follow[0] > 1 && !zoomed.follow[1] && !zoomed.follow[2] && zoomed.follow[3] < .01, '跟著女孩時滾輪不對', zoomed.follow);
  await alone(false); const spot = await js(`const r=$('panel').getBoundingClientRect();return [r.x+r.width/2,r.y+30]`); await wheel(...spot, -100);
  must(await js('return cam.zoom') === zoomed.follow[0], '在面板上滾動，畫面也跟著縮放');
  // 放大移到旁邊 → 勾「跟著女孩」→ 縮到最小 → 取消跟著：島要回到正中間
  await js(`$('follow').checked=false;cam.zoom=1;cam.panX=cam.panY=0;dirty=true`); await sleep(1800);
  for (let i = 0; i < 6; i++) await wheel(1100, 300, -100);
  const moved = await js('return Math.hypot(cam.panX,cam.panY)');
  await js(`$('follow').checked=true;$('follow').oninput()`); await sleep(300);
  for (let i = 0; i < 20; i++) await wheel(800, 330, 100);
  await js(`$('follow').checked=false;$('follow').oninput()`); await sleep(1800);
  zoomed.unfollow = await js('return [cam.zoom,cam.panX,cam.panY]'); must(moved > 10 && zoomed.unfollow[0] === .5 && !zoomed.unfollow[1] && !zoomed.unfollow[2], '跟著女孩時縮小，取消跟著後島沒有回到正中間', [moved, zoomed.unfollow]);

  }

  /* 3. 用精靈圖工具打開：猜格、逐點比；再從工具匯出，讀回小島 */
  if (part === 'tool') {
  await grab();
  for (const o of objects) {
    const r = result.tool[o.name] = {}, [cols, rows] = gridOf(files[o.name]), img = decode(files[o.name]);
    await goto(tool); await choose(files[o.name]); await until(() => js('return !!st.grid'), '精靈圖工具讀圖');
    r.want = `${cols}x${rows}`; r.guess = await js(`return st.grid.cols+'x'+st.grid.rows`); r.keyed = await js(`return $('keyOn').checked`);
    if (r.guess !== r.want) await js(`$('cols').value=${cols};$('cols').oninput();$('rows').value=${rows};$('rows').oninput()`);
    r.cut = await js('return [st.grid.cols,st.grid.rows,st.grid.cellW,st.grid.cellH,st.grid.restX,st.grid.restY].join()');
    r.pixels = Buffer.from(await js(`let s='';for(const v of st.img.data)s+=String.fromCharCode(v);return btoa(s)`), 'base64').equals(Buffer.from(img.data));
    must(!r.keyed && r.pixels && r.cut === [cols, rows, img.width / cols, img.height / rows, 0, 0].join(), o.name + ' 用精靈圖工具打開不對', r);
    r.blank = await js('return st.frames.map((f,i)=>f.on?0:i+1).filter(Boolean)');
    if (o.id === 'girl') { // 工具會跳過空白格，走路中間有兩格剛好是空的，不補回來後面全部錯位
      for (const n of r.blank) { await js(`$('strip').querySelectorAll('button')[${n - 1}].click();$('toggle').click()`); }
      r.kept = await js('return st.frames.every(f=>f.on)');
    }
    if (o.id === 'house') { await js(`if(st.playing)$('play').click()`); await shot('tool-house.png'); }
    await js(`$('outCols').value=${cols};$('outCols').oninput();$('savePng').click()`);
    r.file = await arrived(await js(`return Core.safeName($('anim').value)+'.png'`), 'tool');
  }
  await goto(page); await js(READY);
  for (const o of objects) {
    const r = result.tool[o.name]; await pickKind(o.name); r.said = await load(r.file); swappedIn(o, r.said); r.back = await back(o); delete r.file;
    if (o.id === 'pine') await pineTop('松樹經過精靈圖工具再讀回來', r); else must(clean(r.back), o.name + ' 經過精靈圖工具再讀回來不同', r);
    await js(`$('undo').click()`);
  }

  }

  /* 4. 別人的圖：顏色一點不差；切不開要說明，而且場景不能壞 */
  if (part === 'others') {
  await grab(['house', 'tree']);
  const T = result.others, state = () => js(`return [...swapped.values()].map(l=>[l.w,l.d,l.h].join('x')).join()`);
  await pickKind('木箱');
  T.rainbow = await load(encode('全部色值-4欄2列.png', 64, 32, (x, y) => { const v = y % 16 * 16 + x % 16; return [v, 255 - v, v ^ 85, (Math.floor(y / 16) * 4 + Math.floor(x / 16)) % 2 ? 254 : 255]; }));
  const rainbow = (x, y, z) => { const v = y * 16 + x; return '#' + hex(v) + hex(255 - v) + hex(v ^ 85) + (z % 2 ? '*' : ''); };
  T.rainbowWrong = await js(`const l=swapped.get(crate),hex=${hex},f=${rainbow};let n=0;l.cells.forEach((c,i)=>{if(c!==f(i%16,Math.floor(i/16)%16,Math.floor(i/256)))n++});return [l.w,l.d,l.h,n].join()`);
  must(T.rainbowWrong === '16,16,8,0', '256 種色值讀進來有差', T.rainbowWrong);
  const rainbowFile = await save('木箱', 'rainbow'); T.rainbowOut = check(decode(rainbowFile), ...gridOf(rainbowFile), { w: 16, d: 16, h: 8, frames: 1, f: rainbow });
  must(!T.rainbowOut.wrong && !T.rainbowOut.extra, '256 種色值存出去有差', T.rainbowOut);
  await js(`$('undo').click()`); must(clean(await js('return islandDiff()')), '木箱換回原本的之後不同');

  const ball = (n, layers, a = 255) => (x, y) => { const z = Math.floor(y / n), r = n / 2 - 1 - Math.max(0, z - layers / 2) * n / layers * .8; return Math.hypot(x - n / 2 + .5, y % n - n / 2 + .5) < r ? [220, 90 + z * 2, 60, a] : null; };
  await pickKind('樹');
  // 真的按「讀入圖片」，從跳出來的選檔視窗給檔案
  await send('Page.setInterceptFileChooserDialog', { enabled: true }); await hush(); await click('load'); await until(() => chooser, '選檔視窗');
  await send('DOM.setFileInputFiles', { backendNodeId: chooser.backendNodeId, files: [files['樹']] }); T.button = await until(said, '按鈕讀入'); await send('Page.setInterceptFileChooserDialog', { enabled: false });
  must(/樹換好了：43 層/.test(T.button), '按「讀入圖片」沒有換上', T.button);
  T.strip = await load(encode('直排.png', 20, 400, ball(20, 20))); const kept = await state(); must(/x20$/.test(kept), '直排正方形格子沒有自動切對', kept);
  T.ask = await load(encode('看不出格數.png', 60, 140, (x, y) => x % 20 > 1 && x % 20 < 18 && y % 14 > 1 && y % 14 < 12 ? [60, 90 + Math.floor(y / 14) * 12, 200, 255] : null));
  T.askBoxes = await js(`return $('cols').value+'|'+$('rows').value`); must(T.askBoxes === '|', '看不出格數時欄和列要留空，填什麼數字才都有反應', T.askBoxes);
  must(/請把欄和列都填上/.test(T.ask) && await state() === kept, '看不出格數時應該請人填，而且場景不動', [T.ask, await state()]);
  T.badCut = await js(`$('cols').value=7;$('cols').onchange();$('rows').value=7;$('rows').onchange();return $('said').textContent`); must(/沒辦法剛好/.test(T.badCut) && await state() === kept, '切不開時應該說明', T.badCut);
  T.halfCut = await js(`$('cols').value=1.5;$('rows').value=10;$('cols').onchange();return $('said').textContent`); must(/沒辦法剛好/.test(T.halfCut) && await state() === kept, '欄數填小數應該說明', T.halfCut);
  T.filled = await js(`$('cols').value=3;$('cols').onchange();$('rows').value=10;$('rows').onchange();return $('said').textContent`); must(await state() === '16x10x30', '填對格數後沒有換上', [T.filled, await state()]);
  await shot('filled.png');
  T.tall = await load(encode('高塔.png', 16, 16 * 64, ball(16, 200))); must(/超出小島/.test(T.tall), '太高時應該提醒', T.tall); await shot('tall.png');
  T.empty = await load(encode('空的.png', 20, 40, () => null)); must(/空的/.test(T.empty), '空的圖應該說明', T.empty);
  T.big = await load(encode('太大-2欄2列.png', 512, 512, (x, y) => (x + y) % 9 ? [9, 9, 9, 255] : null)); must(/放不下/.test(T.big), '格子太大應該說明', T.big);
  T.margin = await load(encode('四周很空-2欄1列.png', 512, 256, (x, y) => Math.abs(x % 256 - 127.5) < 10 && Math.abs(y - 127.5) < 6 ? [9, 99, 9, 255] : null)); must(await state() === '20x20x2', '四周空白很多的圖應該去掉四邊一樣寬的空白', [T.margin, await state()]);
  { // 把樹的圖放大兩倍、換個看不出格數的檔名：用鍵盤填回一樣的 7 欄 7 列也要能換上
    const t = decode(files['樹']); T.twice = await load(encode('放大的樹.png', t.width * 2, t.height * 2, (x, y) => t.data.subarray(((y >> 1) * t.width + (x >> 1)) * 4, ((y >> 1) * t.width + (x >> 1)) * 4 + 4)));
    for (const id of ['cols', 'rows']) { await click(id); await send('Input.insertText', { text: '7' }); await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); }
    T.twiceSaid = await said(); must(await state() === '62x62x43', '填回和原本一樣的欄列數沒有換上', [T.twiceSaid, await state()]);
  }
  T.layers = await load(encode('太多層-16欄16列.png', 160, 160, (x, y) => x % 10 && y % 10 ? [90, 90, 90, 255] : null)); must(/最多 255 層/.test(T.layers), '太多層應該寫出上限', T.layers);
  T.huge = await load(encode('超大.png', 4200, 4200, () => null)); must(/太大/.test(T.huge), '整張圖太大應該說明', T.huge);
  writeFileSync(join(out, 'made', '不是圖片.png'), 'hello'); T.notImage = await load(join(out, 'made', '不是圖片.png')); must(/讀不出來/.test(T.notImage), '不是圖片應該說明', T.notImage);
  const lights = () => js('return swapped.get(tree).cells.filter(c=>c&&c.length>7).length');
  const inner = ball(18, 11, 252), rough = (x, y) => inner(x - 1, Math.floor(y / 20) * 18 + y % 20 - 1) || ball(20, 10, 120)(x, y); // 裡面 99%，外圈半透明
  T.faint = await load(encode('去背不乾淨.png', 20, 200, (x, y) => x % 20 && y % 20 && x % 20 < 19 && y % 20 < 19 ? rough(x, y) : null)); T.faintBox = { ...await js(`return {shown:!$('glowBox').hidden,on:$('glow').checked}`), lights: await lights() };
  must(T.faintBox.shown && !T.faintBox.on && !T.faintBox.lights, '邊緣半透明的圖不該自動發光', T.faintBox);
  await click('glow'); T.faintOn = await lights(); must(T.faintOn > 1000, '勾選後應該發光', T.faintOn);
  await js(`$('undo').click()`); must(clean(await js('return islandDiff()')), '樹換回原本的之後不同');

  /* 移除場景裡的東西：每樣都要真的不見、別的東西不動，放回來要和原本一點不差 */
  T.hidden = {};
  for (const o of objects) {
    await pickKind(o.name); await click('hide');
    const r = T.hidden[o.name] = await js(`const k=chosen(),ids=new Set(THINGS.map((t,i)=>t[0]===k?i+1:0));let left=0,other=0,went=0;
      if(k===girl)left=walker.color.filter(v=>v).length;
      for(let i=0;i<W*D*H;i++){const was=base.island.info[i*2],now=island.info[i*2];if(island.color[i*4+3]&&ids.has(now))left++;
        if(ids.has(was)&&base.island.color[i*4+3])went++;else if([0,1,2,3].some(c=>base.island.color[i*4+c]!==island.color[i*4+c]))other++}
      return {left,other,went,said:$('said').textContent,button:$('hide').textContent,option:$('kind').selectedOptions[0].text,all:!$('showAll').hidden,lamp:lampAt[2]>0,room:roomAt[2]>0,walk:$('walk').disabled}`);
    must(!r.left && !r.other && (o.id === 'girl' || r.went) && /移除了/.test(r.said) && r.button === '放回島上' && /已移除/.test(r.option) && r.all, o.name + ' 沒有乾淨移除', r);
    must(r.lamp === (o.id !== 'lamp') && r.room === (o.id !== 'house') && r.walk === (o.id === 'girl'), o.name + ' 移除後，燈光或女孩的選項不對', r);
    await click('hide'); must(clean(await back(o)) && await js('return !gone.size&&$("showAll").hidden&&lampAt[2]>0&&roomAt[2]>0'), o.name + ' 放回來和原本不同');
  }
  for (const n of ['房子', '女孩', '路燈', '松樹']) { await pickKind(n); await click('hide'); }
  await shot('hidden-day.png'); await js('setNight(true)'); await shot('hidden-night.png'); await js('setNight(false)');
  await click('showAll'); must(clean(await js('return islandDiff()')) && clean(await js('return girlDiff()')) && await js('return !$("walk").disabled'), '全部放回來之後和原本不同');
  await pickKind('房子'); await click('hide'); T.reload = await load(files['房子']); must(/換好了/.test(T.reload) && await js('return !gone.size&&$("hide").textContent==="從島上移除"') && clean(await js('return islandDiff()')), '移除後再讀入圖片，沒有放回來', T.reload);
  const cuts = () => js(`return [...document.querySelectorAll('.cut')].map(e=>e.hidden)`);
  await click('hide'); T.cutUsed = await cuts(); must(T.cutUsed.every(Boolean), '移除中、圖已經用上的東西不該出現欄數列數', T.cutUsed); await click('hide'); await click('undo');
  // 移除中的東西讀到一張看不出格數的圖：欄數列數要出得來，填了才放得回去
  await pickKind('木箱'); await click('hide');
  T.hiddenAsk = await load(encode('移除中看不出格數.png', 13, 7, () => [200, 80, 40, 255])); T.cutBad = await cuts();
  must(/請把欄和列都填上/.test(T.hiddenAsk) && T.cutBad.length > 0 && !T.cutBad.some(Boolean) && await js('return gone.has(chosen())'), '移除中讀到看不出格數的圖，欄數列數沒出來', [T.hiddenAsk, T.cutBad]);
  await click('undo'); await click('hide'); must(clean(await js('return islandDiff()')), '放回木箱後和原本不同');
  await pickKind('樹'); T.under = await js(`const n=()=>{let c=0;for(let i=0;i<W*D*H;i++)if(island.color[i*4+3]&&island.info[i*2]===4)c++;return c};
    shown={l:original(barrel),x:70,y:60};rebuild(tree);const a=n();$('hide').click();const b=n(),said=$('said').textContent;shown=null;rebuild(tree);const c=n();$('hide').click();return {a,b,c,said}`);
  must(T.under.a > 0 && T.under.a === T.under.b && !T.under.c && /大樹不會/.test(T.under.said) && clean(await js('return islandDiff()')), '有上傳的圖時移除大樹不對', T.under);

  /* 5. 真的會用到的情況：改屋頂顏色、女孩換成比較大的角色、路燈換成不發光的 */
  const roof = decode(files['房子']), grid = files['房子'].match(/-[0-9]+欄[0-9]+列/)[0];
  await pickKind('房子');
  T.blue = await load(encode(`藍屋頂${grid}.png`, roof.width, roof.height, (x, y) => { const [r, g, b, a] = roof.data.subarray((y * roof.width + x) * 4, (y * roof.width + x) * 4 + 4); return r > 130 && g < 90 && b < 75 && g < r / 2 + 3 ? [b, g, r, a] : [r, g, b, a]; }));
  T.blueRoof = await js(`let n=0,other=0;for(let i=0;i<base.island.color.length;i+=4){const p=base.island.color,q=island.color;if(p[i]===q[i]&&p[i+1]===q[i+1]&&p[i+2]===q[i+2]&&p[i+3]===q[i+3])continue;if(p[i]===q[i+2]&&p[i+2]===q[i]&&p[i+1]===q[i+1]&&p[i+3]===q[i+3])n++;else other++}return {n,other}`);
  must(/換好了/.test(T.blue) && T.blueRoof.n > 1000 && !T.blueRoof.other, '改過顏色的房子沒有換對', [T.blue, T.blueRoof]);
  await pickKind('女孩');
  T.girlBad = await load(encode('女孩-7欄1列.png', 140, 20, x => x % 20 > 3 ? [200, 60, 60, 255] : null)); must(/8 的倍數/.test(T.girlBad), '女孩格數不對應該說明', T.girlBad);
  T.girlBig = await load(encode('女孩-16欄1列.png', 64 * 16, 64, x => x % 64 > 3 ? [200, 60, 60, 255] : null)); must(/放不下/.test(T.girlBig) && clean(await js('return girlDiff()')), '女孩太大應該說明', T.girlBig);
  T.robot = await load(encode('機器人-30欄8列.png', 30 * 24, 8 * 24, (x, y) => {
    const z = Math.floor(x / 24), u = x % 24 - 11.5, v = y % 24 - 11.5, s = Math.sin(Math.floor(y / 24) / 8 * Math.PI * 2) * 4;
    if (z < 8) return Math.abs(Math.abs(u) - 4) < 2 && Math.abs(v - (u > 0 ? s : -s) * (8 - z) / 8) < 2 ? [70, 80, 100, 255] : null;
    if (Math.abs(u) > (z < 20 ? 8 : 6) || Math.abs(v) > (z < 20 ? 5 : 6)) return null;
    return z > 23 && z < 27 && v > 5 && Math.abs(Math.abs(u) - 3) < 1.1 ? [255, 230, 90, 254] : z < 20 ? [120, 160, 190, 255] : [170, 190, 205, 255];
  }));
  T.robotIs = await js('const l=swapped.get(girl);return [l.w,l.d,l.h,l.cells.filter(c=>c&&c.length>7).length,walker.w,walker.d,walker.tall].join()');
  must(/換好了/.test(T.robot) && T.robotIs === '16,16,30,96,16,16,31', '機器人沒有換對', [T.robot, T.robotIs]);
  await shot('changed-day.png'); await js(`$('follow').checked=true;dirty=true`); await sleep(1500); await shot('changed-follow.png'); await js(`$('follow').checked=false;dirty=true`); await sleep(1500);
  await js('setNight(true)'); await shot('changed-night.png');
  await pickKind('路燈');
  T.darkLamp = await load(encode('暗路燈.png', 9, 9 * 27, (x, y) => { const z = Math.floor(y / 9); return Math.max(Math.abs(x - 4), Math.abs(y % 9 - 4)) <= (z < 2 ? 2 : z < 18 ? 0 : 2) ? [90, 90, 110, 255] : null; }));
  T.lampOff = await js('return lampAt[2]'); must(T.lampOff < -1000, '不發光的路燈不該照亮地面', T.lampOff); await shot('changed-night-darklamp.png');

  /* 6. 大角色的光影：最大 40 × 40 走到小路最右邊，朝太陽的那一面不能有黑塊；會發光的點不能擋光 */
  await js(`setNight(false); $('follow').checked = false;
    window.look = turn => { cam.turn = turn; cam.tilt = .66; cam.follow = 0; cam.x = W / 2; cam.y = D / 2; $('sun').value = 90; she.u = .3; she.step = .1; advance(0); draw();
      const w = canvas.width, h = canvas.height, shown = new Uint8Array(w * h * 4), place = new Uint8Array(w * h * 4), normal = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, shown);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.readBuffer(gl.COLOR_ATTACHMENT2); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, place);
      gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, normal); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { w, h, shown, place, normal }; };`);
  const block = (name, side, a) => encode(name, side * 30, side * 8, () => [150, 150, 150, a]);
  await pickKind('女孩'); T.wide = await load(block('大方塊-30欄8列.png', 40, 255)); must(/換好了：30 層，每層 40 × 40 點/.test(T.wide), '40 × 40 的角色沒有換上', T.wide);
  T.sunny = await js(`const o={lit:0,dark:0};for(const turn of [-1.2,-.6,0,.6]){const v=look(turn);for(let i=0;i<v.place.length;i+=4){if([0,-4,4,-v.w*4,v.w*4].some(k=>v.place[i+k+3]!==200))continue;const n=(v.normal[i]-128)/127*.72+(v.normal[i+2]-128)/127*.694;if(n<.6||v.place[i+2]<50)continue;v.shown[i]>125?o.lit++:o.dark++}}return o`);
  must(T.sunny.lit > 500 && T.sunny.dark < T.sunny.lit * .005, '大角色走到右邊時，朝太陽的一面有黑塊', T.sunny); await shot('wide.png');
  const ground = `const g=v=>{const s=new Map();for(let y=1;y<v.h-1;y++)for(let x=1;x<v.w-1;x++){const i=(y*v.w+x)*4;if([0,-4,4,-v.w*4,v.w*4].every(k=>v.place[i+k+3]===1))s.set(i,v.shown[i]+','+v.shown[i+1]+','+v.shown[i+2])}return s};`;
  T.glowBlock = await load(block('發光方塊-30欄8列.png', 20, 254)); await js('window.a=look(.62)');
  T.solidBlock = await load(block('實心方塊-30欄8列.png', 20, 255)); await js('window.b=look(.62)');
  await load(encode('一點點-1欄8列.png', 3, 24, (x, y) => x === 1 && y % 3 === 1 ? [9, 9, 9, 255] : null)); await js('window.c=look(.62)');
  T.shade = await js(ground + `const A=g(a),B=g(b),C=g(c),n=m=>{let k=0;for(const [i,v] of m)if(C.has(i)&&C.get(i)!==v)k++;return k};return {glow:n(A),solid:n(B)}`);
  must(/6600|發光/.test(T.glowBlock) && T.shade.solid > 200 && T.shade.glow < 10, '會發光的角色不該在地上投影子', T.shade);

  /* 7. 顯示卡重置的途中改欄數：說明原因，恢復後照常 */
  T.lost = await js(`const x=gl.getExtension('WEBGL_lose_context');x.loseContext();await new Promise(r=>setTimeout(r,200));$('cols').value=1;$('cols').onchange();const s=$('said').textContent;x.restoreContext();await new Promise(r=>setTimeout(r,500));$('cols').onchange();return s+'|'+$('said').textContent`);
  must(/重新啟動.*[|].*換好了/.test(T.lost), '顯示卡重置途中改欄數的說明不對', T.lost);

  /* 8. 手機寬度 */
  await size(375, 812); await shot('mobile-open.png');
  result.mobile = await js(`const p=$('panel').getBoundingClientRect();return {scroll:document.documentElement.scrollWidth,panel:[p.left,p.right,p.top,p.bottom],fits:$('panel').scrollWidth<=$('panel').clientWidth}`);
  must(result.mobile.scroll <= 375 && result.mobile.fits && result.mobile.panel[2] >= 0, '手機寬度超出畫面', result.mobile);
  await js(`$('swapBox').open=false`); await shot('mobile-closed.png');
  }
  must(!errors.length, '主控台有錯誤', errors);
} catch (e) { bad.push('中斷：' + e.stack); } finally {
  sessionId = undefined;
  await send('Browser.close').catch(() => {});
  ws.close();
}
result.bad = bad;
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
for (const [n, r] of Object.entries(result.objects)) console.log(`${n}：圖 ${r.size}，${r.grid}，${r.voxels} 點（發光 ${r.glow}），存出去差 ${r.wrong}、多 ${r.extra}，讀回差 ${JSON.stringify(r.back)}`);
for (const [n, r] of Object.entries(result.tool)) console.log(`${n}：應該是 ${r.want}，工具猜 ${r.guess}，再匯出讀回差 ${JSON.stringify(r.back)}`);
if (part === 'scene') console.log(JSON.stringify({ 全部換掉: result.all, 女孩: result.girl, 顯示卡重置: result.restored }));
if (part === 'others') console.log(JSON.stringify({ 訊息: result.others, 手機: result.mobile }, null, 1));
console.log(bad.length ? '沒通過：\n' + bad.join('\n') : '全部通過');
process.exitCode = bad.length ? 1 : 0;
