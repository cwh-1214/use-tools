'use strict';

/** SQL 参数填充逻辑层单测：不依赖 DOM，Node 直接跑 */

import fs from 'node:fs';

import {
  parseParams,
  renderParam,
  fillSql,
  countPlaceholders,
  splitLog,
} from '../../src/tools/sql-params/fill.js';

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

console.log('== 参数解析 ==');
check(
  'MyBatis 带类型',
  parseParams('1001(Long), 张三(String)'),
  [
    { value: '1001', type: 'Long', quoted: false },
    { value: '张三', type: 'String', quoted: true },
  ]
);
check('去掉 Parameters 前缀', parseParams('Parameters: 1(Integer)').length, 1);
check('去掉 ==> 前缀', parseParams('==> Parameters: 1(Integer)').length, 1);
check('数组外壳', parseParams("[1, 'abc']"), [
  { value: '1', type: '', quoted: null },
  { value: 'abc', type: '', quoted: null },
]);
check(
  '字符串值里带逗号不被切错',
  parseParams('a,b(String), 2(Integer)'),
  [
    { value: 'a,b', type: 'String', quoted: true },
    { value: '2', type: 'Integer', quoted: false },
  ]
);
check(
  '混合写法（部分不带类型）',
  parseParams('null, true, 2024-01-01(Timestamp), 9(Integer)'),
  [
    { value: 'null', type: '', quoted: null },
    { value: 'true', type: '', quoted: null },
    { value: '2024-01-01', type: 'Timestamp', quoted: true },
    { value: '9', type: 'Integer', quoted: false },
  ]
);
check('空参数列表', parseParams(''), []);
check('空字符串参数', parseParams('(String)'), [{ value: '', type: 'String', quoted: true }]);
check('null 参数', parseParams('null'), [{ value: 'null', type: '', quoted: null }]);

console.log('== 单参数渲染 ==');
check('字符串加引号', renderParam({ value: 'abc', type: 'String', quoted: true }), "'abc'");
check('数字不加引号', renderParam({ value: '42', type: 'Long', quoted: false }), '42');
check('null 转 NULL', renderParam({ value: 'null', type: '', quoted: null }), 'NULL');
check('字符串里的单引号转义', renderParam({ value: "O'Brien", type: 'String', quoted: true }), "'O''Brien'");
check('日期加引号', renderParam({ value: '2024-01-01', type: 'Timestamp', quoted: true }), "'2024-01-01'");
check('无类型纯数字按数字', renderParam({ value: '123', type: '', quoted: null }), '123');
check('无类型非数字按字符串', renderParam({ value: 'abc', type: '', quoted: null }), "'abc'");
check('布尔不加引号', renderParam({ value: 'true', type: 'Boolean', quoted: false }), 'true');
check('空字符串加引号', renderParam({ value: '', type: 'String', quoted: true }), "''");

console.log('== 占位符统计 ==');
check('两个占位符', countPlaceholders('WHERE a = ? AND b = ?'), 2);
check('字符串里的问号不算', countPlaceholders("WHERE a = '?' AND b = ?"), 1);
check('注释里的问号不算', countPlaceholders('-- 这是 ? 注释\nWHERE a = ?'), 1);
check('块注释里的问号不算', countPlaceholders('/* ? */ WHERE a = ?'), 1);

console.log('== 填充 ==');
const r1 = fillSql('SELECT * FROM user WHERE id = ? AND name = ?', parseParams('1001(Long), 张三(String)'));
check('基本填充', r1.sql, "SELECT * FROM user WHERE id = 1001 AND name = '张三'");
check('填充计数', r1.filled, 2);
check('剩余为 0', r1.remaining, 0);

const r2 = fillSql("SELECT * FROM t WHERE note = 'what?' AND id = ?", parseParams('7(Integer)'));
check('字符串里的 ? 不替换', r2.sql, "SELECT * FROM t WHERE note = 'what?' AND id = 7");

