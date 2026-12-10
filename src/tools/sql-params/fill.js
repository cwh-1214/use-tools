/**
 * SQL 参数填充的纯逻辑层 —— 不依赖 DOM / window，可脱离界面单测。
 *
 * 解决的问题：MyBatis / JDBC 日志里 SQL 和参数是分开的
 *   Preparing: SELECT * FROM user WHERE id = ? AND name = ?
 *   Parameters: 1001(Long), 张三(String)
 * 这里把参数按类型塞回 ? 占位符，得到一条能直接执行的 SQL。
 *
 * 三块逻辑：
 *   1. parseParams       把 "1001(Long), 张三(String)" 解析成 [{ value, type }]
 *   2. splitLog          从一整段日志里拆出 SQL 与参数两行
 *   3. fillSql           按 SQL 语法扫描，只替换真正的占位符
 */

/** 不需要加引号的类型（数值、布尔）；其余一律按字符串加引号 */
const NUMERIC_TYPES = new Set([
  'integer',
  'int',
  'long',
  'short',
  'byte',
  'bigdecimal',
  'biginteger',
  'double',
  'float',
  'bigint',
  'smallint',
  'tinyint',
  'decimal',
  'number',
  'numeric',
  'boolean',
  'bool',
]);

/** 需要加引号的类型（日期时间、字符），显式列出便于阅读 */
const QUOTED_TYPES = new Set([
  'string',
  'char',
  'character',
  'varchar',
  'date',
  'time',
  'timestamp',
  'datetime',
  'localdate',
  'localtime',
  'localdatetime',
  'instant',
  'zoneddatetime',
  'offsetdatetime',
  'clob',
  'blob',
  'text',
]);

const NUMERIC_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const NULL_RE = /^(?:null|NULL|Null)$/;

/**
 * 解析参数列表。
 *
 * 支持三种常见写法：
 *   1001(Long), 张三(String)        —— MyBatis，带类型后缀
 *   1001, '张三', null              —— 纯逗号分隔，值自带引号
 *   [1001, '张三', null]            —— 数组形式（部分日志）
 *
 * 关键点：不能简单按逗号切 —— 字符串参数里可能本身就有逗号
 * （`a,b(String)`）。所以先按「)` 后跟逗号」切分，再回补右括号。
 *
 * @param {string} raw
 * @returns {Array<{value:string, type:string, quoted:boolean|null}>}
 */
export function parseParams(raw) {
  let text = String(raw ?? '').trim();
  if (!text) return [];

  // 去掉日志前缀与数组外壳
  text = text
    .replace(/^=*>?\s*Parameters:\s*/i, '')
    .replace(/^参数[:：]\s*/, '')
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .trim();
  if (!text) return [];

  // 先按「顶层逗号」切成段。类型括号成对，括号内的逗号属于值本身。
  //
  // 但顶层切分有个歧义：`a,b(String)` 指一个值 a,b，而 `null, 5(Long)` 是两个参数。
  // 区分办法：裸字面量（null / 数字 / 布尔）能独立成参数；普通文本段的逗号
  // 若紧邻一个带类型后缀的段，说明这个逗号属于值，应合并回去。
  const rawSegs = splitTopLevelComma(text)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  // 类型名以字母/下划线开头，避免把 `4(5)`、`xx(诊断)` 里的值括号当类型
  const typeOf = (seg) => {
    const m = seg.match(/\(([A-Za-z_][A-Za-z0-9_[\]]*)\)$/);
    return m ? m[1] : null;
  };

  const segs = [];
  for (let i = 0; i < rawSegs.length; i += 1) {
    const seg = rawSegs[i];
    // 当前段无类型、下一段有类型、且当前段不是独立字面量 → 逗号属于值，合并
    const nextHasType = i + 1 < rawSegs.length && typeOf(rawSegs[i + 1]) !== null;
    if (typeOf(seg) === null && nextHasType && !isBareLiteral(seg)) {
      segs.push(`${seg},${rawSegs[i + 1]}`);
      i += 1;
      continue;
    }
    segs.push(seg);
  }

  return segs.map((seg) => {
    const m = seg.match(/^(.*?)\(([A-Za-z_][A-Za-z0-9_[\]]*)\)$/s);
    if (!m) {
      return { value: stripOuterQuotes(seg), type: '', quoted: null };
    }
    return {
      value: stripOuterQuotes(m[1].trim()),
      type: m[2],
      quoted: typeQuoted(m[2]),
    };
  });
}

/** 是否像「独立字面量」：null / 布尔 / 纯数字，用来判断混合写法里要不要拆开 */
function isBareLiteral(value) {
  const text = String(value ?? '').trim();
  return NULL_RE.test(text) || /^(?:true|false)$/i.test(text) || NUMERIC_RE.test(text);
}

/** 按「括号深度为 0 的逗号」切分，值里含函数调用时不会被切错 */
function splitTopLevelComma(text) {
  const parts = [];
  let buffer = '';
  let depth = 0;
  for (const ch of String(text ?? '')) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(buffer);
      buffer = '';
      continue;
    }
    buffer += ch;
  }
  if (buffer.trim()) parts.push(buffer);
  return parts;
}

/** 类型后缀决定要不要加引号：数字/布尔不加，字符串/日期加，未知返回 null 交给内容判断 */
function typeQuoted(type) {
  const key = String(type).toLowerCase().replace(/\[\]$/, '');
  if (NUMERIC_TYPES.has(key)) return false;
  if (QUOTED_TYPES.has(key)) return true;
  return null;
}

