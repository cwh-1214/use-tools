import { h, debounce, clear } from '../../core/dom.js';
import { seg, setSegValue, toolbar, field, statusBar, copyButton, hintLine } from '../../core/ui.js';
import { createHistory } from '../../core/history.js';
import { convert, decodeJwt } from './codec.js';

/**
 * 编解码
 * Base64 / URL / Unicode / JWT 四种互转，共用一套输入输出。
 * JWT 结构不同（一个 token 拆三段），单独渲染卡片面板。
 */

const KINDS = [
  { id: 'base64', label: 'Base64' },
  { id: 'url', label: 'URL' },
  { id: 'unicode', label: 'Unicode' },
  { id: 'jwt', label: 'JWT' },
];

const DIRECTIONS = [
  { id: 'encode', label: '编码' },
  { id: 'decode', label: '解码' },
];

const PLACEHOLDERS = {
  base64: { encode: '输入要编码的文本', decode: '输入要解码的 Base64' },
  url: { encode: '输入要编码的文本或 URL', decode: '输入含 %XX 的文本' },
  unicode: { encode: '输入要转成 \\uXXXX 的文本', decode: '输入含 \\uXXXX 的文本' },
  jwt: { encode: '粘贴 JWT（可带 Bearer 前缀）', decode: '粘贴 JWT（可带 Bearer 前缀）' },
};

const SAMPLE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6ImN3aCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxOTAwMDAwMDAwfQ.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';

const fmtDate = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

