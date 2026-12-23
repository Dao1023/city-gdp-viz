/* 中国城市 GDP 增速 · 交互
   数据：window.DATA（data/cities.js）  边界：window.GEO / window.GEO_BG（data/geo.js）
   无框架、无 CDN、手写 SVG。 */
(function () {
  'use strict';
  const D = window.DATA, G = window.GEO || { cities: {} };
  if (!D) { document.body.innerHTML = '<p style="padding:40px">数据文件加载失败。</p>'; return; }

  const YEARS = D.years;
  const CITIES = D.cities;
  const START = 5;                       // 1995
  const END = YEARS.length - 1;          // 2025
  const BROKEN = 0.6;                    // |名义增速| 超过 60% 视为口径断裂
  const byId = new Map(CITIES.map(c => [c.i, c]));
  // 已核实的口径切换年（不是增速事件）：阿克苏 2015→2016 由"全口径含石油作业区"
  // 改为"含一师不含石油"，水平值从 1199.9 亿掉到 792.7 亿，该年增速作废。
  const KNOWN_BREAK = { '阿克苏地区': { 2016: 1 } };

  /* ---------- 派生：逐年增速 ---------- */
  const gRaw = new Map(), pgArr = new Map(), badMap = new Map();
  let LEVEL_FIX = 0;                      // 被判定为"单年数值不衔接"而剔除的观测数
  for (const c of CITIES) {
    const raw = new Array(YEARS.length).fill(null);
    const bad = new Array(YEARS.length).fill(false);
    // 单年数值与前后两年都hooked不上（如宝鸡 2024 = 1234.7，而 2023/2025 都在 2640 上下），
    // 不是增速事件而是录入/口径错误，直接判为缺失，否则会同时伪造出 -53% 和 +114% 两个假信号。
    const v = c.v;
    for (let k = 1; k < YEARS.length - 1; k++) {
      const p = v[k - 1], q = v[k], n = v[k + 1];
      if (p == null || q == null || n == null || p <= 0 || n <= 0) continue;
      const lo = Math.min(p, n), hi = Math.max(p, n);
      if (q < 0.62 * lo || q > 1.6 * hi) { bad[k] = true; LEVEL_FIX++; }
    }
    for (let k = 0; k < YEARS.length; k++) {
      const a = v[k - 1], b = v[k];
      if (k > 0 && !bad[k] && !bad[k - 1] && a != null && a > 0 && b != null) {
        const g = b / a - 1;
        // |增速| > 60% 的极端跳变基本是统计口径断裂（区划调整、普查基数改写、个别年份录入错误），
        // 全样本仅 21 个观测（0.24%），一律按缺失处理，避免 315%/-53% 这类数字污染地图和排行。
        const kb = KNOWN_BREAK[c.n];
        raw[k] = (Math.abs(g) > BROKEN || (kb && kb[YEARS[k]])) ? null : g;
      }
    }
    gRaw.set(c.i, raw); badMap.set(c.i, bad);
    pgArr.set(c.i, c.pg || []);
  }

  /* ---------- 滑动窗口：N 年复合增速 CAGR ---------- */
  // 用首末年的水平值算 (b/a)^(1/N)-1，而不是把逐年增速连乘：中间年份的缺口不会拖累结果，
  // 口径也与官方"年均增长 X%"一致。窗口 1 年退化为逐年增速。
  const winCache = new Map();
  function cagrSeries(win) {
    let m = winCache.get(win);
    if (m) return m;
    m = new Map();
    for (const c of CITIES) {
      const v = c.v, bad = badMap.get(c.i), out = new Array(YEARS.length).fill(null);
      for (let k = win; k < YEARS.length; k++) {
        const a = v[k - win], b = v[k];
        if (a == null || b == null || a <= 0 || b <= 0) continue;
        if (bad[k - win] || bad[k]) continue;          // 端点本身是断裂值，不用它算窗口
        const g = Math.pow(b / a, 1 / win) - 1;
        const kb = KNOWN_BREAK[c.n];
        if (kb && kb[YEARS[k]]) continue;              // 窗口末年是已知口径切换年
        out[k] = Math.abs(g) > BROKEN ? null : g;
      }
      m.set(c.i, out);
    }
    winCache.set(win, m);
    return m;
  }

  /* ---------- 状态 ---------- */
  const S = {
    k: END,                // 2025（默认停在最新年份；切指标时再按各层范围自动 clamp）
    win: 3,                // 滑动窗口年数：3 表示截至当年的 3 年复合增速
    zero: false,           // 中点固定为 0
    cfg: { lo: null, mid: null, hi: null, cLo: '#08306b', cHi: '#cb181d', on: false },
    zoom: { s: 1, tx: 0, ty: 0 },
    moved: false,
    pinned: [],            // adcode 数组，按加入顺序
    hover: null,
    card: null,
    playing: false,
    timer: null,
  };
  const MAX_PIN = 6, MAX_WIN = 10;

  /* ---------- 工具 ---------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pct = v => (v * 100).toFixed(1) + '%';
  const pct0 = v => Math.round(v * 100) + '%';
  const svgEl = (n, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  function gdpText(v) {
    if (v == null) return '—';
    if (v >= 10000) return (v / 10000).toFixed(2) + ' 万亿';
    if (v >= 1000) return Math.round(v).toLocaleString('zh-CN') + ' 亿';
    return Math.round(v).toLocaleString('zh-CN') + ' 亿';
  }
  const growthOf = (id, k) => (S.win === 1 ? gRaw : cagrSeries(S.win)).get(id)[k];

  /* ---------- 指标 ---------- */
  const INCOME = window.INCOME || { cities: {}, refs: [] };
  const incomeArr = new Map(Object.entries(INCOME.cities || {}).map(([id, o]) => [id, o.v || []]));
  const HOUSE = window.HOUSE || {
    cities: {}, coverage: {}, area: 100, range: [2011, 2024], ratioRange: [2016, 2024],
    sourceUrl: '', sourceName: '年度二手房均价',
  };
  const houseArr = new Map(Object.entries(HOUSE.cities || {}).map(([id, o]) => [id, o.v || []]));
  const ratioArr = new Map(Object.entries(HOUSE.cities || {}).map(([id, o]) => [id, o.ratio || []]));
  const NEWHOUSE = window.NEWHOUSE || {
    cities: {}, coverage: {}, area: 100, range: [2024, 2025], ratioRange: [2024, 2025],
    sourceUrl: '', sourceName: '各市统计公报新房销售均价',
  };
  const newHouseArr = new Map(Object.entries(NEWHOUSE.cities || {}).map(([id, o]) => [id, o.v || []]));
  const newRatioArr = new Map(Object.entries(NEWHOUSE.cities || {}).map(([id, o]) => [id, o.ratio || []]));
  const METRICS = {
    growth: {
      name: 'GDP 增速', short: '增速', level: false, chartTitle: '增速轨迹',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为全国样本增速。',
      rankTitle: '当年增速', legendName: '名义增速', bigUnit: '',
      span: [START, END],
    },
    gdp: {
      name: 'GDP 总量', short: '总量', level: true, unit: '亿元',
      chartTitle: 'GDP 总量轨迹',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数。',
      rankTitle: '当年总量', legendName: 'GDP 总量（亿元）', bigUnit: '亿元',
      span: [START, END],
    },
    pgdp: {
      name: '人均 GDP', short: '人均GDP', level: true, unit: '元/人',
      chartTitle: '人均 GDP 轨迹',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数。',
      rankTitle: '当年人均 GDP', legendName: '人均 GDP（元）', bigUnit: '元',
      span: [YEARS.indexOf(2001), END],
    },
    income: {
      name: '人均可支配收入', short: '收入', level: true, unit: '元/人',
      chartTitle: '人均可支配收入轨迹',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数。',
      rankTitle: '当年人均可支配收入', legendName: '人均可支配收入（元）', bigUnit: '元',
      span: [YEARS.indexOf(2016), END],
    },
    price: {
      name: '房价（二手房均价）', short: '房价', level: true, unit: '元/㎡',
      chartTitle: '房价轨迹（二手房均价）',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数；2016 年前样本较少。',
      rankTitle: '当年房价', legendName: '二手房均价（元/㎡）', bigUnit: '元/㎡',
      span: [YEARS.indexOf(2011), YEARS.indexOf(2024)],
    },
    ratio: {
      name: '房价收入比', short: '房价收入比', level: true, unit: '年',
      chartTitle: '房价收入比轨迹',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数；100㎡ 总价 ÷ 当年人均可支配收入。',
      rankTitle: '当年房价收入比', legendName: '房价收入比（年）', bigUnit: '年 · 100㎡',
      span: [YEARS.indexOf(2016), YEARS.indexOf(2024)],
    },
    newhouse: {
      name: '新房均价（官方公报）', short: '新房均价', level: true, unit: '元/㎡',
      chartTitle: '新房均价轨迹（官方公报）',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数；仅 2024–2025 年官方统计公报的新建商品房均价（非二手房）。',
      rankTitle: '当年新房均价', legendName: '新房均价 · 官方公报（元/㎡）', bigUnit: '元/㎡ · 新房',
      span: [YEARS.indexOf(2024), YEARS.indexOf(2025)],
    },
    newratio: {
      name: '新房房价收入比（官方公报）', short: '新房房价收入比', level: true, unit: '年',
      chartTitle: '新房房价收入比轨迹（官方公报）',
      chartHint: '悬停任意城市即可加入对比；点击锁定，最多 6 条。黑线为当年样本中位数；100㎡ × 新房均价 ÷ 当年人均可支配收入，与二手房房价收入比不可比。',
      rankTitle: '当年新房房价收入比', legendName: '新房房价收入比（年）', bigUnit: '年 · 100㎡ · 新房',
      span: [YEARS.indexOf(2024), YEARS.indexOf(2025)],
    },
  };
  const METRIC_ORDER = ['growth', 'gdp', 'pgdp', 'income', 'price', 'ratio', 'newhouse', 'newratio'];
  let METRIC = 'growth';
  const metricMeta = () => METRICS[METRIC];
  const isLevel = () => metricMeta().level;

  function valOf(id, k) {
    if (METRIC === 'growth') return growthOf(id, k);
    if (METRIC === 'gdp') return byId.get(id).v[k];
    if (METRIC === 'pgdp') return (pgArr.get(id) || [])[k];
    if (METRIC === 'income') return (incomeArr.get(id) || [])[k];
    if (METRIC === 'price') return (houseArr.get(id) || [])[k];
    if (METRIC === 'ratio') return (ratioArr.get(id) || [])[k];
    if (METRIC === 'newhouse') return (newHouseArr.get(id) || [])[k];
    return (newRatioArr.get(id) || [])[k];
  }
  const fmtInt = v => Math.round(v).toLocaleString('zh-CN');
  function fmtValue(v) {
    if (v == null) return '—';
    if (METRIC === 'growth') return pct(v);
    if (METRIC === 'gdp') return gdpText(v);
    if (METRIC === 'price' || METRIC === 'newhouse') return fmtInt(v) + ' 元/㎡';
    if (METRIC === 'ratio' || METRIC === 'newratio') return v.toFixed(1) + ' 年';
    return fmtInt(v) + ' 元';
  }
  function fmtShort(v) {
    if (v == null) return '—';
    if (METRIC === 'growth') return pct0(v);
    if (METRIC === 'gdp') return gdpText(v).replace(' ', '');
    if (METRIC === 'price' || METRIC === 'newhouse') return v >= 10000 ? (v / 10000).toFixed(1) + '万' : fmtInt(v);
    if (METRIC === 'ratio' || METRIC === 'newratio') return v.toFixed(1) + '年';
    return v >= 10000 ? (v / 10000).toFixed(1) + '万' : fmtInt(v);
  }
  function fmtLegend(v) {
    if (v == null) return '—';
    if (METRIC === 'growth') return pct0(v);
    if (METRIC === 'gdp') return gdpText(v).replace(' ', '');
    if (METRIC === 'price' || METRIC === 'newhouse') return fmtInt(v);
    if (METRIC === 'ratio' || METRIC === 'newratio') return v.toFixed(1);
    return fmtInt(v);
  }
  function fmtBig(v) {
    if (v == null) return '—';
    if (METRIC === 'growth') return pct(v);
    if (METRIC === 'price' || METRIC === 'newhouse') return fmtInt(v);
    if (METRIC === 'ratio' || METRIC === 'newratio') return v.toFixed(1);
    return fmtInt(v);
  }
  function fmtAxis(v) {
    if (METRIC === 'growth') return Math.round(v * 100) + '%';
    if (METRIC === 'gdp') return v >= 10000 ? (v / 10000).toFixed(v % 10000 === 0 ? 0 : 1) + ' 万亿' : Math.round(v) + ' 亿';
    if (METRIC === 'price' || METRIC === 'newhouse') return v >= 10000 ? (v / 10000).toFixed(v % 10000 === 0 ? 0 : 1) + ' 万' : Math.round(v).toString();
    if (METRIC === 'ratio' || METRIC === 'newratio') return (Math.round(v * 10) / 10) + ' 年';
    return v >= 10000 ? (v / 10000).toFixed(1) + ' 万' : fmtInt(v);
  }
  function incomeInfo(id, k) {
    const o = INCOME.cities && INCOME.cities[id];
    return o ? { method: (o.m || [])[k] ?? 0, ref: (o.r || [])[k] } : { method: 0, ref: null };
  }
  function incomeNote(id, k) {
    const m = incomeInfo(id, k).method;
    return m === 1 ? '公报/数据库直报' : m === 2 ? '城乡加权估算' : '';
  }
  function sourceUrlFor(c, metric, year) {
    if (!c) return null;
    if (metric === 'pgdp') return (c.pgSrc && c.pgSrc[year]) || (year === 2025 && c.s && c.s.pgdp) || null;
    if (metric === 'growth' || metric === 'gdp') return (c.gdpSrc && c.gdpSrc[year]) || (year === 2025 && c.s && c.s.gdp) || null;
    return null;
  }
  function isPgEstimate(c, year) {
    return !!(c && Array.isArray(c.pgEst) && c.pgEst.indexOf(year) >= 0);
  }
  function houseLink() {
    const label = HOUSE.sourceName || '聚汇数据年度二手房均价 · Lucewood 公开快照';
    return HOUSE.sourceUrl
      ? '<a href="' + HOUSE.sourceUrl + '" target="_blank" rel="noopener">' + label + '</a>'
      : label;
  }
  function newHouseRec(id, k) {
    const o = NEWHOUSE.cities && NEWHOUSE.cities[id];
    return o && o.rec ? o.rec[YEARS[k]] || null : null;
  }
  function newHouseBasisLabel(rec) {
    return rec && rec.basis === 'reported_direct' ? '公报直接报告' : '销售额÷销售面积推算';
  }
  function newHouseScopeLabel(rec) {
    return rec && rec.scope === 'commodity_residential'
      ? '新建商品住宅口径'
      : '新建商品房全口径（含住宅、办公、商业）';
  }
  function newHouseLink(rec, year) {
    if (!rec || !rec.url) return NEWHOUSE.sourceName || '各市统计公报';
    return '<a href="' + rec.url + '" target="_blank" rel="noopener">' +
      (rec.publisher || '市统计局') + ' ' + year + ' 年统计公报</a>';
  }

  /* ---------- 色阶（两端可配置） ---------- */
  const NODATA = '#e9e9e6';
  const MID = [247, 247, 247];
  const hex2rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgb2hex = a => '#' + a.map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
  const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

  // 当前生效的色阶：两端数值、中点数值、两端颜色都可以被用户覆盖
  let SCALE = { lo: -0.1, mid: 0, hi: 0.1 };
  // 自动色阶：增速以当年中位数为中点、按 q90 距离取半幅；水平指标同理
  function autoScale(st) {
    const med = st.med == null ? 0 : st.med;
    if (!isLevel()) {
      const mid = S.zero ? 0 : med;
      // 自适应半幅：以当年 90 分位到中位数的距离为准，保证每一帧都能用满色阶
      const auto = S.zero ? 0.15 : Math.max(0.02, Math.min(0.25, (st.q90 == null ? 0.1 : st.q90) - med));
      return { lo: S.zero ? -0.10 : mid - auto, mid, hi: mid + auto };
    }
    // 水平指标沿用同一套红蓝中位色阶，半幅按当年 90 分位与中位数之差（元/亿元）计算
    const mid = med;
    const auto = Math.max(1, st.q90 == null ? Math.abs(mid) * 0.3 : Math.abs(st.q90 - med));
    let lo = Math.max(0, mid - auto);
    let hi = mid + auto;
    if (!(lo < mid)) lo = Math.max(0, mid - Math.max(1, mid * 0.02));
    if (!(lo < mid)) lo = mid - 1;
    if (!(hi > mid)) hi = mid + 1;
    return { lo, mid, hi };
  }
  function resolveScale(st) {
    const cfg = S.cfg;
    cfg.on = cfg.lo != null || cfg.mid != null || cfg.hi != null;
    const auto = autoScale(st);
    const mid = cfg.mid != null ? cfg.mid : auto.mid;
    let lo = cfg.lo != null ? cfg.lo : auto.lo;
    let hi = cfg.hi != null ? cfg.hi : auto.hi;
    if (isLevel()) lo = Math.max(0, lo);   // 水平指标低端不能低于 0
    if (!(lo < mid)) lo = Math.max(0, mid - Math.max(1e-4, Math.abs(mid) * 0.002));   // 中点必须严格落在两端之间，否则色阶会反向
    if (!(lo < mid)) lo = mid - 1;
    if (!(hi > mid)) hi = mid + Math.max(1e-4, Math.abs(mid) * 0.002);
    SCALE = { lo, mid, hi };
  }
  function colorAt(v) {
    if (v == null) return NODATA;
    const { lo, mid, hi } = SCALE;
    const cLo = hex2rgb(S.cfg.cLo), cHi = hex2rgb(S.cfg.cHi);
    if (v <= mid) {
      const f = clamp((v - lo) / (mid - lo), 0, 1);
      return rgb2hex(lerp3(cLo, MID, Math.pow(f, 0.8)));
    }
    const f = clamp((v - mid) / (hi - mid), 0, 1);
    return rgb2hex(lerp3(MID, cHi, Math.pow(f, 0.8)));
  }

  /* ---------- 当年统计 ---------- */
  function yearStats(k) {
    const rows = [];
    for (const c of CITIES) {
      const g = valOf(c.i, k);
      if (g == null) continue;
      rows.push({ c, g });
    }
    rows.sort((a, b) => b.g - a.g);
    const gs = rows.map(r => r.g);
    const med = gs.length ? gs[Math.floor(gs.length / 2)] : null;
    // gs 是降序的：10 分位在尾部、90 分位在头部，用来给每年的色阶定自适应跨度
    const q10 = gs.length ? gs[Math.floor(0.90 * (gs.length - 1))] : null;
    const q90 = gs.length ? gs[Math.floor(0.10 * (gs.length - 1))] : null;
    let sum = 0;
    for (const c of CITIES) { const v = c.v[k]; if (v != null) sum += v; }
    return { rows, med, q10, q90, n: rows.length, sum, min: rows[rows.length - 1], max: rows[0] };
  }

  /* ---------- 地图 ---------- */
  const mapSvg = document.getElementById('map');
  const pathOf = new Map();
  let zoomer = null;
  function buildMap() {
    zoomer = svgEl('g', { id: 'zoomer' });
    mapSvg.appendChild(zoomer);
    const bg = svgEl('path', { d: (window.GEO_BG && window.GEO_BG.d) || '', class: 'bg' });
    zoomer.appendChild(bg);
    const gCities = svgEl('g', {});
    zoomer.appendChild(gCities);
    for (const c of CITIES) {
      const geo = G.cities[c.i];
      if (!geo) continue;
      const p = svgEl('path', { d: geo.d, class: 'city', 'data-id': c.i });
      p.addEventListener('mouseenter', () => onHoverCity(c.i, true));
      p.addEventListener('mouseleave', () => onHoverCity(null, true));
      p.dataset.id = c.i;
      p.addEventListener('click', () => { if (S.moved) return; togglePin(c.i); });
      gCities.appendChild(p);
      pathOf.set(c.i, p);
    }
    const gLbl = svgEl('g', { id: 'maplabels' });
    zoomer.appendChild(gLbl);
    // 收紧视窗：只框住城市层实际图形，避免 1000×780 里大量留白
    try {
      const bb = gCities.getBBox();
      if (bb.width > 1 && bb.height > 1) {
        mapSvg.setAttribute('viewBox', (bb.x - 8).toFixed(1) + ' ' + (bb.y - 8).toFixed(1) + ' ' +
          (bb.width + 16).toFixed(1) + ' ' + (bb.height + 16).toFixed(1));
      }
    } catch (e) { /* getBBox 需要布局，失败就用原 viewBox */ }
  }

  /* ---------- 缩放 / 平移 ---------- */
  function applyZoom() {
    const z = S.zoom;
    zoomer.setAttribute('transform', 'translate(' + z.tx.toFixed(2) + ',' + z.ty.toFixed(2) + ') scale(' + z.s.toFixed(4) + ')');
    const gLbl = document.getElementById('maplabels');
    if (gLbl) for (const t of gLbl.querySelectorAll('.label')) {
      const cx = +t.dataset.cx, cy = +t.dataset.cy;
      t.setAttribute('transform', 'translate(' + cx + ',' + cy + ') scale(' + (1 / z.s).toFixed(3) + ')');
    }
    const zl = document.getElementById('zoomlevel');
    if (zl) zl.textContent = z.s > 1.01 ? z.s.toFixed(1) + '×' : '';
  }
  function zoomAt(px, py, f) {
    const s0 = S.zoom.s, s1 = clamp(s0 * f, 1, 9);
    if (Math.abs(s1 - s0) < 1e-4) return;
    const k = s1 / s0;
    S.zoom.tx = px - (px - S.zoom.tx) * k;
    S.zoom.ty = py - (py - S.zoom.ty) * k;
    S.zoom.s = s1;
    if (s1 <= 1.0001) { S.zoom.s = 1; S.zoom.tx = 0; S.zoom.ty = 0; }
    applyZoom();
  }
  function zoomCenter(f) {
    const vb = mapSvg.viewBox.baseVal;
    zoomAt(vb.x + vb.width / 2, vb.y + vb.height / 2, f);
  }
  function zoomReset() { S.zoom = { s: 1, tx: 0, ty: 0 }; applyZoom(); }

  mapSvg.addEventListener('wheel', e => {
    // 已经在最小缩放、并且是往下滚 —— 交还给页面滚动，否则整页会被地图卡住
    if (S.zoom.s <= 1.0001 && e.deltaY > 0) return;
    e.preventDefault();
    const r = mapSvg.getBoundingClientRect(), vb = mapSvg.viewBox.baseVal;
    const px = vb.x + (e.clientX - r.left) / r.width * vb.width;
    const py = vb.y + (e.clientY - r.top) / r.height * vb.height;
    zoomAt(px, py, Math.pow(1.0012, -e.deltaY));
  }, { passive: false });
  mapSvg.addEventListener('dblclick', zoomReset);

  let drag = null;
  function onDragMove(e) {
    if (!drag) return;
    const r = mapSvg.getBoundingClientRect(), vb = mapSvg.viewBox.baseVal;
    const dx = (e.clientX - drag.x) / r.width * vb.width;
    const dy = (e.clientY - drag.y) / r.height * vb.height;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2.5) return;
    drag.moved = true; S.moved = true;
    mapSvg.classList.add('grabbing');
    S.zoom.tx = drag.tx + dx; S.zoom.ty = drag.ty + dy;
    applyZoom();
  }
  function onDragUp() {
    if (drag) { drag = null; }
    mapSvg.classList.remove('grabbing');
    setTimeout(() => { S.moved = false; }, 0);
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragUp);
  }
  mapSvg.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, tx: S.zoom.tx, ty: S.zoom.ty, moved: false };
    S.moved = false;
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragUp);
  });

  function onHoverCity(id, fromMap) {
    S.hover = id;
    renderCard(id || S.card);
    if (id) showTip(id); else hideTip();
    highlightMap();
    if (!fromMap) return;
  }

  const tip = document.getElementById('tip');
  function showTip(id) {
    const k = S.k, v = valOf(id, k), c = byId.get(id);
    if (!c) return;
    let sub;
    if (!isLevel()) {
      const span = S.win > 1 ? YEARS[Math.max(0, k - S.win + 1)] + '–' + YEARS[k] + ' 复合' : YEARS[k] + ' 年';
      sub = span + ' · GDP ' + gdpText(c.v[k]);
    } else {
      const rec = newHouseRec(id, k);
      const note = METRIC === 'income' ? incomeNote(id, k)
        : METRIC === 'ratio' ? '100㎡ 总价 ÷ 年人均收入'
          : METRIC === 'newhouse' ? '新建商品房均价（非二手房） · ' + (rec ? newHouseBasisLabel(rec) : '')
            : METRIC === 'newratio' ? '100㎡ × 新房均价 ÷ 年人均收入 · 与二手房不可比'
          : METRIC === 'pgdp' && isPgEstimate(c, YEARS[k]) ? '按 GDP÷常住人口推算' : '';
      sub = YEARS[k] + ' 年 · ' + metricMeta().name + (note ? ' · ' + note : '');
    }
    tip.innerHTML = '<b>' + c.n + '</b><div class="tv">' + (v == null ? '无数据' : fmtValue(v)) + '</div>' +
      '<div class="tm">' + sub + '</div>';
    tip.hidden = false;
  }
  function hideTip() { tip.hidden = true; }
  mapSvg.addEventListener('mousemove', e => {
    if (!S.hover) return;
    const r = mapSvg.getBoundingClientRect();
    tip.style.left = (e.clientX - r.left) + 'px';
    tip.style.top = (e.clientY - r.top) + 'px';
  });

  function highlightMap() {
    for (const [id, p] of pathOf) {
      const isPin = S.pinned.includes(id);
      p.classList.toggle('sel', isPin);
    }
    const gLbl = document.getElementById('maplabels');
    gLbl.innerHTML = '';
    for (const id of S.pinned) {
      const geo = G.cities[id], c = byId.get(id);
      if (!geo) continue;
      const t = svgEl('text', { x: 0, y: 0, class: 'label' });
      t.dataset.cx = geo.cx; t.dataset.cy = geo.cy;
      t.setAttribute('transform', 'translate(' + geo.cx + ',' + geo.cy + ') scale(' + (1 / S.zoom.s).toFixed(3) + ')');
      t.textContent = c.n;
      gLbl.appendChild(t);
    }
  }

  /* ---------- 渲染：年份相关 ---------- */
  let stats = null;
  function render() {
    stats = yearStats(S.k);
    resolveScale(stats);
    const meta = metricMeta();

    for (const [id, p] of pathOf) p.setAttribute('fill', colorAt(valOf(id, S.k)));
    highlightMap();

    // 年份 / 窗口 UI
    const w0 = Math.max(0, S.k - S.win + 1);
    document.getElementById('yearbig').textContent = YEARS[S.k];
    document.getElementById('yearhint').textContent = stats.n + ' 个城市有数据' +
      (!meta.level && S.win > 1 ? '（' + YEARS[w0] + '–' + YEARS[S.k] + ' 复合）' : '');
    const sliderEl = document.getElementById('slider');
    sliderEl.min = meta.span[0];
    sliderEl.max = meta.span[1];
    sliderEl.value = S.k;
    renderTicks();
    document.getElementById('winN').textContent = S.win;
    document.getElementById('winrange').textContent = !meta.level && S.win > 1
      ? YEARS[w0] + '–' + YEARS[S.k] + ' · 复合'
      : '逐年';
    // 窗口和“以 0 为中点”只对增速有意义
    document.querySelector('.winctl').hidden = meta.level;
    const zeroCtl = document.querySelector('.zeroctl');
    if (zeroCtl) zeroCtl.hidden = meta.level;
    for (const btn of document.querySelectorAll('.metricbtn')) {
      const on = btn.dataset.metric === METRIC;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    mapSvg.setAttribute('aria-label', YEARS[S.k] + ' 年各市' + meta.name + '地图');

    renderKPI();
    renderLegend();
    renderRank();
    renderCard(S.card);
    renderChart();
    renderPicked();
    syncSliderUI();
  }

  function renderKPI() {
    const el = document.getElementById('kpis');
    const med = stats.med, mx = stats.max;
    const w0 = Math.max(0, S.k - S.win + 1);
    const meta = metricMeta();
    let cells;
    if (!meta.level) {
      cells = [
        ['年份', YEARS[S.k], S.k === END ? '公报/面板补录，部分人均GDP为推算' : '口径：名义增速'],
        ['覆盖', stats.n + ' / ' + CITIES.length, '占全部地级单元 ' + Math.round(stats.n / CITIES.length * 100) + '%'],
        ['中位增速', med == null ? '—' : pct(med), S.win > 1 ? S.win + ' 年复合 · ' + YEARS[w0] + '–' + YEARS[S.k] : '当年中位数'],
        ['最快', mx ? pct(mx.g) : '—', mx ? mx.c.n + ' · ' + mx.c.p : ''],
      ];
    } else {
      const yearSub = METRIC === 'income' ? '全体居民 · 当年价'
        : METRIC === 'price' ? '年度二手房均价 · 当年价'
          : METRIC === 'ratio' ? '100㎡ 总价 ÷ 年人均收入'
            : METRIC === 'newhouse' ? '官方公报 · 新建商品房均价（非二手房）'
              : METRIC === 'newratio' ? '100㎡ × 新房均价 ÷ 年人均收入'
            : '当年价 · ' + meta.unit;
      cells = [
        ['年份', YEARS[S.k], yearSub],
        ['覆盖', stats.n + ' / ' + CITIES.length, '占全部地级单元 ' + Math.round(stats.n / CITIES.length * 100) + '%'],
        [meta.short + '中位数', med == null ? '—' : fmtValue(med), '当年中位数'],
        [meta.short + '最高', mx ? fmtValue(mx.g) : '—', mx ? mx.c.n + ' · ' + mx.c.p : ''],
      ];
    }
    el.innerHTML = cells.map(([k, v, s]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>').join('');
  }

  function renderLegend() {
    const bar = document.getElementById('lgbar');
    bar.innerHTML = '';
    const N = 48, w = 240 / N, L = SCALE;
    for (let i = 0; i < N; i++) {
      const v = L.lo + (L.hi - L.lo) * (i / (N - 1));
      bar.appendChild(svgEl('rect', { x: (i * w).toFixed(2), y: 0, width: (w + .4).toFixed(2), height: 12, fill: colorAt(v) }));
    }
    const meta = metricMeta();
    document.getElementById('lgtitle').textContent = !meta.level
      ? YEARS[S.k] + ' 年' + (S.win > 1 ? ' ' + S.win + ' 年复合增速' : '名义增速')
      : YEARS[S.k] + ' 年 ' + meta.legendName;
    document.getElementById('lgleft').textContent = fmtLegend(L.lo);
    document.getElementById('lgright').textContent = fmtLegend(L.hi);
    document.getElementById('lgnote').textContent = '中点 ' + fmtLegend(L.mid) +
      (S.cfg.on ? '（自定义）' : (!meta.level && S.zero ? '（以 0 为中点）'
        : '（= 当年 ' + stats.n + ' 城中位数，半幅自适应）'));
    const nodata = document.querySelector('.lg-nodata');
    if (nodata) {
      const label = METRIC === 'growth'
        ? '阿里地区、三沙市：无公开年度序列'
        : METRIC === 'pgdp'
          ? '灰色为当年无数据'
          : METRIC === 'income'
            ? '灰色：当年未发布或未覆盖（' + YEARS[S.k] + ' 年 ' + stats.n + ' 城）'
            : METRIC === 'price'
              ? '灰色：当年无观测（' + YEARS[S.k] + ' 年 ' + stats.n + ' 城）'
            : METRIC === 'ratio'
                ? '灰色：当年缺房价或收入（' + YEARS[S.k] + ' 年 ' + stats.n + ' 城）'
                : METRIC === 'newhouse'
                  ? '灰色：当年无官方公报样本（' + YEARS[S.k] + ' 年 ' + stats.n + ' 城）'
                  : METRIC === 'newratio'
                    ? '灰色：当年缺新房均价或收入（' + YEARS[S.k] + ' 年 ' + stats.n + ' 城）'
                    : '灰色为当年无数据';
      nodata.innerHTML = '<i></i>' + label;
    }
  }

  /* ---------- 排行 ---------- */
  function renderRank() {
    const box = document.getElementById('ranklist');
    const top = stats.rows.slice(0, 5);
    const bot = stats.rows.slice(-3).reverse();
    const maxAbs = Math.max(0.01, ...stats.rows.slice(0, 5).map(r => Math.abs(r.g)));
    const meta = metricMeta();
    const rankTitle = document.getElementById('rankTitle');
    if (rankTitle) rankTitle.textContent = meta.rankTitle;
    const row = (r) => {
      const w = clamp(Math.abs(r.g) / maxAbs, 0, 1) * 100;
      const above = meta.level ? (stats.med != null && r.g >= stats.med) : r.g >= 0;
      const col = above ? '#cb181d' : '#2171b5';
      return '<div class="rk' + (r.g < 0 ? ' neg' : '') + (S.pinned.includes(r.c.i) ? ' pin' : '') + '" data-id="' + r.c.i + '" title="' + fmtValue(r.g) + '">' +
        '<span class="nm" title="' + r.c.p + r.c.n + '">' + r.c.n + '</span>' +
        '<span class="bar"><i style="width:' + w + '%;background:' + col + '"></i></span>' +
        '<span class="val">' + fmtShort(r.g) + '</span></div>';
    };
    box.innerHTML = top.map(row).join('') +
      '<div style="height:1px;background:#e2e2e2;margin:6px 0"></div>' +
      bot.map(row).join('');
    box.querySelectorAll('.rk').forEach(el => {
      const id = el.getAttribute('data-id');
      el.addEventListener('click', () => togglePin(id));
      el.addEventListener('mouseenter', () => onHoverCity(id, false));
      el.addEventListener('mouseleave', () => onHoverCity(null, false));
    });
  }

  /* ---------- 卡片 ---------- */
  function renderCard(id) {
    const el = document.getElementById('card');
    const meta = metricMeta();
    if (!id || !byId.has(id)) {
      const m = stats;
      const rows = [
        '<div class="row"><span>有数据城市</span><b>' + m.n + ' 个</b></div>',
        meta.level
          ? '<div class="row"><span>' + meta.short + '中位数</span><b>' + (m.med == null ? '—' : fmtValue(m.med)) + '</b></div>'
          : '<div class="row"><span>增速中位数</span><b>' + (m.med == null ? '—' : pct(m.med)) + '</b></div>',
        '<div class="row"><span>' + (meta.level ? '最高' : '最快') + '</span><b>' + (m.max ? m.max.c.n + ' ' + fmtShort(m.max.g) : '—') + '</b></div>',
        '<div class="row"><span>' + (meta.level ? '最低' : '最慢') + '</span><b>' + (m.min ? m.min.c.n + ' ' + fmtShort(m.min.g) : '—') + '</b></div>',
        meta.level
          ? '<div class="row"><span>数据覆盖率</span><b>' + Math.round(m.n / CITIES.length * 100) + '%</b></div>'
          : '<div class="row"><span>样本合计 GDP</span><b>' + gdpText(m.sum) + '</b></div>',
      ].join('');
      const supp = D.supplement || {};
      const suppCounts = S.k === YEARS.length - 1
        ? { gdp: supp.gdp || 0, pgdp: supp.pgdp || 0, pgdpEstimated: supp.pgdpEstimated || 0 }
        : (supp.byYear || {})[YEARS[S.k]] || null;
      const suppFoot = suppCounts && (suppCounts.gdp || suppCounts.pgdp) && (METRIC === 'growth' || METRIC === 'gdp' || METRIC === 'pgdp')
        ? '<div class="src">' + YEARS[S.k] + ' 年补录：GDP ' + suppCounts.gdp + ' 城 · 人均 GDP ' + suppCounts.pgdp + ' 城'
          + (suppCounts.pgdpEstimated ? '（其中 ' + suppCounts.pgdpEstimated + ' 城按 GDP÷常住人口推算）' : '')
          + '；来源为各市统计公报与第一财经城市研究所宏观面板，不插值、不回推。</div>'
          + (METRIC === 'growth' && S.k === YEARS.length - 1 && (supp.byYear || {})[2022]
            ? '<div class="src">另由同一面板补齐 5 城 2022 年 GDP 历史基期（非新推算）；2025 年 3 年复合增速覆盖 334 / 335，仅和田地区仍缺。</div>'
            : '')
        : '';
      const foot = METRIC === 'price'
        ? '<div class="src">口径：年度二手房均价（当年价，观察值 2011–2024，不插值、不回推）。来源：' + houseLink() + '</div>'
        : METRIC === 'ratio'
          ? '<div class="src">口径：100㎡ × 当年二手房均价 ÷ 当年全体居民人均可支配收入（人均口径，不是官方发布口径）；缺失不补。</div>'
          : METRIC === 'newhouse'
            ? '<div class="src">口径：官方统计公报的新建商品房均价（非二手房；全口径含住宅、办公、商业，仅萍乡 2025 为商品住宅口径；147 条中 144 条为销售额÷销售面积推算、3 条为直接报告）。来源：各市统计公报，逐城原文见选中城市卡片；2024 年 76 城、2025 年 71 城。</div>'
            : METRIC === 'newratio'
              ? '<div class="src">口径：100㎡ × 当年新房均价 ÷ 当年全体居民人均可支配收入（人均口径，不是官方发布口径；与二手房房价收入比不可比）。仅新房均价与收入均有值才计算；缺失不补。</div>'
              : suppFoot;
      el.innerHTML = '<div class="cn">' + YEARS[S.k] + ' 年的中国城市</div>' +
        '<div class="cp">' + meta.name + ' · 把鼠标移到地图上，或点右侧排行里的城市</div>' +
        '<div class="rows">' + rows + '</div>' + foot;
      return;
    }
    const c = byId.get(id), k = S.k;
    const v = valOf(id, k), vPrev = valOf(id, k - 1);
    const pgv = (pgArr.get(id) || [])[k];
    const incv = (incomeArr.get(id) || [])[k];
    const pricev = (houseArr.get(id) || [])[k];
    const ratiov = (ratioArr.get(id) || [])[k];
    const nhv = (newHouseArr.get(id) || [])[k];
    const nhr = newHouseRec(id, k);
    const nrat = (newRatioArr.get(id) || [])[k];
    const info = incomeInfo(id, k);
    const rank = stats.rows.findIndex(r => r.c.i === id) + 1;
    const gdpRows = CITIES.filter(x => x.v[k] != null).sort((a, b) => b.v[k] - a.v[k]);
    const totRank = gdpRows.findIndex(x => x.i === id) + 1;
    const big = v == null ? '—' : (meta.level ? fmtBig(v) : pct(v));
    const bigUnit = meta.level ? (meta.bigUnit || meta.unit) : '较上年';
    let rows;
    if (!meta.level) {
      rows = '<div class="row"><span>GDP 总量</span><b>' + (c.v[k] == null ? '—' : gdpText(c.v[k])) + '</b></div>' +
        '<div class="row"><span>增速排名</span><b>' + (rank ? '第 ' + rank + ' / ' + stats.n : '—') + '</b></div>' +
        '<div class="row"><span>总量排名</span><b>' + (totRank ? '第 ' + totRank + ' / ' + gdpRows.length : '—') + '</b></div>' +
        '<div class="row"><span>上年增速</span><b>' + (vPrev == null ? '—' : pct(vPrev)) + '</b></div>' +
        '<div class="row"><span>人均 GDP</span><b>' + (pgv == null ? '—' : fmtInt(pgv) + ' 元') + '</b></div>' +
        '<div class="row"><span>人均可支配收入</span><b>' + (incv == null ? '—' : fmtInt(incv) + ' 元') + '</b></div>';
    } else {
      rows = '<div class="row"><span>GDP 总量</span><b>' + (c.v[k] == null ? '—' : gdpText(c.v[k])) + '</b></div>' +
        '<div class="row"><span>' + meta.short + '排名</span><b>' + (rank ? '第 ' + rank + ' / ' + stats.n : '—') + '</b></div>' +
        '<div class="row"><span>全国中位数</span><b>' + (stats.med == null ? '—' : fmtValue(stats.med)) + '</b></div>' +
        '<div class="row"><span>较上年</span><b>' + (v == null || vPrev == null || vPrev <= 0 ? '—' : pct(v / vPrev - 1)) + '</b></div>' +
        (METRIC === 'pgdp' || METRIC === 'price' || METRIC === 'ratio' ? '' : '<div class="row"><span>人均 GDP</span><b>' + (pgv == null ? '—' : fmtInt(pgv) + ' 元') + '</b></div>') +
        (METRIC === 'income' ? '' : '<div class="row"><span>人均可支配收入</span><b>' + (incv == null ? '—' : fmtInt(incv) + ' 元') + '</b></div>') +
        (METRIC === 'price'
          ? '<div class="row"><span>房价收入比（100㎡）</span><b>' + (ratiov == null ? '—' : ratiov.toFixed(1) + ' 年') + '</b></div>'
          : '') +
        (METRIC === 'ratio'
          ? '<div class="row"><span>二手房均价</span><b>' + (pricev == null ? '—' : fmtInt(pricev) + ' 元/㎡') + '</b></div>' +
            '<div class="row"><span>100㎡ 总价</span><b>' + (pricev == null ? '—' : (pricev / 100).toFixed(1) + ' 万元') + '</b></div>'
          : '') +
        (METRIC === 'newhouse'
          ? '<div class="row"><span>新房房价收入比（100㎡）</span><b>' + (nrat == null ? '—' : nrat.toFixed(1) + ' 年') + '</b></div>' +
            '<div class="row"><span>100㎡ 总价（新房）</span><b>' + (nhv == null ? '—' : (nhv / 100).toFixed(1) + ' 万元') + '</b></div>'
          : '') +
        (METRIC === 'newratio'
          ? '<div class="row"><span>新房均价</span><b>' + (nhv == null ? '—' : fmtInt(nhv) + ' 元/㎡') + '</b></div>' +
            '<div class="row"><span>100㎡ 总价（新房）</span><b>' + (nhv == null ? '—' : (nhv / 100).toFixed(1) + ' 万元') + '</b></div>'
          : '');
    }
    const refUrl = INCOME.refs && INCOME.refs[info.ref];
    const refLabel = refUrl && refUrl.indexOf('datayicai') >= 0 ? '第一财经城市数据库' : '统计公报原文';
    let src = '';
    if (METRIC === 'growth' || METRIC === 'gdp' || METRIC === 'pgdp') {
      const sy = YEARS[k], suppUrl = sourceUrlFor(c, METRIC, sy);
      if (suppUrl) {
        const panel = suppUrl.indexOf('datayicai') >= 0;
        const est = METRIC === 'pgdp' && isPgEstimate(c, sy);
        const estNote = est && c.pgNote && c.pgNote[sy] || '';
        const pop2024 = estNote.indexOf('2024 年末') >= 0;
        const lead = est ? '按 GDP ÷ 年末常住人口推算（推算值，不是统计公报直报）' + (pop2024 ? '；2025 年末人口未公布，沿用 2024 年末人口' : '')
          : panel ? (METRIC === 'growth' ? 'GDP ' : '') + sy + ' 年数据为面板补充值'
            : sy + ' 年数据由统计公报补充';
        const linkLabel = panel ? '第一财经城市研究所宏观面板' : '查看公报原文';
        src = '<div class="src">' + lead + ' · <a href="' + suppUrl + '" target="_blank" rel="noopener">' + linkLabel + '</a></div>';
      }
      if (METRIC === 'growth' && sy === 2025 && c.gdpSrc && c.gdpSrc[2022]) {
        src += '<div class="src">3 年复合增速的 2022 年 GDP 基期由第一财经城市研究所宏观面板补缺（非新推算） · <a href="' + c.gdpSrc[2022] + '" target="_blank" rel="noopener">逐城来源</a></div>';
      }
    }
    if (!src && METRIC === 'income' && incv != null) {
      src = '<div class="src">来源：' + (refUrl
        ? '<a href="' + refUrl + '" target="_blank" rel="noopener">' + refLabel + '</a>'
        : '各市统计公报') + (incomeNote(id, k) ? ' · ' + incomeNote(id, k) : '') + '</div>';
    } else if (METRIC === 'price') {
      src = '<div class="src">来源：' + houseLink() + '</div>';
    } else if (METRIC === 'ratio') {
      src = '<div class="src">口径：100㎡ × 当年二手房均价 ÷ 当年全体居民人均可支配收入（人均口径，未按户均人口/套均面积折算；不是官方发布口径）。<br>房价：' + houseLink();
      if (incv != null) {
        src += ' · 收入：' + (refUrl
          ? '<a href="' + refUrl + '" target="_blank" rel="noopener">' + refLabel + '</a>'
          : '各市统计公报') + (incomeNote(id, k) ? '（' + incomeNote(id, k) + '）' : '');
      }
      src += '</div>';
    } else if (METRIC === 'newhouse') {
      src = '<div class="src">口径：新建商品房均价（非二手房；' + (nhr ? newHouseScopeLabel(nhr) : '官方公报口径') + '）' +
        (nhr ? ' · ' + newHouseBasisLabel(nhr) : '') + '。<br>来源：' +
        newHouseLink(nhr, YEARS[k]) + (nhr && nhr.retrieved ? ' · 抓取 ' + nhr.retrieved : '') + '</div>';
    } else if (METRIC === 'newratio') {
      src = '<div class="src">口径：100㎡ × 当年新房均价 ÷ 当年全体居民人均可支配收入（人均口径，未按户均人口/套均面积折算；不是官方发布口径；与二手房房价收入比不可比）。<br>新房：' +
        (nhr ? newHouseLink(nhr, YEARS[k]) + ' · ' + newHouseBasisLabel(nhr) + ' · ' + newHouseScopeLabel(nhr) : '当年无官方公报样本');
      if (incv != null) {
        src += ' · 收入：' + (refUrl
          ? '<a href="' + refUrl + '" target="_blank" rel="noopener">' + refLabel + '</a>'
          : '各市统计公报') + (incomeNote(id, k) ? '（' + incomeNote(id, k) + '）' : '');
      }
      src += '</div>';
    }
    el.innerHTML = '<div class="cn">' + c.n + '</div>' +
      '<div class="cp">' + c.p + ' · ' + YEARS[k] + ' 年</div>' +
      '<div class="cbig"><div class="lab">' + meta.name + '</div><div class="num">' + big +
      (v == null ? '' : '<small>' + bigUnit + '</small>') + '</div></div>' +
      '<div class="rows">' + rows + '</div>' + src;
  }

  /* ---------- 折线图 ---------- */
  const chart = document.getElementById('chart');
  const CW = 1000, CH = 300, M = { l: 46, r: 74, t: 14, b: 34 };
  const SERIES_COLORS = ['#00847e', '#e8871e', '#8d5a97', '#c0392b', '#2c7fb8', '#6b6b6b'];

  function nationalGrowth(k) {
    const lag = S.win;
    if (k - lag < 0) return null;
    let a = 0, b = 0;
    for (const c of CITIES) {
      const v0 = c.v[k - lag], v1 = c.v[k];
      if (v0 != null && v1 != null && v0 > 0) { a += v0; b += v1; }
    }
    if (!(a > 0)) return null;
    return Math.pow(b / a, 1 / lag) - 1;
  }

  function niceStep(range, count) {
    const raw = range / (count || 5);
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const f = raw / p;
    const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return n * p;
  }

  function medianAt(k) {
    const a = [];
    for (const c of CITIES) { const v = valOf(c.i, k); if (v != null) a.push(v); }
    if (!a.length) return null;
    a.sort((x, y) => x - y);
    const i = a.length >> 1;
    return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
  }

  function referenceValue(k) {
    return METRIC === 'growth' ? nationalGrowth(k) : medianAt(k);
  }

  function renderChart() {
    chart.innerHTML = '';
    const meta = metricMeta();
    const K0 = meta.span[0], K1 = meta.span[1];
    const titleEl = document.getElementById('chartTitle');
    const hintEl = document.getElementById('charthint');
    if (titleEl) titleEl.textContent = meta.chartTitle;
    if (hintEl) hintEl.textContent = meta.chartHint;
    chart.setAttribute('aria-label', meta.chartTitle + '折线图');

    const x0 = M.l, x1 = CW - M.r, y0 = M.t, y1 = CH - M.b;
    const xs = k => x0 + (k - K0) / (K1 - K0) * (x1 - x0);

    // y 域
    const vals = [];
    for (const c of CITIES) for (let k = K0; k <= K1; k++) { const v = valOf(c.i, k); if (v != null) vals.push(v); }
    if (!vals.length) {
      const t = svgEl('text', { x: CW / 2, y: CH / 2, 'text-anchor': 'middle' });
      t.setAttribute('style', 'font:13px var(--sans);fill:#9b9b9b');
      t.textContent = '该指标在这一时段没有数据';
      chart.appendChild(t);
      return;
    }
    vals.sort((a, b) => a - b);
    let vmin, vmax;
    if (!meta.level) {
      // 用 2%–98% 分位裁掉普查年极端值，否则整张图会被压平
      const q = p => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * (vals.length - 1))))];
      vmax = Math.max(0.12, q(0.98)); vmin = Math.min(0, q(0.02));
      vmax = Math.ceil(vmax * 20) / 20; vmin = Math.floor(vmin * 20) / 20;
    } else {
      vmin = vals[0]; vmax = vals[vals.length - 1];
      const pad = (vmax - vmin || Math.abs(vmax) || 1) * 0.06;
      vmin -= pad; vmax += pad;
      if (vals[0] >= 0) vmin = Math.max(0, vmin);
    }
    const ys = v => y1 - (v - vmin) / (vmax - vmin) * (y1 - y0);

    // 裁剪：超出画布的折线不要画到标题里
    const defs = svgEl('defs', {});
    const cp = svgEl('clipPath', { id: 'plotclip' });
    cp.appendChild(svgEl('rect', { x: x0, y: y0 - 1, width: x1 - x0, height: y1 - y0 + 2 }));
    defs.appendChild(cp);
    chart.appendChild(defs);
    const gLines = svgEl('g', { 'clip-path': 'url(#plotclip)' });
    chart.appendChild(gLines);

    // 修订年竖带只对增速有意义
    if (!meta.level) {
      const gRev = svgEl('g', {});
      chart.appendChild(gRev);
      const BANDS = [[2004, '2004 一经普'], [2015.5, '2015–16 挤水分'], [2019, '2019 四经普']];
      for (const [yy, label] of BANDS) {
        const kk = YEARS.indexOf(Math.round(yy));
        if (kk < K0 || kk > K1) continue;
        const cx = xs(kk);
        const bw = yy === 2015.5 ? 22 : 14;
        gRev.appendChild(svgEl('rect', { x: cx - bw / 2, y: y0, width: bw, height: y1 - y0, class: 'revband' }));
        const t = svgEl('text', { x: cx, y: y0 + 9, class: 'revlabel', 'text-anchor': 'middle' });
        t.textContent = label;
        gRev.appendChild(t);
      }
    }

    // 网格 + y 轴
    const gGrid = svgEl('g', { class: 'grid' });
    chart.appendChild(gGrid);
    const step = !meta.level
      ? ((vmax - vmin) > 0.3 ? 0.1 : 0.05)
      : niceStep(vmax - vmin);
    for (let v = Math.ceil(vmin / step) * step; v <= vmax + step * 1e-6; v += step) {
      const y = ys(v);
      gGrid.appendChild(svgEl('line', { x1: x0, x2: x1, y1: y, y2: y }));
      const t = svgEl('text', { x: x0 - 8, y: y + 4, class: 'axis', 'text-anchor': 'end' });
      t.setAttribute('style', 'font:11px var(--sans);fill:#8a8a8a');
      t.textContent = fmtAxis(v);
      chart.appendChild(t);
    }
    // 0 线只对增速有意义
    if (!meta.level && vmin < 0) chart.appendChild(svgEl('line', { x1: x0, x2: x1, y1: ys(0), y2: ys(0), stroke: '#bdbdbd', 'stroke-width': 1 }));

    // x 轴
    const span = K1 - K0 + 1;
    for (let k = K0; k <= K1; k++) {
      const on = span <= 3 ? true : span <= 26 ? ((YEARS[k] - YEARS[K0]) % 2 === 0) : ((YEARS[k] - YEARS[K0]) % 5 === 0);
      if (!on) continue;
      const x = xs(k);
      chart.appendChild(svgEl('line', { x1: x, x2: x, y1: y0, y2: y1, stroke: '#f4f4f4' }));
      const t = svgEl('text', { x: x, y: y1 + 18, class: 'axis', 'text-anchor': 'middle' });
      t.setAttribute('style', 'font:11px var(--sans);fill:#8a8a8a');
      t.textContent = YEARS[k];
      chart.appendChild(t);
    }
    chart.appendChild(svgEl('line', { x1: x0, x2: x1, y1: y1, y2: y1, stroke: '#cfcfcf' }));

    // 城市线
    const drawn = [];
    for (const id of S.pinned) {
      const g = id2series(id);
      if (!g) continue;
      drawn.push({ id, g, color: SERIES_COLORS[drawn.length % SERIES_COLORS.length] });
    }
    if (S.hover && !S.pinned.includes(S.hover)) {
      const g = id2series(S.hover);
      if (g) drawn.push({ id: S.hover, g, color: '#b9b9b9', dashed: true });
    }
    const endLabels = [], lineEls = new Map(), labelEls = [];
    for (const s of drawn) {
      const d = pathFromSeries(s.g, xs, ys, K0, K1);
      if (!d) continue;
      const p = svgEl('path', { d, class: 'cityline', stroke: s.color });
      if (s.dashed) p.setAttribute('stroke-dasharray', '4 4');
      gLines.appendChild(p);
      lineEls.set(s.id, p);
      const c = byId.get(s.id);
      const last = lastValid(s.g, K0);
      if (last) endLabels.push({ y: ys(last.v), t: c.n, color: s.color, id: s.id });
    }

    // 参考线：增速用全国样本，水平指标用当年样本中位
    const nat = [];
    for (let k = K0; k <= K1; k++) nat.push(referenceValue(k));
    const natD = pathFromSeries(nat, xs, ys, K0, K1);
    if (natD) {
      const np = svgEl('path', { d: natD, class: 'natline' });
      gLines.appendChild(np);
      lineEls.set('nat', np);
      const lastNat = lastValid(nat, K0);
      if (lastNat) endLabels.push({ y: ys(lastNat.v), t: meta.level ? '样本中位' : '全国样本', color: '#1a1a1a', bold: true, id: 'nat' });
    }

    // 右端标签：按 y 排序后推开，避免重叠
    endLabels.sort((a, b) => a.y - b.y);
    const GAP = 16;
    let prevY = -1e9;
    for (const L of endLabels) { L.y2 = Math.max(L.y, prevY + GAP); prevY = L.y2; }
    const over = prevY - y1;
    if (over > 0) for (const L of endLabels) L.y2 -= over;
    for (const L of endLabels) {
      const t = svgEl('text', { x: x1 + 7, y: L.y2 + 4, 'text-anchor': 'start', class: 'endlabel' });
      t.setAttribute('style', 'font:' + (L.bold ? '600' : '500') + ' 10.5px var(--sans);fill:' + L.color);
      t.textContent = L.t;
      chart.appendChild(t);
      labelEls.push({ id: L.id, el: t });
    }

    // 悬停命中层
    const hit = svgEl('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, class: 'hit' });
    chart.appendChild(hit);
    const hov = svgEl('g', { id: 'chartov', style: 'pointer-events:none' });
    chart.appendChild(hov);
    let emph = null;
    function setEmph(id) {
      if (id === emph) return;
      emph = id;
      for (const [sid, el] of lineEls) el.classList.toggle('dim', id != null && sid !== id);
      for (const L of labelEls) L.el.classList.toggle('dim', id != null && L.id !== id);
      if (id != null && lineEls.has(id)) gLines.appendChild(lineEls.get(id));
    }
    const pick = ev => {
      const r = chart.getBoundingClientRect();
      const px = (ev.clientX - r.left) / r.width * CW;
      const py = (ev.clientY - r.top) / r.height * CH;
      let k = Math.round(K0 + (px - x0) / (x1 - x0) * (K1 - K0));
      k = clamp(k, K0, K1);
      let best = null, bd = 16;
      const probe = (id, arr) => {
        const v = arr[k - K0];
        if (v == null) return;
        const d = Math.abs(py - ys(v));
        if (d < bd) { bd = d; best = id; }
      };
      probe('nat', nat);
      for (const s of drawn) probe(s.id, s.g);
      return { best, k };
    };
    hit.addEventListener('pointermove', ev => {
      const r = pick(ev);
      setEmph(r.best);
      drawHover(hov, r.k, xs, ys, drawn, nat, false, K0);
    });
    hit.addEventListener('pointerleave', () => { hov.innerHTML = ''; setEmph(null); });
    hit.addEventListener('pointercancel', () => { hov.innerHTML = ''; setEmph(null); });
    hit.addEventListener('pointerup', ev => {
      if (ev.pointerType !== 'mouse') setTimeout(() => { hov.innerHTML = ''; setEmph(null); }, 900);
    });
    if (S.k >= K0 && S.k <= K1) drawHover(hov, S.k, xs, ys, drawn, nat, true, K0);
  }

  function id2series(id) {
    const arr = [];
    const [K0, K1] = metricMeta().span;
    for (let k = K0; k <= K1; k++) arr.push(valOf(id, k));
    return arr;
  }
  function lastValid(arr, a) {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return { k: a + i, v: arr[i] };
    return null;
  }
  function pathFromSeries(arr, xs, ys, a, b) {
    let d = '', open = false;
    for (let k = a; k <= b; k++) {
      const v = arr[k - a];
      if (v == null) { open = false; continue; }
      d += (open ? 'L' : 'M') + xs(k).toFixed(1) + ',' + ys(v).toFixed(1);
      open = true;
    }
    return d || null;
  }
  function drawHover(g, k, xs, ys, drawn, nat, quiet, a) {
    g.innerHTML = '';
    const x = xs(k);
    g.appendChild(svgEl('line', { x1: x, x2: x, y1: M.t, y2: CH - M.b, class: 'hoverline' }));
    const rows = [];
    const ng = nat[k - a];
    if (ng != null) rows.push({ n: metricMeta().level ? '样本中位' : '全国样本', v: ng, c: '#1a1a1a' });
    for (const s of drawn) {
      const v = s.g[k - a];
      if (v != null) rows.push({ n: byId.get(s.id).n, v, c: s.color });
    }
    if (rows.length) g.appendChild(svgEl('circle', { cx: x, cy: ys(rows[0].v), r: 4, class: 'dot', fill: '#1a1a1a' }));
    for (const s of drawn) {
      const v = s.g[k - a];
      if (v != null) g.appendChild(svgEl('circle', { cx: x, cy: ys(v), r: 3.5, class: 'dot', fill: s.color }));
    }
    if (!quiet) {
      const yl = svgEl('text', { x: x, y: CH - M.b + 18, 'text-anchor': 'middle' });
      yl.setAttribute('style', 'font:600 11px var(--sans);fill:#1a1a1a');
      yl.textContent = YEARS[k];
      g.appendChild(yl);
    }
    if (quiet) return;
    const w = 150, h = 20 + rows.length * 17;
    const bx = clamp(x + 10, M.l, CW - M.r - w);
    g.appendChild(svgEl('rect', { x: bx, y: M.t + 2, width: w, height: h, rx: 4, class: 'tipbg' }));
    rows.forEach((r, i) => {
      const ty = M.t + 20 + i * 17;
      g.appendChild(svgEl('circle', { cx: bx + 10, cy: ty - 3.5, r: 3.5, fill: r.c }));
      const t1 = svgEl('text', { x: bx + 19, y: ty });
      t1.setAttribute('style', 'font:11px var(--sans);fill:#3d3d3d');
      t1.textContent = r.n.length > 8 ? r.n.slice(0, 8) : r.n;
      g.appendChild(t1);
      const t2 = svgEl('text', { x: bx + w - 9, y: ty, 'text-anchor': 'end' });
      t2.setAttribute('style', 'font:600 11px var(--sans);fill:#1a1a1a');
      t2.textContent = fmtValue(r.v);
      g.appendChild(t2);
    });
  }

  /* ---------- 对比条 ---------- */
  function renderPicked() {
    const box = document.getElementById('picked');
    if (!S.pinned.length) { box.innerHTML = '<span style="color:#9b9b9b;font-size:12.5px">尚未锁定任何城市</span>'; return; }
    box.innerHTML = S.pinned.map((id, i) => {
      const c = byId.get(id);
      return '<span class="pick" data-id="' + id + '"><i style="background:' + SERIES_COLORS[i % SERIES_COLORS.length] + '"></i>' + c.n + ' ×</span>';
    }).join('');
    box.querySelectorAll('.pick').forEach(el => el.addEventListener('click', () => togglePin(el.getAttribute('data-id'))));
  }

  /* ---------- 交互 ---------- */
  function togglePin(id) {
    const i = S.pinned.indexOf(id);
    if (i >= 0) S.pinned.splice(i, 1);
    else {
      S.pinned.push(id);
      if (S.pinned.length > MAX_PIN) S.pinned.shift();
    }
    S.card = S.pinned.length ? S.pinned[S.pinned.length - 1] : null;
    highlightMap(); renderCard(S.card); renderChart(); renderPicked(); renderRank();
  }

  function setYear(k) {
    const [a, b] = metricMeta().span;
    S.k = clamp(k, a, b);
    render();
  }

  const slider = document.getElementById('slider');
  slider.min = START; slider.max = END; slider.value = S.k;
  slider.addEventListener('input', () => { pause(); setYear(+slider.value); });

  // 刻度：随指标的时间范围重建
  const ticks = document.getElementById('ticks');
  let tickMetric = null;
  function renderTicks() {
    if (tickMetric === METRIC) return;
    tickMetric = METRIC;
    const [a, b] = metricMeta().span;
    const span = b - a;
    ticks.innerHTML = '';
    for (let k = a; k <= b; k++) {
      if (k !== b) {
        if (span > 15 && (YEARS[k] - YEARS[a]) % 5 !== 0) continue;
        if (span <= 15 && (YEARS[k] - YEARS[a]) % 2 !== 0) continue;
      }
      const s = document.createElement('span');
      s.style.left = ((k - a) / (b - a) * 100) + '%';
      s.textContent = YEARS[k];
      ticks.appendChild(s);
    }
  }

  const playBtn = document.getElementById('play');
  const playIcon = document.getElementById('playicon');
  function play() {
    if (S.playing) return;
    S.playing = true;
    playIcon.setAttribute('d', 'M6 5h4v14H6zm8 0h4v14h-4z');
    tick();
  }
  function tick() {
    clearTimeout(S.timer);
    S.timer = setTimeout(() => {
      if (!S.playing) return;
      const [a, b] = metricMeta().span;
      const next = S.k >= b ? a : S.k + 1;
      setYear(next);
      tick();
    }, 820);
  }
  function pause() {
    S.playing = false;
    clearTimeout(S.timer);
    playIcon.setAttribute('d', 'M8 5v14l11-7z');
  }
  function switchMetric(m) {
    if (!METRICS[m] || m === METRIC) return;
    pause();
    // 数值色阶按指标重置，自动重新适配；两端颜色保留用户选择
    S.cfg.lo = S.cfg.mid = S.cfg.hi = null;
    S.cfg.on = false;
    SLIDE_KEY = ''; SLIDE_DOM = null;
    METRIC = m;
    const [a, b] = metricMeta().span;
    if (S.k < a || S.k > b || yearStats(S.k).n === 0) {
      let target = clamp(S.k, a, b);
      if (yearStats(target).n === 0) {
        let best = null;
        for (let d = 1; d <= YEARS.length && best == null; d++) {
          for (const cand of [target + d, target - d]) {
            if (cand >= a && cand <= b && yearStats(cand).n > 0) { best = cand; break; }
          }
        }
        if (best != null) target = best;
      }
      S.k = target;
    }
    render();
  }
  playBtn.addEventListener('click', () => S.playing ? pause() : play());
  document.querySelectorAll('.metricbtn').forEach(btn => {
    btn.addEventListener('click', () => switchMetric(btn.dataset.metric));
  });
  document.getElementById('clear').addEventListener('click', () => {
    S.pinned = []; S.card = null; highlightMap(); renderCard(null); renderChart(); renderPicked();
  });
  // 滑动窗口
  const winSlider = document.getElementById('win');
  winSlider.min = 1; winSlider.max = MAX_WIN; winSlider.value = S.win;
  winSlider.addEventListener('input', () => { pause(); S.win = +winSlider.value; render(); });
  document.getElementById('zero').addEventListener('change', e => {
    S.zero = e.target.checked; S.cfg.mid = null; render();
  });

  /* ---------- 配色面板：三点拖动条 ---------- */
  const CFG_THUMBS = [['lo', 'cfsLo', 'cfsLoVal'], ['mid', 'cfsMid', 'cfsMidVal'], ['hi', 'cfsHi', 'cfsHiVal']];
  const SLIDE_MIN_GAP_FRAC = 0.015;
  let SLIDE_KEY = '', SLIDE_DOM = null;
  let cfgDrag = null, cfgRaf = 0;

  function sliderUnit() {
    return METRIC === 'growth' ? '%' : METRIC === 'gdp' ? '亿元'
      : METRIC === 'price' || METRIC === 'newhouse' ? '元/㎡'
        : METRIC === 'ratio' || METRIC === 'newratio' ? '年' : '元';
  }
  function fmtCfgValue(v) {
    if (v == null || !isFinite(v)) return '—';
    if (METRIC === 'growth') return (v * 100).toFixed(1);
    if (METRIC === 'ratio' || METRIC === 'newratio') return v.toFixed(1);
    return Math.round(v).toLocaleString('zh-CN');
  }
  function cfgStep(dom) {
    const span = dom.hi - dom.lo;
    if (METRIC === 'growth') return Math.max(0.0005, span / 100);
    if (METRIC === 'ratio' || METRIC === 'newratio') return Math.max(0.1, Math.round(span / 100 * 10) / 10);
    return Math.max(1, Math.round(span / 100));
  }
  // 拖动条的域：覆盖当年数据 min–max、自动色阶与已有自定义值；同一指标/年份内只扩不缩，
  // 这样用户把把手拖到数据范围外之后，下一次拖动不会把把手弹回原域。
  function sliderDomain(st) {
    const auto = autoScale(st);
    let lo, hi;
    if (st.rows.length) {
      lo = Math.min(st.rows[st.rows.length - 1].g, auto.lo);
      hi = Math.max(st.rows[0].g, auto.hi);
    } else {
      lo = auto.lo; hi = auto.hi;
    }
    const pad = Math.max((hi - lo) * 0.08, Math.abs(hi || 1) * 0.0011);
    lo -= pad; hi += pad;
    if (isLevel()) lo = Math.max(0, lo);
    if (S.cfg.lo != null) lo = Math.min(lo, S.cfg.lo);
    if (S.cfg.mid != null) { lo = Math.min(lo, S.cfg.mid); hi = Math.max(hi, S.cfg.mid); }
    if (S.cfg.hi != null) hi = Math.max(hi, S.cfg.hi);
    if (!(hi > lo)) hi = lo + 1;
    const key = METRIC + ':' + S.k;
    if (SLIDE_KEY === key && SLIDE_DOM) {
      lo = Math.min(lo, SLIDE_DOM.lo);
      hi = Math.max(hi, SLIDE_DOM.hi);
    }
    SLIDE_KEY = key;
    SLIDE_DOM = { lo, hi };
    return SLIDE_DOM;
  }
  const cfgPos = (v, dom) => clamp((v - dom.lo) / (dom.hi - dom.lo), 0, 1) * 100;

  function syncSliderUI() {
    const track = document.getElementById('cfsTrack');
    if (!track) return;
    const st = stats || yearStats(S.k);
    const dom = sliderDomain(st);
    const disabled = !(dom.hi > dom.lo) || st.n === 0;
    const unit = sliderUnit();
    const vals = { lo: SCALE.lo, mid: SCALE.mid, hi: SCALE.hi };
    const pLo = cfgPos(vals.lo, dom), pMid = cfgPos(vals.mid, dom), pHi = cfgPos(vals.hi, dom);
    const band = document.getElementById('cfsBand');
    if (band) {
      band.style.background = 'linear-gradient(90deg,' + S.cfg.cLo + ' 0%,' + S.cfg.cLo + ' ' +
        pLo.toFixed(2) + '%,#f7f7f7 ' + pMid.toFixed(2) + '%,' + S.cfg.cHi + ' ' + pHi.toFixed(2) + '%,' + S.cfg.cHi + ' 100%)';
    }
    for (const [key, id, outId] of CFG_THUMBS) {
      const el = document.getElementById(id);
      const out = document.getElementById(outId);
      if (el) {
        el.style.left = cfgPos(vals[key], dom).toFixed(2) + '%';
        el.setAttribute('aria-valuemin', dom.lo.toFixed(4));
        el.setAttribute('aria-valuemax', dom.hi.toFixed(4));
        el.setAttribute('aria-valuenow', vals[key].toFixed(4));
        el.setAttribute('aria-valuetext', fmtCfgValue(vals[key]) + unit);
        el.setAttribute('aria-disabled', disabled ? 'true' : 'false');
        el.classList.toggle('disabled', disabled);
      }
      if (out) out.textContent = disabled ? '—' : fmtCfgValue(vals[key]);
    }
    document.querySelectorAll('.cfgunit').forEach(u => { u.textContent = unit; });
    const state = document.getElementById('cfgState');
    if (state) state.textContent = S.cfg.on ? '自定义' : '自适应';
    const empty = document.getElementById('cfsEmpty');
    if (empty) empty.hidden = !disabled;
    track.setAttribute('data-disabled', disabled ? '1' : '0');
  }

  function initCfgFromScale() {
    if (S.cfg.lo == null || S.cfg.mid == null || S.cfg.hi == null) {
      S.cfg.lo = SCALE.lo; S.cfg.mid = SCALE.mid; S.cfg.hi = SCALE.hi;
      S.cfg.on = true;
    }
  }
  function commitCfg(kind, target, dom, immediate) {
    if (!(dom.hi > dom.lo)) return;
    const gap = Math.max((dom.hi - dom.lo) * SLIDE_MIN_GAP_FRAC, cfgStep(dom) * 0.5);
    let lo = S.cfg.lo, mid = S.cfg.mid, hi = S.cfg.hi;
    if (kind === 'lo') lo = clamp(target, dom.lo, mid - gap);
    else if (kind === 'mid') mid = clamp(target, lo + gap, hi - gap);
    else hi = clamp(target, mid + gap, dom.hi);
    if (isLevel()) {
      lo = Math.max(0, lo);
      if (mid <= lo) mid = lo + gap;
      if (hi <= mid) hi = mid + gap;
    }
    S.cfg.lo = lo; S.cfg.mid = mid; S.cfg.hi = hi; S.cfg.on = true;
    if (immediate) {
      if (cfgRaf) { cancelAnimationFrame(cfgRaf); cfgRaf = 0; }
      render();
    } else if (!cfgRaf) {
      cfgRaf = requestAnimationFrame(() => { cfgRaf = 0; render(); });
    }
  }
  function cfgTrackValue(clientX, dom) {
    const track = document.getElementById('cfsTrack');
    if (!track) return dom.mid;
    const r = track.getBoundingClientRect();
    const f = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    return dom.lo + f * (dom.hi - dom.lo);
  }
  function onCfgPointerDown(kind, e) {
    if (e.button != null && e.button !== 0) return;
    const st = stats || yearStats(S.k);
    if (st.n === 0) return;
    e.preventDefault(); e.stopPropagation();
    const dom = sliderDomain(st);
    initCfgFromScale();
    cfgDrag = { kind, dom, pointerId: e.pointerId };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* 老浏览器忽略 */ }
    document.body.classList.add('cfgdragging');
    commitCfg(kind, cfgTrackValue(e.clientX, dom), dom, false);
  }
  function onCfgPointerMove(e) {
    if (!cfgDrag) return;
    if (e.pointerId != null && e.pointerId !== cfgDrag.pointerId) return;
    e.preventDefault();
    commitCfg(cfgDrag.kind, cfgTrackValue(e.clientX, cfgDrag.dom), cfgDrag.dom, false);
  }
  function onCfgPointerUp() {
    if (!cfgDrag) return;
    cfgDrag = null;
    document.body.classList.remove('cfgdragging');
  }
  window.addEventListener('pointermove', onCfgPointerMove, { passive: false });
  window.addEventListener('pointerup', onCfgPointerUp);
  window.addEventListener('pointercancel', onCfgPointerUp);

  function onCfgKey(kind, e) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const st = stats || yearStats(S.k);
    if (st.n === 0) return;
    const dom = sliderDomain(st);
    initCfgFromScale();
    const step = cfgStep(dom) * (e.shiftKey ? 10 : 1);
    const cur = S.cfg[kind];
    let next = cur;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur - step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = cur + step;
    else if (e.key === 'Home') next = dom.lo;
    else if (e.key === 'End') next = dom.hi;
    e.preventDefault(); e.stopPropagation();
    commitCfg(kind, next, dom, true);
  }
  for (const [kind, id] of CFG_THUMBS) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.addEventListener('pointerdown', e => onCfgPointerDown(kind, e));
    el.addEventListener('keydown', e => onCfgKey(kind, e));
  }
  document.getElementById('cfgClo').addEventListener('input', e => { S.cfg.cLo = e.target.value; render(); });
  document.getElementById('cfgChi').addEventListener('input', e => { S.cfg.cHi = e.target.value; render(); });
  document.getElementById('cfgReset').addEventListener('click', () => {
    S.cfg = { lo: null, mid: null, hi: null, cLo: '#08306b', cHi: '#cb181d', on: false };
    SLIDE_KEY = ''; SLIDE_DOM = null;
    S.zero = false; document.getElementById('zero').checked = false;
    render();
  });
  document.getElementById('cfgbtn').addEventListener('click', () => {
    const p = document.getElementById('cfgpanel');
    p.hidden = !p.hidden;
  });
  document.getElementById('cfgClose').addEventListener('click', () => { document.getElementById('cfgpanel').hidden = true; });

  /* ---------- 缩放按钮 ---------- */
  document.getElementById('zin').addEventListener('click', () => zoomCenter(1.6));
  document.getElementById('zout').addEventListener('click', () => zoomCenter(1 / 1.6));
  document.getElementById('zreset').addEventListener('click', zoomReset);

  document.addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('[role=slider]')) return;
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); S.playing ? pause() : play(); }
    else if (e.code === 'ArrowRight') { pause(); setYear(S.k + 1); }
    else if (e.code === 'ArrowLeft') { pause(); setYear(S.k - 1); }
    else if (e.code === 'Escape') { S.pinned = []; S.card = null; highlightMap(); renderCard(null); renderChart(); renderPicked(); }
  });

  /* ---------- 2026 年前三季度（独立模块，不进年份动画） ---------- */
  function render2026() {
    const y = window.Y2026;
    const box = document.getElementById('y26');
    if (!y || !box || !y.cities || !y.cities.length) return;
    box.hidden = false;

    const pct = v => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');
    // 所有条共用一把尺子：分母取"全模块最大绝对值"与 6% 的较大者。
    // 若按当前列表的最大值归一，5.9% 与 5.6% 会看起来一样长，失去区分度。
    const all = y.cities.map(c => c.g).concat((y.provinces || []).map(p => p.g)).filter(v => v != null);
    const scale = Math.max(6, ...all.map(Math.abs));
    const bar = v => {
      const w = Math.max(3, Math.min(100, (Math.abs(v || 0) / scale) * 100));
      const col = v >= 0 ? '#cb181d' : '#2166ac';
      return '<i style="width:' + w.toFixed(1) + '%;background:' + col + '"></i>';
    };
    const row = c => {
      const t = c.n + '：2026 年 1–9 月' + (c.gdp != null ? ' GDP ' + c.gdp.toFixed(1) + ' 亿元' : '') +
        (c.g != null ? '，同比 ' + c.g.toFixed(1) + '%' : '') + (c.p ? '（' + c.p + '）' : '');
      return '<div class="y26row" title="' + t + '"><span class="nm">' + c.n + '</span>' +
        '<span class="bar">' + bar(c.g) + '</span>' +
        '<span class="val' + (c.g < 0 ? ' neg' : '') + '">' + pct(c.g) + '</span></div>';
    };

    const withG = y.cities.filter(c => c.g != null).sort((a, b) => b.g - a.g);
    const fast = withG.slice(0, 10), slow = withG.slice(-8).reverse();

    // 整省零覆盖的省份要点出来，否则读者会以为是数据错位
    const provTotal = {}, provHave = {};
    for (const c of window.DATA.cities) {
      provTotal[c.p] = (provTotal[c.p] || 0) + 1;
    }
    const seen = new Set(y.cities.filter(c => c.g != null).map(c => c.p));
    const zero = Object.keys(provTotal).filter(p => !seen.has(p));
    const gapEl = document.getElementById('y26gap');
    if (gapEl) gapEl.textContent = zero.length
      ? '整省尚无数据的省级单位（' + zero.length + '）：' + zero.join('、') + '。'
      : '';

    document.getElementById('y26hint').textContent =
      '已发布 ' + y.meta.n + ' / ' + y.meta.total + ' 个地级单元（' +
      Math.round(y.meta.n / y.meta.total * 100) + '%），其余城市 2026 年三季度数据尚未发布。';
    // 出处自检：逐条回抓原文核对数字，说明有多少条是"正文里能逐字找到"的
    const vf = {};
    for (const c of y.cities) vf[c.vf || '-'] = (vf[c.vf || '-'] || 0) + 1;
    const vfEl = document.getElementById('y26vf');
    if (vfEl) {
      const parts = [];
      if (vf.ok) parts.push(vf.ok + ' 条在政府原文正文里逐字核到');
      if (vf.file) parts.push(vf.file + ' 条出自 PDF/xlsx 附件');
      if (vf.blocked) parts.push(vf.blocked + ' 条所在页面为反爬拦截或前端渲染');
      if (vf.mismatch) parts.push(vf.mismatch + ' 条在页面正文中未检出（可能挂在附件里）');
      vfEl.textContent = '出处自检：' + parts.join('，') + '。每一条都附原文链接，可逐条点开核对。';
    }
    document.getElementById('y26fast').innerHTML = fast.map(row).join('');
    document.getElementById('y26slow').innerHTML = slow.map(row).join('');
    document.getElementById('y26prov').innerHTML = (y.provinces || []).slice(0, 12).map(p =>
      '<div class="y26row" title="' + p.n + '：1–9 月' + (p.gdp != null ? ' GDP ' + p.gdp.toFixed(0) + ' 亿元' : '') + '，同比 ' + p.g + '%">' +
      '<span class="nm">' + p.n + '</span><span class="bar">' + bar(p.g) + '</span>' +
      '<span class="val' + (p.g < 0 ? ' neg' : '') + '">' + pct(p.g) + '</span></div>').join('');
  }

  /* ---------- 启动 ---------- */
  buildMap();
  render();
  render2026();
  // 首帧后把 1995→2024 快捷提示
  setTimeout(() => { document.getElementById('slider').value = S.k; }, 0);
})();
