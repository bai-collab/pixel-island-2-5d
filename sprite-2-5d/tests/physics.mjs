// 物理引擎的測試。
// pure 只測計算，不開瀏覽器；browser 開無頭 Chrome 用真的滑鼠和手指操作網頁：
//   node sprite-2-5d/tests/physics.mjs pure            全部（約一分鐘）
//   node sprite-2-5d/tests/physics.mjs pure <組名>...   只跑某幾組：free momentum slope float stack sleeping forces chaos time mass pendulum arm stand walk knock tree
//   node sprite-2-5d/tests/physics.mjs browser <新資料夾> <加物理以前的 index.html>   幾段（pick same drag change girl card tree follow aim 一起跑，perf 單獨跑），每段一分鐘內
// 標準答案都是這支測試用公式自己算的，不呼叫待測的程式。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), html = readFileSync(join(here, '../index.html'), 'utf8').replace(/\r\n/g, '\n');
const between = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); if (a < 0 || b < 0) throw new Error('網頁裡找不到這一段：' + from); return html.slice(a, b); };
const PHYS = new Function(between('// ===PHYSICS-PURE-START===', '// ===PHYSICS-PURE-END===') + ';return PHYS')();
const scene = new Function(between('const hash =', '/* ============ 2.') + ';return {W,D,TOP,LOOP,THINGS,house,houseInside,barrel,crate,rock,flowers,ground}')();
const page = new Function(between('const hash =', '/* ============ 3.') + ';return {W,D,H,TOP,THINGS,barrel,crate,rock,flowers,makeIsland,inPond,tree,pine,bush}')();
/* 島上原本的五棵樹（照網頁的位置種） */
const KINDS = () => new Map([[page.tree, 'tree'], [page.pine, 'pine'], [page.bush, 'bush']]);
const woods = () => page.THINGS.filter(t => KINDS().has(t[0])).map(([f, x, y, w, d, h]) => ({ kind: KINDS().get(f), f, x, y, w, d, h }));
const plantOne = (t, origin = [t.x, t.y, page.TOP + 1]) => PHYS.makeTree(t.kind, t.kind, t.w, t.d, t.h, t.f, origin, false);
const S = .05, STEP = 1 / 240, G = 9.8, FRAME = 1 / 60;

let bad = [], checks = 0;
const must = (ok, what, detail) => { checks++; console.log(`  ${ok ? '過' : '沒過'}　${what}${detail === undefined ? '' : '：' + detail}`); if (!ok) bad.push(what); };
const near = (got, want, tol, what, unit = '') => must(Math.abs(got - want) <= Math.abs(want) * tol, what, `實測 ${got.toFixed(4)}${unit}，標準 ${want.toFixed(4)}${unit}，差 ${(Math.abs(got / want - 1) * 100).toFixed(2)}%（容許 ${tol * 100}%）`);
const len = v => Math.hypot(v[0], v[1], v[2]);
const rand = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* ---------- 做測試用的場景和東西 ---------- */
const flat = () => PHYS.makeStatic(124, 112, 8, () => true); // 上緣在 z = 0.4 公尺的平地，6.2 × 5.6 公尺
const FLOOR = .4;
let islandCache = null;
function island() { // 真的小島：地面、房子、樹、松樹、灌木、路燈（花和會動的東西不算）
  if (islandCache) return islandCache;
  const cells = new Uint8Array(124 * 112 * 58);
  for (const [f, ox, oy, w, d, h] of scene.THINGS) {
    if ([scene.flowers, scene.barrel, scene.crate, scene.rock].includes(f)) continue;
    const oz = f === scene.ground ? 0 : scene.TOP + 1;
    for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) if (f(x, y, z) || f === scene.house && scene.houseInside(x, y, z)) cells[((z + oz) * 112 + y + oy) * 124 + x + ox] = 1;
  }
  return islandCache = PHYS.makeStatic(124, 112, 58, (x, y, z) => cells[(z * 112 + y) * 124 + x]);
}
/* 和網頁打開物理時完全一樣的固定場景（照 physSync 的寫法）：池塘挖深、花不算、可動物原位佔住的格子也不算 */
let pageCache = null;
function pageScene() {
  if (pageCache) return pageCache;
  const movable = new Set(); page.THINGS.forEach(([f], n) => { if ([page.barrel, page.crate, page.rock, page.tree, page.pine, page.bush].includes(f)) movable.add(n); }); // 樹是剛體，不算固定場景
  const base = page.makeIsland({ deep: true, skip: movable }), home = page.makeIsland({ deep: true }), flower = page.THINGS.findIndex(t => t[0] === page.flowers) + 1;
  const full = (x, y, z) => { const i = (z * page.D + y) * page.W + x; return base.full[i] && base.info[i * 2] !== flower && !movable.has(home.info[i * 2] - 1); };
  const st = PHYS.makeStatic(page.W, page.D, page.H, full);
  const water = { inside: (x, y) => page.inPond(x / S - .5, y / S - .5), surface: page.TOP * S };
  const solid = p => { const [x, y, z] = p.map(v => Math.floor(v / S)); return x >= 0 && y >= 0 && z >= 0 && x < page.W && y < page.D && z < page.H && !!full(x, y, z); }; // 測試自己查格子，不經過引擎
  return pageCache = { st, water, solid };
}
const shapes = {
  crate: () => PHYS.makeShape(10, 10, 10, (x, y, z) => scene.crate(x, y, z)),
  barrel: () => PHYS.makeShape(9, 9, 12, (x, y, z) => scene.barrel(x, y, z)),
  rock: () => PHYS.makeShape(11, 9, 6, (x, y, z) => scene.rock(x, y, z)),
  slab: () => PHYS.makeShape(10, 10, 4, () => true),
  image: () => PHYS.makeShape(48, 20, 50, () => true),
};
const MAT = { crate: 'wood', barrel: 'wood', rock: 'stone', slab: 'wood', image: 'photo' };
const thing = (kind, pos, more = {}) => PHYS.makeBody({ name: kind, shape: shapes[kind](), material: MAT[kind], pos, ...more });
const run = (W, sec, each) => { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { PHYS.step(W, STEP); if (each && each(i, (i + 1) * STEP) === false) break; } };

/* ---------- 1. 自由落下、丟出去的落點 ---------- */
function free() {
  for (const [name, g] of [['地球', 9.8], ['月球', 1.62], ['木星', 24.8]]) {
    const drop = 2, W = PHYS.makeWorld({ gravity: g, air: 0, statics: [flat()] }), b = PHYS.addBody(W, thing('crate', [3, 2.8, FLOOR + .25 + drop]));
    let last = drop, hit = 0;
    run(W, 6, (i, t) => { const h = b.x[2] - .25 - FLOOR; if (h <= 0) { hit = t - STEP * -h / (last - h); return false; } last = h; });
    near(hit, Math.sqrt(2 * drop / g), .02, `${name}上從 2 公尺落下的時間`, ' 秒');
  }
  const throwIt = (air) => {
    const W = PHYS.makeWorld({ air, statics: [flat()] }), b = PHYS.addBody(W, thing('crate', [.6, 1.5, FLOOR + .25 + 1.5]));
    b.v.set([3, 1, 3]);
    let prev = [...b.x], land = null;
    run(W, 3, () => { const h = b.x[2] - .25 - FLOOR; if (h <= 0) { const h0 = prev[2] - .25 - FLOOR, f = h0 / (h0 - h); land = [prev[0] + (b.x[0] - prev[0]) * f, prev[1] + (b.x[1] - prev[1]) * f]; return false; } prev = [...b.x]; });
    return Math.hypot(land[0] - .6, land[1] - 1.5);
  };
  const t = (3 + Math.sqrt(9 + 2 * G * 1.5)) / G;
  near(throwIt(0), Math.hypot(3, 1) * t, .02, '丟出去的落點（沒有空氣）', ' 公尺');
  // 有空氣阻力：測試自己用很小的步距積分（方塊的迎風面積 = 各面面積照速度方向加權）
  const m = 200 * cellsOf(10, 10, 10, scene.crate).length * S ** 3, face = .25, h = 1e-5;
  let p = [0, 0, 1.5], v = [3, 1, 3];
  while (p[2] > 0) {
    const s = len(v), area = (Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])) / s * face, k = .5 * 1.2 * 1.05 * area / m;
    v = [v[0] - k * s * v[0] * h, v[1] - k * s * v[1] * h, v[2] - (k * s * v[2] + G) * h];
    p = [p[0] + v[0] * h, p[1] + v[1] * h, p[2] + v[2] * h];
  }
  near(throwIt(1.2), Math.hypot(p[0], p[1]), .02, '丟出去的落點（有空氣阻力）', ' 公尺');
}

/* ---------- 2. 兩物相撞：動量守恆、能量不會變多 ---------- */
function momentum() {
  const cases = [
    ['木箱正面撞木箱', 'crate', 'crate', [0, 0, 0], [2, 0, 0], [0, 0, 0]],
    ['木箱斜撞石頭（會轉）', 'crate', 'rock', [0, .17, .08], [3, 0, 0], [-1, 0, 0]],
    ['很重的石頭撞保麗龍', 'rock', 'slab', [0, .1, .03], [1.5, 0, 0], [-2, .2, 0]],
    ['兩個木桶對撞', 'barrel', 'barrel', [0, .12, -.1], [2, 0, 0], [-2, 0, 0]],
  ];
  for (const [name, a, b, off, va, vb] of cases) {
    const W = PHYS.makeWorld({ gravity: 0, air: 0, floor: -100 }), A = PHYS.addBody(W, thing(a, [0, 0, 5], name.includes('保麗龍') ? {} : {})), B = PHYS.addBody(W, thing(b, [1 + 0, off[1], 5 + off[2]], name.includes('保麗龍') ? { material: 'photo' } : {}));
    A.v.set(va); B.v.set(vb);
    const total = () => [0, 1, 2].map(i => A.m * A.v[i] + B.m * B.v[i]);
    const energy = () => { let e = 0; for (const o of [A, B]) { const R = o.R, w = [0, 1, 2].map(c => R[c] * o.w[0] + R[3 + c] * o.w[1] + R[6 + c] * o.w[2]); e += .5 * o.m * len(o.v) ** 2; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) e += .5 * w[i] * o.Ib[i * 3 + j] * w[j]; } return e; };
    const p0 = total(), e0 = energy(), scale = A.m * len(va) + B.m * len(vb);
    const spin = () => { // 兩個東西對原點的總角動量：x × mv ＋ R·Ib·Rᵀ·ω
      const L = [0, 0, 0];
      for (const o of [A, B]) {
        const R = o.R, wb = [0, 1, 2].map(c => R[c] * o.w[0] + R[3 + c] * o.w[1] + R[6 + c] * o.w[2]), hb = [0, 1, 2].map(i => [0, 1, 2].reduce((s, j) => s + o.Ib[i * 3 + j] * wb[j], 0));
        const hw = [0, 1, 2].map(r => R[r * 3] * hb[0] + R[r * 3 + 1] * hb[1] + R[r * 3 + 2] * hb[2]);
        for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, k = (i + 2) % 3; L[i] += o.m * (o.x[j] * o.v[k] - o.x[k] * o.v[j]) + hw[i]; }
      }
      return L;
    };
    const L0 = spin(), turnScale = Math.max(len(L0), scale * .25);
    let worst = 0, most = 0, touched = false, twisted = 0, inner = 0;
    run(W, 1.5, i => { const p = total(); worst = Math.max(worst, len([0, 1, 2].map(i => p[i] - p0[i])) / scale); most = Math.max(most, energy() / e0); if (W.rows.length) touched = true; const L = spin(); twisted = Math.max(twisted, len([0, 1, 2].map(i => L[i] - L0[i])) / turnScale); if (i % 6 === 0) inner = Math.max(inner, overlap([A, B])); });
    must(touched, `${name}：真的撞到了`);
    const passed = B.m * len([0, 1, 2].map(i => B.v[i] - vb[i])), needed = A.m * B.m / (A.m + B.m) * len([0, 1, 2].map(i => va[i] - vb[i])); // 完全非彈性的正撞要交換這麼多
    must(passed >= .5 * needed, `${name}：動量真的交給了對方`, `第二個東西的動量改變 ${passed.toFixed(2)}（正撞要 ${needed.toFixed(2)}，至少一半）`);
    const apart = [0, 1, 2].reduce((s, i) => s + (B.x[i] - A.x[i]) * (B.v[i] - A.v[i]), 0);
    must(apart > -1e-3 && overlap([A, B]) === 0 && inner <= .5 * S, `${name}：撞完分開、過程中沒有穿進對方`, `靠近的量 ${(-apart).toFixed(4)}，過程最深 ${(inner * 100).toFixed(2)} 公分（容許半格）`);
    must(twisted <= .01, `${name}：總角動量差`, `${(twisted * 100).toFixed(4)}%（容許 1%）`);
    if (off.some(v => v)) must(Math.max(len(A.w), len(B.w)) > .2, `${name}：斜撞後有東西在轉`, `角速度 ${len(A.w).toFixed(2)}、${len(B.w).toFixed(2)} 弧度/秒`);
    must(worst <= .01, `${name}：總動量差`, `${(worst * 100).toFixed(4)}%（容許 1%）`);
    must(most <= 1.0005, `${name}：能量不變多`, `最高是撞前的 ${(most * 100).toFixed(3)}%，撞後 ${(energy() / e0 * 100).toFixed(1)}%`);
  }
}

/* ---------- 3. 斜坡與摩擦 ---------- */
function slope() {
  const theta = 20 * Math.PI / 180, normal = [Math.sin(theta), 0, Math.cos(theta)], down = [Math.cos(theta), 0, -Math.sin(theta)];
  for (const mu of [.6, .45, .25, .1]) {
    const W = PHYS.makeWorld({ air: 0, floor: -100, statics: [PHYS.makePlane([0, 0, 2], normal, { mu })] });
    const b = PHYS.addBody(W, thing('slab', [normal[0] * .1, 0, 2 + normal[2] * .1], { mu, q: [Math.cos(theta / 2), 0, Math.sin(theta / 2), 0] }));
    run(W, .3);
    const x0 = [...b.x], v0 = b.v[0] * down[0] + b.v[2] * down[2];
    run(W, 1);
    const moved = len([b.x[0] - x0[0], b.x[1] - x0[1], b.x[2] - x0[2]]), a = b.v[0] * down[0] + b.v[2] * down[2] - v0;
    if (mu > Math.tan(theta)) must(moved < .002, `20 度斜坡，摩擦係數 ${mu}（大於 ${Math.tan(theta).toFixed(3)}）不滑`, `1 秒移動 ${(moved * 1000).toFixed(2)} 公厘`);
    else near(a, G * (Math.sin(theta) - mu * Math.cos(theta)), .05, `20 度斜坡，摩擦係數 ${mu} 下滑的加速度`, ' m/s²');
    const friction = b.forces.find(q => q.name === '摩擦力');
    must(friction && friction.vars.sliding === mu < Math.tan(theta), `20 度斜坡，摩擦係數 ${mu}：公式用的「在滑／沒滑」標得對`, friction ? (friction.vars.sliding ? '在滑' : '沒滑') : '沒有記到摩擦力');
  }
  // 格子做的平地上，把重力轉一個角度（等於斜坡）
  for (const mu of [.6, .2]) {
    const W = PHYS.makeWorld({ gravity: [G * Math.sin(theta), 0, -G * Math.cos(theta)], air: 0, statics: [PHYS.makeStatic(124, 112, 8, () => true, { mu })] });
    const b = PHYS.addBody(W, thing('slab', [1, 2.8, FLOOR + .1], { mu }));
    run(W, .3);
    const x0 = b.x[0], v0 = b.v[0];
    run(W, 1);
    if (mu > Math.tan(theta)) must(Math.abs(b.x[0] - x0) < .002, `格子地面斜重力，摩擦係數 ${mu} 不滑`, `1 秒移動 ${(Math.abs(b.x[0] - x0) * 1000).toFixed(2)} 公厘`);
    else near(b.v[0] - v0, G * (Math.sin(theta) - mu * Math.cos(theta)), .05, `格子地面斜重力，摩擦係數 ${mu} 的加速度`, ' m/s²');
  }
  // 翻滾中的箱子：每一小步解完，每個接觸點的摩擦力都不超過 μ × 那一刻的正向力
  const W = PHYS.makeWorld({ statics: [flat()] }), r = rand(7);
  for (let i = 0; i < 4; i++) {
    const q = [r() + .1, r() - .5, r() - .5, r() - .5], b = PHYS.addBody(W, thing('crate', [2 + i * .6, 2.8, FLOOR + 1 + r()], { q: q.map(v => v / Math.hypot(...q)) }));
    b.v.set([r() * 3 - 1.5, r() * 2 - 1, 0]); b.w.set([r() * 8 - 4, r() * 8 - 4, r() * 8 - 4]);
  }
  let rows = 0, outside = 0;
  run(W, 3, () => { for (const c of W.rows) { rows++; if (Math.hypot(c.f1.P, c.f2.P) > c.mu * c.n.P + 1e-9) outside++; } });
  must(rows > 1000 && !outside, '亂滾的箱子：摩擦力一直在摩擦錐裡（含正向力是 0 的接觸點）', `${rows} 個接觸裡超出 ${outside} 個`);
}

/* ---------- 4. 浮沉 ---------- */
function underWater(b, cells, surface) { // 測試自己算：每一格切成 4×4×4 個小點，看有幾成在水面下
  let under = 0, all = 0;
  const R = b.R, c = b.shape.com;
  for (const [x, y, z] of cells) for (let i = 0; i < 64; i++) {
    const p = [(x + (i % 4 + .5) / 4 - c[0]) * S, (y + ((i >> 2) % 4 + .5) / 4 - c[1]) * S, (z + ((i >> 4) + .5) / 4 - c[2]) * S];
    all++; if (b.x[2] + R[6] * p[0] + R[7] * p[1] + R[8] * p[2] < surface) under++;
  }
  return under / all;
}
const cellsOf = (w, d, h, f) => { const out = []; for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) if (f(x, y, z)) out.push([x, y, z]); return out; };
function float() {
  const surface = 1.6, h2 = Math.SQRT1_2;
  // 固定姿勢三個方向各泡一部分：浮力 ÷（水的密度 × g）= 水平面積 × 泡水深度。薄的大東西算浮力的小塊不是立方體
  for (const [w, d, h] of [[48, 50, 1], [40, 40, 3]]) for (const [name, q, ext] of [['平放', [1, 0, 0, 0], [w, d, h]], ['繞 x 立起', [h2, h2, 0, 0], [w, h, d]], ['繞 y 立起', [h2, 0, h2, 0], [h, d, w]]]) {
    const depth = Math.min(.02, ext[2] * S / 2), W = PHYS.makeWorld({ water: { inside: () => true, surface: 5 }, floor: -100 });
    const b = PHYS.addBody(W, PHYS.makeBody({ name: '板', shape: PHYS.makeShape(w, d, h, () => true), material: 'photo', pos: [3, 3, 5 - depth + ext[2] * S / 2], q }));
    PHYS.step(W, STEP);
    near((b.forces.find(f => f.name === '浮力')?.F[2] || 0) / (1000 * G), ext[0] * S * ext[1] * S * depth, .02, `${w}×${d}×${h} 的板子${name}泡 ${(depth * 100).toFixed(1)} 公分：浮力換算的水下體積`, ' m³');
  }
  {
    const W = PHYS.makeWorld({ water: { inside: () => true, surface: 2 }, floor: -100 });
    const b = PHYS.addBody(W, PHYS.makeBody({ name: '薄板', shape: PHYS.makeShape(48, 50, 1, () => true), material: 'photo', density: 30, pos: [3, 3, 2.1] }));
    run(W, 8);
    const depth = 2 - (b.x[2] - S / 2);
    must(Math.abs(depth - .03 * S) < .001, '很薄的大板子（密度 30）放到水上：底面泡在水面下，不是浮在半空', `底面在水面下 ${(depth * 1000).toFixed(2)} 公厘（照阿基米德 ${(.03 * S * 1000).toFixed(2)}，容許差 1）`);
  }
  for (const [kind, rho, size] of [['crate', 200, [10, 10, 10]], ['barrel', 200, [9, 9, 12]], ['rock', 2600, [11, 9, 6]], ['image', 30, [48, 20, 50]]]) {
    const W = PHYS.makeWorld({ statics: [flat()], water: { inside: () => true, surface } }), b = PHYS.addBody(W, thing(kind, [3, 2.8, kind === 'image' ? 2.9 : 1.75]));
    const cells = cellsOf(...size, kind === 'image' ? () => true : scene[kind]);
    let sum = 0, n = 0, z0 = 0, z1 = 0;
    run(W, 14, (i, t) => { if (t > 10 && i % 24 === 0) { sum += underWater(b, cells, surface); n++; z0 = Math.min(z0 || 9, b.x[2]); z1 = Math.max(z1, b.x[2]); } });
    const got = sum / n;
    if (rho < 1000) {
      near(got, rho / 1000, .1, `${kind}（密度 ${rho}）浮著，泡在水裡的比例`);
      near(1 - got, 1 - rho / 1000, .1, `${kind} 露出水面的比例`);
      must(z1 - z0 < .02, `${kind} 浮著停得下來`, `最後 4 秒上下 ${((z1 - z0) * 100).toFixed(2)} 公分`);
    } else must(got > .999 && b.x[2] > FLOOR && Math.abs(lowest(b) - FLOOR) < .5 * S && len(b.v) < .05, `${kind}（密度 ${rho}）沉到底、停在池底上`, `泡水 ${(got * 100).toFixed(1)}%，中心離池底 ${(b.x[2] - FLOOR).toFixed(3)} 公尺，最低點離池底 ${((lowest(b) - FLOOR) * 100).toFixed(2)} 公分（容許半格）`);
  }
}

/* ---------- 5. 疊起來不抖、不陷 ---------- */
function stack() {
  const towers = [['兩個木箱', ['crate', 'crate']], ['三個木箱', ['crate', 'crate', 'crate']], ['很重的石頭壓在木箱上', ['crate', 'rock']]];
  for (const [name, kinds] of towers) {
    const W = PHYS.makeWorld({ statics: [flat()] });
    let top = FLOOR;
    const list = kinds.map(k => { const s = shapes[k](), low = s.com[2] * S; const b = PHYS.addBody(W, thing(k, [3, 2.8, top + low + .001])); top += s.h * S + .001; b.low = low; return b; });
    let first = null, jitter = 0, sink = 0, at = null, between = 0;
    run(W, 10, (i, t) => {
      if (t > 2 && !at) at = list.map(b => [...b.x]);
      if (at) list.forEach((b, k) => { jitter = Math.max(jitter, len([0, 1, 2].map(a => b.x[a] - at[k][a]))); });
      sink = Math.max(sink, FLOOR - lowest(list[0]));
      for (let k = 1; k < list.length; k++) between = Math.max(between, highest(list[k - 1]) - lowest(list[k]));
      if (i === 0) first = list.map(b => [...b.x]);
    });
    const drift = Math.max(...list.map((b, k) => Math.hypot(b.x[0] - first[k][0], b.x[1] - first[k][1])));
    must(jitter < .001, `${name}：2 秒以後不抖`, `最大移動 ${(jitter * 1000).toFixed(3)} 公厘（容許 1）`);
    must(sink < .005 && between < .005, `${name}：不陷進去、不穿地`, `最下面陷地 ${(sink * 1000).toFixed(3)}、上下兩個之間陷入 ${(between * 1000).toFixed(3)} 公厘（容許 5）`);
    must(drift < .01 && list.every(b => Math.abs(b.R[8]) > .999), `${name}：沒有滑掉或歪掉`, `水平移動 ${(drift * 1000).toFixed(2)} 公厘，朝上的正度最低 ${Math.min(...list.map(b => Math.abs(b.R[8]))).toFixed(5)}`);
  }
}

/* ---------- 睡著的東西：被撞醒的那一步、疊上去以後底下被移走 ---------- */
function heights(b) { // 測試自己算：外表面點的高度（公尺）
  const R = b.R, c = b.shape.com;
  return skin(b.name).map(p => b.x[2] + (R[6] * (p[0] - c[0]) + R[7] * (p[1] - c[1]) + R[8] * (p[2] - c[2])) * S);
}
function lowest(b) { return Math.min(...heights(b)); }
function highest(b) { return Math.max(...heights(b)); }
function sleeping() {
  for (const [from, v] of [['側面', 4], ['側面', 8], ['上面', 4], ['上面', 8]]) for (const high of [1, 3]) {
    const W = PHYS.makeWorld({ air: 0, statics: [flat()] }), name = `${from} ${v} m/s 撞睡著的 ${high} 個木箱`;
    const stack = Array.from({ length: high }, (_, k) => PHYS.addBody(W, thing('crate', [2, 2.8, FLOOR + .25 + .5 * k])));
    run(W, 3);
    must(stack.every(b => b.asleep), `${name}：撞之前整疊睡著`);
    const top = stack[high - 1], hit = PHYS.addBody(W, thing('crate', from === '上面' ? [2.05, 2.82, top.x[2] + .53] : [1.47, 2.82, FLOOR + .262]));
    hit.v.set(from === '上面' ? [0, 0, -v] : [v, 0, 0]);
    let woke = 0, worst = 0;
    const gravity = new Set();
    for (let i = 0; i < 960; i++) {
      const was = stack.map(b => ({ v: [...b.v], asleep: b.asleep }));
      PHYS.step(W, STEP);
      stack.forEach((b, k) => {
        if (!was[k].asleep || b.asleep) return;
        woke++; gravity.add(b.forces.filter(f => f.name === '重力').length);
        const sum = [0, 1, 2].map(a => b.forces.reduce((s, f) => s + f.F[a], 0));
        worst = Math.max(worst, len([0, 1, 2].map(a => sum[a] - b.m * (b.v[a] - was[k].v[a]) / STEP)) / (b.m * G), len([0, 1, 2].map(a => sum[a] - b.m * b.a[a])) / (b.m * G));
      });
    }
    must(woke >= 1 && worst < .02 && gravity.size === 1 && gravity.has(1), `${name}：醒來那一步各力相加 = 質量 × 加速度、重力記一次`, `醒了 ${woke} 次，最大相差體重的 ${(worst * 100).toFixed(2)}%，重力筆數 ${[...gravity]}`);
    const all = [...stack, hit], low = Math.min(...all.map(lowest)), in2 = overlap(all);
    must(all.every(b => b.x[0] > 0 && b.x[0] < 6.2 && b.x[1] > 0 && b.x[1] < 5.6) && low > FLOOR - .5 * S && in2 <= .5 * S, `${name}：4 秒後都在地面上、不陷進地面和彼此`, `最低點離地 ${((low - FLOOR) * 100).toFixed(2)} 公分，彼此陷入 ${(in2 * 100).toFixed(2)} 公分（容許半格）`);
  }
  { // 放到睡著的東西上再睡著，底下那個被放回原位（掉出場外、卡住時引擎就是這樣做），上面的要跟著醒、掉下來
    const W = PHYS.makeWorld({ statics: [flat()] }), A = PHYS.addBody(W, thing('crate', [3, 2.8, FLOOR + .25]));
    run(W, 2);
    const B = PHYS.addBody(W, thing('crate', [3, 2.8, A.x[2] + .5]));
    run(W, 2);
    must(A.asleep && B.asleep, '疊上睡著的木箱：兩個都睡著');
    A.home.x = [1, 1, FLOOR + .25]; PHYS.reset(A); run(W, 3);
    must(Math.abs(B.x[2] - FLOOR - .25) < .01, '底下的木箱被放回原位：上面那個掉到地上，不停在半空', `離地 ${((B.x[2] - FLOOR - .25) * 100).toFixed(2)} 公分`);
  }
  { // 一塊板子跨在兩個各自睡著的木箱上
    const W = PHYS.makeWorld({ statics: [flat()] }), A = PHYS.addBody(W, thing('crate', [2.7, 2.8, FLOOR + .25])), C = PHYS.addBody(W, thing('crate', [3.3, 2.8, FLOOR + .25]));
    run(W, 2);
    const B = PHYS.addBody(W, thing('slab', [3, 2.8, FLOOR + .6]));
    run(W, 3);
    must(A.asleep && B.asleep && C.asleep, '板子跨在兩個睡著的木箱上：三個都睡著');
    A.home.x = [1, 1, FLOOR + .25]; PHYS.reset(A); run(W, 3);
    must(B.x[2] < FLOOR + .55 || Math.abs(B.R[8]) < .97, '抽走其中一個木箱：板子跟著掉下來', `板子中心離地 ${((B.x[2] - FLOOR) * 100).toFixed(1)} 公分（原本 60），朝上的正度 ${B.R[8].toFixed(3)}`);
  }
}

/* ---------- 6. 公式面板要用的力，和計算用的是同一份 ---------- */
function forces() {
  const W = PHYS.makeWorld({ statics: [flat()], water: { inside: x => x > 4, surface: FLOOR + .5 } });
  const list = [PHYS.addBody(W, thing('crate', [3, 2.8, 1.2])), PHYS.addBody(W, thing('barrel', [3.1, 2.85, 2])), PHYS.addBody(W, thing('crate', [4.5, 2.8, 1.4])), PHYS.addBody(W, thing('rock', [2, 2.8, 1]))];
  list[3].v.set([2, 0, 0]);
  let worst = 0, checked = 0, names = new Set();
  // 一小步一小步核對（落下、撞擊、入水、滑動、抓起來拖都在裡面）：質量 × 速度變化 ÷ 時間 = 記下來的力加總
  for (let i = 0; i < 5 / STEP; i++) {
    if (i === 480) PHYS.grab(W, list[0], [3, 2.8, 1]);
    if (i === 481) PHYS.drag(list[0], [3, 2.8, 2]);
    const before = list.map(b => [...b.v]);
    PHYS.step(W, STEP);
    list.forEach((b, k) => {
      if (b.asleep) return; // 這一步睡著的東西速度直接歸零
      const sum = [0, 0, 0];
      for (const f of b.forces) { names.add(f.name); for (let a = 0; a < 3; a++) sum[a] += f.F[a]; }
      const d = [0, 1, 2].map(a => b.m * (b.v[a] - before[k][a]) / STEP - sum[a]);
      checked++; worst = Math.max(worst, len(d) / (b.m * G));
    });
  }
  must(worst < .02 && checked > 2400, '記下來的力加起來 = 質量 × 加速度', `核對了 ${checked} 個（東西×小步），最大相差體重的 ${(worst * 100).toFixed(3)}%（容許 2%）`);
  must(['重力', '正向力', '摩擦力', '空氣阻力', '浮力', '水的阻力', '手的拉力'].every(n => names.has(n)), '各種力都有記到', [...names].join('、'));
}

