import { h, debounce } from '../../core/dom.js';
import {
  toolbar,
  field,
  statusBar,
  copyButton,
  hintLine,
} from '../../core/ui.js';
import { createHistory } from '../../core/history.js';
import { parseParams, fillSql, splitLog, countPlaceholders } from './fill.js';

/**
 * SQL 参数填充
 * 日志里 SQL 与参数是分开的，这个工具把它们合成一条能直接执行的语句。
 */

// 手写示例：侧重「类型 -> 引号」策略（字符串 / 日期 / null / 数字各来一个）
const SAMPLE_SQL = `UPDATE sys_user
SET name = ?, email = ?, created_at = ?, remark = ?, status = ?
WHERE id = ? AND tenant_id = ?;`;

const SAMPLE_PARAMS =
  '张三(String), zhang@example.com(String), 2026-03-01 10:20:30(Timestamp), null, 1(Integer), 1001(Long), 2(Integer)';

// 日志示例：给整段真实 MyBatis 日志（不是拆好的结果），演示「从日志拆分」
const SAMPLE_LOG = `2026-03-01 10:20:31.482  INFO 12345 --- [nio-8080-exec-3] c.e.u.mapper.UserMapper.selectPage  : ==>  Preparing: SELECT id, name, email, created_at FROM sys_user WHERE tenant_id = ? AND (name LIKE ? OR email LIKE ?) AND status IN (?, ?, ?) ORDER BY created_at DESC LIMIT ?, ?
2026-03-01 10:20:31.483  INFO 12345 --- [nio-8080-exec-3] c.e.u.mapper.UserMapper.selectPage  : ==> Parameters: 2(Long), %张%(String), %zhang%(String), 1(Integer), 2(Integer), 3(Integer), 0(Integer), 20(Integer)
2026-03-01 10:20:31.510  INFO 12345 --- [nio-8080-exec-3] c.e.u.mapper.UserMapper.selectPage  : <==      Total: 18`;

const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—');

