import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// 浏览器验收夹具：使用验收环境提供的官方前端 React / primitives 与真实 Menu 原语，
// 不复制其 DOM 实现。所有请求由本地拦截处理，既不访问账户，也不启动 Host 或调用模型。
export const browserAvailable = Boolean(process.env.SESSION_PLUS_TEST_RUNTIME && process.env.SESSION_PLUS_TEST_PLAYWRIGHT);

/**
 * 把官方前端入口裁到 boot 之前，并导出静态模块表（React / primitives 等）。
 * 入口标识在不同构建里会改名，因此按语义匹配而不是硬编码函数名。
 */
function patchFrontend(frontend) {
  const boot = frontend.match(/const\s+(\w+)\s*=\s*globalThis\.dshDesktopBoot/);
  const builtins = frontend.match(/staticModules:\s*(\w+)\(\)/);
  if (!boot || !builtins) throw new Error('官方前端测试入口已变化，请重新核对运行时');
  const cut = frontend.indexOf(boot[0]);
  return `${frontend.slice(0, cut)}\nwindow.testBuiltins=${builtins[1]}();`;
}

/** 读取运行时资源并启动一个已注入官方前端骨架的页面。 */
async function launch() {
  const runtime = process.env.SESSION_PLUS_TEST_RUNTIME;
  const assets = join(runtime, 'node_modules/@deepseek-ai/dsh-web-frontend/dist/assets');
  const entry = readdirSync(assets).find(name => /^index-.*\.js$/.test(name));
  if (!entry) throw new Error('官方前端入口不存在，请重新核对运行时');
  const frontend = patchFrontend(readFileSync(join(assets, entry), 'utf8'));
  // 官方样式表必须一起注入：Menu 的 position:fixed / 主题 token / 菜单间距都来自它，
  // 否则弹层会退化为正常文档流，几何反查自然失效。
  const styles = readdirSync(assets)
    .filter(name => name.endsWith('.css'))
    .map(name => readFileSync(join(assets, name), 'utf8'))
    .join('\n');
  const { chromium } = createRequire(import.meta.url)(process.env.SESSION_PLUS_TEST_PLAYWRIGHT);
  // 受限环境（容器/沙箱）里 Chromium 需要关闭自带沙箱才能启动，通过环境变量按需追加参数。
  const extraArgs = (process.env.SESSION_PLUS_TEST_BROWSER_ARGS || '')
    .split(/\s+/)
    .filter(Boolean);
  const browser = await chromium.launch({ headless: true,
    args: extraArgs,
    ...(process.env.SESSION_PLUS_TEST_BROWSER ? { executablePath: process.env.SESSION_PLUS_TEST_BROWSER } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    if (name === 'frontend.js') return route.fulfill({ contentType: 'text/javascript', body: frontend });
    if (/^vendor-.*\.js$/.test(name)) return route.fulfill({ contentType: 'text/javascript', body: readFileSync(join(assets, name), 'utf8') });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head></head><body><div id="test-root"></div></body></html>' });
  });
  await page.goto('http://session-plus.test/');
  if (styles) await page.addStyleTag({ content: styles });
  await page.addScriptTag({ type: 'module', url: 'http://session-plus.test/frontend.js' });
  await page.waitForFunction(() => window.testBuiltins);
  const client = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8');
  return { browser, page, errors, assets, client };
}

/**
 * 夹具体渲染失败时先关掉浏览器再抛出，避免测试进程被残留浏览器拖住。
 */
async function withCloseOnFailure(browser, promise) {
  try {
    return await promise;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

// —— 夹具一：模型菜单提供商头部 + 推理等级滑条 ——
export async function browserHarness() {
  const { browser, page, errors, client } = await launch();
  const runtime = process.env.SESSION_PLUS_TEST_RUNTIME;
  const model = readFileSync(join(runtime, 'node_modules/@deepseek-ai/dsh-client-ui-model-selection/lib/client.js'), 'utf8')
    .replace('exports.apply = apply;', 'exports.ModelSelect = ModelSelect; exports.apply = apply;');
  await withCloseOnFailure(browser, page.evaluate(({ model, client }) => {
    const builtins = window.testBuiltins;
    const React = builtins.react, h = React.createElement;
    const modules = new Map();
    window.__ModuleLoader__ = { load: definition => modules.set(definition.id, definition.factory(name => builtins[name])) };
    (0, eval)(model); (0, eval)(client);
    const store = value => {
      const listeners = new Set();
      return { getSnapshot: () => value, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
        set(next) { value = next; for (const fn of listeners) fn(); }, listeners };
    };
    const registrations = new Map(), disposers = [];
    /** 功能 3（推理等级滑条）的写回记录：每次 directory.select 的入参都收在这里。 */
    const selects = [];
    const directoryCache = new Map();
    const directories = new Map();
    const ctx = {
      effect(fn) { const cleanup = fn(); if (cleanup) disposers.push(cleanup); },
      inject(_keys, fn) { fn(ctx); },
      locale: { register() { return () => {}; }, bind: () => key => ({
        providerLabel: '提供商：{name}',
        effortSliderLabel: '推理等级',
        effortSliderTitle: '推理等级：{name}',
        effortErrorNotReady: '模型目录尚未就绪，无法写入档位',
        effortErrorDirectory: '模型目录不可用，档位未写入',
        effortErrorTimeout: '档位切换超时，宿主未回报结果（已回滚显示）',
        effortErrorFailed: '档位切换失败',
      }[key] ?? key) },
      slots: { inject(_name, fn) { fn(); }, register(spec, Component) { registrations.set(spec.id, { spec, Component }); return () => registrations.delete(spec.id); } },
      modelDirectories: {
        directoryFor(id) {
          // 同一会话必须返回**同一个对象**：滑条按身份比较决定是否重挂订阅。
          if (!directoryCache.has(id)) {
            directoryCache.set(id, {
              store: directories.get(id),
              load() { return Promise.resolve(directories.get(id).getSnapshot()); },
              select(selection) {
                selects.push(selection);
                const snapshot = directories.get(id).getSnapshot();
                directories.get(id).set({ ...snapshot, current: { ...snapshot.current, reasoningEffort: selection.reasoningEffort } });
                return Promise.resolve({ ok: true });
              },
            });
          }
          return directoryCache.get(id);
        },
      },
      get(name) { return ctx[name]; },
    };
    const plusModule = modules.get('@ycet/dsh-session-plus');
    plusModule.apply(ctx);
    /** v0.7.0 功能开关：供用例在页面内翻转，验证即时生效与残留回收。 */
    const setFlag = (id, value) => plusModule.__internals.featureFlags.set(id, value);
    const ModelSelect = modules.get('@deepseek-ai/dsh-client-ui-model-selection').ModelSelect;
    const root = builtins['react-dom/client'].createRoot(document.getElementById('test-root'));
    const EFFORTS = [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }];
    // reasoning 为 null 时模拟"该模型没有推理档位"，用于验证滑条 fail-open（不注入）。
    const state = (provider, reasoning = { defaultEffort: 'high', efforts: EFFORTS }) => ({
      current: { provider, model: 'test' },
      groups: [{ id: provider, name: provider.toUpperCase(), models: [{ id: 'test', name: 'Test model', ...(reasoning === null ? {} : { reasoning }) }] }],
      failures: [], pending: null, status: 'ready', retainedEffort: undefined,
    });
    const modelText = key => ({ 'menu.model': '模型', 'menu.effort': '推理等级', 'trigger.aria': 'Test model', 'menu.aria': '模型选择' }[key] ?? key);
    const bySlot = slotName => [...registrations.values()].filter(entry => entry.spec.name === slotName);
    function Composer({ id }) {
      return h('section', { id, 'data-slot': 'conversation.content', style: { position: 'relative', width: '520px', display: 'inline-block', verticalAlign: 'top' } },
        h('div', { 'data-conversation-scroll': '', style: { minHeight: '260px', paddingTop: '100px' } },
          h('p', { id: `${id}-message` }, `${id} 消息文本`),
          h('div', { 'data-slot': 'conversation.composer.bar', 'data-composer-card': '' },
            h('div', { 'data-slot': 'conversation.input.overlay' }, bySlot('conversation.input.overlay').map(({ spec, Component }) =>
              h(Component, { ...spec.inject?.(id), key: spec.id, sessionId: id }))),
            h('div', { 'data-slot': 'conversation.input.right' }, bySlot('conversation.input.right').map(({ spec, Component }) =>
              h(Component, { ...spec.inject?.(id), key: spec.id, sessionId: id }))),
            h('div', { id: `${id}-input`, 'data-composer-input': '', contentEditable: true, suppressContentEditableWarning: true }, '草稿'),
            h('div', { 'data-slot': 'conversation.input.model' }, h(ModelSelect, { available: true, locked: false, directory: directories.get(id), load() {}, select() { return Promise.resolve({ ok: true }); }, t: modelText, renderSlot: () => null })))));
    }
    window.fixture = {
      directories, errors: [], selects,
      setFlag,
      flags: () => plusModule.__internals.featureFlags.snapshot(),
      render(ids = ['main']) {
        for (const id of ids) { if (!directories.has(id)) directories.set(id, store(state(id))); }
        builtins['react-dom'].flushSync(() => root.render(h(React.Fragment, null, ids.map(id => h(Composer, { key: id, id })))));
      },
      setProvider(id, provider) { directories.get(id).set(state(provider)); },
      /** 切换当前模型是否带推理档位（reasoning = null 表示没有）。 */
      setReasoning(id, reasoning = null) { directories.get(id).set(state('deepseek', reasoning === null ? null : { defaultEffort: 'high', efforts: reasoning })); },
      unmount() { builtins['react-dom'].flushSync(() => root.unmount()); for (const dispose of disposers.reverse()) dispose(); },
    };
    window.fixture.render();
  }, { model, client }));
  return { page, errors, close: () => browser.close() };
}

// —— 夹具二：账户菜单（真实 Menu 原语）+ 主题服务 ——
export async function themeHarness() {
  const { browser, page, errors, client } = await launch();
  await withCloseOnFailure(browser, page.evaluate(({ client }) => {
    const builtins = window.testBuiltins;
    const primitives = builtins['@deepseek-ai/dsh-client-ui-primitives'];
    if (!primitives || !primitives.Menu) throw new Error('官方 Menu 原语不可用');
    const React = builtins.react, h = React.createElement;
    const modules = new Map();
    window.__ModuleLoader__ = { load: definition => modules.set(definition.id, definition.factory(name => builtins[name])) };
    (0, eval)(client);

    const labels = {
      themeGroup: '主题',
      themeSystem: '跟随系统',
      themeLight: '浅色',
      themeDark: '深色',
      themeSwitchHint: '切换界面主题',
      themeUnavailable: '主题服务不可用',
      providerEntry: '模型提供商',
      providerLabel: '提供商：{name}',
    };
    let preference = 'system';
    let writes = 0;
    const listeners = new Set();
    const snapshot = () => ({
      preference,
      active: { id: 'light', colorScheme: 'light', tokens: {} },
      themes: [],
      fontSizes: {},
      fontFamilies: {},
      revision: writes,
    });
    const theme = {
      getTheme: snapshot,
      setTheme(next) {
        if (!['system', 'light', 'dark'].includes(next)) throw new Error(`unknown theme: ${next}`);
        if (next === preference) return;
        preference = next;
        writes += 1;
        for (const listener of listeners) listener(snapshot());
      },
    };
    const disposers = [];
    const ctx = {
      effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') disposers.push(cleanup); return cleanup; },
      on(name, fn) {
        if (name !== 'theme/change') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      inject(keys, fn) { if (keys.includes('theme') || keys.includes('modelDirectories')) fn(ctx); },
      locale: { register: () => () => {}, bind: () => key => labels[key] ?? key, subscribe: () => () => {} },
      slots: { inject: () => {}, register: () => () => {} },
      modelDirectories: { directoryFor: () => null },
      theme,
      get(name) { return ctx[name]; },
    };
    const plusModule2 = modules.get('@ycet/dsh-session-plus');
    plusModule2.apply(ctx);
    const setFlag = (id, value) => plusModule2.__internals.featureFlags.set(id, value);

    const root = builtins['react-dom/client'].createRoot(document.getElementById('test-root'));
    let open = false;
    let renderApp = () => {};
    function App() {
      return h('div', {
        id: 'launcher',
        'data-slot': 'settings.launcher',
        style: { position: 'fixed', left: '16px', bottom: '16px' },
      }, h(primitives.Menu, {
        open,
        side: 'top',
        portal: true,
        autoFocus: true,
        onClose: () => setOpen(false),
        onSelect: () => {},
        items: [
          { id: 'settings', label: '设置' },
          { id: 'contact', label: '意见反馈' },
          { id: 'signout', label: '退出登录' },
        ],
        anchor: h('button', {
          type: 'button',
          id: 'account-trigger',
          'aria-label': '账号菜单',
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          onClick: () => setOpen(!open),
          style: { width: '150px', height: '48px', borderRadius: '10px', border: '1px solid #ccc', background: '#fff', cursor: 'pointer' },
        }, 'Ycet'),
      }));
    }
    const render = () => { builtins['react-dom'].flushSync(() => root.render(h(App))); };
    renderApp = render;
    const setOpen = value => { open = value; renderApp(); };

    window.fixture = {
      errors: [],
      setFlag,
      flags: () => plusModule2.__internals.featureFlags.snapshot(),
      open: () => setOpen(true),
      close: () => setOpen(false),
      isOpen: () => open,
      preference: () => preference,
      writes: () => writes,
      setExternal(next) {
        if (next === preference) return;
        preference = next;
        for (const listener of listeners) listener(snapshot());
      },
      unmount() {
        builtins['react-dom'].flushSync(() => root.unmount());
        for (const dispose of disposers.reverse()) dispose();
      },
    };
    render();
  }, { client }));
  return { page, errors, close: () => browser.close() };
}

// —— 夹具三：v0.7.x 新会话页「在应用中打开」按钮 + 通用设置 4 行开关 ——
/** 1×1 透明 PNG：让图标的 <img> 真正加载成功，从而验证图标路径而不是回退字形。 */
const ICON_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

export async function v070Harness() {
  const { browser, page, errors, client } = await launch();
  // 官方图标路由由 Host 提供；这里给一个真实图片响应，避免 <img> 走 onError 回退。
  await page.route('**/open-in-app/icon/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: ICON_PNG }));
  await withCloseOnFailure(browser, page.evaluate(({ client }) => {
    const builtins = window.testBuiltins;
    const primitives = builtins['@deepseek-ai/dsh-client-ui-primitives'];
    if (!primitives || typeof primitives.Switch !== 'function') throw new Error('官方 Switch 原语不可用');
    const React = builtins.react;
    const h = React.createElement;
    const modules = new Map();
    window.__ModuleLoader__ = { load: definition => modules.set(definition.id, definition.factory(name => builtins[name])) };
    (0, eval)(client);

    // 同一行里的两个「邻居」浮动按钮（不是本插件的依赖，只按各自真实定位公式放站位块）：
    //   · dsh-better-sidebar：空白会话页的兜底切换，贴在官方展开按钮左侧 8px、28px 见方；
    //   · dsh-awesome-hud：悬浮入口，再向左预留 better-sidebar 的槽位（28px + 8px）。
    // 用真实几何验证「本按钮始终最左、且与它们都不重叠」。
    const stubStyle = document.createElement('style');
    stubStyle.textContent = '.stub-cluster{position:fixed;width:28px;height:28px;border-radius:50%;background:#e6e6e6;border:0;padding:0}';
    document.head.appendChild(stubStyle);
    let stubsVisible = true;

    const labels = {
      openInTitle: '用 {app} 打开',
      openInMore: '更多打开方式',
      openInDefault: '{app}（默认）',
      openInAppsError: '无法获取应用列表',
      openInFailed: '打开失败，请重试',
      openInBusy: '正在打开工作区',
      'app.finder': '访达',
      'app.vscode': 'VS Code',
      'app.warp': 'Warp',
      featProviderTitle: '模型菜单显示提供商名称',
      featProviderDesc: '在模型选择菜单顶部实时显示当前模型所属的提供商',
      featThemeTitle: '账户菜单主题快捷切换',
      featThemeDesc: '在账户菜单顶部提供三态切换条',
      featEffortTitle: '推理等级滑条',
      featEffortDesc: '把模型菜单里的推理等级行换成可拖动的连续滑条',
      featOpenInSessionTitle: '新建会话页「在应用中打开」按钮',
      featOpenInSessionDesc: '在尚未开始对话的新会话页标题栏显示工作区打开按钮',
    };
    const t = key => labels[key] ?? key;

    const store = value => {
      const listeners = new Set();
      return { getSnapshot: () => value, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
        set(next) { value = next; for (const fn of listeners) fn(); } };
    };
    const sessions = store({ byId: { hero: { cwd: '/Users/Project/workspace' } } });

    const registrations = [];
    const disposers = [];
    const opens = [];
    const fetchCalls = [];
    let panelOpen = false;
    let openFails = false;
    const appsList = ['finder', 'vscode'];

    window.fetch = async (url, init) => {
      const path = String(url);
      fetchCalls.push({ path, method: (init && init.method) || 'GET' });
      if (path.indexOf('/open-in-app/apps') >= 0) {
        return { ok: true, status: 200, json: async () => ({ apps: appsList }) };
      }
      if (path.indexOf('/open-in-app/open') >= 0) {
        opens.push(JSON.parse(init.body));
        return { ok: openFails !== true, status: openFails === true ? 500 : 200 };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const ctx = {
      effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') disposers.push(cleanup); return cleanup; },
      on: () => () => {},
      locale: { register: () => () => {}, bind: () => key => labels[key] ?? key, subscribe: () => () => {} },
      slots: {
        inject: (_name, fn) => fn(),
        register(spec, Component) {
          const entry = { spec, Component };
          registrations.push(entry);
          return () => { const index = registrations.indexOf(entry); if (index >= 0) registrations.splice(index, 1); };
        },
      },
      sidebarRight: { isExpanded: () => panelOpen },
      // 只装配不依赖 modelDirectories 的部分：本夹具不渲染模型菜单。
      inject: (keys, fn) => { if (Array.isArray(keys) && keys.includes('modelDirectories')) return; fn(ctx); },
      get: name => ctx[name],
    };
    ctx.theme = { getTheme: () => ({ preference: 'system' }), setTheme: () => {} };
    const plus = modules.get('@ycet/dsh-session-plus');
    plus.apply(ctx);
    const setFlag = (id, value) => plus.__internals.featureFlags.set(id, value);

    const bySlot = name => registrations.filter(entry => entry.spec.name === name);
    let showHero = true;

    function Header() {
      // 官方标题栏结构：角落容器右对齐（空白页 margin-left:auto、margin-right:-16px），
      // 官方「展开右侧面板」按钮是容器里最后一个 28px 按钮；面板展开时整组隐藏。
      return h('header', {
        id: 'header', 'data-slot': 'conversation.session.header',
        style: { display: 'flex', alignItems: 'center', boxSizing: 'border-box', height: '56px', padding: '10px 28px 0 20px' },
      },
        h('div', { id: 'left-group', style: { display: 'flex', gap: '8px', flex: 'none' } },
          h('button', { type: 'button', id: 'other-1', 'aria-label': 'other one' }, '1'),
          h('button', { type: 'button', id: 'other-2', 'aria-label': 'other two' }, '2')),
        // DSH 0.2.1-rc.3 的角落容器在空白会话页只有官方「展开右侧面板」一个按钮
        // （Split/Fullscreen 属于更早版本的形态）；面板展开时该按钮整组消失。
        h('div', {
          id: 'corner', 'data-conversation-header-corner': '',
          style: { marginLeft: 'auto', marginRight: '-16px', display: 'flex', alignItems: 'center' },
        },
          panelOpen ? null : h('button', {
            type: 'button', id: 'expand', 'data-sidebar-right-expand': '', 'aria-label': 'Open right sidebar',
            style: { width: '28px', height: '28px', flex: 'none' },
            onClick: () => { panelOpen = true; render(); },
          }, 'panel')));
    }

    /** 两个邻居浮动按钮的站位块：按各自真实定位公式跟随官方展开按钮的量测结果。 */
    function ClusterStubs() {
      const [pos, setPos] = React.useState(null);
      React.useLayoutEffect(() => {
        const expand = document.getElementById('expand');
        if (!stubsVisible || !expand) { setPos(null); return; }
        const box = expand.getBoundingClientRect();
        const top = Math.max(4, box.top + (box.height - 28) / 2);
        setPos({
          fallback: { top, left: Math.max(4, box.left - 8 - 28) },
          hud: { top, left: Math.max(4, box.left - 8 - 36 - 28) },
        });
      }, [panelOpen, stubsVisible]);
      if (!pos) return null;
      return h(React.Fragment, null,
        h('button', {
          type: 'button', className: 'stub-cluster', 'data-dsh-dock-fallback': '', 'aria-label': 'better sidebar stub',
          style: { top: pos.fallback.top + 'px', left: pos.fallback.left + 'px' },
        }, 'b'),
        h('button', {
          type: 'button', className: 'stub-cluster', 'data-hud-float': '', 'aria-label': 'hud stub',
          style: { top: pos.hud.top + 'px', left: pos.hud.left + 'px' },
        }, 'h'));
    }

    function Hero() {
      return h('div', { id: 'hero', 'data-slot': 'conversation.hero.options' },
        bySlot('conversation.hero.options').map(({ spec, Component }) => h(Component, {
          ...(spec.inject ? spec.inject('hero') : {}), key: spec.id, sessionId: 'hero', t,
          useSessions: selector => selector(sessions.getSnapshot()),
        })));
    }

    function Settings() {
      // 真实设置页把 settings.general.item 的全部登记按 order 统一排序后再渲染，
      // 因此这里也把两条官方行（90 = 上传 Session Log、100 = 当前版本）混进同一个
      // 列表里排序，才能验证我们那 4 行确实落在两者之间。
      const rows = bySlot('settings.general.item').map(({ spec, Component }) => ({
        order: spec.order,
        node: h(Component, { ...(spec.inject ? spec.inject() : {}), key: spec.id, t }),
      }));
      const entries = [
        { order: 90, node: h('div', { id: 'row-session-log', 'data-official-row': 'session-log' }, 'Session Log') },
        { order: 100, node: h('div', { id: 'row-version', 'data-official-row': 'version' }, 'Version') },
        ...rows,
      ].sort((left, right) => left.order - right.order);
      return h('div', { id: 'settings' }, entries.map(entry => entry.node));
    }

    /** 官方 Switch 参照物：用于逐项比对「设置」里 4 个开关的计算样式。 */
    function OfficialSwitchReference() {
      return h('div', { id: 'official-switch-ref' },
        h(primitives.Switch, { checked: true, onChange: () => {}, label: '官方参照' }));
    }

    const root = builtins['react-dom/client'].createRoot(document.getElementById('test-root'));
    const render = () => {
      builtins['react-dom'].flushSync(() => root.render(h(React.Fragment, null,
        h(Header), h(ClusterStubs), showHero ? h(Hero) : null, h(Settings), h(OfficialSwitchReference))));
    };

    window.fixture = {
      errors: [],
      opens,
      fetchCalls,
      setFlag,
      flags: () => plus.__internals.featureFlags.snapshot(),
      hasOfficialSwitch: () => plus.__internals.hasOfficialSwitch(),
      setPanel(open) { panelOpen = open === true; render(); },
      isPanelOpen: () => panelOpen,
      setStubs(value) { stubsVisible = value === true; render(); },
      removeHero() { showHero = false; render(); },
      restoreHero() { showHero = true; render(); },
      setOpenFails(value) { openFails = value === true; },
      unmount() { builtins['react-dom'].flushSync(() => root.unmount()); for (const dispose of disposers.reverse()) dispose(); },
    };
    render();
  }, { client }));
  return { page, errors, close: () => browser.close() };
}

// —— 夹具四：v0.9.0 账户行设置齿轮 + 账户菜单语言行 ——
export async function accountExtrasHarness() {
	const { browser, page, errors, client } = await launch();
	await withCloseOnFailure(browser, page.evaluate(({ client }) => {
		const builtins = window.testBuiltins;
		const primitives = builtins['@deepseek-ai/dsh-client-ui-primitives'];
		if (!primitives || !primitives.Menu) throw new Error('官方 Menu 原语不可用');
		const React = builtins.react, h = React.createElement;
		const modules = new Map();
		window.__ModuleLoader__ = { load: definition => modules.set(definition.id, definition.factory(name => builtins[name])) };
		(0, eval)(client);

		// 只提供本夹具断言用到的文案；其余键回退为键名，避免复制官方词典。
		const labels = {
			gearAria: '打开设置',
			gearFailed: '无法打开设置面板',
			languageItem: '语言',
			languageMenuLabel: '切换界面语言',
			languageUnavailable: '语言服务不可用',
		};
		const LOCALES = [['zh', '中文'], ['en', 'English'], ['ja', '日本語'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['ru', 'Русский'], ['pt', 'Português']];
		let active = 'zh';
		const localeListeners = new Set();
		const localeSnapshot = () => ({ active, locales: LOCALES.map(([id, label]) => ({ id, label })), revision: 1 });
		const locale = {
			getSnapshot: localeSnapshot,
			getLocale: localeSnapshot,
			setLocale(next) {
				if (!LOCALES.some(([id]) => id === next) || next === active) return;
				active = next;
				for (const listener of localeListeners) listener(localeSnapshot());
			},
			subscribe(listener) { localeListeners.add(listener); return () => localeListeners.delete(listener); },
			register: () => () => {},
			bind: () => key => labels[key] ?? key,
			addLanguage: () => {},
		};

		// 账户行、菜单与设置面板的最小结构：与官方 AccountMenu / SettingsRoot 的对外契约一致。
		// official 模拟官方在 triggerRow 末尾追加的状态元素：none / update / connection / both。
		let state = { open: false, wide: true, dialog: false, section: 1, storeEnabled: true, openedSection: null, openCalls: 0, selected: null, official: 'none' };
		let renderApp = () => {};
		const rerender = () => renderApp();
		const shell = {
			actions: {
				openSection(id) { state.openedSection = id; state.dialog = true; rerender(); },
				open() { state.openCalls += 1; state.dialog = true; rerender(); },
			},
		};
		const slots = {
			entries(name) {
				if (name === 'sidebar.settings') {
					// storeEnabled=false 模拟未来官方收窄该内部字段：插件必须退化为菜单路径。
					return state.storeEnabled ? [{ options: { store: { create: () => shell } } }] : [];
				}
				if (name === 'settings.section') {
					return [{ options: { id: 'account', order: 0 } }, { options: { id: 'general', order: 10 } }, { options: { id: 'models', order: 20 } }];
				}
				return undefined;
			},
			inject: () => {},
			register: () => () => {},
		};
		const theme = {
			getTheme: () => ({ preference: 'system', active: { id: 'light', colorScheme: 'light', tokens: {} }, themes: [], fontSizes: {}, fontFamilies: {}, revision: 0 }),
			setTheme: () => {},
		};
		const disposers = [];
		const ctx = {
			effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') disposers.push(cleanup); return cleanup; },
			on: () => () => {},
			inject(keys, fn) {
				if (keys.includes('theme') || keys.includes('modelDirectories')) { fn(ctx); return; }
				if (keys.every(key => key === 'slots' || key === 'locale')) fn(ctx);
			},
			locale,
			slots,
			theme,
			modelDirectories: { directoryFor: () => null },
			get(name) { return ctx[name]; },
		};
		const plusModule2 = modules.get('@ycet/dsh-session-plus');
		plusModule2.apply(ctx);
		const setFlag = (id, value) => plusModule2.__internals.featureFlags.set(id, value);

		const SECTIONS = ['账户与余额', '通用设置', '模型'];

		// v0.11.2：还原官方 SettingsRoot 的三层结构 ——
		// 外层 triggerRow（position:relative，官方 .triggerRow）→ 席位锚点
		// [data-slot="settings.launcher"]（display:contents，官方 SlotOutlet）
		// → 账户行根 [data-inset]（官方 AccountMenu .root，齿轮挂在这里）。
		// 官方更新胶囊 / 连接状态是 triggerRow 的直接子元素，旧夹具把它们和账户行
		// 放在同一层，导致「齿轮压在胶囊上」的定位缺陷在测试里复现不出来。
		function officialStatusNodes() {
			const nodes = [];
			if (state.official === 'update' || state.official === 'both') {
				nodes.push(h('button', {
					key: 'official-update',
					type: 'button',
					id: 'official-update',
					'aria-disabled': 'false',
					'aria-label': '新版本',
					style: { height: '28px', padding: '0 8px', border: '1px solid #9db8f0', borderRadius: '8px', background: '#eef2fe', color: '#3b6fd4', fontSize: '12px', cursor: 'pointer' },
				}, '新版本'));
			}
			if (state.official === 'connection' || state.official === 'both') {
				nodes.push(h('button', {
					key: 'official-connection',
					type: 'button',
					id: 'official-connection',
					'data-phase': 'disconnected',
					'aria-label': '连接中断，正在重试',
					style: { height: '28px', padding: '0 8px', border: '1px solid #e3b341', borderRadius: '8px', background: '#fdf6e3', color: '#8a6d1f', fontSize: '12px', cursor: 'pointer' },
				}, '连接中断'));
			}
			return nodes;
		}

		function App() {
			const account = h('div', {
				key: 'account-row',
				id: 'account-row',
				'data-inset': 'true',
				style: { flex: '1 1 auto', minWidth: '0' },
			}, [
				h(primitives.Menu, {
					key: 'menu',
					open: state.open,
					side: 'top',
					portal: true,
					autoFocus: true,
					onClose: () => { state.open = false; rerender(); },
					onSelect: id => { state.selected = id; state.open = false; rerender(); },
					items: [
						{ id: 'settings', label: '设置' },
						{ id: 'contact', label: '意见反馈' },
						{ id: 'signout', label: '退出登录' },
					],
					anchor: h('button', {
						key: 'anchor',
						type: 'button',
						id: 'account-trigger',
						'data-collapsed': String(!state.wide),
						'data-signed-out': 'false',
						'aria-haspopup': 'menu',
						'aria-expanded': state.open,
						onClick: () => { state.open = !state.open; rerender(); },
						style: { width: '100%', height: '44px', border: '1px solid #ddd', borderRadius: '8px', background: '#fff', cursor: 'pointer' },
					}, state.wide ? 'Ycet' : ''),
				}),
				state.dialog
					? h('div', {
						key: 'dialog',
						role: 'dialog',
						'data-shortcut-modal': 'settings',
						'aria-modal': 'true',
						style: { position: 'fixed', right: '16px', top: '16px', width: '320px', background: '#fff', border: '1px solid #ddd' },
					}, h('nav', null, SECTIONS.map((label, index) => h('button', {
						key: label,
						type: 'button',
						'aria-current': state.section === index ? 'true' : 'false',
						onClick: () => { state.section = index; rerender(); },
					}, label))))
					: null,
			]);
			const row = h('div', {
				id: 'trigger-row',
				style: { position: 'relative', display: 'flex', alignItems: 'center', gap: '8px', width: '260px', padding: '8px', background: '#f5f5f7', borderRadius: '10px' },
			}, [
				h('div', {
					key: 'launcher',
					'data-slot': 'settings.launcher',
					style: { display: 'contents' },
				}, account),
				...officialStatusNodes(),
			]);
			return row;
		}
		const root = builtins['react-dom/client'].createRoot(document.getElementById('test-root'));
		renderApp = () => { builtins['react-dom'].flushSync(() => root.render(h(App))); };

		window.fixture = {
			errors: [],
			open: () => { state.open = true; rerender(); },
			close: () => { state.open = false; rerender(); },
			isOpen: () => state.open,
			setWide(value) { state.wide = value; rerender(); },
			/** 切换官方状态元素：none / update / connection / both（v0.11.2 齿轮避让）。 */
			setOfficial(kind) { state.official = kind; rerender(); },
			official: () => state.official,
			storeEnabled(value) { state.storeEnabled = value; },
			openedSection: () => state.openedSection,
			openCalls: () => state.openCalls,
			selected: () => state.selected,
			dialogOpen: () => state.dialog,
			activeLocale: () => active,
			locales: () => LOCALES.map(([id, label]) => ({ id, label })),
			setFlag,
			flags: () => plusModule2.__internals.featureFlags.snapshot(),
			unmount() {
				builtins['react-dom'].flushSync(() => root.unmount());
				for (const dispose of disposers.reverse()) dispose();
			},
		};
		window.fixture.errors = [];
		renderApp();
	}, { client }));
	return { page, errors, close: () => browser.close() };
}

// —— 夹具五：v0.9.0 mermaid fence 层（懒加载 chunk + SVG 渲染） ——
// 用假 mermaid 顶替真库（真库 3.4 MB，跑测试没必要），重点验证：
// 门控（开关/流式）、chunk 单例、主题失效重绘、工具条交互、失败回落。
export async function mermaidHarness() {
	const { browser, page, errors, client } = await launch();
	await withCloseOnFailure(browser, page.evaluate(({ client }) => {
		const builtins = window.testBuiltins;
		const React = builtins.react, h = React.createElement;
		const modules = new Map();

		// 假 mermaid：render 计数 + 可控失败；BROKEN 触发解析错误。
		const fakeMermaid = {
			renderCalls: 0,
			initializeCalls: 0,
			variables: {},
			initialize(options) {
				fakeMermaid.initializeCalls += 1;
				fakeMermaid.variables = (options && options.themeVariables) || {};
			},
			render(_id, code) {
				fakeMermaid.renderCalls += 1;
				if (code.includes('BROKEN')) return Promise.reject(new Error('Parse error on line 2'));
				// 真实 mermaid 会把 themeVariables 里的颜色以字面量写进 SVG，这里保持一致，
				// 这样「切主题只换色、不重绘」才有可断言的颜色差。
				const variables = fakeMermaid.variables || {};
				const fill = variables.primaryColor || '#f1f3f5';
				const stroke = variables.primaryBorderColor || '#e1e5ee';
				const label = variables.primaryTextColor || '#1a1a1a';
				return Promise.resolve({
					svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" data-stub="' + fakeMermaid.renderCalls + '">'
						+ '<rect class="node-rect" fill="' + fill + '" stroke="' + stroke + '"/><text fill="' + label + '">graph</text></svg>',
				});
			},
		};
		const chunk = { calls: 0, pending: 0, fail: false };
		const requireFn = name => builtins[name];
		requireFn.async = () => {
			chunk.calls += 1;
			if (chunk.fail) return Promise.reject(new Error('require.async failed'));
			// 模拟异步 chunk：给一帧延迟，验证串行队列。
			return new Promise(resolve => setTimeout(() => resolve({ mermaid: fakeMermaid }), 5));
		};
		window.__ModuleLoader__ = { load: definition => modules.set(definition.id, definition.factory(requireFn)) };
		(0, eval)(client);

		const labels = {
			mmdDiagram: 'mermaid 图表',
			mmdSource: '源码',
			mmdCopy: '复制 mermaid 源码',
			mmdCopied: '已复制',
			mmdDownload: '下载 SVG',
			mmdRenderFailed: '图表渲染失败，已显示源码',
			mmdLoadFailed: '图表库加载失败，已显示源码',
			mmdZoomHint: '点击放大查看',
			mmdZoomIn: '放大',
			mmdZoomOut: '缩小',
			mmdZoomReset: '适应窗口',
			mmdClose: '关闭',
		};

		const themeHandlers = new Set();
		const registered = [];
		const disposers = [];
		const theme = {
			getTheme: () => ({ preference: 'system', active: { id: 'light', colorScheme: 'light', tokens: {} }, themes: [], fontSizes: {}, fontFamilies: {}, revision: 0 }),
			setTheme: () => {},
		};
		const slots = {
			inject(_name, cb) { cb(); },
			register(spec, Component) { registered.push({ spec, Component }); return () => {}; },
		};
		const ctx = {
			effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') disposers.push(cleanup); return cleanup; },
			on(name, handler) { if (name === 'theme/change') themeHandlers.add(handler); return () => themeHandlers.delete(handler); },
			// 只跑需要 slots/theme 的装配；modelDirectories 相关功能与本夹具无关。
			inject(keys, fn) { if (keys.includes('modelDirectories')) return; fn(ctx); },
			locale: {
				register: () => () => {},
				bind: () => key => labels[key] ?? key,
				subscribe: () => () => {},
				getSnapshot: () => ({ active: 'zh', locales: [{ id: 'zh', label: '中文' }], revision: 0 }),
				getLocale: () => 'zh',
				setLocale: () => {},
				addLanguage: () => {},
			},
			slots,
			theme,
			get(name) { return ctx[name]; },
		};
		const plusModule = modules.get('@ycet/dsh-session-plus');
		plusModule.apply(ctx);

		const fence = registered.find(entry => entry.spec.name === 'conversation.chat.markdown.fence');
		const setFlag = (id, value) => plusModule.__internals.featureFlags.set(id, value);

		// 初始为流式态：各用例先断言「流式期间不渲染」，再 setStreaming(false) 让它落定。
		const state = { code: 'flowchart LR\n  A-->B', streaming: true };
		let renderApp = () => {};
		const rerender = () => renderApp();

		// 剪贴板打桩：chromium headless 里 clipboard 权限不稳定，直接记录调用。
		window.__copied = null;
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: { writeText(text) { window.__copied = text; return Promise.resolve(); } },
		});

		const root = builtins['react-dom/client'].createRoot(document.getElementById('test-root'));
		renderApp = () => {
			const injected = fence && typeof fence.spec.inject === 'function' ? fence.spec.inject() : {};
			builtins['react-dom'].flushSync(() => root.render(h('div', { id: 'mermaid-host' },
				fence
					? h(fence.Component, {
						...injected,
						key: 'fence',
						lang: 'mermaid',
						code: state.code,
						streaming: state.streaming,
						meta: '',
						t: key => labels[key] ?? key,
						children: h('pre', { className: 'md-code-block', 'data-stub-code': 'true', key: 'code' }, state.code),
					})
					: h('div', { id: 'missing-fence' }, 'no fence registration'),
			)));
		};

		window.fixture = {
			fenceRegistered: () => Boolean(fence),
			setCode(code) { state.code = code; rerender(); },
			setStreaming(value) { state.streaming = value; rerender(); },
			setFlag,
			flags: () => plusModule.__internals.featureFlags.snapshot(),
			themeChange() { for (const handler of Array.from(themeHandlers)) handler({ active: { id: 'dark', colorScheme: 'dark', tokens: {} } }); },
			// 把 token 写到 :root 上并触发 theme/change（模拟 DSH 主题切换）。
			setTokens(tokens) {
				for (const [name, value] of Object.entries(tokens || {})) document.documentElement.style.setProperty(name, value);
				window.fixture.themeChange();
			},
			// 只改字体族（颜色不变）：应触发静默重绘。
			setFontFamily(value) {
				document.body.style.fontFamily = value;
				window.fixture.themeChange();
			},
			copied: () => window.__copied,
			renderCalls: () => fakeMermaid.renderCalls,
			initializeCalls: () => fakeMermaid.initializeCalls,
			chunkCalls: () => chunk.calls,
			failChunk(value) { chunk.fail = value; },
			unmount() {
				builtins['react-dom'].flushSync(() => root.unmount());
				for (const dispose of disposers.reverse()) dispose();
			},
		};
		renderApp();
	}, { client }));
	return { page, errors, close: () => browser.close() };
}

// —— 夹具五：关闭半透明侧边栏（v0.10.0）——
/**
 * 只做两件事：按给定平台模拟桌面/Web 环境，并把 theme 服务的 overrideTokens
 * 换成一个会真的往 body 上写内联变量的记录器（与官方 ThemePresenter 行为一致），
 * 这样断言的是「插件让主题层写了什么、什么时候清掉」而不是内部实现细节。
 * @param {{ platform?: 'darwin' | 'win32' | undefined, capable?: boolean }} [options]
 */
export async function sidebarOpaqueHarness(options = {}) {
	const { browser, page, errors, client } = await launch();
	const platform = options.platform;
	const capable = options.capable !== false;
	await withCloseOnFailure(browser, page.evaluate(({ client, platform, capable }) => {
		const builtins = window.testBuiltins;
		const React = builtins.react, h = React.createElement;
		// 先定平台：只有桌面端 preload 会写 data-platform，Web 端保持没有该属性。
		if (typeof platform === 'string' && platform !== '') document.documentElement.dataset.platform = platform;
		const modules = new Map();
		window.__ModuleLoader__ = { load: definition => modules.set(definition.id, definition.factory(name => builtins[name])) };
		(0, eval)(client);
		const mod = modules.get('@ycet/dsh-session-plus');
		if (!mod) throw new Error('插件 bundle 未注册');

		const labels = {
			featSidebarOpaqueTitle: '关闭半透明侧边栏',
			featSidebarOpaqueDesc: '启用后使用不透明背景，侧边栏不再透出桌面内容',
		};
		// 记录 theme.overrideTokens 的调用、写入 body 的变量、以及 dispose 次数。
		const calls = [];
		const applied = new Map();
		let disposes = 0;
		let scheme = 'light';
		const themeListeners = new Set();
		const themeHandlers = new Set();
		const writeVars = tokens => {
			for (const [name, pair] of Object.entries(tokens)) {
				const value = scheme === 'dark' ? pair.dark : pair.light;
				applied.set(name, value);
				document.body.style.setProperty(name, value);
			}
		};
		const clearVars = tokens => {
			for (const name of Object.keys(tokens)) {
				applied.delete(name);
				document.body.style.removeProperty(name);
			}
		};
		const themeBase = {
			getTheme: () => ({ preference: scheme, fontSizes: {}, fontFamilies: { text: '' }, active: { id: scheme, colorScheme: scheme, tokens: {} }, themes: [], revision: 1 }),
			setTheme(next) {
				scheme = next === 'dark' ? 'dark' : 'light';
				for (const listener of Array.from(themeListeners)) listener();
				for (const handler of Array.from(themeHandlers)) handler({ active: { id: scheme, colorScheme: scheme, tokens: {} } });
			},
			subscribe(listener) { themeListeners.add(listener); return () => themeListeners.delete(listener); },
			register: () => () => {},
			overrideTokens: capable
				? (source, tokens) => {
					calls.push({ source, tokens });
					writeVars(tokens);
					let live = true;
					return () => {
						if (!live) return;
						live = false;
						disposes += 1;
						clearVars(tokens);
					};
				}
				: undefined,
		};
		const theme = Object.create(themeBase);

		const disposers = [];
		const registrations = [];
		const ctx = {
			effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') disposers.push(cleanup); },
			inject(keys, fn) {
				const list = Array.isArray(keys) ? keys : [keys];
				const ready = list.every(key => {
					if (key === 'theme') return true;
					if (key === 'locale') return true;
					if (key === 'slots') return true;
					return false;
				});
				if (ready) fn(Object.assign({}, ctx, { theme }));
			},
			on(name, handler) {
				if (name === 'theme/change') themeHandlers.add(handler);
				return () => themeHandlers.delete(handler);
			},
			locale: { register: () => () => {}, bind: () => key => labels[key] ?? key },
			slots: {
				inject(_name, fn) { fn(); return () => {}; },
				register(spec, Component) { registrations.push({ spec, Component }); return () => {}; },
			},
		};
		mod.apply(ctx);

		const root = builtins['react-dom/client'].createRoot(document.getElementById('test-root'));
		const rowProps = () => ({
			featureId: 'sidebar-opaque',
			titleKey: 'featSidebarOpaqueTitle',
			descKey: 'featSidebarOpaqueDesc',
			opaqueHost: true,
			t: key => labels[key] ?? key,
		});
		const renderRow = () => {
			const Row = mod.__internals.FeatureToggleRow;
			builtins['react-dom'].flushSync(() => root.render(h(Row, rowProps())));
		};
		window.fixture = {
			calls: () => calls.map(call => ({ source: call.source, tokens: JSON.parse(JSON.stringify(call.tokens)) })),
			disposes: () => disposes,
			bodyVars: () => Object.fromEntries(Array.from(applied.entries())),
			hasInlineVar: name => document.body.style.getPropertyValue(name),
			canOpaque: () => mod.__internals.canOpaqueSidebar(),
			platformNow: () => mod.__internals.readHostPlatform(),
			registeredRows: () => registrations.filter(item => item.spec.name === 'settings.general.item').map(item => item.spec.id),
			setFlag(id, value) { mod.__internals.featureFlags.set(id, value); },
			flag: id => mod.__internals.featureFlags.get(id),
			toggleTheme() { theme.setTheme(scheme === 'light' ? 'dark' : 'light'); },
			renderRow,
			rowPresent: () => Boolean(document.querySelector('[data-sp-feature-toggle="sidebar-opaque"]')),
			rowTitle: () => {
				const node = document.querySelector('[data-sp-feature-toggle="sidebar-opaque"] .sp-set-title');
				return node === null ? '' : node.textContent;
			},
			unmount() {
				builtins['react-dom'].flushSync(() => root.unmount());
				for (const dispose of disposers.reverse()) dispose();
			},
		};
		renderRow();
	}, { client, platform, capable }));
	return { page, errors, close: () => browser.close() };
}
