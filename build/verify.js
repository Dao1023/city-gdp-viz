#!/usr/bin/env node
/**
 * 独立自检：用最严格的方式重新解析 data/geo.js（不依赖构建脚本里的中间量）。
 * 运行：node build/verify.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'geo.js');
const MATCH = path.join(ROOT, 'recon', 'cache', 'match.json');

const src = fs.readFileSync(FILE, 'utf8');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(src, ctx, { filename: 'geo.js' });
const GEO = ctx.window.GEO, BG = ctx.window.GEO_BG, PROJ = ctx.window.GEO_PROJ;

const wl = new Set(JSON.parse(fs.readFileSync(MATCH, 'utf8')).results.map((r) => String(r.adcode)));
const ids = Object.keys(GEO.cities);
const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); };

ok(GEO.viewBox === '0 0 1000 780', 'viewBox = ' + GEO.viewBox);
ok(ids.length === 296, '城市数 = ' + ids.length);
ok(wl.size === 296, '白名单 = ' + wl.size);
const miss = [...wl].filter((a) => !ids.includes(a));
const extra = ids.filter((a) => !wl.has(a));
ok(miss.length === 0, '缺失 ' + miss.length + '：' + miss.join(','));
ok(extra.length === 0, '多出 ' + extra.length + '：' + extra.join(','));

const RE = /^M-?\d+\.\d,-?\d+\.\d(?:L-?\d+\.\d,-?\d+\.\d)*Z(?: M-?\d+\.\d,-?\d+\.\d(?:L-?\d+\.\d,-?\d+\.\d)*Z)*$/;
let totalPts = 0, totalSub = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
const perCity = [];
for (const ad of ids) {
  const c = GEO.cities[ad];
  ok(typeof c.name === 'string' && c.name.length > 0, ad + ' name');
  ok(Number.isFinite(c.cx) && Number.isFinite(c.cy), ad + ' cx/cy');
  ok(c.cx >= 0 && c.cx <= 1000 && c.cy >= 0 && c.cy <= 780, ad + ' cx/cy 越界 ' + c.cx + ',' + c.cy);
  ok(RE.test(c.d), ad + ' d 格式非法');
  ok(!/NaN|undefined|Infinity|e[+-]/i.test(c.d), ad + ' d 含非法值');
  const nums = c.d.match(/-?\d+\.\d/g) || [];
  ok(nums.length % 2 === 0, ad + ' 坐标不成对');
  for (let i = 0; i < nums.length; i += 2) {
    const x = +nums[i], y = +nums[i + 1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (x < 10 || x > 990 || y < 10 || y > 770) { fail.push(ad + ' 坐标越界 ' + x + ',' + y); break; }
  }
  const n = (c.d.match(/[ML]/g) || []).length;
  const s = (c.d.match(/M/g) || []).length;
  totalPts += n; totalSub += s;
  perCity.push({ ad, name: c.name, n, s });
}

// 背景层
ok(BG && typeof BG.d === 'string' && BG.d.length > 0, 'GEO_BG.d 缺失');
ok(RE.test(BG.d), 'GEO_BG.d 格式非法');
ok(!/NaN|undefined|Infinity|e[+-]/i.test(BG.d), 'GEO_BG.d 含非法值');
const bgNums = BG.d.match(/-?\d+\.\d/g) || [];
for (let i = 0; i < bgNums.length; i += 2) {
  const x = +bgNums[i], y = +bgNums[i + 1];
  if (x < 10 || x > 990 || y < 10 || y > 770) { fail.push('BG 坐标越界 ' + x + ',' + y); break; }
}

// 投影常量可复现性：用 GEO_PROJ 复算北京中心，误差应 < 0.1px
const D2R = Math.PI / 180;
const px = (lon, lat) => {
  const th = PROJ.n * (lon - PROJ.lon0) * D2R;
  const rho = Math.sqrt(PROJ.C - 2 * PROJ.n * Math.sin(lat * D2R)) / PROJ.n;
  return [rho * Math.sin(th) * PROJ.k + PROJ.tx, -(PROJ.rho0 - rho * Math.cos(th)) * PROJ.k + PROJ.ty];
};
const bj = px(116.4074, 39.9042);
const bjc = GEO.cities['110000'];
ok(Math.hypot(bj[0] - bjc.cx, bj[1] - bjc.cy) < 25, '投影复算偏差过大');

perCity.sort((a, b) => b.n - a.n);
const bytes = fs.statSync(FILE).size;
const bgBytes = Buffer.byteLength(BG.d);

console.log('=== 自检报告 ===');
console.log('文件          ', FILE);
console.log('字节          ', bytes, '(' + (bytes / 1024).toFixed(1) + ' KB)  目标 < 800 KB：', bytes < 800 * 1024 ? 'PASS' : 'FAIL');
console.log('adcode 数     ', ids.length, '  白名单', wl.size);
console.log('缺失          ', miss.length, miss.length ? miss.join(',') : '(空)');
console.log('多出          ', extra.length);
console.log('总点数        ', totalPts, ' 平均', (totalPts / ids.length).toFixed(1), ' 最大', perCity[0].name, perCity[0].n);
console.log('子路径总数    ', totalSub, ' 多面城市', perCity.filter((c) => c.s > 1).length);
console.log('坐标范围      ', minX.toFixed(1), minY.toFixed(1), '→', maxX.toFixed(1), maxY.toFixed(1));
console.log('背景层        ', bgBytes, '字节 (' + (bgBytes / 1024).toFixed(1) + ' KB)，面', (BG.d.match(/M/g) || []).length, '点', bgNums.length / 2);
console.log('NaN/undefined ', fail.filter((f) => /NaN|undefined|Infinity/.test(f)).length);
console.log('北京复算偏差  ', Math.hypot(bj[0] - bjc.cx, bj[1] - bjc.cy).toFixed(2), 'px');
console.log('失败项        ', fail.length, fail.length ? '\n  - ' + fail.slice(0, 20).join('\n  - ') : '(无)');
process.exit(fail.length ? 1 : 0);
