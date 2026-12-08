/** 执行 data/geo.js 并把三个全局导出成 JSON，供 preview.py 画图核对。 */
const fs = require('fs');
const path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'data', 'geo.js'));
const out = {
  GEO: window.GEO,
  BG: window.GEO_BG,
  PROJ: window.GEO_PROJ,
};
fs.writeFileSync(path.join(__dirname, 'preview_data.json'), JSON.stringify(out));
console.log('preview_data.json', Object.keys(out.GEO.cities).length, 'cities, bg', out.BG.d.length, 'chars');