/** 日志里的值可能已经带了引号，先剥掉，避免 fill 时出现 ''abc'' */
function stripOuterQuotes(value) {
  const text = String(value ?? '');
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
      return text.slice(1, -1);
    }
  }
  return text;
}

/** SQL 里单引号要成对转义 */
function escapeSqlString(value) {
  return String(value).replace(/'/g, "''");
}

/**
 * 把单个参数渲染成 SQL 字面量。
 * @param {{value:string, type:string, quoted:boolean|null}} param
 * @returns {string}
 */
export function renderParam(param) {
  const value = String(param.value ?? '');
  if (NULL_RE.test(value.trim()) && !param.quoted) return 'NULL';

  const needsQuote =
    param.quoted === true
      ? true
      : param.quoted === false
        ? false
        : !NUMERIC_RE.test(value.trim()) && !/^(?:true|false)$/i.test(value.trim());

  if (!needsQuote) return value;
  // 日期时间按字符串加引号，是 SQL 里最通用的写法
  return `'${escapeSqlString(value)}'`;
}

/**
 * 按 SQL 语法扫描 `?`，只替换真正处于「代码区」的占位符。
 *
 * 必须跳过的位置：
 *   - 单引号字符串 '...'（含 '' 转义）
 *   - 双引号标识符 "..."（MySQL/PostgreSQL 的列名或字符串）
 *   - 反引号 `...`（MySQL 标识符）
 *   - 行注释 -- ...\n 与 # ...\n
 *   - 块注释 /* ... *\/
 *
 * 这是本工具唯一不能交给简单正则的地方：'a?b' 里的问号不是占位符。
 *
 * @param {string} sql
 * @param {Array} params
 * @returns {{sql:string, filled:number, remaining:number, missing:number}}
 */
export function fillSql(sql, params) {
  const source = String(sql ?? '');
  const out = [];
  let paramIndex = 0;
  let filled = 0;

  let i = 0;
  while (i < source.length) {
    const ch = source[i];

    // 单引号字符串：一直走到配对的单引号，'' 视为转义
    if (ch === "'") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "'" && source[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (source[j] === "'") break;
        j += 1;
      }
      out.push(source.slice(i, Math.min(j + 1, source.length)));
      i = j + 1;
      continue;
    }

    // 双引号 / 反引号：同样整段跳过
    if (ch === '"' || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < source.length && source[j] !== quote) j += 1;
      out.push(source.slice(i, Math.min(j + 1, source.length)));
      i = j + 1;
      continue;
    }

    // 行注释：-- 或 #
    if ((ch === '-' && source[i + 1] === '-') || ch === '#') {
      let j = i;
      while (j < source.length && source[j] !== '\n') j += 1;
      out.push(source.slice(i, j));
      i = j;
      continue;
    }

    // 块注释：/* ... */
    if (ch === '/' && source[i + 1] === '*') {
      let j = i + 2;
      while (j < source.length && !(source[j] === '*' && source[j + 1] === '/')) j += 1;
      out.push(source.slice(i, Math.min(j + 2, source.length)));
      i = j + 2;
      continue;
    }

    // 真正的占位符
    if (ch === '?') {
      if (paramIndex < params.length) {
        out.push(renderParam(params[paramIndex]));
        paramIndex += 1;
        filled += 1;
      } else {
        out.push('?'); // 参数不够，原样保留
        paramIndex += 1;
      }
      i += 1;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  const totalPlaceholders = countPlaceholders(source);
  return {
    sql: out.join(''),
    filled,
    remaining: totalPlaceholders - filled,
    missing: Math.max(0, totalPlaceholders - params.length),
    extra: Math.max(0, params.length - totalPlaceholders),
  };
}

/**
 * 统计真正的占位符数量（与 fillSql 同一套跳过规则），
 * 用于提示「SQL 有 3 个 ?，参数给了 2 个」。
 */
export function countPlaceholders(sql) {
  const source = String(sql ?? '');
  let count = 0;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "'" && source[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (source[j] === "'") break;
        j += 1;
      }
      i = j + 1;
      continue;
    }
    if (ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < source.length && source[j] !== ch) j += 1;
      i = j + 1;
      continue;
    }
    if ((ch === '-' && source[i + 1] === '-') || ch === '#') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      let j = i + 2;
      while (j < source.length && !(source[j] === '*' && source[j + 1] === '/')) j += 1;
      i = j + 2;
      continue;
    }
    if (ch === '?') count += 1;
    i += 1;
  }
  return count;
}

/**
 * 从一整段 MyBatis / JDBC 日志里拆出 SQL 与参数。
 *
 * 认这些前缀（大小写不敏感）：
 *   Preparing:     / ==>  Preparing:
 *   Parameters:    / ==> Parameters:
 *   Total:         （忽略）
 *
 * @param {string} log
 * @returns {{sql:string, params:string, found:boolean}}
 */
export function splitLog(log) {
  const text = String(log ?? '');
  const sqlMatch = text.match(/^.*?(?:Preparing|preparing):\s*(.+)$/m);
  const paramMatch = text.match(/^.*?(?:Parameters|parameters):\s*(.+)$/m);

  return {
    sql: sqlMatch ? sqlMatch[1].trim() : '',
    params: paramMatch ? paramMatch[1].trim() : '',
    found: Boolean(sqlMatch || paramMatch),
  };
}
