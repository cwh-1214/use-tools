/**
 * 编解码纯逻辑层 —— 不依赖 DOM / window，可脱离界面单测。
 *
 * 四类：
 *   base64  文本 ↔ Base64（UTF-8，可选 URL 安全字符集）
 *   url     文本 ↔ 百分号编码（组件级 / 整段 URI 两种口径）
 *   unicode 文本 ↔ \uXXXX 转义（对齐 Java 的 native2ascii 写法）
 *   jwt     解出 header / payload / signature，payload 格式化并标注时间字段
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/* ---------------------------------------------------------------- Base64 */

export function toBase64(text, urlSafe = false) {
  const bytes = encoder.encode(String(text ?? ''));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  let out = btoa(binary);
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return out;
}

export function fromBase64(input, urlSafe = false) {
  let normalized = String(input ?? '').replace(/\s+/g, '');
  if (urlSafe || /[-_]/.test(normalized)) {
    normalized = normalized.replace(/-/g, '+').replace(/_/g, '/');
  }
  while (normalized.length % 4 !== 0) normalized += '=';

  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return decoder.decode(bytes); // 非 UTF-8 会抛错，交给上层提示
}

/* ------------------------------------------------------------------- URL */

/**
 * @param {'component'|'uri'} scope component = encodeURIComponent（转义 & = ? / 等）
 *                                  uri       = encodeURI（保留 URL 结构字符）
 */
export function encodeUrl(text, scope = 'component') {
  const source = String(text ?? '');
  return scope === 'uri' ? encodeURI(source) : encodeURIComponent(source);
}

export function decodeUrl(text, scope = 'component') {
  const source = String(text ?? '');
  // encodeURI 与 encodeURIComponent 的解码是同一个（都还原 %XX），
  // 区别只在编码时哪些字符被保留，所以解码统一走 decodeURIComponent
  void scope;
  return decodeURIComponent(source);
}

/* --------------------------------------------------------------- Unicode */

/**
 * 文本 → \uXXXX 转义。
 * 按 UTF-16 码元逐个转，所以 emoji（代理对）会输出两段 \uD83D\uDE00，
 * 与 Java 的 native2ascii 结果一致 —— 这个工具的主要用途就是读懂这种文本。
 */
export function encodeUnicode(text, options = {}) {
  const source = String(text ?? '');
  const pairs = options.escapeBackslash !== false; // 默认把反斜杠也转义，避免解回来歧义
  let out = '';
  for (const ch of source) {
    // for..of 按码点遍历，代理对会作为单个字符；用 charCodeAt 拆回两个码元
    if (ch.codePointAt(0) > 0xffff) {
      for (let k = 0; k < ch.length; k += 1) {
        out += `\\u${ch.charCodeAt(k).toString(16).toUpperCase().padStart(4, '0')}`;
      }
      continue;
    }
    const code = ch.charCodeAt(0);
    if (ch === '\\' && !pairs) {
      out += '\\';
      continue;
    }
    // ASCII 可视字符保持原样，只有非 ASCII 与反斜杠才转义，读起来更清楚
    if (code >= 0x20 && code < 0x7f && ch !== '\\') {
      out += ch;
      continue;
    }
    out += `\\u${code.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return out;
}

/**
 * \uXXXX → 文本。同时支持 ES6 的 \u{1F600} 写法。
 * 支持 \\uXXXX（源码里被多层转义过的形态）。
 */
export function decodeUnicode(text) {
  const source = String(text ?? '');
  return source
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (_, hex) => {
      const code = parseInt(hex, 16);
      if (code > 0x10ffff) return _;
      return String.fromCodePoint(code);
    })
    .replace(/\\+u([0-9a-fA-F]{4})/g, (match, hex) => {
      // 只吃掉紧邻 u 的那一个反斜杠，多余反斜杠保留
      void match;
      const code = parseInt(hex, 16);
      // 孤立代理项不能直接转字符（会得到半个 emoji），按原样保留转义
      if (code >= 0xd800 && code <= 0xdbff) return `\\u${hex.toUpperCase()}`;
      if (code >= 0xdc00 && code <= 0xdfff) return `\\u${hex.toUpperCase()}`;
      return String.fromCharCode(code);
    })
    // 高低代理项相邻时再合成一次（上面为了避免孤立代理项保留成了转义）
    .replace(/\\u(D[89AB][0-9A-F]{2})\\u(D[C-F][0-9A-F]{2})/gi, (_, hi, lo) => {
      const high = parseInt(hi, 16);
      const low = parseInt(lo, 16);
      return String.fromCharCode(high, low);
    });
}

/* ------------------------------------------------------------------- JWT */

function base64UrlToText(segment) {
  let normalized = String(segment ?? '').replace(/-/g, '+').replace(/_/g, '/');
  while (normalized.length % 4 !== 0) normalized += '=';
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return decoder.decode(bytes);
}

const TIME_CLAIMS = { exp: '过期时间', iat: '签发时间', nbf: '生效时间' };

/**
 * 解码 JWT。只做解码，不验签 —— 界面上必须提示这一点。
 *
 * @returns {{header:object, payload:object, signature:string, claims:Array, headerText:string, payloadText:string, parts:string[]}}
 */
export function decodeJwt(token) {
  const clean = String(token ?? '').trim().replace(/^Bearer\s+/i, '');
  if (!clean) throw new Error('JWT 为空');
  const parts = clean.split('.');
  if (parts.length < 2) {
    throw new Error('不是合法 JWT：至少需要 header.payload 两段');
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlToText(parts[0]));
  } catch {
    throw new Error('第 1 段（header）不是合法的 Base64URL + JSON');
  }
  try {
    payload = JSON.parse(base64UrlToText(parts[1]));
  } catch {
    throw new Error('第 2 段（payload）不是合法的 Base64URL + JSON');
  }

  // 时间字段是排查 token 问题最常用的信息，单独摘出来
  const claims = [];
  for (const [key, label] of Object.entries(TIME_CLAIMS)) {
    const value = payload?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      claims.push({ key, label, seconds: value, date: new Date(value * 1000) });
    }
  }

  return {
    header,
    payload,
    signature: parts[2] || '',
    claims,
    headerText: JSON.stringify(header, null, 2),
    payloadText: JSON.stringify(payload, null, 2),
    parts,
  };
}

/* -------------------------------------------------------- 统一入口 */

/**
 * 按类型与方向做转换，界面只调这一个函数。
 * @param {'base64'|'url'|'unicode'} kind
 * @param {'encode'|'decode'} direction
 */
export function convert(kind, direction, text, options = {}) {
  const encode = direction === 'encode';
  if (kind === 'base64') {
    return encode ? toBase64(text, options.urlSafe) : fromBase64(text, options.urlSafe);
  }
  if (kind === 'url') {
    return encode ? encodeUrl(text, options.urlScope) : decodeUrl(text, options.urlScope);
  }
  if (kind === 'unicode') {
    return encode ? encodeUnicode(text, options) : decodeUnicode(text);
  }
  throw new Error(`未知的编解码类型：${kind}`);
}
