// dsh-session-plus — 浏览器半区注册面回归测试（node:test）
//
// 守护「保留功能不误删、已下线功能不复活」：v0.4.0 移除「打开工作区」、v0.8.0
// 移除「选中文本 → 添加至对话」，其余功能（提供商头部 / 主题切换 / 推理滑条 /
// 新会话按钮 / 设置开关 / mermaid 流程图）必须继续完整注册。在最小 stub 环境里加载 lib/client.js
// （ModuleLoader bundle）并真正执行一次 apply()，把注册面固定下来。
// 任何误删共享基建（locale 词典键、席位注册、样式 effect、客户端 inject）都会
// 在这里失败；被移除功能的注册点或文案键若复活同样会失败。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CLIENT_PATH = fileURLToPath(new URL("../lib/client.js", import.meta.url));

/** 在最小 stub 环境里加载 bundle 并执行 apply()，返回观测到的注册面。 */
function loadClient({ modelService = true, themeService = true } = {}) {
	const source = readFileSync(CLIENT_PATH, "utf8");
	let definition = null;
	const windowStub = { __ModuleLoader__: { load: (def) => { definition = def; } } };
	const documentStub = {
		createElement: () => ({ dataset: {}, textContent: "", remove() {} }),
		head: { appendChild() {} },
	};
	new Function("window", "document", source)(windowStub, documentStub);
	assert.notEqual(definition, null, "lib/client.js 必须通过 __ModuleLoader__.load 注册自身");

	// createElement 返回最小元素对象，便于断言「设置页」这类自渲染组件的元素树；
	// 其余 React API（hooks 等）在 apply 阶段用不到，统一返回 null 即可。
	const reactStub = new Proxy({}, {
		get: (_target, key) => (key === "createElement"
			? (type, props, ...children) => ({ type, props: Object.assign({}, props, { children }) })
			: () => null),
	});
	const mod = definition.factory((name) => (name === "react" ? reactStub : { createPortal: () => null }));

	const seen = { effects: [], slotInjects: [], registrations: [], locales: [] };
	const ctx = {
		effect: (fn, name) => { seen.effects.push(name); return fn(); },
		on: () => () => {},
		locale: {
			register: (ns, dicts) => {
				seen.locales.push([ns, Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort()]);
				return () => {};
			},
			bind: () => () => "",
			subscribe: () => () => {},
		},
		slots: {
			inject: (name, fn) => { seen.slotInjects.push(name); return fn(); },
			register: (spec) => { seen.registrations.push([spec.name, spec.id, spec.order]); return () => {}; },
		},
		get: () => undefined,
	};
	ctx.inject = (keys, fn) => {
		// 主题切换按服务可用性装配：服务缺失时整条功能不部署（其它功能不受影响）。
		if (Array.isArray(keys) && keys.includes("theme")) { if (themeService) fn(ctx); return; }
		// slots / locale 属于客户端 inject 声明的核心依赖，任何环境都存在。
		if (Array.isArray(keys) && keys.every((key) => key === "slots" || key === "locale")) { fn(ctx); return; }
		if (modelService) fn(ctx);
	};
	ctx.modelDirectories = { directoryFor: () => null };
	ctx.theme = { getTheme: () => ({ preference: "system" }), setTheme: () => {} };
	mod.apply(ctx);
	return { definition, mod, seen };
}

test("浏览器半区：bundle id 与包名一致，客户端 inject 保持不变", () => {
	const { definition, mod } = loadClient();
	// bundle 模块 id 必须等于 package.json 的 name（npm 发布名 @ycet/dsh-session-plus）。
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	assert.equal(definition.id, pkg.name);
	assert.deepEqual(mod.inject, ["slots", "locale"]);
	assert.equal(typeof mod.apply, "function");
});