const r3 = fillSql('SELECT * FROM t WHERE a = ? -- 这里有个 ? 注释', parseParams('1(Integer)'));
check('注释里的 ? 不替换', r3.sql, 'SELECT * FROM t WHERE a = 1 -- 这里有个 ? 注释');

const r4 = fillSql('UPDATE t SET x = ? WHERE y = ?', parseParams('1(Integer)'));
check('参数不足时保留问号', r4.sql, 'UPDATE t SET x = 1 WHERE y = ?');
check('缺参数计数', r4.missing, 1);

const r5 = fillSql('DELETE FROM t WHERE id = ?', parseParams('1(Integer), 2(Integer)'));
check('参数多余', r5.extra, 1);
check('用前 N 个', r5.sql, 'DELETE FROM t WHERE id = 1');

const r6 = fillSql("INSERT INTO t (a,b) VALUES (?,?)", parseParams("a'b(String), null"));
check('插入含单引号与 null', r6.sql, "INSERT INTO t (a,b) VALUES ('a''b',NULL)");

const r7 = fillSql('SELECT * FROM t WHERE x = "?" AND y = ?', parseParams('9(Integer)'));
check('双引号里的 ? 不替换', r7.sql, 'SELECT * FROM t WHERE x = "?" AND y = 9');

const r8 = fillSql('SELECT `?` FROM t WHERE id = ?', parseParams('5(Integer)'));
check('反引号里的 ? 不替换', r8.sql, 'SELECT `?` FROM t WHERE id = 5');

console.log('== 日志拆分 ==');
const log = `==>  Preparing: SELECT * FROM user WHERE id = ? AND name = ?
==> Parameters: 1001(Long), 张三(String)
<==      Total: 1`;
const split = splitLog(log);
check('拆出 SQL', split.sql, 'SELECT * FROM user WHERE id = ? AND name = ?');
check('拆出参数', split.params, '1001(Long), 张三(String)');
check('识别到日志', split.found, true);
check('非日志文本不误判', splitLog('随便一段话').found, false);

// 端到端：日志 → 完整 SQL
const e2e = fillSql(split.sql, parseParams(split.params));
check('日志直出可执行 SQL', e2e.sql, "SELECT * FROM user WHERE id = 1001 AND name = '张三'");

// 值本身带括号：不能把 (5) 当成类型标记，否则一个参数会被拆成两个、后续全部错位
const parenCases = [
  ['4(5)(String), 张三(String)', ['4(5)', '张三']],
  ['169.100.002(审结日期)(String), 2026.01.01(String)', ['169.100.002(审结日期)', '2026.01.01']],
  ['湖北省阳新县(城关镇)兴田村(String), 4(5)(String)', ['湖北省阳新县(城关镇)兴田村', '4(5)']],
  ['a(String), (String), b(Long)', ['a', '', 'b']],
  ['null, null(String), 1(Long)', ['null', 'null', '1']],
];
for (const [raw, expected] of parenCases) {
  const parsed = parseParams(raw);
  check(`值带括号不误拆: ${raw}`, parsed.map((p) => p.value), expected);
}
check(
  '值带括号后填充正确',
  fillSql('SELECT * FROM t WHERE a = ? AND b = ?', parseParams('4(5)(String), 张三(String)')).sql,
  "SELECT * FROM t WHERE a = '4(5)' AND b = '张三'"
);

// 真实日志回归：kec1 的 255 个参数里混着大量无类型 null、空值 (String)、
// 值含括号 I69.100x002(String)，早期实现少算了 8 个参数导致末尾留下问号。
const fixturePath = new URL('./fixtures/kec1-params.txt', import.meta.url);
const realParams = fs.readFileSync(fixturePath, 'utf8').trim();
const realParsed = parseParams(realParams);
check('真实日志：255 个参数一个不少', realParsed.length, 255);
check('真实日志：末尾参数正确', realParsed[realParsed.length - 1].value, 'null');
check('真实日志：值带括号的参数正确', realParsed.find((p) => p.value.includes('I69.100x002'))?.type, 'String');

console.log(`\n${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
