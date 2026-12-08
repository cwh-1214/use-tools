/**
 * 文本对比纯逻辑层 —— 不依赖 DOM / window，可脱离界面单测。
 *
 * 两层对比：
 *   1. 行级：LCS（最长公共子序列）求最小编辑，得到 equal / delete / insert
 *   2. 行内：相邻的 delete + insert 配成「修改」，再做一次字符级 LCS 标出改动位置
 *
 * 为什么行级用 LCS 而不是 Myers：文本对比的输入是「两个编辑框」，几十到几千行，
 * O(n*m) 的动态规划完全够用，且结果最直观。超大文本才会触及性能，那种场景有上限保护。
 */

/** 行数超过这个量级就退化成「逐行对齐比较」，避免 DP 表爆炸 */
const MAX_LCS_LINES = 3000;

/**
 * 按行拆分，统一换行符。
 * 末尾换行不产生一个空行 —— 否则「末尾多一个换行」会被算成多一行差异。
 */
export function splitLines(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  if (normalized === '') return [];
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** 归一化用于比较：可选忽略大小写与首尾空白 */
function normalizeLine(line, options) {
  let out = line;
  if (options.ignoreCase) out = out.toLowerCase();
  if (options.ignoreWhitespace) out = out.replace(/\s+/g, ' ').trim();
  return out;
}

/**
 * 行级 diff。
 *
 * @param {string[]} aLines
 * @param {string[]} bLines
 * @param {{ignoreCase?:boolean, ignoreWhitespace?:boolean}} options
 * @returns {Array<{type:'equal'|'delete'|'insert', aLine:number|null, bLine:number|null, text:string}>}
 *          aLine / bLine 是 1 起的行号，对侧不存在时为 null
 */
export function diffLines(aLines, bLines, options = {}) {
  const aKeys = aLines.map((line) => normalizeLine(line, options));
  const bKeys = bLines.map((line) => normalizeLine(line, options));

  const n = aLines.length;
  const m = bLines.length;

  // 超大文本退化：按位置逐行比，只报告两边同一位置的不同，不做交叉移位
  if (n * m > MAX_LCS_LINES * MAX_LCS_LINES) {
    return diffByPosition(aLines, bLines, aKeys, bKeys);
  }

  // LCS 长度表：lcs[i][j] = aKeys[i..] 与 bKeys[j..] 的最长公共子序列长度
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] =
        aKeys[i] === bKeys[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const rows = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (aKeys[i] === bKeys[j]) {
      rows.push({ type: 'equal', aLine: i + 1, bLine: j + 1, text: aLines[i] });
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      rows.push({ type: 'delete', aLine: i + 1, bLine: null, text: aLines[i] });
      i += 1;
    } else {
      rows.push({ type: 'insert', aLine: null, bLine: j + 1, text: bLines[j] });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ type: 'delete', aLine: i + 1, bLine: null, text: aLines[i] });
    i += 1;
  }
  while (j < m) {
    rows.push({ type: 'insert', aLine: null, bLine: j + 1, text: bLines[j] });
    j += 1;
  }

  return rows;
}

/** 超大文本的退化策略：按行号对齐，逐行比 */
function diffByPosition(aLines, bLines, aKeys, bKeys) {
  const rows = [];
  const max = Math.max(aLines.length, bLines.length);
  for (let i = 0; i < max; i += 1) {
    const hasA = i < aLines.length;
    const hasB = i < bLines.length;
    if (hasA && hasB) {
      if (aKeys[i] === bKeys[i]) {
        rows.push({ type: 'equal', aLine: i + 1, bLine: i + 1, text: aLines[i] });
      } else {
        rows.push({ type: 'delete', aLine: i + 1, bLine: null, text: aLines[i] });
        rows.push({ type: 'insert', aLine: null, bLine: i + 1, text: bLines[i] });
      }
    } else if (hasA) {
      rows.push({ type: 'delete', aLine: i + 1, bLine: null, text: aLines[i] });
    } else {
      rows.push({ type: 'insert', aLine: null, bLine: i + 1, text: bLines[i] });
    }
  }
  return rows;
}

/**
 * 字符级 diff，用于「同一行内到底改了哪几个字」。
 * 返回 [{ text, type: 'equal'|'del'|'ins' }]。
 *
 * 只处理单行，输入长度通常几十到几百字符，DP 足够。
 */
