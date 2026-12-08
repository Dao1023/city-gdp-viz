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

  /* ---------- 派生：增速 ---------- */
  const gRaw = new Map(), gSmo = new Map(), pgArr = new Map();
  let LEVEL_FIX = 0;                      // 被判定为"单年数值不衔接"而剔除的观测数
  for (const c of CITIES) {
    const raw = new Array(YEARS.length).fill(null);
    const smo = new Array(YEARS.length).fill(null);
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
        raw[k] = Math.abs(g) > BROKEN ? null : g;
      }
    }
    for (let k = 0; k < YEARS.length; k++) {
      const a = raw[k - 2], b = raw[k - 1], d = raw[k];
      // 三年复合要求这三个年增速都有效，断裂会自动传导成空值
      smo[k] = (k >= 3 && a != null && b != null && d != null)
        ? Math.pow((1 + a) * (1 + b) * (1 + d), 1 / 3) - 1 : null;
    }
    gRaw.set(c.i, raw); gSmo.set(c.i, smo);
    pgArr.set(c.i, c.pg || []);
  }

  /* ---------- 状态 ---------- */
  const S = {
    k: 34,                 // 2024
    smooth: false,
    zero: false,
    pinned: [],            // adcode 数组，按加入顺序
    hover: null,
    card: null,
    playing: false,
    timer: null,
  };
  const MAX_PIN = 6;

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
  const growthOf = (id, k) => (S.smooth ? gSmo : gRaw).get(id)[k];

  /* ---------- 色阶 ---------- */
  const NEG = ['#08306b', '#08519c', '#2171b5', '#4292c6', '#6baed6', '#9ecae1', '#c6dbef', '#eff3ff'];
  const POS = ['#fee5d9', '#fcbba1', '#fc9272', '#fb6a4a', '#ef3b2c', '#cb181d', '#a50f15'];
  const MID = '#f7f7f7';
  const hex2rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgb2hex = a => '#' + a.map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
  const rampN = NEG.map(hex2rgb), rampP = POS.map(hex2rgb), midRGB = hex2rgb(MID);
  function blend(stops, t) {
    if (t <= 0) return rgb2hex(midRGB);
    const x = clamp(t, 0, 1) * (stops.length - 1), i = Math.floor(x), f = x - i;
    if (i >= stops.length - 1) return rgb2hex(stops[stops.length - 1]);
    const a = stops[i], b = stops[i + 1];
    return rgb2hex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
  }
  const colorFor = (t) => t >= 0 ? blend(rampP, t) : blend(rampN, -t);

  /* ---------- 当年统计 ---------- */
  function yearStats(k) {
    const rows = [];
    for (const c of CITIES) {
      const g = growthOf(c.i, k);
      if (g == null) continue;
      rows.push({ c, g });
    }
    rows.sort((a, b) => b.g - a.g);
    const gs = rows.map(r => r.g);
    const med = gs.length ? gs[Math.floor(gs.length / 2)] : null;
    // gs 是降序的：10 分位在尾部、90 分位在头部，用来给每年的色阶定自适应跨度
    const q10 = gs.length ? gs[Math.floor(0.90 * (gs.length - 1))] : null;
    const q90 = gs.length ? gs[Math.floor(0.10 * (gs.length - 1))] : null;
    let sum = 0, n = 0;
    for (const c of CITIES) { const v = c.v[k]; if (v != null) { sum += v; n++; } }
    return { rows, med, q10, q90, n, sum, min: rows[rows.length - 1], max: rows[0] };
  }

  /* ---------- 地图 ---------- */
  const mapSvg = document.getElementById('map');
  const pathOf = new Map();
  function buildMap() {
    const bg = svgEl('path', { d: (window.GEO_BG && window.GEO_BG.d) || '', class: 'bg' });
    mapSvg.appendChild(bg);
    const gCities = svgEl('g', {});
    mapSvg.appendChild(gCities);
    for (const c of CITIES) {
      const geo = G.cities[c.i];
      if (!geo) continue;
      const p = svgEl('path', { d: geo.d, class: 'city', 'data-id': c.i });
      p.addEventListener('mouseenter', () => onHoverCity(c.i, true));
      p.addEventListener('mouseleave', () => onHoverCity(null, true));
      p.addEventListener('click', () => togglePin(c.i));
      gCities.appendChild(p);
      pathOf.set(c.i, p);
    }
    const gLbl = svgEl('g', { id: 'maplabels' });
    mapSvg.appendChild(gLbl);
    // 收紧视窗：只框住城市层实际图形，避免 1000×780 里大量留白
    try {
      const bb = gCities.getBBox();
      if (bb.width > 1 && bb.height > 1) {
        mapSvg.setAttribute('viewBox', (bb.x - 8).toFixed(1) + ' ' + (bb.y - 8).toFixed(1) + ' ' +
          (bb.width + 16).toFixed(1) + ' ' + (bb.height + 16).toFixed(1));
      }
    } catch (e) { /* getBBox 需要布局，失败就用原 viewBox */ }
  }

  function onHoverCity(id, fromMap) {
    S.hover = id;
    renderCard(id || S.card);
    if (id) showTip(id); else hideTip();
    highlightMap();
    if (!fromMap) return;
  }

  const tip = document.getElementById('tip');
  function showTip(id) {
    const k = S.k, g = growthOf(id, k), c = byId.get(id);
    if (!c) return;
    tip.innerHTML = '<b>' + c.n + '</b><div class="tv">' + (g == null ? '无数据' : pct(g)) + '</div>' +
      '<div class="tm">' + YEARS[k] + ' 年 · GDP ' + gdpText(c.v[k]) + '</div>';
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
      const t = svgEl('text', { x: geo.cx, y: geo.cy, class: 'label' });
      t.textContent = c.n;
      gLbl.appendChild(t);
    }
  }

  /* ---------- 渲染：年份相关 ---------- */
  let stats = null;
  function render() {
    stats = yearStats(S.k);
    const center = S.zero ? 0 : (stats.med == null ? 0 : stats.med);
    // 跨度自适应：以当年 90 分位到中位数的距离为半幅，这样每一帧都能用满色阶，
    // 不会出现 1995 年（普遍 +25%）整图发白、2024 年（普遍 +5%）整图发红的情况。
    const spread = S.zero ? null : Math.max(0.02, Math.min(0.25, (stats.q90 == null ? 0.1 : stats.q90) - center));

    // 地图填色
    for (const [id, p] of pathOf) {
      const g = growthOf(id, S.k);
      if (g == null) { p.setAttribute('fill', '#e9e9e6'); continue; }
      let t;
      if (S.zero) t = g >= 0 ? g / 0.15 : g / 0.10;
      else t = (g - center) / spread;
      p.setAttribute('fill', colorFor(clamp(t, -1, 1)));
    }
    highlightMap();

    // 年份 UI
    document.getElementById('yearbig').textContent = YEARS[S.k];
    document.getElementById('yearhint').textContent = stats.n + ' 个城市有数据' + (S.smooth ? '（3 年复合）' : '');
    document.getElementById('slider').value = S.k;

    renderKPI();
    renderLegend(center, spread);
    renderRank();
    renderCard(S.card);
    renderChart();
    renderPicked();
  }

  function renderKPI() {
    const el = document.getElementById('kpis');
    const med = stats.med, mx = stats.max, mn = stats.min;
    const covAll = CITIES.length;
    el.innerHTML = [
      ['年份', YEARS[S.k], S.k === END ? '2025 为初核值，仅 263 城' : '口径：名义增速'],
      ['覆盖', stats.n + ' / ' + covAll, '样本合计 GDP ' + gdpText(stats.sum)],
      ['中位数增速', med == null ? '—' : pct(med), S.smooth ? '3 年复合，已平滑修订冲击' : '296 城中位数'],
      ['最快', mx ? pct(mx.g) : '—', mx ? mx.c.n + ' · ' + mx.c.p : ''],
    ].map(([k, v, s]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>').join('');
  }

  function renderLegend(center, spread) {
    const bar = document.getElementById('lgbar');
    bar.innerHTML = '';
    const N = 48, w = 240 / N;
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * 2 - 1;
      bar.appendChild(svgEl('rect', { x: (i * w).toFixed(2), y: 0, width: (w + .4).toFixed(2), height: 12, fill: colorFor(t) }));
    }
    document.getElementById('lgtitle').textContent = YEARS[S.k] + ' 年' + (S.zero ? '名义增速' : '增速 · 相对全国');
    document.getElementById('lgnote').textContent = S.zero
      ? '色阶以 0% 为中点：−10% 到 +15%'
      : '中点 ' + pct0(center == null ? 0 : center) + ' = 当年 ' + stats.n + ' 城增速中位数；两端 ≈ ' +
        pct0((center || 0) - (spread || 0)) + ' / ' + pct0((center || 0) + (spread || 0));
  }

  /* ---------- 排行 ---------- */
  function renderRank() {
    const box = document.getElementById('ranklist');
    const top = stats.rows.slice(0, 5);
    const bot = stats.rows.slice(-3).reverse();
    const maxAbs = Math.max(0.01, ...stats.rows.slice(0, 5).map(r => Math.abs(r.g)));
    const row = (r) => {
      const w = clamp(Math.abs(r.g) / maxAbs, 0, 1) * 100;
      const col = r.g >= 0 ? '#cb181d' : '#2171b5';
      return '<div class="rk' + (r.g < 0 ? ' neg' : '') + (S.pinned.includes(r.c.i) ? ' pin' : '') + '" data-id="' + r.c.i + '">' +
        '<span class="nm" title="' + r.c.p + r.c.n + '">' + r.c.n + '</span>' +
        '<span class="bar"><i style="width:' + w + '%;background:' + col + '"></i></span>' +
        '<span class="val">' + pct0(r.g) + '</span></div>';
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
    if (!id || !byId.has(id)) {
      const m = stats;
      el.innerHTML = '<div class="cn">' + YEARS[S.k] + ' 年的中国城市</div>' +
        '<div class="cp">把鼠标移到地图上，或点右侧排行里的城市</div>' +
        '<div class="rows">' +
        '<div class="row"><span>有数据城市</span><b>' + m.n + ' 个</b></div>' +
        '<div class="row"><span>增速中位数</span><b>' + (m.med == null ? '—' : pct(m.med)) + '</b></div>' +
        '<div class="row"><span>最快</span><b>' + (m.max ? m.max.c.n + ' ' + pct0(m.max.g) : '—') + '</b></div>' +
        '<div class="row"><span>最慢</span><b>' + (m.min ? m.min.c.n + ' ' + pct0(m.min.g) : '—') + '</b></div>' +
        '<div class="row"><span>样本合计 GDP</span><b>' + gdpText(m.sum) + '</b></div>' +
        '</div>';
      return;
    }
    const c = byId.get(id), k = S.k;
    const g = growthOf(id, k), gPrev = growthOf(id, k - 1);
    const pgv = (pgArr.get(id) || [])[k];
    const rank = stats.rows.findIndex(r => r.c.i === id) + 1;
    const totRank = CITIES.filter(x => x.v[k] != null).sort((a, b) => b.v[k] - a.v[k]).findIndex(x => x.i === id) + 1;
    el.innerHTML = '<div class="cn">' + c.n + '</div>' +
      '<div class="cp">' + c.p + (c.p !== c.n ? ' · ' : '') + YEARS[k] + ' 年</div>' +
      '<div class="cbig"><div class="lab">GDP 增速</div><div class="num">' + (g == null ? '—' : pct(g)) +
      (g == null ? '' : '<small>较上年</small>') + '</div></div>' +
      '<div class="rows">' +
      '<div class="row"><span>GDP 总量</span><b>' + gdpText(c.v[k]) + '</b></div>' +
      '<div class="row"><span>增速排名</span><b>' + (rank ? '第 ' + rank + ' / ' + stats.n : '—') + '</b></div>' +
      '<div class="row"><span>总量排名</span><b>' + (totRank ? '第 ' + totRank + ' / ' + stats.n : '—') + '</b></div>' +
      '<div class="row"><span>上年增速</span><b>' + (gPrev == null ? '—' : pct(gPrev)) + '</b></div>' +
      '<div class="row"><span>人均 GDP</span><b>' + (pgv == null ? '—' : pgv.toLocaleString('zh-CN') + ' 元') + '</b></div>' +
      '</div>';
  }

  /* ---------- 折线图 ---------- */
  const chart = document.getElementById('chart');
  const CW = 1000, CH = 300, M = { l: 46, r: 74, t: 14, b: 34 };
  const SERIES_COLORS = ['#00847e', '#e8871e', '#8d5a97', '#c0392b', '#2c7fb8', '#6b6b6b'];

  function nationalGrowth(k) {
    const lag = S.smooth ? 3 : 1;
    if (k - lag < 0) return null;
    let a = 0, b = 0;
    for (const c of CITIES) {
      const v0 = c.v[k - lag], v1 = c.v[k];
      if (v0 != null && v1 != null && v0 > 0) { a += v0; b += v1; }
    }
    if (!(a > 0)) return null;
    return lag === 3 ? Math.pow(b / a, 1 / 3) - 1 : b / a - 1;
  }

  function renderChart() {
    chart.innerHTML = '';
    const x0 = M.l, x1 = CW - M.r, y0 = M.t, y1 = CH - M.b;
    const yrs = [];
    for (let k = START; k <= END; k++) yrs.push(k);
    const xs = k => x0 + (k - START) / (END - START) * (x1 - x0);

    // y 域：用 2%–98% 分位裁掉普查年极端值（如保定 1995 +315%），否则整张图会被压平
    const vals = [];
    for (const c of CITIES) for (let k = START; k <= END; k++) { const g = growthOf(c.i, k); if (g != null) vals.push(g); }
    vals.sort((a, b) => a - b);
    const q = p => vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * (vals.length - 1))))] : 0;
    let vmax = Math.max(0.12, q(0.98)), vmin = Math.min(0, q(0.02));
    vmax = Math.ceil(vmax * 20) / 20; vmin = Math.floor(vmin * 20) / 20;

    // 裁剪：超出画布的折线不要画到标题里
    const defs = svgEl('defs', {});
    const cp = svgEl('clipPath', { id: 'plotclip' });
    cp.appendChild(svgEl('rect', { x: x0, y: y0 - 1, width: x1 - x0, height: y1 - y0 + 2 }));
    defs.appendChild(cp);
    chart.appendChild(defs);
    const gLines = svgEl('g', { 'clip-path': 'url(#plotclip)' });
    chart.appendChild(gLines);
    const ys = v => y1 - (v - vmin) / (vmax - vmin) * (y1 - y0);

    // 修订年竖带（2015/2016 相邻，只画一条带、一个标签）
    const gRev = svgEl('g', {});
    chart.appendChild(gRev);
    const BANDS = [[2004, '2004 一经普'], [2015.5, '2015–16 挤水分'], [2019, '2019 四经普']];
    for (const [yy, label] of BANDS) {
      const kk = YEARS.indexOf(Math.round(yy));   // 索引，不是年份
      if (kk < START || kk > END) continue;
      const cx = xs(kk);
      const bw = yy === 2015.5 ? 22 : 14;
      gRev.appendChild(svgEl('rect', { x: cx - bw / 2, y: y0, width: bw, height: y1 - y0, class: 'revband' }));
      const t = svgEl('text', { x: cx, y: y0 + 9, class: 'revlabel', 'text-anchor': 'middle' });
      t.textContent = label;
      gRev.appendChild(t);
    }

    // 网格 + y 轴
    const gGrid = svgEl('g', { class: 'grid' });
    chart.appendChild(gGrid);
    const step = (vmax - vmin) > 0.3 ? 0.1 : 0.05;
    for (let v = Math.ceil(vmin / step) * step; v <= vmax + 1e-9; v += step) {
      const y = ys(v);
      gGrid.appendChild(svgEl('line', { x1: x0, x2: x1, y1: y, y2: y }));
      const t = svgEl('text', { x: x0 - 8, y: y + 4, class: 'axis', 'text-anchor': 'end' });
      t.setAttribute('style', 'font:11px var(--sans);fill:#8a8a8a');
      t.textContent = Math.round(v * 100) + '%';
      chart.appendChild(t);
    }
    // 0 线
    if (vmin < 0) chart.appendChild(svgEl('line', { x1: x0, x2: x1, y1: ys(0), y2: ys(0), stroke: '#bdbdbd', 'stroke-width': 1 }));

    // x 轴
    for (let k = START; k <= END; k++) {
      if ((YEARS[k] - 1995) % 5 !== 0) continue;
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
    const endLabels = [];
    for (const s of drawn) {
      const d = pathFromSeries(s.g, xs, ys, START, END);
      if (!d) continue;
      const p = svgEl('path', { d, class: 'cityline', stroke: s.color });
      if (s.dashed) p.setAttribute('stroke-dasharray', '4 4');
      gLines.appendChild(p);
      const c = byId.get(s.id);
      const last = lastValid(s.g);
      if (last) endLabels.push({ y: ys(last.v), t: c.n, color: s.color });
    }

    // 全国线
    const nat = [];
    for (let k = START; k <= END; k++) nat.push(nationalGrowth(k));
    const natD = pathFromSeries(nat, xs, ys, START, END);
    if (natD) {
      gLines.appendChild(svgEl('path', { d: natD, class: 'natline' }));
      const nv = nat[nat.length - 1];
      if (nv != null) endLabels.push({ y: ys(nv), t: '全国样本', color: '#1a1a1a', bold: true });
    }

    // 右端标签：按 y 排序后推开，避免重叠
    endLabels.sort((a, b) => a.y - b.y);
    const GAP = 16;
    let prevY = -1e9;
    for (const L of endLabels) { L.y2 = Math.max(L.y, prevY + GAP); prevY = L.y2; }
    const over = prevY - y1;
    if (over > 0) for (const L of endLabels) L.y2 -= over;
    for (const L of endLabels) {
      const t = svgEl('text', { x: x1 + 7, y: L.y2 + 4, 'text-anchor': 'start' });
      t.setAttribute('style', 'font:' + (L.bold ? '600' : '500') + ' 10.5px var(--sans);fill:' + L.color);
      t.textContent = L.t;
      chart.appendChild(t);
    }

    // 悬停命中层
    const hit = svgEl('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, class: 'hit' });
    chart.appendChild(hit);
    const hov = svgEl('g', { id: 'chartov', style: 'pointer-events:none' });
    chart.appendChild(hov);
    hit.addEventListener('mousemove', ev => {
      const r = chart.getBoundingClientRect();
      const px = (ev.clientX - r.left) / r.width * CW;
      let k = Math.round(START + (px - x0) / (x1 - x0) * (END - START));
      k = clamp(k, START, END);
      drawHover(hov, k, xs, ys, drawn, nat);
    });
    hit.addEventListener('mouseleave', () => { hov.innerHTML = ''; });
    if (S.k >= START) drawHover(hov, S.k, xs, ys, drawn, nat, true);
  }

  function id2series(id) {
    const arr = [];
    for (let k = START; k <= END; k++) arr.push(growthOf(id, k));
    return arr;
  }
  function lastValid(arr) {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return { k: START + i, v: arr[i] };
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
  function drawHover(g, k, xs, ys, drawn, nat, quiet) {
    g.innerHTML = '';
    const x = xs(k);
    g.appendChild(svgEl('line', { x1: x, x2: x, y1: M.t, y2: CH - M.b, class: 'hoverline' }));
    const rows = [];
    const ng = nat[k - START];
    if (ng != null) rows.push({ n: '全国样本', v: ng, c: '#1a1a1a' });
    for (const s of drawn) {
      const v = s.g[k - START];
      if (v != null) rows.push({ n: byId.get(s.id).n, v, c: s.color });
    }
    if (rows.length) g.appendChild(svgEl('circle', { cx: x, cy: ys(rows[0].v), r: 4, class: 'dot', fill: '#1a1a1a' }));
    for (const s of drawn) {
      const v = s.g[k - START];
      if (v != null) g.appendChild(svgEl('circle', { cx: x, cy: ys(v), r: 3.5, class: 'dot', fill: s.color }));
    }
    // 年份小标签（首帧不画，避免与 x 轴刻度重叠）
    if (!quiet) {
      const yl = svgEl('text', { x: x, y: CH - M.b + 18, 'text-anchor': 'middle' });
      yl.setAttribute('style', 'font:600 11px var(--sans);fill:#1a1a1a');
      yl.textContent = YEARS[k];
      g.appendChild(yl);
    }
    // 数据框（仅鼠标悬停时显示，首帧只留一条定位线）
    if (quiet) return;
    const w = 132, h = 20 + rows.length * 17;
    const bx = clamp(x + 10, M.l, CW - M.r - w);
    g.appendChild(svgEl('rect', { x: bx, y: M.t + 2, width: w, height: h, rx: 4, class: 'tipbg' }));
    rows.forEach((r, i) => {
      const ty = M.t + 20 + i * 17;
      g.appendChild(svgEl('circle', { cx: bx + 10, cy: ty - 3.5, r: 3.5, fill: r.c }));
      const t1 = svgEl('text', { x: bx + 19, y: ty });
      t1.setAttribute('style', 'font:11px var(--sans);fill:#3d3d3d');
      t1.textContent = r.n.length > 6 ? r.n.slice(0, 6) : r.n;
      g.appendChild(t1);
      const t2 = svgEl('text', { x: bx + w - 9, y: ty, 'text-anchor': 'end' });
      t2.setAttribute('style', 'font:600 11px var(--sans);fill:#1a1a1a');
      t2.textContent = pct(r.v);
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
    S.k = clamp(k, START, END);
    render();
  }

  const slider = document.getElementById('slider');
  slider.min = START; slider.max = END; slider.value = S.k;
  slider.addEventListener('input', () => { pause(); setYear(+slider.value); });

  // 刻度
  const ticks = document.getElementById('ticks');
  for (let k = START; k <= END; k++) {
    if ((YEARS[k] - 1995) % 5 !== 0) continue;
    const s = document.createElement('span');
    s.style.left = ((k - START) / (END - START) * 100) + '%';
    s.textContent = YEARS[k];
    ticks.appendChild(s);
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
      const next = S.k >= END ? START : S.k + 1;
      setYear(next);
      tick();
    }, 820);
  }
  function pause() {
    S.playing = false;
    clearTimeout(S.timer);
    playIcon.setAttribute('d', 'M8 5v14l11-7z');
  }
  playBtn.addEventListener('click', () => S.playing ? pause() : play());
  document.getElementById('clear').addEventListener('click', () => {
    S.pinned = []; S.card = null; highlightMap(); renderCard(null); renderChart(); renderPicked();
  });
  document.getElementById('smooth').addEventListener('change', e => { S.smooth = e.target.checked; render(); });
  document.getElementById('zero').addEventListener('change', e => { S.zero = e.target.checked; render(); });

  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); S.playing ? pause() : play(); }
    else if (e.code === 'ArrowRight') { pause(); setYear(S.k + 1); }
    else if (e.code === 'ArrowLeft') { pause(); setYear(S.k - 1); }
    else if (e.code === 'Escape') { S.pinned = []; S.card = null; highlightMap(); renderCard(null); renderChart(); renderPicked(); }
  });

  /* ---------- 启动 ---------- */
  buildMap();
  render();
  // 首帧后把 1995→2024 快捷提示
  setTimeout(() => { document.getElementById('slider').value = S.k; }, 0);
})();
