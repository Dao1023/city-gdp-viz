const fs = require('fs');
const path = require('path');
const B = 'C:/Users/Dao/Code/dao1023/dsh-temp/city-gdp-viz/';
const OUT = B + 'recon/y2026/gdp_2026.json';

const raw = fs.readFileSync(B + 'data/cities.js', 'utf8');
const DATA = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
const datav = JSON.parse(fs.readFileSync(B + 'recon/cache/datav/prefectures.json', 'utf8'));

// --- adcode lookup by province name + unit name ---
const PROV_CODE = { 北京: '110000', 天津: '120000', 河北: '130000', 山西: '140000', 内蒙古: '150000', 辽宁: '210000', 吉林: '220000', 黑龙江: '230000', 上海: '310000', 江苏: '320000', 浙江: '330000', 安徽: '340000', 福建: '350000', 江西: '360000', 山东: '370000', 河南: '410000', 湖北: '420000', 湖南: '430000', 广东: '440000', 广西: '450000', 海南: '460000', 重庆: '500000', 四川: '510000', 贵州: '520000', 云南: '530000', 西藏: '540000', 陕西: '610000', 甘肃: '620000', 青海: '630000', 宁夏: '640000', 新疆: '650000' };
const norm = (s) => s.replace(/(土家族|苗族|藏族|羌族|彝族|布依族|侗族|哈尼族|壮族|傣族|白族|景颇族|傈僳族|回族|蒙古族|朝鲜族|柯尔克孜族|哈萨克族|维吾尔族|塔吉克族|自治州|自治区|地区|盟|市)/g, '');
const codeIndex = new Map();
const officialByCode = new Map();
for (const pc of Object.keys(datav)) {
  for (const ch of datav[pc].children || []) { codeIndex.set(norm(ch.name), ch.adcode); officialByCode.set(ch.adcode, ch.name); }
}

// --- verified data -------------------------------------------------
// Yunnan: source xlsx "2026年9月云南统计月报" sheet 州市GDP / 州市GDP增速
const YN_SRC = 'https://stats.yn.gov.cn/zwgk/zfxxgk/fdzdgknr/tjsj/sjjd_517/202611/P020261110521697458276.xlsx';
const YN_PUB = '2026-11-10';
const YN = [
  ['昆明', 6750.4989, 2.5], ['曲靖', 2679.3418, 2.0], ['玉溪', 2126.7071, 3.2],
  ['保山', 929.4479, 1.2], ['昭通', 1571.3903, 3.1], ['丽江', 519.6185, -1.2],
  ['普洱', 953.2464, 4.1], ['临沧', 761.2669, -2.5], ['楚雄', 1529.2022, 1.1],
  ['红河', 2355.5788, 2.3], ['文山', 1180.9737, 3.3], ['西双版纳', 673.6436, 2.5],
  ['大理', 1541.9764, 2.2], ['德宏', 501.6894, 5.2], ['怒江', 216.7552, 2.6],
  ['迪庆', 245.7241, 0.5],
];


