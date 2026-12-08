'use strict';

/** 编解码逻辑层单测：不依赖 DOM，Node 直接跑 */

import {
  toBase64,
  fromBase64,
  encodeUrl,
  decodeUrl,
  encodeUnicode,
  decodeUnicode,
  decodeJwt,
  convert,
} from '../../src/tools/base64/codec.js';

let passed = 0;
let failed = 0;
const check = (label, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
    console.log(`  ok   ${label}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${label}: 期望 ${e}，实际 ${a}`);
  }
};

console.log('== Base64 ==');
check('英文编码', toBase64('hello'), 'aGVsbG8=');
check('中文编码', toBase64('中文'), '5Lit5paH');
check('往返一致', fromBase64(toBase64('中文 abc 123')), '中文 abc 123');
check('URL 安全去填充', toBase64('中文', true).includes('='), false);
check('URL 安全往返', fromBase64(toBase64('a?b/c=d', true), true), 'a?b/c=d');

console.log('== URL ==');
check('组件编码', encodeUrl('a b&c=d'), 'a%20b%26c%3Dd');
check('整段 URI 保留结构字符', encodeUrl('a b&c=d', 'uri'), 'a%20b&c=d');
check('组件往返', decodeUrl(encodeUrl('中文 & ?')), '中文 & ?');
check('解码 %E4%B8%AD', decodeUrl('%E4%B8%AD'), '中');

console.log('== Unicode 编码 ==');
check('中文转义', encodeUnicode('中文'), '\\u4E2D\\u6587');
check('ASCII 保持原样', encodeUnicode('abc'), 'abc');
check('混合', encodeUnicode('a中b'), 'a\\u4E2Db');
check('反斜杠被转义', encodeUnicode('a\\b'), 'a\\u005Cb');
check('emoji 拆成代理对', encodeUnicode('😀'), '\\uD83D\\uDE00');

console.log('== Unicode 解码 ==');
check('转义还原中文', decodeUnicode('\\u4E2D\\u6587'), '中文');
check('小写 hex 也认', decodeUnicode('\\u4e2d\\u6587'), '中文');
check('ES6 码点写法', decodeUnicode('\\u{1F600}'), '😀');
check('emoji 代理对合成', decodeUnicode('\\uD83D\\uDE00'), '😀');
check('无转义原样返回', decodeUnicode('plain'), 'plain');
check('编码解码往返', decodeUnicode(encodeUnicode('中文 emoji 😀 done')), '中文 emoji 😀 done');

console.log('== JWT ==');
// 典型 HS256 token：header {"alg":"HS256","typ":"JWT"}，payload {"sub":"1234567890","name":"cwh","iat":1700000000,"exp":1900000000}
const token =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
  'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6ImN3aCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxOTAwMDAwMDAwfQ.' +
  'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
const jwt = decodeJwt(token);
check('header alg', jwt.header.alg, 'HS256');
check('payload name', jwt.payload.name, 'cwh');
check('签名段保留', jwt.signature.length > 0, true);
check('时间字段识别', jwt.claims.map((c) => c.key), ['exp', 'iat']);
check('exp 可读日期年份', jwt.claims.find((c) => c.key === 'exp').date.getUTCFullYear(), 2030);
check('header 格式化带缩进', jwt.headerText.includes('\n  "alg"'), true);

check('去掉 Bearer 前缀', decodeJwt(`Bearer ${token}`).header.alg, 'HS256');

const noSig = token.split('.').slice(0, 2).join('.');
check('两段（无签名）也能解', decodeJwt(noSig).signature, '');

let jwtErr = '';
try {
  decodeJwt('not-a-jwt');
} catch (err) {
  jwtErr = err.message;
}
check('非法 token 报错', jwtErr.includes('不是合法 JWT'), true);

console.log('== 统一入口 ==');
check('base64 编码', convert('base64', 'encode', 'hi'), 'aGk=');
check('base64 解码', convert('base64', 'decode', 'aGk='), 'hi');
check('url 编码', convert('url', 'encode', 'a b'), 'a%20b');
check('unicode 编码', convert('unicode', 'encode', '中'), '\\u4E2D');
check('unicode 解码', convert('unicode', 'decode', '\\u4E2D'), '中');

let unknownErr = '';
try {
  convert('nope', 'encode', 'x');
} catch (err) {
  unknownErr = err.message;
}
check('未知类型报错', unknownErr.includes('未知的编解码类型'), true);

console.log(`\n${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