test("浏览器半区：六处功能注册齐全（4 个会话席位 + 1 个设置页 + 1 个新会话按钮）", () => {
	const { seen } = loadClient();
	assert.deepEqual(seen.slotInjects, [
		"conversation.input.overlay",
		"conversation.chat.markdown.fence",
		"conversation.input.right",
		"conversation.input.right",
		"settings.section",
		"conversation.hero.options",
	]);
	assert.deepEqual(seen.registrations, [
		["conversation.input.overlay", "provider-header", 90],
		["conversation.chat.markdown.fence", "@ycet/dsh-session-plus/fence/mermaid", undefined],
		["conversation.input.right", "codex-effort-slider", 40],
		["conversation.input.right", "prompt-optimize", 60],
		["settings.section", "accessibility", 5],
		["conversation.hero.options", "session-plus/open-in-app", 50],
	]);
});

test("浏览器半区：「辅助功能」页跟在官方「通用」之后、排在「模型」之前", () => {
	const { seen, mod } = loadClient();
	const sections = seen.registrations.filter(([slot]) => slot === "settings.section");
	assert.deepEqual(sections, [["settings.section", "accessibility", 5]], "必须注册一个辅助功能页");
	// 官方设置导航顺序：账户 -10、通用 0、模型 10、插件 15、智能体预设 20。
	assert.ok(5 > 0 && 5 < 10, "辅助功能页必须落在「通用」与「模型」之间");
	// 九行开关改为页面内渲染，不再逐行注册到 settings.general.item
	assert.equal(seen.registrations.some(([slot]) => slot === "settings.general.item"), false, "不得再往通用设置塞行");
	assert.equal(mod.__internals.FEATURE_ROWS.length, 9);
});

test("辅助功能页：按模块分成四张卡片，卡内共九行开关且无页面标题与说明", () => {
	const { mod } = loadClient();
	const page = mod.__internals.AccessibilitySettingsSection({ t: (key) => `#${key}` });
	assert.equal(page.props.className, "sp-acc-list");
	assert.equal(page.props["data-sp-settings-page"], "accessibility");
	// 第一层只能是卡片（不允许出现页面级标题 / 说明）
	const cards = page.props.children;
	assert.deepEqual(cards.map((card) => card.props["data-sp-settings-group"]), ["composer", "account", "window", "content"]);
	assert.equal(cards.every((card) => card.type === "div" && card.props.className === "sp-acc-card"), true);
	// 每张卡片 = 分组小标题 + 该组设置行
	const titles = [];
	const rows = [];
	for (const card of cards) {
		const [title, ...cardRows] = card.props.children;
		assert.equal(title.props.className, "sp-acc-group");
		titles.push(title.props.children[0]);
		assert.ok(cardRows.length > 0, "空组不应渲染卡片");
		for (const row of cardRows) {
			assert.equal(row.type, mod.__internals.FeatureToggleRow);
			assert.equal(typeof row.props.t, "function");
			rows.push(row);
		}
	}
	assert.deepEqual(titles, ["#accGroupComposer", "#accGroupAccount", "#accGroupWindow", "#accGroupContent"]);
	assert.equal(rows.length, 9, "卡内合计必须渲染九行开关");
	// 组内顺序与 FEATURE_ROWS 一致：按功能清单顺序过滤即得
	const expected = mod.__internals.FEATURE_ROWS.map((row) => row.feature);
	assert.deepEqual(rows.map((row) => row.props.featureId).sort(), [...expected].sort());
	for (const row of mod.__internals.FEATURE_ROWS) {
		assert.ok(["composer", "account", "window", "content"].includes(row.group), `${row.id} 必须归属某个分组`);
	}
});