export function diffChars(oldText, newText, options = {}) {
  const a = Array.from(String(oldText ?? ''));
  const b = Array.from(String(newText ?? ''));
  const n = a.length;
  const m = b.length;

  // 超长行直接整段标红/标绿，不做字符级
  if (n * m > 250000) {
    return [
      ...(n ? [{ text: a.join(''), type: 'del' }] : []),
      ...(m ? [{ text: b.join(''), type: 'ins' }] : []),
    ];
  }

  const cmp = (x, y) => {
    let left = x;
    let right = y;
    if (options.ignoreCase) {
      left = left.toLowerCase();
      right = right.toLowerCase();
    }
    return left === right;
  };

  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] = cmp(a[i], b[j])
        ? lcs[i + 1][j + 1] + 1
        : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const parts = [];
  const push = (text, type) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.type === type) last.text += text;
    else parts.push({ text, type });
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (cmp(a[i], b[j])) {
      push(a[i], 'equal');
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push(a[i], 'del');
      i += 1;
    } else {
      push(b[j], 'ins');
      j += 1;
    }
  }
  while (i < n) {
    push(a[i], 'del');
    i += 1;
  }
  while (j < m) {
    push(b[j], 'ins');
    j += 1;
  }
  return parts;
}

/**
 * 把行级结果整理成「并排视图」：把紧邻的 delete + insert 配成一对「修改行」。
 * 一边多出来的保持 delete / insert。
 *
 * @returns {Array<{type:'equal'|'change'|'delete'|'insert',
 *                  aLine:number|null, bLine:number|null,
 *                  aText:string|null, bText:string|null,
 *                  aParts?:Array, bParts?:Array}>}
 */
export function buildSideBySide(rows, options = {}) {
  const result = [];
  let index = 0;

  while (index < rows.length) {
    const row = rows[index];
    if (row.type === 'equal') {
      result.push({
        type: 'equal',
        aLine: row.aLine,
        bLine: row.bLine,
        aText: row.text,
        bText: row.text,
      });
      index += 1;
      continue;
    }

    // 收集连续的 delete 与 insert 区块
    const dels = [];
    const ins = [];
    while (index < rows.length && rows[index].type !== 'equal') {
      const current = rows[index];
      if (current.type === 'delete') dels.push(current);
      else ins.push(current);
      index += 1;
    }

    // 一对一时视为「修改」，做行内字符级高亮；否则各自独立成行
    const pairCount = Math.min(dels.length, ins.length);
    for (let k = 0; k < pairCount; k += 1) {
      const parts = diffChars(dels[k].text, ins[k].text, options);
      result.push({
        type: 'change',
        aLine: dels[k].aLine,
        bLine: ins[k].bLine,
        aText: dels[k].text,
        bText: ins[k].text,
        // 左侧只显示 equal + del，右侧只显示 equal + ins
        aParts: parts.filter((part) => part.type !== 'ins'),
        bParts: parts.filter((part) => part.type !== 'del'),
      });
    }
    for (let k = pairCount; k < dels.length; k += 1) {
      result.push({
        type: 'delete',
        aLine: dels[k].aLine,
        bLine: null,
        aText: dels[k].text,
        bText: null,
      });
    }
    for (let k = pairCount; k < ins.length; k += 1) {
      result.push({
        type: 'insert',
        aLine: null,
        bLine: ins[k].bLine,
        aText: null,
        bText: ins[k].text,
      });
    }
  }

  return result;
}

/** 统计各类行数 */
export function summarize(rows) {
  const stats = { equal: 0, delete: 0, insert: 0, change: 0, total: rows.length };
  for (const row of rows) {
    if (stats[row.type] !== undefined) stats[row.type] += 1;
  }
  return stats;
}

/**
 * 生成 unified diff 文本（类似 git diff 的 @@ 格式），便于贴进聊天/工单。
 */
export function toUnifiedDiff(rows, aLabel = '原始', bLabel = '对比') {
  const lines = [`--- ${aLabel}`, `+++ ${bLabel}`];
  for (const row of rows) {
    if (row.type === 'equal') lines.push(`  ${row.text}`);
    else if (row.type === 'delete') lines.push(`- ${row.text}`);
    else lines.push(`+ ${row.text}`);
  }
  return lines.join('\n');
}

/**
 * 一次算完：给界面直接用的结构。
 * @returns {{rows:Array, stats:object, unified:string}}
 */
export function compareText(aText, bText, options = {}) {
  const aLines = splitLines(aText);
  const bLines = splitLines(bText);
  const rawRows = diffLines(aLines, bLines, options);
  const rows = buildSideBySide(rawRows, options);
  return {
    rows,
    stats: summarize(rows),
    unified: toUnifiedDiff(rawRows),
  };
}
