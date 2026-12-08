'use strict';

/** 文本对比逻辑层单测：不依赖 DOM，Node 直接跑 */

import {
  splitLines,
  diffLines,
  diffChars,
  buildSideBySide,
  summarize,
  toUnifiedDiff,
  compareText,
} from '../../src/tools/text-diff/diff.js';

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

console.log('== 按行拆分 ==');
check('普通两行', splitLines('a\nb'), ['a', 'b']);
check('忽略末尾换行', splitLines('a\nb\n'), ['a', 'b']);
check('空文本', splitLines(''), []);
check('CRLF 归一', splitLines('a\r\nb'), ['a', 'b']);
check('纯空行保留', splitLines('a\n\nb'), ['a', '', 'b']);

console.log('== 行级 diff ==');
const same = diffLines(['a', 'b'], ['a', 'b']);
check('完全相同', same.map((r) => r.type), ['equal', 'equal']);

const addOne = diffLines(['a', 'b'], ['a', 'x', 'b']);
check('中间插入', addOne.map((r) => r.type), ['equal', 'insert', 'equal']);

const delOne = diffLines(['a', 'x', 'b'], ['a', 'b']);
check('中间删除', delOne.map((r) => r.type), ['equal', 'delete', 'equal']);

const replace = diffLines(['a', 'old', 'b'], ['a', 'new', 'b']);
check('整行替换（删除+插入）', replace.map((r) => r.type), ['equal', 'delete', 'insert', 'equal']);

const allNew = diffLines([], ['x', 'y']);
check('全新增', allNew.map((r) => r.type), ['insert', 'insert']);
check('全新增行号', allNew.map((r) => r.bLine), [1, 2]);

const allDel = diffLines(['x'], []);
check('全删除', allDel.map((r) => r.type), ['delete']);

console.log('== 行号正确性 ==');
const numbered = diffLines(['keep', 'del'], ['ins', 'keep']);
const equalRow = numbered.find((r) => r.type === 'equal');
check('equal 两侧行号', [equalRow.aLine, equalRow.bLine], [1, 2]);
const delRow = numbered.find((r) => r.type === 'delete');
check('delete 只有左行号', [delRow.aLine, delRow.bLine], [2, null]);
const insRow = numbered.find((r) => r.type === 'insert');
check('insert 只有右行号', [insRow.aLine, insRow.bLine], [null, 1]);

console.log('== 忽略选项 ==');
check('忽略大小写', diffLines(['ABC'], ['abc'], { ignoreCase: true }).map((r) => r.type), ['equal']);
check('不忽略时算差异', diffLines(['ABC'], ['abc']).some((r) => r.type !== 'equal'), true);
check(
  '忽略首尾空白',
  diffLines(['  a  b '], ['a b'], { ignoreWhitespace: true }).map((r) => r.type),
  ['equal']
);

console.log('== 字符级 diff ==');
check('单字替换', diffChars('abc', 'axc').map((p) => [p.text, p.type]), [
  ['a', 'equal'],
  ['b', 'del'],
  ['x', 'ins'],
  ['c', 'equal'],
]);
check('纯增加', diffChars('ac', 'abc').map((p) => [p.text, p.type]), [
  ['a', 'equal'],
  ['b', 'ins'],
  ['c', 'equal'],
]);
check('纯删除', diffChars('abc', 'ac').map((p) => [p.text, p.type]), [
  ['a', 'equal'],
  ['b', 'del'],
  ['c', 'equal'],
]);
check('完全相同', diffChars('abc', 'abc').map((p) => p.type), ['equal']);

console.log('== 并排视图 ==');
const raw = diffLines(['a', 'old', 'b'], ['a', 'new', 'b']);
const side = buildSideBySide(raw);
check('一对 delete+insert 合并成 change', side.map((r) => r.type), ['equal', 'change', 'equal']);
check('change 两侧文本', [side[1].aText, side[1].bText], ['old', 'new']);
check('左侧不含新增片段', side[1].aParts.every((p) => p.type !== 'ins'), true);
check('右侧不含删除片段', side[1].bParts.every((p) => p.type !== 'del'), true);

const multiDel = buildSideBySide(diffLines(['a', 'x1', 'x2'], ['a', 'y1']));
check('不配对的删除保留', multiDel.map((r) => r.type), ['equal', 'change', 'delete']);

console.log('== 统计 ==');
const stats = summarize(buildSideBySide(diffLines(['a', 'old'], ['a', 'new', 'extra'])));
check('change 计数', stats.change, 1);
check('insert 计数', stats.insert, 1);
check('equal 计数', stats.equal, 1);

console.log('== unified diff ==');
const unified = toUnifiedDiff(diffLines(['a', 'b'], ['a', 'c']), 'A', 'B');
check('头部标记', unified.split('\n').slice(0, 2), ['--- A', '+++ B']);
check('包含删除行', unified.includes('- b'), true);
check('包含新增行', unified.includes('+ c'), true);

console.log('== compareText 一体化 ==');
const cmp = compareText('a\nold\nb', 'a\nnew\nb');
check('rows 结构', cmp.rows.map((r) => r.type), ['equal', 'change', 'equal']);
check('stats', [cmp.stats.change, cmp.stats.equal], [1, 2]);
check('unified 非空', cmp.unified.length > 0, true);

const emptyBoth = compareText('', '');
check('两边都空', emptyBoth.rows.length, 0);

console.log(`\n${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