test("浏览器半区：locale 词典、样式 effect 与主题切换 effect 均已装配", () => {
	const { seen } = loadClient();
	assert.deepEqual(seen.effects, [
		"dsh-session-plus: dictionaries",
		"dsh-session-plus: styles",
		"dsh-session-plus: theme switcher",
		"dsh-session-plus: sidebar opaque",
		"dsh-session-plus: account extras",
		"dsh-session-plus: mermaid fence",
		"dsh-session-plus: effort slider",
		"dsh-session-plus: prompt optimize button",
	]);
	const expected = [
		"accGroupAccount",
		"accGroupComposer",
		"accGroupContent",
		"accGroupWindow",
		"accNav",
		"app.androidstudio",
		"app.cursor",
		"app.explorer",
		"app.filemanager",
		"app.finder",
		"app.fork",
		"app.ghostty",
		"app.gitbash",
		"app.github",
		"app.gitkraken",
		"app.gnometerminal",
		"app.goland",
		"app.intellij",
		"app.iterm",
		"app.kitty",
		"app.konsole",
		"app.phpstorm",
		"app.pycharm",
		"app.rider",
		"app.rustrover",
		"app.smartgit",
		"app.sourcetree",
		"app.sublimemerge",
		"app.sublimetext",
		"app.terminal",
		"app.tower",
		"app.vscode",
		"app.vscodeinsiders",
		"app.warp",
		"app.webstorm",
		"app.windowsterminal",
		"app.windsurf",
		"app.xcode",
		"app.zed",
		"effortErrorDirectory",
		"effortErrorFailed",
		"effortErrorNotReady",
		"effortErrorTimeout",
		"effortSliderLabel",
		"effortSliderTitle",
		"featEffortDesc",
		"featEffortTitle",
		"featGearDesc",
		"featGearTitle",
		"featLanguageDesc",
		"featLanguageTitle",
		"featMermaidDesc",
		"featMermaidTitle",
		"featOpenInSessionDesc",
		"featOpenInSessionTitle",
		"featOptimizeDesc",
		"featOptimizeTitle",
		"featProviderDesc",
		"featProviderTitle",
		"featSidebarOpaqueDesc",
		"featSidebarOpaqueTitle",
		"featThemeDesc",
		"featThemeTitle",
		"gearAria",
		"gearFailed",
		"languageItem",
		"languageMenuLabel",
		"languageUnavailable",
		"mmdClose",
		"mmdCopied",
		"mmdCopy",
		"mmdDiagram",
		"mmdDownload",
		"mmdLoadFailed",
		"mmdRenderFailed",
		"mmdSource",
		"mmdZoomHint",
		"mmdZoomIn",
		"mmdZoomOut",
		"mmdZoomReset",
		"openInAppsError",
		"openInBusy",
		"openInDefault",
		"openInFailed",
		"openInMore",
		"openInTitle",
		"optimizeCancel",
		"optimizeDone",
		"optimizeEmpty",
		"optimizeFailed",
		"optimizeForbidden",
		"optimizeLabel",
		"optimizeLocked",
		"optimizeNoChange",
		"optimizeNoModel",
		"optimizeTimeout",
		"optimizeTooLarge",
		"optimizeUnavailable",
		"providerEntry",
		"providerLabel",
		"themeDark",
		"themeGroup",
		"themeLight",
		"themeSwitchHint",
		"themeSystem",
		"themeUnavailable",
	];
	assert.deepEqual(seen.locales, [["sessionPlus", expected, expected]]);
});

test("浏览器半区：会话头部与 shell.overlay 的注册已彻底移除", () => {
	const { seen } = loadClient();
	const surface = JSON.stringify(seen);
	for (const gone of ["shell.overlay", "conversation.session.header.utilities", "open-workspace"]) {
		assert.equal(surface.includes(gone), false, `${gone} 不应再出现在注册面中`);
	}
});

test("v0.8.0 下线的「选中文本 → 添加至对话」不得复活", () => {
	const { seen } = loadClient();
	const source = readFileSync(CLIENT_PATH, "utf8");
	const surface = JSON.stringify(seen);
	for (const gone of ["selection-add", "SELECTION_ADD_ID", "addToConversation", "prependCodeBlock", "featSelectionTitle", "featSelectionDesc", "sp-add-btn"]) {
		assert.equal(source.includes(gone), false, `${gone} 不应再出现在 lib/client.js 中`);
		assert.equal(surface.includes(gone), false, `${gone} 不应再出现在注册面 / 词典键中`);
	}
});

/** 不依赖 modelDirectories / theme 服务的注册面（设置行 + 新会话按钮）。 */
const SERVICE_FREE_ROWS = [
	["settings.section", "accessibility", 5],
	["conversation.hero.options", "session-plus/open-in-app", 50],
];

