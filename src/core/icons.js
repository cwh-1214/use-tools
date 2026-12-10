/**
 * 统一的线性图标：全部是硬编码的 SVG path，不引外部字体/图片。
 * CSP 里 img-src 只开了 self/data，内联 SVG 是这里最省事也最稳的方案。
 */

const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  logo: ['M4 4h6.5v6.5H4z', 'M13.5 4H20v6.5h-6.5z', 'M4 13.5h6.5V20H4z', 'M13.5 13.5H20V20h-6.5z'],
  home: ['m3.5 10.5 8.5-7 8.5 7', 'M5.5 9.5V20h13V9.5', 'M10 20v-6h4v6'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'm16.5 16.5 4.5 4.5'],
  settings: [
    'M4 7h9',
    'M17 7h3',
    'M4 17h3',
    'M11 17h9',
    'M16 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
    'M8 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  ],
  sun: [
    'M12 5V3',
    'M12 21v-2',
    'M5 12H3',
    'M21 12h-2',
    'm6.3 6.3-1.4-1.4',
    'm19.1 19.1-1.4-1.4',
    'm17.7 6.3 1.4-1.4',
    'm4.9 19.1 1.4-1.4',
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  ],
  moon: ['M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z'],
  arrow: ['m9 5 7 7-7 7'],
  spark: [
    'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z',
    'M19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z',
  ],
  shield: ['M12 3l8 3v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6l8-3Z', 'm9 12 2 2 4-4'],
  bolt: ['M13 3 5 14h6l-1 7 8-11h-6l1-7Z'],
  grid: ['M4 4h6.5v6.5H4z', 'M13.5 4H20v6.5h-6.5z', 'M4 13.5h6.5V20H4z', 'M13.5 13.5H20V20h-6.5z'],

  // 五个工具的图标，与 tools/<id>/index.js 的 id 对应
  'json-format': [
    'M9 4H7a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h2',
    'M15 4h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-2',
  ],
  base64: [
    'M4 9a8 8 0 0 1 13.5-3.5L20 8',
    'M20 4v4h-4',
    'M20 15a8 8 0 0 1-13.5 3.5L4 16',
    'M4 20v-4h4',
  ],
  timestamp: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 7v5l3.5 2'],
  'column-compare': [
    'M4 5h6v14H5a1 1 0 0 1-1-1V6a1 1 0 0 1 0-1Z',
    'M14 5h5a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-5V5Z',
    'm10.5 10-2 2 2 2',
    'm13.5 10 2 2-2 2',
  ],
  'sql-in': [
    'M20 5c0 1.7-3.6 3-8 3S4 6.7 4 5s3.6-3 8-3 8 1.3 8 3Z',
    'M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5',
    'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  ],
  // 文本对比：左右两条竖线 + 中间的差异标记
  'text-diff': [
    'M9 4v16',
    'M15 4v16',
    'M4 8h3',
    'M4 16h3',
    'M17 8h3',
    'M17 16h3',
  ],
  // 正则：星号 + 斜杠，一眼看出是表达式
  regex: ['M7 5v14', 'm4 7 3-2', 'm4 17 3 2', 'M14 8h6', 'M14 12h6', 'M14 16h6'],
  // SQL 参数填充：两条曲线汇入一个占位符
  'sql-params': [
    'M4 6h8',
    'M4 12h5',
    'm16.5 17.5 4 4',
    'M11.5 4.5 14 7l-2.5 2.5',
    'M16 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  ],
  // curl：终端提示符 + 箭头，代表命令行请求
  curl: ['m4 7 3 3-3 3', 'M9 13h6', 'M17 5v10a2 2 0 0 1-2 2H5'],
};

/** 返回一个 <svg> 节点；找不到名字时退到 grid，绝不返回空 */
export function icon(name, className = 'ico') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  for (const d of PATHS[name] || PATHS.grid) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