/* ---------- 亂丟 60 秒 ---------- */
const SOLID = { crate: [10, 10, 10, scene.crate], barrel: [9, 9, 12, scene.barrel], rock: [11, 9, 6, scene.rock], slab: [10, 10, 4, () => true], image: [48, 20, 50, () => true] };
const skins = new Map();
function skin(name) { // 測試自己列出外表面：每個露在外面的格面中心（往內縮一點點），單位是格
  if (skins.has(name)) return skins.get(name);
  const [w, d, h, f] = SOLID[name], full = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < w && y < d && z < h && !!f(x, y, z), out = [];
  for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) if (full(x, y, z))
    for (const [a, k] of [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]]) { const n = [x, y, z]; n[a] += k; if (!full(...n)) { const p = [x + .5, y + .5, z + .5]; p[a] += k * .499; out.push(p); } }
  skins.set(name, out);
  return out;
}
function overlap(list) { // 測試自己算：A 的外表面點落在 B 的實心格裡多深（往六個方向走到空格的最短距離）
  let most = 0;
  for (const A of list) for (const B of list) {
    if (A === B || len([0, 1, 2].map(a => A.x[a] - B.x[a])) > A.shape.radius + B.shape.radius) continue;
    const [w, d, h, f] = SOLID[B.name], solid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < w && y < d && z < h && !!f(Math.floor(x), Math.floor(y), Math.floor(z));
    const R = A.R, Q = B.R, c = B.shape.com, o = A.shape.com;
    for (const cell of skin(A.name)) {
      const s = [(cell[0] - o[0]) * S, (cell[1] - o[1]) * S, (cell[2] - o[2]) * S];
      const p = [0, 1, 2].map(a => A.x[a] + R[a * 3] * s[0] + R[a * 3 + 1] * s[1] + R[a * 3 + 2] * s[2] - B.x[a]);
      const q = [0, 1, 2].map(a => (Q[a] * p[0] + Q[3 + a] * p[1] + Q[6 + a] * p[2]) / S + c[a]);
      if (!solid(...q)) continue;
      let depth = Infinity;
      for (let a = 0; a < 3; a++) for (const dir of [-1, 1]) { const e = [...q]; let k = 0; while (k < 250 && solid(...e)) { e[a] += dir * .1; k++; } depth = Math.min(depth, k * .1 * S); }
      most = Math.max(most, depth);
    }
  }
  return most;
}
function chaos() {
  const { st, water, solid } = pageScene(), W = PHYS.makeWorld({ statics: [st] }), r = rand(20261228);
  W.water = water; W.wind.speed = 3;
  for (const t of woods()) PHYS.addBody(W, plantOne(t));
  const spots = [['crate', [1, 3, 1]], ['barrel', [1.2, 3.8, 1]], ['rock', [5.5, 2.3, 1]], ['rock', [3.6, 4.9, 1]], ['image', [2, 4.9, 1.8]]];
  const list = spots.map(([k, p]) => PHYS.addBody(W, thing(k, p)));
  let nan = false, worst = 0, deep = 0, throws = 0, start = 0, sunk = [], off = 0, between = 0;
  const under = new Set();
  const inside = () => { // 每個外表面點陷進固定場景多深（測試自己的點和格子）
    let most = 0;
    for (const b of list) {
      const R = b.R, c = b.shape.com;
      for (const cell of skin(b.name)) {
        const s = [(cell[0] - c[0]) * S, (cell[1] - c[1]) * S, (cell[2] - c[2]) * S];
        const p = [0, 1, 2].map(a => b.x[a] + R[a * 3] * s[0] + R[a * 3 + 1] * s[1] + R[a * 3 + 2] * s[2]);
        if (!solid(p)) continue;
        let d = Infinity; // 到最近的空格要走多遠（只看六個方向）
        for (let a = 0; a < 3; a++) for (const dir of [-1, 1]) { const q = [...p]; let k = 0; while (k < 40 && solid(q)) { q[a] += dir * S / 5; k++; } d = Math.min(d, k * S / 5); }
        most = Math.max(most, d);
      }
    }
    return most;
  };
  start = inside();
  must(start === 0 && overlap(list) === 0, '一開始沒有東西放在房子、樹或別的東西裡面', `場景 ${(start * 100).toFixed(2)} 公分、物體之間 ${(overlap(list) * 100).toFixed(2)} 公分`);
  let before = list.map(b => [...b.x]);
  run(W, 60, (i, t) => {
    if (i % 120 === 0 && t < 52) { const b = list[Math.floor(r() * list.length)]; PHYS.wake(b); b.v.set([(r() - .5) * 8, (r() - .5) * 8, r() * 5]); b.w.set([(r() - .5) * 12, (r() - .5) * 12, (r() - .5) * 12]); throws++; }
    for (const b of list) if (![...b.x, ...b.v, ...b.w, ...b.q].every(Number.isFinite)) nan = true;
    list.forEach((b, k) => { // 中心低到地面厚度的一半：腳下還有島就是穿地；不在島上就是從邊緣掉出去
      if (len([0, 1, 2].map(a => b.x[a] - before[k][a])) > .2) under.delete(b); // 一小步最多走 5 公分，跳很遠表示掉太低、被放回原位
      else if (b.x[2] < (water.inside(b.x[0], b.x[1]) ? S : FLOOR) / 2 && !under.has(b)) { // 池塘底下只剩一層格子，那裡的「地面厚度」是一格
        under.add(b);
        if (st.top(b.x[0], b.x[1]) !== null) sunk.push(`${b.name} 第 ${t.toFixed(1)} 秒 (${b.x[0].toFixed(2)},${b.x[1].toFixed(2)})`); else off++;
      }
      before[k] = [...b.x];
    });
    if (i % 24 === 0) between = Math.max(between, overlap(list));
    if (i % 24 === 0) worst = Math.max(worst, inside());
  });
  deep = inside();
  must(!nan, `亂丟 60 秒（${throws} 次）沒有 NaN`);
  must(worst <= S, '過程中陷進固定場景（地面、房子、樹）最深', `${(worst * 100).toFixed(2)} 公分（容許 1 格 = 5 公分）`);
  must(deep <= .5 * S, '最後靜下來時陷進場景', `${(deep * 100).toFixed(2)} 公分（容許半格）`);
  must(!sunk.length, '沒有東西穿過地面掉下去', sunk.join('；') || `從邊緣掉出島外 ${off} 次（之後放回原位）`);
  const last = overlap(list);
  must(last <= .5 * S, '最後靜下來時物體之間陷入', `${(last * 100).toFixed(2)} 公分（容許半格）`);
  console.log(`  　　過程中物體之間最深陷入 ${(between * 100).toFixed(2)} 公分（撞擊瞬間，只記錄不判定）`);
  console.log('  　　最後位置：' + list.map(b => `${b.name}(${[...b.x].map(v => v.toFixed(2)).join(',')})${b.asleep ? '睡' : ''}`).join(' '));
}

/* ---------- 每個畫面的計算時間 ---------- */
function time() {
  const st = island(), W = PHYS.makeWorld({ statics: [st] }), r = rand(7);
  const list = [['crate', [1, 3, 1]], ['barrel', [1.2, 3.8, 1]], ['rock', [5.5, 2.3, 1]], ['rock', [3.6, 4.9, 1]], ['image', [2, 4.9, 1.8]]].map(([k, p]) => PHYS.addBody(W, thing(k, p)));
  must(overlap(list) === 0, '計時用的東西一開始沒有重疊');
  const girl = PHYS.addGirl(W, PHYS.makeGirl({ x: (68 + 40) * S, y: 74 * S, z: 8 * S, heading: [0, 1], path: { cx: 68 * S, cy: 74 * S, rx: 40 * S, ry: 23 * S } }));
  const times = [];
  for (let f = 0; f < 900; f++) {
    if (f % 45 === 0) for (const b of list) { PHYS.wake(b); b.v.set([(r() - .5) * 2, (r() - .5) * 2, 1 + r() * 2]); }
    const t = performance.now(); PHYS.step(W, FRAME); if (f >= 120) times.push(performance.now() - t);
  }
  // 東西全部擠在一起時
  const crowd = PHYS.makeWorld({ statics: [st] }), pile = [['image', [2, 4.8, 1.7]], ['crate', [2, 4.8, 3.3]], ['barrel', [2.1, 4.8, 3.9]], ['rock', [1.9, 4.7, 4.3]], ['rock', [2, 4.9, 4.7]]].map(([k, p]) => PHYS.addBody(crowd, thing(k, p)));
  const packed = [];
  for (let f = 0; f < 240; f++) { for (const b of pile) PHYS.wake(b); const t = performance.now(); PHYS.step(crowd, FRAME); packed.push(performance.now() - t); }
  for (const [name, list2] of [['五樣東西加女孩都在動', times], ['五樣東西堆在一起', packed.slice(30)]]) {
    list2.sort((a, b) => a - b);
    const mid = list2[list2.length >> 1], p95 = list2[Math.floor(list2.length * .95)];
    must(mid <= 8, `${name}：每個畫面的物理計算中位數`, `${mid.toFixed(2)} 毫秒（容許 8），第 95 百分位 ${p95.toFixed(2)}，最慢 ${list2[list2.length - 1].toFixed(2)}`);
  }
}

/* ---------- 7. 女孩 ---------- */
const PATH = { cx: 68 * S, cy: 74 * S, rx: 40 * S, ry: 23 * S };
const newGirl = (more = {}) => PHYS.makeGirl({ x: PATH.cx + PATH.rx, y: PATH.cy, z: 8 * S, heading: [0, 1], path: PATH, u: 0, ...more });
function mass() {
  const g = newGirl(), sum = g.bodies.reduce((a, b) => a + b.m, 0);
  must(Math.abs(sum - 30) < 1e-9 && g.bodies.length === 13, '13 個部位的質量加起來等於體重', `${sum.toFixed(6)} 公斤`);
  const want = { pelvis: .142, torso: .216 + .139, head: .081 };
  for (const side of ['l', 'r']) Object.assign(want, { [side + 'Uarm']: .028, [side + 'Farm']: .022, [side + 'Thigh']: .1, [side + 'Shank']: .0465, [side + 'Foot']: .0145 });
  must(Object.entries(want).every(([n, s]) => Math.abs(g.bodies[g.index[n]].m - s * 30) < 1e-9), '各部位質量照人體比例');
}
function pendulum() {
  const W = PHYS.makeWorld({ air: 0, floor: -100 }), g = PHYS.addGirl(W, PHYS.makeGirl({ z: 2, walk: false }));
  g.muscles = false; g.damping = 0; g.assistOn = false;
  const arm = ['lUarm', 'lFarm'];
  g.bodies.forEach(b => { if (!arm.includes(b.name)) { b.fixed = true; PHYS.refresh(b); } });
  g.byName.lElbow.locked = true;
  const shoulder = [-4 * S, 0, 2 + 14 * S], a = 5 * Math.PI / 180;
  for (const n of arm) { // 整隻手臂繞肩膀往前抬 5 度
    const b = g.bodies[g.index[n]], r = [b.x[0] - shoulder[0], b.x[1] - shoulder[1], b.x[2] - shoulder[2]];
    b.x = [shoulder[0] + r[0], shoulder[1] + r[1] * Math.cos(a) - r[2] * Math.sin(a), shoulder[2] + r[1] * Math.sin(a) + r[2] * Math.cos(a)];
    b.q = [Math.cos(a / 2), Math.sin(a / 2), 0, 0]; PHYS.refresh(b);
  }
  const up = g.bodies[g.index.lUarm], crossings = [];
  let prev = null;
  run(W, 8, (i, t) => { const angle = Math.atan2(up.R[7], up.R[8]); if (prev !== null && prev > 0 && angle <= 0) crossings.push(t - STEP * angle / (angle - prev)); prev = angle; });
  // 測試自己算：上臂長 0.15、前臂（到手腕）長 0.125 公尺
  const parts = [[30 * .028, .15, .436, .322, 0], [30 * .022, .125, .682, .468, .15]];
  let I = 0, md = 0, M = 0;
  for (const [m, L, c, rho, from] of parts) { const d = from + c * L; I += m * (rho * L) ** 2 + m * d * d; md += m * d; M += m; }
  const want = 2 * Math.PI * Math.sqrt(I / (G * md)), got = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
  near(got, want, .05, `沒有肌肉出力時手臂像單擺（手肘鎖住，量了 ${crossings.length - 1} 次擺盪）`, ' 秒');
}
/* 肩膀大角度時：零重力靜止擺一個姿勢，角度離目標超過 10 度的方向，屈伸指令要朝著目標（慣量算成負的就會反過來） */
function arm() {
  const q = PHYS.math.qmul, ax = PHYS.math.qaxis, R = Math.PI / 180, range = (lo, hi, n) => Array.from({ length: n }, (_, i) => lo + (hi - lo) * i / (n - 1));
  let total = 0, wrong = 0, where = '';
  for (const [name, child] of [['lShoulder', 'lElbow'], ['rShoulder', 'rElbow']]) for (const flex of range(-30, 120, 6)) for (const abd of range(-10, 45, 5)) for (const twist of range(-55, 55, 5)) { // 離活動範圍的盡頭遠一點，肌肉的被動拉力才不會蓋過指令
    const W = PHYS.makeWorld({ gravity: 0 }), g = PHYS.makeGirl({ x: 3, y: 3, z: 1, walk: false });
    const j = g.byName[name], el = g.byName[child], P = g.bodies[j.p], U = g.bodies[j.c], F = g.bodies[el.c], sign = Object.fromEntries(j.dofs.map(d => [d.name, d.sign]));
    U.q = q(P.q, q(q(ax([1, 0, 0], flex * R * sign.flex), ax([0, 1, 0], abd * R * sign.abd)), ax([0, 0, 1], twist * R * sign.twist))); PHYS.refresh(U);
    U.x = PHYS.math.sub(PHYS.toWorld(P, j.rp), PHYS.math.mv(U.R, j.rc));
    F.q = q(U.q, ax([1, 0, 0], 90 * R)); PHYS.refresh(F); F.x = PHYS.math.sub(PHYS.toWorld(U, el.rp), PHYS.math.mv(F.R, el.rc));
    g.before(W, STEP);
    for (const d of j.dofs) {
      const err = d.target - d.angle / R; if (Math.abs(err) <= 10) continue;
      total++; if (Math.sign(d.uF - d.uE) !== Math.sign(err)) { wrong++; where ||= `${name} 屈 ${flex} 外展 ${abd.toFixed(0)} 扭 ${twist}：${d.name}`; }
    }
  }
  must(total > 500 && !wrong, '肩膀在各種姿勢下，屈伸指令都朝著目標', `${total} 個（姿勢×方向）裡反向 ${wrong} 個${where ? '，例如 ' + where : ''}`);
}
/* 一步裡地面給她的垂直力（正向力＋摩擦力的 z）和扶正力 */
function support(g) {
  let ground = 0, feet = 0, assist = 0, up = 0, level = 0, torque = 0, oneTorque = 0;
  for (const b of g.bodies) {
    for (const f of b.forces) {
      if (f.name === '正向力' || f.name === '摩擦力') { ground += f.F[2]; if (/Foot/.test(b.name)) feet += f.F[2]; }
      if (f.name === '扶正力') { assist += f.F[2]; up += Math.abs(f.F[2]); level += Math.hypot(f.F[0], f.F[1]); } // up、level：每一筆的大小加起來
    }
    for (const q of b.torques) if (q.name === '扶正力矩') { torque += len(q.T); oneTorque = Math.max(oneTorque, len(q.T)); }
  }
  return { ground, feet, assist, up, level, torque, oneTorque };
}
/* 扶正力的上限（和網頁 GIRL.assist 現在的數值一樣，寫死在這裡，網頁把上限調大就會被抓到） */
const CAPS = { walk: { up: .05, level: .06, torque: 30 }, rise: { up: 1.3, level: .5, torque: 120 } };
const within = (s, c) => s.up <= c.up * WEIGHT + .01 && s.level <= c.level * WEIGHT + .01 && s.torque <= c.torque + .01 && s.oneTorque <= c.torque / 2 + .01;
const peak = (most, s) => { for (const k of ['up', 'level', 'torque']) most[k] = Math.max(most[k], s[k]); return most; };
const sayPeak = m => `垂直最大 ${(m.up / WEIGHT * 100).toFixed(1)}%、水平最大 ${(m.level / WEIGHT * 100).toFixed(1)}%、力矩最大 ${m.torque.toFixed(1)} Nm`;
/* 沿小路走了多遠、離中線多遠：全用各部位質心自己算 */
function along(g) {
  let x = 0, y = 0;
  for (const b of g.bodies) { x += b.x[0] * b.m / 30; y += b.x[1] * b.m / 30; }
  const angle = Math.atan2((y - PATH.cy) / PATH.ry, (x - PATH.cx) / PATH.rx);
  let off = Infinity;
  for (let k = -200; k <= 200; k++) { const u = angle + k / 400; off = Math.min(off, Math.hypot(PATH.cx + Math.cos(u) * PATH.rx - x, PATH.cy + Math.sin(u) * PATH.ry - y)); }
  return { angle, off };
}
const stepAlong = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.hypot(Math.sin(to) * PATH.rx, Math.cos(to) * PATH.ry);
function overLimit(g) { // 測試自己從兩個部位的姿勢算關節角度，看超出活動範圍幾度
  let worst = 0, where = '';
  const limits = { waist: [[-20, 60], [-30, 30], [-30, 30]], neck: [[-30, 45], [-30, 30], [-45, 45]], Shoulder: [[-60, 175], [-20, 80], [-60, 60]], Hip: [[-18, 130], [-20, 40], [-30, 30]], Elbow: [[0, 140]], Knee: [[0, 140]], Ankle: [[-45, 20]] };
  for (const j of g.joints) {
    const P = g.bodies[j.p].R, C = g.bodies[j.c].R, R = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[r * 3 + c] = P[r] * C[c] + P[3 + r] * C[3 + c] + P[6 + r] * C[6 + c];
    const key = limits[j.name] ? j.name : j.name.slice(1), left = j.name[0] === 'l', hinge = limits[key].length === 1;
    if (hinge) { const off = Math.acos(Math.max(-1, Math.min(1, R[0]))) * 180 / Math.PI; if (off > worst) { worst = off; where = `${j.name} 轉軸歪掉 ${off.toFixed(1)} 度`; } } // 子部位的轉軸要和父部位的對齊
    const angles = hinge ? [Math.atan2(R[7], R[4])] : [Math.atan2(-R[5], R[8]), Math.asin(Math.max(-1, Math.min(1, R[2]))), Math.atan2(-R[1], R[0])];
    const sign = key === 'waist' || key === 'neck' ? [-1, 1, 1] : key === 'Knee' ? [-1] : [1, left ? 1 : -1, 1];
    limits[key].forEach(([lo, hi], i) => {
      let deg = angles[i] * sign[i] * 180 / Math.PI;
      if (key === 'Shoulder' && i === 0 && deg < -122) deg += 360;
      const over = Math.max(lo - deg, deg - hi);
      if (over > worst) { worst = over; where = `${j.name} 第 ${i + 1} 軸 ${deg.toFixed(1)} 度`; }
    });
  }
  return { worst, where };
}
const WEIGHT = 30 * G;
function stand() {
  const W = PHYS.makeWorld({ statics: [island()] }), g = PHYS.addGirl(W, newGirl({ walk: false }));
  let sum = { ground: 0, feet: 0, assist: 0, level: 0 }, n = 0, over = 0, beyond = 0, caps = null;
  const most = { up: 0, level: 0, torque: 0 };
  run(W, 10, (i, t) => {
    over = Math.max(over, overLimit(g).worst);
    const s = support(g);
    peak(most, s); if (!within(s, CAPS.walk)) beyond++;
    caps = g.assist.caps;
    if (t > 5) { for (const k in sum) sum[k] += s[k]; n++; }
  });
  for (const k in sum) sum[k] /= n;
  must(g.falls === 0 && g.mode === 'stand', '站 10 秒不跌倒', g.why || '');
  near(sum.ground + sum.assist, WEIGHT, .05, '站著時地面反作用力＋扶正力的垂直分量', ' N');
  must(over <= 3, '關節不超出活動範圍', `最多超出 ${over.toFixed(2)} 度（容許 3）`);
  must(!beyond && caps && caps.up === CAPS.walk.up && caps.level === CAPS.walk.level && caps.torque === CAPS.walk.torque, '站著時扶正力和力矩一直沒超過上限（垂直 5%、水平 6%、30 Nm）', `${sayPeak(most)}，超過 ${beyond} 步`);
  must(sum.feet >= .9 * WEIGHT, '站著時體重主要由腳底撐', `腳底承受 ${(sum.feet / WEIGHT * 100).toFixed(1)}%（至少 90%），扶正力垂直 ${(sum.assist / WEIGHT * 100).toFixed(1)}%`);
}
function walk() {
  const W = PHYS.makeWorld({ statics: [island()] }), g = PHYS.addGirl(W, newGirl());
  let over = 0, where = '', off = 0, travelled = 0, lastAngle = 0;
  const sum = { assist: 0, abs: 0, level: 0, feet: 0, ground: 0 }, max = { assist: 0, level: 0, torque: 0 };
  let n = 0, slip = 0, slipN = 0, forward = 0, torques = 0, atTorque = 0, atLevel = 0, atUp = 0, ratio = 0, pressed = 0, motor = 0, flagged = 0;
  const slips = [];
  const feet = ['lFoot', 'rFoot'].map(name => ({ b: g.bodies[g.index[name]], air: 0, down: true, lifts: 0 }));
  // 整個人的動量變化要等於記下來的力加總（沒記到的推力、直接改位置或速度都會對不上）
  const momentumOf = () => [0, 1, 2].map(a => g.bodies.reduce((s, b) => s + b.m * b.v[a], 0)), centre = () => [0, 1, 2].map(a => g.bodies.reduce((s, b) => s + b.m * b.x[a], 0) / 30);
  let p0 = momentumOf(), c0 = centre(), unexplained = 0, jumped = 0;
  run(W, 60, (i, t) => {
    const o = overLimit(g); if (o.worst > over) { over = o.worst; where = `${o.where}，第 ${t.toFixed(1)} 秒`; }
    const p1 = momentumOf(), c1 = centre(), F = [0, 1, 2].map(a => g.bodies.reduce((s, b) => s + b.forces.reduce((u, f) => u + f.F[a], 0), 0));
    unexplained = Math.max(unexplained, len([0, 1, 2].map(a => (p1[a] - p0[a]) / STEP - F[a])) / WEIGHT);
    jumped = Math.max(jumped, len([0, 1, 2].map(a => c1[a] - c0[a] - p1[a] / 30 * STEP)));
    p0 = p1; c0 = c1;
    const { angle, off: nearest } = along(g);
    travelled += stepAlong(lastAngle, angle); lastAngle = angle;
    off = Math.max(off, nearest);
    const s = support(g);
    sum.assist += s.assist; sum.abs += s.up; sum.level += s.level; sum.feet += s.feet; sum.ground += s.ground; n++;
    max.assist = Math.max(max.assist, s.up); max.level = Math.max(max.level, s.level);
    let torque = 0; for (const b of g.bodies) for (const q of b.torques) if (q.name === '扶正力矩') torque += len(q.T);
    max.torque = Math.max(max.torque, torque);
    let push = [0, 0];
    for (const b of g.bodies) for (const q of b.forces) if (q.name === '扶正力') push = [q.F[0], q.F[1]];
    forward += push[0] * g.heading[0] + push[1] * g.heading[1];
    torques += torque; if (torque > .98 * 30) atTorque++; if (s.level > .98 * .06 * WEIGHT) atLevel++; if (s.up > .98 * .05 * WEIGHT) atUp++;
    for (const f of feet) for (const q of f.b.forces) if (q.name === '摩擦力' && q.vars.N > .2 * WEIGHT) { // 腳承重超過體重兩成時：接觸點實際滑多快、摩擦力用到上限的幾成
      const v = PHYS.velocityAt(f.b, q.at); slips.push(Math.hypot(v[0], v[1])); ratio += q.vars.f / (q.vars.mu * q.vars.N); pressed++; if (q.vars.sliding) flagged++;
    }
    for (const j of g.joints) for (const d of j.dofs) motor = Math.max(motor, Math.abs(d.torque) / (d.torque > 0 ? d.tF : d.tE));
    for (const f of feet) {
      let press = 0; for (const q of f.b.forces) if (q.name === '正向力') press += q.F[2];
      if (press <= 0) { if (++f.air === 12 && f.down) { f.down = false; f.lifts++; } }
      else { f.air = 0; f.down = true; if (press > .5 * WEIGHT) { slip += Math.hypot(f.b.v[0], f.b.v[1]); slipN++; } }
    }
    if (g.mode === 'fallen') return false;
  });
  must(g.falls === 0 && g.mode === 'walk', '走 60 秒不跌倒', g.why ? `第 ${(n * STEP).toFixed(2)} 秒跌倒：${g.why}` : '');
  must(over <= 3, '關節不超出活動範圍', `最多超出 ${over.toFixed(2)} 度（容許 3）${where}`);
  must(travelled >= 18, '沿著小路往前走（想要的速度 0.45 m/s）', `${travelled.toFixed(2)} 公尺，平均 ${(travelled / 60).toFixed(3)} m/s（至少 18 公尺）`);
  must(off <= .2, '沒有偏離小路', `重心離小路中線最遠 ${(off * 100).toFixed(1)} 公分（容許 20）`);
  must(feet.every(f => f.lifts >= 30), '兩隻腳輪流離地', `左 ${feet[0].lifts} 次、右 ${feet[1].lifts} 次（各至少 30）`);
  must(unexplained < .02, '走路時整個人的動量變化 = 記下來的力加總（沒有沒記到的推力）', `最大相差體重的 ${(unexplained * 100).toFixed(3)}%（容許 2%）`);
  must(jumped < .002, '走路時重心移動 = 速度 × 時間（沒有直接搬位置）', `一小步最多多走 ${(jumped * 1000).toFixed(3)} 公厘（容許 2）`);
  must(Math.abs((sum.ground + sum.assist) / n - WEIGHT) <= .05 * WEIGHT, '走路時平均：地面反作用力＋扶正力的垂直分量約等於體重', `${(sum.ground / n).toFixed(1)} + ${(sum.assist / n).toFixed(1)} N，體重 ${WEIGHT.toFixed(1)}`);
  must(max.assist <= .05 * WEIGHT + .01 && max.level <= .06 * WEIGHT + .01 && max.torque <= 30.01, '扶正力沒有超過走路的上限', `垂直最大 ${(max.assist / WEIGHT * 100).toFixed(1)}%（上限 5%）、水平最大 ${max.level.toFixed(1)} N（上限 ${(.06 * WEIGHT).toFixed(1)}）、力矩最大 ${max.torque.toFixed(1)} Nm（上限 30）`);
  console.log(`  　　平均：腳底承受 ${(sum.feet / n / WEIGHT * 100).toFixed(1)}%，扶正力垂直 ${(sum.assist / n / WEIGHT * 100).toFixed(1)}%（絕對值平均 ${(sum.abs / n / WEIGHT * 100).toFixed(1)}%），水平 ${(sum.level / n).toFixed(1)} N（體重的 ${(sum.level / n / WEIGHT * 100).toFixed(1)}%）；踩實時腳掌重心的水平速度（含腳掌滾動）平均 ${slipN ? (slip / slipN).toFixed(3) : '-'} m/s`);
  console.log(`  　　扶正力矩平均 ${(torques / n).toFixed(1)} Nm；頂到上限的時間比例：力矩 ${(atTorque / n * 100).toFixed(1)}%、水平 ${(atLevel / n * 100).toFixed(1)}%、垂直 ${(atUp / n * 100).toFixed(1)}%；水平力朝前進方向的平均（帶正負）${(forward / n).toFixed(1)} N`);
  slips.sort((a, b) => a - b);
  must(slips.length > 0, '有量到腳承重時的滑動', `${slips.length} 筆`);
  if (slips.length) console.log(`  　　腳承重超過體重兩成時，接觸點水平滑動速度：中位數 ${slips[slips.length >> 1].toFixed(3)} m/s、第 90 百分位 ${slips[slips.length * .9 | 0].toFixed(3)} m/s；摩擦力平均用到上限的 ${(ratio / pressed * 100).toFixed(0)}%；引擎標成「在滑」的時間比例 ${(flagged / pressed * 100).toFixed(1)}%`);
  console.log(`  　　肌肉實際力矩最多到最大等長力矩的 ${(motor * 100).toFixed(0)}%`);
}
function knock() { // 從四個方向丟木箱撞她：每次都要倒下、躺 3 秒、爬起來、繼續沿小路走
  for (const [name, side, ahead] of [['右邊', 1, 0], ['左邊', -1, 0], ['前面', 0, 1], ['後面', 0, -1]]) {
    const W = PHYS.makeWorld({ statics: [flat()] }), g = PHYS.addGirl(W, newGirl());
    run(W, 3);
    must(g.falls === 0, `${name}：撞之前走得好好的`, g.why || '');
    const pelvis = g.bodies[g.index.pelvis], torso = g.bodies[g.index.torso];
    const f = [g.heading[0], g.heading[1]], from = [f[1] * side + f[0] * ahead, -f[0] * side + f[1] * ahead]; // 木箱從這個方向飛過來
    const crate = PHYS.addBody(W, thing('crate', [torso.x[0] + from[0] * .65, torso.x[1] + from[1] * .65, torso.x[2] + .08]));
    crate.v.set([-from[0] * 3.5 + (ahead > 0 ? 0 : g.bodies[0].v[0]), -from[1] * 3.5 + (ahead > 0 ? 0 : g.bodies[0].v[1]), .9]);
    let fell = 0, low = 9, rose = 0, back = 0, jump = 0, last = g.bodies.map(b => [...b.x]), why = '', over = 0, walked = 0, measured = false, again = 0, angle = 0, off = 0, beyond = 0, lying = 0, mode = g.mode; // mode：這一小步開始時的狀態（扶正力照它算）
    const most = { rise: { up: 0, level: 0, torque: 0 }, walk: { up: 0, level: 0, torque: 0 } };
    run(W, 18, (i, t) => {
      if (!fell && g.mode === 'fallen') { fell = t; why = g.why; }
      if (fell && !rose && g.mode === 'fallen') low = Math.min(low, pelvis.x[2] - FLOOR);
      if (fell && !rose && g.mode === 'rise') rose = t;
      const here = along(g), s = support(g);
      if (rose && !back && g.mode === 'walk') back = t; else if (back && !measured) walked += stepAlong(angle, here.angle);
      angle = here.angle;
      if (back && !measured && t - back >= 6) { measured = true; again = walked; off = here.off; }
      // 倒著的時候完全沒有扶正力；爬起到重新開步（裡面有站定的 1.5 秒）用爬起的上限；走路用走路的上限
      if (mode === 'fallen') lying = Math.max(lying, s.up + s.level + s.torque);
      else { const kind = rose && !back ? 'rise' : 'walk'; peak(most[kind], s); if (!within(s, CAPS[kind])) beyond++; }
      mode = g.mode;
      over = Math.max(over, overLimit(g).worst);
      g.bodies.forEach((b, k) => { jump = Math.max(jump, len([0, 1, 2].map(a => b.x[a] - last[k][a]))); last[k] = [...b.x]; });
      if (i === 360) PHYS.removeBody(W, crate);
    });
    must(fell > 0 && /hit/.test(why), `${name}：被木箱用力撞會跌倒`, `撞上來的動量 ${String(why).replace('hit ', '')} N·s（門檻 8）`);
    must(low < .25, `${name}：真的倒到地上`, `骨盆最低離地 ${(low * 100).toFixed(1)} 公分`);
    must(rose - fell >= 3, `${name}：躺 3 秒才開始爬起來`, `${(rose - fell).toFixed(2)} 秒`);
    must(back > 0 && g.mode === 'walk' && g.falls === 1, `${name}：站起來繼續走`, `${back ? `開始爬起後 ${(back - rose).toFixed(2)} 秒回到走路` : '沒回到走路'}，爬起時垂直扶正力最大為體重的 ${(most.rise.up / WEIGHT * 100).toFixed(0)}%，最後是 ${g.mode}，跌了 ${g.falls} 次（${g.why}）`);
    must(measured && again > 1.5 && off <= .2, `${name}：爬起來以後 6 秒走了多遠`, `沿小路 ${again.toFixed(2)} 公尺（至少 1.5），那時重心離中線 ${(off * 100).toFixed(1)} 公分（容許 20）`);
    must(!beyond && lying === 0, `${name}：扶正力一直沒超過上限（爬起 130%／50%／120 Nm，走路 5%／6%／30 Nm，倒著時 0）`, `爬起時${sayPeak(most.rise)}；走路時${sayPeak(most.walk)}；超過 ${beyond} 步，倒著時 ${lying.toFixed(2)}`);
    must(jump < .05, `${name}：沒有瞬間換姿勢`, `一小步最多移動 ${(jump * 100).toFixed(2)} 公分`);
    must(over <= 3, `${name}：跌倒和爬起來時關節超出範圍`, `最多 ${over.toFixed(2)} 度（容許 3）`);
  }
}

