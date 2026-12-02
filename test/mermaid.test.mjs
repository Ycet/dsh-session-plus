// dsh-session-plus — mermaid 纯逻辑镜像（lib/mermaid.js）离线测试。
//
// bundle 内是同一套逻辑的另一份实现（ModuleLoader bundle 无法 import 本地模块），
// 这里断言镜像行为；浏览器侧的真实渲染链路由 test/mermaid-browser.test.mjs 覆盖。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	MAX_SCALE,
	MERMAID_CACHE_CAP,
	MIN_SCALE,
	anchorDelta,
	scaleFromWheel,
	isZoomGesture,
	cacheKey,
	clampScale,
	fitWidth,
	fontKeyFromPalette,
	messageOf,
	normalizeColorToken,
	paletteFromTokens,
	paletteColorPairs,
	repairSvgMarkup,
	sanitizeSvg,
	shouldRenderFence,
	recolorSvg,
	svgFileName,
	themeKeyFromPalette,
	trimCache,
} from "../lib/mermaid.js";

test("门控：关闭开关 / 流式输出 / 空代码块都不渲染", () => {
	assert.equal(shouldRenderFence({ enabled: true, streaming: false, code: "flowchart LR\nA-->B" }), true);
	assert.equal(shouldRenderFence({ enabled: false, streaming: false, code: "flowchart LR" }), false);
	assert.equal(shouldRenderFence({ enabled: true, streaming: true, code: "flowchart LR" }), false);
	assert.equal(shouldRenderFence({ enabled: true, streaming: false, code: "" }), false);
	assert.equal(shouldRenderFence({ enabled: true, streaming: false, code: "   \n\t " }), false);
	assert.equal(shouldRenderFence({ enabled: true, streaming: false, code: 42 }), false);
	assert.equal(shouldRenderFence(null), false);
});

test("主题变量：alias token 映射齐全，缺失时按浅/深色回落", () => {
	const tokens = {
		"--dsw-alias-bg-base": "#101010",
		"--dsw-alias-bg-layer-1": "#1c1c1c",
		"--dsw-alias-bg-layer-2": "#242424",
		"--dsw-alias-label-primary": "#ededed",
		"--dsw-alias-border-l1": "#3a3a3a",
	};
	const palette = paletteFromTokens({ read: (token) => tokens[token] ?? "", scheme: "dark", fontFamily: "Inter, sans-serif" });
	assert.equal(palette.scheme, "dark");
	assert.equal(palette.variables.background, "#101010");
	// 形状底色不再等于卡片底色：深色主题用比背景亮一档的中性灰。
	assert.equal(palette.variables.primaryColor, "#2C2C2E");
	assert.equal(palette.variables.primaryTextColor, "#ededed");
	assert.equal(palette.variables.lineColor, "#61666B");
	assert.equal(palette.variables.nodeBorder, "#43454A");
	assert.equal(palette.variables.secondaryColor, "#232324");
	assert.equal(palette.variables.fontFamily, "Inter, sans-serif");
	assert.equal(palette.variables.fontSize, "13px");

	// 空 token / 读取抛错：一律回落，不抛异常。
	const blank = paletteFromTokens({ read: () => "", scheme: "light" });
	assert.equal(blank.scheme, "light");
	assert.equal(blank.variables.background, "#FFFFFF");
	// 浅色主题的形状底色是浅灰，避免与白色卡片背景糊在一起。
	assert.equal(blank.variables.primaryColor, "#F1F3F5");
	assert.equal(blank.variables.nodeBorder, "#E1E5EE");
	assert.equal(blank.variables.clusterBkg, "#F9FAFB");
	assert.equal(blank.variables.fontFamily, "system-ui, -apple-system, sans-serif");
	const broken = paletteFromTokens({ read: () => { throw new Error("boom"); } });
	assert.equal(broken.variables.primaryTextColor, "#1A1A1A");
	assert.equal(paletteFromTokens(undefined).scheme, "light");
});

