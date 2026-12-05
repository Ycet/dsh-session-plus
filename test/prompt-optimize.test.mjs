// dsh-session-plus — 提示词优化纯逻辑单测（node --test）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	OPTIMIZE_MAX_MAX_TOKENS,
	OPTIMIZE_MAX_TEXT_LENGTH,
	OPTIMIZE_MIN_MAX_TOKENS,
	OPTIMIZE_ROUTE,
	buildOptimizeSystemPrompt,
	classifyOptimizeResult,
	computeOptimizeMaxTokens,
	detectLengthFromComposer,
	normalizeOptimizeText,
	optimizeErrorKey,
	resolveOptimizeModelRoute,
} from "../lib/prompt-optimize.js";

// ── 常量 ────────────────────────────────────────────────────────────────────

test("路由与上限常量保持稳定（浏览器半区内联同一套值）", () => {
	assert.equal(OPTIMIZE_ROUTE, "/session-plus/api/prompt-optimize");
	assert.equal(OPTIMIZE_MAX_TEXT_LENGTH, 400000);
	assert.equal(OPTIMIZE_MIN_MAX_TOKENS, 8192);
	assert.equal(OPTIMIZE_MAX_MAX_TOKENS, 32000);
});

// ── 系统提示词 ───────────────────────────────────────────────────────────────

test("系统提示词覆盖七条硬性规则且非空", () => {
	const prompt = buildOptimizeSystemPrompt();
	assert.equal(typeof prompt, "string");
	const lines = prompt.split("\n").filter((line) => /^\d\./.test(line));
	assert.equal(lines.length, 7, "必须正好 7 条编号规则");
	// 只改表达的边界：语言不变 + 不增信息 + 只输出正文
	assert.match(prompt, /语言不变/);
	assert.match(prompt, /不新增草稿里没有的事实/);
	assert.match(prompt, /只输出改写后的提示词正文本身/);
});

test("系统提示词是稳定字符串（同一次调用两次结果一致）", () => {
	assert.equal(buildOptimizeSystemPrompt(), buildOptimizeSystemPrompt());
});

// ── 输出预算 ─────────────────────────────────────────────────────────────────

test("输出预算随原文长度增长并被夹取在 [8192, 32000]", () => {
	assert.equal(computeOptimizeMaxTokens(0), OPTIMIZE_MIN_MAX_TOKENS);
	assert.equal(computeOptimizeMaxTokens(1), OPTIMIZE_MIN_MAX_TOKENS);
	assert.equal(computeOptimizeMaxTokens(4000), 4096 + 6000);
	assert.equal(computeOptimizeMaxTokens(100000), OPTIMIZE_MAX_MAX_TOKENS);
	// 非法输入回退到下限
	assert.equal(computeOptimizeMaxTokens(Number.NaN), OPTIMIZE_MIN_MAX_TOKENS);
	assert.equal(computeOptimizeMaxTokens(-5), OPTIMIZE_MIN_MAX_TOKENS);
	assert.equal(computeOptimizeMaxTokens(undefined), OPTIMIZE_MIN_MAX_TOKENS);
	// 结果总是整数
	assert.equal(Number.isInteger(computeOptimizeMaxTokens(3339)), true);
});

// ── 输出归一化 ───────────────────────────────────────────────────────────────

test("归一化：剥掉整体代码围栏与开头标签", () => {
	assert.equal(normalizeOptimizeText("```\n帮我改这个函数\n```"), "帮我改这个函数");
	assert.equal(normalizeOptimizeText("优化后的提示词：帮我改这个函数"), "帮我改这个函数");
	assert.equal(normalizeOptimizeText("优化后的提示词:\n帮我改这个函数"), "帮我改这个函数");
	assert.equal(normalizeOptimizeText("Optimized prompt: refactor the parser"), "refactor the parser");
	assert.equal(normalizeOptimizeText("```ts\n重构这个解析器\n```"), "重构这个解析器");
});

test("归一化：换行统一、首尾空白裁掉、幂等", () => {
	assert.equal(normalizeOptimizeText("  第一行\r\n第二行  "), "第一行\n第二行");
	const once = normalizeOptimizeText("```\n优化后的提示词：正文\n```");
	assert.equal(once, "正文");
	assert.equal(normalizeOptimizeText(once), once);
});

test("归一化：非字符串与空白输入产出空串", () => {
	assert.equal(normalizeOptimizeText(null), "");
	assert.equal(normalizeOptimizeText(undefined), "");
	assert.equal(normalizeOptimizeText(42), "");
	assert.equal(normalizeOptimizeText("   \n\t "), "");
	assert.equal(normalizeOptimizeText("```\n\n```"), "");
});

test("归一化：只有标签而没有正文时保留原样，避免删内容", () => {
	assert.equal(normalizeOptimizeText("优化后的提示词："), "优化后的提示词：");
});