/* ---------- 8. 樹：會搖，也撞得倒。樹的質量、重心、慣量、迎風面積和所有標準答案都由測試自己從格子算 ---------- */
const RHO = { tree: [320, 10], pine: [350, 25], bush: [150, 150] }, TRUNK = ['#6b4a31', '#5c3e2a'], ZETA = .12, WIND = [.81, -.586], AXES = [0, 1, 2];
function measure(t) { // 世界座標（公尺）：樹根、重心；對樹根的慣量
  const cells = [], oz = page.TOP + 1, [wood, leaf] = RHO[t.kind];
  for (let z = 0; z < t.h; z++) for (let y = 0; y < t.d; y++) for (let x = 0; x < t.w; x++) { const c = t.f(x, y, z); if (c) cells.push({ x, y, z, m: (TRUNK.includes(c) ? wood : leaf) * S ** 3 }); }
  const low = Math.min(...cells.map(c => c.z)), base = cells.filter(c => c.z === low), at = [(t.x + base.reduce((s, c) => s + c.x + .5, 0) / base.length) * S, (t.y + base.reduce((s, c) => s + c.y + .5, 0) / base.length) * S, (oz + low) * S];
  const m = cells.reduce((s, c) => s + c.m, 0), com = AXES.map(a => cells.reduce((s, c) => s + c.m * ([t.x + c.x, t.y + c.y, oz + c.z][a] + .5) * S, 0) / m);
  const I = new Array(9).fill(0);
  for (const c of cells) { const r = [(t.x + c.x + .5) * S - at[0], (t.y + c.y + .5) * S - at[1], (oz + c.z + .5) * S - at[2]], rr = r[0] ** 2 + r[1] ** 2 + r[2] ** 2; for (const i of AXES) for (const j of AXES) I[i * 3 + j] += c.m * ((i === j ? rr + S * S / 6 : 0) - r[i] * r[j]); }
  const seen = new Map(); for (const c of cells) seen.set(Math.round(WIND[0] * c.y - WIND[1] * c.x) + ',' + c.z, c.z);
  const area = seen.size * S * S, press = [...seen.values()].reduce((s, z) => s + (oz + z + .5) * S, 0) / seen.size - at[2];
  return { cells, m, com, at, I, h: com[2] - at[2], area, press, k: PHYS.TREES[t.kind].k, limit: PHYS.TREES[t.kind].limit * Math.PI / 180 };
}
const vsub = (a, b) => AXES.map(i => a[i] - b[i]), vadd = (a, b) => AXES.map(i => a[i] + b[i]), vmul = (a, k) => a.map(v => v * k);
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turnIt = (R, I, v) => { const body = AXES.map(c => R[c] * v[0] + R[3 + c] * v[1] + R[6 + c] * v[2]), h = AXES.map(i => AXES.reduce((s, j) => s + I[i * 3 + j] * body[j], 0)); return AXES.map(r => R[r * 3] * h[0] + R[r * 3 + 1] * h[1] + R[r * 3 + 2] * h[2]); };
const rotation = q => { const s = Math.hypot(q[1], q[2], q[3]); return s < 1e-12 ? [0, 0, 0] : vmul([q[1], q[2], q[3]], 2 * Math.atan2(s, Math.abs(q[0])) * (q[0] < 0 ? -1 : 1) / s); }; // 離直立轉了多少（向量）
function lean(b, angle) { // 把樹繞樹根往 +y 或 -y 扳一個小角度再放手
  b.q = [Math.cos(angle / 2), Math.sin(angle / 2), 0, 0];
  PHYS.refresh(b);
  b.x = PHYS.math.sub(b.root.at, PHYS.math.mv(b.R, b.root.local)); PHYS.refresh(b);
}
const grove = (more = {}) => PHYS.makeWorld({ statics: [flat()], ...more });
const onFlat = t => plantOne(t, [50, 50, 8]); // 種在測試平地上
const boxBody = pos => PHYS.makeBody({ name: 'crate', shape: shapes.crate(), material: 'wood', pos });
function reach(t, h) { // 箱子從左邊水平靠過去，剛好碰到樹的前一刻的 x
  const probe = onFlat(t);
  for (let x = probe.root.at[0] - 2; ; x += .01) { const W = PHYS.makeWorld({ gravity: 0, air: 0 }), a = PHYS.addBody(W, onFlat(t)), c = PHYS.addBody(W, boxBody([x, a.root.at[1], FLOOR + h])); PHYS.step(W, STEP); if (W.rows.length || c.x[0] > a.root.at[0]) return x - .03; }
}
const throwAt = (W, t, h, v) => { const b = PHYS.addBody(W, onFlat(t)), c = PHYS.addBody(W, boxBody([reach(t, h), b.root.at[1], FLOOR + h])); c.v.set([v, 0, 0]); return [b, c]; };
const HIT = { tree: { h: 1.3, light: 1.5, hard: 6 }, pine: { h: .9, light: 1.5, hard: 6 }, bush: { h: .55, light: 1.5, hard: 7 } };

function tree() {
  const list = woods(), label = (t, i) => ({ tree: '大樹', pine: '松樹', bush: '灌木' })[t.kind] + (list.filter(o => o.kind === t.kind).length > 1 ? list.slice(0, i).filter(o => o.kind === t.kind).length + 1 : '');
  must(list.length === 5, '五棵樹：一棵大樹、兩棵松樹、兩叢灌木');
  list.forEach((t, i) => {
    const name = label(t, i), M = measure(t), b = plantOne(t);
    near(b.m, M.m, 1e-9, `${name}：質量照每一格的密度算`, ' 公斤');
    must(len(vsub(b.x, M.com)) < 1e-9 && len(vsub(b.root.at, M.at)) < 1e-9, `${name}：重心和樹根的位置`, `樹根 ${M.at.map(v => v.toFixed(2))}，重心高 ${(M.h * 100).toFixed(1)} 公分`);
    // 小角度自由擺動：繞 x 軸扳 3 度放手
    const W = grove(), a = PHYS.addBody(W, onFlat(t)), N = measure({ ...t, x: 50, y: 50 }), stiff = M.k - M.m * G * M.h;
    const Ix = M.I[0], c = 2 * ZETA * Math.sqrt((M.I[0] + M.I[4]) / 2 * stiff), zx = c / (2 * Math.sqrt(Ix * stiff)), T = 2 * Math.PI * Math.sqrt(Ix / stiff) / Math.sqrt(1 - zx * zx);
    lean(a, 3 * Math.PI / 180);
    const cross0 = [], peaks = [];
    let was = rotation(a.q)[0], vel = 0;
    run(W, 4 * T, (n, time) => { const now = rotation(a.q)[0], v = now - was; if (was > 0 && now <= 0) cross0.push(time - STEP * -now / (was - now)); if (vel < 0 && v >= 0 || vel > 0 && v <= 0) peaks.push(Math.abs(was)); was = now; vel = v; });
    near((cross0[2] - cross0[0]) / 2, T, .03, `${name}：小角度自由擺動的週期（理論 ${T.toFixed(2)} 秒）`, ' 秒');
    near(peaks[2] / peaks[0], Math.exp(-2 * Math.PI * zx / Math.sqrt(1 - zx * zx)), .05, `${name}：擺一整輪以後的擺幅比`);
    // 定風時的平衡角
    for (const v of [6, 15]) {
      const W2 = grove({ wind: { speed: v, gust: false } }), a2 = PHYS.addBody(W2, onFlat(t));
      run(W2, 25);
      const F = .5 * 1.2 * Math.min(1, (v / 2) ** -.8) * M.area * v * v, f = q => M.k * q - F * M.press * Math.cos(q) - M.m * G * M.h * Math.sin(q);
      let lo = 0, hi = 1.4; for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
      const tilt = Math.acos(Math.min(1, a2.R[8]));
      near(tilt, lo, .03, `${name}：風速 ${v} 公尺/秒時的平衡角（力矩平衡）`, ' 弧度');
    }
    // 三種重力下，最大的陣風都吹不倒
    const worst = [['地球', 9.8], ['月球', 1.62], ['木星', 24.8]].map(([p, g]) => { const W3 = grove({ gravity: g, wind: { speed: 15 } }), a3 = PHYS.addBody(W3, onFlat(t)); let most = 0; run(W3, 30, () => { if (a3.root) most = Math.max(most, a3.root.tilt); }); return { p, deg: most * 180 / Math.PI, fell: !!a3.broken }; });
    must(worst.every(o => !o.fell), `${name}：風力開到最大（15 公尺/秒，含陣風 30 秒）不會倒`, worst.map(o => `${o.p}最斜 ${o.deg.toFixed(1)} 度`).join('、') + `（上限 ${PHYS.TREES[t.kind].limit} 度）`);
    // 丟箱子：角動量（根部的力對樹根沒有力矩）、動量（含根部的力）、每一小步 Στ = I α
    const hit = HIT[t.kind];
    for (const [kind, v] of [['輕', hit.light], ['重', hit.hard]]) {
      const W4 = grove({ air: 0, statics: [], floor: -100 }), [tb, cb] = throwAt(W4, t, hit.h, v), A = [...tb.root.at], Iw = tb.root.Ia, arm0 = vsub(tb.x, A);
      const momentum = () => vadd(vmul([...tb.v], tb.m), vmul([...cb.v], cb.m));
      const about = () => vadd(vadd(turnIt(tb.R, Iw, [...tb.w]), turnIt(cb.R, cb.Ib, [...cb.w])), vcross(vsub(cb.x, A), vmul([...cb.v], cb.m)));
      const outside = () => { // 對樹根的外力矩：兩個東西的重力、彈力、阻尼（根部的力作用在樹根上，力矩是 0）
        const g = [0, 0, -G], spring = vmul(rotation(tb.q), -M.k), damp = vmul([...tb.w], -c), lean_ = vsub(vcross(vsub(tb.x, A), vmul(g, tb.m)), vcross(arm0, vmul(g, tb.m)));
        return vadd(vadd(spring, damp), vadd(lean_, vcross(vsub(cb.x, A), vmul(g, cb.m))));
      };
      let p0 = momentum(), L0 = about(), J = [0, 0, 0], H = [0, 0, 0], touched = 0, worstStep = 0, scale = 0, nan = false, rooted = true, forceScale = 0, spin = turnIt(tb.R, Iw, [...tb.w]), worstP = 0, worstL = 0, third = 0;
      for (let n = 0; n < 240; n++) { // 沒有地面，箱子一直往下掉：1 秒內還不到最高速度 12 公尺/秒
        const before = outside();
        PHYS.step(W4, STEP);
        if (!tb.root) { rooted = false; break; }
        for (const f of tb.forces) if (f.name === '重力' || f.name === '根部拉力' || f.name === '風力') J = vadd(J, vmul(f.F, STEP));
        for (const f of cb.forces) if (f.name === '重力') J = vadd(J, vmul(f.F, STEP));
        const contact = body => body.forces.filter(f => f.name === '正向力' || f.name === '摩擦力').reduce((s, f) => vadd(s, f.F), [0, 0, 0]);
        for (const b2 of [tb, cb]) J = vadd(J, vmul(contact(b2), STEP));
        third = Math.max(third, len(vadd(contact(tb), contact(cb))));
        H = vadd(H, vmul(before, STEP));
        const now = turnIt(tb.R, Iw, [...tb.w]), dL = vmul(vsub(now, spin), 1 / STEP), sum = tb.torques.reduce((s, q) => vadd(s, q.T), [0, 0, 0]);
        worstStep = Math.max(worstStep, len(vsub(dL, sum))); scale = Math.max(scale, len(sum)); spin = now;
        if (W4.rows.length) touched++;
        worstP = Math.max(worstP, len(vsub(vsub(momentum(), p0), J))); worstL = Math.max(worstL, len(vsub(vsub(about(), L0), H)));
        forceScale = Math.max(forceScale, cb.m * v);
        if (![...tb.x, ...tb.v, ...tb.w, ...cb.x, ...cb.v].every(Number.isFinite)) nan = true;
      }
      must(touched > 0 && !nan, `${name}${kind}丟：箱子真的打到樹，沒有 NaN`, `接觸 ${touched} 步`);
      must(worstP <= .01 * forceScale && third < 1e-6, `${name}${kind}丟：箱子加樹的動量改變 = 重力 + 根部的力（樹和箱子互推的力大小相等、方向相反）`, `差最多 ${worstP.toFixed(3)} 公斤·公尺/秒（箱子丟出時 ${forceScale.toFixed(1)}）`);
      must(worstL <= .03 * forceScale * hit.h, `${name}${kind}丟：對樹根的角動量改變 = 重力、彈力、阻尼的力矩（測試自己算）`, `差最多 ${worstL.toFixed(3)}（撞上來的量級 ${(forceScale * hit.h).toFixed(1)}）`);
      must(worstStep <= .03 * Math.max(scale, 1), `${name}${kind}丟：每一小步合力矩 = 角動量改變率（I α）`, `差最多 ${worstStep.toFixed(2)}，力矩最大 ${scale.toFixed(1)} 牛頓·公尺`);
      if (kind === '輕') must(rooted, `${name}：輕丟（${v} 公尺/秒）只會搖、不會倒`);
    }
    // 重丟會倒；倒下後能量不會無故增加、不穿過地面、最後停住
    for (const g of [9.8]) {
      const W5 = grove({ gravity: g }), [tb, cb] = throwAt(W5, t, hit.h, hit.hard), A = [...tb.root.at];
      const energy = () => { let e = 0; for (const o of [tb, cb]) { const I = o.root ? o.root.Ia : o.Ib, w = [...o.w], Lw = turnIt(o.R, I, w); e += (o.root ? 0 : .5 * o.m * len(o.v) ** 2) + .5 * (w[0] * Lw[0] + w[1] * Lw[1] + w[2] * Lw[2]) + o.m * g * o.x[2]; } if (tb.root) e += .5 * M.k * len(rotation(tb.q)) ** 2; return e; };
      const e0 = energy(); let top = e0, fellAt = 0, low = 9, dip = 0, nan = false, angle = 0;
      run(W5, 15, (n, time) => {
        if (!fellAt && tb.broken) fellAt = time;
        const e = energy(); top = Math.max(top, e);
        if (n % 12 === 0) { let z = 9; for (const c2 of M.cells) { const R = tb.R, co = tb.shape.com, p = [c2.x + .5 - co[0], c2.y + .5 - co[1], c2.z + .5 - co[2]]; z = Math.min(z, tb.x[2] + (R[6] * p[0] + R[7] * p[1] + R[8] * p[2]) * S); } if (tb.broken) low = Math.min(low, z); else dip = Math.max(dip, FLOOR - z + S / 2); }
        if (![...tb.x, ...tb.v, ...tb.w, ...tb.q].every(Number.isFinite)) nan = true;
      });
      angle = Math.acos(Math.max(-1, Math.min(1, tb.R[8]))) * 180 / Math.PI;
      must(fellAt > 0 && !nan, `${name}：重丟（${hit.hard} 公尺/秒）會倒`, fellAt ? `第 ${fellAt.toFixed(2)} 秒斷開，最後歪 ${angle.toFixed(0)} 度` : '沒倒');
      must(top - e0 <= .01 * Math.max(10, .5 * cb.m * hit.hard ** 2), `${name}：撞倒前後能量不會無故增加（含樹根彈簧存的）`, `最高比丟出時多 ${(top - e0).toFixed(2)} 焦耳（箱子丟出的動能 ${(.5 * cb.m * hit.hard ** 2).toFixed(0)}）`);
      const deep = Math.max(0, FLOOR - (low - S / 2));
      must(deep <= S + 1e-9, `${name}：倒下後不穿過地面`, `陷進地面最深 ${(deep * 100).toFixed(1)} 公分（容許 1 格 = 5 公分）`);
      console.log(`  　　${name}：斷開以前、還站著歪下去時，樹葉陷進地面最深 ${(dip * 100).toFixed(1)} 公分（只記錄）`);
      must(tb.asleep && cb.asleep, `${name}：最後停住睡著`, `樹${tb.asleep ? '睡了' : `速度 ${len(tb.v).toFixed(3)}、轉速 ${len(tb.w).toFixed(3)}`}`);
      PHYS.reset(tb);
      must(!!tb.root && !tb.broken && len(vsub(tb.x, plantOne(t, [50, 50, 8]).x)) < 1e-9, `${name}：重新擺好會站回去`);
    }
  });
  // 無風時完全不動、睡著；大樹在地球、木星上搖一次的秒數
  const W = PHYS.makeWorld({ statics: [pageScene().st] }), five = woods().map(t => PHYS.addBody(W, plantOne(t)));
  run(W, 5);
  must(five.every(b => b.asleep && b.root.tilt < 1e-9), '沒有風、沒人碰：五棵一動也不動，睡著了');
  const periods = five.map(b => 2 * Math.PI * Math.sqrt((b.root.Ia[0] + b.root.Ia[4]) / 2 / (b.root.k - b.m * G * b.root.height)) / Math.sqrt(1 - ZETA * ZETA));
  must(periods[0] >= 1 && periods[0] <= 2 && periods[3] < periods[0] && periods[1] < periods[0], '搖一次的時間：大樹 1～2 秒，松樹、灌木較快', periods.map(v => v.toFixed(2) + ' 秒').join('、'));
  // 同樣的時間算出同樣的風
  const windy = () => { const w = PHYS.makeWorld({ statics: [pageScene().st], wind: { speed: 7 } }), l = woods().map(t => PHYS.addBody(w, plantOne(t))); run(w, 6); return l.flatMap(b => [...b.x, ...b.q]); };
  must(windy().join() === windy().join(), '同樣的時間、同樣的風力，算出來的搖法一模一樣');
  // 計算時間：和 time 那一組同一套動作（五樣東西每 45 幀被拋起來、女孩走路），加上五棵樹在風裡、量到一半大樹倒下
  const cost = trees => {
    const r = rand(7), w6 = PHYS.makeWorld({ statics: [pageScene().st], wind: { speed: 8 } }), five6 = trees ? woods().map(t => PHYS.addBody(w6, plantOne(t))) : [];
    const movers = [['crate', [1, 3, 1]], ['barrel', [1.2, 3.8, 1]], ['rock', [5.5, 2.3, 1]], ['rock', [3.6, 4.9, 1]], ['image', [2, 4.9, 1.8]]].map(([k, p]) => PHYS.addBody(w6, thing(k, p)));
    PHYS.addGirl(w6, PHYS.makeGirl({ x: (68 + 40) * S, y: 74 * S, z: 8 * S, heading: [0, 1], path: { cx: 68 * S, cy: 74 * S, rx: 40 * S, ry: 23 * S } }));
    const times = []; let falls = 0;
    for (let f = 0; f < 900; f++) {
      if (f % 45 === 0) for (const b of movers) { PHYS.wake(b); b.v.set([(r() - .5) * 2, (r() - .5) * 2, 1 + r() * 2]); }
      if (trees && f === 300) five6[0].w.set([6, 0, 0]); // 大樹根部被猛推一下，倒下去
      const t = performance.now(); PHYS.step(w6, FRAME); const dt = performance.now() - t;
      if (trees && f === 899 && five6[0].broken) falls++;
      if (f >= 120) times.push(dt);
    }
    times.sort((a, b) => a - b);
    return { mid: times[times.length >> 1], p95: times[Math.floor(times.length * .95)], falls };
  };
  const bare = cost(false), full = cost(true);
  console.log(`  　　沒有樹的同一套動作：中位數 ${bare.mid.toFixed(2)} 毫秒`);
  must(full.falls > 0 && full.mid <= 8, '五樣東西、女孩、五棵樹在風裡、大樹倒下：每個畫面的物理計算中位數', `${full.mid.toFixed(2)} 毫秒（容許 8），第 95 百分位 ${full.p95.toFixed(2)}，大樹${full.falls ? '有' : '沒'}倒`);
}

