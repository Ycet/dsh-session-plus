// dsh-session-plus — mermaid 流程图渲染的纯逻辑镜像。
//
// 说明：浏览器半区 lib/client.js 是一个手写的 ModuleLoader bundle，无法 import 本地模块，
// 因此这里保留一份与 bundle 内逻辑逐条对齐的纯函数实现，供 node --test 离线断言
// （与 lib/account-menu.js、lib/rubber.js、lib/account-extras.js 同样做法）。
// 改动时请两处同步：本文件 + lib/client.js 的对应函数。

/** 渲染结果缓存上限（与 bundle 内 MERMAID_CACHE_CAP 一致）。 */
export const MERMAID_CACHE_CAP = 40;

/**
 * 是否该把这段 fence 渲染成图。
 * 关闭开关、流式输出中、空代码块都保持官方原代码块。
 */
export function shouldRenderFence(input) {
	if (!input || input.enabled !== true) return false;
	if (input.streaming === true) return false;
	const code = typeof input.code === "string" ? input.code.trim() : "";
	return code.length > 0;
}

/** 单个 CSS 变量的取值：空值/非字符串一律回落默认值。 */
function pickToken(read, token, fallback) {
	let value = "";
	try {
		value = String(read(token) ?? "").trim();
	} catch (_error) {
		value = "";
	}
	return value === "" ? fallback : value;
}

/**
 * 把 DSH 主题的 alias token 映射成 mermaid themeVariables。
 * @param {{ read: (token: string) => string, scheme?: string, fontFamily?: string }} input
 * @returns {{ scheme: "light"|"dark", variables: Record<string, string> }}
 */
export function paletteFromTokens(input) {
	const options = input || {};
	const read = typeof options.read === "function" ? options.read : () => "";
	const scheme = options.scheme === "dark" ? "dark" : "light";
	const fontFamily = typeof options.fontFamily === "string" && options.fontFamily.trim() !== ""
		? options.fontFamily
		: "system-ui, -apple-system, sans-serif";
	// 浅色主题里形状底色与卡片背景原本都是纯白，几乎看不出节点边界，因此形状统一用
	// 中性浅灰；深色主题则比背景亮一档，保证层次。
	const dark = scheme === "dark";
	const base = pickToken(read, "--dsw-alias-bg-base", dark ? "#111111" : "#FFFFFF");
	const label = pickToken(read, "--dsw-alias-label-primary", dark ? "#EDEDED" : "#1A1A1A");
	const nodeBg = dark
		? pickToken(read, "--dsw-static-neutral-bluish-850", "#2C2C2E")
		: pickToken(read, "--dsw-static-neutral-bluish-75", "#F1F3F5");
	const nodeBorder = dark
		? pickToken(read, "--dsw-static-neutral-bluish-750", "#43454A")
		: pickToken(read, "--dsw-static-neutral-bluish-200", "#E1E5EE");
	const clusterBg = dark
		? pickToken(read, "--dsw-static-neutral-bluish-875", "#232324")
		: pickToken(read, "--dsw-static-neutral-bluish-50", "#F9FAFB");
	const line = dark
		? pickToken(read, "--dsw-static-neutral-bluish-700", "#61666B")
		: pickToken(read, "--dsw-static-neutral-bluish-300", "#CFD3D6");
	// v0.9.1：派生色也显式给出，使切主题时有完整的「旧色 → 新色」对照表，
	// 主题切换时按 paletteColorPairs + recolorSvg 做字面量换色，无需重绘。
	const variables = {
		background: base,
		primaryColor: nodeBg,
		primaryTextColor: label,
		primaryBorderColor: nodeBorder,
		lineColor: line,
		nodeBorder: nodeBorder,
		secondaryColor: clusterBg,
		tertiaryColor: clusterBg,
		clusterBkg: clusterBg,
		clusterBorder: nodeBorder,
		edgeLabelBackground: base,
		textColor: label,
		mainBkg: nodeBg,
		secondBkg: clusterBg,
		titleColor: label,
		nodeTextColor: label,
		noteBkgColor: nodeBg,
		noteTextColor: label,
		noteBorderColor: nodeBorder,
		activationBkgColor: nodeBg,
		activationBorderColor: nodeBorder,
		sequenceNumberColor: label,
		labelBackgroundColor: base,
		labelTextColor: label,
		errorBkgColor: nodeBg,
		errorTextColor: label,
		classText: label,
		altBackground: clusterBg,
		fontFamily: fontFamily,
		fontSize: "13px",
	};
	return { scheme, variables };
}

