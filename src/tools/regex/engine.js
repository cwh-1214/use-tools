/**
 * 正则匹配纯逻辑层 —— 不依赖 DOM / window，可脱离界面单测。
 *
 * 负责：编译正则、跑匹配、生成「高亮片段」和「替换结果」。
 * 所有异常都在这一层转成结构化错误，界面层只管显示。
 */

/**
 * 把文本切成 [{ text, hit }] 片段，hit=true 表示命中部分。
 * 相邻命中会合并，避免生成的 DOM 节点过多。
 *
 * @param {string} text
 * @param {RegExp} re 必须带 g 标志
 * @returns {Array<{text:string, hit:boolean, group?:number}>}
 */
export function highlightSegments(text, re) {
  const parts = [];
  const source = String(text ?? '');
  // 尊重 g 标志：没开 g 时只高亮第一处，与引擎语义一致
  const scanner = new RegExp(re.source, re.flags);

  let last = 0;
  let match;
  let guard = 0;
  while ((match = scanner.exec(source)) !== null && guard < 100000) {
    guard += 1;
    const start = match.index;
    const end = start + match[0].length;
    if (start > last) parts.push({ text: source.slice(last, start), hit: false });
    parts.push({ text: match[0], hit: true, group: 0 });
    last = end;
    if (match[0] === '') scanner.lastIndex += 1; // 防零宽匹配死循环
    if (!re.global) break;
  }
  if (last < source.length) parts.push({ text: source.slice(last), hit: false });
  if (parts.length === 0) parts.push({ text: source, hit: false });
  return parts;
}

/**
 * 提取每个匹配项的详情：完整匹配 + 各捕获组。
 * @returns {Array<{index:number, full:string, groups:Array<{index:number,text:string|undefined}>}>}
 */
export function matchDetails(text, re) {
  const source = String(text ?? '');
  const scanner = new RegExp(re.source, re.flags);
  const rows = [];
  let match;
  let guard = 0;

  while ((match = scanner.exec(source)) !== null && guard < 100000) {
    guard += 1;
    rows.push({
      index: match.index,
      full: match[0],
      groups: match.slice(1).map((value, i) => ({ index: i + 1, text: value })),
    });
    if (match[0] === '') scanner.lastIndex += 1;
    if (!re.global) break; // 没开 g 就只报第一处
  }
  return rows;
}

/**
 * 安全地编译正则，把语法错误变成可读信息。
 * @returns {{re:RegExp|null, error:string|null}}
 */
export function compilePattern(source, flags) {
  try {
    return { re: new RegExp(source, flags), error: null };
  } catch (err) {
    return { re: null, error: err?.message || String(err) };
  }
}

/**
 * 跑一次替换，返回替换后的文本。
 * 替换串里的 $1 / $<name> 由浏览器原生处理，符合正则工具惯例。
 */
export function replaceText(text, re, replacement) {
  try {
    const global = re.global ? re : new RegExp(re.source, re.flags + 'g');
    return { text: String(text ?? '').replace(global, replacement), error: null };
  } catch (err) {
    return { text: '', error: err?.message || String(err) };
  }
}
