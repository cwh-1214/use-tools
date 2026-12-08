// 端到端场景：编解码（Base64 / URL / Unicode / JWT）
// 验证四类转换结果、模块切换的选中态、JWT 卡片与时间字段。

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
  const input = () => q('[data-role="codec-input"]');
  const output = () => q('[data-role="codec-output"]');
  const statusText = () => q('.status-text')?.textContent || '';
  const segBtn = (label) =>
    Array.from(document.querySelectorAll('.toolbar .seg button')).find(
      (b) => b.textContent === label
    );
  const isOn = (label) => Boolean(segBtn(label)?.classList.contains('is-on'));

  const type = async (value, wait = 260) => {
    const el = input();
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(wait);
  };

  const pick = async (label, wait = 260) => {
    const btn = segBtn(label);
    if (!btn) throw new Error(`找不到模块按钮：${label}`);
    btn.click();
    await sleep(wait);
  };

  // ---------------- 阶段 1：初始为 Base64 编码 ----------------
  location.hash = '#/base64';
  await sleep(500);
  assert('工具已挂载', Boolean(input() && output()), true);
  assert('默认选中 Base64', isOn('Base64'), true);
  assert('默认选中编码', isOn('编码'), true);

  await type('中文 abc');
  assert('Base64 编码结果', output().value, '5Lit5paHIGFiYw==');

  await pick('解码');
  await type('5Lit5paHIGFiYw==');
  assert('Base64 解码结果', output().value, '中文 abc');

  // ---------------- 阶段 2：URL ----------------
  await pick('URL');
  assert('URL 按钮选中', isOn('URL'), true);
  assert('Base64 不再选中', isOn('Base64'), false);
  // 选中态必须真的渲染成墨底（不是只有 class）
  const urlBg = getComputedStyle(segBtn('URL')).backgroundColor;
  const baseBg = getComputedStyle(segBtn('Base64')).backgroundColor;
  assert('选中按钮为墨底', urlBg, 'rgb(16, 24, 40)');
  assert('未选中按钮不是墨底', baseBg !== 'rgb(16, 24, 40)', true);

  await pick('编码');
  await type('a b&c=d');
  assert('URL 组件编码', output().value, 'a%20b%26c%3Dd');
  await pick('整段 URI');
  assert('URL 整段编码保留结构字符', output().value, 'a%20b&c=d');
  await pick('组件');

  // ---------------- 阶段 3：Unicode ----------------
  await pick('Unicode');
  assert('Unicode 按钮选中', isOn('Unicode'), true);
  await pick('编码');
  await type('中文');
  assert('Unicode 编码', output().value, '\\u4E2D\\u6587');
  await type('😀');
  assert('emoji 拆成代理对', output().value, '\\uD83D\\uDE00');

  await pick('解码');
  await type('\\u4E2D\\u6587');
  assert('Unicode 解码', output().value, '中文');
  await type('\\u{1F600}');
  assert('ES6 码点写法', output().value, '😀');

  // ---------------- 阶段 4：JWT ----------------
  await pick('JWT', 350);
  assert('JWT 按钮选中', isOn('JWT'), true);
  // JWT 只有解码语义：方向开关与反向转换都应隐藏
  const dirSeg = segBtn('解码')?.parentElement;
  assert('JWT 模式隐藏方向开关', dirSeg ? getComputedStyle(dirSeg).display : 'missing', 'none');
  assert('JWT 模式隐藏反向转换', getComputedStyle(
    Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '反向转换')
  ).display, 'none');

  const token =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
    'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6ImN3aCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxOTAwMDAwMDAwfQ.' +
    'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  await type(token, 350);

  const headerCard = q('[data-role="jwt-header"]');
  const payloadCard = q('[data-role="jwt-payload"]');
  const sigCard = q('[data-role="jwt-signature"]');
  assert('Header 卡片存在', Boolean(headerCard), true);
  assert('Payload 卡片存在', Boolean(payloadCard), true);
  assert('Signature 卡片存在', Boolean(sigCard), true);
  assert('Header 内容含 HS256', headerCard.innerText.includes('HS256'), true);
  assert('Payload 内容含 cwh', payloadCard.innerText.includes('cwh'), true);

  const jwtView = q('[data-role="jwt-view"]');
  assert('时间字段已解析', jwtView.innerText.includes('过期时间'), true);
  assert('提示不验签', jwtView.innerText.includes('不验证签名'), true);
  assert('状态报告三段', /已解出 3 段/.test(statusText()), true);

  // 去掉 Bearer 前缀也能解
  await type(`Bearer ${token}`, 350);
  assert('容忍 Bearer 前缀', q('[data-role="jwt-header"]').innerText.includes('HS256'), true);

  // 非法 token
  await type('not-a-jwt', 350);
  assert('非法 token 报错', /不是合法 JWT/.test(statusText()), true);

  // ---------------- 阶段 5：清空 ----------------
  const clearBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '清空');
  clearBtn.click();
  await sleep(260);
  assert('清空后状态', statusText(), '粘贴 JWT 后自动拆解');

  console.log(`断言 ${assertions} 条，失败 ${failures.length} 条`);
  if (failures.length) throw new Error(failures.join(' | '));
  return { ok: true, assertions };
})();
