#!/usr/bin/env node
/**
 * city-gdp-viz / 边界数据构建
 * ---------------------------------------------------------------------------
 * 输入：阿里 DataV areas_v3 省界（{province_adcode}_full.json，含地级要素）
 *       + 100000_full.json（取 4 个直辖市与港澳台的省级面）
 * 输出：data/geo.js   -> window.GEO / window.GEO_BG / window.GEO_PROJ
 *       build/test_map.svg（肉眼核对用）
 *
 * 运行：node build/geo_build.js
 *       下载缓存到 build/cache/datav/（已 .gitignore，可重复运行，有缓存不重复下载）
 *       加 --refetch 强制重新下载
 *
 * 投影：Albers 等积圆锥（固定参数，前端画经纬网格必须用同一组常量）
 *       λ0 = 105°E   中央经线
 *       φ1 = 25°N    第一标准纬线
 *       φ2 = 47°N    第二标准纬线
 *       φ0 = 35°N    原点纬度
 *       R  = 1       球半径（无量纲，缩放时才定像素）
 *   公式：
 *       n  = (sinφ1 + sinφ2) / 2
 *       C  = cos²φ1 + 2n·sinφ1
 *       ρ  = sqrt(C − 2n·sinφ) / n
 *       ρ0 = sqrt(C − 2n·sinφ0) / n
 *       θ  = n·(λ − λ0)
 *       X  = ρ·sinθ
 *       Y  = −(ρ0 − ρ·cosθ)        ← y 轴翻转，SVG 向下为正
 *   投影后再等比缩放到 viewBox 1000×780，四周留 10px：
 *       k  = min((1000−2·10)/W, (780−2·10)/H)      W/H 为全部要素的投影包围盒
 *       px = X·k + tx,  py = Y·k + ty
 *   上述 n / C / ρ0 / k / tx / ty 同时写进 window.GEO_PROJ，前端直接复用即可。
 * ---------------------------------------------------------------------------
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(__dirname, 'cache', 'datav');
const OUT_JS = path.join(ROOT, 'data', 'geo.js');
const OUT_SVG = path.join(__dirname, 'test_map.svg');
const MATCH = path.join(ROOT, 'recon', 'cache', 'match.json');
const PREF = path.join(ROOT, 'recon', 'cache', 'datav', 'prefectures.json');

const REFETCH = process.argv.includes('--refetch');

/* ------------------------------ 参数 ------------------------------ */
const PROJ = { lon0: 105, phi1: 25, phi2: 47, phi0: 35, R: 1 };
const VIEW = { w: 1000, h: 780, pad: 10 };

const CITY_TOL = 0.35;      // 地级市 Douglas-Peucker 容差（viewBox 单位 = px）
const CITY_TOL_FALLBACK = 0.5;
const MIN_EXTRA_AREA = 1.5; // 非最大面：面积小于此值（px²）丢弃
const MIN_RING_PTS = 4;     // 非最大面：原始点数少于此值丢弃

const BG_TOL = 0.6;         // 背景层容差
const BG_MAX_POLYS = 200;   // 背景层只保留面积前 200 的面
const SIZE_TARGET = 800 * 1024;

const MUNI = ['110000', '120000', '310000', '500000']; // 直辖市：用省级面
const HMT = ['710000', '810000', '820000'];            // 港澳台：背景层用省级面

/* 三沙市（460300）是南海诸岛的散点，最南到 3.84°N、最东 117.84°E，共 112 个面。
 * 纳入包围盒会把整幅图压小约 27%（k 875 → 1200），而它在 0.35px 容差下几乎没有可视面积。
 * 默认排除，只影响取景；--with-sansha 可复现严格包含版本。 */
const WITH_SANSHA = process.argv.includes('--with-sansha');
const BG_SKIP = WITH_SANSHA ? new Set() : new Set(['460300']);

/* ---------------------------- 下载缓存 ---------------------------- */
async function download(ad) {
  const file = path.join(CACHE, ad + '.json');
  if (!REFETCH && fs.existsSync(file) && fs.statSync(file).size > 1024) return file;
  const url = `https://geo.datav.aliyun.com/areas_v3/bound/${ad}_full.json`;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'city-gdp-viz-geo/1.0' },
        signal: AbortSignal.timeout(45000),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      JSON.parse(buf.toString('utf8')); // 校验
      fs.writeFileSync(file, buf);
      console.log(`  ↓ ${ad} ${(buf.length / 1024).toFixed(0)} KB`);
      return file;
    } catch (e) {
      lastErr = e;
      if (attempt < 3) await new Promise((res) => setTimeout(res, 800 * attempt));
    }
  }
  throw new Error(`${ad} 下载失败：${lastErr.message}`);
}