test("主题指纹：同一主题稳定，token 变化即失效", () => {
	const read = (token) => ({ "--dsw-alias-bg-base": "#fff", "--dsw-alias-bg-layer-1": "#fff", "--dsw-alias-label-primary": "#111", "--dsw-alias-border-l1": "#eee", "--dsw-alias-bg-layer-2": "#f5f5f5" })[token] ?? "";
	const first = themeKeyFromPalette(paletteFromTokens({ read, scheme: "light" }));
	const second = themeKeyFromPalette(paletteFromTokens({ read, scheme: "light" }));
	assert.equal(first, second);
	const themed = themeKeyFromPalette(paletteFromTokens({ read: (token) => (token === "--dsw-alias-bg-base" ? "#fafafa" : read(token)), scheme: "light" }));
	assert.notEqual(first, themed);
	assert.notEqual(first, themeKeyFromPalette(paletteFromTokens({ read, scheme: "dark" })));
});

test("清洗 SVG：去掉脚本与事件属性，补齐命名空间", () => {
	const dirty = '<svg viewBox="0 0 10 10"><script>alert(1)</script><g onload="alert(2)" onclick="x()"><a xlink:href="javascript:alert(3)">x</a></g></svg>';
	const cleaned = sanitizeSvg(dirty);
	assert.equal(cleaned.includes("<script"), false);
	assert.equal(cleaned.includes("onload"), false);
	assert.equal(cleaned.includes("onclick"), false);
	assert.equal(cleaned.includes("javascript:"), false);
	assert.equal(cleaned.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), true);

	const already = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"></svg>';
	assert.equal(sanitizeSvg(already), already);
	assert.equal(sanitizeSvg(""), "");
	assert.equal(sanitizeSvg(null), "");
});

test("清洗 SVG：裸空元素补自闭合，下载的 .svg 才能被 XML 解析", () => {
	const svg = '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">第一行<br>第二行<br >第三行</div></foreignObject></svg>';
	const cleaned = sanitizeSvg(svg);
	assert.equal(cleaned.includes("<br>"), false);
	assert.equal(cleaned.includes("<br >"), false);
	assert.equal(cleaned.includes("<br/>"), true);
	assert.equal(cleaned.includes("第一行<br/>第二行<br/>第三行"), true);
});

test("清洗 SVG：HTML 实体转数字实体，裸 & 转义", () => {
	const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>A&nbsp;B</text><text>C & D</text><text>E&amp;F</text></svg>';
	const cleaned = sanitizeSvg(svg);
	assert.equal(cleaned.includes("&nbsp;"), false);
	assert.equal(cleaned.includes("&#160;"), true);
	assert.equal(cleaned.includes("C &amp; D"), true);
	assert.equal(cleaned.includes("E&amp;F"), true);
	assert.equal(repairSvgMarkup(cleaned), cleaned);
});

test("清洗 SVG：镜像修复器对已合法输入保持不变", () => {
	const legal = '<svg xmlns="http://www.w3.org/2000/svg"><g><rect width="1" height="1"/></g></svg>';
	assert.equal(repairSvgMarkup(legal), legal);
	assert.equal(repairSvgMarkup(""), "");
	assert.equal(repairSvgMarkup(undefined), "");
});

test("下载文件名：本地时间戳格式固定", () => {
	const name = svgFileName(new Date(2026, 10, 27, 9, 5, 7));
	assert.equal(name, "mermaid-20261127-090507.svg");
	assert.match(svgFileName(undefined), /^mermaid-\d{8}-\d{6}\.svg$/);
	assert.match(svgFileName(new Date("nope")), /^mermaid-\d{8}-\d{6}\.svg$/);
});

test("缓存键与裁剪：不同主题/代码不复用，超出上限丢最旧", () => {
	assert.notEqual(cacheKey("A", "light|1"), cacheKey("A", "dark|1"));
	assert.notEqual(cacheKey("A", "light|1"), cacheKey("B", "light|1"));
	assert.equal(cacheKey(undefined, "light"), "light\u0000");

	const map = new Map();
	for (let index = 0; index < MERMAID_CACHE_CAP + 5; index += 1) map.set(`k${index}`, index);
	trimCache(map, MERMAID_CACHE_CAP);
	assert.equal(map.size, MERMAID_CACHE_CAP);
	assert.equal(map.has("k0"), false);
	assert.equal(map.has("k4"), false);
	assert.equal(map.has("k5"), true);
	assert.equal(trimCache(map, MERMAID_CACHE_CAP), map);
	assert.equal(trimCache(null, 3), null);
});

