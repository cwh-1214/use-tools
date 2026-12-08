// 端到端场景：正则测试器
// 验证实时匹配、高亮、捕获组详情与替换预览。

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
  const pattern = () => q('[data-role="pattern"]');
  const text = () => q('[data-role="test-text"]');
  const replacement = () => q('[data-role="replacement"]');
  const highlight = () => q('[data-role="highlight"]');
  const details = () => q('[data-role="details"]');
  const replace = () => q('[data-role="replace"]');
  const replaceToggle = () => q('[data-role="replace-toggle"]');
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

  // ---------------- 阶段 1：工具挂载 ----------------
  location.hash = '#/regex';
  await sleep(500);
  assert('工具已挂载', Boolean(pattern() && text() && highlight()), true);
  assert('初始状态提示', statusText(), '输入正则和测试文本后实时匹配');

  // 替换默认关闭：只做匹配时这些部件都不该出现
  assert('替换默认关闭', replaceToggle().checked, false);
  assert('默认隐藏替换输入框', replacement().closest('.field').style.display, 'none');
  assert('默认隐藏替换预览', replace().closest('.field').style.display, 'none');
  const copyReplaceBtn = Array.from(document.querySelectorAll('#tool-actions button')).find(
    (b) => b.textContent.trim() === '复制'
  );
  assert('默认隐藏复制替换结果', copyReplaceBtn?.style.display, 'none');

  // ---------------- 阶段 2：填入示例 ----------------
  await click('填入示例');
  assert('示例正则', pattern().value, '(\\w+)@(\\w+\\.com)');
  assert('匹配两处', /匹配 2 处/.test(statusText()), true);
  assert('高亮片段数', highlight().querySelectorAll('.regex-hit').length, 2);
  assert('详情列表两行', details().querySelectorAll('.row').length, 2);
  assert('捕获组出现在详情', details().innerText.includes('$1='), true);

  // ---------------- 阶段 3：修改正则 ----------------
  await type(pattern(), '(\\d+)');
  assert('换正则后无匹配', /没有匹配项/.test(statusText()), true);
  assert('无匹配时高亮为空', highlight().querySelectorAll('.regex-hit').length, 0);

  await type(text(), '订单 123 和 456');
  assert('新文本匹配两处', /匹配 2 处/.test(statusText()), true);
  assert('高亮两个数字', Array.from(highlight().querySelectorAll('.regex-hit')).map((e) => e.textContent), ['123', '456']);

  // ---------------- 阶段 4：替换（默认关闭，先开启） ----------------
  replaceToggle().click();
  await sleep(250);
  assert('开启替换后已勾选', replaceToggle().checked, true);
  assert('开启后显示替换输入框', replacement().closest('.field').style.display, '');
  assert('开启后显示替换预览', replace().closest('.field').style.display, '');
  assert('开启后显示复制按钮', copyReplaceBtn?.style.display, '');
  assert('填入示例时预置替换串', replacement().value, '$1 => $2');
  assert('开启后预览出结果', replace().textContent, '订单 123 => $2 和 456 => $2');

  await type(replacement(), '#$1');
  assert('替换结果', replace().textContent, '订单 #123 和 #456');

  // ---------------- 阶段 5：flags 开关 ----------------
  await type(pattern(), 'abc');
  await type(text(), 'abc ABC');
  assert('默认区分大小写', /匹配 1 处/.test(statusText()), true);
  await click('忽略大小写 i');
  assert('开启 i 后匹配两处', /匹配 2 处/.test(statusText()), true);
  const iBtn = Array.from(document.querySelectorAll('.seg-regex-flags button')).find(
    (b) => b.textContent.includes('忽略大小写')
  );
  assert('i 按钮为选中态', iBtn.classList.contains('is-on'), true);
  await click('全局 g');
  assert('关闭 g 后只匹配一处', /匹配 1 处/.test(statusText()), true);

  // ---------------- 阶段 6：非法正则 ----------------
  await type(pattern(), '[');
  assert('非法正则报错', /正则语法错误/.test(statusText()), true);
  assert('非法时不高亮', highlight().querySelectorAll('.regex-hit').length, 0);

  // ---------------- 阶段 7：清空 ----------------
  await click('清空');
  assert('清空后状态', statusText(), '输入正则和测试文本后实时匹配');
  assert('清空后替换区为空', replace().textContent, '');

  console.log(`断言 ${assertions} 条，失败 ${failures.length} 条`);
  if (failures.length) throw new Error(failures.join(' | '));
  return { ok: true, assertions };
})();
