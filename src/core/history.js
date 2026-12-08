/**
 * 工具输入历史的通用能力。
 *
 * 每个工具把自己最近 N 次输入存进 settings.tools.<toolId>.history，
 * 格式是 [{ text, at }]，新的在前。只存输入文本，不存选项与结果 ——
 * 选项已经由各工具自己的 patchTool 记忆，结果随时能重算。
 *
 * 用 api.settings.get / patchTool 走现有持久化通道，不碰文件系统，
 * 也不新增 IPC 命令。
 */

import { h } from './dom.js';

const DEFAULT_LIMIT = 5;
const MAX_TEXT = 20 * 1024; // 与 SQL IN 的输入记忆上限一致，避免把设置文件撑大

const shortTime = (ts) => {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * 创建一个历史管理器。
 *
 * @param {object} api       window.api（需要 settings.get / patchTool）
 * @param {string} toolId    工具 id
 * @param {(text:string)=>void} onPick  用户选中一条快照时的回调
 * @param {{limit?:number, buttonLabel?:string}} options
 * @returns {{el:HTMLElement, load:()=>Promise<void>, push:(text:string)=>void,
 *            items:()=>Array<{text:string,at:number}>}}
 */
export function createHistory(api, toolId, onPick, options = {}) {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const buttonLabel = options.buttonLabel ?? '历史';
  const entries = [];

  const menu = h('div', { class: 'history-menu', dataset: { role: 'history-menu' } });
  const button = h(
    'button',
    {
      class: 'btn btn-sm history-btn',
      dataset: { role: 'history-btn' },
      'aria-expanded': 'false',
      onClick: (event) => {
        event.stopPropagation();
        const open = menu.classList.toggle('is-open');
        button.setAttribute('aria-expanded', String(open));
        if (open) renderMenu();
      },
    },
    [buttonLabel]
  );

  // 点菜单外面收起 —— 挂 document，切换工具时由调用方 cleanup 移除
  const onDocClick = (event) => {
    if (!menu.contains(event.target) && event.target !== button) closeMenu();
  };
  document.addEventListener('click', onDocClick);

  function closeMenu() {
    menu.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
  }

  function renderMenu() {
    menu.replaceChildren();
    if (entries.length === 0) {
      menu.append(h('div', { class: 'history-empty' }, ['还没有历史记录']));
      return;
    }
    entries.forEach((entry, index) => {
      menu.append(
        h(
          'button',
          {
            class: 'history-item',
            title: entry.text.slice(0, 200),
            onClick: () => {
              onPick(entry.text);
              closeMenu();
            },
          },
          [
            h('span', { class: 'history-index' }, [String(index + 1)]),
            h('span', { class: 'history-preview' }, [
              entry.text.replace(/\s+/g, ' ').slice(0, 40) || '（空）',
            ]),
            h('span', { class: 'history-time' }, [shortTime(entry.at)]),
          ]
        )
      );
    });
  }

  async function load() {
    try {
      const settings = await api.settings.get();
      const saved = settings?.tools?.[toolId]?.history;
      if (!Array.isArray(saved)) return;
      entries.length = 0;
      for (const item of saved) {
        if (!item || typeof item.text !== 'string' || !item.text) continue;
        entries.push({ text: item.text.slice(0, MAX_TEXT), at: Number(item.at) || Date.now() });
        if (entries.length >= limit) break;
      }
    } catch {
      /* 设置通道不可用时，历史功能静默降级 */
    }
  }

  let pushTimer = null;
  function push(text) {
    const value = String(text ?? '');
    if (!value.trim()) return;

    // 相同内容不重复记，只把已有项提到最前
    const existing = entries.findIndex((entry) => entry.text === value);
    if (existing >= 0) {
      const [item] = entries.splice(existing, 1);
      entries.unshift({ ...item, at: Date.now() });
    } else {
      entries.unshift({ text: value.slice(0, MAX_TEXT), at: Date.now() });
    }
    if (entries.length > limit) entries.length = limit;
    if (menu.classList.contains('is-open')) renderMenu();

    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      try {
        api.settings.patchTool(toolId, { history: entries }).catch(() => {});
      } catch {
        /* 忽略 */
      }
    }, 800);
  }

  const wrap = h('div', { class: 'history-wrap' }, [button, menu]);

  return {
    el: wrap,
    load,
    push,
    items: () => entries.slice(),
    cleanup: () => {
      clearTimeout(pushTimer);
      document.removeEventListener('click', onDocClick);
    },
  };
}
