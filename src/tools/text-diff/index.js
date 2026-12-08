import { h, debounce } from '../../core/dom.js';
import { toolbar, field, statusBar, hintLine } from '../../core/ui.js';
import { createHistory } from '../../core/history.js';
import { compareText } from './diff.js';

/**
 * 文本对比
 * 左右两段文本按行对比，差异行标红/标绿，同一行的改动再做字符级高亮。
 */

const SAMPLE_LEFT = `public void save(User user) {
    if (user.getId() == null) {
        user.setCreateTime(new Date());
    }
    userMapper.insert(user);
}`;

const SAMPLE_RIGHT = `public void save(User user) {
    if (user.getId() == null) {
        user.setCreateTime(new Date());
        user.setCreateBy(SecurityUtils.getUserId());
    }
    userMapper.insertOrUpdate(user);
}`;

const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—');

export default {
  id: 'text-diff',
  name: '文本对比',
  desc: '左右两段文本逐行对比，标出增删改与行内改动',
  icon: '≠',
  group: '文本与编码',
  keywords: ['diff', 'compare', '对比', '比较', '差异', '文本', '代码', 'patch', '合并'],

  mount({ root, api, actions, tool }) {
    const state = {
      ignoreCase: false,
      ignoreWhitespace: false,
      onlyDiff: false,
    };

    const leftInput = h('textarea', {
      class: 'textarea slot-textarea',
      dataset: { role: 'left' },
      spellcheck: 'false',
      placeholder: '粘贴原始文本',
    });

    const rightInput = h('textarea', {
      class: 'textarea slot-textarea',
      dataset: { role: 'right' },
      spellcheck: 'false',
      placeholder: '粘贴对比文本',
    });

    const status = statusBar('两边都填入文本后自动对比');
    const statsEl = h('div', { class: 'stats diff-stats', dataset: { role: 'stats' } });
    const diffEl = h('div', { class: 'diff-view', dataset: { role: 'diff' } });

    let lastResult = null;

    // ------------------------------------------------------------ 选项
    const ignoreCaseBox = h('input', {
      class: 'checkbox',
      type: 'checkbox',
      dataset: { role: 'ignore-case' },
      onChange: (event) => {
        state.ignoreCase = event.target.checked;
        render();
      },
    });

    const ignoreWsBox = h('input', {
      class: 'checkbox',
      type: 'checkbox',
      dataset: { role: 'ignore-ws' },
      onChange: (event) => {
        state.ignoreWhitespace = event.target.checked;
        render();
      },
    });

    const onlyDiffBox = h('input', {
      class: 'checkbox',
      type: 'checkbox',
      dataset: { role: 'only-diff' },
      onChange: (event) => {
        state.onlyDiff = event.target.checked;
        renderRows();
      },
    });

    // ------------------------------------------------------------ 渲染
    function renderStats(result) {
      statsEl.replaceChildren();
      if (!result) {
        statsEl.style.display = 'none';
        return;
      }
      statsEl.style.display = '';
      const cards = [
        { label: '相同', value: result.stats.equal, tone: '' },
        { label: '修改', value: result.stats.change, tone: 'is-warn' },
        { label: '新增', value: result.stats.insert, tone: 'is-accent' },
        { label: '删除', value: result.stats.delete, tone: 'is-danger' },
      ];
      for (const card of cards) {
        statsEl.append(
          h('div', { class: `stat${card.tone ? ` ${card.tone}` : ''}` }, [
            h('div', { class: 'stat-num' }, [fmt(card.value)]),
            h('div', { class: 'stat-lbl' }, [card.label]),
          ])
        );
      }
    }

    /**
     * 一行内的片段（行内高亮），没有 parts 时退化为纯文本。
     * 必须返回 DocumentFragment（是 Node）—— h() 不认嵌套数组，
     * 直接传数组会被 String() 成 "[object Text]"。
     */
    function renderParts(parts, text) {
      const frag = document.createDocumentFragment();
      if (!parts || parts.length === 0) {
        if (text !== null && text !== undefined) {
          frag.append(document.createTextNode(String(text)));
        }
        return frag;
      }
      for (const part of parts) {
        if (part.type === 'equal') {
          frag.append(document.createTextNode(part.text));
        } else if (part.type === 'del') {
          frag.append(h('span', { class: 'diff-word-del' }, [part.text]));
        } else {
          frag.append(h('span', { class: 'diff-word-ins' }, [part.text]));
        }
      }
      return frag;
    }

    function renderRows() {
      diffEl.replaceChildren();
      if (!lastResult) {
        diffEl.append(h('div', { class: 'diff-empty' }, ['两边都填入文本后自动对比']));
        return;
      }

      // 完全一致时不铺一屏无高亮的行，直接给结论 —— 一眼就知道没有差异
      const { change, insert, delete: del } = lastResult.stats;
      if (change + insert + del === 0) {
        diffEl.append(h('div', { class: 'diff-empty' }, ['两段文本完全一致']));
        return;
      }

      const rows = lastResult.rows.filter(
        (row) => !state.onlyDiff || row.type !== 'equal'
      );

      if (rows.length === 0) {
        diffEl.append(h('div', { class: 'diff-empty' }, ['两段文本完全一致']));
        return;
      }

      // 表头：左右两侧的标题占位，滚动时保持可见
      diffEl.append(
        h('div', { class: 'diff-head' }, [
          h('div', { class: 'diff-head-cell' }, ['原始']),
          h('div', { class: 'diff-head-cell' }, ['对比']),
        ])
      );

      for (const row of rows) {
        const lineRow = h('div', { class: `diff-row is-${row.type}` }, [
          h('div', { class: 'diff-line-no' }, [row.aLine === null ? '' : String(row.aLine)]),
          h('div', { class: 'diff-cell diff-cell-a' }, [
            row.aText === null ? '' : renderParts(row.aParts, row.aText),
          ]),
          h('div', { class: 'diff-line-no' }, [row.bLine === null ? '' : String(row.bLine)]),
          h('div', { class: 'diff-cell diff-cell-b' }, [
            row.bText === null ? '' : renderParts(row.bParts, row.bText),
          ]),
        ]);
        diffEl.append(lineRow);
      }
    }

    function render() {
      const left = leftInput.value;
      const right = rightInput.value;

      if (!left.trim() && !right.trim()) {
        lastResult = null;
        renderStats(null);
        renderRows();
        status.set('', '两边都填入文本后自动对比');
        return;
      }

      const result = compareText(left, right, {
        ignoreCase: state.ignoreCase,
        ignoreWhitespace: state.ignoreWhitespace,
      });
      lastResult = result;

      const { stats } = result;
      renderStats(result);
      renderRows();

      if (stats.change === 0 && stats.insert === 0 && stats.delete === 0) {
        status.set('ok', `两段完全一致（${fmt(stats.equal)} 行）`);
        return;
      }
      const parts = [];
      if (stats.change) parts.push(`修改 ${fmt(stats.change)} 行`);
      if (stats.insert) parts.push(`新增 ${fmt(stats.insert)} 行`);
      if (stats.delete) parts.push(`删除 ${fmt(stats.delete)} 行`);
      parts.push(`相同 ${fmt(stats.equal)} 行`);
      status.set('ok', parts.join(' · '));
    }

    const schedule = debounce(render, 260);
    leftInput.addEventListener('input', schedule);
    rightInput.addEventListener('input', schedule);

    // ------------------------------------------------------------ 历史
    const history = createHistory(api, tool.id, (text) => {
      try {
        const saved = JSON.parse(text);
        leftInput.value = saved.left || '';
        rightInput.value = saved.right || '';
      } catch {
        leftInput.value = text;
      }
      render();
      leftInput.focus();
    });

    function remember() {
      if (!leftInput.value.trim() && !rightInput.value.trim()) return;
      // 只记前 40KB，避免把设置文件撑大
      const clip = (text) => (text.length > 40000 ? text.slice(0, 40000) : text);
      history.push(
        JSON.stringify({ left: clip(leftInput.value), right: clip(rightInput.value) })
      );
    }

    leftInput.addEventListener('blur', remember);
    rightInput.addEventListener('blur', remember);

    // ------------------------------------------------------------ 动作
    const swapBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        dataset: { role: 'swap' },
        onClick: () => {
          const tmp = leftInput.value;
          leftInput.value = rightInput.value;
          rightInput.value = tmp;
          render();
        },
      },
      ['左右互换']
    );

    const sampleBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          leftInput.value = SAMPLE_LEFT;
          rightInput.value = SAMPLE_RIGHT;
          render();
        },
      },
      ['填入示例']
    );

    const clearBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          leftInput.value = '';
          rightInput.value = '';
          render();
          leftInput.focus();
        },
      },
      ['清空']
    );

    const pasteLeftBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: async () => {
          try {
            const text = await api.clipboard.readText();
            if (!text) {
              status.set('err', '剪贴板里没有文本');
              return;
            }
            leftInput.value = text;
            render();
          } catch (err) {
            status.set('err', `读取剪贴板失败：${err.message}`);
          }
        },
      },
      ['粘贴左侧']
    );

    const pasteRightBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: async () => {
          try {
            const text = await api.clipboard.readText();
            if (!text) {
              status.set('err', '剪贴板里没有文本');
              return;
            }
            rightInput.value = text;
            render();
          } catch (err) {
            status.set('err', `读取剪贴板失败：${err.message}`);
          }
        },
      },
      ['粘贴右侧']
    );

    const saveBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        onClick: async () => {
          if (!lastResult?.unified) return;
          await api.saveText({
            title: '保存差异',
            defaultName: 'diff.txt',
            filters: [
              { name: '文本', extensions: ['txt', 'diff', 'patch'] },
              { name: '所有文件', extensions: ['*'] },
            ],
            content: lastResult.unified,
          });
        },
      },
      ['保存差异']
    );

    actions.append(saveBtn);

    // ------------------------------------------------------------ 组装
    root.append(
      toolbar(
        [swapBtn, h('label', { class: 'check-label' }, [ignoreCaseBox, '忽略大小写']),
          h('label', { class: 'check-label' }, [ignoreWsBox, '忽略空白']),
          h('label', { class: 'check-label' }, [onlyDiffBox, '只看差异']),
          history.el],
        [sampleBtn, clearBtn]
      ),
      h('div', { class: 'split diff-inputs' }, [
        h('div', { class: 'field' }, [
          h('div', { class: 'field-label' }, [
            h('span', {}, ['原始']),
            h('div', { class: 'field-tools' }, [pasteLeftBtn]),
          ]),
          leftInput,
        ]),
        h('div', { class: 'field' }, [
          h('div', { class: 'field-label' }, [
            h('span', {}, ['对比']),
            h('div', { class: 'field-tools' }, [pasteRightBtn]),
          ]),
          rightInput,
        ]),
      ]),
      status.el,
      statsEl,
      diffEl,
      hintLine('改动即时重算；「忽略空白」把连续空白折算成一个空格再比。左侧原行标红、右侧新行标绿，同一行的字级改动会加深高亮。')
    );

    history.load();
    render();
    leftInput.focus();

    return () => {
      leftInput.removeEventListener('input', schedule);
      rightInput.removeEventListener('input', schedule);
      leftInput.removeEventListener('blur', remember);
      rightInput.removeEventListener('blur', remember);
      history.cleanup();
    };
  },
};
