#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 data/geo.js 画成 PNG，用于肉眼核对形状/朝向/投影。
只用 Pillow，不依赖浏览器（本机 headless Chrome 在沙箱里起不来）。

用法：node build/dump_preview.js && python build/preview.py
  - 读 build/preview_data.json（由 dump_preview.js 执行 geo.js 后导出）
  - 同时按 window.GEO_PROJ 的常量画经纬网，用来验证「前端能复现同一坐标系」
"""
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
W, H, SS = 1000, 780, 2  # SS = 超采样倍数

d = json.load(open(os.path.join(HERE, 'preview_data.json'), encoding='utf-8'))
GEO, BG, P = d['GEO'], d['BG'], d['PROJ']

img = Image.new('RGB', (W * SS, H * SS), '#ffffff')
dr = ImageDraw.Draw(img)


def parse_d(s):
    """解析 M/L/Z 绝对坐标路径 -> [[(x,y),...], ...]"""
    import re
    out, cur = [], None
    for m in re.finditer(r'([MLZ])(?:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?))?', s):
        c = m.group(1)
        if c == 'M':
            cur = [(float(m.group(2)), float(m.group(3)))]
            out.append(cur)
        elif c == 'L':
            cur.append((float(m.group(2)), float(m.group(3))))
        elif c == 'Z':
            cur = None
    return out


def fill(polys, color, outline, width):
    for ring in polys:
        if len(ring) < 3:
            continue
        dr.polygon([(x * SS, y * SS) for x, y in ring], fill=color, outline=outline, width=width)


bg_polys = parse_d(BG['d'])
fill(bg_polys, '#f0f0f0', '#ffffff', 1)

RED = {'110000', '310000', '440100', '510100', '650100'}
for ad, c in GEO['cities'].items():
    fill(parse_d(c['d']), '#e02424' if ad in RED else '#d9d9d9', '#ffffff', 1)

# ---------------- 经纬网：只用 GEO_PROJ 里的常量复算 ----------------
D2R = math.pi / 180


def proj_px(lon, lat):
    th = P['n'] * (lon - P['lon0']) * D2R
    rho = math.sqrt(P['C'] - 2 * P['n'] * math.sin(lat * D2R)) / P['n']
    X = rho * math.sin(th)
    Y = -(P['rho0'] - rho * math.cos(th))
    return X * P['k'] + P['tx'], Y * P['k'] + P['ty']


def polyline(pts, color, width=1):
    dr.line([(x * SS, y * SS) for x, y in pts], fill=color, width=width)


for lon in range(70, 141, 10):
    polyline([proj_px(lon, lat / 2) for lat in range(10, 121)], '#7aa7d8', 1)
for lat in range(10, 61, 10):
    polyline([proj_px(lon / 2, lat) for lon in range(140, 281)], '#7aa7d8', 1)

try:
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 13 * SS)
    font_s = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 10 * SS)
except Exception:
    font = font_s = ImageFont.load_default()

for lon in range(70, 141, 10):
    x, y = proj_px(lon, 8)
    dr.text((x * SS, y * SS), f'{lon}E', fill='#3b6fa0', font=font_s)
for lat in range(20, 61, 10):
    x, y = proj_px(71, lat)
    dr.text((x * SS, y * SS), f'{lat}N', fill='#3b6fa0', font=font_s)

for ad in RED:
    c = GEO['cities'][ad]
    dr.text((c['cx'] * SS - 18 * SS, c['cy'] * SS - 5 * SS), c['name'], fill='#ffffff', font=font_s)

# 四角标注 viewBox 边界
dr.rectangle([0, 0, W * SS - 1, H * SS - 1], outline='#ff00ff', width=1)

img = img.resize((W, H), Image.LANCZOS)
out = os.path.join(HERE, 'preview.png')
img.save(out)
print('wrote', out, img.size, 'bg polys', len(bg_polys), 'cities', len(GEO['cities']))