export default {
  id: 'base64',
  name: '编解码',
  desc: 'Base64 / URL / Unicode / JWT 四种编解码，一个工具搞定',
  icon: 'B6',
  group: '文本与编码',
  keywords: ['base64', 'url', 'unicode', 'jwt', 'token', 'encode', 'decode', '编码', '解码', '转义', '编解码'],

  mount({ root, api, tool }) {
    const state = {
      kind: 'base64',
      direction: 'encode',
      urlSafe: false,
      urlScope: 'component',
    };

    const input = h('textarea', {
      class: 'textarea',
      spellcheck: 'false',
      dataset: { role: 'codec-input' },
      placeholder: PLACEHOLDERS.base64.encode,
    });

    const output = h('textarea', {
      class: 'textarea',
      readonly: true,
      spellcheck: 'false',
      wrap: 'off',
      dataset: { role: 'codec-output' },
      placeholder: '结果显示在这里',
    });

    const status = statusBar('等待输入');
    const inputMeta = h('span', { class: 'meta' }, ['0 字符']);
    const outputMeta = h('span', { class: 'meta' }, ['—']);

    // ------------------------------------------------------------ 顶部切换
    const kindSeg = seg(KINDS, state.kind, (id) => {
      state.kind = id;
      setSegValue(kindSeg, id); // seg 不会自己更新选中态，必须显式同步
      syncKind();
    });

    const directionSeg = seg(DIRECTIONS, state.direction, (id) => {
      state.direction = id;
      syncDirection(); // 内含 setSegValue，顺带同步选中态
      transform();
    });

    const optionHost = h('div', { class: 'codec-options' });

    // ------------------------------------------------------------ 选项
    const urlSafeBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        dataset: { role: 'url-safe' },
        onClick: () => {
          state.urlSafe = !state.urlSafe;
          urlSafeBtn.classList.toggle('btn-primary', state.urlSafe);
          transform();
        },
      },
      ['URL 安全']
    );

    const urlScopeSeg = seg(
      [
        { id: 'component', label: '组件' },
        { id: 'uri', label: '整段 URI' },
      ],
      state.urlScope,
      (id) => {
        state.urlScope = id;
        transform();
      },
      'seg seg-sm'
    );

    function renderOptions() {
      clear(optionHost);
      if (state.kind === 'base64') {
        optionHost.append(urlSafeBtn);
      } else if (state.kind === 'url') {
        optionHost.append(urlScopeSeg);
      }
      // unicode / jwt 没有额外选项
    }

    // ------------------------------------------------------------ JWT 面板
    const jwtEl = h('div', { class: 'jwt-view', dataset: { role: 'jwt-view' } });

    function renderJwt(result) {
      clear(jwtEl);
      if (!result) {
        jwtEl.append(h('div', { class: 'jwt-empty' }, ['粘贴 JWT 后自动拆解']));
        return;
      }

      const card = (title, text, extraClass = '', roleName = '') => {
        const body = h('pre', { class: 'jwt-code' }, [text || '（空）']);
        const copy = copyButton(() => text, (value) => api.clipboard.writeText(value), {
          label: '复制',
          done: '已复制',
          className: 'btn btn-sm btn-ghost',
        });
        return h('div', { class: `jwt-card ${extraClass}`.trim(), dataset: roleName ? { role: roleName } : {} }, [
          h('div', { class: 'jwt-card-head' }, [h('span', {}, [title]), copy]),
          body,
        ]);
      };

      jwtEl.append(
        card('Header', result.headerText, '', 'jwt-header'),
        card('Signature', result.signature, '', 'jwt-signature'),
        card('Payload', result.payloadText, 'is-wide', 'jwt-payload')
      );

      // 时间字段是最常查的信息：直接给出可读时间与是否过期
      if (result.claims.length > 0) {
        const now = Date.now();
        const rows = result.claims.map((claim) => {
          const note =
            claim.key === 'exp'
              ? claim.seconds * 1000 < now
                ? '（已过期）'
                : '（有效）'
              : '';
          return h('div', { class: 'jwt-claim' }, [
            h('span', { class: 'jwt-claim-key' }, [claim.label]),
            h('span', { class: 'jwt-claim-val' }, [fmtDate(claim.date)]),
            note ? h('span', { class: 'jwt-claim-note' }, [note]) : null,
          ]);
        });
        jwtEl.append(h('div', { class: 'jwt-claims' }, rows));
      }

      jwtEl.append(
        h('div', { class: 'jwt-warn' }, ['只做解码，不验证签名 —— 签名是否正确需服务端用密钥校验。'])
      );
    }

    // ------------------------------------------------------------ 布局元素
    const copyBtn = copyButton(() => output.value, (text) => api.clipboard.writeText(text));
    const inputField = field('输入', input, inputMeta);
    const outputField = field('输出', output, [outputMeta, copyBtn]);
    const splitEl = h('div', { class: 'split' }, [inputField, outputField]);

    // ------------------------------------------------------------ 转换
    function transform() {
      const raw = input.value;
      inputMeta.textContent = `${raw.length} 字符`;

      if (state.kind === 'jwt') {
        outputMeta.textContent = '—';
        if (!raw.trim()) {
          renderJwt(null);
          status.set('', '粘贴 JWT 后自动拆解');
          input.classList.remove('is-invalid');
          return;
        }
        try {
          const result = decodeJwt(raw);
          renderJwt(result);
          status.set('ok', `已解出 ${result.parts.length} 段${result.signature ? '（含签名）' : '（无签名）'}`);
          input.classList.remove('is-invalid');
        } catch (err) {
          renderJwt(null);
          status.set('err', err.message);
          input.classList.add('is-invalid');
        }
        return;
      }

      if (!raw) {
        output.value = '';
        outputMeta.textContent = '—';
        status.set('', '等待输入');
        input.classList.remove('is-invalid');
        return;
      }

      try {
        const text = convert(state.kind, state.direction, raw, {
          urlSafe: state.urlSafe,
          urlScope: state.urlScope,
        });
        output.value = text;
        outputMeta.textContent = `${text.length} 字符`;
        status.set('ok', state.direction === 'encode' ? '编码完成' : describeDecode());
        input.classList.remove('is-invalid');
      } catch (err) {
        output.value = '';
        outputMeta.textContent = '—';
        status.set('err', errorText(err));
        input.classList.add('is-invalid');
      }
    }

    function describeDecode() {
      if (state.kind === 'base64') return '解码完成（按 UTF-8 解析）';
      if (state.kind === 'url') return '解码完成';
      return '解码完成（\\uXXXX 已还原）';
    }

    function errorText(err) {
      if (state.kind === 'base64') return '解码失败：不是合法的 Base64 或不是 UTF-8 文本';
      if (state.kind === 'url') return '解码失败：存在非法的 %XX 转义';
      return `解码失败：${err?.message || '格式不对'}`;
    }

    const lazyTransform = debounce(transform, 120);
    input.addEventListener('input', lazyTransform);

    // ------------------------------------------------------------ 模式同步
    function syncDirection() {
      // JWT 只有解码语义，方向开关在 JWT 模式下隐藏
      directionSeg.style.display = state.kind === 'jwt' ? 'none' : '';
      setSegValue(directionSeg, state.direction);
    }

    function syncKind() {
      renderOptions();
      syncDirection();

      const isJwt = state.kind === 'jwt';
      outputField.style.display = isJwt ? 'none' : '';
      splitEl.classList.toggle('is-single', isJwt);
      jwtEl.style.display = isJwt ? '' : 'none';
      // JWT 只有解码语义，反向转换无从谈起
      swapBtn.style.display = isJwt ? 'none' : '';
      input.placeholder = PLACEHOLDERS[state.kind][state.direction];

      transform();
    }

    // ------------------------------------------------------------ 动作
    const swapBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        dataset: { role: 'swap' },
        onClick: () => {
          if (state.kind === 'jwt') return;
          const produced = output.value;
          if (!produced) return;
          state.direction = state.direction === 'encode' ? 'decode' : 'encode';
          syncDirection();
          input.value = produced;
          input.placeholder = PLACEHOLDERS[state.kind][state.direction];
          transform();
        },
      },
      ['反向转换']
    );

    const sampleBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        dataset: { role: 'sample' },
        onClick: () => {
          if (state.kind === 'jwt') {
            input.value = SAMPLE_JWT;
          } else if (state.kind === 'unicode') {
            input.value = state.direction === 'encode' ? '中文 mixed 文本 😀' : '\\u4E2D\\u6587 mixed \\u6587\\u672C \\uD83D\\uDE00';
          } else if (state.kind === 'url') {
            input.value = state.direction === 'encode' ? '关键词=中文 & page=1' : '%E4%B8%AD%E6%96%87';
          } else {
            input.value = state.direction === 'encode' ? '中文 test 123' : '5Lit5paHIHRlc3QgMTIz';
          }
          transform();
        },
      },
      ['填入示例']
    );

    const clearBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          input.value = '';
          transform();
          input.focus();
        },
      },
      ['清空']
    );

    // ------------------------------------------------------------ 历史
    const history = createHistory(api, tool.id, (text) => {
      input.value = text;
      transform();
      input.focus();
    });

    function remember() {
      if (input.value.trim()) history.push(input.value);
    }
    input.addEventListener('blur', remember);

    root.append(
      toolbar([kindSeg, directionSeg, optionHost, history.el], [swapBtn, sampleBtn, clearBtn]),
      splitEl,
      jwtEl,
      status.el,
      hintLine('Base64 按 UTF-8 处理；Unicode 与 Java 的 native2ascii 一致（emoji 会拆成代理对）；JWT 只解码不验签。')
    );

    history.load();
    renderOptions();
    syncKind();
    input.focus();

    return () => {
      input.removeEventListener('input', lazyTransform);
      input.removeEventListener('blur', remember);
      history.cleanup();
    };
  },
};