test("错误摘要：压缩空白、限长，空值安全", () => {
	assert.equal(messageOf(null), "");
	assert.equal(messageOf(undefined), "");
	assert.equal(messageOf("  bad   syntax \n here "), "bad syntax here");
	assert.equal(messageOf(new Error("Parse error on line 2")), "Parse error on line 2");
	const long = messageOf("x".repeat(500));
	assert.equal(long.length, 300);
	assert.equal(long.endsWith("..."), true);
});

test("颜色归一化：hex/rgb 各种写法归一，带透明度的跳过", () => {
	assert.deepEqual(normalizeColorToken("#FFF"), { hex: "#ffffff", rgb: [255, 255, 255] });
	assert.deepEqual(normalizeColorToken("#1A1A1A"), { hex: "#1a1a1a", rgb: [26, 26, 26] });
	assert.deepEqual(normalizeColorToken("rgb(26, 26, 26)"), { hex: "#1a1a1a", rgb: [26, 26, 26] });
	assert.deepEqual(normalizeColorToken("rgb(26 26 26 / 1)"), { hex: "#1a1a1a", rgb: [26, 26, 26] });
	assert.deepEqual(normalizeColorToken("#112233ff"), { hex: "#112233", rgb: [17, 34, 51] });
	assert.equal(normalizeColorToken("rgba(255, 255, 255, 0.5)"), null);
	assert.equal(normalizeColorToken("#ffffff80"), null);
	assert.equal(normalizeColorToken("rebeccapurple"), null);
	assert.equal(normalizeColorToken(""), null);
	assert.equal(normalizeColorToken(null), null);
	assert.equal(normalizeColorToken("rgb(300, 0, 0)"), null);
});

test("换色表：只列出两套调色板之间真正变化的颜色", () => {
	const readLight = (token) => ({
		"--dsw-alias-bg-base": "#ffffff",
		"--dsw-alias-bg-layer-1": "#ffffff",
		"--dsw-alias-bg-layer-2": "#f5f5f5",
		"--dsw-alias-label-primary": "#1a1a1a",
		"--dsw-alias-border-l1": "#e5e5e5",
	})[token] ?? "";
	const readDark = (token) => ({
		"--dsw-alias-bg-base": "#0f1115",
		"--dsw-alias-bg-layer-1": "#1c1c1c",
		"--dsw-alias-bg-layer-2": "#242424",
		"--dsw-alias-label-primary": "#ededed",
		"--dsw-alias-border-l1": "#3a3a3a",
	})[token] ?? "";
	const light = paletteFromTokens({ read: readLight, scheme: "light" });
	const dark = paletteFromTokens({ read: readDark, scheme: "dark" });

	// 同一套调色板没有变化：不产生任何替换。
	assert.deepEqual(paletteColorPairs(light.variables, light.variables), []);
	const pairs = paletteColorPairs(light.variables, dark.variables);
	const map = new Map(pairs.map((pair) => [pair.from, pair.to]));
	assert.equal(map.get("#ffffff"), "#0f1115", "背景 #ffffff 应换成深色主题背景");
	assert.equal(map.get("#1a1a1a"), "#ededed", "文字色应换成深色主题文字色");
	assert.equal(map.get("#f1f3f5"), "#2c2c2e", "浅灰形状底色应换成深色主题的形状底色");
	assert.equal(map.get("#e1e5ee"), "#43454a", "形状描边应换成深色主题描边");
	assert.equal(map.get("#cfd3d6"), "#61666b", "连线色应换成深色主题连线色");
	// 同色只保留一次替换，避免链式来回换。
	assert.equal(pairs.filter((pair) => pair.from === "#ffffff").length, 1);
	assert.deepEqual(paletteColorPairs(null, dark.variables), []);
	assert.deepEqual(paletteColorPairs(light.variables, null), []);
});