// Yunnan H1 (1-6月) and Q1 (1-3月) from the same 月报 series
const YN_H1_SRC = 'https://stats.yn.gov.cn/zwgk/zfxxgk/fdzdgknr/tjsj/sjjd_517/202608/P020260804585663155362.xlsx';
const YN_H1_PUB = '2026-08-04';
const YN_Q1_SRC = 'https://stats.yn.gov.cn/zwgk/zfxxgk/fdzdgknr/tjsj/sjjd_517/202604/P020260622452673552337.xlsx';
const YN_Q1_PUB = '2026-04-29';
const YN_H1 = [
  ['昆明', 4517.9381, 2.6], ['曲靖', 1713.1327, 1.6], ['玉溪', 1431.8468, 3.5],
  ['保山', 639.5172, 3.1], ['昭通', 1018.3834, 4.0], ['丽江', 357.0214, 0.2],
  ['普洱', 594.8477, 4.5], ['临沧', 494.5113, -1.5], ['楚雄', 978.2566, -2.5],
  ['红河', 1582.3895, 3.7], ['文山', 797.0891, 3.7], ['西双版纳', 450.8809, 3.2],
  ['大理', 985.2878, 2.5], ['德宏', 359.6272, 5.6], ['怒江', 138.3095, 2.6],
  ['迪庆', 168.7613, 0.1],
];
const YN_Q1 = [
  ['昆明', 2235.3593, 3.2], ['曲靖', 794.2617, 1.0], ['玉溪', 659.652, 3.7],
  ['保山', 280.435, 2.2], ['昭通', 488.9996, 4.2], ['丽江', 176.77, 2.7],
  ['普洱', 267.943, 5.4], ['临沧', 224.8481, 0.1], ['楚雄', 484.7972, 0.2],
  ['红河', 758.6858, 4.0], ['文山', 375.6612, 5.0], ['西双版纳', 204.199996, 3.5],
  ['大理', 474.7314, 2.2], ['德宏', 177.0517, 5.3], ['怒江', 68.4197, 5.0],
  ['迪庆', 87.3339, 1.3],
];
const YN_PROV = { h1: [16217.198, 2.5], q1: [7754.2995, 2.99] };

// Guangxi: 5 city news releases
const GX = [
  ['柳州', 2419.90, 5.9, 'http://tjj.gxzf.gov.cn/tjsj/jdfx/sx/t28303259.shtml', '2026-10-28'],
  ['贵港', 1192.13, 1.4, 'http://tjj.gxzf.gov.cn/tjsj/jdfx/sx/t28283257.shtml', '2026-10-28'],
  ['玉林', 1833.20, 3.3, 'http://tjj.gxzf.gov.cn/tjsj/jdfx/sx/t28321356.shtml', '2026-10-27'],
  ['河池', 1076.78, 3.1, 'http://tjj.gxzf.gov.cn/tjsj/jdfx/sx/t28283377.shtml', '2026-10-26'],
  ['崇左', 994.13, 0.4, 'http://tjj.gxzf.gov.cn/tjsj/jdfx/sx/t28283200.shtml', '2026-10-26'],
];


// Round-2: city Q3 news releases found by crawl_cities.js / probe_paths.js
const CITY_HITS = [
  ['黔东南州', 1144.7, 3.8, 'http://tjj.qdn.gov.cn/tjsj/zxsjfbyjd_57096/202610/t20261029_91051848.html', '2026-10-29'],
  ['恩施州', 1278.24, 3.3, 'http://tjj.enshi.gov.cn/xxgk/gkml/tjxx/tjfx/202610/t20261030_1846714.shtml', '2026-10-30'],
  ['六盘水', 1410.12, undefined, 'http://tjj.gzlps.gov.cn/bmxxgk/zfxxgk/fdzdgknr/zdly/tjjb_5712554/202610/t20261031_91059583.html', '2026-10-31'],
  ['常州', 8449, 5.4, 'http://tjj.changzhou.gov.cn/html/tjj/2026/OPOEMFCL_1028/29223.html', '2026-10-28'],
  ['赤峰', 1650.6, undefined, 'http://tjj.chifeng.gov.cn/tjdt/fbyjd/202610/t20261027_2839344.html', '2026-10-27'],
  ['鞍山', 1684.2, 2.5, 'http://tjj.anshan.gov.cn/html/TJJ/202611/0179418681087565.html', '2026-11-05'],
  ['绵阳', 3403.8, 5.6, 'http://tjj.my.gov.cn/mystjj/c101711/202610/8f97578ef76f4b628947ce82b21c944a.shtml', '2026-10-23'],
  ['泸州', 2318.21, 5.5, 'https://tjj.luzhou.gov.cn/tjsj/tjxxfb/content_1160234', '2026-10-21'],
  ['呼伦贝尔', 1124.2, 2.2, 'http://tjj.hlbe.gov.cn/News/show/1462085.html', '2026-10-27'],
  ['呼和浩特', 3325.7, 4.6, 'http://tjj.huhhot.gov.cn/tjyw/tjxx/202610/t20261028_2045989.html', '2026-10-28'],
  ['石家庄', 6565.3, 4.5, 'https://tjj.sjz.gov.cn/columns/4c5c649f-848b-4f58-9c2c-27e2ec5771b3/202611/13/a76ca1a6-fb4c-4a6d-8fc9-f3ae9b8b9c29.html', '2026-11-13'],
  ['泉州', 10445.8, 4.0, 'https://tjj.quanzhou.gov.cn/tjzl/sjjd/202610/t20261027_3338962.htm', '2026-10-27'],
  ['苏州', 21190.9, 5.6, 'http://tjj.suzhou.gov.cn/sztjj/sjfbyjd/202610/97a2efe153df47c8b8f4754ec6b8b230.shtml', '2026-10-27'],
  ['遵义', 4109.92, 5.0, 'http://tjj.zunyi.gov.cn/zfxxgk/fdzdgknr/tjxx_5711466/sjfx_5711468/202610/t20261029_91052936.html', '2026-10-29'],
  ['海东', 409.72, 4.2, 'http://www.haidong.gov.cn/html/40/113366.html', ''],
  ['沧州', 3930.9, 4.6, 'https://tj.cangzhou.gov.cn/tj/c102387/202611/69cfce95324a4593be6ccad0f636fbd1.shtml', '2026-11-16'],
  ['安康', 894.31, 2.1, 'https://tjj.ankang.gov.cn/Content-2956765.html', '2026-10-30'],
];
// province-level Q3 hits from round-2 crawl
const PROV2 = {
  江苏: [108631.3, 5.2, 'http://tj.jiangsu.gov.cn/art/2026/10/25/art_85275_11847557.html', '2026-10-25'],
  四川: [52121.45, 4.9, 'http://tjj.sc.gov.cn/scstjj/c112117/2026/10/20/c85670838b834d26949ed3e57b2f7831.shtml', '2026-10-20'],
  宁夏: [4320.72, 5.0, 'https://tj.nx.gov.cn/tjxx/202610/t20261021_5378482.html', '2026-10-21'],
};

