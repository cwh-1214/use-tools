// 端到端场景：文本对比
// 验证行级增删改、行内字符级高亮、忽略选项、只看差异、统计与复制。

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
  const left = () => q('[data-role="left"]');
  const right = () => q('[data-role="right"]');
  const diff = () => q('[data-role="diff"]');
  const statusText = () => q('.status-text')?.textContent || '';
  const statNum = (label) => {
    const card = Array.from(document.querySelectorAll('[data-role="stats"] .stat')).find(
      (el) => el.querySelector('.stat-lbl')?.textContent === label
    );
    return card ? Number(card.querySelector('.stat-num').textContent) : null;
  };

  const type = async (el, value, wait = 400) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(wait); // 防抖 260ms
  };

  const clickLabel = async (label, wait = 250) => {
    const el = Array.from(document.querySelectorAll('button, .check-label')).find(
      (b) => b.textContent === label
    );
    if (!el) throw new Error(`找不到：${label}`);
    el.click();
    await sleep(wait);
  };

  // ---------------- 阶段 1：挂载 ----------------
  location.hash = '#/text-diff';
  await sleep(500);
  assert('工具已挂载', Boolean(left() && right() && diff()), true);
  assert('初始状态提示', statusText(), '两边都填入文本后自动对比');

  // ---------------- 阶段 2：完全相同 ----------------
  await type(left(), 'a\nb\nc');
  await type(right(), 'a\nb\nc');
  assert('完全一致的状态', /两段完全一致/.test(statusText()), true);
  assert('相同行数', statNum('相同'), 3);
  assert('视图提示一致', diff().innerText.includes('两段文本完全一致'), true);

  // ---------------- 阶段 3：新增一行 ----------------
  await type(right(), 'a\nx\nb\nc');
  assert('新增行统计', statNum('新增'), 1);
  assert('新增行有 is-insert', diff().querySelectorAll('.diff-row.is-insert').length >= 1, true);

  // ---------------- 阶段 4：删除一行 ----------------
  await type(left(), 'a\nb\nc\nd');
  await type(right(), 'a\nb\nc');
  assert('删除行统计', statNum('删除'), 1);
  assert('删除行有 is-delete', diff().querySelectorAll('.diff-row.is-delete').length >= 1, true);

  // ---------------- 阶段 5：修改一行（行内高亮） ----------------
  await type(left(), 'hello world');
  await type(right(), 'hello there world');
  assert('修改行统计', statNum('修改'), 1);
  assert('有行内新增片段', diff().querySelectorAll('.diff-word-ins').length >= 1, true);

  // ---------------- 阶段 6：忽略大小写 ----------------
  await type(left(), 'ABC');
  await type(right(), 'abc');
  assert('默认区分大小写', statNum('修改') + statNum('新增') + statNum('删除') > 0, true);
  await clickLabel('忽略大小写', 400);
  assert('忽略大小写后一致', /两段完全一致/.test(statusText()), true);
  await clickLabel('忽略大小写', 400); // 还原

  // ---------------- 阶段 7：忽略空白 ----------------
  await type(left(), 'a  b');
  await type(right(), 'a b');
  assert('默认空白算差异', statNum('修改') > 0, true);
  await clickLabel('忽略空白', 400);
  assert('忽略空白后一致', /两段完全一致/.test(statusText()), true);
  await clickLabel('忽略空白', 400);

  // ---------------- 阶段 8：只看差异 ----------------
  await type(left(), 'same\ndel');
  await type(right(), 'same\nadd');
  const beforeRows = diff().querySelectorAll('.diff-row').length;
  await clickLabel('只看差异', 300);
  const afterRows = diff().querySelectorAll('.diff-row').length;
  assert('只看差异会减少行数', afterRows < beforeRows, true);
  const hasEqualRow = Array.from(diff().querySelectorAll('.diff-row')).some((r) =>
    r.classList.contains('is-equal')
  );
  assert('只看差异时没有相同行', hasEqualRow, false);
  await clickLabel('只看差异', 300);

  // ---------------- 阶段 9：左右互换 ----------------
  await type(left(), 'L1');
  await type(right(), 'R1');
  await clickLabel('左右互换', 400);
  assert('互换后左值', left().value, 'R1');
  assert('互换后右值', right().value, 'L1');

  // ---------------- 阶段 10：清空 ----------------
  await clickLabel('清空', 400);
  assert('清空后状态', statusText(), '两边都填入文本后自动对比');
  assert('清空后视图为空提示', diff().innerText.includes('两边都填入文本后自动对比'), true);

  console.log(`断言 ${assertions} 条，失败 ${failures.length} 条`);
  if (failures.length) throw new Error(failures.join(' | '));
  return { ok: true, assertions };
})();
