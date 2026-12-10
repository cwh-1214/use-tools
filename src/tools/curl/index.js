import { h, debounce } from '../../core/dom.js';
import {
  seg,
  setSegValue,
  toolbar,
  field,
  statusBar,
  copyButton,
  hintLine,
} from '../../core/ui.js';
import {
  generateCurl,
  insertHeader,
  METHODS,
  BODY_TYPES,
  AUTH_TYPES,
  HEADER_PRESETS,
  SAMPLE_CONFIG,
} from './generator.js';

/**
 * curl 命令生成
 * 填表单式地配置 method / url / query / header / body / auth，
 * 生成能直接粘到 Linux 终端执行的命令（shell 转义由逻辑层保证）。
 */

const METHOD_OPTIONS = METHODS.map((id) => ({ id, label: id }));
const BODY_LABELS = { none: '无', json: 'JSON', form: '表单', raw: '原文' };
const BODY_OPTIONS = BODY_TYPES.map((id) => ({ id, label: BODY_LABELS[id] }));
const AUTH_LABELS = { none: '无', bearer: 'Bearer', basic: 'Basic' };
const AUTH_OPTIONS = AUTH_TYPES.map((id) => ({ id, label: AUTH_LABELS[id] }));

export default {
  id: 'curl',
  name: 'curl 生成',
  desc: '填参数生成 curl 命令，可在 Linux 终端直接执行',
  icon: '$_',
  group: '开发工具',
  keywords: ['curl', 'http', '接口', 'api', 'request', '调试', 'shell', 'linux'],

  mount({ root, api, actions }) {
    const state = {
      method: 'GET',
      bodyType: 'none',
      authType: 'none',
    };

    const urlInput = h('input', {
      class: 'input',
      dataset: { role: 'url' },
      placeholder: 'https://api.example.com/v1/users',
      spellcheck: 'false',
    });

    const queryInput = h('textarea', {
      class: 'textarea curl-kv curl-query',
      dataset: { role: 'query' },
      placeholder: '每行一个 key=value\npage=1\nkeyword=张三',
      spellcheck: 'false',
    });

    const headersInput = h('textarea', {
      class: 'textarea curl-kv',
      dataset: { role: 'headers' },
      placeholder: '每行一个请求头，Key: Value\nAccept: application/json\nX-Token: abc123',
      spellcheck: 'false',
    });

    const bodyInput = h('textarea', {
      class: 'textarea curl-body',
      dataset: { role: 'body' },
      placeholder: '请求体内容。JSON 类型可直接粘贴格式化好的 JSON。\n表单类型每行写 key=value。',
      spellcheck: 'false',
    });

    const authValueInput = h('input', {
      class: 'input',
      dataset: { role: 'auth-value' },
      placeholder: 'Bearer 填 token；Basic 填 用户名:密码',
      spellcheck: 'false',
    });

    const output = h('textarea', {
      class: 'textarea curl-output',
      dataset: { role: 'output' },
      readonly: true,
      spellcheck: 'false',
      wrap: 'off',
      placeholder: '生成的 curl 命令会显示在这里',
    });

    const status = statusBar('填好 URL 后自动生成命令');
    const outputMeta = h('span', { class: 'meta' }, ['—']);

    // ------------------------------------------------------------ 分段控件
    const methodSeg = seg(METHOD_OPTIONS, state.method, (id) => {
      state.method = id;
      transform();
    }, 'seg curl-method');

    const bodySeg = seg(BODY_OPTIONS, state.bodyType, (id) => {
      state.bodyType = id;
      syncBody();
      transform();
    }, 'seg curl-small');

    const authSeg = seg(AUTH_OPTIONS, state.authType, (id) => {
      state.authType = id;
      syncAuth();
      transform();
    }, 'seg curl-small');

    function syncBody() {
      // 只藏输入控件，切换用的 seg 必须一直在（否则选了 JSON 就没法切回来）
      bodyInput.style.display = state.bodyType === 'none' ? 'none' : '';
    }

    function syncAuth() {
      authValueInput.style.display = state.authType === 'none' ? 'none' : '';
    }

    // ------------------------------------------------------------ 生成
    function transform() {
      const result = generateCurl({
        method: state.method,
        url: urlInput.value,
        query: queryInput.value,
        headers: headersInput.value,
        bodyType: state.bodyType,
        body: bodyInput.value,
        authType: state.authType,
        authValue: authValueInput.value,
      });

      output.value = result.command;
      outputMeta.textContent = result.command ? `${result.command.length} 字符` : '—';

      // 空 URL 是还没开始填的正常状态，不算错误
      if (!result.command) {
        status.set('', '填好 URL 后自动生成命令');
      } else if (result.warnings.length) {
        status.set('err', result.warnings.join('；'));
      } else {
        status.set('ok', '已生成，可直接复制到 Linux 终端执行');
      }
    }

    const schedule = debounce(transform, 120);
    for (const input of [urlInput, queryInput, headersInput, bodyInput, authValueInput]) {
      input.addEventListener('input', schedule);
    }

    // ------------------------------------------------------------ 动作
    const sampleBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        dataset: { role: 'sample' },
        onClick: () => {
          urlInput.value = SAMPLE_CONFIG.url;
          queryInput.value = SAMPLE_CONFIG.query;
          headersInput.value = SAMPLE_CONFIG.headers;
          bodyInput.value = SAMPLE_CONFIG.body;
          authValueInput.value = SAMPLE_CONFIG.authValue;
          state.method = SAMPLE_CONFIG.method;
          state.bodyType = SAMPLE_CONFIG.bodyType;
          state.authType = SAMPLE_CONFIG.authType;
          setSegValue(methodSeg, state.method);
          setSegValue(bodySeg, state.bodyType);
          setSegValue(authSeg, state.authType);
          syncBody();
          syncAuth();
          transform();
        },
      },
      ['填入示例']
    );

    const clearBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        dataset: { role: 'clear' },
        onClick: () => {
          urlInput.value = '';
          queryInput.value = '';
          headersInput.value = '';
          bodyInput.value = '';
          authValueInput.value = '';
          state.method = 'GET';
          state.bodyType = 'none';
          state.authType = 'none';
          setSegValue(methodSeg, state.method);
          setSegValue(bodySeg, state.bodyType);
          setSegValue(authSeg, state.authType);
          syncBody();
          syncAuth();
          transform();
          urlInput.focus();
        },
      },
      ['清空']
    );

    const copyBtn = copyButton(
      () => output.value,
      (text) => api.clipboard.writeText(text),
      { className: 'btn btn-sm curl-copy' }
    );

    // 常用请求头下拉：选中就追加到文本域，不覆盖用户已写的内容
    const headerPreset = h(
      'select',
      {
        class: 'curl-preset',
        dataset: { role: 'header-preset' },
        title: '插入常用请求头',
        onChange: (event) => {
          const line = event.target.value;
          if (!line) return;
          headersInput.value = insertHeader(headersInput.value, line);
          event.target.value = '';
          schedule();
          headersInput.focus();
        },
      },
      [
        h('option', { value: '' }, ['＋ 常用头']),
        ...HEADER_PRESETS.map((preset) =>
          h('option', { value: preset.value }, [preset.label])
        ),
      ]
    );

    // ------------------------------------------------------------ 组装
    const bodyField = field('请求体', bodyInput, bodySeg);
    const authField = field('认证信息', authValueInput, authSeg);

    root.append(
      toolbar([methodSeg], [sampleBtn, clearBtn]),
      h('div', { class: 'card curl-url-row' }, [field('URL', urlInput)]),
      h('div', { class: 'split curl-config' }, [
        field('Query 参数', queryInput),
        field('请求头', headersInput, headerPreset),
      ]),
      h('div', { class: 'card curl-opts' }, [bodyField, authField]),
      field('生成的命令', output, [outputMeta, copyBtn]),
      status.el,
      hintLine('参数每行一项：query 写 key=value，请求头写 Key: Value；中文与引号会按 shell 规则自动转义。')
    );

    syncBody();
    syncAuth();
    transform();
    urlInput.focus();

    return () => {};
  },
};