test("换色：hex（含 3 位）与 rgb() 都换成新主题色，透明色与无关色不动", () => {
	const pairs = [
		{ from: "#ffffff", to: "#1c1c1c" },
		{ from: "#1a1a1a", to: "#ededed" },
	];
	const svg = '<svg><style>.a{fill:#FFFFFF;stroke:#1A1A1A}</style><rect class="node-rect" fill="#fff"/><rect fill="rgb(26, 26, 26)" stroke="#123456"/><rect fill="#ffffff80"/></svg>';
	const output = recolorSvg(svg, pairs);
	assert.equal(output.includes("#FFFFFF"), false, "大写 hex 也要命中");
	assert.equal(output.includes("#1A1A1A"), false);
	assert.equal(output.includes("rgb(26, 26, 26)"), false, "rgb() 写法也要命中");
	assert.equal(output.includes('fill="#1c1c1c"'), true);
	assert.equal(output.includes("fill:#1c1c1c"), true);
	assert.equal(output.includes("stroke:#ededed"), true);
	assert.equal(output.includes("#123456"), true, "无关色保持不变");
	assert.equal(output.includes("#ffffff80"), true, "带透明度的颜色不动");
	assert.equal(output.includes("var(--"), false, "不再产生 CSS 变量");
	// 幂等：新颜色不在源色表里，二次替换不变。
	assert.equal(recolorSvg(output, pairs), output);
	assert.equal(recolorSvg("", pairs), "");
	assert.equal(recolorSvg(svg, []), svg);
});

test("字体指纹：只随字体族变化，与颜色无关", () => {
	const light = paletteFromTokens({ read: () => "#111", scheme: "light" });
	const dark = paletteFromTokens({ read: () => "#111", scheme: "dark" });
	assert.equal(fontKeyFromPalette(light), fontKeyFromPalette(dark));
	const other = paletteFromTokens({ read: () => "#111", fontFamily: "Georgia, serif" });
	assert.notEqual(fontKeyFromPalette(light), fontKeyFromPalette(other));
	assert.equal(fontKeyFromPalette(null), "");
});

test("缩放数学：比例夹取、适应窗口、滚轮增量与指针锚点", () => {
	assert.equal(clampScale(0), MIN_SCALE);
	assert.equal(clampScale(99), MAX_SCALE);
	assert.equal(clampScale(1.23456), 1.235);
	assert.equal(clampScale("nope"), 1);

	// 宽图为受限边：frameW 800 / frameH 400 / aspect 0.5（高=宽一半）→ 高度 400 正好放下。
	assert.equal(fitWidth({ frameWidth: 800, frameHeight: 400, aspect: 0.5 }), 800);
	// 高图为受限边：aspect 2 → 宽 800 时高 1600 超了，按高度收到 200。
	assert.equal(fitWidth({ frameWidth: 800, frameHeight: 400, aspect: 2 }), 200);
	assert.equal(fitWidth({ frameWidth: 0, frameHeight: 400, aspect: 2 }), 0);
	assert.equal(fitWidth({ frameWidth: 800, frameHeight: 400 }), 800);

	const zoomIn = scaleFromWheel(1, -120, false);
	assert.equal(zoomIn > 1, true);
	const zoomOut = scaleFromWheel(1, 240, false);
	assert.equal(zoomOut < 1, true);
	assert.equal(scaleFromWheel(1, -120, true) > zoomIn, true);
	assert.equal(scaleFromWheel(1, 0, false), 1);
	assert.equal(scaleFromWheel(1, Number.NaN, false), 1);
	assert.equal(scaleFromWheel(1, -100000, false), MAX_SCALE);

	// 只有 Ctrl / Command + 滚轮（或触控板捏合）才缩放，普通滚轮保持滚动。
	assert.equal(isZoomGesture({ ctrlKey: true }), true);
	assert.equal(isZoomGesture({ metaKey: true }), true);
	assert.equal(isZoomGesture({ ctrlKey: false, metaKey: false }), false);
	assert.equal(isZoomGesture({}), false);
	assert.equal(isZoomGesture(undefined), false);

	// 锚点补偿：图形左边界在 40、宽 800，锚点位于图形内 50%（400px），指针在 300 → 需回滚 140。
	assert.equal(anchorDelta({ stageLeft: 40, stageWidth: 800, fraction: 0.5, pointer: 300 }), 140);
	assert.equal(anchorDelta({ stageLeft: 40, stageWidth: 800, fraction: 0.5, pointer: 440 }), 0);
	assert.equal(anchorDelta({ stageLeft: 0, stageWidth: 0, fraction: 0.5, pointer: 100 }), 0);
	assert.equal(anchorDelta({}), 0);
});