/** 参与「换色」比较调色板键（顺序固定，保证同色时不产生多余替换）。 */
const PALETTE_COLOR_KEYS = [
	"background",
	"mainBkg",
	"primaryColor",
	"secondaryColor",
	"tertiaryColor",
	"lineColor",
	"nodeBorder",
	"primaryBorderColor",
	"clusterBkg",
	"clusterBorder",
	"edgeLabelBackground",
	"textColor",
	"primaryTextColor",
	"noteBkgColor",
	"noteTextColor",
	"noteBorderColor",
];

/**
 * 把颜色字面量归一化成可比较的形式。
 * 只接受不透明颜色（带 alpha 的颜色多为阴影/高亮，替换后反而失真）。
 * @param {string} value
 * @returns {{ hex: string, rgb: [number, number, number] } | null}
 */
export function normalizeColorToken(value) {
	if (typeof value !== "string") return null;
	const text = value.trim().toLowerCase();
	if (text === "") return null;
	let red = -1;
	let green = -1;
	let blue = -1;
	let alpha = 1;
	if (/^#[0-9a-f]{3}$/.test(text)) {
		red = parseInt(text.charAt(1) + text.charAt(1), 16);
		green = parseInt(text.charAt(2) + text.charAt(2), 16);
		blue = parseInt(text.charAt(3) + text.charAt(3), 16);
	} else if (/^#[0-9a-f]{6}$/.test(text)) {
		red = parseInt(text.slice(1, 3), 16);
		green = parseInt(text.slice(3, 5), 16);
		blue = parseInt(text.slice(5, 7), 16);
	} else if (/^#[0-9a-f]{8}$/.test(text) || /^#[0-9a-f]{4}$/.test(text)) {
		const hex = text.length === 5
			? text.charAt(1) + text.charAt(1) + text.charAt(2) + text.charAt(2) + text.charAt(3) + text.charAt(3) + text.charAt(4) + text.charAt(4)
			: text.slice(1);
		red = parseInt(hex.slice(0, 2), 16);
		green = parseInt(hex.slice(2, 4), 16);
		blue = parseInt(hex.slice(4, 6), 16);
		alpha = Math.round((parseInt(hex.slice(6, 8), 16) / 255) * 1000) / 1000;
	} else if (text.startsWith("rgb")) {
		const numbers = text.replace(/[^0-9.,\s/]/g, " ").split(/[\s,/]+/).filter(Boolean).map(Number);
		if (numbers.length < 3) return null;
		red = numbers[0];
		green = numbers[1];
		blue = numbers[2];
		alpha = numbers.length >= 4 ? numbers[3] : 1;
	} else {
		return null;
	}
	const parts = [red, green, blue];
	if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
	if (!(alpha >= 0.999)) return null;
	const hex = "#" + parts.map((part) => part.toString(16).padStart(2, "0")).join("");
	return { hex: hex, rgb: parts };
}

/**
 * 两套调色板之间的换色表：[{ from, to }]（同色跳过，按首次出现去重）。
 * @param {Record<string, string>} fromVariables
 * @param {Record<string, string>} toVariables
 * @returns {Array<{ from: string, to: string }>}
 */
export function paletteColorPairs(fromVariables, toVariables) {
	const from = fromVariables && typeof fromVariables === "object" ? fromVariables : {};
	const to = toVariables && typeof toVariables === "object" ? toVariables : {};
	const seen = new Set();
	const pairs = [];
	for (const key of PALETTE_COLOR_KEYS) {
		const before = normalizeColorToken(from[key]);
		const after = normalizeColorToken(to[key]);
		if (before === null || after === null) continue;
		if (before.hex === after.hex) continue;
		if (seen.has(before.hex)) continue;
		seen.add(before.hex);
		pairs.push({ from: before.hex, to: after.hex });
	}
	return pairs;
}

/**
 * 把已渲染 SVG 里的字面量颜色换成新主题的颜色（同步、纯字符串操作）。
 * 主题切换只走这条路径：不重新调用 mermaid，也不闪回代码块。
 * @param {string} svg
 * @param {Array<{ from: string, to: string }>} pairs
 */
