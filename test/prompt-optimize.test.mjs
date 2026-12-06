// dsh-session-plus — 提示词优化纯逻辑单测（node --test）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	OPTIMIZE_MAX_MAX_TOKENS,
	OPTIMIZE_CLIENT_TIMEOUT_MS,
	OPTIMIZE_HOST_TIMEOUT_MS,
	OPTIMIZE_IDLE_TIMEOUT_MS,
	OPTIMIZE_FORBIDDEN_PHRASES,
	OPTIMIZE_MAX_TEXT_LENGTH,
	OPTIMIZE_MIN_MAX_TOKENS,
	OPTIMIZE_NOTICE_MS,
	OPTIMIZE_ROUTE,
	buildOptimizeSystemPrompt,
	classifyOptimizeResult,
	computeOptimizeMaxTokens,
	detectLengthFromComposer,
	detectOffsetFromComposer,
	normalizeOptimizeText,
	optimizeErrorKey,
	resolveOptimizeEffort,
	resolveOptimizeModelRoute,
	splitCommandPrefix,
} from "../lib/prompt-optimize.js";

// ── 常量 ────────────────────────────────────────────────────────────────────

test("路由与上限常量保持稳定（浏览器半区内联同一套值）", () => {
	assert.equal(OPTIMIZE_ROUTE, "/session-plus/api/prompt-optimize");
	assert.equal(OPTIMIZE_MAX_TEXT_LENGTH, 400000);
	assert.equal(OPTIMIZE_MIN_MAX_TOKENS, 8192);
	assert.equal(OPTIMIZE_MAX_MAX_TOKENS, 32000);
});

// ── 系统提示词 ───────────────────────────────────────────────────────────────

test("系统提示词采用 EARS 规格化骨架（九个部分齐全）", () => {
	const prompt = buildOptimizeSystemPrompt();
	assert.equal(typeof prompt, "string");
	for (const section of [
		"一、输出骨架",
		"二、EARS 句式",
		"三、具体化规则",
		"四、任务类型自适应",
		"五、保留原稿",
		"六、不越界",
		"七、输出纯净",
	]) {
		assert.ok(prompt.includes(section), `缺少小节：${section}`);
	}
	// 骨架：第一句祈使任务句 + 单独一行的「要求：」+「- 维度：值」条目
	assert.ok(prompt.includes("要求："), "必须规定「要求：」引导条目");
	assert.match(prompt, /第一句必须是祈使句/);
	assert.match(prompt, /- <维度>：<具体要求>/);
	assert.match(prompt, /条目 4–10 条/);
	// 优先级从「保真 > 补全 > 简洁」改成「精确 > 完整 > 简洁」
	assert.match(prompt, /精确 > 完整 > 简洁/);
	// 模糊内容直接确定化，不留占位符
	assert.match(prompt, /把模糊量换成数字或闭区间/);
	assert.match(prompt, /不得出现任何未定表述/);
	assert.match(prompt, /以我确认为准/);
	assert.ok(!prompt.includes("[待补充：……]"), "新版提示词不得再教模型写占位符");
	assert.ok(!prompt.includes("如无特别说明，默认"), "新版提示词不得再教模型写默认值措辞");
	assert.ok(!prompt.includes("语义保真 > 完善补全"), "旧优先级必须彻底移除");
	// 示例演示「请……，要求：」+ EARS 条目混排
	assert.ok(prompt.includes("- 功能：当用户提交一笔收支时，应写入记录"), "示例里要有 EARS 事件驱动条目");
	assert.ok(prompt.includes("- 结构：顶部本月收支概览 → 中部记一笔表单"), "示例里要有箭头结构");
});

test("系统提示词的禁用表述清单与 OPTIMIZE_FORBIDDEN_PHRASES 一致", () => {
	const prompt = buildOptimizeSystemPrompt();
	assert.equal(OPTIMIZE_FORBIDDEN_PHRASES.length, 11);
	for (const phrase of OPTIMIZE_FORBIDDEN_PHRASES) {
		assert.ok(prompt.includes(phrase), `提示词必须列出禁用表述「${phrase}」`);
	}
	assert.ok(
		prompt.includes(OPTIMIZE_FORBIDDEN_PHRASES.join("、")),
		"提示词里的禁用清单必须由同一份数组拼出"
	);
});