/* ---------------------------- 投影 ---------------------------- */
const D2R = Math.PI / 180;
const _n = (Math.sin(PROJ.phi1 * D2R) + Math.sin(PROJ.phi2 * D2R)) / 2;
const _C = Math.cos(PROJ.phi1 * D2R) ** 2 + 2 * _n * Math.sin(PROJ.phi1 * D2R);
const _rho0 = Math.sqrt(_C - 2 * _n * Math.sin(PROJ.phi0 * D2R)) / _n;

function project(lon, lat) {
  const theta = _n * (lon - PROJ.lon0) * D2R;
  const rho = Math.sqrt(_C - 2 * _n * Math.sin(lat * D2R)) / _n;
  return [rho * Math.sin(theta), -(_rho0 - rho * Math.cos(theta))]; // y 取反 → SVG 向下为正
}

/* ---------------------------- 几何工具 ---------------------------- */
function ringArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** Douglas-Peucker：开放折线，返回保留点（含首尾） */
function dpOpen(pts, tol) {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  const tol2 = tol * tol;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const ax = pts[a][0], ay = pts[a][1];
    const dx = pts[b][0] - ax, dy = pts[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0], py = pts[i][1];
      let d2;
      if (len2 === 0) {
        const ex = px - ax, ey = py - ay; d2 = ex * ex + ey * ey;
      } else {
        let t = ((px - ax) * dx + (py - ay) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
        d2 = ex * ex + ey * ey;
      }
      if (d2 > maxD) { maxD = d2; idx = i; }
    }
    if (maxD > tol2 && idx > a && idx < b) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

/** 闭合环简化：在最远点处切成两段分别 DP，避免起点被“拉直” */
function dpRing(ring, tol) {
  // ring 首尾相同
  const n = ring.length;
  if (n <= 4) return ring.slice();
  const p0 = ring[0];
  let far = 1, maxD = -1;
  for (let i = 1; i < n - 1; i++) {
    const dx = ring[i][0] - p0[0], dy = ring[i][1] - p0[1];
    const d = dx * dx + dy * dy;
    if (d > maxD) { maxD = d; far = i; }
  }
  const a = dpOpen(ring.slice(0, far + 1), tol);
  const b = dpOpen(ring.slice(far), tol);
  const out = a.concat(b.slice(1));
  return out;
}

/** 射线法：点是否在多边形内 */
function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

/** 面积加权质心（对凹形可能在面外，调用方再兜底） */
function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    const f = p[0] * q[1] - q[0] * p[1];
    a += f; cx += (p[0] + q[0]) * f; cy += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sy = 0;
    for (const p of ring) { sx += p[0]; sy += p[1]; }
    return [sx / ring.length, sy / ring.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** 面内“极点”：网格采样，取离边界最远的内部点 */
function interiorPoint(ring) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  let best = null, bestD = -1;
  const G = 26;
  for (let i = 1; i < G; i++) {
    for (let j = 1; j < G; j++) {
      const x = minX + ((maxX - minX) * i) / G;
      const y = minY + ((maxY - minY) * j) / G;
      if (!pointInRing(x, y, ring)) continue;
      let d = Infinity;
      for (let k = 0, n = ring.length; k < n; k++) {
        const p = ring[k], q = ring[(k + 1) % n];
        const d2 = segDist2(x, y, p[0], p[1], q[0], q[1]);
        if (d2 < d) d = d2;
      }
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
  }
  return best || centroid(ring);
}

/* ---------------------------- 路径输出 ---------------------------- */
function num(v) {
  const s = v.toFixed(1);
  return s === '-0.0' ? '0.0' : s;
}
function ringToD(ring) {
  const pts = [];
  for (const p of ring) {
    const x = num(p[0]), y = num(p[1]);
    const last = pts[pts.length - 1];
    if (last && last[0] === x && last[1] === y) continue; // 四舍五入后重复点
    pts.push([x, y]);
  }
  // 首尾若重复（闭合环的末点）去掉
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) return '';
  let s = 'M' + pts[0][0] + ',' + pts[0][1];
  for (let i = 1; i < pts.length; i++) s += 'L' + pts[i][0] + ',' + pts[i][1];
  return s + 'Z';
}

/* ---------------------------- 数据装载 ---------------------------- */
function featurePolys(f) {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

/** 取每个面的外环（忽略洞：输出格式 M..Z 不支持洞） */
function polysOf(f) {
  return featurePolys(f).map((rings) => rings[0]).filter((r) => r && r.length >= 3);
}

async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  const pref = JSON.parse(fs.readFileSync(PREF, 'utf8'));
  const match = JSON.parse(fs.readFileSync(MATCH, 'utf8'));
  const whitelist = new Set(match.results.map((r) => String(r.adcode)));
  if (whitelist.size !== match.results.length) {
    throw new Error('白名单与匹配表数量不符：' + whitelist.size + ' vs ' + match.results.length);
  }

  const provCodes = Object.keys(pref); // 31 个省级（含 4 直辖市）
  const targets = provCodes.concat(HMT.filter((a) => a !== '710000')).concat(['100000']);
  console.log('下载/检查缓存：' + targets.length + ' 个文件');
  const files = {};
  for (const ad of targets) {
    try { files[ad] = await download(ad); }
    catch (e) {
      if (ad === '810000' || ad === '820000') { console.log('  ! ' + e.message + '（用省级面代替）'); files[ad] = null; }
      else throw e;
    }
  }

  /* ---- 白名单要素 ---- */
  const cityItems = new Map(); // adcode -> {name, center, polys}
  for (const pc of provCodes) {
    if (MUNI.includes(pc)) continue;
    const j = JSON.parse(fs.readFileSync(files[pc], 'utf8'));
    for (const f of j.features) {
      const ad = String(f.properties.adcode);
      if (!whitelist.has(ad)) continue;
      if (f.properties.level !== 'city') continue;
      cityItems.set(ad, { name: f.properties.name, center: f.properties.center, polys: polysOf(f) });
    }
  }
  // 直辖市：省级面
  const country = JSON.parse(fs.readFileSync(files['100000'], 'utf8'));
  const provFeature = new Map();
  for (const f of country.features) provFeature.set(String(f.properties.adcode), f);
  for (const ad of MUNI) {
    const f = provFeature.get(ad);
    if (!f) throw new Error('100000_full.json 缺少 ' + ad);
    cityItems.set(ad, { name: f.properties.name, center: f.properties.center, polys: polysOf(f) });
  }

  /* ---- 背景要素：非白名单的地级要素 + 港澳台省级面 ---- */
  const bgItems = [];
  for (const pc of provCodes) {
    if (MUNI.includes(pc)) continue;
    const j = JSON.parse(fs.readFileSync(files[pc], 'utf8'));
    for (const f of j.features) {
      const ad = String(f.properties.adcode);
      if (whitelist.has(ad)) continue;
      if (f.properties.level !== 'city') continue;
      bgItems.push({ ad, name: f.properties.name, polys: polysOf(f) });
    }
  }
  for (const ad of HMT) {
    const f = provFeature.get(ad);
    if (!f) continue;
    bgItems.push({ ad, name: f.properties.name, polys: polysOf(f) });
  }

  /* ---- 投影 + 全局包围盒 ---- */
  const allRings = [];
  for (const it of cityItems.values()) it.pRings = it.polys.map((r) => r.map((p) => project(p[0], p[1])));
  for (const it of bgItems) it.pRings = it.polys.map((r) => r.map((p) => project(p[0], p[1])));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const track = (rings) => {
    for (const r of rings) for (const [x, y] of r) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  };
  for (const it of cityItems.values()) track(it.pRings);
  for (const it of bgItems) { if (!BG_SKIP.has(it.ad)) track(it.pRings); }

  const bw = maxX - minX, bh = maxY - minY;
  const k = Math.min((VIEW.w - 2 * VIEW.pad) / bw, (VIEW.h - 2 * VIEW.pad) / bh);
  const tx = VIEW.pad + ((VIEW.w - 2 * VIEW.pad) - bw * k) / 2 - minX * k;
  const ty = VIEW.pad + ((VIEW.h - 2 * VIEW.pad) - bh * k) / 2 - minY * k;
  const toPx = (p) => [p[0] * k + tx, p[1] * k + ty];
  console.log(`投影包围盒 ${bw.toFixed(4)} × ${bh.toFixed(4)}  缩放 k=${k.toFixed(3)}`);

  /* ---- 生成城市 ---- */
  function buildCities(tol) {
    const out = new Map();
    let keptPolys = 0, droppedPolys = 0, pts = 0;
    for (const [ad, it] of cityItems) {
      const pxRings = it.pRings.map((r) => r.map(toPx));
      const polys = pxRings.map((r) => ({ r, area: ringArea(r), n: r.length }));
      polys.sort((a, b) => b.area - a.area);
      const keep = [];
      for (let i = 0; i < polys.length; i++) {
        const p = polys[i];
        if (i === 0) { keep.push(p); continue; }
        if (p.area < MIN_EXTRA_AREA || p.n < MIN_RING_PTS) { droppedPolys++; continue; }
        keep.push(p);
      }
      const parts = [];
      for (const p of keep) {
        const simple = dpRing(p.r, tol);
        const d = ringToD(simple);
        if (!d) continue;
        parts.push(d);
        pts += simple.length - 1;
      }
      keptPolys += parts.length;
      const mainRing = keep[0].r;
      let c = centroid(mainRing);
      if (!pointInRing(c[0], c[1], mainRing)) {
        const alt = it.center ? toPx(project(it.center[0], it.center[1])) : null;
        c = alt && pointInRing(alt[0], alt[1], mainRing) ? alt : interiorPoint(mainRing);
      }
      out.set(ad, { d: parts.join(' '), cx: c[0], cy: c[1], name: it.name });
    }
    return { out, keptPolys, droppedPolys, pts };
  }

  let cities = buildCities(CITY_TOL);
  console.log(`城市层 tol=${CITY_TOL}: 面 ${cities.keptPolys}（丢弃 ${cities.droppedPolys}），点 ${cities.pts}`);
  let cityJson = renderCities(cities.out);
  if (Buffer.byteLength(cityJson) > SIZE_TARGET) {
    console.log(`! 城市层 ${(Buffer.byteLength(cityJson) / 1024).toFixed(0)} KB 超过目标，改用 tol=${CITY_TOL_FALLBACK}`);
    cities = buildCities(CITY_TOL_FALLBACK);
    cityJson = renderCities(cities.out);
    console.log(`城市层 tol=${CITY_TOL_FALLBACK}: 面 ${cities.keptPolys}，点 ${cities.pts}`);
  }

  /* ---- 生成背景 ---- */
  const bgPolys = [];
  for (const it of bgItems) {
    if (BG_SKIP.has(it.ad)) continue;
    for (const r of it.pRings) {
      const px = r.map(toPx);
      bgPolys.push({ r: px, area: ringArea(px) });
    }
  }
  bgPolys.sort((a, b) => b.area - a.area);
  const bgKeep = bgPolys.slice(0, BG_MAX_POLYS);
  const bgParts = [];
  let bgPts = 0;
  for (const p of bgKeep) {
    const simple = dpRing(p.r, BG_TOL);
    const d = ringToD(simple);
    if (!d) continue;
    bgParts.push(d);
    bgPts += simple.length - 1;
  }
  const bgD = bgParts.join(' ');
  console.log(`背景层 tol=${BG_TOL}: 面 ${bgParts.length}/${bgPolys.length}，点 ${bgPts}，${(Buffer.byteLength(bgD) / 1024).toFixed(0)} KB`);

  /* ---- 写出 ---- */
  const projMeta = {
    lon0: PROJ.lon0, phi1: PROJ.phi1, phi2: PROJ.phi2, phi0: PROJ.phi0, R: PROJ.R,
    n: +_n.toFixed(10), C: +_C.toFixed(10), rho0: +_rho0.toFixed(10),
    k: +k.toFixed(6), tx: +tx.toFixed(4), ty: +ty.toFixed(4),
    width: VIEW.w, height: VIEW.h, pad: VIEW.pad,
  };
  const header =
    `/* 自动生成，勿手改。构建脚本 build/geo_build.js\n` +
    ` * 投影 Albers 等积圆锥：λ0=105°, φ1=25°, φ2=47°, φ0=35°, R=1；y 轴已翻转。\n` +
    ` * n=${_n.toFixed(6)} C=${_C.toFixed(6)} rho0=${_rho0.toFixed(6)} k=${k.toFixed(6)} tx=${tx.toFixed(2)} ty=${ty.toFixed(2)}\n` +
    ` * 像素坐标 = (X*k+tx, Y*k+ty)，X/Y 为上式投影坐标（Y 向下为正）。\n` +
    ` */\n`;
  const body =
    `window.GEO = {\n  viewBox: "0 0 ${VIEW.w} ${VIEW.h}",\n  cities: {\n` +
    cityJson +
    `  }\n};\n` +
    `window.GEO_BG = { d: ${JSON.stringify(bgD)} };\n` +
    `window.GEO_PROJ = ${JSON.stringify(projMeta)};\n`;
  fs.mkdirSync(path.dirname(OUT_JS), { recursive: true });
  fs.writeFileSync(OUT_JS, header + body);

  /* ---- 自检 ---- */
  const bytes = fs.statSync(OUT_JS).size;
  console.log(`\n输出 ${OUT_JS}`);
  console.log(`  字节 ${bytes} (${(bytes / 1024).toFixed(1)} KB)`);
  console.log(`  城市 ${cities.out.size} / 白名单 ${whitelist.size}`);
  const miss = [...whitelist].filter((a) => !cities.out.has(a));
  console.log(`  缺失 ${miss.length}${miss.length ? '：' + miss.join(',') : ''}`);

  const ptCounts = [...cities.out].map(([ad, c]) => ({ ad, name: c.name, n: (c.d.match(/[ML]/g) || []).length }));
  ptCounts.sort((a, b) => b.n - a.n);
  const totalPts = ptCounts.reduce((s, x) => s + x.n, 0);
  console.log(`  总点数 ${totalPts}，平均 ${(totalPts / ptCounts.length).toFixed(1)}，最大 ${ptCounts[0].name}(${ptCounts[0].ad}) ${ptCounts[0].n}`);
  console.log(`  点数最少 ${ptCounts[ptCounts.length - 1].name} ${ptCounts[ptCounts.length - 1].n}`);
  const bad = [];
  for (const [ad, c] of cities.out) {
    if (/NaN|undefined|Infinity|e[+-]/i.test(c.d)) bad.push(ad);
    if (!Number.isFinite(c.cx) || !Number.isFinite(c.cy)) bad.push(ad + ':cx');
    if (!c.d.startsWith('M')) bad.push(ad + ':d');
  }
  if (/NaN|undefined|Infinity|e[+-]/i.test(bgD)) bad.push('BG');
  console.log(`  异常值 ${bad.length}${bad.length ? '：' + bad.join(',') : ''}`);

  // 坐标是否越界（应落在 10..990 / 10..770）
  let ox = 0, oy = 0;
  for (const [ad, c] of cities.out) {
    for (const m of c.d.matchAll(/(-?\d+\.\d),(-?\d+\.\d)/g)) {
      const x = +m[1], y = +m[2];
      if (x < 9.9 || x > 990.1) ox++;
      if (y < 9.9 || y > 770.1) oy++;
    }
  }
  console.log(`  越界坐标 x:${ox} y:${oy}`);

  /* ---- 测试 SVG ---- */
  const red = new Set(['110000', '310000', '440100', '510100', '650100']);
  const paths = [...cities.out].map(([ad, c]) =>
    `<path d="${c.d}" fill="${red.has(ad) ? '#e02424' : '#d9d9d9'}" stroke="#fff" stroke-width="0.5"/>`
  ).join('\n');
  const labels = [...cities.out].filter(([ad]) => red.has(ad)).map(([ad, c]) => {
    const nums = c.d.match(/-?\d+\.\d/g).map(Number);
    let maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < nums.length; i += 2) {
      if (nums[i] < minX) minX = nums[i];
      if (nums[i] > maxX) maxX = nums[i];
      if (nums[i + 1] > maxY) maxY = nums[i + 1];
    }
    const x = ((minX + maxX) / 2).toFixed(1);
    return `<line x1="${x}" y1="${(maxY + 2).toFixed(1)}" x2="${x}" y2="${(maxY + 9).toFixed(1)}" stroke="#888" stroke-width="1"/>` +
      `<text x="${x}" y="${(maxY + 21).toFixed(1)}" font-size="12" font-family="Microsoft YaHei,sans-serif" text-anchor="middle" fill="#111" stroke="#fff" stroke-width="3" paint-order="stroke">${c.name}</text>`;
  }).join('\n');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 780" width="1000" height="780">\n` +
    `<rect width="1000" height="780" fill="#fff"/>\n` +
    `<path d="${bgD}" fill="#f2f2f2" stroke="#fff" stroke-width="0.4"/>\n` +
    paths + '\n' + labels + '\n</svg>\n';
  fs.writeFileSync(OUT_SVG, svg);
  console.log(`  测试图 ${OUT_SVG} (${(fs.statSync(OUT_SVG).size / 1024).toFixed(0)} KB)`);
  return { bytes, miss, totalPts, bgBytes: Buffer.byteLength(bgD) };
}

function renderCities(map) {
  const keys = [...map.keys()].sort();
  const lines = [];
  for (const ad of keys) {
    const c = map.get(ad);
    lines.push(`"${ad}":{"d":${JSON.stringify(c.d)},"cx":${num(c.cx)},"cy":${num(c.cy)},"name":${JSON.stringify(c.name)}}`);
  }
  return lines.join(',\n') + '\n';
}

main().catch((e) => { console.error('FAILED:', e.stack || e.message); process.exit(1); });