export function recolorSvg(svg, pairs) {
	const text = typeof svg === "string" ? svg : "";
	const table = Array.isArray(pairs) ? pairs.filter((pair) => pair && typeof pair.from === "string" && typeof pair.to === "string") : [];
	if (text === "" || table.length === 0) return text;
	const byHex = new Map();
	for (const pair of table) {
		const from = normalizeColorToken(pair.from);
		const to = normalizeColorToken(pair.to);
		if (from === null || to === null) continue;
		if (!byHex.has(from.hex)) byHex.set(from.hex, to.hex);
	}
	if (byHex.size === 0) return text;
	// 先按 hex 换（覆盖 #fff / #ffffff 等写法），再按 rgb()/rgba(...,1) 换。
	const recolored = text.replace(/#[0-9a-fA-F]{3,8}\b/g, (match) => {
		const normalized = normalizeColorToken(match);
		if (normalized === null) return match;
		const next = byHex.get(normalized.hex);
		return next === undefined ? match : next;
	});
	const rgbTable = new Map();
	for (const [fromHex, toHex] of byHex) {
		const source = normalizeColorToken(fromHex);
		if (source === null) continue;
		rgbTable.set(source.rgb.join(","), toHex);
	}
	return recolored.replace(/\brgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*(?:1|1\.0+|100%)\s*)?\)/gi, (match, red, green, blue) => {
		const next = rgbTable.get(`${Number(red)},${Number(green)},${Number(blue)}`);
		return next === undefined ? match : next;
	});
}

/** 字体指纹：颜色已与主题解耦，只有字体族变化才需要重绘。 */
export function fontKeyFromPalette(palette) {
	const variables = palette && palette.variables ? palette.variables : {};
	return typeof variables.fontFamily === "string" ? variables.fontFamily : "";
}

/** 缩放上下限（1 = 适应窗口）。 */
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

/** 把缩放比例夹在 10%–800% 之间。 */
export function clampScale(value) {
	const number = Number(value);
	if (!Number.isFinite(number)) return 1;
	return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(number * 1000) / 1000));
}

/**
 * 适应窗口时的基础宽度：宽高都不溢出可视区。
 * @param {{ frameWidth: number, frameHeight: number, aspect: number }} input aspect = 高/宽
 */
export function fitWidth(input) {
	const options = input || {};
	const frameWidth = Number(options.frameWidth);
	const frameHeight = Number(options.frameHeight);
	const aspect = Number(options.aspect);
	if (!(frameWidth > 0) || !(frameHeight > 0)) return 0;
	if (!(aspect > 0)) return frameWidth;
	const byHeight = frameHeight / aspect;
	return Math.max(1, Math.min(frameWidth, byHeight));
}

/**
 * 滚轮增量 → 新比例。捏合（ctrlKey）增量很小，系数放大。
 * @param {number} scale 当前比例
 * @param {number} deltaY 事件里的 deltaY
 * @param {boolean} [pinch] 是否捏合（ctrlKey）
 */
export function scaleFromWheel(scale, deltaY, pinch) {
	const base = clampScale(scale);
	const delta = Number(deltaY);
	if (!Number.isFinite(delta) || delta === 0) return base;
	const factor = Math.exp(-delta * (pinch === true ? 0.003 : 0.0015));
	return clampScale(base * factor);
}

/**
 * 该滚轮事件是否表示「缩放」：必须按住 Ctrl / Command。
 * 触控板捏合在 Chromium 系浏览器里同样以 ctrlKey=true 的 wheel 事件上报。
 * @param {{ ctrlKey?: boolean, metaKey?: boolean }} [event]
 */
export function isZoomGesture(event) {
	if (!event) return false;
	return event.ctrlKey === true || event.metaKey === true;
}

/**
 * 指针锚点缩放后需要补偿的滚动量：让指针下的内容点回到指针位置。
 * @param {{ stageLeft: number, stageWidth: number, fraction: number, pointer: number }} input
 *   stageLeft/stageWidth 是缩放后图形的视口坐标与宽度，fraction 是锚点在图形内的相对位置（0–1），
 *   pointer 是指针的视口坐标；返回值为需要追加到 scrollLeft/scrollTop 的像素数。
 */
export function anchorDelta(input) {
	const options = input || {};
	const stageLeft = Number(options.stageLeft);
	const stageWidth = Number(options.stageWidth);
	const fraction = Number(options.fraction);
	const pointer = Number(options.pointer);
	if (!(stageWidth > 0)) return 0;
	if (!Number.isFinite(stageLeft) || !Number.isFinite(pointer) || !Number.isFinite(fraction)) return 0;
	return stageLeft + fraction * stageWidth - pointer;
}