test("系统提示词是稳定字符串（同一次调用两次结果一致）", () => {
	assert.equal(buildOptimizeSystemPrompt(), buildOptimizeSystemPrompt());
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
	return { nodeType: 3, nodeValue: value, textContent: value };
}

function element(tagName, children = [], attributes = {}) {
	const node = { nodeType: 1, tagName, childNodes: children };
	// chip / quote 在 clipboard 投影里按 textContent 长度计，假 DOM 也要给出同样形状。
	node.textContent = children.map((child) => (typeof child.textContent === "string" ? child.textContent : "")).join("");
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

// ── 超时与 toast 时长 ───────────────────────────────────────────────────────

test("超时常量：空闲 120s + 总上限 300s，客户端留出 10s 余量等宿主先回", () => {
	// 早期是「墙钟 55s」，Max 思考等级下模型还在思考就被砍，界面显示「优化超时」。
	// 现在只要还有流事件就一直等（空闲超时），另有总上限兜底。
	// 用户反馈「等待时间再加长」后：空闲 60s → 120s、总上限 180s → 300s、客户端 190s → 310s。
	assert.equal(OPTIMIZE_IDLE_TIMEOUT_MS, 120000);
	assert.equal(OPTIMIZE_HOST_TIMEOUT_MS, 300000);
	assert.equal(OPTIMIZE_CLIENT_TIMEOUT_MS, 310000);
	assert.ok(OPTIMIZE_IDLE_TIMEOUT_MS < OPTIMIZE_HOST_TIMEOUT_MS);
	assert.ok(OPTIMIZE_CLIENT_TIMEOUT_MS > OPTIMIZE_HOST_TIMEOUT_MS);
	assert.equal(OPTIMIZE_NOTICE_MS, 4000);
});

// ── 思考等级选择 ────────────────────────────────────────────────────────────

test("思考等级：优先 off，其次最低档，无元数据时不传", () => {
	assert.equal(resolveOptimizeEffort([{ id: "off", name: "关闭" }, { id: "low" }, { id: "max" }]), "off");
	// 官方文档保证 efforts 从低到高排序，取第一项即最低档
	assert.equal(resolveOptimizeEffort([{ id: "minimal" }, { id: "low" }, { id: "high" }]), "minimal");
	assert.equal(resolveOptimizeEffort(["off", "high"]), "off");
	// 没有推理元数据 / 空数组 / 非数组 → 不传，交给适配器默认
	assert.equal(resolveOptimizeEffort(undefined), undefined);
	assert.equal(resolveOptimizeEffort([]), undefined);
	assert.equal(resolveOptimizeEffort("off"), undefined);
	assert.equal(resolveOptimizeEffort([{ name: "无 id" }, null, 42]), undefined);
});

// ── 斜杠命令切分 ────────────────────────────────────────────────────────────

test("斜杠命令切分：命令与正文分离，前缀原样保留（含尾随空白）", () => {
	assert.deepEqual(splitCommandPrefix("/plan 帮我优化这段"), { prefix: "/plan ", body: "帮我优化这段" });
	assert.deepEqual(splitCommandPrefix("  /compact  继续"), { prefix: "  /compact  ", body: "继续" });
	assert.deepEqual(splitCommandPrefix("/plan"), { prefix: "/plan", body: "" });
});

test("斜杠命令切分：普通文本整体是正文，不误判路径", () => {
	assert.deepEqual(splitCommandPrefix("帮我看看 /usr/local/bin 下的脚本"), {
		prefix: "",
		body: "帮我看看 /usr/local/bin 下的脚本",
	});
	assert.deepEqual(splitCommandPrefix("// 这不是命令"), { prefix: "", body: "// 这不是命令" });
	assert.deepEqual(splitCommandPrefix(""), { prefix: "", body: "" });
	assert.deepEqual(splitCommandPrefix(null), { prefix: "", body: "" });
});

// ── clipboard 偏移 → detect 偏移 ────────────────────────────────────────────

test("detect 偏移：纯文本时与 clipboard 偏移 1:1 相等", () => {
	const tree = root([element("p", [text("abcde")])]);
	assert.equal(detectOffsetFromComposer(tree, 0), 0);
	assert.equal(detectOffsetFromComposer(tree, 3), 3);
	assert.equal(detectOffsetFromComposer(tree, 5), 5);
});

test("detect 偏移：chip 内部的 clipboard 偏移退回 chip 起点（chip 只占 1）", () => {
	const chip = element("span", [text("长文本")], { "data-composer-chip": true });
	const tree = root([element("p", [text("看 "), chip, text(" 后续")])]);
	// "看 " 占 clipboard 2 / detect 2；chip 占 clipboard 3 / detect 1
	assert.equal(detectOffsetFromComposer(tree, 2), 2);
	assert.equal(detectOffsetFromComposer(tree, 3), 2);
	assert.equal(detectOffsetFromComposer(tree, 5), 3);
	assert.equal(detectOffsetFromComposer(tree, 2 + 3 + 3), 2 + 1 + 3);
});

test("detect 偏移：多 block 的换行 gap 计入，非法输入返回 null", () => {
	const tree = root([element("p", [text("ab")]), element("p", [text("cd")])]);
	assert.equal(detectOffsetFromComposer(tree, 2), 2);
	assert.equal(detectOffsetFromComposer(tree, 3), 3);
	assert.equal(detectOffsetFromComposer(tree, 4), 4);
	assert.equal(detectOffsetFromComposer(null, 1), null);
	assert.equal(detectOffsetFromComposer(tree, -1), null);
	assert.equal(detectOffsetFromComposer(tree, Number.NaN), null);
});
