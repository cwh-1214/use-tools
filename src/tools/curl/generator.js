/**
 * curl 命令生成的纯逻辑层 —— 不依赖 DOM / window，可脱离界面单测。
 *
 * 目标：生成的命令粘到 Linux shell 里能直接跑，中文、引号、空格都不出错。
 *
 * 三块逻辑：
 *   1. shellQuote      POSIX shell 单引号转义（唯一可靠的通用写法）
 *   2. parseLines     解析 query / header / form 的「每行一项」
 *   3. generateCurl   按 method / url / query / header / body / auth 拼命令
 */

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const BODY_TYPES = ['none', 'json', 'form', 'raw'];
export const AUTH_TYPES = ['none', 'bearer', 'basic'];

/** 常用请求头预设：label 给用户看，value 是要插入的一行 */
export const HEADER_PRESETS = [
  { label: 'Accept: application/json', value: 'Accept: application/json' },
  { label: 'Content-Type: application/json', value: 'Content-Type: application/json' },
  { label: 'Content-Type: 表单', value: 'Content-Type: application/x-www-form-urlencoded' },
  { label: 'User-Agent', value: 'User-Agent: Mozilla/5.0' },
  { label: 'Authorization: Bearer', value: 'Authorization: Bearer <token>' },
  { label: 'X-Requested-With', value: 'X-Requested-With: XMLHttpRequest' },
  { label: 'Referer', value: 'Referer: https://example.com' },
  { label: 'Cookie', value: 'Cookie: key=value' },
];

/**
 * 把一个预设头追加到已有文本里；已存在同名头则不重复添加。
 * 比较时忽略大小写与空白，因为 HTTP 头名大小写不敏感。
 */
export function insertHeader(text, line) {
  const current = String(text ?? '');
  const name = String(line ?? '').split(':')[0].trim().toLowerCase();
  const exists = current.split(/\r?\n/).some((row) => {
    const trimmed = row.trim();
    if (!trimmed || trimmed.startsWith('#')) return false;
    return trimmed.split(':')[0].trim().toLowerCase() === name;
  });
  if (exists) return current;
  if (!current.trim()) return line;
  return `${current.replace(/\s*$/, '')}\n${line}`;
}

/**
 * POSIX shell 单引号转义。
 * 规则：整段用单引号包住，其中的单引号写成 '\''（先闭合、放一个转义的单引号、再重开）。
 * 这是唯一在所有 POSIX shell 里都正确的写法，空串也要留一对引号。
 */
export function shellQuote(value) {
  return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;
}

/**
 * 解析「每行一项」的文本，跳过空行与 # 注释。
 * 按 sep 切分（只切第一个），返回 [key, value] 数组。
 */
export function parseLines(text, sep = '=') {
  const out = [];
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf(sep);
    if (at < 0) {
      out.push([line.trim(), '']);
    } else {
      out.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    }
  }
  return out;
}

/** header 已经写过某个名字吗（大小写不敏感） */
function hasHeader(headers, name) {
  const lower = name.toLowerCase();
  return headers.some(([key]) => key.toLowerCase() === lower);
}

/** 把 query 拼到 url 上；key/value 做 urlencode，保留已有 query */
export function appendQuery(url, queryText) {
  const pairs = parseLines(queryText, '=');
  if (pairs.length === 0) return url;
  const qs = pairs
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  if (!url) return `?${qs}`;
  return url.includes('?') ? `${url}&${qs}` : `${url}?${qs}`;
}

/**
 * 生成 curl 命令。
 * @param {{method?:string, url?:string, query?:string, headers?:string,
 *          bodyType?:string, body?:string, authType?:string, authValue?:string}} config
 * @returns {{command:string, warnings:string[]}}
 */
export function generateCurl(config = {}) {
  const method = (config.method || 'GET').toUpperCase();
  const url = String(config.url ?? '').trim();
  const warnings = [];

  if (!url) {
    return { command: '', warnings: ['先填 URL'] };
  }

  const fullUrl = appendQuery(url, config.query);

  // header 列表：用户写的优先，body / auth 需要的只在缺失时补
  const headers = parseLines(config.headers, ':');

  const bodyType = BODY_TYPES.includes(config.bodyType) ? config.bodyType : 'none';
  const body = String(config.body ?? '');
  const hasBody = bodyType !== 'none' && body.trim().length > 0;

  if (bodyType === 'json' && hasBody && !hasHeader(headers, 'Content-Type')) {
    headers.push(['Content-Type', 'application/json']);
  }
  if (bodyType === 'form' && hasBody && !hasHeader(headers, 'Content-Type')) {
    headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
  }

  const authType = config.authType || 'none';
  const authValue = String(config.authValue ?? '').trim();
  let basicAuth = '';
  if (authType === 'bearer' && authValue) {
    if (!hasHeader(headers, 'Authorization')) {
      headers.push(['Authorization', `Bearer ${authValue}`]);
    }
  } else if (authType === 'basic' && authValue) {
    if (!hasHeader(headers, 'Authorization')) {
      basicAuth = authValue;
    }
  }

  // 拼命令行：第一行 curl，其余用 \ 续行，缩进两格，粘进终端可直接执行
  const parts = [`curl -X ${method} ${shellQuote(fullUrl)}`];

  for (const [key, value] of headers) {
    if (!key) continue;
    parts.push(`-H ${shellQuote(value ? `${key}: ${value}` : key)}`);
  }
  if (basicAuth) {
    parts.push(`-u ${shellQuote(basicAuth)}`);
  }

  if (hasBody) {
    if (bodyType === 'form') {
      for (const [key, value] of parseLines(body, '=')) {
        if (!key) continue;
        parts.push(`--data-urlencode ${shellQuote(`${key}=${value}`)}`);
      }
    } else {
      parts.push(`-d ${shellQuote(body)}`);
    }
  }

  // GET / HEAD 带 body 时 curl 行为反直觉，提醒一下
  if (hasBody && (method === 'GET' || method === 'HEAD')) {
    warnings.push('GET / HEAD 通常不带 body，确认是否需要');
  }
  if (authType !== 'none' && !authValue) {
    warnings.push('选了认证方式但没填值，已忽略');
  }

  return { command: parts.join(' \\\n  '), warnings };
}

/** 一个可以直接粘去试的示例配置 */
export const SAMPLE_CONFIG = {
  method: 'POST',
  url: 'https://jsonplaceholder.typicode.com/posts',
  query: 'userId=1',
  headers: 'Accept: application/json',
  bodyType: 'json',
  body: '{\n  "title": "接口调试",\n  "body": "it\'s ok",\n  "userId": 1\n}',
  authType: 'none',
  authValue: '',
};
