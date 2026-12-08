import { h, debounce, formatBytes } from '../../core/dom.js';
import {
  seg,
  editableSeg,
  setSegValue,
  setSegEditValue,
  toolbar,
  field,
  statusBar,
  copyButton,
  hintLine,
  resultFilter,
} from '../../core/ui.js';
import {
  isAllowedFile,
  extensionList,
  isSheetPath,
  COLUMN_IMPORT_EXTENSIONS,
} from '../../core/files.js';
import { convert, stripShell, normalizeNewlines, unescapeSeparator } from './parse.js';
import { createHistory } from '../../core/history.js';

/**
 * SQL IN 生成器
 * 把散落的数据（多行 / 逗号分隔 / 直接从 SQL 里复制的一段 IN (...)）整理成可用的 IN 列表，
 * 也能反向吐出纯净的数据列。
 */

// 选项不挂提示：输出区实时刷新，点一下就能看到结果
const MODES = [
  { id: 'in-line', label: 'IN 单行' },
  { id: 'in-block', label: 'IN 多行' },
  { id: 'list', label: '值列表' },
  { id: 'plain', label: '纯数据列' },
];

const SEPARATORS = [
  // 「自动」是唯一需要解释的：它到底认哪几种分隔符，光看按钮看不出来
  // 认哪几种直接列清楚；「全角」单列一项，表示中文标点也当分隔符
  { id: 'auto', label: '自动', hint: '换行、制表符、空格、逗号、全角、竖线全切' },
  { id: 'newline', label: '换行' },
  { id: 'tab', label: '制表符' },
  { id: 'space', label: '空格' },
  { id: 'comma', label: '逗号' },
  { id: 'pipe', label: '竖线' },
  { id: 'custom', label: '自定义' },
];

const QUOTES = [
  { id: 'single', label: '单引号' },
  { id: 'double', label: '双引号' },
  { id: 'none', label: '不加引号' },
];

// 仅文件导入时用；表格按单元格读，编码与分隔符都不适用
const ENCODINGS = [
  { id: 'auto', label: '自动' },
  { id: 'utf-8', label: 'UTF-8' },
  { id: 'gbk', label: 'ANSI' },
];

// 排序是 Intl.Collator + numeric 的自然顺序（DIP2 在 DIP10 前），结果一眼能看出来
const SORTS = [
  { id: 'none', label: '原序' },
  { id: 'asc', label: '升序' },
  { id: 'desc', label: '降序' },
];

const SAMPLE = `DIP001
DIP002
DIP003, DIP004
'DIP005'|DIP006`;

const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—');

