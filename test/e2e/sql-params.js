// 端到端场景：SQL 参数填充
// 验证实时填充、类型引号策略、字符串内 ? 不替换、日志拆分、参数不足提示。

(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const failures = [];
  let assertions = 0;

  const assert = (label, actual, expected) => {
    assertions += 1;
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) {
      console.log(`  ok   ${label}`);
    } else {
      failures.push(`${label}: 期望 ${e}，实际 ${a}`);
      console.log(`  FAIL ${label}: 期望 ${e}，实际 ${a}`);
    }
  };

  const q = (sel) => document.querySelector(sel);
  const sql = () => q('[data-role="sql"]');
  const params = () => q('[data-role="params"]');
  const output = () => q('[data-role="output"]');
  const statusText = () => q('.status-text')?.textContent || '';

  const type = async (el, value, wait = 250) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(wait);
  };

  const click = async (label, wait = 200) => {
    const btn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === label
    );
    if (!btn) throw new Error(`找不到按钮：${label}`);
    btn.click();
    await sleep(wait);
  };

  // ---------------- 阶段 1：挂载 ----------------
  location.hash = '#/sql-params';
  await sleep(500);
  assert('工具已挂载（三个编辑区）', document.querySelectorAll('.tool-view textarea').length, 3);
  assert('初始状态提示', statusText(), '填好 SQL 与参数后自动填充');

  // ---------------- 阶段 2：基本填充 ----------------
  await type(sql(), 'SELECT * FROM user WHERE id = ? AND name = ?');
  await type(params(), '1001(Long), 张三(String)');
  assert('字符串加引号、数字不加', output().value, "SELECT * FROM user WHERE id = 1001 AND name = '张三'");
  assert('状态报告已填充', /已填充 2 个占位符/.test(statusText()), true);

  // ---------------- 阶段 3：字符串里的 ? 不替换 ----------------
  await type(sql(), "SELECT * FROM t WHERE note = 'what?' AND id = ?");
  await type(params(), '7(Integer)');
  assert('字符串内问号保留', output().value, "SELECT * FROM t WHERE note = 'what?' AND id = 7");

  // ---------------- 阶段 4：null 与布尔 ----------------
  await type(sql(), 'UPDATE t SET a = ?, b = ?, c = ? WHERE id = ?');
  await type(params(), 'null, true, 2024-01-01(Timestamp), 9(Integer)');
  assert(
    'null/布尔/日期/数字',
    output().value,
    "UPDATE t SET a = NULL, b = true, c = '2024-01-01' WHERE id = 9"
  );

  // ---------------- 阶段 5：参数不足 ----------------
  await type(sql(), 'SELECT * FROM t WHERE a = ? AND b = ?');
  await type(params(), '1(Integer)');
  assert('不足时保留问号', output().value, 'SELECT * FROM t WHERE a = 1 AND b = ?');
  assert('提示参数不够', /参数不够/.test(statusText()), true);

  // ---------------- 阶段 6：参数多余 ----------------
  await type(sql(), 'DELETE FROM t WHERE id = ?');
  await type(params(), '1(Integer), 2(Integer)');
  assert('多余参数被忽略', output().value, 'DELETE FROM t WHERE id = 1');
  assert('提示多给参数', /多给了 1 个参数/.test(statusText()), true);

  // ---------------- 阶段 7：示例与整段日志拆分 ----------------
  await click('示例日志');
  // 示例日志填的是「日志原文」而不是拆好的结果，和「填入示例」要能看出区别
  assert('示例日志填入整段原文', sql().value.includes('Preparing:'), true);
  assert('示例日志时参数框为空', params().value, '');
  assert('示例日志引导拆分', /点「从日志拆分」/.test(statusText()), true);

  await click('从日志拆分', 350);
  assert('拆分后 SQL 干净', sql().value.startsWith('SELECT id, name, email'), true);
  assert('拆分后参数就位', params().value.includes('2(Long), %张%(String)'), true);
  assert(
    '日志直出可执行 SQL',
    output().value.includes("name LIKE '%张%'") && output().value.includes('LIMIT 0, 20'),
    true
  );

  // 「填入示例」是手写 SQL + 参数，侧重类型引号策略，与日志示例完全不同
  await click('填入示例', 350);
  assert('手写示例是 UPDATE', sql().value.startsWith('UPDATE sys_user'), true);
  assert('手写示例参数带日期与 null', params().value.includes('Timestamp') && params().value.includes('null'), true);
  assert(
    '手写示例展示引号策略',
    output().value.includes("'张三'") &&
      output().value.includes("'2026-03-01 10:20:30'") &&
      output().value.includes('NULL'),
    true
  );

  // ---------------- 阶段 8：手工粘日志到 SQL 框再拆分 ----------------
  await type(sql(), `==>  Preparing: SELECT * FROM t WHERE id = ?
==> Parameters: 5(Long)`);
  await type(params(), '');
  // 粘日志原文后先给引导，别直接算成 SQL
  assert('粘日志原文时引导拆分', /点「从日志拆分」/.test(statusText()), true);
  await click('从日志拆分', 350);
  assert('手工拆分后 SQL', sql().value, 'SELECT * FROM t WHERE id = ?');
  assert('手工拆分后参数', params().value, '5(Long)');
  assert('手工拆分后结果', output().value, 'SELECT * FROM t WHERE id = 5');

  // ---------------- 阶段 9：清空 ----------------
  await click('清空');
  assert('清空后输出为空', output().value, '');
  assert('清空后状态复原', statusText(), '填好 SQL 与参数后自动填充');

  // ---------------- 阶段 10：无占位符 ----------------
  await type(sql(), 'SELECT 1');
  await type(params(), '');
  assert('无占位符原样输出', output().value, 'SELECT 1');

  console.log(`断言 ${assertions} 条，失败 ${failures.length} 条`);
  if (failures.length) throw new Error(failures.join(' | '));
  return { ok: true, assertions };
})();
