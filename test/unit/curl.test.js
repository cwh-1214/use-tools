'use strict';

/** curl 生成逻辑层单测：不依赖 DOM，Node 直接跑 */

import {
  shellQuote,
  parseLines,
  appendQuery,
  generateCurl,
  insertHeader,
  HEADER_PRESETS,
  SAMPLE_CONFIG,
} from '../../src/tools/curl/generator.js';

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

// ---------------------------------------------------------------- shell 转义
check('普通字符串', shellQuote('abc'), "'abc'");
check('空串也带引号', shellQuote(''), "''");
check('含空格', shellQuote('a b'), "'a b'");
check('含单引号', shellQuote("it's"), "'it'\\''s'");
check('连续单引号', shellQuote("a''b"), "'a'\\'''\\''b'");
check('含双引号', shellQuote('say "hi"'), "'say \"hi\"'");
check('含美元符号不展开', shellQuote('$HOME'), "'$HOME'");
check('反引号不执行', shellQuote('`id`'), "'`id`'");
check('中文', shellQuote('张三'), "'张三'");
check('换行保留', shellQuote('a\nb'), "'a\nb'");

// ---------------------------------------------------------------- 逐行解析
check(
  'query 解析跳过注释与空行',
  parseLines('a=1\n\n# 注释\nb=2=3', '='),
  [
    ['a', '1'],
    ['b', '2=3'],
  ]
);
check('header 按冒号切', parseLines('Accept: application/json\nX-Empty:', ':'), [
  ['Accept', 'application/json'],
  ['X-Empty', ''],
]);

// ---------------------------------------------------------------- URL query
check('无 query 时原样', appendQuery('https://a.com', ''), 'https://a.com');
check('拼 query', appendQuery('https://a.com', 'a=1\nb=2'), 'https://a.com?a=1&b=2');
check('已有问号用 &', appendQuery('https://a.com?x=1', 'a=1'), 'https://a.com?x=1&a=1');
check('中文做 urlencode', appendQuery('https://a.com', 'q=张三'), 'https://a.com?q=%E5%BC%A0%E4%B8%89');

// ---------------------------------------------------------------- 预设请求头
check('空文本插入预设', insertHeader('', 'Accept: application/json'), 'Accept: application/json');
check(
  '追加到已有请求头',
  insertHeader('X-Token: abc', 'Accept: application/json'),
  'X-Token: abc\nAccept: application/json'
);
check(
  '同名不重复（忽略大小写）',
  insertHeader('accept: text/html', 'Accept: application/json'),
  'accept: text/html'
);
check('注释不算已存在', insertHeader('# Accept: old', 'Accept: application/json'), '# Accept: old\nAccept: application/json');
check('预设列表非空', HEADER_PRESETS.length > 0, true);

// ---------------------------------------------------------------- 完整命令
check('空 URL 拦截', generateCurl({ url: '' }).command, '');

const simple = generateCurl({ method: 'GET', url: 'https://a.com' });
check('简单 GET', simple.command, "curl -X GET 'https://a.com'");

const withHeader = generateCurl({
  method: 'GET',
  url: 'https://a.com',
  headers: 'Accept: application/json\nX-Token: abc123',
});
check(
  '带 header 的 GET',
  withHeader.command,
  "curl -X GET 'https://a.com' \\\n  -H 'Accept: application/json' \\\n  -H 'X-Token: abc123'"
);

const jsonPost = generateCurl({
  method: 'POST',
  url: 'https://a.com/api',
  bodyType: 'json',
  body: '{"name":"张三"}',
});
check(
  'JSON POST 自动补 Content-Type',
  jsonPost.command,
  "curl -X POST 'https://a.com/api' \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"name\":\"张三\"}'"
);

const customContentType = generateCurl({
  method: 'POST',
  url: 'https://a.com',
  headers: 'Content-Type: application/json; charset=utf-8',
  bodyType: 'json',
  body: '{}',
});
check(
  '用户自定义 Content-Type 不重复添加',
  (customContentType.command.match(/Content-Type/g) || []).length,
  1
);

const formPost = generateCurl({
  method: 'POST',
  url: 'https://a.com',
  bodyType: 'form',
  body: 'a=1\nb=张三',
});
check('form 用 data-urlencode', formPost.command.includes("--data-urlencode 'a=1'"), true);
check('form 自动 Content-Type', formPost.command.includes('application/x-www-form-urlencoded'), true);

const bearer = generateCurl({
  method: 'GET',
  url: 'https://a.com',
  authType: 'bearer',
  authValue: 'token123',
});
check('Bearer 认证', bearer.command.includes("-H 'Authorization: Bearer token123'"), true);

const basic = generateCurl({
  method: 'GET',
  url: 'https://a.com',
  authType: 'basic',
  authValue: 'admin:pass',
});
check('Basic 认证用 -u', basic.command.includes("-u 'admin:pass'"), true);

const getWithBody = generateCurl({
  method: 'GET',
  url: 'https://a.com',
  bodyType: 'raw',
  body: 'hello',
});
check('GET 带 body 给警告', getWithBody.warnings.length, 1);

// 示例配置要能生成有效命令
const sample = generateCurl(SAMPLE_CONFIG);
check('示例生成非空命令', sample.command.length > 0, true);
check('示例里单引号被转义', sample.command.includes("it'\\''s"), true);

console.log(`\n${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