export default {
  id: 'sql-in',
  name: 'SQL IN 生成器',
  desc: '把散乱数据整理成 SQL IN 列表，也能导出纯净数据列',
  icon: 'IN',
  group: '数据库',
  keywords: ['sql', 'in', 'not in', 'query', '查询', '列表', '引号', 'values', '数据库', 'id'],

  mount({ root, api, actions, tool }) {
    const state = {
      mode: 'in-line',
      separatorId: 'auto',
      customSeparator: '',
      quote: 'single',
      numericUnquoted: true,
      nullLiteral: true,
      dedupe: true,
      sort: 'none',
      negate: false,
      column: '',
      chunkSize: 0,
      encoding: 'auto',
      importColumn: 1,
      importDelimiter: 'tab',
      importCustomDelimiter: '',
    };

    // ------------------------------------------------------------ 配置记忆
    // 连输入内容一起记（上限 20KB，超过只记选项）——这个工具的典型用法是
    // 「昨天粘了一列 ID，今天接着整理」，数据丢了比选项丢了更恼火
    const PERSIST_INPUT_LIMIT = 20 * 1024;
    let touched = false; // persistState 只会被用户操作触发，兼作「已动过」标记

    const persistState = debounce(() => {
      touched = true;
      try {
        api.settings
          .patchTool(tool.id, {
            ...state,
            input: input.value.length <= PERSIST_INPUT_LIMIT ? input.value : '',
          })
          .catch(() => {});
      } catch {
        /* 设置通道不可用时不影响工具本身 */
      }
    }, 600);

    // 记录上一次同步方向时的输入内容：只在「输入变了」时从数据里推断方向，
    // 否则用户手动切 IN / NOT IN 会被立刻改回去（选项变化也会触发 transform）
    let lastSyncedInput = null;

    // ------------------------------------------------------------ 元素
    const input = h('textarea', {
      class: 'textarea',
      spellcheck: 'false',
      placeholder: "粘贴数据，支持多行、逗号分隔、全角逗号，或直接贴一段 IN ('a','b')",
    });

    const output = h('textarea', {
      class: 'textarea',
      spellcheck: 'false',
      readonly: true,
      wrap: 'off',
      placeholder: '结果自动生成',
    });

    const status = statusBar('粘贴数据后自动转换');
    const setStatus = status.set;

    const inputMeta = h('span', { class: 'meta' }, ['0 行']);
    const outputMeta = h('span', { class: 'meta' }, ['0 字符']);

    // ------------------------------------------------------------ 选项
    const modeSeg = seg(MODES, state.mode, (id) => {
      state.mode = id;
      syncInOnly();
      transform();
    });

    // 点「自定义」时按钮原地变成输入框，不再在旁边多挂一个自定义输入框
    const separatorSeg = editableSeg(SEPARATORS, state.separatorId, {
      className: 'seg seg-separator',
      editable: 'custom',
      value: state.customSeparator,
      placeholder: '如 \\t',
      onPick: (id) => {
        state.separatorId = id;
        transform();
      },
      onInput: (text) => {
        state.customSeparator = text;
        schedule();
      },
    });

    const quoteSeg = seg(QUOTES, state.quote, (id) => {
      state.quote = id;
      transform();
    });

    const sortSeg = seg(SORTS, state.sort, (id) => {
      state.sort = id;
      transform();
    });

    const negateSeg = seg(
      [
        { id: 'in', label: 'IN' },
        { id: 'not', label: 'NOT IN' },
      ],
      state.negate ? 'not' : 'in',
      (id) => {
        state.negate = id === 'not';
        transform();
      }
    );

    const columnInput = h('input', {
      class: 'input',
      style: { width: '150px' },
      // data-role 给测试定位用，别依赖 placeholder 文案
      dataset: { role: 'column' },
      placeholder: 'id（可留空）',
      value: state.column,
      onInput: (event) => {
        state.column = event.target.value;
        schedule();
      },
    });

    const importColumnInput = h('input', {
      class: 'input input-inline',
      type: 'number',
      step: 'any',
      value: '1',
      dataset: { role: 'import-column' },
      onInput: (event) => {
        const next = parseInt(event.target.value, 10);
        state.importColumn = Number.isFinite(next) && next > 0 ? next : 1;
        persistState();
      },
      onBlur: (event) => {
        event.target.value = String(state.importColumn);
      },
    });

    const importDelimSeg = editableSeg(
      // 顺序与列比对的分隔符严格对齐：制表符 → 空格 → 逗号 → 竖线 → 自定义
      [
        { id: 'tab', label: '制表符' },
        { id: 'space', label: '空格' },
        { id: 'comma', label: '逗号' },
        { id: 'pipe', label: '竖线' },
        { id: 'custom', label: '自定义' },
      ],
      state.importDelimiter,
      {
        editable: 'custom',
        value: state.importCustomDelimiter,
        placeholder: '如 \\t',
        className: 'seg seg-import-delimiter',
        onPick: (id) => {
          state.importDelimiter = id;
          persistState();
        },
        onInput: (text) => {
          state.importCustomDelimiter = text;
          persistState();
        },
      }
    );

    const encodingSeg = seg(ENCODINGS, state.encoding, (id) => {
      state.encoding = id;
      persistState();
    });

    const chunkInput = h('input', {
      class: 'input input-inline',
      type: 'number',
      dataset: { role: 'chunk' },
      // 不要 min/step：带上 step=100 时，输入 150 会被浏览器判成「无效值」并弹气泡。
      // 取值范围由下面的 onInput 自己兜（<=0 视为不分片）
      step: 'any',
      value: '0',
      onInput: (event) => {
        const next = parseInt(event.target.value, 10);
        state.chunkSize = Number.isFinite(next) && next > 0 ? next : 0;
        schedule();
      },
    });

    const numericBox = h('input', {
      class: 'checkbox',
      type: 'checkbox',
      checked: true,
      onChange: (event) => {
        state.numericUnquoted = event.target.checked;
        transform();
      },
    });

    const dedupeBox = h('input', {
      class: 'checkbox',
      type: 'checkbox',
      checked: true,
      onChange: (event) => {
        state.dedupe = event.target.checked;
        transform();
      },
    });

    // 「纯数据列 / 值列表」用不到方向、列名和分片，整行隐藏避免干扰
    const inOnlyRows = [];
    function syncInOnly() {
      const show = state.mode === 'in-line' || state.mode === 'in-block';
      for (const row of inOnlyRows) row.style.display = show ? '' : 'none';
    }

    // ------------------------------------------------------------ 历史记录
    const history = createHistory(api, tool.id, (text) => {
      input.value = text;
      lastSyncedInput = null;
      transform();
      input.focus();
    });

    // ------------------------------------------------------------ 结果筛选
    let lastResult = null;

    // 用同一个 convert 拼装逻辑，只把值列表换成筛选后的子集：
    // 这样筛选后的输出格式（引号 / 方向 / 分片）和完整结果完全一致
    function renderFiltered(result) {
      const filtered = filter.match(result.formatted);
      if (filtered.length === result.formatted.length) return result.text;

      // 用相同规则重新拼装，但直接用已经格式化好的值，避免二次加引号。
      // 筛选时不再重复加列名前缀，避免输出两遍。
      const column = '';
      const inWord = state.negate ? 'NOT IN ' : 'IN ';
      const joiner = `\n${state.negate ? 'AND ' : 'OR '}`;
      const chunkSize = Number(state.chunkSize) || 0;
      const groups = [];
      for (let i = 0; i < filtered.length; i += chunkSize || filtered.length) {
        groups.push(filtered.slice(i, i + (chunkSize || filtered.length)));
      }

      switch (state.mode) {
        case 'in-block':
          return groups
            .map((g) => `${column}${inWord}(\n${g.map((v) => `  ${v}`).join(',\n')}\n)`)
            .join(joiner);
        case 'list':
          return filtered.map((v) => `${v},`).join('\n');
        case 'plain':
          return filtered.join('\n');
        case 'in-line':
        default:
          return groups.map((g) => `${column}${inWord}(${g.join(', ')})`).join(joiner);
      }
    }

    const filter = resultFilter({
      placeholder: '在结果值中筛选',
      onChange: () => {
        if (lastResult) transform();
      },
    });

    // ------------------------------------------------------------ 转换
    function transform() {
      if (mountDone) persistState();
      const raw = input.value;
      inputMeta.textContent = raw.trim() ? `${fmt(normalizeNewlines(raw).split('\n').length)} 行` : '0 行';

      if (!raw.trim()) {
        output.value = '';
        outputMeta.textContent = '0 字符';
        setStatus('', '粘贴数据后自动转换');
        return;
      }

      if (state.separatorId === 'custom' && !state.customSeparator) {
        output.value = '';
        outputMeta.textContent = '0 字符';
        setStatus('err', '请填写自定义分隔符');
        return;
      }

      // 输入里带 NOT IN 时同步开关，让「整理现成语句」这件事不需要用户再点一次；
      // 只在输入内容变化时做，避免手动切换被覆盖
      const normalized = normalizeNewlines(raw).trim();
      if (normalized !== lastSyncedInput) {
        lastSyncedInput = normalized;
        const shell = stripShell(normalized);
        if (shell.negate !== null && shell.negate !== state.negate) {
          state.negate = shell.negate;
          setSegValue(negateSeg, shell.negate ? 'not' : 'in');
        }
      }

      history.push(normalized);

      const result = convert(raw, state);
      lastResult = result;
      const shown = filter.keyword() ? renderFiltered(result) : result.text;
      output.value = shown;
      outputMeta.textContent = filter.keyword()
        ? `${fmt(filter.count(result.formatted))} / ${fmt(result.formatted.length)} 条`
        : `${fmt(result.text.length)} 字符`;

      if (result.values.length === 0) {
        setStatus('err', '没有解析出任何值，检查分隔方式');
        return;
      }

      const stats = result.stats;
      const parts = [`输出 ${fmt(result.values.length)} 条`];
      if (stats.duplicates > 0) parts.push(`去重 ${fmt(stats.duplicates)} 条`);
      if (stats.text > 0) parts.push(`文本 ${fmt(stats.text)}`);
      if (stats.numeric > 0) parts.push(`数字 ${fmt(stats.numeric)}`);
      if (stats.nulls > 0) parts.push(`NULL ${fmt(stats.nulls)}`);
      if (stats.chunks > 1) parts.push(`分 ${fmt(stats.chunks)} 片`);
      if (result.stripped) parts.push('已剥离外层语句');

      setStatus('ok', parts.join(' · '));
    }

    const schedule = debounce(transform, 150);
    input.addEventListener('input', schedule);

    // -------------------------------------------------- 状态 → 界面（恢复历史配置用）
    function syncUI() {
      setSegValue(modeSeg, state.mode);
      setSegValue(separatorSeg, state.separatorId);
      setSegEditValue(separatorSeg, state.customSeparator);
      setSegValue(quoteSeg, state.quote);
      setSegValue(sortSeg, state.sort);
      setSegValue(negateSeg, state.negate ? 'not' : 'in');
      numericBox.checked = state.numericUnquoted;
      dedupeBox.checked = state.dedupe;
      columnInput.value = state.column;
      chunkInput.value = String(state.chunkSize);
      setSegValue(encodingSeg, state.encoding);
      setSegValue(importDelimSeg, state.importDelimiter);
      setSegEditValue(importDelimSeg, state.importCustomDelimiter);
      importColumnInput.value = String(state.importColumn);
      syncInOnly();
    }

    // 只恢复到「用户还没动手」的干净界面，避免把正在输入的内容顶掉
    let mountDone = false;
    api.settings
      .get()
      .then((settings) => {
        if (touched) return;
        const saved = settings?.tools?.[tool.id];
        if (!saved) return;

        for (const key of [
          'mode',
          'customSeparator',
          'quote',
          'numericUnquoted',
          'nullLiteral',
          'dedupe',
          'sort',
          'negate',
          'column',
          'chunkSize',
          'encoding',
          'importColumn',
          'importDelimiter',
          'importCustomDelimiter',
        ]) {
          if (saved[key] !== undefined) state[key] = saved[key];
        }
        // 旧配置里可能存着已经下线的分隔方式（如「分号」），校验后再用，
        // 否则会出现「没有任何按钮被选中」的状态
        if (SEPARATORS.some((item) => item.id === saved.separatorId)) {
          state.separatorId = saved.separatorId;
        }
        if (!ENCODINGS.some((item) => item.id === state.encoding)) state.encoding = 'auto';
        if (!['tab', 'comma', 'pipe', 'space', 'custom'].includes(state.importDelimiter)) {
          state.importDelimiter = 'tab';
        }
        if (!(Number.isFinite(state.importColumn) && state.importColumn > 0)) {
          state.importColumn = 1;
        }
        if (typeof saved.input === 'string' && saved.input) input.value = saved.input;

        syncUI();
        transform();
      })
      .catch(() => {});
    history.load();

    // ------------------------------------------------------------ 动作
    const pasteBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        onClick: async () => {
          try {
            const text = await api.clipboard.readText();
            if (!text) {
              setStatus('err', '剪贴板里没有文本');
              return;
            }
            input.value = text;
            transform();
          } catch (err) {
            setStatus('err', `读取剪贴板失败：${err.message}`);
          }
        },
      },
      ['从剪贴板粘贴']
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

    const sampleBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          input.value = SAMPLE;
          transform();
        },
      },
      ['填入示例']
    );

    // ------------------------------------------------------------ 文件导入
    // 复用 Rust 的流式列扫描：大文件也只留唯一值，不会把整张表读进渲染进程。
    // 表格按单元格读第 N 列；文本按「导入分隔符」切列，与主输入区的切分方式互不影响。
    function importDelimiterValue() {
      if (state.importDelimiter === 'custom') {
        return state.importCustomDelimiter ? unescapeSeparator(state.importCustomDelimiter) : null;
      }
      const presets = { tab: '\t', space: ' ', comma: ',', pipe: '|' };
      return presets[state.importDelimiter] ?? '\t';
    }

    async function importFile() {
      const filePath = await api.pickFile({
        title: '导入数据文件',
        filters: [
          {
            name: `表格与文本（${extensionList(COLUMN_IMPORT_EXTENSIONS)}）`,
            extensions: COLUMN_IMPORT_EXTENSIONS,
          },
        ],
      });
      if (!filePath) return;

      const name = await api.basename(filePath);
      if (!isAllowedFile(name, COLUMN_IMPORT_EXTENSIONS)) {
        setStatus('err', `只能导入 ${extensionList(COLUMN_IMPORT_EXTENSIONS)} 文件，${name} 不支持`);
        return;
      }

      let size = 0;
      try {
        size = (await api.stat(filePath)).size;
      } catch {
        /* 拿不到体积不影响导入 */
      }

      let info;
      try {
        if (isSheetPath(name)) {
          info = await api.scanColumn({
            filePath,
            delimiter: '\t',
            columnIndex: state.importColumn - 1,
            encoding: 'utf-8',
            trim: true,
          });
        } else {
          const delimiter = importDelimiterValue();
          if (delimiter === null) {
            setStatus('err', '请填写导入分隔符');
            return;
          }
          info = await api.scanColumn({
            filePath,
            delimiter,
            columnIndex: state.importColumn - 1,
            encoding: state.encoding,
            trim: true,
          });
        }
      } catch (err) {
        setStatus('err', `读取文件失败：${err?.message || err}`);
        return;
      }

      if (!info.values?.length) {
        setStatus('err', '没有从文件里抽到值，检查列号和分隔符');
        return;
      }

      input.value = info.values.join('\n');
      lastSyncedInput = null; // 让 transform 重新根据内容推断 IN / NOT IN
      transform();
      input.focus();
      const shortNote = info.shortLines ? `，${fmt(info.shortLines)} 行列数不足已跳过` : '';
      setStatus(
        'ok',
        `已导入 ${name}（${formatBytes(size)}）· ${fmt(info.uniqueCount)} 个唯一值${shortNote}`
      );
    }

    const importBtn = h(
      'button',
      { class: 'btn btn-sm', onClick: importFile },
      ['导入文件']
    );

    const copyBtn = copyButton(() => output.value, (text) => api.clipboard.writeText(text));

    const saveBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        onClick: async () => {
          if (!output.value) return;
          const saved = await api.saveText({
            title: '保存结果',
            defaultName: state.mode === 'plain' ? 'column.txt' : 'in-list.sql',
            filters: [
              { name: 'SQL / 文本', extensions: ['sql', 'txt'] },
              { name: '所有文件', extensions: ['*'] },
            ],
            content: output.value,
          });
          if (saved) setStatus('ok', `已保存到 ${saved}`);
        },
      },
      ['保存结果']
    );

    // ------------------------------------------------------------ 组装
    // 保存结果这类文件操作放顶栏；内容级操作（示例 / 清空）留在工具栏右侧
    actions.append(importBtn, saveBtn);

    // 选项面板：分「输入解析 / 输出内容」两类，标签写具体（不再只写“格式/切分”），
    // 每个选项的详细含义放在 title 里，鼠标悬停可看
    // 一个「标签 + 它的控件」是不可拆的组：宽度够就并排，不够就整组换行，
    // 不会出现「标签留在上一行、控件掉到下一行」的错位
    const optItem = (label, children, labelClass = 'opt-label') =>
      h('div', { class: 'opt-item' }, [
        h('span', { class: labelClass }, [label]),
        ...children,
      ]);
    const optRow = (...items) => h('div', { class: 'opt-row' }, items);

    const directionRow = optRow(
      optItem('语句方向', [negateSeg]),
      optItem('列名', [columnInput], 'opt-label opt-label-gap'),
      optItem('分片', [chunkInput], 'opt-label opt-label-gap')
    );
    inOnlyRows.push(directionRow);

    const optionsCard = h('div', { class: 'card opt-panel' }, [
      h('div', { class: 'opt-group' }, [
        h('div', { class: 'opt-group-title' }, ['输入解析']),
        // 「自定义」按钮点下去就在原位变成输入框，不需要额外的输入控件
        optRow(optItem('切分方式', [separatorSeg])),
      ]),
      h('div', { class: 'opt-group' }, [
        h('div', { class: 'opt-group-title' }, ['文件导入（可选）']),
        // 分隔符与列号是一组（决定怎么取），换行把说明性较弱的编码单独放一行
        optRow(
          optItem('列分隔符', [importDelimSeg]),
          optItem('取第几列', [importColumnInput], 'opt-label opt-label-gap')
        ),
        optRow(optItem('文本编码', [encodingSeg])),
      ]),
      h('div', { class: 'opt-group' }, [
        h('div', { class: 'opt-group-title' }, ['输出内容']),
        // 「数字不加引号 / 去重」是对最终结果的整体处理，跟着输出格式放；
        // 但它自己是一组：窄屏时整组换行，不会被挤成两行文字
        optRow(
          optItem('输出格式', [modeSeg]),
          h('div', { class: 'opt-item' }, [
            h('label', { class: 'check-label' }, [numericBox, '数字不加引号']),
            h('label', { class: 'check-label' }, [dedupeBox, '去重']),
          ])
        ),
        optRow(
          optItem('值引号', [quoteSeg]),
          optItem('排序', [sortSeg], 'opt-label opt-label-gap')
        ),
        directionRow,
      ]),
    ]);

    root.append(
      toolbar([pasteBtn, filter.el, history.el], [sampleBtn, clearBtn]),
      optionsCard,
      h('div', { class: 'split' }, [
        field('输入', input, inputMeta),
        field('输出', output, [outputMeta, copyBtn]),
      ]),
      status.el,
      hintLine('支持导入表格 / 文本并按列取值；引号包起来的值不会被逗号切开；直接粘 `IN (...)` 会自动剥外壳。')
    );

    syncInOnly();
    transform();
    mountDone = true;
    input.focus();

    return () => {
      input.removeEventListener('input', schedule);
      history.cleanup();
    };
  },
};