/** 主题指纹：preference/scheme 不变但 token 变了（自定义主题）也要重绘。 */
export function themeKeyFromPalette(palette) {
	if (!palette || typeof palette !== "object") return "light|";
	const scheme = palette.scheme === "dark" ? "dark" : "light";
	const variables = palette.variables || {};
	return [
		scheme,
		variables.background,
		variables.primaryColor,
		variables.primaryTextColor,
		variables.primaryBorderColor,
		variables.lineColor,
		variables.secondaryColor,
	].join("|");
}

/** 渲染缓存键：同一张图在同一主题下只渲染一次。 */
export function cacheKey(code, themeKey) {
	return `${themeKey}\u0000${typeof code === "string" ? code : ""}`;
}

/** 裁剪缓存：超出上限时按插入顺序丢最旧的条目。 */
export function trimCache(map, cap) {
	const limit = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : MERMAID_CACHE_CAP;
	if (!map || typeof map.keys !== "function") return map;
	while (map.size > limit) {
		const oldest = map.keys().next();
		if (oldest.done) break;
		map.delete(oldest.value);
	}
	return map;
}

/** HTML 空元素：SVG 文件是 XML，必须写成自闭合，否则外部打开会报 tag mismatch。 */
export const SVG_VOID_TAGS = "area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr";

/** XML 只认 lt/gt/amp/quot/apos；mermaid 的 foreignObject 里常出现 &nbsp; 等 HTML 实体。 */
const SVG_ENTITY_MAP = {
	nbsp: "&#160;",
	hellip: "&#8230;",
	mdash: "&#8212;",
	ndash: "&#8211;",
	lsquo: "&#8216;",
	rsquo: "&#8217;",
	ldquo: "&#8220;",
	rdquo: "&#8221;",
};

/**
 * 让 mermaid 输出的 SVG 变成合法 XML：裸空元素补自闭合、HTML 实体转数字实体、裸 & 转义。
 * @param {string} svg
 * @returns {string}
 */
export function repairSvgMarkup(svg) {
	const text = typeof svg === "string" ? svg : svg === null || svg === undefined ? "" : String(svg);
	const pattern = new RegExp("<(" + SVG_VOID_TAGS + ")((?:\\s[^<>]*?)?)\\s*/?>", "gi");
	return text
		.replace(pattern, (match, tag, attrs) => `<${tag}${attrs ? attrs.replace(/\s+$/, "") : ""}/>`)
		.replace(/&(nbsp|hellip|mdash|ndash|lsquo|rsquo|ldquo|rdquo);/gi, (match, name) => SVG_ENTITY_MAP[String(name).toLowerCase()])
		.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
}

/**
 * 清洗 mermaid 产出的 SVG：去掉脚本与事件属性，补齐命名空间。
 * mermaid 自身在 securityLevel:"strict" 下已做消毒，这里是纵深防御。
 */
export function sanitizeSvg(svg) {
	const text = typeof svg === "string" ? svg : "";
	if (text.trim() === "") return "";
	const cleaned = text
		.replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
		.replace(/<script\b[^>]*\/?>/gi, "")
		.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
		.replace(/(href|xlink:href)\s*=\s*("javascript:[^"]*"|'javascript:[^']*')/gi, "");
	const namespaced = /^<svg\b/i.test(cleaned) && !/\sxmlns\s*=/i.test(cleaned.slice(0, cleaned.indexOf(">") + 1))
		? cleaned.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
		: cleaned;
	return repairSvgMarkup(namespaced);
}

/** 下载文件名：mermaid-YYYYMMDD-HHmmss.svg（本地时间）。 */
export function svgFileName(now) {
	const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
	const pad = (value, width = 2) => String(value).padStart(width, "0");
	const ymd = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
	const hms = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	return `mermaid-${ymd}-${hms}.svg`;
}

/** 错误信息抽取：用于工具条/提示的 title，限长避免撑爆布局。 */
export function messageOf(error) {
	if (error === null || error === undefined) return "";
	const raw = typeof error === "string" ? error : typeof error.message === "string" ? error.message : String(error);
	const text = raw.trim().replace(/\s+/g, " ");
	return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}
