// 端到端场景：curl 命令生成
// 验证 method / query / header / body / auth / shell 转义 / 复制。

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
  const url = () => q('[data-role="url"]');
  const query = () => q('[data-role="query"]');
  const headers = () => q('[data-role="headers"]');
  const body = () => q('[data-role="body"]');
  const authValue = () => q('[data-role="auth-value"]');
  const output = () => q('[data-role="output"]');
  const statusText = () => q('.status-text')?.textContent || '';

  const type = async (el, value, wait = 220) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(wait);
  };

  const click = async (label, wait = 220) => {
    const btn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent.trim() === label
    );
    if (!btn) throw new Error(`找不到按钮：${label}`);
    btn.click();
    await sleep(wait);
  };

  // ---------------- 阶段 1：挂载 ----------------
  location.hash = '#/curl';
  await sleep(500);
  assert('工具已挂载', Boolean(url() && output() && q('.curl-method')), true);
  assert('初始提示', statusText(), '填好 URL 后自动生成命令');

  // ---------------- 阶段 2：简单 GET ----------------
  await type(url(), 'https://api.example.com/users');
  assert('GET 命令', output().value, "curl -X GET 'https://api.example.com/users'");
  assert('生成后状态', /可直接复制到 Linux 终端/.test(statusText()), true);

  // ---------------- 阶段 3：method 切换 ----------------
  await click('POST');
  assert('切到 POST', output().value.startsWith('curl -X POST'), true);

  // ---------------- 阶段 4：query 与 header ----------------
  await type(query(), 'page=1\nkeyword=张三');
  assert('query 拼接并 urlencode', output().value.includes('page=1&keyword=%E5%BC%A0%E4%B8%89'), true);

  await type(headers(), 'Accept: application/json\nX-Token: abc123');
  assert('header 输出', output().value.includes("-H 'Accept: application/json'"), true);
  assert('header 多个', output().value.includes("-H 'X-Token: abc123'"), true);

  // 预设请求头：选中后追加，同名不重复
  const preset = q('[data-role="header-preset"]');
  assert('预设下拉存在', Boolean(preset), true);
  preset.value = 'Referer: https://example.com';
  preset.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(250);
  assert('预设头已追加', headers().value.includes('Referer: https://example.com'), true);
  assert('下拉重置回提示', preset.value, '');
  preset.value = 'Accept: text/plain';
  preset.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(250);
  assert('同名头不重复添加', (headers().value.match(/Accept:/gi) || []).length, 1);

  // ---------------- 阶段 5：JSON body ----------------
  await click('JSON');
  assert('JSON 类型显示 body 框', body().style.display, '');
  await type(body(), '{"name":"张三"}');
  assert('自动补 Content-Type', output().value.includes("-H 'Content-Type: application/json'"), true);
  assert('body 输出', output().value.includes("-d '{\"name\":\"张三\"}'"), true);

  // ---------------- 阶段 6：shell 转义（关键） ----------------
  await type(body(), '{"quote":"it\'s"}');
  assert('单引号被转义', output().value.includes("it'\\''s"), true);

  // ---------------- 阶段 7：认证 ----------------
  await click('Bearer');
  assert('认证框显示', authValue().style.display, '');
  await type(authValue(), 'token123');
  assert('Bearer 输出', output().value.includes("-H 'Authorization: Bearer token123'"), true);

  await click('Basic');
  assert('切 Basic 后清空旧 Bearer', output().value.includes('Bearer'), false);
  await type(authValue(), 'admin:pass');
  assert('Basic 用 -u', output().value.includes("-u 'admin:pass'"), true);

  // ---------------- 阶段 8：表单 body ----------------
  await click('表单');
  await type(body(), 'a=1\nb=hello world');
  assert('表单用 data-urlencode', output().value.includes("--data-urlencode 'a=1'"), true);
  assert('表单含空格的值', output().value.includes("--data-urlencode 'b=hello world'"), true);

  // ---------------- 阶段 9：无 body / 无认证时隐藏输入 ----------------
  const clickInSeg = async (segClass, label, wait = 200) => {
    const btn = Array.from(document.querySelectorAll(`${segClass} button`)).find(
      (b) => b.textContent.trim() === label
    );
    if (!btn) throw new Error(`找不到 ${segClass} 里的按钮：${label}`);
    btn.click();
    await sleep(wait);
  };
  await clickInSeg('.curl-opts .field:nth-child(2) .seg', '无'); // 认证
  await clickInSeg('.curl-opts .field:nth-child(1) .seg', '无'); // 请求体
  assert('认证框隐藏', authValue().style.display, 'none');
  assert('body 框隐藏', body().style.display, 'none');

  // ---------------- 阶段 10：填入示例与清空 ----------------
  await click('填入示例');
  assert('示例 URL', url().value, 'https://jsonplaceholder.typicode.com/posts');
  assert('示例是 POST', output().value.startsWith('curl -X POST'), true);
  assert('示例含转义', output().value.includes("it'\\''s"), true);

  await click('清空');
  assert('清空 URL', url().value, '');
  assert('清空输出', output().value, '');
  assert('清空后状态', statusText(), '填好 URL 后自动生成命令');

  console.log(`断言 ${assertions} 条，失败 ${failures.length} 条`);
  if (failures.length) throw new Error(failures.join(' | '));
  return { ok: true, assertions };
})();