test("模型目录服务不存在时只降级提供商头部，辅助功能页与新会话按钮仍注册", () => {
	const { seen } = loadClient({ modelService: false });
	assert.deepEqual(seen.registrations, [
		["conversation.chat.markdown.fence", "@ycet/dsh-session-plus/fence/mermaid", undefined],
		...SERVICE_FREE_ROWS,
	]);
});

test("主题服务不存在时整条主题切换不装配，其余功能不受影响", () => {
	const { seen } = loadClient({ themeService: false });
	assert.deepEqual(seen.effects, [
		"dsh-session-plus: dictionaries",
		"dsh-session-plus: styles",
		"dsh-session-plus: account extras",
		"dsh-session-plus: effort slider",
		"dsh-session-plus: prompt optimize button",
	]);
	assert.deepEqual(seen.registrations, [
		["conversation.input.overlay", "provider-header", 90],
		["conversation.input.right", "codex-effort-slider", 40],
		["conversation.input.right", "prompt-optimize", 60],
		...SERVICE_FREE_ROWS,
	]);
	assert.equal(seen.slotInjects.includes("conversation.chat.markdown.fence"), false, "主题服务缺席时 mermaid 层不装配");
});

test("模型目录服务不存在时滑条与提供商头部都不装配，主题切换照常", () => {
	const { seen } = loadClient({ modelService: false });
	assert.deepEqual(seen.registrations, [
		["conversation.chat.markdown.fence", "@ycet/dsh-session-plus/fence/mermaid", undefined],
		...SERVICE_FREE_ROWS,
	]);
	assert.deepEqual(seen.effects, [
		"dsh-session-plus: dictionaries",
		"dsh-session-plus: styles",
		"dsh-session-plus: theme switcher",
		"dsh-session-plus: sidebar opaque",
		"dsh-session-plus: account extras",
		"dsh-session-plus: mermaid fence",
	]);
});

test("功能开关不依赖任何可选服务：两个服务都缺席时辅助功能页仍注册", () => {
	const { seen } = loadClient({ modelService: false, themeService: false });
	const pages = seen.registrations.filter(([slot]) => slot === "settings.section");
	assert.equal(pages.length, 1, "设置页必须与服务可用性解耦，否则用户无法再打开功能");
	assert.equal(seen.registrations.some(([slot]) => slot === "conversation.hero.options"), true);
});

test("v0.6.0 迁入的滑条不含被移除的设置面板与 vendored 本地存储", () => {
	const { mod } = loadClient();
	const vendor = mod.__effortSlider;
	assert.equal(typeof vendor, "object", "必须导出 __effortSlider 供离线测试使用");
	const removed = ["writeSettings", "normalizeSettings", "schemaDefaults", "dumpTrace", "traceClear", "installSettingsUi", "openSettingsPanel", "SETTINGS_SCHEMA", "SETTINGS_KEY", "SETTINGS_EVENT"];
	assert.deepEqual(Object.keys(vendor).filter((key) => removed.includes(key)), [], "被移除的设置/诊断接缝不得再导出");
	const source = readFileSync(CLIENT_PATH, "utf8");
	// 设置面板整段不迁移：这些标识符不得再出现。
	for (const gone of ["滑条设置", "复制诊断", "SETTINGS_SCHEMA", "openSettingsPanel", "ces-set__"]) {
		assert.equal(source.includes(gone), false, `${gone} 不应再出现在产物里`);
	}
	// v0.7.0 起 localStorage 只服务于「功能开关」；vendored 滑条段内仍不得出现。
	const vendorStart = source.indexOf("const effortSliderVendor = (() => {");
	const vendorEnd = source.indexOf("exports.__effortSlider");
	assert.ok(vendorStart > 0 && vendorEnd > vendorStart, "vendored 滑条段必须可定位");
	assert.equal(source.slice(vendorStart, vendorEnd).includes("localStorage"), false, "vendored 滑条段不得使用本地存储");
	// 但必须保留「右键不弹面板」的拦截器：旧版本残留的 document 级监听不得把面板弹到我们滑条上。
	assert.ok(source.includes("stopImmediatePropagation"), "需要 window 捕获阶段的右键拦截器");
});