// province-level Q3 (news release / xlsx)
const PROV = {
  浙江: [73224, 5.6, 'https://tjj.zj.gov.cn/col/col1229129213/art/2026/art_536be78011a0456d960cd40a319bcef6.html', '2026-10-26'],
  贵州: [18252.16, 4.3, 'http://stjj.guizhou.gov.cn/tjsj/tjfbyjd/202610/t20261027_91041453.html', '2026-10-27'],
  湖北: [47385.97, 4.7, 'http://tjj.hubei.gov.cn/tjsj/tjfx/qstjfx/202610/t20261022_6038187.shtml', '2026-10-22'],
  河南: [51899.32, 5.0, 'http://tjj.henan.gov.cn/2026/10-21/3439171.html', '2026-10-21'],
  云南: [24521.24, 2.2, YN_SRC, YN_PUB],
  广西: [22331.88, 2.5, 'http://tjj.gxzf.gov.cn/tjsj/xwfb/tjxx_sjfb/t28256877.shtml', '2026-10-23'],
  上海: [43306.62, 5.5, 'https://tjj.sh.gov.cn/tjxw/20261021/9b4d5e5607ca4d3aac0037f386800320.html', '2026-10-22'],
  内蒙古: [19848, 4.8, 'https://tj.nmg.gov.cn/tjyw/fbyjd_11654/202610/t20261022_2968103.html', '2026-10-22'],
  吉林: [11076.53, 2.4, 'https://tjj.jl.gov.cn/tjsj/qwfb/202610/t20261023_3681935.html', '2026-10-23'],
};

function slot(gdp, growth, src, pub, note) {
  return { gdp_yi: gdp === undefined ? null : gdp, growth_pct: growth === undefined ? null : growth, src: src || '', published: pub || '', note: note || '' };
}
const empty = () => ({ gdp_yi: null, growth_pct: null, src: '', published: '', note: '' });

