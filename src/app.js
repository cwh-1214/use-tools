/**
 * 应用入口：侧边栏、首页启动台、搜索、路由、工具挂载。
 * 这里只负责「外壳」，任何具体功能都应该写进 tools/ 下的某个工具里。
 */

import { tools } from './tools/index.js';
import { validateTools, groupTools, filterTools, findTool } from './core/registry.js';
import { h, clear } from './core/dom.js';
import { icon } from './core/icons.js';
import { initTooltip } from './core/tooltip.js';
import { mountSettings } from './settings.js';

const SETTINGS_ROUTE = 'settings';

const els = {
  search: document.getElementById('search'),
  list: document.getElementById('tool-list'),
  title: document.getElementById('tool-title'),
  desc: document.getElementById('tool-desc'),
  actions: document.getElementById('tool-actions'),
  view: document.getElementById('tool-view'),
  version: document.getElementById('brand-version'),
  footInfo: document.getElementById('foot-info'),
  settingsIcon: document.getElementById('settings-icon'),
  homeBtn: document.getElementById('home-btn'),
  themeBtn: document.getElementById('theme-btn'),
};

let keyword = '';
let activeToolId = null;
let appSettings = {};
let recentIds = [];

/**
 * 已挂载的工具：切换菜单时**不销毁**，只把它的 DOM 从文档里摘下来留着。
 * 这样输入框内容、比对结果、筛选条件、滚动位置全都原样保留。
 */
const mountedTools = new Map(); // toolId -> { root, actionNodes, cleanup, scrollTop }
let settingsCleanup = null;

// ---------------------------------------------------------------------------
// 外壳小动作
// ---------------------------------------------------------------------------
function setHeader(title, desc) {
  els.title.textContent = title;
  els.desc.textContent = desc || '';
}

function isHome() {
  return !location.hash || location.hash === '#' || location.hash === '#/';
}

