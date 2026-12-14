import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
	localeState, localeLabel, navIndex, isCollapsed, officialStatusKind, occupiedByOfficialStatus,
} from '../lib/account-extras.js';

const officialLocales = [
	{ id: 'zh', label: '中文' },
	{ id: 'en', label: 'English' },
	{ id: 'ja', label: '日本語' },
	{ id: 'es', label: 'Español' },
	{ id: 'fr', label: 'Français' },
	{ id: 'de', label: 'Deutsch' },
	{ id: 'ru', label: 'Русский' },
	{ id: 'pt', label: 'Português' },
];

test('语言快照：保持官方顺序，只丢弃缺 id 或缺原生名的条目', () => {
	const state = localeState({
		active: 'ja',
		locales: [officialLocales[0], { id: '', label: '无名' }, { id: 'xx' }, null, officialLocales[1], officialLocales[2]],
	});
	assert.equal(state.active, 'ja');
	assert.deepEqual(state.options, [officialLocales[0], officialLocales[1], officialLocales[2]]);
});

test('语言快照：缺失、非法或空对象一律退化为空状态，不抛错', () => {
	for (const input of [undefined, null, 'zh', 42, {}, { locales: 'nope' }]) {
		assert.deepEqual(localeState(input), { active: '', options: [] });
	}
	const partial = localeState({ locales: officialLocales });
	assert.equal(partial.active, '', 'active 缺失时按空串处理');
	assert.equal(partial.options.length, 8);
});

test('语言名：命中返回原生名，未命中返回空串', () => {
	assert.equal(localeLabel(officialLocales, 'pt'), 'Português');
	assert.equal(localeLabel(officialLocales, 'ko'), '');
	assert.equal(localeLabel(undefined, 'zh'), '');
	assert.equal(localeLabel([{ id: 'zh', label: '' }], 'zh'), '');
});

test('导航下标：按 order 排序，相同 order 保持注册顺序', () => {
	const sections = [
		{ options: { id: 'account', order: 0 } },
		{ options: { id: 'general', order: 10 } },
		{ options: { id: 'models', order: 20 } },
	];
	assert.equal(navIndex(sections, 'general'), 1);
	assert.equal(navIndex(sections, 'account'), 0);
	assert.equal(navIndex(sections, 'missing'), -1);

	const tied = [
		{ options: { id: 'late', order: 5 } },
		{ options: { id: 'early', order: 5 } },
		{ options: { id: 'first', order: 1 } },
	];
	assert.equal(navIndex(tied, 'first'), 0);
	assert.equal(navIndex(tied, 'late'), 1);
	assert.equal(navIndex(tied, 'early'), 2);

	assert.equal(navIndex([{ options: { id: 'general' } }], 'general'), 0, '缺 order 时仍能定位');
	assert.equal(navIndex(null, 'general'), -1);
});

test('收起态：只有字符串 "true" 算收起', () => {
	assert.equal(isCollapsed('true'), true);
	for (const value of ['false', '', null, undefined, true]) assert.equal(isCollapsed(value), false);
});

// ── 官方状态元素判定（v0.11.2） ──────────────────────────────────────────────
// 官方更新胶囊与连接状态指示都渲染在账户行同一行的右侧，与插件齿轮抢同一个位置。
// 判定只读三个属性（aria-disabled / data-phase / aria-haspopup）与 role / tag，
// 不依赖带构建哈希的 CSS Module 类名。

/** 官方「新版本」胶囊：button + aria-disabled，无 data-phase、无 aria-haspopup。 */
const updatePill = { tag: 'button', role: null, ariaDisabled: true, dataPhase: false, ariaHaspopup: '' };
/** 连接恢复态：div[role="status"]。 */
const recoveredIndicator = { tag: 'div', role: 'status', ariaDisabled: false, dataPhase: false, ariaHaspopup: '' };
/** 断线 / 重连态：带 data-phase 的 button。 */
const retryIndicator = { tag: 'button', role: null, ariaDisabled: false, dataPhase: true, ariaHaspopup: '' };
/** 官方账户菜单触发器：aria-haspopup="menu"，绝不能误判。 */
const accountTrigger = { tag: 'button', role: null, ariaDisabled: false, dataPhase: false, ariaHaspopup: 'menu' };
/** 官方设置入口兜底触发器：aria-haspopup="dialog"。 */
const settingsTrigger = { tag: 'button', role: null, ariaDisabled: false, dataPhase: false, ariaHaspopup: 'dialog' };

test('官方状态判定：更新胶囊的所有阶段都命中 update（下载态 spinner 与错误态圆点都没有 svg）', () => {
	// 可用 / 下载中 / 校验中 / 重启中 / 失败重试都共用同一个 button 形态。
	assert.equal(officialStatusKind(updatePill), 'update');
	assert.equal(officialStatusKind({ ...updatePill, role: 'button' }), 'update', 'role 不影响胶囊判定');
});

