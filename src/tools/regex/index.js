import { h, debounce, clear } from '../../core/dom.js';
import { seg, toolbar, field, statusBar, copyButton, hintLine } from '../../core/ui.js';
import {
  compilePattern,
  highlightSegments,
  matchDetails,
  replaceText,
} from './engine.js';

/** flags 用分段多选，比手打 gims 直观 */
const FLAG_ITEMS = [
  { id: 'g', label: '全局 g' },
  { id: 'i', label: '忽略大小写 i' },
  { id: 'm', label: '多行 m' },
  { id: 's', label: '点匹配换行 s' },
];

const SAMPLE_PATTERN = '(\\w+)@(\\w+\\.com)';
const SAMPLE_TEXT = '联系 alice@example.com 或 bob@test.com 获取帮助。';

export default {
  id: 'regex',
  name: '正则测试器',
  desc: '实时匹配高亮、查看捕获组、预览替换结果',
  icon: '.*',
  group: '文本与编码',
  keywords: ['regex', 'regexp', '正则', '匹配', '替换', '捕获组', 'expression'],

  mount({ root, api, actions, tool }) {
    const state = {
      flags: new Set(['g']),
      // 多数场景只是拿正则做匹配/校验，替换默认是多余的，按需开启
      replaceEnabled: false,
    };

    const patternInput = h('input', {
      class: 'input',
      dataset: { role: 'pattern' },
      placeholder: '输入正则，例如 (\\w+)@(\\w+\\.com)',
      spellcheck: 'false',
      value: '',
    });

    const textInput = h('textarea', {
      class: 'textarea regex-text',
      dataset: { role: 'test-text' },
      spellcheck: 'false',
      placeholder: '粘贴要测试的文本',
    });

    const replacementInput = h('input', {
      class: 'input',
      dataset: { role: 'replacement' },
      placeholder: '替换串，支持 $1 / $<name>',
      spellcheck: 'false',
    });

    const status = statusBar('输入正则和测试文本后实时匹配');

    const highlightBox = h('div', { class: 'regex-highlight', dataset: { role: 'highlight' } });
    const detailBox = h('div', { class: 'data-list regex-detail', dataset: { role: 'details' } });
    const replaceBox = h('div', { class: 'regex-replace', dataset: { role: 'replace' } });

    const matchMeta = h('span', { class: 'meta' }, ['0 个匹配']);

    // flags 切换按钮（多选，视觉上复用 .seg，但语义是开关）
    const flagButtons = FLAG_ITEMS.map((item) =>
      h(
        'button',
        {
          class: state.flags.has(item.id) ? 'is-on' : '',
          dataset: { flag: item.id },
          onClick: () => {
            if (state.flags.has(item.id)) state.flags.delete(item.id);
            else state.flags.add(item.id);
            syncFlags();
            transform();
          },
        },
        [item.label]
      )
    );
    const flagSeg = h('div', { class: 'seg seg-regex-flags' }, flagButtons);

    function syncFlags() {
      for (const btn of flagButtons) {
        btn.classList.toggle('is-on', state.flags.has(btn.dataset.flag));
      }
    }

    function flagsString() {
      // 按 gims 固定顺序输出，避免用户切换顺序导致表达式不稳定
      return ['g', 'i', 'm', 's'].filter((f) => state.flags.has(f)).join('');
    }

    function renderHighlight(segments) {
      clear(highlightBox);
      if (segments.length === 1 && !segments[0].hit) {
        highlightBox.append(h('span', { class: 'regex-placeholder' }, ['匹配结果会显示在这里']));
        return;
      }
      for (const part of segments) {
        highlightBox.append(
          h('span', { class: part.hit ? 'regex-hit' : '' }, [part.text])
        );
      }
    }

    function renderDetails(rows) {
      clear(detailBox);
      detailBox.classList.toggle('is-empty', rows.length === 0);
      if (rows.length === 0) {
        detailBox.append(h('div', { class: 'list-empty' }, ['没有匹配项']));
        return;
      }
      rows.slice(0, 200).forEach((row) => {
        const groups = row.groups.length
          ? row.groups
              .map((g) => `$${g.index}=${g.text === undefined ? 'undefined' : JSON.stringify(g.text)}`)
              .join('  ')
          : '（无捕获组）';
        detailBox.append(
          h('div', { class: 'row' }, [`#${row.index}  ${JSON.stringify(row.full)}  ${groups}`])
        );
      });
      if (rows.length > 200) {
        detailBox.append(
          h('div', { class: 'list-empty' }, [`共 ${rows.length} 条，仅显示前 200 条`])
        );
      }
    }

    function transform() {
      const source = patternInput.value;
      const text = textInput.value;
      if (!source.trim() || !text.trim()) {
        renderHighlight([{ text: text || '', hit: false }]);
        renderDetails([]);
        replaceBox.textContent = '';
        matchMeta.textContent = '0 个匹配';
        status.set('', '输入正则和测试文本后实时匹配');
        return;
      }

      const flags = flagsString();
      const compiled = compilePattern(source, flags);
      if (!compiled.re) {
        status.set('err', `正则语法错误：${compiled.error}`);
        renderHighlight([{ text, hit: false }]);
        renderDetails([]);
        return;
      }

      const rows = matchDetails(text, compiled.re);
      const segments = highlightSegments(text, compiled.re);
      renderHighlight(segments);
      renderDetails(rows);
      matchMeta.textContent = `${rows.length} 个匹配`;

      if (state.replaceEnabled) {
        const replaced = replaceText(text, compiled.re, replacementInput.value);
        replaceBox.textContent = replaced.text;
        if (replaced.error) {
          status.set('err', `替换失败：${replaced.error}`);
          return;
        }
      } else {
        replaceBox.textContent = '';
      }
      if (rows.length === 0) {
        status.set('', '没有匹配项');
      } else {
        status.set('ok', `匹配 ${rows.length} 处 · 捕获组 ${rows[0].groups.length} 个`);
      }
    }

    const schedule = debounce(transform, 120);
    patternInput.addEventListener('input', schedule);
    textInput.addEventListener('input', schedule);
    replacementInput.addEventListener('input', schedule);

    const sampleBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          patternInput.value = SAMPLE_PATTERN;
          textInput.value = SAMPLE_TEXT;
          replacementInput.value = '$1 => $2';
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
          patternInput.value = '';
          textInput.value = '';
          replacementInput.value = '';
          transform();
          patternInput.focus();
        },
      },
      ['清空']
    );

    const copyReplaceBtn = copyButton(
      () => replaceBox.textContent,
      (text) => api.clipboard.writeText(text),
      { className: 'btn btn-sm' }
    );

    actions.append(copyReplaceBtn);

    // 替换开关：只做匹配时把替换输入框、预览区、复制按钮一并藏掉
    const replaceToggleBox = h('input', {
      class: 'checkbox',
      type: 'checkbox',
      dataset: { role: 'replace-toggle' },
      onChange: (event) => {
        state.replaceEnabled = event.target.checked;
        syncReplaceMode();
        transform();
      },
    });
    const replaceToggle = h('label', { class: 'check-label' }, [replaceToggleBox, '启用替换']);

    const replaceField = field('替换', replacementInput);
    const replacePreviewField = h('div', { class: 'field' }, [
      h('div', { class: 'field-label' }, [h('span', {}, ['替换预览'])]),
      replaceBox,
    ]);
    const configRow = h('div', { class: 'card regex-config' }, [
      field('正则', patternInput),
      replaceField,
    ]);
    const outputsRow = h('div', { class: 'split regex-outputs' }, [
      replacePreviewField,
      h('div', { class: 'field' }, [
        h('div', { class: 'field-label' }, [h('span', {}, ['匹配详情'])]),
        detailBox,
      ]),
    ]);

    function syncReplaceMode() {
      const on = state.replaceEnabled;
      replaceField.style.display = on ? '' : 'none';
      replacePreviewField.style.display = on ? '' : 'none';
      copyReplaceBtn.style.display = on ? '' : 'none';
      // .regex-outputs 是两列 grid，只显示一项时要让它占满整行
      outputsRow.classList.toggle('is-single', !on);
    }

    root.append(
      toolbar([flagSeg, replaceToggle], [sampleBtn, clearBtn]),
      configRow,
      h('div', { class: 'split regex-row' }, [
        field('测试文本', textInput),
        h('div', { class: 'field' }, [
          h('div', { class: 'field-label' }, [h('span', {}, ['匹配高亮']), matchMeta]),
          highlightBox,
        ]),
      ]),
      status.el,
      outputsRow,
      hintLine('g 控制是否全局匹配；勾选「启用替换」后可预览替换结果，替换串支持 $1、$<name>；非法正则会直接提示语法错误。')
    );

    syncReplaceMode();
    transform();
    patternInput.focus();

    return () => {
      patternInput.removeEventListener('input', schedule);
      textInput.removeEventListener('input', schedule);
      replacementInput.removeEventListener('input', schedule);
    };
  },
};
