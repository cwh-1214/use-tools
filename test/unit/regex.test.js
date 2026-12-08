'use strict';

/** 正则逻辑层单测：不依赖 DOM，Node 直接跑 */

import {
  compilePattern,
  highlightSegments,
  matchDetails,
  replaceText,
} from '../../src/tools/regex/engine.js';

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

console.log('== 正则编译 ==');
check('合法正则', compilePattern('(\\w+)@(\\w+)', 'g').error, null);
check('flags 正确', compilePattern('a', 'gi').re.flags, 'gi');
check('非法正则返回错误', typeof compilePattern('[', 'g').error === 'string', true);
check('非法时 re 为空', compilePattern('[', 'g').re, null);

console.log('== 高亮切分 ==');
const segs = highlightSegments('a1 b22 c', compilePattern('\\d+', 'g').re);
check('片段数量', segs.length, 5);
check('命中片段', segs.filter((s) => s.hit).map((s) => s.text), ['1', '22']);
check('未命中片段', segs.filter((s) => !s.hit).map((s) => s.text), ['a', ' b', ' c']);
check('无匹配时原样返回', highlightSegments('abc', /z/g), [{ text: 'abc', hit: false }]);
check('零宽匹配不死循环', highlightSegments('abc', /(?=b)/g).length > 0, true);

console.log('== 匹配详情 ==');
const rows = matchDetails('a1 b22', compilePattern('(\\w)(\\d+)', 'g').re);
check('匹配条数', rows.length, 2);
check('第一条完整匹配', rows[0].full, 'a1');
check('第一条起始位置', rows[0].index, 0);
check('捕获组文本', rows[0].groups.map((g) => g.text), ['a', '1']);
check('无 g 时只报第一处', matchDetails('aa', compilePattern('a', '').re).length, 1);

console.log('== 替换 ==');
const re = compilePattern('(\\w+)@(\\w+)', 'g').re;
check('$1/$2 替换', replaceText('a@b c@d', re, '$2-$1').text, 'b-a d-c');
check('无匹配保持不变', replaceText('hello', re, 'x').text, 'hello');
check('引用捕获组', replaceText('abc', compilePattern('(b)', 'g').re, '[$1]').text, 'a[b]c');

console.log(`\n${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