test('官方状态判定：连接状态两种形态都命中 connection', () => {
	assert.equal(officialStatusKind(recoveredIndicator), 'connection');
	assert.equal(officialStatusKind(retryIndicator), 'connection');
	assert.equal(officialStatusKind({ tag: 'div', role: 'status', dataPhase: true }), 'connection', 'role=status 优先于 tag');
});

test('官方状态判定：账户菜单 / 设置入口等自身按钮绝不被误判', () => {
	for (const probe of [accountTrigger, settingsTrigger]) assert.equal(officialStatusKind(probe), '');
	assert.equal(officialStatusKind({ tag: 'button', role: null, ariaDisabled: false }), '', '普通按钮不算状态元素');
	assert.equal(officialStatusKind({ tag: 'div', role: null }), '', '无 role 的容器不算状态元素');
	assert.equal(officialStatusKind({ tag: 'span', role: 'img' }), '', '侧栏角标（role=img）不算状态元素');
});

test('官方状态判定：非法或空输入一律返回空串，不抛错', () => {
	for (const input of [undefined, null, '', 'button', 42, [], {}]) {
		assert.equal(officialStatusKind(input), '');
	}
});

test('官方状态占位：任意一类命中即视为占用，空数组与非数组都不算', () => {
	assert.equal(occupiedByOfficialStatus([updatePill]), true);
	assert.equal(occupiedByOfficialStatus([retryIndicator]), true);
	assert.equal(occupiedByOfficialStatus([accountTrigger, updatePill, recoveredIndicator]), true);
	assert.equal(occupiedByOfficialStatus([]), false);
	assert.equal(occupiedByOfficialStatus([null, undefined, accountTrigger, settingsTrigger]), false);
	for (const input of [undefined, null, {}, 'update', 0]) assert.equal(occupiedByOfficialStatus(input), false);
});

// ── 镜像差分（lib/client.js 内联实现与 lib/account-extras.js 必须等价） ────────
// ModuleLoader 的 bundle 不支持包内 import，client.js 里必然有一份内联镜像；
// 这里用最小 stub 载入 bundle，取 __internals 与纯逻辑模块逐条对拍，防止两边漂移。

const CLIENT_PATH = fileURLToPath(new URL('../lib/client.js', import.meta.url));

/** 在最小 stub 环境里加载 bundle，返回 __internals（不执行 apply）。 */
function loadClientInternals() {
	const source = readFileSync(CLIENT_PATH, 'utf8');
	let definition = null;
	const windowStub = {
		__ModuleLoader__: { load: (value) => { definition = value; } },
	};
	const documentStub = {
		createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
		head: { appendChild() {} },
	};
	new Function('window', 'document', source)(windowStub, documentStub);
	assert.notEqual(definition, null, 'lib/client.js 必须通过 __ModuleLoader__.load 注册自身');
	const reactStub = new Proxy({}, { get: () => () => null });
	const mod = definition.factory((name) => (name === 'react' ? reactStub : {}));
	assert.equal(typeof mod.__internals, 'object', 'bundle 必须暴露 __internals 接缝供离线测试');
	return mod.__internals;
}

test('镜像：官方状态判定与 lib/account-extras.js 逐条一致', () => {
	const internals = loadClientInternals();
	assert.equal(typeof internals.officialStatusKind, 'function', 'client.js 必须内联 officialStatusKind');
	assert.equal(typeof internals.occupiedByOfficialStatus, 'function', 'client.js 必须内联 occupiedByOfficialStatus');
	const probes = [
		updatePill, recoveredIndicator, retryIndicator, accountTrigger, settingsTrigger,
		{ tag: 'button', role: null, ariaDisabled: false }, { tag: 'div' }, {}, null, undefined,
		{ tag: 'button', role: 'status', ariaDisabled: true },
		{ tag: 'button', ariaDisabled: true, dataPhase: true },
	];
	for (const probe of probes) {
		assert.equal(internals.officialStatusKind(probe), officialStatusKind(probe), JSON.stringify(probe));
	}
	for (const list of [[], [updatePill], [retryIndicator], [accountTrigger], [null, settingsTrigger], null, undefined, {}]) {
		assert.equal(internals.occupiedByOfficialStatus(list), occupiedByOfficialStatus(list), JSON.stringify(list));
	}
});

test('镜像：占位标记与 CSS 变量名在 client.js 中已接线', () => {
	// CSS 文本在 bundle 里是双引号字符串，内层引号被转义；先还原再断言，避免测试与转义形式耦合。
	const source = readFileSync(CLIENT_PATH, 'utf8').replace(/\\"/g, '"');
	assert.match(source, /const OCCUPIED_ATTR = "data-sp-update";/, '必须声明 data-sp-update 标记');
	assert.match(source, /\[data-sp-account-row\]\[data-sp-update="true"\] \.sp-gear\{display:none\}/, '必须有齿轮隐藏规则');
	assert.match(source, /\[data-sp-account-row\]\{position:relative\}/, '必须有定位兜底规则');
	assert.match(source, /:not\(\[data-sp-update="true"\]\):not\(\[data-sp-collapsed="true"\]\)/, '隐藏时撤销预留内边距');
});