export default {
  id: 'sql-params',
  name: 'SQL 参数填充',
  desc: '把日志里分开的 SQL 与参数合成一条可执行语句',
  icon: '?',
  group: '数据库',
  keywords: ['sql', 'params', 'parameter', 'mybatis', 'jdbc', '占位符', '参数', '填充', '替换', '日志'],

  mount({ root, api, actions, tool }) {
    const sqlInput = h('textarea', {
      class: 'textarea',
      dataset: { role: 'sql' },
      spellcheck: 'false',
      placeholder: '粘贴带 ? 占位符的 SQL\n\n也可以直接粘贴整段 MyBatis 日志，「从日志拆分」会自动分离',
    });

    const paramsInput = h('textarea', {
      class: 'textarea',
      dataset: { role: 'params' },
      spellcheck: 'false',
      placeholder: '粘贴参数，支持两种写法：\n1001(Long), 张三(String)\n或 1001, \'张三\', null',
    });

    const output = h('textarea', {
      class: 'textarea',
      dataset: { role: 'output' },
      readonly: true,
      spellcheck: 'false',
      wrap: 'off',
      placeholder: '填充后的 SQL 会显示在这里',
    });

    const status = statusBar('填好 SQL 与参数后自动填充');

    const sqlMeta = h('span', { class: 'meta' }, ['0 个占位符']);
    const paramsMeta = h('span', { class: 'meta' }, ['0 个参数']);
    const outputMeta = h('span', { class: 'meta' }, ['—']);

    function transform() {
      const sql = sqlInput.value;
      const paramsRaw = paramsInput.value;

      // 直接把整段日志粘到 SQL 框是常见操作，先引导拆分，别拿日志原文当 SQL 算
      if (/(?:Preparing|Parameters):/i.test(sql)) {
        output.value = '';
        outputMeta.textContent = '—';
        status.set('', '这段是日志原文，点「从日志拆分」自动分离 SQL 与参数');
        return;
      }

      const placeholders = countPlaceholders(sql);
      sqlMeta.textContent = `${fmt(placeholders)} 个占位符`;

      const params = parseParams(paramsRaw);
      paramsMeta.textContent = `${fmt(params.length)} 个参数`;

      if (!sql.trim()) {
        output.value = '';
        outputMeta.textContent = '—';
        status.set('', '填好 SQL 与参数后自动填充');
        return;
      }

      if (placeholders === 0 && params.length === 0) {
        output.value = sql;
        outputMeta.textContent = `${fmt(sql.length)} 字符`;
        status.set('', 'SQL 里没有占位符，原样输出');
        return;
      }

      const result = fillSql(sql, params);
      output.value = result.sql;
      outputMeta.textContent = `${fmt(result.sql.length)} 字符`;

      if (result.missing > 0) {
        status.set(
          'err',
          `参数不够：SQL 有 ${fmt(placeholders)} 个占位符，只给了 ${fmt(params.length)} 个，剩下 ${fmt(
            result.missing
          )} 个保留为 ?`
        );
        return;
      }
      if (result.extra > 0) {
        status.set(
          'ok',
          `已填充 ${fmt(result.filled)} 个 · 多给了 ${fmt(result.extra)} 个参数未使用`
        );
        return;
      }
      status.set('ok', `已填充 ${fmt(result.filled)} 个占位符`);
    }

    const schedule = debounce(transform, 120);
    sqlInput.addEventListener('input', schedule);
    paramsInput.addEventListener('input', schedule);
    // 历史只在失焦时记一次，避免每次按键都产生一条快照
    sqlInput.addEventListener('blur', remember);
    paramsInput.addEventListener('blur', remember);

    // ------------------------------------------------------------ 历史记录
    // 记 SQL（含参数）这份完整输入，恢复时两个框一起还原
    const history = createHistory(api, tool.id, (text) => {
      try {
        const saved = JSON.parse(text);
        sqlInput.value = saved.sql || '';
        paramsInput.value = saved.params || '';
      } catch {
        sqlInput.value = text;
      }
      transform();
      sqlInput.focus();
    });

    function remember() {
      if (!sqlInput.value.trim()) return;
      history.push(JSON.stringify({ sql: sqlInput.value, params: paramsInput.value }));
    }

    // ------------------------------------------------------------ 动作
    const splitBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        dataset: { role: 'split-log' },
        onClick: async () => {
          let text = '';
          try {
            text = await api.clipboard.readText();
          } catch {
            text = '';
          }
          // 剪贴板空或读不到时，退回用 SQL 框里的内容试一次
          const source = text && text.includes('Preparing') ? text : sqlInput.value;
          if (!source) {
            status.set('err', '剪贴板里没有日志，也没有可拆分的 SQL');
            return;
          }

          const split = splitLog(source);
          if (!split.found) {
            status.set('err', '这段文本里没有找到 Preparing / Parameters 行');
            return;
          }
          sqlInput.value = split.sql || source;
          paramsInput.value = split.params;
          transform();
          remember();
          status.set('ok', '已从日志拆出 SQL 与参数');
        },
      },
      ['从日志拆分']
    );

    const pasteBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        onClick: async () => {
          try {
            const text = await api.clipboard.readText();
            if (!text) {
              status.set('err', '剪贴板里没有文本');
              return;
            }
            const split = splitLog(text);
            if (split.found) {
              sqlInput.value = split.sql || text;
              paramsInput.value = split.params;
              status.set('ok', '识别到日志格式，已自动拆分');
            } else {
              paramsInput.value = text;
            }
            transform();
            remember();
          } catch (err) {
            status.set('err', `读取剪贴板失败：${err.message}`);
          }
        },
      },
      ['粘贴']
    );

    const sampleBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          sqlInput.value = SAMPLE_SQL;
          paramsInput.value = SAMPLE_PARAMS;
          transform();
        },
      },
      ['填入示例']
    );

    const sampleLogBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        dataset: { role: 'sample-log' },
        onClick: () => {
          // 填整段日志原文而不是拆好的结果 —— 和「填入示例」拉开区别，
          // 也让用户看到「从日志拆分」到底在做什么
          sqlInput.value = SAMPLE_LOG;
          paramsInput.value = '';
          transform();
          sqlInput.focus();
        },
      },
      ['示例日志']
    );

    const clearBtn = h(
      'button',
      {
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          sqlInput.value = '';
          paramsInput.value = '';
          transform();
          sqlInput.focus();
        },
      },
      ['清空']
    );

    const copyBtn = copyButton(() => output.value, (text) => api.clipboard.writeText(text));

    const saveBtn = h(
      'button',
      {
        class: 'btn btn-sm',
        onClick: async () => {
          if (!output.value) return;
          await api.saveText({
            title: '保存 SQL',
            defaultName: 'filled.sql',
            filters: [
              { name: 'SQL / 文本', extensions: ['sql', 'txt'] },
              { name: '所有文件', extensions: ['*'] },
            ],
            content: output.value,
          });
        },
      },
      ['保存结果']
    );

    // 文件类操作放顶栏；内容级操作放工具栏（与全站一致）
    actions.append(saveBtn);

    root.append(
      toolbar([splitBtn, pasteBtn, history.el], [sampleBtn, sampleLogBtn, clearBtn]),
      h('div', { class: 'split' }, [
        field('SQL', sqlInput, sqlMeta),
        field('参数', paramsInput, paramsMeta),
      ]),
      field('填充结果', output, [outputMeta, copyBtn]),
      status.el,
      hintLine('参数写法支持 MyBatis 的 `值(类型)` 与普通逗号分隔；字符串自动加引号，数字与 null 不加。'),
    );

    history.load();
    transform();
    sqlInput.focus();

    return () => {
      sqlInput.removeEventListener('input', schedule);
      paramsInput.removeEventListener('input', schedule);
      history.cleanup();
    };
  },
};