const cities = {};
const byShort = new Map();
for (const c of DATA.cities) {
  cities[c.n] = {
    adcode: c.i, prov: c.p, dv: c.dv || c.n,
    q3: empty(), h1: empty(), q1: empty(),
    status: 'not_collected',
  };
  byShort.set(c.n, cities[c.n]);
}
// ensure Yunnan/GX units exist even if absent from cities.js
const ETH = /(土家族|苗族|藏族|羌族|彝族|布依族|侗族|哈尼族|壮族|傣族|白族|景颇族|傈僳族|回族|蒙古族|朝鲜族|柯尔克孜族|哈萨克族|维吾尔族|塔吉克族)/g;
function shortName(official) {
  return official.replace(/自治州$/, '州').replace(/自治县$/, '县').replace(ETH, '').replace(/市$/, '');
}
function ensure(name, prov) {
  for (const k of [name, name + '州', name + '地区', name + '盟']) if (cities[k]) return cities[k];
  const ad = codeIndex.get(name);
  const off = ad ? officialByCode.get(ad) : null;
  const key = off ? shortName(off) : name;
  if (cities[key]) return cities[key];
  cities[key] = { adcode: ad || null, prov, dv: off || name, q3: empty(), h1: empty(), q1: empty(), status: 'not_collected' };
  return cities[key];
}

for (const [n, v, g] of YN) {
  const c = ensure(n, '云南');

  c.q3 = slot(v, g, YN_SRC, YN_PUB, '统计月报"分州市地区生产总值"1-9月累计，现价；增速为不变价同比');
  c.status = 'q3_ok';
}
for (const [n, v, g, u, pub] of CITY_HITS) {
  const c = ensure(n, '');
  c.q3 = slot(v, g, u, pub, '市级2026年前三季度经济运行新闻稿，1-9月累计现价；增速按不变价');
  c.status = 'q3_ok';
}
for (const [n, v, g] of YN_H1) {
  const c = ensure(n, '云南');
  c.h1 = slot(v, g, YN_H1_SRC, YN_H1_PUB, '统计月报"分州市地区生产总值"1-6月累计，现价；增速为不变价同比');
}
for (const [n, v, g] of YN_Q1) {
  const c = ensure(n, '云南');
  c.q1 = slot(v, g, YN_Q1_SRC, YN_Q1_PUB, '统计月报"分州市地区生产总值"1-3月累计，现价；增速为不变价同比');
}
for (const [n, v, g, u, p] of GX) {
  const c = ensure(n, '广西');
  c.q3 = slot(v, g, u, p, '市级生产总值统一核算结果，1-9月累计');
  c.status = 'q3_ok';
}

Object.assign(PROV, PROV2);
const provinces = {};
for (const [p, code] of Object.entries(PROV_CODE)) {
  const d = PROV[p];
  provinces[p] = {
    adcode: code,
    q3: d ? slot(d[0], d[1], d[2], d[3], '全省（区、市）1-9月累计，初步核算') : empty(),
    h1: empty(), q1: empty(),
    status: d ? 'q3_ok' : 'not_collected',
  };
}
for (const [t, d2] of Object.entries(YN_PROV)) {
  provinces['云南'][t] = slot(d2[0], d2[1], t === 'h1' ? YN_H1_SRC : YN_Q1_SRC, t === 'h1' ? YN_H1_PUB : YN_Q1_PUB, '全省累计，初步核算');
}
provinces['新疆兵团'] = { adcode: '660000', q3: empty(), h1: empty(), q1: empty(), status: 'not_collected' };

const out = {
  meta: {
    asof: '2026-12-08',
    note: '累计口径：q1=1-3月, h1=1-6月, q3=1-9月。gdp_yi 为现价地区生产总值（亿元），growth_pct 为不变价同比增速（%），两者不可互相推算。',
    built: new Date().toISOString(),
    schema_version: 1,
  },
  provinces,
  cities,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

const all = Object.values(cities);
const ok = all.filter(c => c.q3.gdp_yi !== null);
console.log('cities total', all.length, 'q3 gdp', ok.length, 'q3 growth', all.filter(c => c.q3.growth_pct !== null).length);
console.log('provinces q3', Object.values(provinces).filter(p => p.q3.gdp_yi !== null).length);
console.log('missing adcode', all.filter(c => !c.adcode).map(c => c.dv).join(','));