function syncThemeButton() {
  const mode = appSettings?.ui?.theme || 'system';
  const dark =
    mode === 'dark' ||
    (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  els.themeBtn.replaceChildren(icon(dark ? 'sun' : 'moon'));
  els.themeBtn.dataset.tip = dark ? '切换到浅色' : '切换到深色';
}

async function toggleTheme() {
  const mode = appSettings?.ui?.theme || 'system';
  const dark =
    mode === 'dark' ||
    (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const next = dark ? 'light' : 'dark';
  try {
    await window.api.theme.set(next);
    appSettings.ui = { ...(appSettings.ui || {}), theme: next };
    syncThemeButton();
  } catch (err) {
    console.warn('[app] 切换主题失败', err);
  }
}

// ---------------------------------------------------------------------------
// 侧边栏
// ---------------------------------------------------------------------------
function renderSidebar() {
  clear(els.list);

  const matched = filterTools(tools, keyword);
  if (matched.length === 0) {
    els.list.append(h('div', { class: 'empty-hint' }, [`没有匹配「${keyword}」的工具`]));
    return;
  }

  for (const group of groupTools(matched)) {
    els.list.append(h('div', { class: 'group-label' }, [group.name]));
    for (const tool of group.items) {
      els.list.append(
        h(
          'button',
          {
            class: `tool-item${tool.id === activeToolId ? ' is-active' : ''}`,
            'aria-label': tool.desc || tool.name,
            onClick: () => {
              location.hash = `#/${tool.id}`;
            },
          },
          [
            h('span', { class: 'ti-icon' }, [icon(tool.id)]),
            h('span', { class: 'ti-name' }, [tool.name]),
          ]
        )
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 工具挂载 / 收起
// ---------------------------------------------------------------------------
/**
 * 把当前工具「收起来」：视图与顶栏按钮从文档摘下，但节点与状态都留着。
 * 不调用工具的清理函数——清理意味着数据丢失，那正是这次要避免的。
 */
function detachCurrent() {
  if (!activeToolId) return;

  const entry = mountedTools.get(activeToolId);
  if (entry) {
    entry.actionNodes = Array.from(els.actions.children);
    for (const node of entry.actionNodes) node.remove();

    entry.scrollTop = els.view.scrollTop;
    if (entry.root.parentNode) entry.root.remove();
  }

  activeToolId = null;
}

/** 彻底销毁（目前只在需要重置状态时用得到，切换菜单不走这里） */
function disposeTool(toolId) {
  const entry = mountedTools.get(toolId);
  if (!entry) return;

  if (typeof entry.cleanup === 'function') {
    try {
      entry.cleanup();
    } catch (err) {
      console.warn('[app] 工具清理函数报错', err);
    }
  }
  entry.root.remove();
  for (const node of entry.actionNodes) node.remove();
  mountedTools.delete(toolId);
}

// ---------------------------------------------------------------------------
// 首页：工具启动台
// ---------------------------------------------------------------------------
function heroChip(iconName, text) {
  return h('span', { class: 'hero-chip' }, [icon(iconName, 'ico-sm'), text]);
}

function toolCard(tool) {
  return h(
    'button',
    {
      class: 'tool-card',
      dataset: { toolId: tool.id },
      onClick: () => {
        location.hash = `#/${tool.id}`;
      },
    },
    [
      h('div', { class: 'tc-icon' }, [icon(tool.id)]),
      h('div', { class: 'tc-body' }, [
        h('div', { class: 'tc-title' }, [
          tool.name,
          h('span', { class: 'tc-arrow' }, [icon('arrow', 'ico-sm')]),
        ]),
        h('p', { class: 'tc-desc' }, [tool.desc || '']),
        h('div', { class: 'tc-foot' }, [tool.group || '其他']),
      ]),
    ]
  );
}

function welcomeSection(title, note, items) {
  return h('div', { class: 'welcome-section' }, [
    h('div', { class: 'section-head' }, [h('h3', {}, [title]), h('span', {}, [note])]),
    h('div', { class: 'tool-grid' }, items.map(toolCard)),
  ]);
}

function renderWelcome() {
  detachCurrent();
  closeSettings();
  setHeader('工具集', '从左侧选择一个工具，或直接点下面的卡片');
  clear(els.actions);
  clear(els.view);

  const matched = filterTools(tools, keyword);
  const q = keyword.trim();
  const hero = h('section', { class: 'hero' }, [
    h('div', { class: 'hero-eyebrow' }, ['DESKTOP TOOLKIT']),
    h('h2', {}, ['常用操作，一步到位']),
    h('p', {}, [
      q
        ? `「${q}」匹配到 ${matched.length} 个工具，点卡片即可打开。`
        : '选一个工具就能开始。所有处理都在本地完成，数据不会离开这台电脑。',
    ]),
    h('div', { class: 'hero-meta' }, [
      heroChip('shield', '本地运行'),
      heroChip('bolt', '改完即出结果'),
      heroChip('grid', `${tools.length} 个工具 · ${groupTools(tools).length} 个分类`),
    ]),
  ]);

  const view = h('div', { class: 'welcome' }, [hero]);

  if (matched.length === 0) {
    view.append(
      h('div', { class: 'welcome-section' }, [
        h('div', { class: 'welcome-empty' }, [`没有找到和「${q}」有关的工具，换个关键词试试。`]),
      ])
    );
  } else {
    const recent = recentIds
      .map((id) => findTool(tools, id))
      .filter((tool) => tool && matched.includes(tool))
      .slice(0, 4);
    if (recent.length > 0 && !q) {
      view.append(welcomeSection('最近使用', '接着上次继续', recent));
    }

    const groups = groupTools(matched);
    for (const group of groups) {
      view.append(welcomeSection(group.name, `${group.items.length} 个工具`, group.items));
    }
  }

  els.view.append(view);
}

function renderToolError(tool, err) {
  clear(els.view);
  console.error('[app] 工具挂载失败', tool?.id, err);
  els.view.append(
    h('div', { class: 'card', style: { padding: '16px 18px' } }, [
      h('h3', { style: { fontSize: '14px', marginBottom: '6px' } }, ['工具加载失败']),
      h('p', { class: 'hint' }, [`${tool?.id || '未知工具'}: ${err?.message || err}`]),
    ])
  );
}

function mountTool(tool) {
  detachCurrent();
  closeSettings();
  activeToolId = tool.id;
  renderSidebar();
  recordRoute(tool.id);

  setHeader(tool.name, tool.desc || '');

  // 之前挂过：原样接回来，数据、筛选、滚动位置都还在
  const cached = mountedTools.get(tool.id);
  if (cached) {
    // 设置页是「按次挂载」的，离开时它的 DOM 还留在视图里；
    // 不清掉的话，从设置切回已缓存的工具会看到两页叠在一起
    clear(els.view);
    els.view.append(cached.root);
    els.view.scrollTop = cached.scrollTop || 0;
    els.actions.append(...cached.actionNodes);
    return;
  }

  clear(els.actions);
  clear(els.view);

  const root = h('div', { class: 'tool-body' });
  els.view.append(root);

  try {
    const cleanup = tool.mount({ root, api: window.api, actions: els.actions, tool });
    mountedTools.set(tool.id, {
      root,
      actionNodes: [],
      cleanup: typeof cleanup === 'function' ? cleanup : null,
      scrollTop: 0,
    });
  } catch (err) {
    renderToolError(tool, err);
  }
}

// ---------------------------------------------------------------------------
// 设置页：#/settings（不是工具，由外壳直接挂载）
// ---------------------------------------------------------------------------
function renderSettingsPage() {
  detachCurrent();
  closeSettings();
  setHeader('设置', '快捷键、托盘行为与外观');
  clear(els.actions);
  clear(els.view);
  renderSidebar();

  const root = h('div', { class: 'tool-body' });
  els.view.append(root);
  settingsCleanup = mountSettings({ root, api: window.api });
}

/** 设置页是「每次进入重新建」的，离开时要清理；工具页则常驻不走这里 */
function closeSettings() {
  if (typeof settingsCleanup === 'function') {
    try {
      settingsCleanup();
    } catch (err) {
      console.warn('[app] 设置页清理报错', err);
    }
  }
  settingsCleanup = null;
}

// ---------------------------------------------------------------------------
// 路由：#/<tool-id>
// ---------------------------------------------------------------------------
function route() {
  const id = decodeURIComponent(location.hash.replace(/^#\/?/, '').trim());
  if (!id) {
    renderWelcome();
    renderSidebar();
    return;
  }

  if (id === SETTINGS_ROUTE) {
    renderSettingsPage();
    return;
  }

  const tool = findTool(tools, id);
  if (!tool) {
    detachCurrent();
    closeSettings();
    setHeader('未找到工具', id);
    clear(els.actions);
    clear(els.view);
    renderSidebar();
    return;
  }

  if (tool.id !== activeToolId) mountTool(tool);
}

// ---------------------------------------------------------------------------
// 设置：恢复上次位置、记录最近使用
// 保存全部走 api.settings.*（防抖在主进程侧），这里不缓存整份设置，
// 谁写谁负责，避免内存里出现第二份真相。
// ---------------------------------------------------------------------------
function recordRoute(toolId) {
  const id = String(toolId).slice(0, 64);
  recentIds = [id, ...recentIds.filter((item) => item !== id)].slice(0, 4);
  // 输入类内容可能很大，路由记录只存 id，截断保护防手滑
  window.api.settings.update({ ui: { lastRoute: id, recentTools: recentIds } });
}

async function loadSettings() {
  try {
    appSettings = (await window.api.settings.get()) || {};
    recentIds = Array.isArray(appSettings?.ui?.recentTools) ? appSettings.ui.recentTools : [];
  } catch (err) {
    console.warn('[app] 读取设置失败', err);
  }
  syncThemeButton();
}

async function restoreLastRoute() {
  // 显式带 hash 进来（搜索回车、测试注入）就尊重当前 hash
  if (location.hash && location.hash !== '#') return;
  const last = appSettings?.ui?.lastRoute;
  if (last && findTool(tools, last)) {
    location.hash = `#/${last}`;
  }
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------
async function boot() {
  validateTools(tools);

  els.settingsIcon.append(icon('settings', 'ico-sm'));

  els.search.addEventListener('input', (event) => {
    keyword = event.target.value;
    renderSidebar();
    if (isHome()) renderWelcome();
  });

  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      els.search.value = '';
      keyword = '';
      renderSidebar();
      if (isHome()) renderWelcome();
      els.search.blur();
    }
    if (event.key === 'Enter') {
      const first = filterTools(tools, keyword)[0];
      if (first) {
        els.search.blur();
        location.hash = `#/${first.id}`;
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      els.search.focus();
      els.search.select();
    }
  });

  // 全局快捷键唤出窗口时聚焦搜索框：唤出 → 打字 → 回车，三步直达工具
  if (window.api?.onSummoned) {
    window.api.onSummoned(() => {
      els.search.focus();
      els.search.select();
    });
  }

  document.getElementById('settings-btn').addEventListener('click', () => {
    location.hash = `#/${SETTINGS_ROUTE}`;
  });
  els.homeBtn.addEventListener('click', () => {
    location.hash = '#/';
  });
  els.themeBtn.addEventListener('click', toggleTheme);

  initTooltip();

  await loadSettings();
  window.addEventListener('hashchange', route);
  route();
  await restoreLastRoute();

  if (window.api?.info) {
    try {
      const info = await window.api.info();
      els.version.textContent = `v${info.version}`;
      els.footInfo.textContent = `Tauri ${info.tauri}`;
    } catch (err) {
      console.warn('[app] 读取版本信息失败', err);
    }
  }

  console.log(`app-ready tools=${tools.length}`);
}

boot().catch((err) => {
  console.error('[app] 启动失败', err);
  els.view.textContent = `启动失败：${err.message}`;
});