/* ============ 瀏覽器測試：用真的 Chrome、真的滑鼠和手指事件 ============ */
async function browser([outArg, oldArg, part]) {
  const { spawn } = await import('node:child_process'), { existsSync, mkdirSync, statSync, writeFileSync, renameSync } = await import('node:fs');
  const { resolve } = await import('node:path'), { pathToFileURL } = await import('node:url'), { inflateSync } = await import('node:zlib');
  const PARTS = ['pick', 'same', 'drag', 'change', 'girl', 'card', 'tree', 'follow', 'aim', 'perf'];
  if (!outArg || !oldArg || !existsSync(oldArg)) { console.log('用法：node tests/physics.mjs browser <新的輸出資料夾> <加物理以前的 index.html> [pick|same|drag|change|girl|card|tree|follow|aim|perf]'); process.exit(2); }
  if (!part) { // perf 以外一起跑；量速度的那一段單獨跑，才不會被別的 Chrome 拖慢
    const run = p => new Promise(done => {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'browser', outArg, oldArg, p]); let text = '';
      child.stdout.on('data', d => { text += d; }); child.stderr.on('data', d => { text += d; });
      child.on('close', code => done({ p, code, text }));
    });
    const runs = [...await Promise.all(PARTS.slice(0, -1).map(run)), await run('perf')];
    for (const r of runs) console.log(`【${r.p}】\n${r.text.trim()}\n`);
    const failed = runs.filter(r => r.code !== 0).map(r => r.p);
    console.log(failed.length ? '沒通過的段落：' + failed.join('、') : '全部段落通過');
    process.exit(failed.length ? 1 : 0);
  }
  if (!PARTS.includes(part)) throw new Error('沒有這一段：' + part);
  const out = join(resolve(outArg), part), down = join(out, 'downloads'), shots = join(out, 'shots');
  if (existsSync(down)) throw new Error('輸出資料夾裡已經有上一次的結果，請換一個新的資料夾');
  const profile = join(process.env.PROFILES || join(resolve(outArg), '..', 'profiles'), part); // 每一段固定用同一個 Chrome 設定檔資料夾，重跑不會一直長
  for (const d of [down, shots, profile]) mkdirSync(d, { recursive: true });

  const decode = b => { // Chrome 的截圖（PNG）解成點
    const parts = []; let width, height, size;
    for (let p = 8; p < b.length;) { const n = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + n); if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); size = { 2: 3, 6: 4 }[body[9]]; } if (type === 'IDAT') parts.push(body); p += n + 12; }
    const raw = inflateSync(Buffer.concat(parts)), row = width * size, px = new Uint8Array(row * height);
    for (let y = 0; y < height; y++) for (let x = 0, f = raw[y * (row + 1)]; x < row; x++) {
      const a = x >= size ? px[y * row + x - size] : 0, u = y ? px[(y - 1) * row + x] : 0, c = x >= size && y ? px[(y - 1) * row + x - size] : 0, q = a + u - c, qa = Math.abs(q - a), qu = Math.abs(q - u), qc = Math.abs(q - c);
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, u, (a + u) >> 1, qa <= qu && qa <= qc ? a : qu <= qc ? u : c][f];
    }
    return { width, height, size, data: px };
  };
  const compare = (a, b) => { // 兩張截圖不同的點數、範圍
    if (a.width !== b.width || a.height !== b.height) return { n: -1 };
    let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, most = 0;
    for (let i = 0; i < a.width * a.height; i++) { let e = 0; for (let c = 0; c < 3; c++) e = Math.max(e, Math.abs(a.data[i * a.size + c] - b.data[i * b.size + c])); if (e) { n++; most = Math.max(most, e); const x = i % a.width, y = Math.floor(i / a.width); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
    return { n, most, box: n ? [x0, y0, x1, y1] : null };
  };

  const exe = [process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe', process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
  if (!exe) throw new Error('找不到 Chrome 或 Edge');
  const chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  console.log(`  自己啟動的 Chrome 程序編號 ${chrome.pid}`);
  const wsUrl = await new Promise((ok, no) => {
    let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+(?=\s)/); if (m) ok(m[0]); });
    setTimeout(() => no(new Error('Chrome 沒有啟動')), 15000).unref();
  });
  const ws = new WebSocket(wsUrl); await new Promise(r => { ws.onopen = r; });
  let seq = 0, sessionId; const waiting = new Map(), errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) errors.push(m.params.entry.text.slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq, late = setTimeout(() => no(new Error('Chrome 30 秒沒有回應：' + method)), 30000); waiting.set(id, { ok: v => { clearTimeout(late); ok(v); }, no: e => { clearTimeout(late); no(e); } }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const js = async code => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, what, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('等太久：' + what); await sleep(50); } };
  const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const grab = async () => decode(Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const shot = async name => { await sleep(300); const b = Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'); writeFileSync(join(shots, name), b); return decode(b); };
  // 網頁裡用到的小工具：固定女孩和鏡頭、比對陣列、把小島上的格子換算成畫面上的位置
  const READY = `
    window.islandDiff = () => { const n = { color: 0, normal: 0, info: 0 }; for (const k in n) { n[k] = Math.abs(base.island[k].length - island[k].length); for (let i = 0; i < base.island[k].length; i++) if (base.island[k][i] !== island[k][i]) n[k]++; } return n; };
    window.girlDiff = () => { let n = 0; for (const k of ['color', 'normal']) { n += Math.abs(base.walker[k].length - walker[k].length); for (let i = 0; i < base.walker[k].length; i++) if (base.walker[k][i] !== walker[k][i]) n++; } return n; };
    window.screenOf = (x, y, z) => { const c = Math.cos(cam.turn), s = Math.sin(cam.turn), st = Math.sin(cam.tilt), ct = Math.cos(cam.tilt), q = [x - cam.x, y - cam.y, z - (cam.z - view.low / 2 / (view.zoom * ct))];
      return [(canvas.width / 2 + (c * q[0] - s * q[1]) * view.zoom) * view.big, (canvas.height / 2 + ((s * q[0] + c * q[1]) * st - q[2] * ct) * view.zoom) * view.big]; };
    window.itemOf = n => n.endsWith('2') ? phys.items.filter(i => i.it.name === n.slice(0, -1))[1] : phys.items.find(i => i.it.name === n);
    window.parkLight = () => { mouse.x = 4 - canvas.width / 2; mouse.y = 4 - canvas.height / 2; mouse.front = 0; dirty = true; };
    $('walk').checked = false; she.u = 5.6; she.step = .1; advance(0); parkLight();
    window.base = { island: { color: island.color.slice(), normal: island.normal.slice(), info: island.info.slice() }, walker: { color: walker.color.slice(), normal: walker.normal.slice() } };`;
  const open = async file => { await send('Page.navigate', { url: pathToFileURL(file).href }); await sleep(200); await until(() => js('return document.readyState==="complete" && !!window.__picture'), '開啟頁面'); await js(READY); await sleep(700); };
  const panel = on => js(`document.querySelector('.panel').style.visibility='${on ? '' : 'hidden'}'`);
  const press = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  const click = async id => { // 真的用滑鼠點
    const p = await js(`const e=$('${id}');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:document.elementFromPoint(x,y)===e}`);
    if (!p.hit) throw new Error('點不到：' + id);
    await press('mousePressed', p.x, p.y); await press('mouseReleased', p.x, p.y);
  };
  const turnTo = async (turn, tilt = .66) => { await js(`cam.turn=${turn};cam.tilt=${tilt};dirty=true`); await sleep(150); };
  // 照真正的時鐘走：電腦忙的時候少送幾步，但手速不變。回傳實際花了幾毫秒
  const flick = async (from, to, ms) => { const t0 = performance.now(); for (let q = 0; q < 1;) { await sleep(8); q = Math.min(1, (performance.now() - t0) / ms); await press('mouseMoved', from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q); } return Math.round(performance.now() - t0); };
  const move = async (from, to, ms) => { const n = Math.max(1, Math.round(ms / 16)); for (let i = 1; i <= n; i++) { await press('mouseMoved', from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n); await sleep(12); } return to; };
  // 找出某樣東西在畫面上看得到的一個位置（從它的中心往外找），這一點按下去一定抓到它
  const find = name => js(`
    const r = itemOf('${name}'), b = r.body; const m = screenOf(...b.x.map(v => v / CELL));
    if (dirty) { dirty = false; draw(); }
    for (let d = 0; d < 40; d++) for (let a = 0; a < 16; a++) {
      const x = m[0] + Math.cos(a * Math.PI / 8) * d * 2, y = m[1] + Math.sin(a * Math.PI / 8) * d * 2;
      const ok = (dx, dy) => under(Math.floor((x + dx) / view.big), Math.floor((y + dy) / view.big))?.item === r;
      if (ok(0, 0) && ok(3, 0) && ok(-3, 0) && ok(0, 3) && ok(0, -3) && document.elementFromPoint(x, y) === canvas) return [x, y];
    }
    return null;`);
  // sunk：水面以下的格子占幾成；low：最低那一點的高度（公尺）。不管東西翻成哪一面都算得準
  const pose = name => js(`const r=itemOf('${name}'),b=r.body,R=b.R,com=b.shape.com; let under=0, all=0, low=9;
    for (let z=0;z<r.it.h;z++) for (let y=0;y<r.it.d;y++) for (let x=0;x<r.it.w;x++) { if (!r.it.get(x,y,z)) continue; const h = b.x[2] + (R[6]*(x+.5-com[0]) + R[7]*(y+.5-com[1]) + R[8]*(z+.5-com[2]))*CELL; all++; if (h < TOP*CELL) under++; low = Math.min(low, h - CELL/2); }
    return {sunk:under/all,low,x:[...b.x],v:[...b.v],asleep:b.asleep,wet:b.wet,up:b.R[8],flat:Math.max(Math.abs(b.R[6]),Math.abs(b.R[7]),Math.abs(b.R[8])),moved:r.moved,speed:Math.hypot(...b.v)}`);
  const poses = () => js(`return phys.items.map(r=>({name:r.it.name,x:[...r.body.x],moved:r.moved}))`);
  const physics = async on => { if (await js(`return $('phys').checked`) !== on) await click('phys'); await sleep(600); };
  const kindId = name => js(`return THINGS.findIndex(t=>NAMES.get(t[0])==='${name}')+1`);
  const count = id => js(`let n=0;for(let i=0;i<island.info.length;i+=2) if(island.info[i]===${id} && island.color[i*2+3]) n++;return n`);

  const result = {}, bad = []; let checks = 0;
  const must = (ok, what, detail) => { checks++; console.log(`  ${ok ? '過' : '沒過'}　${what}${detail === undefined ? '' : '：' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`); if (!ok) bad.push(what); };
  const noErrors = where => { must(!errors.length, where + '：主控台沒有錯誤', errors.length ? errors.slice(0, 3) : undefined); errors.length = 0; };
  const PAGE = join(here, '../index.html');
  const began = Date.now();
  try {
    console.log('  ' + (await send('Browser.getVersion')).product);
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    for (const d of ['Page', 'Runtime', 'DOM', 'Log']) await send(d + '.enable');
    await size(1440, 900);
    await TESTS[part]({ send, js, sleep, until, size, grab, shot, open, panel, press, click, turnTo, flick, move, find, pose, poses, physics, kindId, count, compare, must, noErrors, PAGE, OLD: resolve(oldArg), down, out, existsSync, statSync, renameSync, write: (name, text) => writeFileSync(join(out, name), text) });
  } catch (e) { bad.push('中途停下'); console.log('  沒過　中途停下：' + (e.stack || e)); }
  finally {
    await send('Browser.close').catch(() => chrome.kill()); // 只關自己啟動的這一個
    writeFileSync(join(out, 'result.txt'), bad.length ? bad.join('\n') : `全部通過（${checks} 項）`);
  }
  console.log(`  　　（${((Date.now() - began) / 1000).toFixed(0)} 秒）`);
  console.log(bad.length ? `沒通過 ${bad.length} 項：\n` + bad.join('\n') : `全部通過（${checks} 項）`);
  process.exit(bad.length ? 1 : 0);
}

const TESTS = {
  /* 1. 沒開過、開一次再關、剛打開的樣子 */
  async same(t) {
    const looks = async file => { await t.open(file); await t.panel(false); const day = await t.shot(file === t.PAGE ? 'off-day.png' : 'old-day.png'); await t.js('setNight(true)'); const night = await t.shot(file === t.PAGE ? 'off-night.png' : 'old-night.png'); await t.js('setNight(false)'); await t.panel(true); return { day, night }; };
    const old = await looks(t.OLD), now = await looks(t.PAGE);
    for (const k of ['day', 'night']) { const d = t.compare(old[k], now[k]); t.must(d.n === 0, `從沒開過物理：${k === 'day' ? '白天' : '晚上'}畫面和加物理以前逐點相同`, d); }
    // 打開物理後女孩換成跟著剛體的畫法，所以「只有池塘那一塊不一樣」要先把女孩從島上移除，前後兩張才比得起來
    const hideGirl = on => t.js(`${on ? 'gone.add(girl)' : 'gone.delete(girl)'}; rebuild(girl); controls()`);
    await hideGirl(true); await t.panel(false); const bare = await t.shot('no-girl-off.png'); await t.panel(true);
    await t.js(`$('wind').value = '0'; $('wind').oninput()`); // 樹在風裡會一直搖：關掉風，剩下的差別才只有池塘
    await t.physics(true); await t.sleep(2500);
    const where = await t.js(`
      const grass = new Set([...GRASS, '#7f9b62']); let outside = 0, path = 0, n = 0, over = [];
      for (let i = 0; i < island.color.length / 4; i++) {
        if (![0, 1, 2, 3].some(c => base.island.color[i * 4 + c] !== island.color[i * 4 + c])) continue;
        const x = i % W, y = Math.floor(i / W) % D, z = Math.floor(i / W / D); n++;
        if (!inPond(x, y, 1.35)) outside++;
        if (z === TOP) { const was = ground(x, y, z); if (was && !grass.has(was)) path++; }
      }
      for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) if (inPond(x, y, 1)) for (let z = TOP + 1; z < TOP + 17; z++) { const id = phys.base.info[((z * D + y) * W + x) * 2]; if (phys.base.color[((z * D + y) * W + x) * 4 + 3] && id > 1) { over.push(NAMES.get(THINGS[id - 1][0])); break; } }
      return { changed: n, outside, path, over: [...new Set(over)], pond: !!phys.world.water }`);
    t.must(where.pond && where.outside === 0 && where.path === 0 && where.changed > 0, '打開物理：和原本不同的格子全在池塘範圍、小路一格都沒動', where);
    t.must(!where.over.length, '挖寬的池塘上面（水面往上 16 格內）沒有固定的東西擋住', where.over);
    const still = await t.poses();
    t.must(still.every(p => !p.moved), '打開後放著 2.5 秒，可動的東西都沒有自己挪動', still.filter(p => p.moved));
    const depth = await t.js(`let n=0; const x=60,y=84; for(let z=TOP-1;z>=0;z--){ if(island.color[((z*D+y)*W+x)*4+3]) break; n++; } return n`);
    t.must(depth === 6, '池塘的水深 6 格，最底下一層還在', depth + ' 格');
    await t.panel(false); const opened = await t.shot('just-opened.png'); await t.panel(true);
    const diff = t.compare(bare, opened), pond = await t.js(`const p=[];for(let a=0;a<64;a++) for(const z of [1,TOP+1]) p.push(screenOf(POND.x+.5+Math.cos(a/64*6.2832)*POND.rx*1.2,POND.y+.5+Math.sin(a/64*6.2832)*POND.ry*1.2,z));return [Math.min(...p.map(v=>v[0])),Math.min(...p.map(v=>v[1])),Math.max(...p.map(v=>v[0])),Math.max(...p.map(v=>v[1]))].map(Math.round)`);
    t.must(diff.n > 0 && diff.box[0] >= pond[0] - 6 && diff.box[1] >= pond[1] - 6 && diff.box[2] <= pond[2] + 6 && diff.box[3] <= pond[3] + 6, '剛打開：畫面上只有池塘那一塊不一樣，可動物和原本逐點相同', { 不同的點: diff.n, 範圍: diff.box, 池塘: pond });
    await hideGirl(false); await t.sleep(600);
    t.must(await t.js('return !!phys.girl'), '把女孩放回來：她用剛體站回小路');
    await t.physics(false);
    const arrays = await t.js('return {...islandDiff(), girl: girlDiff(), phys: !!phys}');
    t.must(!arrays.color && !arrays.normal && !arrays.info && !arrays.girl && !arrays.phys, '開一次再關：islandDiff 和 girlDiff 都是 0', arrays);
    await t.panel(false); const closed = await t.shot('closed.png'); await t.panel(true);
    const back = t.compare(now.day, closed); t.must(back.n === 0, '開一次再關：畫面逐點相同', back);
    // 面板和手機寬度
    await t.shot('panel-off.png'); await t.physics(true); await t.shot('panel-on.png');
    await t.size(390, 844); await t.sleep(800); await t.shot('phone-on.png'); await t.physics(false); await t.sleep(400); await t.shot('phone-off.png');
    t.noErrors('開關物理');
  },

  /* 沒勾物理就直接按住東西 */
  async pick(t) {
    // 物理還沒打開就直接按住東西：自動打開並拿起來。不同的螢幕放大比例、手機寬度也要抓得到
    for (const [w, h, dpr] of [[1440, 900, 1], [1536, 864, 1.25], [1280, 720, 1.5], [390, 844, 3]]) {
      await t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
      for (const name of ['木箱', '木桶', '石頭']) {
        await t.open(t.PAGE);
        const p = await t.js(`const it=movables().find(q=>q.name==='${name}'), m=screenOf(it.ox+it.w/2,it.oy+it.d/2,TOP+1+it.h/2); draw();
          for (let d=0;d<30;d++) for (let a=0;a<12;a++) { const x=m[0]+Math.cos(a*Math.PI/6)*d*2, y=m[1]+Math.sin(a*Math.PI/6)*d*2, X=Math.floor(x/view.big), Y=Math.floor(y/view.big);
            if ([[0,0],[2,0],[-2,0],[0,2],[0,-2]].every(([a,b])=>placeAt(X+a,Y+b)?.[3]===it.n+1) && document.elementFromPoint(x,y)===canvas) return [x,y]; } return null`);
        const what = `${w}×${h}、放大 ${dpr} 倍，沒勾物理就按住${name}往上拖`;
        if (!p) { t.must(false, what, '畫面上找不到'); continue; }
        const off = await t.js("return !phys && !$('phys').checked"), turn = await t.js('return cam.turn');
        await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p);
        const z0 = await t.js('return [view.zoom, view.low]'); await t.move(p, [p[0], p[1] - 60], 400); await t.sleep(400);
        const g = await t.js(`return { held: held?.item.it.name, on: $('phys').checked && !$('physBox').hidden, up: held ? held.item.body.x[2] - held.item.body.home.x[2] : 0, turn: cam.turn, far: held ? (b => { const R = b.R, l = b.hand.local, a = screenOf(...[0, 1, 2].map(k => (b.x[k] + R[k * 3] * l[0] + R[k * 3 + 1] * l[1] + R[k * 3 + 2] * l[2]) / CELL)); return Math.hypot(a[0] - ${p[0]}, a[1] - ${p[1] - 60}); })(held.item.body) : -1, same: view.zoom === ${z0[0]} && view.low === ${z0[1]} }`);
        t.must(g.far >= 0 && g.far < 12 && g.same && off && g.held === name && g.on && g.up > .05 && g.turn === turn, what, g);
        await t.press('mouseReleased', p[0], p[1] - 60); await t.sleep(100);
        if (w < 640) t.must(await t.js("return !fitLate && Math.abs(view.low - ($('panel').offsetHeight + 8) / view.big) < .01"), `${what}，放手後版面才重排`);
      }
    }
    // 站著的樹拿不起來：按住拖是轉鏡頭、不打開物理；點一下會打開物理和它的公式卡
    for (const [w, h, dpr] of [[1440, 900, 1], [390, 844, 3]]) {
      await t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
      for (const name of ['樹', '松樹', '灌木']) {
        await t.open(t.PAGE);
        const p = await t.js(`const ids=trees().filter(q=>q.name==='${name}'); draw();
          for (const it of ids) { const m=screenOf(it.ox+it.w/2,it.oy+it.d/2,TOP+1+it.h/2);
            for (let d=0;d<30;d++) for (let a=0;a<12;a++) { const x=m[0]+Math.cos(a*Math.PI/6)*d*2, y=m[1]+Math.sin(a*Math.PI/6)*d*2, X=Math.floor(x/view.big), Y=Math.floor(y/view.big);
              if ([[0,0],[2,0],[-2,0],[0,2],[0,-2]].every(([a,b])=>placeAt(X+a,Y+b)?.[3]===it.n+1) && document.elementFromPoint(x,y)===canvas) return [x,y]; } } return null`);
        const what = `${w}×${h}，沒勾物理：${name}`;
        if (!p) { t.must(false, what, '畫面上找不到'); continue; }
        await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p); await t.press('mouseReleased', ...p); await t.sleep(400);
        const c = await t.js("return { on: !!phys && $('phys').checked, open: !$('card').hidden, name: $('cardName').textContent, root: !!card.sel?.item?.body.root }");
        t.must(c.on && c.open && c.root && c.name === name, `${what}點一下，打開物理和它的公式卡`, c);
        await t.open(t.PAGE);
        const turn = await t.js('return cam.turn');
        await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p); await t.move(p, [p[0] + 60, p[1]], 300);
        const g = await t.js('return { turn: cam.turn, held: !!held, on: !!phys }'); await t.press('mouseReleased', p[0] + 60, p[1]);
        t.must(g.turn !== turn && !g.held && !g.on, `${what}按住拖是轉鏡頭，不打開物理`, g);
      }
    }
    t.noErrors('直接按住東西');
  },

  /* 2. 用滑鼠和手指拿起來丟 */
  async drag(t) {
    await t.open(t.PAGE); await t.physics(true);
    const CELLS = await t.js('return {big: view.big, zoom: view.zoom, cell: CELL, tilt: cam.tilt}'), px = CELLS.big * CELLS.zoom; // 畫面上一格幾點
    const press = async name => { const p = await t.find(name); if (!p) throw new Error('畫面上找不到看得到的' + name); await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p); return p; };
    const release = p => t.press('mouseReleased', ...p);
    const reset = async () => { await t.click('physReset'); await t.sleep(400); };

    // (1) 抓起木箱、丟向木桶。鏡頭先轉到「木桶在木箱的右手邊」
    const d = [7.5 - 10, 38.5 - 51], raise = 2, aside = raise * Math.tan(CELLS.tilt); // 抬高時抓點會往遠處偏 aside 格，轉鏡頭時一起算進去
    await t.turnTo(-(Math.atan2(d[1], d[0]) + Math.asin(aside / Math.hypot(...d))));
    let p = await press('木箱');
    const held = await t.js('return held && held.item.it.name');
    t.must(held === '木箱', '在木箱上按住滑鼠會抓起它', held);
    const turn0 = await t.js('return cam.turn');
    let q = await t.move(p, [p[0], p[1] - raise / Math.cos(CELLS.tilt) * px], 500); await t.sleep(300);
    const lifted = await t.pose('木箱');
    t.must(lifted.x[2] > .68, '往上拖，木箱離開地面', `中心高度 ${lifted.x[2].toFixed(2)} 公尺（原本 0.65）`);
    await t.shot('tumble-lifted.png');
    // 記下木桶被木箱撞到的每一次，和撞到以後木桶水平最快多快、最低掉到哪裡；不看最後停在哪，因為木桶靠近島邊，常被撞出島外再放回原位
    await t.js(`const b=phys.items.find(i=>i.it.name==='木桶').body; let now=b.hit; window.thrown=null; addEventListener('pointerup',()=>{ thrown=Math.hypot(...phys.items.find(i=>i.it.name==='木箱').body.v); },{once:true}); window.knock={times:0,fastest:0,impact:0,lowest:9};
      Object.defineProperty(b,'hit',{configurable:true,get:()=>now,set:v=>{now=v; if(v&&v.other==='木箱'){knock.times++; knock.impact=Math.max(knock.impact,v.speedBefore);} }});
      const look=()=>{ if(knock.times) { knock.fastest=Math.max(knock.fastest,Math.hypot(b.v[0],b.v[1])); knock.lowest=Math.min(knock.lowest,b.x[2]); } if(!knock.stop) requestAnimationFrame(look); }; look(); return 1`);
    q = await t.move(q, [q[0] + 150, q[1]], 220); await release(q);
    const thrown = await t.js('return window.thrown'); // 放開的當下就記；晚一點才讀，木箱可能已經撞上木桶慢下來
    await t.sleep(80); await t.shot('tumble.png');
    await t.sleep(2800);
    const barrel = await t.pose('木桶'), crateAfter = await t.pose('木箱');
    const pushed = Math.hypot(barrel.x[0] - 7.5 * .05, barrel.x[1] - 38.5 * .05);
    t.must(thrown > .3, '放開以後木箱帶著滑鼠的速度飛出去', `剛放開時速度 ${(thrown ?? 0).toFixed(2)} 公尺/秒`);
    const knock = await t.js('knock.stop=true; return knock');
    t.must(knock.times > 0 && knock.impact > .2 && knock.fastest > .1, '丟出去的木箱撞到木桶，木桶被撞得動起來', `撞到 ${knock.times} 次，撞上的速度 ${knock.impact.toFixed(2)} 公尺/秒，木桶水平最快 ${knock.fastest.toFixed(2)} 公尺/秒、最低高度 ${knock.lowest.toFixed(2)} 公尺（${knock.lowest < 0 ? "被撞出島外再放回" : "留在島上"}）；最後離原位 ${(pushed * 100).toFixed(0)} 公分，直立程度 ${barrel.up.toFixed(2)}`);
    t.must(await t.js('return cam.turn') === turn0, '拖東西的時候鏡頭沒有跟著轉');
    await t.shot('after-hit.png');
    // (2) 丟進池塘：鏡頭轉到抓起來以後能沿著畫面平面移到池塘正上方
    const toPond = async name => {
      await reset();
      const centre = (await t.pose(name)).x.map(v => v / .05); // 有兩顆石頭，用抓的那一顆現在的位置算
      const dx = 60.5 - centre[0], dy = 85 - centre[1], far = Math.hypot(dx, dy), lift = 30, off = lift * Math.tan(CELLS.tilt);
      await t.turnTo(-(Math.atan2(dy, dx) + Math.asin(off / far)));
      const from = await press(name), top = await t.js('return held.target.map(v => v / CELL)');
      const along = Math.sqrt(far * far - off * off) + (centre[0] - top[0]) * dx / far + (centre[1] - top[1]) * dy / far; // 抓點不在正中心，一起扣掉
      let q = await t.move(from, [from[0], from[1] - lift / Math.cos(CELLS.tilt) * px], 700);
      q = await t.move(q, [q[0] + along * px, q[1]], 1400); await t.sleep(900);
      const c = await t.pose(name), miss = [c.x[0] / .05 - 60.5, c.x[1] / .05 - 85];
      q = await t.move(q, [q[0] - miss[0] * Math.cos(await t.js('return cam.turn')) * px + miss[1] * Math.sin(await t.js('return cam.turn')) * px, q[1]], 400); await t.sleep(700);
      await release(q); await t.sleep(5000);
      return t.pose(name);
    };
    const inside = b => ((b.x[0] / .05 - 60.5) / 11) ** 2 + ((b.x[1] / .05 - 85) / 7.5) ** 2;
    const into = async name => { let b, n = 0; do { b = await toPond(name); n++; } while (inside(b) >= 1 && n < 3); if (n > 1) console.log(`  　　${name}丟了 ${n} 次才進池塘（木箱只比池塘小一點，會落在岸上）`); return b; };
    const c = await into('木箱'); // 木箱是正方體、密度剛好接近平衡邊界，可能稍微歪著浮，所以看泡水比例
    t.must(inside(c) < 1 && c.wet > 0 && c.sunk > .15 && c.sunk < .25 && c.low > .06 && c.speed < .1, '丟進池塘的木箱浮在水面', `位置（格）${(c.x[0] / .05).toFixed(1)},${(c.x[1] / .05).toFixed(1)}，泡在水裡 ${(c.sunk * 100).toFixed(1)}%（密度算出來應該 20%），最低點 ${(c.low * 100).toFixed(1)} 公分（池底 5、水面 35），朝上那一面的正度 ${c.flat.toFixed(3)}，速度 ${c.speed.toFixed(2)}`);
    await t.shot('crate-floating.png');
    const r = await into('石頭2'); // 用靠近池塘的那一顆，另一顆中間隔著大樹
    t.must(inside(r) < 1 && r.wet > 0 && r.low < .08 && r.speed < .1, '丟進池塘的石頭沉到底', `位置（格）${(r.x[0] / .05).toFixed(1)},${(r.x[1] / .05).toFixed(1)}，最低點 ${(r.low * 100).toFixed(1)} 公分（池底 5、水面 35），泡在水裡 ${(r.sunk * 100).toFixed(0)}%，中心高度 ${r.x[2].toFixed(2)} 公尺`);
    await t.shot('rock-sunk.png');
    // (3) 按空的地方、按固定的東西：轉鏡頭，不拿東西
    await reset();
    for (const [label, find] of [['天空', 'return [1330, 90]'], ['房子', 'return screenOf(31, 31, 30)'], ['草地', 'return screenOf(40, 100, 8)']]) {
      await t.turnTo(.62);
      const at = await t.js(find), before = await t.js('return cam.turn');
      await t.press('mouseMoved', ...at, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...at);
      const h = await t.js('return !!held'); await t.move(at, [at[0] - 90, at[1]], 200); await t.press('mouseReleased', at[0] - 90, at[1]);
      const after = await t.js('return cam.turn');
      t.must(!h && Math.abs(after - before - .72) < .01, `在${label}上拖曳還是轉鏡頭`, `鏡頭轉了 ${(after - before).toFixed(2)} 弧度`);
    }
    const stay = await t.poses(); t.must(stay.every(o => !o.moved), '轉鏡頭沒有動到任何東西', stay.filter(o => o.moved));
    // 丟出去的速度是不是滑鼠最近的速度：測試自己記滑鼠事件的位置和時間，和程式交給物體的速度比
    await reset(); await t.turnTo(.62);
    p = await press('木箱'); let w = await t.move(p, [p[0], p[1] - 150], 500); await t.sleep(500);
    await t.js(`window.track=[]; canvas.addEventListener('pointermove', e => track.push([performance.now(), e.clientX])); const old = PHYS.release; PHYS.release = (b, v) => { window.thrown = v && [...v]; PHYS.release = old; old(b, v); };`);
    w = await t.move(w, [w[0] + 260, w[1]], 420); await release(w);
    const speed = await t.js(`const last = track.at(-1); const first = track.find(e => last[0] - e[0] <= 90); return { mouse: (last[1] - first[1]) / view.big / view.zoom * CELL / ((last[0] - first[0]) / 1000), body: window.thrown ? Math.hypot(...window.thrown) : -1 }`);
    t.must(speed.mouse > .8 && Math.abs(speed.body / speed.mouse - 1) < .25, '放開時交給東西的速度就是滑鼠最近的速度', `滑鼠 ${speed.mouse.toFixed(2)} 公尺/秒，東西 ${speed.body.toFixed(2)} 公尺/秒`);
    // (4) 滑鼠移出畫面就放手
    await reset(); await t.turnTo(.62); p = await press('木箱'); await t.move(p, [p[0], p[1] - 60], 300);
    const holding = () => t.js('return !!held && !!phys.items.find(i=>i.it.name==="木箱").body.hand');
    t.must(await holding(), '移出畫面之前，木箱抓在手上');
    await t.press('mouseMoved', 1500, p[1]); await t.sleep(60);
    t.must(await t.js('return !held && !phys.items.find(i=>i.it.name==="木箱").body.hand'), '拖到畫面外面就放手');
    await t.press('mouseReleased', 1400, p[1]);
    // (5) 圖層拉開時不能拿
    await reset(); await t.js(`$('gap').value = .5; dirty = true`); await t.sleep(200);
    const g = await t.js(`draw(); const id=itemOf('木箱').id, m=screenOf(10,51,18); for (let d=0;d<120;d++) for (let a=0;a<12;a++) { const q=[m[0]+Math.cos(a*Math.PI/6)*d*2,m[1]+Math.sin(a*Math.PI/6)*d*2]; if (placeAt(Math.floor(q[0]/view.big),Math.floor(q[1]/view.big))?.[3]===id) return q; } return null`); if (!g) throw new Error('圖層拉開後找不到木箱');
    await t.press('mousePressed', ...g); t.must(await t.js("return !held && $('tip').textContent.includes('推回最左邊')"), '圖層拉開時按下去不會拿東西，並說明原因'); await t.press('mouseReleased', ...g); await t.js('closeCard()');
    await t.js(`$('gap').value = 0; cam.turn = .62; cam.tilt = .66; dirty = true`); await t.sleep(200);
    // (6) 手指：按住木箱拖起來、放開；按在空的地方轉鏡頭；觸控中斷要放手
    await t.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    const touch = (type, x, y) => t.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
    const slide = async (from, to, ms) => { const n = Math.round(ms / 16); for (let i = 1; i <= n; i++) { await touch('touchMove', from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n); await t.sleep(12); } };
    let f = await t.find('木箱'); const t0 = await t.js('return cam.turn');
    await touch('touchStart', ...f); await t.sleep(50);
    const th = await t.js('return held && held.item.it.name');
    await slide(f, [f[0], f[1] - 80], 500); await t.sleep(300);
    const up = await t.pose('木箱'); await touch('touchEnd'); await t.sleep(200);
    t.must(th === '木箱' && up.x[2] > .9 && await t.js('return !held') && await t.js('return cam.turn') === t0, '手指按住木箱可以拖起來、放開就放手，鏡頭不動', `抓到 ${th}，中心高度 ${up.x[2].toFixed(2)} 公尺`);
    await touch('touchStart', 1330, 90); await slide([1330, 90], [1240, 90], 200); await touch('touchEnd'); await t.sleep(150);
    t.must(await t.js('return cam.turn') !== t0, '手指在空的地方滑還是轉鏡頭');
    await reset(); await t.turnTo(.62); f = await t.find('木箱');
    await touch('touchStart', ...f); await t.sleep(80); await slide(f, [f[0], f[1] - 40], 200);
    t.must(await holding(), '觸控中斷之前，木箱抓在手上');
    await touch('touchCancel'); await t.sleep(100);
    t.must(await t.js('return !held && !phys.items.find(i=>i.it.name==="木箱").body.hand'), '觸控中斷時放手');
    // (7) 兩根手指：第一指在空的地方轉鏡頭時，第二指按到木箱不理它；兩指都放開後滑鼠移過去，鏡頭不能跟著轉
    await reset(); await t.turnTo(.62);
    const two = (type, points) => t.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
    await two('touchStart', [[900, 100, 1]]); await t.sleep(50); await two('touchMove', [[930, 100, 1]]); await t.sleep(80);
    const second = await t.find('木箱'); await two('touchStart', [[930, 100, 1], [...second, 2]]); await t.sleep(80);
    await two('touchMove', [[...second, 2]]); await t.sleep(80); await two('touchEnd', []); await t.sleep(150);
    await t.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const hover = async () => { const was = await t.js('return cam.turn'); await t.press('mouseMoved', 500, 100, { button: 'none', buttons: 0 }); await t.sleep(100); return { turned: await t.js('return cam.turn') - was, held: await t.js('return !!held') }; };
    const afterTwo = await hover();
    t.must(Math.abs(afterTwo.turned) < 1e-9 && !afterTwo.held, '兩根手指先後放開後，滑鼠只是移過去鏡頭不會轉', afterTwo);
    // 按著拖鏡頭時切走分頁（收不到放開）：回來以後移動滑鼠不能轉鏡頭，之後還能照常拖
    for (const [label, leave] of [['視窗失去焦點', `dispatchEvent(new Event('blur'))`], ['分頁切到背景', `Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden`]]) {
      await t.press('mousePressed', 900, 100); await t.press('mouseMoved', 930, 100); await t.sleep(50);
      await t.js(leave);
      const after = await hover();
      t.must(Math.abs(after.turned) < 1e-9, `${label}：拖鏡頭的狀態結束，滑鼠移過去鏡頭不會轉`, after);
      await t.press('mouseReleased', 500, 100);
    }
    const again = await t.js('return cam.turn');
    await t.press('mousePressed', 900, 100); await t.move([900, 100], [810, 100], 200); await t.press('mouseReleased', 810, 100);
    t.must(Math.abs(await t.js('return cam.turn') - again - .72) < .01, '之後在空的地方拖曳照常轉鏡頭');
    // (8) 把木桶拖到島的左前角外面、一半在地面高度以下：別的東西要照樣畫著
    await reset(); await t.js(`cam.turn = Math.PI; cam.tilt = 1.08; cam.zoom = .6; dirty = true`); await t.sleep(400);
    const kinds = [await t.kindId('木箱'), await t.kindId('石頭')], shown = async () => [await t.count(kinds[0]), await t.count(kinds[1])];
    const had = await shown(), from = await press('木桶');
    const plan = await t.js('return { h: held.target, ppm: view.big * view.zoom / CELL, st: Math.sin(cam.tilt) }');
    let at = await t.move(from, [from[0], from[1] - .5 * plan.ppm], 500); await t.sleep(400);
    at = await t.move(at, [at[0] + (plan.h[0] + .8) * plan.ppm, at[1]], 600); await t.sleep(400);
    const y = await t.js('return held.target[1]');
    at = await t.move(at, [at[0], at[1] + (y - .05) / plan.st * plan.ppm], 600); await t.sleep(700);
    const hung = await t.pose('木桶'), now = await shown();
    t.must(hung.x[0] < -.45 && hung.x[1] < .27 && hung.x[2] < .8, '木桶真的拖到了左前角外面、貼近草地的高度', hung.x.map(v => +v.toFixed(2)));
    t.must(had.every(n => n > 100) && now.every((n, k) => n === had[k]), '木桶整個在島外時，木箱和石頭照樣畫著', { 原本: had, 現在: now });
    await release(at); await t.js(`cam.turn = .62; cam.tilt = .66; cam.zoom = 1; dirty = true`); await reset();
    t.noErrors('拖曳');
  },

  /* 3. 物理開著時換東西、重力、慢動作、顯示卡重置、分頁切到背景 */
  async change(t) {
    await t.open(t.PAGE);
    await t.panel(false); const before = await t.shot('before-physics.png'); await t.panel(true); await t.physics(true);
    const ids = {}; for (const n of ['木箱', '木桶', '石頭', '樹']) ids[n] = await t.kindId(n);
    const solidAtHome = () => t.js(`const i=((TOP+3)*D+50)*W+9; return !!phys.world.statics[0].solidAt([9.5*CELL,50.5*CELL,(TOP+3.5)*CELL])`);
    t.must(!await solidAtHome(), '固定場景裡沒有可動的木箱');
    t.must(await t.js(`let n=0; for(let z=TOP+1;z<50;z++) if(phys.world.statics[0].solidAt([31*CELL,31*CELL,(z+.5)*CELL])) n++; return n`) > 30, '固定場景裡房子中間是實心的（東西卡不進去）');
    t.must(!await t.js(`const [f,ox,oy,w,d]=THINGS.find(q=>q[0]===flowers); let n=0; for(let y=0;y<d;y++) for(let x=0;x<w;x++) if(flowers(x,y,0) && !ground(x+ox,y+oy,TOP+1) && phys.world.statics[0].solidAt([(x+ox+.5)*CELL,(y+oy+.5)*CELL,(TOP+1.5)*CELL]) && phys.base.info[(((TOP+1)*D+y+oy)*W+x+ox)*2]===THINGS.findIndex(q=>q[0]===flowers)+1) n++; return n`), '固定場景裡沒有花');
    const pick = name => t.js(`$('swapBox').open=true; const s=$('kind'); s.value=[...s.options].find(o=>o.text.startsWith('${name}')).value; s.onchange()`);
    await t.js(`for (const r of phys.items) PHYS.wake(r.body)`); await t.sleep(1500);
    const woke = await t.js(`return phys.items.map(r=>({name:r.it.name, cm: Math.hypot(...r.body.x.map((v,k)=>v-r.body.home.x[k]))*100}))`);
    t.must(woke.every(o => o.cm < 1), '原位的東西叫醒以後不會自己挪開', woke.map(o => o.name + ' ' + o.cm.toFixed(2) + ' 公分'));
    // 移除、放回
    await pick('木箱'); await t.click('hide'); await t.sleep(600);
    t.must(await t.js(`return !phys.items.some(r=>r.it.name==='木箱') && phys.items.length===3 && phys.trees.length===5 && phys.world.bodies.length===8`) && await t.count(ids.木箱) === 0, '移除木箱：物體和畫面都拿掉');
    await pick('房子'); await t.click('hide'); await t.sleep(600);
    t.must(!await t.js(`return phys.world.statics[0].solidAt([31*CELL,31*CELL,(TOP+10.5)*CELL])`), '移除房子：固定場景也拿掉');
    await t.click('showAll'); await t.sleep(800);
    t.must(await t.js(`return phys.items.length===4 && phys.world.statics[0].solidAt([31*CELL,31*CELL,(TOP+10.5)*CELL])`) && await t.count(ids.木箱) > 500, '全部放回來：木箱和房子都回來');
    // 換圖：把石頭存成圖片，讀進木箱的位置
    await pick('石頭'); await t.js(`$('said').textContent=''`); await t.click('save');
    const text = await t.until(async () => { const s = await t.js(`return $('said').textContent`); return /「.+?」/.test(s) && s; }, '存成圖片');
    const file = join(t.down, text.match(/「(.+?)」/)[1]);
    await t.until(() => t.existsSync(file) && t.statSync(file).size && !t.existsSync(file + '.crdownload'), '下載');
    const m0 = await t.js(`return phys.items.find(r=>r.it.name==='木箱').body.m`);
    await pick('木箱'); await t.js(`$('said').textContent=''`);
    const { root } = await t.send('DOM.getDocument'), { nodeId } = await t.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
    await t.send('DOM.setFileInputFiles', { nodeId, files: [file] });
    await t.until(() => t.js(`return $('said').textContent`), '讀入圖片'); await t.sleep(600);
    const m1 = await t.js(`return phys.items.find(r=>r.it.name==='木箱').body.m`);
    t.must(await t.js('return swapped.size===1') && Math.abs(m1 - m0) > 1, '換圖：物體的形狀跟著換', `木箱質量 ${m0.toFixed(1)} → ${m1.toFixed(1)} 公斤`);
    await t.click('undo'); await t.sleep(600);
    t.must(Math.abs(await t.js(`return phys.items.find(r=>r.it.name==='木箱').body.m`) - m0) < 1e-9, '換回原本的：物體也換回');
    // 上傳的圖（直接做一張最大尺寸的圖層放上去，不跑抓深淺的模型），大樹讓位
    t.must(await t.js(`return !phys.world.statics[0].solidAt([81.5*CELL, 73.5*CELL, (TOP+10.5)*CELL]) && phys.trees.some(r => r.it.kind === 'tree' && r.body.root)`) && await t.count(ids.樹) > 1000, '放圖之前：大樹是一個站著的剛體（不在固定場景裡），畫面上有它');
    const made = await t.js(`
      let w = MOST_W, spot = null, l;
      for (; w > 8; w -= 2) { const h = MOST_H, d = 20, cells = new Array(w * d * h).fill(null);
        for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) if (((x + .5 - w / 2) / (w / 2)) ** 4 + ((y + .5 - d / 2) / (d / 2)) ** 4 + ((z + .5 - h / 2) / (h / 2)) ** 8 < 1.6) cells[(z * d + y) * w + x] = ['#c4563f', '#e0a64a', '#4a86a8'][(x >> 3) % 3];
        l = { w, d, h, cells }; spot = findSpot(l, spots(), SPOT); if (spot) break; }
      shown = { l, x: spot.x, y: spot.y }; setIsland(); upload(); dirty = true;
      const r = phys.items.find(i => i.it.name === '圖片'); return { w: l.w, d: l.d, h: l.h, kg: r.body.m, cells: r.body.shape.count }`);
    await t.sleep(600);
    const tree = await t.js(`return { trunk: !!phys.world.statics[0].solidAt([81.5*CELL, 73.5*CELL, (TOP+10.5)*CELL]) || phys.trees.some(r => r.it.kind === 'tree'), items: phys.items.length }`);
    const trunkCells = await t.count(ids.樹);
    t.must(made && tree.items === 5 && !tree.trunk && trunkCells === made.cells, '上傳的圖變成第五樣可以丟的東西，大樹讓位（沒有大樹的剛體、固定場景沒有樹幹，畫面上這個編號的格子只剩圖自己的）', { ...made, 樹幹還擋著: tree.trunk, 樹的格子: trunkCells });
    t.must((await t.poses()).every(o => !o.moved), '圖放上去時各樣東西都沒有自己挪動');
    await t.shot('picture-on.png');
    let f = await t.find('圖片');
    await t.press('mousePressed', ...f); await t.move(f, [f[0] + 60, f[1] - 40], 500); await t.sleep(300);
    const lifted = await t.pose('圖片'); await t.press('mouseReleased', f[0] + 60, f[1] - 40); await t.sleep(1500);
    t.must(lifted.moved, '上傳的圖可以用滑鼠拖', `位置變成 ${lifted.x.map(v => v.toFixed(2))}`);
    await t.shot('picture-dragged.png');
    await t.js('removePicture()'); await t.sleep(600);
    t.must(await t.js(`return !shown && phys.items.length===4 && phys.trees.filter(r => r.it.kind === 'tree' && r.body.root).length === 1`) && await t.count(ids.樹) > 1000, '拿掉圖片：大樹回來（畫面上、站著的剛體），物體拿掉');
    // 地面移除：東西不會一直掉
    await pick('地面'); await t.click('hide'); await t.sleep(1500);
    const air = await t.poses();
    t.must(air.every(o => o.x[2] > .4) && await t.js('return !phys.world.water'), '移除地面：沒有水，東西停在原來的高度，不會掉出去', air.map(o => o.x[2].toFixed(2)));
    await t.click('showAll'); await t.sleep(1000);
    // 重力、慢動作
    const fall = async () => t.js(`const b=phys.items.find(r=>r.it.name==='木箱').body; PHYS.reset(b); b.x[2]+=2.5; PHYS.refresh(b); PHYS.wake(b);
      await new Promise(r=>requestAnimationFrame(r)); const T0=phys.world.time, v0=b.v[2], R0=performance.now(); await new Promise(r=>setTimeout(r,250)); // 木星重力下半秒就落地反彈了，量短一點
      const dt=phys.world.time-T0, real=(performance.now()-R0)/1000; return { g:-(b.v[2]-v0)/dt, rate: dt/real }`);
    const choose = (id, v) => t.js(`$('${id}').value='${v}'; $('${id}').onchange && $('${id}').onchange()`);
    for (const [name, want] of [['earth', 9.8], ['moon', 1.62], ['jupiter', 24.8]]) {
      await choose('grav', name); const r = await fall();
      t.must(Math.abs(r.g / want - 1) < .05, `重力選單 ${name}`, `自由落下的加速度 ${r.g.toFixed(2)}（標準 ${want}）`);
    }
    await choose('grav', 'earth');
    for (const v of [1, .5, .2]) { await choose('slow', v); const r = await fall(); t.must(Math.abs(r.rate / v - 1) < .15, `時間選 ${v}`, `物理時間跑得是真實時間的 ${r.rate.toFixed(2)} 倍`); }
    await choose('slow', 1);
    const homes = () => t.js(`return phys.items.map(r => ({ name: r.it.name, moved: r.moved, off: Math.hypot(...r.body.x.map((v, k) => v - r.body.home.x[k])), speed: Math.hypot(...r.body.v) }))`);
    await t.js(`for (const r of phys.items) { const b = r.body; PHYS.wake(b); b.x[0] += .4; b.x[2] += 1; PHYS.refresh(b); b.v.set([1, 0, 0]); }`); await t.sleep(200);
    const gone = await homes();
    t.must(gone.every(o => o.moved && o.off > .2), '重新擺好之前：每樣東西都離開了原位', gone);
    await t.click('physReset'); await t.sleep(500);
    const back = await homes();
    t.must(back.every(o => !o.moved && o.off < .01 && o.speed < .05), '重新擺好：全部回原位而且停著', back);
    // 分頁切到背景再回來
    await t.js(`const b=phys.items.find(r=>r.it.name==='木箱').body; b.x[2]+=3; PHYS.refresh(b); PHYS.wake(b)`);
    // 分頁在背景時不會畫，回來的第一張離上一張很久。這裡用卡住網頁 2.5 秒做出同樣的情形
    // 另外照瀏覽器切分頁會做的送出 visibilitychange（沒有真的切分頁：無頭 Chrome 真的切過去會停止回應）
    const away = await t.js(`const frame = () => new Promise(r => requestAnimationFrame(r)), seen = hidden => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); };
      await frame(); const a = phys.world.time; seen(true); const until = performance.now() + 2500; while (performance.now() < until) {} seen(false); delete document.hidden; delete document.visibilityState;
      await frame(); await frame(); const jump = phys.world.time - a, b = phys.world.time; await new Promise(r => setTimeout(r, 500)); return { jump, later: phys.world.time - b }`);
    t.must(away.jump > 0 && away.jump < .25, '停住 2.5 秒再回來，不會一次補算很多步', `物理時間只前進 ${away.jump.toFixed(3)} 秒`);
    t.must(away.later > .25, '回來以後物理照常往前走', `接著半秒又走了 ${away.later.toFixed(3)} 秒`);
    await t.click('physReset'); await t.sleep(500);
    // 顯示卡重置
    await t.js(`parkLight(); $('slow').value = '0'`); await t.sleep(300); await t.panel(false); const a = await t.shot('before-lost.png'); // 時間停住：站著的女孩有很小的晃動，兩張要比的是顯示卡重置前後
    await t.js(`const x=gl.getExtension('WEBGL_lose_context');x.loseContext();await new Promise(r=>setTimeout(r,300));x.restoreContext();await new Promise(r=>setTimeout(r,800))`);
    const b = await t.shot('after-lost.png'); await t.panel(true); await t.js(`$('slow').value = '1'`);
    const d = t.compare(a, b); t.must(d.n === 0, '顯示卡重置後畫面相同', d);
    f = await t.find('木箱'); await t.press('mousePressed', ...f); await t.move(f, [f[0], f[1] - 80], 500); await t.sleep(300);
    const after = await t.pose('木箱'); await t.shot('after-lost-drag.png'); await t.press('mouseReleased', f[0], f[1] - 80); await t.sleep(2000);
    t.must(after.x[2] > .9, '顯示卡重置後物理還能用', `拖起來高度 ${after.x[2].toFixed(2)} 公尺`);
    await t.js('setNight(true)'); await t.sleep(300); await t.panel(false); await t.shot('night-on.png'); await t.panel(true);
    await t.js('setNight(false)'); await t.physics(false);
    await t.sleep(600);
    const arrays = await t.js('return { ...islandDiff(), girl: girlDiff() }');
    t.must(!arrays.color && !arrays.normal && !arrays.info && !arrays.girl, '一輪操作後關掉物理：小島和女孩的陣列和開始時相同', arrays);
    await t.js('parkLight()'); await t.panel(false); const after2 = await t.shot('after-physics.png'); await t.panel(true);
    const same = t.compare(before, after2); t.must(same.n === 0, '一輪操作後關掉物理：畫面和打開前逐點相同', same);
    t.noErrors('換東西');
  },

  /* 4. 女孩：分段身體接到畫面上 */
  async girl(t) {
    await t.open(t.PAGE); await t.panel(false);
    await t.js(`
      window.pieces = () => { // 她那一疊格子分成幾塊（26 個方向相鄰算連著）
        const [w, d, h] = GIRL_BOX, c = phys.girl.color, seen = new Uint8Array(w * d * h); let parts = 0, cells = 0;
        for (let i = 0; i < seen.length; i++) {
          if (seen[i] || !c[i * 4 + 3]) continue;
          parts++; const todo = [i]; seen[i] = 1;
          while (todo.length) { const j = todo.pop(), x = j % w, y = Math.floor(j / w) % d, z = Math.floor(j / w / d); cells++;
            for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) { const X = x + a, Y = y + b, Z = z + e; if (X < 0 || Y < 0 || Z < 0 || X >= w || Y >= d || Z >= h) continue; const k = (Z * d + Y) * w + X; if (!seen[k] && c[k * 4 + 3]) { seen[k] = 1; todo.push(k); } } }
        }
        return { parts, cells };
      };
      // 用網頁自己的 physStep 加速算：每次算 1/30 秒（8 小步），和畫面上跑的是同一份程式
      window.fast = (sec, each) => { const s = $('slow').value; $('slow').value = '1'; for (let i = 0; i < Math.round(sec * 30); i++) { physStep(1 / 30); if (each && each(i) === false) break; } $('slow').value = s; };
      window.holds = (p, r) => { const q = PHYS.toLocal(r.body, p).map((v, k) => Math.floor(v / CELL + r.body.shape.com[k])), [x, y, z] = q; return x >= 0 && y >= 0 && z >= 0 && x < r.it.w && y < r.it.d && z < r.it.h && !!r.it.get(x, y, z); };
      // 身體有幾段的中心跑進東西裡面
      window.pierced = () => phys.girl.g.bodies.reduce((n, part) => n + phys.items.filter(r => holds(part.x, r)).length, 0);
      // 身體表面的取樣點最深陷進東西裡幾公分（往六個方向走到空格的最短距離）
      window.sunkIn = () => { let most = 0; for (const part of phys.girl.g.bodies) { const s = part.shape.samples; for (let i = 0; i < s.length; i += 3) { const p = PHYS.toWorld(part, [s[i], s[i + 1], s[i + 2]]); for (const r of phys.items) { if (!holds(p, r)) continue; let d = Infinity; for (let a = 0; a < 3; a++) for (const dir of [-1, 1]) { const q = [...p]; let k = 0; while (k < 60 && holds(q, r)) { q[a] += dir * CELL / 10; k++; } d = Math.min(d, k * CELL * 10); } most = Math.max(most, d); } } } return most; };`);

    // (1) 走 60 秒不跌倒（兩個起點各 60 秒：原本的起點和池塘旁邊）
    for (const [label, u] of [['原本的起點', 5.6], ['池塘旁邊', 1.2]]) {
      await t.js(`she.u=${u}; advance(0); $('walk').checked = true; $('phys').checked = true; $('phys').onchange(); $('slow').value = '0'; window.walkLog = { pieces: 0, pierced: 0, tilt: 1, ms: 0 };`);
      for (let n = 0; n < 6; n++) await t.js(`const a = performance.now(); fast(10, i => { if (i % 15) return; const g = phys.girl.g; walkLog.pieces = Math.max(walkLog.pieces, pieces().parts); walkLog.pierced = Math.max(walkLog.pierced, pierced()); walkLog.tilt = Math.min(walkLog.tilt, PHYS.math.mv(g.bodies[g.index.torso].R, [0, 0, 1])[2]); }); walkLog.ms += performance.now() - a;`);
      const r = await t.js(`const g = phys.girl.g; return { ...walkLog, mode: g.mode, falls: g.falls, travelled: g.travelled, moves: phys.girl.moves, clipped: phys.girl.clipped, time: phys.world.time }`);
      t.must(r.falls === 0 && r.mode === 'walk' && !r.moves.length && r.travelled > 24 && r.time > 59.9, `${label}出發走 60 秒不跌倒`, `走了 ${r.travelled.toFixed(1)} 公尺，跌 ${r.falls} 次，放回小路 ${r.moves.length} 次，軀幹最斜 ${(Math.acos(r.tilt) * 180 / Math.PI).toFixed(0)} 度，算這 60 秒花 ${(r.ms / 1000).toFixed(1)} 秒`);
      t.must(r.pieces === 1 && r.clipped === 0 && r.pierced === 0, `${label}：走路時身體連成一塊、沒有超出貼圖、沒有東西穿進身體`, r);
      if (u === 5.6) await t.shot('walk-60s.png');
      await t.js(`$('walk').checked = false; $('phys').checked = false; $('phys').onchange()`);
    }

    // (2) 走路中的畫面：四個不同的腳步、側面、背面（鏡頭跟著她）
    await t.js(`she.u = 1.3; advance(0); $('walk').checked = true; $('follow').checked = true; cam.follow = 1; cam.zoom = 1; cam.turn = -.3; cam.tilt = .66; parkLight(); $('slow').value = '1'; $('phys').checked = true; $('phys').onchange();`);
    await t.sleep(2500);
    const still = async name => { await t.js(`window.slowWas = $('slow').value; $('slow').value = '0'`); await t.shot(name); await t.js(`$('slow').value = slowWas`); };
    const feet = [];
    for (let k = 0; k < 4; k++) {
      await t.until(() => t.js(`const q = ((phys.girl.g.cpg.phase / (Math.PI / 2) % 4) + 4) % 4; if (Math.floor(q) === ${k} && q % 1 > .3 && q % 1 < .7) { $('slow').value = '0'; return true } return false`), '腳步 ' + k, 8000);
      await t.shot(`step-${k}.png`);
      feet.push(await t.js(`const g = phys.girl.g, h = g.heading; return ['lFoot', 'rFoot'].map(n => { const x = g.bodies[g.index[n]].x, p = g.bodies[g.index.pelvis].x; return +(((x[0] - p[0]) * h[0] + (x[1] - p[1]) * h[1]) / CELL).toFixed(1); })`));
      await t.js(`$('slow').value = '1'`);
    }
    t.must(Math.max(...feet.map(f => f[0] - f[1])) > 1.5 && Math.min(...feet.map(f => f[0] - f[1])) < -1.5, '走路時兩腳輪流在前（四張截圖的腳步不同）', '左腳、右腳在骨盆前面幾格：' + JSON.stringify(feet));
    for (const [name, turn] of [['side.png', Math.PI / 2], ['back.png', Math.PI], ['front.png', 0]]) {
      await t.js(`$('slow').value = '0'; const h = phys.girl.g.heading; cam.turn = Math.atan2(h[0], h[1]) + ${turn}; dirty = true`); await t.sleep(200); await t.shot(name); await t.js(`$('slow').value = '1'`);
    }
    // 晚上、手機寬度
    await t.js(`cam.turn = -.3; setNight(true)`); await still('night.png'); await t.js('setNight(false)');
    await t.panel(true); await t.size(390, 844); await t.sleep(800); await t.shot('phone.png'); await t.size(1440, 900); await t.panel(false); await t.sleep(600);
    const follow = await t.js(`const g = phys.girl.g, x = g.bodies[0].x; return { cam: [cam.x, cam.y], her: [x[0] / CELL, x[1] / CELL] }`);
    t.must(Math.hypot(follow.cam[0] - follow.her[0], follow.cam[1] - follow.her[1]) < 3, '鏡頭跟著女孩', `鏡頭看的點離骨盆 ${Math.hypot(follow.cam[0] - follow.her[0], follow.cam[1] - follow.her[1]).toFixed(1)} 格`);
    await t.js(`$('follow').checked = false; cam.follow = 0; cam.turn = .62; $('walk').checked = false`);
    // 按在她身上就是轉鏡頭
    await t.sleep(2000);
    const at = await t.js(`const g = phys.girl.g, T = g.bodies[g.index.torso].x.map(v => v / CELL); if (dirty) { dirty = false; draw(); } return screenOf(...T)`);
    const turn0 = await t.js('return cam.turn');
    await t.press('mouseMoved', ...at, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...at);
    const took = await t.js('return !!held'); await t.move(at, [at[0] - 90, at[1]], 200); await t.press('mouseReleased', at[0] - 90, at[1]);
    t.must(!took && Math.abs(await t.js('return cam.turn') - turn0 - .72) < .01, '按在女孩身上拖曳是轉鏡頭，不會拿起她');

    // (3) 不勾走路：站著
    const stood = await t.js(`const g = phys.girl.g, x0 = [...g.bodies[0].x], f0 = g.falls; fast(10); const x = g.bodies[0].x; return { mode: g.mode, falls: g.falls - f0, cm: Math.hypot(x[0] - x0[0], x[1] - x0[1]) * 100 }`);
    t.must(stood.mode === 'stand' && stood.falls === 0 && stood.cm < 10, '沒勾「女孩走路」時站著不動', `10 秒後 ${stood.mode}，挪了 ${stood.cm.toFixed(1)} 公分`);

    // (4) 用滑鼠丟木箱撞她：跌倒、躺、爬起、再走
    await t.js(`$('physReset').onclick(); $('slow').value = '1'`);
    const CELLS = await t.js('return {big: view.big, zoom: view.zoom, tilt: cam.tilt}'), px = CELLS.big * CELLS.zoom;
    let knocked = null, tries = 0;
    while (!knocked && tries < 3) {
      tries++;
      await t.js(`$('physReset').onclick(); girlPlace(3.6)`); await t.sleep(800);
      const aim = await t.js(`const g = phys.girl.g, a = g.bodies[g.index.torso].x.map(v => v / CELL), c = phys.items.find(r => r.it.name === '木箱').body.x.map(v => v / CELL); return { dx: a[0] - c[0], dy: a[1] - c[1], up: a[2] - c[2] }`);
      const far = Math.hypot(aim.dx, aim.dy), lift = aim.up + 2, off = lift * Math.tan(CELLS.tilt);
      await t.turnTo(-(Math.atan2(aim.dy, aim.dx) + Math.asin(Math.max(-1, Math.min(1, off / far)))));
      const p = await t.find('木箱'); if (!p) throw new Error('畫面上找不到木箱');
      await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p);
      let q = await t.move(p, [p[0], p[1] - lift / Math.cos(CELLS.tilt) * px], 500); await t.sleep(250);
      await t.js(`window.hitLog = { longest: 0, run: 0, most: 0, why: '' }; const g = phys.girl.g; const look = () => { const n = pierced(); hitLog.run = n ? hitLog.run + 1 : 0; hitLog.longest = Math.max(hitLog.longest, hitLog.run); hitLog.most = Math.max(hitLog.most, n); if (g.mode === 'fallen' && !hitLog.why) { hitLog.why = g.why; $('walk').checked = true; } if (!hitLog.stop) requestAnimationFrame(look); }; look()`);
      q = await t.move(q, [q[0] + (far - 8) * px, q[1]], 260); await t.press('mouseReleased', ...q);
      knocked = await t.until(() => t.js(`return hitLog.why`), '撞倒', 3000).catch(() => null);
      if (!knocked) await t.js('hitLog.stop = true');
    }
    t.must(knocked && knocked.startsWith('hit'), '用滑鼠丟木箱撞倒她', `丟了 ${tries} 次，原因 ${knocked}`);
    await still('hit.png');
    await t.js(`PHYS.reset(phys.items.find(r => r.it.name === '木箱').body)`); // 撞完把木箱放回去，才看得清楚她
    await t.sleep(1800); await t.js(`cam.turn = .62; cam.tilt = 1.15; cam.zoom = 1; $('follow').checked = true; cam.follow = 1; dirty = true`); await t.sleep(200); // 從高一點看，才不會被屋頂擋住
    const lying = await t.js(`const g = phys.girl.g; return { mode: g.mode, low: g.bodies[g.index.pelvis].x[2] - TOP * CELL - CELL, pieces: pieces().parts }`);
    await still('lying.png');
    t.must(lying.mode === 'fallen' && lying.low < .25 && lying.pieces === 1, '撞倒以後躺在地上', `${lying.mode}，骨盆離地 ${(lying.low * 100).toFixed(0)} 公分（站著 45）`);
    await t.until(() => t.js(`return phys.girl.g.mode === 'walk'`), '站起來走', 12000);
    const went = await t.js(`hitLog.stop = true; const g = phys.girl.g; window.from = g.travelled; return { ...hitLog, falls: g.falls, moves: phys.girl.moves.filter(m => m.why !== 'reset') }`);
    await t.sleep(4000);
    const walked = await t.js(`return { m: phys.girl.g.travelled - from, mode: phys.girl.g.mode, pieces: pieces().parts, clipped: phys.girl.clipped, moves: phys.girl.moves.filter(m => m.why !== 'reset') }`);
    t.must(walked.mode === 'walk' && walked.m > .8 && !walked.moves.length, '躺 3 秒、爬起來、接著走', `爬起後 4 秒走了 ${walked.m.toFixed(2)} 公尺，中間沒有被放回小路`);
    t.must(went.longest <= 6 && walked.pieces === 1 && walked.clipped === 0, '被撞的時候東西沒有穿過她（身體中心在物體裡最多連續 0.1 秒）', `最久 ${went.longest} 個畫面、最多 ${went.most} 段`);
    await t.js(`$('follow').checked = false; cam.follow = 0; cam.zoom = 1; cam.turn = .62; cam.tilt = .66; $('walk').checked = false; dirty = true`);

    // (5) 三樣東西從前、後、側面丟向她
    // 上傳的圖也丟一輪：直接做一張圖層放上去（和第 3 段一樣，不跑模型），大小用丟得出去的 12×8×16
    await t.js(`const w = 12, d = 8, h = 16, l = { w, d, h, cells: new Array(w * d * h).fill('#c4563f') }, spot = findSpot(l, spots(), SPOT); shown = { l, x: spot.x, y: spot.y }; setIsland(); upload(); dirty = true`);
    const throws = [];
    for (const name of ['木箱', '木桶', '石頭', '圖片']) for (const [dir, ax, ay] of [['前', 1, 0], ['後', -1, 0], ['側', 0, 1]]) throws.push(...await t.js(`
      const out = [], dir = '${dir}', ax = ${ax}, ay = ${ay}; $('slow').value = '0';
      for (const speed of [2, 4.5]) {
        $('physReset').onclick(); girlPlace(.3); fast(.5);
        const g = phys.girl.g, item = phys.items.find(r => r.it.name === '${name}'), c = item.body, T = g.bodies[g.index.torso], h = g.heading;
        const dx = h[0] * ax - h[1] * ay, dy = h[1] * ax + h[0] * ay;
        PHYS.wake(c); c.x[0] = T.x[0] + dx * .7; c.x[1] = T.x[1] + dy * .7; c.x[2] = T.x[2] + .05; PHYS.refresh(c); c.v.set([-dx * speed, -dy * speed, .6]); c.w.fill(0);
        let inside = 0, deep = 0, end = 0, split = 0; const falls = g.falls;
        $('slow').value = '1'; // 一次算一小步（1/240 秒），丟得再快也不會漏看
        for (let i = 0; i < 720; i++) { physStep(1 / 240); const n = pierced(); if (n) inside++; end = n; if (i % 2 === 0) deep = Math.max(deep, sunkIn()); if (i % 40 === 0) split = Math.max(split, pieces().parts - 1); }
        $('slow').value = '0';
        out.push({ name: '${name}', dir, speed, inside, deep, end, split, fell: g.falls > falls, nan: g.bodies.some(b => !b.x.every(Number.isFinite)), mass: +c.m.toFixed(1) });
      }
      return out;`));
    const worst = name => Math.max(...throws.filter(o => o.name === name).map(o => o.deep));
    t.must(throws.length === 24 && throws.every(o => o.inside === 0 && o.end === 0 && !o.nan), '24 次丟向她（四樣東西）：每 1/240 秒看一次，身體任何一段的中心都沒有進到物體裡', `中心在裡面的小步數 ${throws.reduce((n, o) => n + o.inside, 0)}，跌倒 ${throws.filter(o => o.fell).length} 次；身體表面最深陷入（公分）：${['木箱', '木桶', '石頭', '圖片'].map(n => n + ' ' + worst(n).toFixed(1)).join('、')}；上傳圖 ${throws.at(-1).mass} 公斤`);
    await t.js(`removePicture()`);
    t.must(throws.every(o => !o.split), '被撞翻的過程身體都連成一塊');

    // 近拍：在空的地方用固定速度撞她，從側面拍撞上的瞬間和爬到一半（時間停住再拍）
    await t.js(`$('physReset').onclick(); girlPlace(0); $('walk').checked = true; $('slow').value = '0'; window.run = sec => { $('slow').value = '1'; for (let i = 0; i < Math.round(sec * 240); i++) physStep(1 / 240); $('slow').value = '0'; dirty = true; }; run(.5);
      const g = phys.girl.g, c = phys.items.find(r => r.it.name === '木箱').body, T = g.bodies[g.index.torso], h = g.heading; $('follow').checked = true; cam.follow = 1; cam.zoom = 1.1; cam.tilt = .7; cam.turn = Math.atan2(h[0], h[1]) + 1.57;
      PHYS.wake(c); c.x[0] = T.x[0] + h[0] * .7; c.x[1] = T.x[1] + h[1] * .7; c.x[2] = T.x[2] + .05; PHYS.refresh(c); c.v.set([-h[0] * 4, -h[1] * 4, .6]); c.w.fill(0); run(.14);`);
    await t.shot('hit-close.png');
    const up = await t.js(`run(.5); PHYS.reset(phys.items.find(r => r.it.name === '木箱').body); const g = phys.girl.g, low = () => g.bodies[g.index.pelvis].x[2] - TOP * CELL - CELL; let n = 0; while (n++ < 240 && !(g.mode === 'rise' && low() > .22)) run(.05); return { mode: g.mode, low: low() }`);
    await t.shot('rising.png');
    t.must(up.mode === 'rise' && up.low > .2 && up.low < .35, '爬到一半的時候骨盆在站立高度的一半左右', `${up.mode}，骨盆離地 ${(up.low * 100).toFixed(0)} 公分`);
    // 拉開圖層：她的圖層和別的東西分在同樣的高度段
    const layers = await t.js(`$('physReset').onclick(); girlPlace(5.6); $('gap').value = '0.5'; let whole = true, parts = 1; for (let i = 0; i < 60; i++) { run(1 / 30); whole = whole && Number.isInteger(phys.girl.base); parts = Math.max(parts, pieces().parts); } return { whole, parts, base: phys.girl.base, mode: phys.girl.g.mode }`);
    await t.shot('gap.png');
    t.must(layers.whole && layers.parts === 1 && layers.mode === 'walk', '拉開圖層時走路：她的圖層高度一直是整數', layers);
    await t.js(`$('gap').value = '0'; $('follow').checked = false; cam.follow = 0; cam.zoom = 1; cam.turn = .62; cam.tilt = .66; $('walk').checked = false; $('slow').value = '1'; dirty = true`);

    // (6) 恢復：掉進池塘、掉出島外、被擋住
    const pond = await t.js(`$('walk').checked = true; $('physReset').onclick(); const g = phys.girl.g, dx = 60.5 * CELL - g.bodies[0].x[0], dy = 85 * CELL - g.bodies[0].x[1];
      for (const b of g.bodies) { b.x[0] += dx; b.x[1] += dy; PHYS.refresh(b); } const n = phys.girl.moves.length; fast(20); const h = phys.girl.g.bodies[0].x;
      return { moves: phys.girl.moves.slice(n).map(m => m.why), mode: phys.girl.g.mode, inPond: inPond(h[0] / CELL - .5, h[1] / CELL - .5) }`);
    t.must(pond.moves.includes('pond') && !pond.inPond && pond.mode === 'walk', '掉進池塘會回到小路接著走', pond);
    const fell = await t.js(`$('physReset').onclick(); const g = phys.girl.g, start = [...g.bodies[0].x]; for (const b of g.bodies) { b.x[0] += 8; PHYS.refresh(b); } let lowest = 9, inside = 0; const n = phys.girl.moves.length; fast(3, () => { lowest = Math.min(lowest, phys.girl.g.bodies[0].x[2]); inside = Math.max(inside, pierced()); }); const h = phys.girl.g.bodies[0].x;
      return { mode: phys.girl.g.mode, why: phys.girl.moves.slice(n).map(m => m.why), inside, lowest, x: h[0] / CELL, y: h[1] / CELL, z: h[2], back: Math.hypot(h[0] - start[0], h[1] - start[1]) }`);
    t.must(fell.mode === 'walk' && fell.why.includes('fell') && !fell.inside && fell.x < 124 && fell.z > .6 && fell.back < 2, '掉出島外會放回原位接著走', fell);
    const rock = await t.js(`$('physReset').onclick(); girlPlace(.3); const g = phys.girl.g, r = phys.items.find(r => r.it.name === '石頭').body, P = { x: LOOP.x, y: LOOP.y };
      const u = g.u + .5; PHYS.wake(r); r.x[0] = (LOOP.x + Math.cos(u) * LOOP.rx) * CELL; r.x[1] = (LOOP.y + Math.sin(u) * LOOP.ry) * CELL; r.x[2] = (TOP + 4) * CELL; PHYS.refresh(r);
      const n = phys.girl.moves.length, f = g.falls; let last = g.u, turned = 0, longest = 0;
      fast(30, () => { longest = Math.max(longest, phys.world.time - phys.girl.since); }); const now = phys.girl.g;
      return { falls: g.falls - f, moves: phys.girl.moves.slice(n).map(m => m.why), passed: now.u > u + .1, u: now.u, at: u, mode: now.mode, longest }`);
    t.must(rock.passed && rock.longest <= 15.1, '小路上擋一顆石頭：最多絆 15 秒就能往前（不繞路，絆倒或放回小路）', `跌 ${rock.falls} 次，放回小路 ${JSON.stringify(rock.moves)}，最久 ${rock.longest.toFixed(1)} 秒沒前進`);

    // (7) 重力、慢動作、重新擺好
    for (const [name, label] of [['moon', '月球'], ['jupiter', '木星']]) {
      const r = await t.js(`$('grav').value = '${name}'; $('grav').onchange(); $('physReset').onclick(); const g = phys.girl.g, n = phys.girl.moves.length, f = g.falls; let most = 0, nan = false; const t0 = g.travelled;
        fast(30, () => { for (const b of phys.girl.g.bodies) { most = Math.max(most, Math.hypot(...b.v)); if (!b.x.every(Number.isFinite)) nan = true; } });
        return { falls: phys.girl.g.falls - f, moves: phys.girl.moves.slice(n).map(m => m.why), travelled: phys.girl.g.travelled, mode: phys.girl.g.mode, most, nan }`);
      t.must(!r.nan && r.most < 6, `${label}重力走 30 秒：沒有爆衝、沒有 NaN`, `走 ${r.travelled.toFixed(1)} 公尺，跌 ${r.falls} 次，放回小路 ${JSON.stringify(r.moves)}，最快 ${r.most.toFixed(2)} 公尺/秒，最後 ${r.mode}`);
    }
    await t.js(`$('grav').value = 'earth'; $('grav').onchange(); $('physReset').onclick(); $('slow').value = '0.2'`);
    const rate = await t.js(`await new Promise(r => requestAnimationFrame(r)); const a = phys.world.time, s = performance.now(); await new Promise(r => setTimeout(r, 1000)); return (phys.world.time - a) / ((performance.now() - s) / 1000)`);
    t.must(Math.abs(rate / .2 - 1) < .25, '慢動作時她一起變慢', `物理時間是真實時間的 ${rate.toFixed(2)} 倍`);
    await t.js(`$('slow').value = '1'`);

    // (8) 移除女孩、換掉女孩的圖
    const hide = () => t.js(`$('swapBox').open = true; $('kind').value = kinds.indexOf(girl); $('kind').onchange(); $('hide').click()`);
    await hide(); await t.sleep(500);
    t.must(await t.js('return gone.has(girl) && !phys.girl && phys.world.girls.length === 0 && phys.items.length === 4'), '移除女孩：她和她的身體都拿掉，物體照常');
    await hide(); await t.sleep(500);
    t.must(await t.js('return !!phys.girl && phys.world.girls.length === 1'), '放回女孩：又是剛體');
    const swapped1 = await t.js(`const l = original(girl); swapped.set(girl, l); rebuild(girl); controls(); $('walk').checked = true; const u = she.u; await new Promise(r => setTimeout(r, 700)); return { phys: !!phys.girl, bodies: phys.world.girls.length, walked: she.u - u }`);
    t.must(!swapped1.phys && swapped1.bodies === 0 && swapped1.walked > .05, '換了女孩的圖：照原本的方法走路，不參與物理', swapped1);
    await t.js(`swapped.delete(girl); rebuild(girl); controls(); $('walk').checked = false`); await t.sleep(500);
    t.must(await t.js('return !!phys.girl && phys.world.girls.length === 1'), '換回原本的女孩：又是剛體');

    // (9) 顯示卡重置
    await t.js(`$('physReset').onclick(); parkLight()`); await t.sleep(1500); await t.js(`$('slow').value = '0'`);
    const a = await t.shot('before-lost.png');
    await t.js(`const x = gl.getExtension('WEBGL_lose_context'); x.loseContext(); await new Promise(r => setTimeout(r, 300)); x.restoreContext(); await new Promise(r => setTimeout(r, 800))`);
    const b = await t.shot('after-lost.png'), d = t.compare(a, b);
    t.must(d.n === 0, '顯示卡重置後畫面相同（含女孩）', d);
    await t.js(`$('slow').value = '1'; $('phys').checked = false; $('phys').onchange()`);

    // (10) 開一次（走過、撞倒過）再關：和打開前逐點相同；並排比較原本的走路圖
    await t.open(t.PAGE); await t.panel(false); await t.js(`$('follow').checked = true; cam.follow = 1; cam.turn = -.3; she.u = 1.3; advance(0); parkLight()`); await t.sleep(800);
    const before = await t.shot('side-by-side-old.png');
    await t.js(`$('phys').checked = true; $('phys').onchange()`); await t.sleep(1500); await t.shot('side-by-side-new.png');
    await t.js(`const g = phys.girl.g, c = phys.items.find(r => r.it.name === '木箱').body, T = g.bodies[g.index.torso].x; PHYS.wake(c); c.x[0] = T[0] - .7; c.x[1] = T[1]; c.x[2] = T[2]; PHYS.refresh(c); c.v.set([4, 0, .5])`); await t.sleep(1500);
    const down = await t.js('return phys.girl.g.falls');
    await t.js(`$('phys').checked = false; $('phys').onchange()`); await t.sleep(500);
    const closed = await t.shot('closed.png'), diff = t.compare(before, closed), arrays = await t.js('return {...islandDiff(), girl: girlDiff(), phys: !!phys}');
    t.must(down > 0 && !arrays.color && !arrays.normal && !arrays.info && !arrays.girl && !arrays.phys && diff.n === 0, '撞倒她以後關掉物理：islandDiff、girlDiff 為 0，畫面和打開前逐點相同', { 跌倒: down, ...arrays, 不同的點: diff.n });
    t.noErrors('女孩');
  },

  /* 6. 公式卡和箭頭：畫面上的字自己解析、自己重算，再和引擎同一時刻的記錄比 */
  async card(t) {
    await t.open(t.PAGE); await t.physics(true);
    await t.js(`$('physBox').scrollIntoView({ block: 'nearest' });
      window.run = sec => { $('slow').value = '1'; for (let i = 0; i < Math.round(sec * 240); i++) physStep(1 / 240); $('slow').value = '0'; dirty = true; };
      window.lines = () => [...document.querySelectorAll('#cardBody .calc')].map(p => ({ k: p.dataset.k, text: p.textContent, off: p.closest('section').classList.contains('off') }));
      // 測試自己從引擎的記錄取一份（不讀卡片用的任何變數）
      window.truth = name => { const r = itemOf(name), b = r.body, g = Math.hypot(...phys.world.g), R = b.R, Ib = b.Ib;
        const I = [0, 1, 2].map(i => [0, 1, 2].map(j => [0, 1, 2].reduce((s, k) => s + [0, 1, 2].reduce((u, l) => u + R[i * 3 + k] * Ib[k * 3 + l] * R[j * 3 + l], 0), 0)));
        return { m: b.m, g, v: [...b.v], w: [...b.w], a: [...b.a], alpha: [...b.alpha], x: [...b.x], I, asleep: b.asleep,
          forces: b.forces.map(f => ({ name: f.name, F: [...f.F], at: [...f.at], other: PHYS.GIRL.parts.some(p => p.name === f.vars.other) ? '女孩' : f.vars.other, sliding: f.vars.sliding, mu: f.vars.mu })),
          torques: b.torques.map(x => [...x.T]), hit: b.hit && { speed: b.hit.speedBefore, before: [...b.hit.vBefore], after: [...b.hit.vAfter], m: b.hit.m, other: b.hit.other } }; };
      window.herPoint = () => { if (dirty) { dirty = false; draw(); }
        for (let y = 0; y < canvas.height; y += 2) for (let x = 0; x < canvas.width; x += 2) {
          if (![[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => { const p = placeAt(x + a, y + b); return p && p[3] === 200; })) continue;
          const at = [(x + .5) * view.big, (y + .5) * view.big]; if (document.elementFromPoint(...at) === canvas) return at; }
        return null; };`);
    const size = v => Math.hypot(...v), open = () => t.js(`return !$('card').hidden`), title = () => t.js(`return $('card').hidden ? '' : $('cardName').textContent`);
    const tap = async p => { await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p); await t.press('mouseReleased', ...p); await t.sleep(350); };
    const tapItem = async name => { const p = await t.find(name); if (!p) throw new Error('畫面上找不到看得到的' + name); await tap(p); };
    const esc = async () => { for (const type of ['keyDown', 'keyUp']) await t.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await t.sleep(100); };
    const fresh = () => t.sleep(450); // 卡片一秒更新約 5 次

    /* 解析畫面上的式子：冒號後面的部分，拿掉單位，用 = 和 ≤ 切開，每一段都是數字運算 */
    const UNITS = ['公斤·公尺/秒', '公斤·公尺²', '公斤/立方公尺', '牛頓·公尺', '公尺/秒²', '公尺/秒', '弧度/秒²', '弧度/秒', '度/秒', '立方公尺', '平方公尺', '公斤', '牛頓', '焦耳', '公尺', '公分', '秒', '度'];
    const read = text => {
      let s = text.slice(text.lastIndexOf('：') + 1).replace(/（[^（）]*）/g, '');
      for (const u of UNITS) s = s.split(u).join('');
      s = s.replaceAll('²', '**2').replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-');
      const parts = s.split(/([=≤])/), values = [], ops = [];
      let less = false, bad = /NaN|Infinity|undefined|null|\[object/.test(text); // 兩個數字之間只要出現過 ≤（中間可能隔著只有文字的段落），就按 ≤ 比
      for (let i = 0; i < parts.length; i += 2) {
        const p = parts[i].trim();
        if (parts[i - 1] === '≤') less = true;
        if (/^[0-9 .+\-*\/()]+$/.test(p)) { const v = Function('return (' + p + ')')(); bad ||= !Number.isFinite(v); values.push(v); ops.push(less ? '≤' : '='); less = false; }
        else if (i && /^[0-9.\-(]/.test(p)) bad = true; // 等號後面是數字開頭卻算不出來（多半是認不得的單位或寫壞的式子）
      }
      const last = (parts.at(-1).match(/-?[0-9]+(\.[0-9]+)?/) || [''])[0];
      return { values, ops, bad, decimals: (last.split('.')[1] || '').length };
    };
    const equations = list => { // 每一條式子兩邊相符（容許四捨五入：2% 或最後一位的 1.5 倍）
      let n = 0; const wrong = [];
      for (const l of list) {
        const { values, ops, decimals, bad } = read(l.text);
        if (bad) { wrong.push(l.text); continue; }
        if (values.length < 2) continue;
        n++;
        const goal = values.at(-1), tol = Math.max(.02 * Math.abs(goal), 1.5 * 10 ** -decimals);
        values.slice(0, -1).forEach((v, i) => { const le = ops[i + 1] === '≤'; if (le ? v > goal + tol : Math.abs(v - goal) > tol) wrong.push(l.text); });
      }
      return { n, wrong };
    };
    const last = (list, k, i = 0) => { const l = list.filter(x => x.k === k)[i]; if (!l) return undefined; const r = read(l.text); return r.bad ? NaN : r.values.at(-1); };
    const near = (shown, real, what, out, rel = .02, abs = .15) => { if (!Number.isFinite(shown) || !Number.isFinite(real) || Math.abs(shown - real) > Math.max(rel * Math.abs(real), abs)) out.push(`${what} 畫面 ${shown} 引擎 ${real}`); };
    // 解析器自己的檢查：壞掉的式子一定要被抓到
    const junk = ['重力：30 公斤 × 9.81 公尺/秒² = NaN 牛頓', '重力：1 ÷ 0 = 5 牛頓', '重力：30 公斤 × 9.81 公尺/秒² = 294 磅', '速度：Infinity 公尺/秒'];
    const slipped = junk.filter(text => !equations([{ text }]).wrong.length);
    t.must(!slipped.length, '壞掉的式子（NaN、除以 0、認不得的單位）會被判錯', slipped);
    const report = {};
    const checkItem = async (name, state, turning) => {
      await fresh();
      const list = await t.js('return lines()'), e = await t.js(`return truth('${name}')`), out = [];
      const of = n => e.forces.filter(f => f.name === n), sum = [0, 1, 2].map(k => e.forces.reduce((s, f) => s + f.F[k], 0)), weight = e.m * e.g;
      near(last(list, 'mass'), e.m, '質量', out); near(last(list, 'speed'), size(e.v), '速度', out, .02, .006); near(last(list, 'gravity'), weight, '重力', out, .01, .6);
      near(last(list, 'sumUp'), sum[2], '上下合力', out, .02, .3); near(last(list, 'maUp'), e.m * e.a[2], '上下 m×a', out, .02, .3);
      near(last(list, 'sumSide'), Math.hypot(sum[0], sum[1]), '水平合力', out, .02, .3); near(last(list, 'maSide'), e.m * Math.hypot(e.a[0], e.a[1]), '水平 m×a', out, .02, .3);
      // 同一樣東西（例如女孩的好幾段身體）的力加成一支再比
      const merged = n => [...new Set(of(n).map(f => f.other))].map(o => size([0, 1, 2].map(k => of(n).filter(f => f.other === o).reduce((s, f) => s + f.F[k], 0))));
      merged('正向力').forEach((v, i) => near(last(list, 'N', i), v, '正向力', out, .01, .6));
      merged('摩擦力').forEach((v, i) => { const l = list.filter(x => x.k === 'friction')[i]; near(l && read(l.text).values[0], v, '摩擦力', out, .01, .6); });
      for (const [k, n] of [['buoyancy', '浮力'], ['water', '水的阻力'], ['hand', '手的拉力']]) if (of(n)[0]) near(last(list, k), size(of(n)[0].F), n, out, .02, .6);
      if (of('手的拉力')[0]) near(last(list, 'handUp'), of('手的拉力')[0].F[2], '手向上的力', out, .02, .6);
      if (of('空氣阻力')[0] && size(of('空氣阻力')[0].F) >= .01) near(last(list, 'air'), size(of('空氣阻力')[0].F), '空氣阻力', out, .03, .002);
      if (e.hit) { near(last(list, 'pBefore'), e.hit.m * size(e.hit.before), '撞前動量', out, .02, .1); near(last(list, 'pAfter'), e.hit.m * size(e.hit.after), '撞後動量', out, .02, .1); near(last(list, 'hitSpeed'), e.hit.speed, '撞上去的速度', out, .02, .006); }
      const rate = size(e.alpha), n = rate > 1e-9 ? e.alpha.map(x => x / rate) : [0, 0, 1];
      if (turning) t.must(size(e.alpha) > 1e-3 && list.some(l => l.k === 'torque') && list.some(l => l.k === 'torqueNoted'), `${state}：正在轉，卡片有列力矩`, `角加速度 ${size(e.alpha).toFixed(3)} 弧度/秒²`);
      if (list.some(l => l.k === 'torque')) {
        const In = [0, 1, 2].reduce((s, i) => s + n[i] * [0, 1, 2].reduce((u, j) => u + e.I[i][j] * n[j], 0), 0);
        near(last(list, 'torque'), In * rate, '力矩 I×α', out, .02, .02); near(last(list, 'torqueNoted'), [0, 1, 2].reduce((s, k) => s + n[k] * e.torques.reduce((u, T) => u + T[k], 0), 0), '記到的力矩', out, .02, .02);
      }
      const eq = equations(list);
      t.must(eq.n >= 6 && !eq.wrong.length, `${state}：卡片上 ${eq.n} 條式子兩邊相符`, eq.wrong.slice(0, 3));
      t.must(!out.length, `${state}：畫面上的數字和引擎同一時刻的記錄相符`, out.slice(0, 4));
      // 各力相加 = m×a：拿卡片上的兩個結果比，容許 2%（以 m×a 和重量裡比較大的那個為底，靜止時 m×a 是 0）
      const up = last(list, 'sumUp'), mup = last(list, 'maUp'), side = last(list, 'sumSide'), mside = last(list, 'maSide');
      const off = Math.max(Math.abs(up - mup) / Math.max(Math.abs(mup), weight), Math.abs(side - mside) / Math.max(Math.abs(mside), weight));
      t.must(off <= .02, `${state}：卡片上各力相加 = m×a（2% 以內）`, `上下 ${up} 對 ${mup}，水平 ${side} 對 ${mside} 牛頓`);
      report[state] = list;
      return { list, e };
    };

    /* (1) 靜止：用滑鼠點睡著的木箱、石頭 */
    await t.js(`run(.1)`);
    await tapItem('木箱');
    t.must(await title() === '木箱', '用滑鼠點一下木箱：打開木箱的公式卡', await title());
    await t.js(`run(3)`);
    let r = await checkItem('木箱', '靜止的木箱');
    t.must(r.e.asleep && await t.js(`return $('cardBody').textContent.includes('睡著了')`), '查的時候木箱真的睡著了，卡片也寫睡著了', { asleep: r.e.asleep });
    t.must(r.e.forces.some(f => f.name === '重力') && r.e.forces.some(f => f.name === '正向力') && last(r.list, 'gravity') > 0 && last(r.list, 'N') > 0, '睡著的東西照樣列出重力和正向力');
    t.must(await t.js(`return !!document.querySelector('#cardBody section.off') && $('cardBody').textContent.includes('還沒撞到東西')`), '沒作用的項目變淡；沒撞過寫「還沒撞到東西」');
    t.must(await t.js(`return atHome(itemOf('木箱'))`), '點一下不會把東西移走');
    await t.shot('card-crate.png');
    t.write('card-crate.txt', await t.js(`return $('card').innerText`));
    await esc(); t.must(!await open(), '按 Esc 關掉卡片');
    // 時間停住的同一瞬間：關著拍一張，打開再關掉拍一張
    const away = async name => { await t.press('mouseMoved', 700, 60, { button: 'none', buttons: 0 }); await t.js(`document.activeElement.blur()`); await t.sleep(300); return t.shot(name); }; // 按過鍵盤後畫布有焦點框
    const home = await away('before-card.png');
    await tapItem('木箱'); await esc();
    const closed = await away('after-card.png');
    t.must(t.compare(home, closed).n === 0, '開卡片再關掉，畫面和沒開過逐點相同', t.compare(home, closed));
    await tapItem('石頭');
    t.must(await title() === '石頭', '點石頭：打開石頭的公式卡');
    await t.js(`run(3)`); r = await checkItem('石頭', '靜止的石頭');
    t.must(r.e.asleep && r.e.forces.some(f => f.name === '重力') && r.e.forces.some(f => f.name === '正向力') && await t.js(`return $('cardBody').textContent.includes('睡著了')`), '石頭睡著了，照樣列出重力和正向力', { asleep: r.e.asleep });
    await t.shot('card-rock.png');
    await t.click('cardClose'); await t.sleep(100); t.must(!await open(), '按「關閉」關掉卡片');

    /* (2) 浮在水上 */
    await t.js(`const b = itemOf('木箱').body; PHYS.wake(b); b.x[0] = (POND.x + .5) * CELL; b.x[1] = (POND.y + .5) * CELL; b.x[2] = TOP * CELL + .3; PHYS.refresh(b); b.w.set([.6, .4, .2]); run(1.2);`);
    await t.sleep(200); await tapItem('木箱');
    await t.js(`run(1 / 30)`);
    r = await checkItem('木箱', '浮在水上的木箱', true);
    t.must(last(r.list, 'buoyancy') > 50 && r.list.some(l => l.k === 'water'), '浮水時有浮力和水的阻力', `浮力 ${last(r.list, 'buoyancy')} 牛頓`);
    await t.shot('card-float.png');

    /* (3) 箭頭：方向和長度對得上資料；關掉勾選畫面相同 */
    await t.press('mouseMoved', 700, 60, { button: 'none', buttons: 0 }); await t.sleep(300);
    const plain = await t.shot('arrows-off-1.png');
    const arrows = async state => {
      const e = await t.js(`return truth('木箱')`);
      const drawn = await t.js(`return [...document.querySelectorAll('#arrowLayer g')].map(g => { const l = g.querySelector('line.shaft'); return { name: g.dataset.name, cut: !!g.dataset.cut, p: [+l.getAttribute('x1'), +l.getAttribute('y1')], q: [+l.getAttribute('x2'), +l.getAttribute('y2')], text: g.querySelector('text').textContent }; })`);
      const names = [...new Set(e.forces.map(f => f.name))], weight = e.m * e.g, out = []; let expected = 0;
      for (const name of names) {
        const same = e.forces.filter(f => f.name === name), w = same.reduce((s, f) => s + size(f.F), 0);
        if (!w) continue;
        const F = [0, 1, 2].map(k => same.reduce((s, f) => s + f.F[k], 0)), at = [0, 1, 2].map(k => same.reduce((s, f) => s + f.at[k] * size(f.F), 0) / w), n = size(F);
        const long = Math.min(n / weight * 16, 32) * .05, tip = at.map((v, k) => v + F[k] / (n || 1) * long);
        const [p, q] = await t.js(`return [screenOf(...${JSON.stringify(at)}.map(v => v / CELL)), screenOf(...${JSON.stringify(tip)}.map(v => v / CELL))]`);
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 8.5) continue;
        expected++;
        const a = drawn.find(d => d.name === name);
        if (!a) out.push('少了 ' + name);
        else if (Math.hypot(a.p[0] - p[0], a.p[1] - p[1]) > 1 || Math.hypot(a.q[0] - q[0], a.q[1] - q[1]) > 1) out.push(`${name} 位置差 ${a.p} ${p} ${a.q} ${q}`);
        else if (a.cut !== (n / weight > 2) || !a.text.startsWith(name)) out.push(name + ' 標示不對：' + a.text);
      }
      t.must(expected >= 2 && !out.length && drawn.length >= expected, `${state}：箭頭的起點、方向、長度和引擎的力相符（${expected} 支）`, out.length ? out : drawn.map(d => d.text).join('、'));
    };
    await t.click('arrows'); await t.sleep(300); await arrows('浮水');
    await t.shot('arrows-float.png');
    await t.click('arrows'); await t.sleep(200);
    await t.press('mouseMoved', 700, 60, { button: 'none', buttons: 0 }); await t.sleep(300);
    const again = await t.shot('arrows-off-2.png');
    t.must(t.compare(plain, again).n === 0 && await t.js(`return !document.querySelector('#arrowLayer').childElementCount`), '關掉「顯示力的箭頭」，畫面和沒開過箭頭逐點相同', t.compare(plain, again));

    /* (4) 被拖著：先點開卡片，再按住拖（卡片跟著同一個東西） */
    await t.click('physReset'); await t.sleep(200); await t.js(`run(.5)`);
    await tapItem('木箱'); await t.click('arrows');
    const from = await t.find('木箱');
    await t.press('mouseMoved', ...from, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...from);
    const to = await t.move(from, [from[0] + 50, from[1] - 90], 300);
    await t.js(`run(.12)`);
    r = await checkItem('木箱', '被拖著的木箱');
    t.must(r.e.forces.some(f => f.name === '手的拉力') && size(r.e.a) > .5, '拖著的時候有手的拉力，而且正在加速', `加速度 ${size(r.e.a).toFixed(2)} 公尺/秒²`);
    await arrows('拖著'); await t.shot('arrows-drag.png');
    await t.press('mouseReleased', ...to); await t.sleep(100);
    t.must(await title() === '木箱', '拖過以後卡片還是同一個東西');

    /* (5) 滑動中：丟在草地上滑 */
    const slide = async () => t.js(`$('physReset').onclick(); const b = itemOf('木箱').body; PHYS.wake(b); b.x[0] = 62 * CELL; b.x[1] = 99 * CELL; b.x[2] = (TOP + 1) * CELL + .25; b.q = [1, 0, 0, 0]; PHYS.refresh(b); run(.3); b.v.set([1.6, 0, 0]); run(.08);`);
    await slide();
    r = await checkItem('木箱', '滑動中的木箱');
    t.must(size(r.e.v) > .4 && r.e.forces.some(f => f.name === '摩擦力' && size(f.F) > 20 && f.sliding), '在草地上滑：有摩擦力而且標成在滑', `速度 ${size(r.e.v).toFixed(2)}，${r.list.filter(l => l.k === 'friction').map(l => l.text).join(' ')}`);
    await arrows('滑動');
    // 轉得極慢（小到左邊寫成 0）時，換算成度的那一邊也要對得上
    await t.js(`itemOf('木箱').body.w.set([3e-5, 0, 0])`); await fresh();
    const slow = equations((await t.js('return lines()')).filter(l => l.k === 'spin'));
    t.must(slow.n === 1 && !slow.wrong.length, '轉得極慢時，角速度那條式子兩邊仍然相符', slow.wrong);

    /* (6) 剛撞完：從高處掉下來，落地的那一刻停住 */
    await t.js(`$('physReset').onclick(); const b = itemOf('木箱').body; PHYS.wake(b); b.x[0] = 62 * CELL; b.x[1] = 99 * CELL; b.x[2] = (TOP + 1) * CELL + 1.1; b.q = [.96, .2, .15, .05]; const l = Math.hypot(...b.q); b.q = b.q.map(v => v / l); PHYS.refresh(b); b.hit = null;
      for (let i = 0; i < 600 && !b.hit; i++) run(1 / 240);`);
    r = await checkItem('木箱', '剛撞完的木箱', true);
    t.must(!!r.e.hit && last(r.list, 'hitSpeed') > 1 && r.list.some(l => l.k === 'dp'), '碰撞列出最近一次的撞上速度、撞前撞後和動量', r.list.filter(l => /^p|dp|hitSpeed|^e$/.test(l.k)).map(l => l.text).join('；'));
    await arrows('撞擊');
    t.must(await t.js(`const p = $('panel').getBoundingClientRect(), c = $('card').getBoundingClientRect(); return [...document.querySelectorAll('#arrowLayer text')].every(e => { const r = e.getBoundingClientRect(); return [p, c].every(q => !(r.left < q.right - 1 && r.right > q.left + 1 && r.top < q.bottom - 1 && r.bottom > q.top + 1)); })`), '很長的箭頭：文字沒有躲在面板或卡片底下');
    t.must(await t.js(`return !!document.querySelector('#arrowLayer g[data-cut]')`), '撞擊時超過兩倍重量的箭頭截短並標示', await t.js(`return [...document.querySelectorAll('#arrowLayer text')].map(e => e.textContent)`));
    await t.shot('arrows-hit.png');

    /* 撞過以後按「重新擺好」：原來那裡記的力和碰撞不能留在卡片上 */
    await t.click('physReset'); await t.sleep(300); await t.js(`run(.05)`); await fresh();
    const again2 = await t.js('return lines()'), now2 = await t.js(`return truth('木箱')`);
    t.must(now2.forces.every(f => !['正向力', '摩擦力'].includes(f.name) || f.other === '固定場景') && !now2.hit && !again2.some(l => l.k === 'dp') && Math.abs(last(again2, 'N') - now2.m * now2.g) < 3 && !await t.js(`return !!document.querySelector('#arrowLayer g[data-cut]')`),
      '重新擺好以後：卡片和箭頭是原位的力，上一次的撞擊清掉', [now2.forces.map(f => f.name + (f.other || '')), now2.hit, again2.some(l => l.k === 'dp'), last(again2, 'N'), await t.js(`return [...document.querySelectorAll('#arrowLayer text')].map(e => e.textContent)`)]);
    const boxes = await t.js(`const p = $('panel').getBoundingClientRect(), c = $('card').getBoundingClientRect(); return [...document.querySelectorAll('#arrowLayer text')].filter(e => { const r = e.getBoundingClientRect(); return [p, c].some(q => r.left < q.right - 1 && r.right > q.left + 1 && r.top < q.bottom - 1 && r.bottom > q.top + 1); }).map(e => e.textContent)`);
    t.must(!boxes.length, '箭頭的字沒有躲在面板或卡片底下', boxes);

    /* (7) 換重力：睡著的東西的卡片也換成新的數字 */
    await t.click('physReset'); await t.sleep(200); await t.js(`run(3)`);
    t.must(await title() === '木箱' && (await t.js(`return truth('木箱')`)).asleep, '換重力之前：開著木箱的卡片，木箱睡著了');
    await t.js(`$('grav').value = 'moon'; $('grav').onchange(); $('slow').value = '1'`); await t.sleep(700); await t.js(`$('slow').value = '0'`);
    await fresh();
    const moon = await checkItem('木箱', '換成月球重力的木箱');
    const g2 = moon.list.find(l => l.k === 'gravity').text;
    t.must(g2.includes('1.62') && Math.abs(last(moon.list, 'N') - moon.e.m * 1.62) < .6, '換成月球：卡片的重力和正向力跟著換', [g2, last(moon.list, 'N'), moon.e.m * 1.62]);
    await t.js(`$('grav').value = 'earth'; $('grav').onchange(); $('physReset').onclick()`);

    /* (8) 什麼時候要關掉、拖曳不算點 */
    await esc();
    const turn = () => t.js('return cam.turn');
    let was = await turn(); await t.press('mousePressed', 560, 120); await t.move([560, 120], [650, 125], 200); await t.press('mouseReleased', 650, 125); await t.sleep(200);
    t.must(!await open() && await turn() !== was, '在空的地方拖曳是轉鏡頭，不開卡片');
    await t.js(`cam.turn = .62; dirty = true; run(.2)`); await t.sleep(300);
    let her = await t.js('return herPoint()'); was = await turn();
    await t.press('mouseMoved', ...her, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...her); await t.move(her, [her[0] + 70, her[1]], 200); await t.press('mouseReleased', her[0] + 70, her[1]); await t.sleep(200);
    t.must(!await open() && await turn() !== was, '按在女孩身上拖曳是轉鏡頭，不開卡片');
    await t.js(`cam.turn = .62; dirty = true`); await t.sleep(200);
    const q = await t.find('木箱'); await t.press('mouseMoved', ...q, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...q); await t.move(q, [q[0] + 40, q[1] - 40], 300); await t.press('mouseReleased', q[0] + 40, q[1] - 40); await t.sleep(200);
    t.must(!await open(), '拖東西（丟出去）不開卡片');
    await t.click('physReset'); await t.js('run(.2)'); await t.sleep(200);
    const pick = name => t.js(`$('swapBox').open = true; $('kind').value = kinds.findIndex(k => NAMES.get(k) === '${name}'); $('kind').onchange()`);
    await tapItem('木箱'); await pick('木箱'); await t.click('hide'); await t.sleep(300);
    t.must(!await open(), '選中的東西被移除：卡片關掉');
    await t.click('hide'); await t.sleep(300);
    await tapItem('石頭');
    await t.js(`const k = kinds.find(k => NAMES.get(k) === '石頭'); swapped.set(k, original(k)); rebuild(k)`); await t.sleep(300);
    t.must(!await open(), '選中的東西換了圖：卡片關掉');
    await t.js(`const k = kinds.find(k => NAMES.get(k) === '石頭'); swapped.delete(k); rebuild(k); $('swapBox').open = false; fit()`); await t.sleep(200);

    /* (9) 女孩：站著 */
    await t.js(`run(.5)`); await t.sleep(200);
    her = await t.js('return herPoint()'); was = await turn(); await tap(her);
    t.must(await title() === '女孩' && await turn() === was, '點一下女孩：打開她的卡片，鏡頭不動');
    const herTruth = () => t.js(`const g = phys.girl.g, out = { m: 0, g: Math.hypot(...phys.world.g), ground: 0, assist: 0, az: 0, mode: g.mode, why: g.why };
      for (const b of g.bodies) { out.m += b.m; out.az += b.m * b.a[2]; for (const f of b.forces) { if (f.name === '扶正力') out.assist += f.F[2]; if ((f.name === '正向力' || f.name === '摩擦力') && f.vars.other === '固定場景') out.ground += f.F[2]; } }
      out.az /= out.m; const d = g.byName[card.joint].dofs[0]; out.joint = { torque: d.torque, angle: d.angle * 180 / Math.PI, FF: d.FF, FE: d.FE, a: d.aF, u: d.uF }; return out;`);
    const checkHer = async (state, needBalance) => {
      await fresh();
      const list = await t.js('return lines()'), e = await herTruth(), out = [], weight = e.m * e.g;
      near(last(list, 'mass'), e.m, '質量', out); near(last(list, 'gravity'), weight, '體重', out, .01, .6);
      near(last(list, 'grf'), e.ground, '地面推力', out, .01, .15); near(last(list, 'assistUp'), e.assist, '扶正力向上', out, .01, .15); near(last(list, 'maUp'), e.m * e.az, 'm×a', out, .02, .3);
      near(last(list, 'torque'), e.joint.torque, '實際關節力矩', out, .01, .02); near(last(list, 'hillF'), e.joint.FF, '屈肌出力', out, .01, .1); near(last(list, 'hillE'), e.joint.FE, '伸肌出力', out, .01, .1);
      const eq = equations(list);
      t.must(eq.n >= 8 && !eq.wrong.length, `${state}：女孩卡片上 ${eq.n} 條式子兩邊相符`, eq.wrong.slice(0, 3));
      t.must(!out.length, `${state}：女孩卡片的數字和引擎的記錄相符`, out.slice(0, 4));
      const up = last(list, 'sumUp'), mup = last(list, 'maUp');
      t.must(Math.abs(up - mup) / Math.max(Math.abs(mup), weight) <= .02, `${state}：卡片上女孩上下各力相加 = m×a（2% 以內）`, `${up} 對 ${mup} 牛頓`);
      const held = last(list, 'grf') + last(list, 'assistUp');
      if (needBalance) t.must(Math.abs(held - weight) / weight <= .05, `${state}：卡片上地面推力＋扶正力 約等於體重（5% 以內）`, `${last(list, 'grf')} + ${last(list, 'assistUp')} = ${held.toFixed(1)}，體重 ${weight.toFixed(1)}`);
      report[state] = list;
      return list;
    };
    for (let i = 0; i < 4; i++) { await t.js('run(.7)'); await checkHer(`站著的女孩（第 ${i + 1} 次）`, true); }
    await t.shot('card-girl.png');
    t.write('card-girl.txt', await t.js(`return $('card').innerText`));
    await t.click('arrows'); if (!await t.js(`return $('arrows').checked`)) await t.click('arrows');
    await t.sleep(300);
    const hers = await t.js(`return [...document.querySelectorAll('#arrowLayer g')].map(g => g.querySelector('text').textContent)`);
    t.must(hers.length >= 3 && hers.length <= 6 && hers.some(x => x.startsWith('重力')) && hers.some(x => x.startsWith('地面推力')), '女孩的箭頭合併成少數幾支', hers);
    // 每個關節都選一次
    const joints = await t.js(`return [...$('joint').options].map(o => o.value)`), broken = [];
    for (const j of joints) {
      await t.js(`$('joint').value = '${j}'; $('joint').onchange()`); await fresh();
      const list = await t.js('return lines()'), eq = equations(list), e = await t.js(`const d = phys.girl.g.byName['${j}'].dofs[0]; return { picked: card.joint, torque: d.torque, FF: d.FF, FE: d.FE }`), out = [];
      near(last(list, 'torque'), e.torque, '力矩', out, .01, .02); near(last(list, 'hillF'), e.FF, '屈肌', out, .01, .1); near(last(list, 'hillE'), e.FE, '伸肌', out, .01, .1);
      if (e.picked !== j || eq.n < 8 || eq.wrong.length || out.length) broken.push({ j, n: eq.n, wrong: eq.wrong.slice(0, 2), out });
    }
    t.must(joints.length === 10 && !broken.length, '十個關節都可以選，式子都相符、數字是那個關節的', broken.slice(0, 3));
    await t.js(`$('joint').value = 'lKnee'; $('joint').onchange()`);
    // 走路中
    await t.js(`$('walk').checked = true; run(3)`); await checkHer('走路中', false);
    t.must(report['走路中'].some(l => l.k === 'cpg' && !l.off) && report['走路中'].some(l => l.k === 'support'), '走路時節拍的式子是亮的，有重心和腳底');
    const signs = Object.values(report).flat().filter(l => /\+ *−/.test(l.text));
    t.must(!signs.length, '卡片上沒有「+ −」這種寫法', signs.slice(0, 3).map(l => l.text));
    const gap = await t.js(`const g = phys.girl.g; let worst = 0, where = '', n = 0;
      for (const [name] of JOINT_NAMES) { const d = g.byName[name].dofs[0];
        for (const [t, a, l, v, F] of [[d.tF, d.aF, d.lF, d.vF, d.FF], [d.tE, d.aE, d.lE, d.vE, d.FE]]) { const again = PHYS.hillForce(t / d.r, a, l, v), off = Math.abs(again - F) / Math.max(Math.abs(F), 1); n++; if (!Number.isFinite(off) || off >= worst) { worst = off; where = name; } } }
      return { n, worst, where };`);
    t.must(gap.n === 20 && Number.isFinite(gap.worst) && gap.worst <= .001, '走路中：十個關節記下的肌肉出力和希爾公式重算一致', `最差相差 ${(gap.worst * 100).toFixed(4)}%（${gap.where}）`);
    // 跌倒中
    await t.js(`const g = phys.girl.g, c = itemOf('木箱').body, T = g.bodies[g.index.torso], h = g.heading; PHYS.wake(c); c.x[0] = T.x[0] + h[0] * .7; c.x[1] = T.x[1] + h[1] * .7; c.x[2] = T.x[2] + .05; PHYS.refresh(c); c.v.set([-h[0] * 4, -h[1] * 4, .6]); c.w.fill(0);
      for (let i = 0; i < 480 && phys.girl.g.mode !== 'fallen'; i++) run(1 / 240); run(1); PHYS.reset(c);`);
    await checkHer('跌倒中', false);
    t.must(await t.js(`return phys.girl.g.mode === 'fallen' && $('cardBody').textContent.includes('跌倒時完全拿掉') && $('cardBody').textContent.includes('原因：')`), '跌倒中：寫出原因，扶正力寫「跌倒時完全拿掉」');
    await t.shot('card-fallen.png');
    await t.js(`setNight(true); $('follow').checked = true; cam.follow = 1; $('physReset').onclick(); $('walk').checked = false; run(.8); dirty = true`); await t.sleep(600);
    await t.shot('arrows-night.png');
    await t.js(`setNight(false); $('follow').checked = false; cam.follow = 0; $('gap').value = .5; dirty = true`); await t.sleep(400);
    const gapped = await t.js(`return document.querySelectorAll('#arrowLayer g').length`);
    await t.shot('arrows-gap.png');
    t.must(gapped >= 3, '拉開圖層時箭頭照樣畫', gapped);
    await t.js(`closeCard(); draw()`); await t.sleep(200);
    const lifted = await t.js(`for (const it of phys.items) for (let y = 0; y < canvas.height; y += 3) for (let x = 0; x < canvas.width; x += 3) {
      if (![[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([a, b]) => placeAt(x + a, y + b)?.[3] === it.id)) continue; const at = [(x + .5) * view.big, (y + .5) * view.big]; if (document.elementFromPoint(...at) === canvas) return { at, name: it.it.name }; } return null;`);
    await tap(lifted.at); await t.js(`run(.05)`);
    t.must(await title() === lifted.name && await t.js(`return atHome(phys.items.find(r => r.it.name === '${lifted.name}'))`), '圖層拉開時點一下也能看公式，東西不會被拿起來', await title());
    await t.js(`closeCard(); openCard({ girl: true })`);
    const zoomed = async z => { await t.js(`cam.zoom = ${z}; dirty = true`); await t.sleep(250); return t.js(`const l = document.querySelector('#arrowLayer g[data-name="重力"] line.shaft'); return l ? Math.hypot(l.x2.baseVal.value - l.x1.baseVal.value, l.y2.baseVal.value - l.y1.baseVal.value) : 0`); };
    await t.js(`$('gap').value = 0`); const short = await zoomed(.6), long = await zoomed(2.4);
    t.must(short > 8 && long / short > 3.5, '放大縮小時箭頭跟著縮放', `${short.toFixed(0)} → ${long.toFixed(0)} 點`);
    await t.js(`cam.zoom = 1; dirty = true`);
    await t.js(`gone.add(girl); rebuild(girl); controls()`); await t.sleep(300);
    t.must(!await open() && await t.js(`return !document.querySelector('#arrowLayer').childElementCount`), '移除女孩：她的卡片和箭頭都關掉');
    await t.js(`gone.delete(girl); rebuild(girl); controls()`); await t.sleep(200);

    /* (10) 版面：桌面不擋面板、字不溢出、對比夠 */
    const layout = () => t.js(`const c = $('card').getBoundingClientRect(), p = $('panel').getBoundingClientRect(), hidden = getComputedStyle($('panel')).visibility === 'hidden';
      const over = !hidden && c.left < p.right && c.right > p.left && c.top < p.bottom && c.bottom > p.top;
      const spill = [...$('card').querySelectorAll('p, h2, h3, label, button, select')].filter(e => e.getBoundingClientRect().right > c.right + .5 || e.scrollWidth > e.clientWidth + 1 && e.tagName !== 'SELECT').length;
      const lum = s => { const [r, g, b] = s.match(/[0-9.]+/g).map(Number).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const back = lum(getComputedStyle($('card')).backgroundColor);
      const contrast = Math.min(...[...$('card').querySelectorAll('p, h2, h3, label')].map(e => { const f = lum(getComputedStyle(e).color); return (Math.max(f, back) + .05) / (Math.min(f, back) + .05); }));
      return { over, spill, contrast: +contrast.toFixed(2), sideways: $('card').scrollWidth - $('card').clientWidth, scrolls: $('card').scrollHeight > $('card').clientHeight, panelHidden: hidden, top: c.top, bottom: c.bottom, right: c.right, height: innerHeight, low: view.low }`);
    for (const [w, h] of [[1440, 900], [700, 800]]) {
      await t.size(w, h); await t.sleep(500); await t.js(`openCard({ item: itemOf('木箱') }); run(.05)`); await t.sleep(400); // 測試把時間停住了，走一步才有記錄
      let l = await layout();
      t.must(!l.over && !l.spill && !l.sideways && l.contrast >= 4.5 && l.scrolls && l.bottom <= l.height, `${w}×${h} 木箱卡：不擋面板、字不溢出、看得清楚、可捲動`, l);
      await t.js(`openCard({ girl: true })`); await t.sleep(400); l = await layout();
      t.must(!l.over && !l.spill && !l.sideways && l.contrast >= 4.5, `${w}×${h} 女孩卡：同上`, l);
      await t.js(`closeCard()`);
    }
    /* (11) 手機：手指點、卡片在下面、島在上面、可捲動可關閉 */
    await t.size(390, 844); await t.sleep(800); await t.js(`$('physReset').onclick(); run(.3); parkLight()`); await t.sleep(400);
    const spot = await t.find('木箱');
    const touch = (type, p) => t.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
    await touch('touchStart', spot); await t.sleep(60); await touch('touchEnd'); await t.sleep(300); await t.js(`run(.05)`); await t.sleep(400);
    t.must(await title() === '木箱', '手機：手指點一下木箱打開卡片', await title());
    await t.click('arrows'); if (!await t.js(`return $('arrows').checked`)) await t.click('arrows');
    await t.sleep(600);
    const phone = await layout(), above = await t.js(`const p = screenOf(...itemOf('木箱').body.x.map(v => v / CELL)); return { y: p[1], cardTop: $('card').getBoundingClientRect().top }`);
    t.must(phone.panelHidden && !phone.spill && !phone.sideways && phone.scrolls && phone.bottom <= phone.height && above.y > 0 && above.y < above.cardTop, '手機：卡片在下方、可捲動、字不溢出，選中的東西在卡片上面看得到', { ...phone, ...above });
    await t.shot('phone-card.png');
    await t.js(`$('card').scrollTop = 400`); await t.sleep(300); await t.shot('phone-card-scrolled.png');
    t.must(await t.js(`const b = $('cardClose').getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === $('cardClose')`), '手機：捲下去以後「關閉」還按得到');
    await t.click('cardClose'); await t.sleep(400);
    t.must(!await open() && await t.js(`return getComputedStyle($('panel')).visibility === 'visible' && !document.querySelector('#arrowLayer').childElementCount`), '手機：關掉以後面板回來、箭頭消失');
    await t.size(1440, 900); await t.sleep(500);
    await t.js(`$('physReset').onclick(); run(.3); closeCard(); parkLight()`); await t.sleep(300);
    const crateAt = await t.find('木箱');
    await t.js(`openCard({ item: itemOf('木箱') })`); await t.physics(false); await t.sleep(300);
    t.must(!await open() && await t.js(`return !document.querySelector('#arrowLayer').childElementCount`), '關掉物理：卡片關掉');
    await t.js(`$('walk').checked = false`);
    await t.js('advance(0); dirty = true'); await t.sleep(300);
    const herAt = await t.js('return herPoint()'), crateId = await t.kindId('木箱');
    const under2 = crateAt && await t.js(`return placeAt(Math.floor(${crateAt[0]} / view.big), Math.floor(${crateAt[1]} / view.big))?.[3]`);
    t.must(!!herAt && under2 === crateId, '沒開物理時：要點的兩個位置上真的是木箱和女孩', { crateAt, herAt, under: under2, crateId });
    for (const [name, at] of [['木箱', crateAt], ['女孩', herAt]]) { if (at) await tap(at); await t.sleep(300); t.must(await open() && (await t.js("return $('cardName').textContent")).includes(name) && await t.js("return !!phys && $('phys').checked"), `沒開物理時點${name}：自動打開物理和它的卡片`); await t.js('closeCard()'); await t.physics(false); }
    t.noErrors('公式卡');
  },
  /* 5a. 預設角度慢慢拖：東西要跟著滑鼠，拖到畫面下方也不可以卡進草地 */
  async follow(t) {
    await t.open(t.PAGE); await t.physics(true); await t.js(`$('walk').checked = false; $('wind').value = '0'; $('wind').oninput()`);
    for (const name of ['木箱', '石頭']) {
      const far = [];
      for (const [label, x, y] of [['池塘', 60.5, 85], ['左下草地', 20, 78], ['前面草地', 75, 100], ['右邊小路', 100, 70], ['房子前面', 32, 60], ['右後草地', 108, 58]]) {
        await t.click('physReset'); await t.sleep(300);
        const p = await t.find(name), q = await t.js(`return screenOf(${x}, ${y}, TOP + 5)`);
        await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p); await t.move(p, q, 1500); await t.sleep(1500);
        const o = await t.js(`const b = held?.item.body; if (!b) return null; const g = PHYS.toWorld(b, b.hand.local), m = screenOf(...g.map(v => v / CELL)); return { off: Math.hypot(m[0] - ${q[0]}, m[1] - ${q[1]}), at: b.x.map(v => Math.round(v / CELL)) }`);
        await t.press('mouseReleased', ...q); far.push({ label, off: o ? Math.round(o.off) : 999, at: o?.at });
      }
      t.must(far.filter(r => r.off < 25).length >= 5, `預設角度慢慢拖${name}到六個地方：至少五個跟得上滑鼠（差 25 點內）`, far.map(r => `${r.label} ${r.off} 點 [${r.at}]`));
    }
    t.noErrors('慢慢拖');
  },
  /* 5b. 不轉鏡頭，直接把木箱往畫面上的樹拖、甩：看起來打得到就要真的打得到 */
  async aim(t) {
    await t.open(t.PAGE); await t.physics(true); await t.js(`$('walk').checked = false; $('wind').value = '0'; $('wind').oninput()`);
    const DEFAULT = await t.js('return cam.turn'); // 打開網頁時的角度，不是 0
    const go = async (i, ms, part, rest, turn = DEFAULT, from) => { // part：拖到樹的幾成路才放手；rest：放手前停多久
      await t.click('physReset'); await t.sleep(400); await t.turnTo(turn);
      if (from) { await t.js(`const b = itemOf('木箱').body; b.x = [${from[0]} * CELL, ${from[1]} * CELL, b.x[2]]; PHYS.refresh(b); PHYS.wake(b)`); await t.sleep(400); }
      const p = await t.find('木箱'), q = await t.js(`const r = phys.trees[${i}], a = r.body.root.at; return screenOf(a[0] / CELL, a[1] / CELL, a[2] / CELL + r.it.h * .6)`);
      await t.js(`window.saw = { most: 0, broke: false, hit: false, others: 0 }; const me = phys.trees[${i}]; const look = () => { const b = me.body; if (b.root) saw.most = Math.max(saw.most, b.root.tilt * 180 / Math.PI); else saw.broke = true; if (b.hit && b.hit.other === '木箱' || b.forces.some(f => f.name === '正向力' && f.vars.other === '木箱')) saw.hit = true; saw.others = phys.trees.filter(r => r !== me && r.body.broken).length; if (!saw.stop) requestAnimationFrame(look); }; look();
        window.thrown = null; const old = PHYS.release; PHYS.release = (b, v) => { window.thrown = v ? Math.hypot(...v) : 0; PHYS.release = old; old(b, v); }`);
      const end = [p[0] + (q[0] - p[0]) * part, p[1] + (q[1] - p[1]) * part];
      await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p); const real = await t.flick(p, end, ms);
      if (rest) await t.sleep(rest);
      // 放手時滑鼠指著哪一棵（畫面上左右最近、而且在樹的寬度裡）；打到這一棵也算照著滑鼠走
      await t.js(`saw.at = -1; let near = 1e9; phys.trees.forEach((r, k) => { const a = r.body.root?.at; if (!a) return; const off = Math.abs(screenOf(a[0] / CELL, a[1] / CELL, a[2] / CELL)[0] - ${end[0]}); if (off < near && off < Math.min(r.it.w, r.it.d) / 2 * view.big * view.zoom) { near = off; saw.at = k; } }); saw.found = false; const seek = () => { const b = phys.trees[saw.at]?.body; if (b && b.hit && b.hit.other === '木箱') saw.found = true; if (!saw.stop) requestAnimationFrame(seek); }; seek()`);
      await t.press('mouseReleased', ...end); await t.sleep(1500);
      const o = await t.js('saw.stop = true; return { ...saw, thrown }'); return { name: await t.js(`return phys.trees[${i}].it.name`), hit: o.hit, broke: o.broke, most: +o.most.toFixed(1), others: o.others, thrown: +(o.thrown ?? 0).toFixed(1), real, also: o.at !== i && o.found };
    };
    // 從預設角度、一般人的手速：拖到樹的八成五或過頭一點才放手
    const all_ = [];
    for (const i of [0, 1]) for (const ms of [200, 300, 400]) for (const part of [.85, 1.1]) all_.push({ i, ms, part, ...await go(i, ms, part) });
    const tell = r => `${r.ms}（實際 ${r.real}）毫秒/${r.part}，${r.thrown} 公尺/秒 ${r.hit ? r.broke ? '倒' : r.most + '°' : r.also ? '打到滑鼠指著的另一棵' : '沒打到'}`;
    for (const i of [0, 1]) { const mine = all_.filter(r => r.i === i); t.must(mine.filter(r => r.hit || r.also).length >= 4, `預設角度甩向${mine[0].name}六次：至少四次打到它，或放手時滑鼠指著的那棵（瞄準的那棵 ${mine.filter(r => r.hit).length} 次）`, mine.map(tell)); }
    for (const i of [0, 1]) { const slow = await go(i, 2000, 1, 1000, Math.PI / 2, i ? [99, 52] : [80, 110]); t.must(slow.hit && !slow.broke && slow.most > 1, `轉到並排，慢慢拿木箱去頂${slow.name}：會搖，不倒`, slow); }
    // 不轉鏡頭慢慢拿過樹的前面：照原本的平面走，不會被樹吸過去
    await t.click('physReset'); await t.sleep(400); await t.turnTo(DEFAULT);
    const p0 = await t.find('木箱'), q0 = await t.js(`const a = big0(); return screenOf(a[0] / CELL, a[1] / CELL, 34)`.replace('big0()', 'phys.trees[0].body.root.at'));
    await t.press('mouseMoved', ...p0, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p0); await t.move(p0, q0, 2500);
    const calm = await t.js('return { swing: held.swing, off: Math.hypot(...held.target.map((v, i) => v - held.base[i])) }'); await t.press('mouseReleased', ...q0);
    t.must(calm.swing === 0 && calm.off === 0, '不轉鏡頭，慢慢拿到樹的前面：不會被吸過去', calm);
    // 沿視線對準不可以改變畫面上的位置；離樹很遠時完全不動
    const same = await t.js(`const S = sight(), out = []; for (let i = 0; i < 400; i++) { const p = [Math.random() * W * CELL, Math.random() * D * CELL, GRASS_Z + Math.random() * 2]; held = { far: 9, swing: 1 }; const a = aimHold(p); held = null; const q = along(p, S.near, a), m = screenOf(...p.map(v => v / CELL)), n = screenOf(...q.map(v => v / CELL)); out.push([Math.hypot(m[0] - n[0], m[1] - n[1]), Number.isFinite(a), q[2] - GRASS_Z]); } return { off: Math.max(...out.map(v => v[0])), ok: out.every(v => v[1]), low: Math.min(...out.map(v => v[2])) }`);
    t.must(same.off < .01 && same.ok && same.low > -.001, '對準樹時，東西在畫面上的位置不變，也不會進到地面下', same);
    t.noErrors('對準樹');
  },
  /* 6. 樹：會搖，也撞得倒 */
  async tree(t) {
    await t.open(t.PAGE);
    const setWind = v => t.js(`$('wind').value = '${v}'; $('wind').oninput(); return +$('wind').value`);
    await setWind(0); await t.physics(true); await t.sleep(1500);
    await t.js(`$('physBox').scrollIntoView({ block: 'nearest' });
      window.run = (sec, each) => { const was = $('slow').value; $('slow').value = '1'; for (let i = 0; i < Math.round(sec * 60); i++) { physStep(1 / 60); each && each(); } $('slow').value = was; dirty = true; };
      window.treeList = name => phys.trees.filter(r => r.it.name === name);
      window.big = () => treeList('樹')[0];
      window.woodsNow = () => phys.trees.map(r => ({ name: r.it.name, tilt: r.body.root ? r.body.root.tilt : null, broken: !!r.body.broken, asleep: r.body.asleep, lean: [...r.lean], up: r.body.R[8] }));
      window.findTree = r => { const b = r.body, m = screenOf(...b.x.map(v => v / CELL)); if (dirty) { dirty = false; draw(); }
        for (let d = 0; d < 60; d++) for (let a = 0; a < 16; a++) { const x = m[0] + Math.cos(a * Math.PI / 8) * d * 2, y = m[1] + Math.sin(a * Math.PI / 8) * d * 2;
          const ok = (dx, dy) => under(Math.floor((x + dx) / view.big), Math.floor((y + dy) / view.big))?.item === r;
          if (ok(0, 0) && ok(3, 0) && ok(-3, 0) && ok(0, 3) && ok(0, -3) && document.elementFromPoint(x, y) === canvas) return [x, y]; }
        return null; };`);
    const still = await t.js('return woodsNow()');
    t.must(still.length === 5 && still.every(o => !o.broken && o.tilt < .002 && !o.lean[0] && !o.lean[1]), '風力 0 打開物理：五棵樹站著，一動也不動', still.map(o => o.name + ' ' + (o.tilt * 180 / Math.PI).toFixed(2) + '°'));
    await t.panel(false); await t.shot('tree-still.png'); await t.panel(true);
    // 風越大搖得越明顯；畫面跟著一格一格挪
    await t.js(`$('slow').value = '0'`);
    const amplitude = async v => { await setWind(v); return t.js(`const most = phys.trees.map(() => 0), cells = phys.trees.map(() => 0); run(8, () => phys.trees.forEach((r, i) => { most[i] = Math.max(most[i], r.body.root ? r.body.root.tilt : 9); cells[i] = Math.max(cells[i], Math.hypot(...r.lean)); })); return { most, cells, broken: phys.trees.filter(r => r.body.broken).length }`); };
    const soft = await amplitude(3), strong = await amplitude(12);
    t.must(soft.most.every((v, i) => v > 0 && strong.most[i] > v * 2), '風力 3 → 12：五棵樹搖的幅度都變大', soft.most.map((v, i) => `${(v * 180 / Math.PI).toFixed(1)}° → ${(strong.most[i] * 180 / Math.PI).toFixed(1)}°`));
    t.must(soft.cells[0] >= 1 && strong.cells[0] > soft.cells[0], '畫面上大樹的樹頂真的挪了格子，風大挪得多', `最多挪 ${soft.cells[0].toFixed(0)} 格 → ${strong.cells[0].toFixed(0)} 格`);
    const gale = await amplitude(15);
    await t.js(`run(20)`);
    t.must((await t.js('return woodsNow()')).every(o => !o.broken), '風力開到最大再吹 28 秒：沒有樹被吹倒', gale.most.map(v => (v * 180 / Math.PI).toFixed(1) + '°'));
    await t.panel(false); await t.shot('tree-gale.png'); await t.panel(true);
    await setWind(0); await t.js('run(12)');
    const calm = await t.js('return woodsNow()');
    t.must(calm.every(o => o.tilt < .005 && !o.lean[0] && !o.lean[1]), '風停了：晃幾下就停回原位', calm.map(o => (o.tilt * 180 / Math.PI).toFixed(2) + '°'));
    // 用真的滑鼠把木箱丟向大樹
    await setWind(3); await t.js(`$('slow').value = '1'`);
    const CELLS = await t.js('return {px: view.big * view.zoom, tilt: cam.tilt}');
    const flick = async (cells, ms, file, from, turn = 0, y = 76) => {
      await t.click('physReset'); await t.sleep(300);
      await t.turnTo(turn);
      await t.js(`const b = itemOf('木箱').body; PHYS.reset(b); b.x = [${from} * CELL, ${y} * CELL, b.x[2]]; PHYS.refresh(b); PHYS.wake(b);`); await t.sleep(500);
      await t.js(`window.thrown = null; const old = PHYS.release; PHYS.release = (b, v) => { window.thrown = v ? Math.hypot(...v) : 0; window.thrownV = v && v.map(x => +x.toFixed(2)); PHYS.release = old; old(b, v); };
        const c = itemOf('木箱').body; window.path = []; let n = 0; const tr = () => { if (window.thrown !== null && n++ % 4 === 0) path.push(c.x.map(v => Math.round(v / CELL)).join('/')); if (path.length < 14) requestAnimationFrame(tr); }; tr();
        const o = big(); window.watch = { most: 0, broke: 0, touched: 0 }; const look = () => { const b = o.body; if (b.root) watch.most = Math.max(watch.most, b.root.tilt); else watch.broke = 1; if (b.hit && b.hit.other === "木箱" || b.forces.some(f => f.name === "正向力" && f.vars.other === "木箱")) watch.touched = 1; if (!watch.stop) requestAnimationFrame(look); }; look();`);
      const p = await t.find('木箱'); if (!p) throw new Error('畫面上找不到木箱');
      await t.press('mouseMoved', ...p, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...p);
      const q = await t.move(p, [p[0], p[1] - 13 / Math.cos(CELLS.tilt) * CELLS.px], 500); await t.sleep(500);
      const end = await t.move(q, [q[0] + cells * CELLS.px, q[1]], ms); const atRelease = await t.js(`return itemOf("木箱").body.x.map(v => Math.round(v / CELL))`); await t.press("mouseReleased", ...end);
      if (file) { await t.sleep(120); await t.panel(false); await t.shot(file); await t.panel(true); }
      await t.sleep(4000);
      const out = await t.js("watch.stop = true; return { ...watch, v: window.thrownV, path: window.path.join(' '), speed: window.thrown, up: big().body.R[8], asleep: big().body.asleep }"); console.log("  　　放手時木箱中心在格子 " + atRelease + "；大樹" + (out.broke ? "斷了" : "沒斷") + "，還站著時最斜 " + (out.most * 180 / Math.PI).toFixed(1) + " 度，木箱" + (out.touched ? "有" : "沒") + "碰到樹，速度向量 " + JSON.stringify(out.v) + "，軌跡 " + out.path); return out;
    };
    const light = await flick(10, 400, null, 59); // 箱子拿到樹葉旁邊，慢慢往樹送出去
    t.must(!light.broke && light.touched && light.most > .025, '滑鼠輕輕丟木箱：大樹搖一搖、沒有倒', `放開時 ${light.speed?.toFixed(2)} 公尺/秒，最斜 ${(light.most * 180 / Math.PI).toFixed(1)}°`);
    const hard = await flick(34, 150, 'tree-falling.png', 84, Math.PI / 2, 106); // 真的用力甩：鏡頭轉到側面、箱子拿到樹的前面，滑鼠很快揮過一大段，樹往後面的空地倒（左邊有路燈，往那邊倒會靠在燈柱上）
    t.must(hard.touched && hard.broke === 1 && hard.up < .7, '滑鼠用力丟木箱：大樹被撞倒', `放開時 ${hard.speed?.toFixed(2)} 公尺/秒，最後直立程度 ${hard.up.toFixed(2)}，睡著 ${hard.asleep}`);
    await t.panel(false); await t.shot('tree-down.png'); await t.panel(true);
    // 倒下的樹：重新擺好、手拖得動
    await t.click('physReset'); await t.sleep(500);
    const back = await t.js(`const h = phys.home; let n = 0; for (let i = 0; i < h.color.length; i++) if (h.color[i] !== island.color[i]) n++; return { woods: woodsNow(), diff: n }`);
    t.must(back.woods.every(o => !o.broken && o.up > .999), '重新擺好：樹全部站回去', back.woods.map(o => o.up.toFixed(3)));
    await setWind(0); await t.js('run(3)');
    t.must(await t.js(`const h = phys.home; let n = 0; for (let i = 0; i < h.color.length; i++) if (h.color[i] !== island.color[i]) n++; return n`) === 0, '重新擺好、沒有風：畫面上的格子和剛打開時一樣');
    // 站著的樹：按住拖是轉鏡頭，點一下開公式卡
    const at = await t.js('return findTree(big())');
    const turn0 = await t.js('return cam.turn');
    await t.press('mouseMoved', ...at, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...at); await t.move(at, [at[0] + 80, at[1]], 300); await t.press('mouseReleased', at[0] + 80, at[1]); await t.sleep(300);
    t.must(await t.js('return cam.turn !== ' + turn0 + ' && !held && !!big().body.root'), '按住站著的樹拖：轉鏡頭，不會把樹拔起來');
    await t.turnTo(0); await setWind(8); await t.js(`$('slow').value = '0'; run(2)`);
    const at2 = await t.js('return findTree(big())');
    await t.press('mouseMoved', ...at2, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...at2); await t.press('mouseReleased', ...at2); await t.sleep(400);
    t.must(await t.js(`return !$('card').hidden && $('cardName').textContent`) === '樹', '點一下大樹打開公式卡');
    // 公式卡：每一條式子算得通，數字和引擎的記錄一致
    const checkCard = async label => {
      await t.sleep(450);
      const list = await t.js(`return [...document.querySelectorAll('#cardBody .calc')].map(p => ({ k: p.dataset.k, text: p.textContent }))`);
      const e = await t.js(`const b = big().body, R = b.root, size = v => Math.hypot(...v), sum = n => size(b.torques.filter(x => x.name === n).reduce((s, x) => s.map((v, i) => v + x.T[i]), [0, 0, 0])), wind = b.forces.find(f => f.name === '風力');
        return { m: b.m, h: R.height, spring: R.k * R.tilt, damp: R.c * size(b.w), spring2: sum('彈力力矩'), damp2: sum('阻尼力矩'), wind: wind ? size(wind.F) : 0, windT: sum('風的力矩'), tilt: R.tilt * 180 / Math.PI, ratio: R.tilt / R.limit, period: R.period, w: [...b.w], alpha: [...b.alpha], q: [...b.q], g: Math.hypot(...phys.world.g), k: R.k, Ia: R.Ia, zeta: R.zeta }`);
      const read = text => {
        let s = text.slice(text.lastIndexOf('：') + 1).replace(/（[^（）]*[^（）0-9 .+\-×÷−√²][^（）]*）/g, '');
        for (const u of ['牛頓·公尺/弧度', '公斤·公尺²', '牛頓·公尺', '公尺/秒²', '公尺/秒', '弧度/秒²', '弧度/秒', '公斤', '牛頓', '公尺', '秒', '度']) s = s.split(u).join('');
        s = s.replaceAll('²', '**2').replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').replaceAll('√', 'Math.sqrt');
        const values = [];
        for (const part of s.split('=')) { const p = part.trim(); if (/^(Math\.sqrt|[0-9 .+\-*\/()])+$/.test(p)) values.push(Function('return (' + p + ')')()); else if (/^[0-9.\-(M]/.test(p)) return null; }
        const tail = (s.match(/-?[0-9]+(\.[0-9]+)?(?=[^0-9]*$)/) || [''])[0];
        return { values, decimals: (tail.split('.')[1] || '').length };
      };
      const wrong = []; let n = 0; const shown = {};
      for (const l of list) {
        const r = /NaN|Infinity|undefined|null/.test(l.text) ? null : read(l.text);
        if (!r || !r.values.length) { wrong.push(l.text); continue; }
        shown[l.k] = r.values.at(-1);
        if (r.values.length > 1) { n++; const goal = r.values.at(-1), tol = Math.max(.03 * Math.abs(goal), 1.5 * 10 ** -r.decimals); if (r.values.some(v => !(Math.abs(v - goal) <= tol))) wrong.push(l.text); }
      }
      t.must(!wrong.length && n >= 5, `${label}：每一條式子兩邊算得起來`, wrong.length ? wrong : n + ' 條');
      const off = [];
      for (const [k, real, abs] of [['mass', e.m, .15], ['height', e.h, .006], ['spring', e.spring2, .2], ['damp', e.damp2, .2], ['wind', e.wind, .15], ['windTorque', e.windT, .2], ['tilt', e.tilt, .15], ['ratio', e.ratio, .006], ['period', e.period, .02]]) if (!(Math.abs(shown[k] - real) <= Math.max(.02 * Math.abs(real), abs))) off.push(`${k} 畫面 ${shown[k]} 引擎 ${real}`);
      t.must(!off.length, `${label}：數字和引擎的記錄一致`, off.length ? off : { 傾斜度: +e.tilt.toFixed(2), 風力牛頓: +e.wind.toFixed(1), 目前比上限: +e.ratio.toFixed(3), 週期秒: +e.period.toFixed(2) });
      return { shown, e };
    };
    await checkCard('樹的公式卡（風力 8）');
    await t.shot('tree-card.png');
    await t.js(`$('card').scrollTop = 9999`); await t.shot('tree-card-bottom.png'); await t.js(`$('card').scrollTop = 0`);
    // 倒下以後換成一般物體的卡
    await t.js(`big().body.w.set([0, 6, 0]); run(.4)`); await t.sleep(450);
    t.must(await t.js(`return !!big().body.broken && !$('card').hidden && document.querySelector('#cardBody').textContent.includes('重力')`), '開著卡片時樹倒了：換成一般物體的公式卡');
    await t.click('cardClose'); await t.sleep(200);
    // 倒下的樹可以用手拖
    await setWind(0); await t.js(`$('slow').value = '1'`); await t.sleep(2500);
    const lying = await t.js('return findTree(big())');
    if (lying) {
      const x0 = await t.js('return [...big().body.x]');
      await t.press('mouseMoved', ...lying, { button: 'none', buttons: 0 }); await t.press('mousePressed', ...lying);
      const h = await t.js('return !!held && held.item.it.name');
      const q = await t.move(lying, [lying[0] + 80, lying[1] - 60], 500); await t.sleep(500); await t.press('mouseReleased', ...q); await t.sleep(1500);
      const x1 = await t.js('return [...big().body.x]'), d = Math.hypot(x1[0] - x0[0], x1[1] - x0[1], x1[2] - x0[2]);
      t.must(h === '樹' && d > .01, '倒下的大樹可以用手拖（太重，只拖得動）', `拖了以後挪了 ${(d * 100).toFixed(1)} 公分`);
    } else t.must(false, '倒下的大樹可以用手拖', '畫面上找不到');
    // 女孩遇到倒下的樹：最後走得下去
    await t.click('physReset'); await t.sleep(300);
    await t.js(`$('slow').value = '0'; $('walk').checked = true; const b = big().body; PHYS.wake(b); b.w.set([-6, 0, 0]); run(3)`); // 往 +y 倒，壓到小路
    await t.panel(false); await t.shot('tree-on-path.png'); await t.panel(true);
    await t.js(`const P = () => phys.girl.g.bodies[phys.girl.g.index.pelvis].x; window.lap = { angles: new Set(), seen: phys.girl.moves.length, bad: false, walked: 0, falls: 0, was: [...P()], down: false,
      look() { const g = phys.girl.g, p = P(), d = Math.hypot(p[0] - this.was[0], p[1] - this.was[1]); if (d < .2) this.walked += d; this.was = [...p]; if (g.mode === 'fallen' && !this.down) this.falls++; this.down = g.mode === 'fallen';
        this.angles.add(Math.floor((Math.atan2((p[1] / CELL - LOOP.y) / LOOP.ry, (p[0] / CELL - LOOP.x) / LOOP.rx) / Math.PI + 1) * 6)); if (g.bodies.some(b => ![...b.x, ...b.v].every(isFinite))) this.bad = true; } }`);
    for (let i = 0; i < 9; i++) await t.js(`run(10, () => lap.look())`); // 90 秒分段跑，Chrome 才不會等太久沒回應
    const walk = await t.js(`return { broken: !!big().body.broken, walked: lap.walked, falls: lap.falls, mode: phys.girl.g.mode, sectors: lap.angles.size, bad: lap.bad, moves: phys.girl.moves.slice(lap.seen).map(m => m.why), tree: [...big().body.x].map(v => v / CELL) }`);
    t.must(walk.broken && !walk.bad && walk.sectors >= 10, '大樹倒在小路旁：女孩走 90 秒，繞得完小路（跌倒、卡住照原本的規則處理）', walk);
    await t.js(`run(1)`); await t.panel(false); await t.shot('tree-girl.png'); await t.panel(true);
    // 有東西頂著樹：公式卡的「被撞的力」兩行和引擎一致
    await t.js(`$('physReset').onclick(); $('walk').checked = false; $('slow').value = '0'`); await setWind(0); await t.js('run(1)');
    await t.js(`const c = itemOf('木箱').body; PHYS.reset(c); c.x = [59 * CELL, 73.5 * CELL, 24 * CELL]; PHYS.refresh(c); PHYS.grab(phys.world, c, [...c.x]); PHYS.drag(c, [76 * CELL, 73.5 * CELL, 24 * CELL]); run(3); openCard({ item: big() })`); await t.sleep(600);
    const press2 = await t.js(`const b = big().body, size = v => Math.hypot(...v), add = list => list.reduce((s, v) => s.map((x, i) => x + v[i]), [0, 0, 0]);
      return { push: size(add(b.forces.filter(f => f.name === '正向力' || f.name === '摩擦力').map(f => f.F))), torque: size(add(b.torques.filter(q => q.name === '撞擊力矩').map(q => q.T))), broken: !!b.broken,
        lines: Object.fromEntries([...document.querySelectorAll('#cardBody .calc')].map(p => [p.dataset.k, parseFloat(p.textContent.slice(p.textContent.lastIndexOf('：') + 1))])) }`);
    t.must(!press2.broken && press2.push > 5 && Math.abs(press2.lines.push - press2.push) <= Math.max(.02 * press2.push, .2) && Math.abs(press2.lines.pushTorque - press2.torque) <= Math.max(.02 * press2.torque, .2), '木箱頂著大樹：公式卡「被撞的力」的兩個數字和引擎一致', press2);
    await t.shot('tree-card-pushed.png');
    await t.js(`const c = itemOf('木箱').body; PHYS.release(c); closeCard(); $('physReset').onclick(); $('slow').value = '1'`); await t.sleep(400);
    // 移除松樹、把大樹換成松樹的圖
    const pick = name => t.js(`$('swapBox').open = true; const s = $('kind'); s.value = [...s.options].find(o => o.text.startsWith('${name}')).value; s.onchange()`);
    const list = () => t.js(`return phys.trees.map(r => ({ name: r.it.name, m: +r.body.m.toFixed(1), standing: !!r.body.root }))`);
    const before5 = await list();
    await pick('松樹'); await t.click('hide'); await t.sleep(700);
    const no = await list();
    t.must(no.length === 3 && !no.some(o => o.name === '松樹') && await t.js('return phys.world.bodies.length === phys.items.length + 3'), '移除松樹：兩棵松樹的剛體一起拿掉', no.map(o => o.name));
    await t.click('showAll'); await t.sleep(900);
    t.must((await list()).length === 5, '放回來：五棵都回來');
    await pick('松樹'); await t.js(`$('said').textContent = ''`); await t.click('save');
    const said = await t.until(async () => { const s = await t.js(`return $('said').textContent`); return /「.+?」/.test(s) && s; }, '存成圖片');
    const png = join(t.down, said.match(/「(.+?)」/)[1]);
    await t.until(() => t.existsSync(png) && t.statSync(png).size && !t.existsSync(png + '.crdownload'), '下載');
    await pick('樹'); await t.js(`$('said').textContent = ''`);
    const { root } = await t.send('DOM.getDocument'), { nodeId } = await t.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
    await t.send('DOM.setFileInputFiles', { nodeId, files: [png] });
    await t.until(() => t.js(`return $('said').textContent`), '讀入圖片'); await t.sleep(900);
    const swap = await list(), was = before5.find(o => o.name === '樹'), now = swap.find(o => o.name === '樹');
    t.must(swap.length === 5 && now.standing && Math.abs(now.m - was.m) > 1, '大樹換成松樹的圖：還是站著的樹，質量照新圖算', { 原本公斤: was.m, 換圖後公斤: now.m });
    await setWind(8); await t.sleep(1500); await t.shot('tree-swapped.png');
    await t.click('undo'); await t.sleep(900);
    t.must(Math.abs((await list()).find(o => o.name === '樹').m - was.m) < .05, '換回原本的：大樹的質量也換回');
    // 手機寬度：面板看得到風力
    await t.size(390, 844); await t.sleep(900);
    await t.js(`$('physReset').onclick(); $('walk').checked = false; $('slow').value = '1'; $('swapBox').open = false`); await setWind(3); await t.js(`$('wind').scrollIntoView({ block: 'nearest' })`); await t.sleep(600);
    const phone = await t.js(`const e = $('wind'), r = e.getBoundingClientRect(), p = $('panel').getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { hit: document.elementFromPoint(x, y) === e, width: r.width, over: $('physBox').scrollWidth - $('physBox').clientWidth, panel: p.height, box: $('physBox').getBoundingClientRect().height }`);
    t.must(phone.hit && phone.width > 60 && phone.over <= 0, '手機寬度：面板看得到、按得到風力', phone);
    await t.shot('tree-phone.png');
    await t.size(1440, 900); await t.sleep(600);
    await t.js(`const b = big().body; PHYS.wake(b); b.w.set([6, 0, 0])`); await t.sleep(1500);
    t.must(await t.js('return !!big().body.broken'), '關物理以前：大樹倒著');
    await t.physics(false); await t.sleep(600);
    const arrays = await t.js('return { ...islandDiff(), girl: girlDiff() }');
    t.must(!arrays.color && !arrays.normal && !arrays.info && !arrays.girl, '樹還倒著就關掉物理：小島和女孩的陣列和開始時相同', arrays);
    t.noErrors('樹');
  },
  /* 5. 速度：四樣東西加最大的圖一起翻滾，女孩同時走路 */
  async perf(t) {
    await t.open(t.PAGE); await t.physics(true);
    const gpu = await t.js(`const g=gl.getExtension('WEBGL_debug_renderer_info'); return g ? gl.getParameter(g.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)`);
    console.log('  　　顯示卡：' + gpu);
    const made = await t.js(`
      let w = MOST_W, spot = null, l;
      for (; w > 8; w -= 2) { const h = MOST_H, d = 20; l = { w, d, h, cells: new Array(w * d * h).fill('#c4563f') }; spot = findSpot(l, spots(), SPOT); if (spot) break; }
      shown = { l, x: spot.x, y: spot.y }; setIsland(); upload(); $('walk').checked = true; dirty = true;
      return l.w + '×' + l.d + '×' + l.h + '（實心）'`);
    console.log('  　　上傳圖大小：' + made);
    await t.sleep(500);
    const speed = (fell = false) => t.js(`
      let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const kick = () => { for (const r of phys.items) { const b = r.body; PHYS.wake(b); b.v.set([rnd() - .5 + (b.home.x[0] - b.x[0]) * 1.5, rnd() - .5 + (b.home.x[1] - b.x[1]) * 1.5, 2.2]); b.w.set([rnd() * 6 - 3, rnd() * 6 - 3, rnd() * 6 - 3]); } }; // 往自己原位那一帶踢，才不會飛出島外被放回去停著
      const calc = [], step0 = PHYS.step; PHYS.step = (W, dt) => { const a = performance.now(), n = step0(W, dt); calc.push(performance.now() - a); return n; }; // 只算物理，不含重畫
      const cost = [], frames = [], idle = {}; let fewest = 99, last = performance.now(), start = last, next = 0, kicked = 0; const old = physStep;
      const g = phys.girl.g, walked0 = g.travelled, falls0 = g.falls; let path = 0, was = [...g.bodies[g.index.pelvis].x];
      physStep = sec => { const a = performance.now(); old(sec); cost.push(performance.now() - a); const now = phys.girl.g.bodies[phys.girl.g.index.pelvis].x, d = Math.hypot(now[0] - was[0], now[1] - was[1]); if (d < .2) path += d; was = [...now]; };
      await new Promise(done => { const f = now => { if (now >= next) { kick(); next = now + 700; kicked = 0; } frames.push(now - last); last = now;
        if (++kicked > 2) { const busy = phys.items.filter(r => r.moved && !r.body.asleep); fewest = Math.min(fewest, busy.length); for (const r of phys.items) if (!busy.includes(r)) { const key = r.it.name + (r.body.asleep ? ' 睡著' : ' 算在原位') + ' 第 ' + Math.floor((now - start) / 1000) + ' 秒'; idle[key] = (idle[key] || 0) + 1; } } // 剛踢完的兩張畫面不算（物理還沒算到）
        if (${fell} && now - start > 3000 && !tipped) { tipped = true; const b = phys.trees.find(r => r.it.kind === 'tree').body; PHYS.wake(b); b.w.set([0, 6, 0]); }
        if (now - start < 8000) requestAnimationFrame(f); else done(); }; let tipped = false; kick(); next = performance.now() + 700; requestAnimationFrame(f); });
      const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      physStep = old; PHYS.step = step0; calc.sort((a, b) => a - b); frames.shift(); frames.sort((a, b) => a - b); cost.sort((a, b) => a - b);
      return { calc: calc[calc.length >> 1], calc95: calc[Math.floor(calc.length * .95)], trees: phys.trees.length, sway: Math.max(0, ...phys.trees.filter(r => r.body.root).map(r => r.body.root.tilt)), down: phys.trees.filter(r => r.body.broken).length, girl: { path, walked: phys.girl.g.travelled - walked0, falls: phys.girl.g.falls - falls0, mode: phys.girl.g.mode, moves: phys.girl.moves.map(m => m.why) }, fps: 1000 * frames.length / frames.reduce((s, v) => s + v, 0), worst: frames[Math.floor(frames.length * .95)], cost: cost[cost.length >> 1], cost95: cost[Math.floor(cost.length * .95)], fewest, idle, n: phys.items.length, nan: [...phys.items.map(r => r.body), ...phys.girl.g.bodies].some(b => [...b.x, ...b.v, ...b.q].some(v => !isFinite(v))) }`);
    const r = await speed();
    t.must(r.fps >= 30 && !r.nan && r.n === 5 && r.fewest === 5, '五樣東西一起翻滾加女孩走路，每秒至少 30 張（1440×900）', `每秒 ${r.fps.toFixed(1)} 張，95% 的畫面在 ${r.worst.toFixed(1)} 毫秒內；每張的物理加重畫中位數 ${r.cost.toFixed(1)} 毫秒、95% ${r.cost95.toFixed(1)} 毫秒；同時在動的最少 ${r.fewest} 樣（停著的畫面數 ${JSON.stringify(r.idle)}）`);
    t.must(r.girl.path > .5, '量速度的時候女孩真的在動', `8 秒內骨盆走過 ${r.girl.path.toFixed(2)} 公尺，沿小路前進 ${r.girl.walked.toFixed(2)} 公尺，跌 ${r.girl.falls} 次，最後 ${r.girl.mode}，放回小路 ${JSON.stringify(r.girl.moves)}`);
    await t.shot('perf.png');
    t.must(r.calc <= 8, '五樣東西一起翻滾加女孩走路（含四棵樹）：每個畫面的物理計算中位數不超過 8 毫秒', `${r.calc.toFixed(1)} 毫秒，95% ${r.calc95.toFixed(1)} 毫秒，樹 ${r.trees} 棵`);
    for (const [label, sel] of [['女孩', '{ girl: true }'], ['木箱', "{ item: itemOf('木箱') }"]]) {
      await t.js(`$('physReset').onclick(); openCard(${sel}); if (!$('arrows').checked) $('arrows').click();`); await t.sleep(400);
      const c = await speed(), seen = await t.js(`return { card: !$('card').hidden, arrows: document.querySelectorAll('#arrowLayer g').length }`);
      t.must(c.fps >= 30 && !c.nan && c.n === 5 && c.fewest === 5 && c.girl.path > .5 && seen.card && seen.arrows > 0, `開著${label}的公式卡和箭頭，每秒至少 30 張（1440×900）`, `每秒 ${c.fps.toFixed(1)} 張，95% 的畫面在 ${c.worst.toFixed(1)} 毫秒內；每張的物理加重畫中位數 ${c.cost.toFixed(1)} 毫秒；同時在動的最少 ${c.fewest} 樣（停著的畫面數 ${JSON.stringify(c.idle)}）；女孩骨盆走過 ${c.girl.path.toFixed(2)} 公尺；量完時畫面上 ${seen.arrows} 支箭頭`);
      await t.shot(label === '女孩' ? 'perf-card-girl.png' : 'perf-card-crate.png');
    }
    // 上傳的圖佔了大樹的位置，所以「五棵樹加大樹倒下」要拿掉圖，剩四樣東西
    await t.js(`closeCard(); removePicture(); $('physReset').onclick(); $('walk').checked = true`); await t.sleep(600);
    const f = await speed(true);
    t.must(f.fps >= 30 && !f.nan && f.n === 4 && f.trees === 5 && f.down >= 1 && f.sway > 0, '五棵樹在搖、四樣東西翻滾、女孩走路，再加大樹倒下：每秒至少 30 張', `每秒 ${f.fps.toFixed(1)} 張，95% 的畫面在 ${f.worst.toFixed(1)} 毫秒內；每張的物理加重畫中位數 ${f.cost.toFixed(1)} 毫秒；倒了 ${f.down} 棵`);
    t.must(f.calc <= 8, '同上：每個畫面的物理計算中位數不超過 8 毫秒', `${f.calc.toFixed(1)} 毫秒，95% ${f.calc95.toFixed(1)} 毫秒`);
    await t.shot('perf-tree.png');
    t.noErrors('量速度');
  },
};

const GROUPS = { free, momentum, slope, float, stack, sleeping, forces, chaos, time, mass, pendulum, arm, stand, walk, knock, tree };
if (process.argv[2] === 'browser') await browser(process.argv.slice(3));
if (process.argv[2] !== 'pure') { console.log('用法：node tests/physics.mjs pure [組名...] 或 browser <輸出資料夾> <舊版 index.html> [段名]'); process.exit(2); }
const wanted = process.argv.slice(3);
for (const name of wanted.length ? wanted : Object.keys(GROUPS)) {
  if (!GROUPS[name]) throw new Error('沒有這一組：' + name);
  console.log(`【${name}】`);
  const t = Date.now();
  GROUPS[name]();
  console.log(`  　　（${((Date.now() - t) / 1000).toFixed(1)} 秒）`);
}
console.log(bad.length ? `沒通過 ${bad.length} 項：\n` + bad.join('\n') : `全部通過（${checks} 項）`);
process.exitCode = bad.length ? 1 : 0;