// ── 结果分类 ─────────────────────────────────────────────────────────────────

test("结果分类：空 / 无变化 / 可替换", () => {
	assert.equal(classifyOptimizeResult("原文", ""), "empty");
	assert.equal(classifyOptimizeResult("原文", "   "), "empty");
	assert.equal(classifyOptimizeResult("原文", undefined), "empty");
	assert.equal(classifyOptimizeResult("  原文 ", "原文"), "same");
	assert.equal(classifyOptimizeResult("原文", "改写后的原文"), "ok");
	assert.equal(classifyOptimizeResult("", "新增内容"), "ok");
});

// ── 模型路由 ─────────────────────────────────────────────────────────────────

test("模型路由：取 current 的 provider/model 与可选思考等级", () => {
	assert.deepEqual(resolveOptimizeModelRoute({ provider: "deepseek", model: "deepseek-chat" }), {
		provider: "deepseek",
		model: "deepseek-chat",
	});
	assert.deepEqual(resolveOptimizeModelRoute({ provider: "p", model: "m", reasoningEffort: "max" }), {
		provider: "p",
		model: "m",
		reasoningEffort: "max",
	});
	assert.deepEqual(resolveOptimizeModelRoute({ provider: "p", model: "m", reasoningEffort: "" }), {
		provider: "p",
		model: "m",
	});
});

test("模型路由：快照不完整时返回 null（按钮据此置灰）", () => {
	assert.equal(resolveOptimizeModelRoute(null), null);
	assert.equal(resolveOptimizeModelRoute(undefined), null);
	assert.equal(resolveOptimizeModelRoute({}), null);
	assert.equal(resolveOptimizeModelRoute({ provider: "p" }), null);
	assert.equal(resolveOptimizeModelRoute({ model: "m" }), null);
	assert.equal(resolveOptimizeModelRoute({ provider: "", model: "m" }), null);
});

// ── 失败码映射 ───────────────────────────────────────────────────────────────

test("失败码映射到 i18n key，未知码回退通用失败", () => {
	assert.equal(optimizeErrorKey("forbidden"), "optimizeForbidden");
	assert.equal(optimizeErrorKey("llm-unavailable"), "optimizeUnavailable");
	assert.equal(optimizeErrorKey("timeout"), "optimizeTimeout");
	assert.equal(optimizeErrorKey("too-large"), "optimizeTooLarge");
	assert.equal(optimizeErrorKey("empty-text"), "optimizeNoChange");
	assert.equal(optimizeErrorKey("llm-error"), "optimizeFailed");
	assert.equal(optimizeErrorKey("whatever"), "optimizeFailed");
	assert.equal(optimizeErrorKey(undefined), "optimizeFailed");
});

// ── detect 长度反推（假 DOM）─────────────────────────────────────────────────

/** 造一个最小 DOM 节点：kind = 'text' | element */
function text(value) {
	return { nodeType: 3, nodeValue: value };
}

function element(tagName, children = [], attributes = {}) {
	const node = { nodeType: 1, tagName, childNodes: children };
	node.hasAttribute = (name) => Object.hasOwn(attributes, name);
	node.getAttribute = (name) => (Object.hasOwn(attributes, name) ? "" : null);
	return node;
}

function root(children) {
	return element("div", children);
}

test("detect 长度：纯文本按字数，单 block 不加 gap", () => {
	const tree = root([element("p", [text("hello")])]);
	assert.equal(detectLengthFromComposer(tree), 5);
});

test("detect 长度：多 block 之间各加 1 个换行字符", () => {
	const tree = root([element("p", [text("ab")]), element("p", [text("cd")]), element("p", [])]);
	assert.equal(detectLengthFromComposer(tree), 2 + 1 + 2 + 1 + 0);
});

test("detect 长度：chip 与 quote 各占 1 且不展开内部文本", () => {
	const chip = element("span", [text("很长的被引用文本")], { "data-composer-chip": true });
	const quote = element("span", [text("引用块")], { "data-composer-quote": true });
	const tree = root([element("p", [text("看这个 "), chip, text(" 和 "), quote])]);
	assert.equal(detectLengthFromComposer(tree), "看这个 ".length + 1 + " 和 ".length + 1);
});

test("detect 长度：BR 计 1，嵌套元素递归，空根为 0", () => {
	assert.equal(detectLengthFromComposer(root([element("p", [text("ab"), element("br", [])])])), 3);
	assert.equal(detectLengthFromComposer(root([element("p", [element("span", [text("xyz")])])])), 3);
	assert.equal(detectLengthFromComposer(root([])), 0);
	assert.equal(detectLengthFromComposer(root([element("p", [])])), 0);
});

test("detect 长度：root 缺失时返回 null 供调用方回退", () => {
	assert.equal(detectLengthFromComposer(null), null);
	assert.equal(detectLengthFromComposer(undefined), null);
});
