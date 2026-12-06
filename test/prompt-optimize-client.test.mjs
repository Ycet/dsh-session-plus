// dsh-session-plus — 功能 9「优化提示词」的客户端与镜像一致性测试（node:test）
//
// ModuleLoader 的 bundle 不支持包内 import，所以 lib/client.js 里必须内联一份
// lib/prompt-optimize.js 的镜像。这里用「差分测试」守护两边不会漂移：同一批输入分别
// 喂给两边的实现，输出必须逐字相等；再静态核对替换通道与插槽契约没被改坏。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as pure from "../lib/prompt-optimize.js";

const CLIENT_PATH = fileURLToPath(new URL("../lib/client.js", import.meta.url));

/** 最小 localStorage 替身。 */
function fakeStorage(initial = {}) {
	const map = new Map(Object.entries(initial));
	return {
		map,
		getItem: (key) => (map.has(key) ? map.get(key) : null),
		setItem: (key, value) => { map.set(key, String(value)); },
		removeItem: (key) => { map.delete(key); },
	};
}

/** 在最小 stub 环境里加载 bundle，返回 __internals 里的镜像实现。 */
function loadMirror() {
	const source = readFileSync(CLIENT_PATH, "utf8");
	let definition = null;
	const windowStub = {
		__ModuleLoader__: { load: (def) => { definition = def; } },
		localStorage: fakeStorage(),
	};
	const documentStub = {
		createElement: () => ({ dataset: {}, textContent: "", remove() {} }),
		head: { appendChild() {} },
	};
	new Function("window", "document", source)(windowStub, documentStub);
	assert.notEqual(definition, null, "lib/client.js 必须通过 __ModuleLoader__.load 注册自身");
	const reactStub = new Proxy({}, { get: () => () => null });
	const mod = definition.factory((name) => (name === "react" ? reactStub : {}));
	assert.equal(typeof mod.__internals, "object", "bundle 必须暴露 __internals 接缝供离线测试");
	return mod.__internals;
}

/** 把常量里的实现包成同一签名，便于逐条对拍。 */
const internals = await (async () => loadMirror())();

// ── 常量对齐 ───────────────────────────────────────────────────────────────

test("镜像：路由与预算常量与 lib/prompt-optimize.js 完全一致", () => {
	assert.equal(internals.OPTIMIZE_ROUTE, pure.OPTIMIZE_ROUTE);
	assert.equal(internals.OPTIMIZE_MAX_TEXT_LENGTH, pure.OPTIMIZE_MAX_TEXT_LENGTH);
	assert.equal(internals.OPTIMIZE_CLIENT_TIMEOUT_MS, pure.OPTIMIZE_CLIENT_TIMEOUT_MS);
	assert.equal(internals.OPTIMIZE_NOTICE_MS, pure.OPTIMIZE_NOTICE_MS);
	assert.equal(internals.OPTIMIZE_MIN_MAX_TOKENS, pure.OPTIMIZE_MIN_MAX_TOKENS);
	assert.equal(internals.OPTIMIZE_MAX_MAX_TOKENS, pure.OPTIMIZE_MAX_MAX_TOKENS);
});

test("镜像：按钮席位 id / order 与客户端注册保持一致", () => {
	assert.equal(internals.OPTIMIZE_BUTTON_ID, "prompt-optimize");
	assert.equal(internals.OPTIMIZE_BUTTON_ORDER, 60);
	// 排在同一席位里的滑条（order 40）之后，确保按钮贴在发送区一侧。
	assert.ok(internals.OPTIMIZE_BUTTON_ORDER > 40);
});

// ── 差分：系统提示词 ───────────────────────────────────────────────────────

test("差分：系统提示词逐字相同", () => {
	assert.equal(internals.buildOptimizeSystemPrompt(), pure.buildOptimizeSystemPrompt());
});

test("差分：系统提示词包含 EARS 骨架 / 具体化 / 输出纯净三类硬约束", () => {
	const system = internals.buildOptimizeSystemPrompt();
	for (const fragment of [
		"要求：",
		"当<触发>时，应<响应>",
		"把模糊量换成数字或闭区间",
		"不得出现任何未定表述",
		"以我确认为准",
		"只输出优化稿本身",
	]) {
		assert.ok(system.includes(fragment), `系统提示词必须包含「${fragment}」`);
	}
	assert.ok(!system.includes("不编造草稿里没有的事实"), "旧「不编造」学派措辞必须移除");
	assert.ok(!system.includes("[待补充：……]"), "旧占位符措辞必须移除");
});

test("差分：禁用表述清单两边逐项一致", () => {
	assert.deepEqual(internals.OPTIMIZE_FORBIDDEN_PHRASES, pure.OPTIMIZE_FORBIDDEN_PHRASES);
	assert.equal(internals.OPTIMIZE_FORBIDDEN_PHRASES.length, 11);
});

// ── 差分：token 预算 ───────────────────────────────────────────────────────

test("差分：maxTokens 预算在两边的夹取行为一致", () => {
	const lengths = [0, 1, 17, 1000, 2000, 4000, 8000, 20000, 100000, Number.NaN, -1, 3.7];
	for (const length of lengths) {
		assert.equal(
			internals.computeOptimizeMaxTokens(length),
			pure.computeOptimizeMaxTokens(length),
			`长度 ${length} 的预算必须一致`
		);
	}
});

// ── 差分：归一化 ───────────────────────────────────────────────────────────

const NORMALIZE_FIXTURES = [
	"",
	"   ",
	"原样保留",
	"\n\n  前后空白  \n\n",
	"```\n围栏包裹\n```",
	"```markdown\n围栏带语言标记\n```",
	"优化后的提示词：这是正文",
	"优化结果: 这是正文",
	"改写后的内容：这是正文",
	"Optimized prompt: body text",
	"已优化：不是标签，应原样保留",
	"优化后的提示词：",
	"\r\n换行归一化\r\n",
];

test("差分：归一化对同一批输入输出逐字相同", () => {
	for (const input of NORMALIZE_FIXTURES) {
		assert.equal(internals.normalizeOptimizeText(input), pure.normalizeOptimizeText(input), `输入 ${JSON.stringify(input)} 必须一致`);
	}
});

test("差分：归一化幂等，且非字符串输入退化为空串", () => {
	for (const input of NORMALIZE_FIXTURES) {
		const once = internals.normalizeOptimizeText(input);
		assert.equal(internals.normalizeOptimizeText(once), once);
	}
	for (const input of [null, undefined, 42, {}, []]) {
		assert.equal(internals.normalizeOptimizeText(input), pure.normalizeOptimizeText(input));
		assert.equal(internals.normalizeOptimizeText(input), "");
	}
});

// ── 差分：结果分类 ─────────────────────────────────────────────────────────

test("差分：结果分类（空 / 相同 / 可替换）两边一致", () => {
	const cases = [
		["原文", "原文", "same"],
		["原文", "  原文  ", "same"],
		["原文", "", "empty"],
		["原文", "   ", "empty"],
		["原文", "改写后的原文", "ok"],
		["", "新内容", "ok"],
		["  ", "  ", "empty"],
	];
	for (const [original, optimized, expected] of cases) {
		assert.equal(internals.classifyOptimizeResult(original, optimized), expected, `${JSON.stringify([original, optimized])} 应判为 ${expected}`);
		assert.equal(internals.classifyOptimizeResult(original, optimized), pure.classifyOptimizeResult(original, optimized));
	}
});

// ── 差分：模型路由 ─────────────────────────────────────────────────────────

test("差分：模型路由解析两边一致，且拒绝缺字段的快照", () => {
	const cases = [
		null,
		undefined,
		"deepseek-chat",
		{},
		{ provider: "p" },
		{ model: "m" },
		{ provider: "", model: "m" },
		{ provider: "deepseek", model: "deepseek-chat" },
		{ provider: "openai", model: "gpt-5", reasoningEffort: "high" },
		{ provider: "openai", model: "gpt-5", reasoningEffort: "" },
	];
	for (const input of cases) {
		assert.deepEqual(internals.resolveOptimizeModelRoute(input), pure.resolveOptimizeModelRoute(input), `快照 ${JSON.stringify(input)} 必须一致`);
	}
	// 思考等级只在非空字符串时才随请求下发，空串视为「跟随模型默认」。
	assert.deepEqual(internals.resolveOptimizeModelRoute({ provider: "p", model: "m", reasoningEffort: "" }), { provider: "p", model: "m" });
	assert.deepEqual(internals.resolveOptimizeModelRoute({ provider: "p", model: "m", reasoningEffort: "low" }), { provider: "p", model: "m", reasoningEffort: "low" });
});

// ── 差分：思考等级选择 ─────────────────────────────────────────────────────

test("差分：思考等级选择两边一致（off 优先 → 最低档 → 不传）", () => {
	const cases = [
		[{ id: "off" }, { id: "low" }, { id: "max" }],
		[{ id: "minimal" }, { id: "high" }],
		[{ id: "low" }, { id: "high" }],
		["off", "high"],
		[{ name: "缺 id" }],
		[],
		undefined,
		null,
		"off",
	];
	for (const input of cases) {
		assert.equal(internals.resolveOptimizeEffort(input), pure.resolveOptimizeEffort(input), `efforts ${JSON.stringify(input)} 必须一致`);
	}
	assert.equal(internals.resolveOptimizeEffort([{ id: "off" }, { id: "max" }]), "off");
	assert.equal(internals.resolveOptimizeEffort([{ id: "minimal" }, { id: "max" }]), "minimal");
	// 请求体不再携带会话思考等级：思考档位由宿主按模型能力决定。
	assert.equal(internals.resolveOptimizeEffort(undefined), undefined);
});

// ── 差分：失败码映射 ───────────────────────────────────────────────────────

test("差分：失败码到文案 key 的映射两边一致", () => {
	for (const code of ["forbidden", "llm-unavailable", "timeout", "too-large", "empty-text", "llm-error", "something-else", "", undefined]) {
		assert.equal(internals.optimizeErrorKey(code), pure.optimizeErrorKey(code), `code ${String(code)} 必须一致`);
	}
});

// ── 差分：detect 长度测量 ──────────────────────────────────────────────────

/** 造一个与官方 projection 同构的假 DOM 节点。 */
function el(tagName, children = [], attributes = {}) {
	const node = {
		nodeType: 1,
		tagName,
		childNodes: children,
		hasAttribute: (name) => Object.hasOwn(attributes, name),
		getAttribute: (name) => (Object.hasOwn(attributes, name) ? attributes[name] : null),
		querySelector: () => null,
	};
	node.textContent = children.map((child) => (typeof child.textContent === "string" ? child.textContent : "")).join("");
	return node;
}

function text(value) {
	return { nodeType: 3, nodeValue: value, textContent: value };
}

test("差分：detect 长度（纯文本 / 多段 / chip / quote / BR）两边一致", () => {
	const fixtures = [
		el("p", []),
		el("p", [text("普通一段话")]),
		el("p", [text("第一段"), el("br")]),
		[el("p", [text("第一段")]), el("p", [text("第二段")])],
		el("p", [text("看这个 "), el("span", [], { "data-composer-chip": "" }), text(" 说完")]),
		el("p", [el("span", [], { "data-composer-quote": "" }), text("引用之后")]),
		el("p", [text("包围 "), el("strong", [text("粗体")]), text(" 结束")]),
	];
	for (const [index, fixture] of fixtures.entries()) {
		const root = Array.isArray(fixture) ? { nodeType: 1, childNodes: fixture } : { nodeType: 1, childNodes: [fixture] };
		assert.equal(internals.detectLengthFromComposer(root), pure.detectLengthFromComposer(root), `第 ${index} 组 detect 长度必须一致`);
	}
});

test("差分：detect 长度在 tagName 小写的元素上也计 BR", () => {
	// 浏览器里 element.tagName 恒为大写，但假 DOM / 特殊环境可能给小写，两边都要兼容。
	const root = { nodeType: 1, childNodes: [el("p", [text("a"), el("br")])] };
	assert.equal(internals.detectLengthFromComposer(root), pure.detectLengthFromComposer(root));
	assert.equal(internals.detectLengthFromComposer(root), 2);
});

test("差分：不可测量的根一律返回 null", () => {
	for (const input of [null, undefined, 0, "x"]) {
		assert.equal(internals.detectLengthFromComposer(input), pure.detectLengthFromComposer(input));
		assert.equal(internals.detectLengthFromComposer(input), null);
	}
});

test("差分：斜杠命令切分两边一致（命令保留、正文单独优化）", () => {
	for (const input of [
		"",
		"帮我优化这段话",
		"/plan 帮我优化这段话",
		"  /compact  继续之前的工作",
		"/plan",
		"// 不是命令",
		"看一下 /usr/local/bin 里的文件",
		null,
		undefined,
		42,
	]) {
		assert.deepEqual(internals.splitCommandPrefix(input), pure.splitCommandPrefix(input), `输入 ${String(input)} 必须一致`);
	}
});

test("差分：clipboard 偏移 → detect 偏移两边一致（含 chip）", () => {
	const chip = el("span", [text("被引用的一长串内容")], { "data-composer-chip": "" });
	const fixtures = [
		{ nodeType: 1, childNodes: [el("p", [text("abcde")])] },
		{ nodeType: 1, childNodes: [el("p", [text("看 "), chip, text(" 之后")])] },
		{ nodeType: 1, childNodes: [el("p", [text("第一段")]), el("p", [text("第二段")])] },
	];
	for (const root of fixtures) {
		for (let offset = 0; offset <= 12; offset += 1) {
			assert.equal(
				internals.detectOffsetFromComposer(root, offset),
				pure.detectOffsetFromComposer(root, offset),
				`偏移 ${offset} 必须一致`,
			);
		}
	}
	for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
		assert.equal(internals.detectOffsetFromComposer({ nodeType: 1, childNodes: [] }, bad), null);
	}
	assert.equal(internals.detectOffsetFromComposer(null, 0), null);
});

// ── 静态契约：替换通道与插槽 ───────────────────────────────────────────────

test("静态：替换必须走 inputActions.insertText（保证一次 Ctrl/⌘+Z 精确回退）", () => {
	const source = readFileSync(CLIENT_PATH, "utf8");
	// setDraft 走 history-merge 合并历史，撤销会吞掉用户此前的输入，绝不能用于替换。
	assert.ok(source.includes("actions.insertText("), "替换通道必须调用 inputActions.insertText");
	assert.equal(/applyOptimizedText[\s\S]*?\.setDraft\(/.test(source), false, "替换流程不得出现 setDraft");
	assert.ok(source.includes("captureInsertion()"), "替换前必须取最新的 draftRev");
	// 可取消：加载中再点一次触发 abort，且按取消收起（不弹错误提示）
	assert.ok(source.includes("cancelRef.current = true"), "加载中二次点击必须置取消标记");
	assert.ok(source.includes("aria-busy"), "加载态必须通过 aria-busy 暴露给辅助技术");
	// 斜杠命令在代码层切分：只替换命令之后的正文，命令 chip 原样保留
	assert.ok(source.includes("splitCommandPrefix("), "替换前必须切分斜杠命令");
});

test("静态：提示统一走右下角 toast（同 dsh-awesome-hud），行内提示条彻底移除", () => {
	const source = readFileSync(CLIENT_PATH, "utf8");
	// 用户反馈「报错提示在输入框下方，要改成 awesome-hud 同款 toast」。
	assert.ok(source.includes("function showOptimizeToast("), "必须通过 showOptimizeToast 发提示");
	assert.ok(source.includes("OPTIMIZE_TOAST_ATTR"), "toast 容器必须有定位标记");
	assert.ok(source.includes(".sp-opt-toasts"), "必须有右下角堆叠容器样式");
	assert.ok(source.includes(".sp-opt-toast"), "必须有单条 toast 样式");
	assert.ok(source.includes('data-kind'), "toast 必须带语义标记用于着色");
	assert.equal(source.includes("sp-opt-tip"), false, "行内提示条必须彻底移除");
	assert.equal(source.includes("measureOptimizeTip"), false, "行内提示的定位函数必须彻底移除");
	// 失败/超时按 error 语义、首次成功按 success 语义
	assert.ok(source.includes('tone === "ok" ? "success" : "error"'), "必须按语义映射 toast 类型");
});

test("静态：按钮注册在 conversation.input.right 席位，order 60", () => {
	const source = readFileSync(CLIENT_PATH, "utf8");
	assert.ok(source.includes('scope.slots.inject("conversation.input.right"'), "必须注册到输入框右侧席位");
	assert.ok(source.includes("id: OPTIMIZE_BUTTON_ID"), "注册必须使用 OPTIMIZE_BUTTON_ID");
	assert.ok(source.includes("order: OPTIMIZE_BUTTON_ORDER"), "注册必须使用 OPTIMIZE_BUTTON_ORDER");
});

test("静态：宿主请求走相对路径，不硬编码端口", () => {
	const source = readFileSync(CLIENT_PATH, "utf8");
	assert.ok(source.includes("fetch(OPTIMIZE_ROUTE"), "必须用相对路径 fetch 宿主路由");
	assert.equal(/fetch\("https?:\/\//.test(source), false, "不得硬编码宿主地址");
});

test("静态：功能开关默认存在，且关闭时不渲染按钮", () => {
	const source = readFileSync(CLIENT_PATH, "utf8");
	assert.ok(internals.FEATURE_IDS.includes("prompt-optimize"), "FEATURE_IDS 必须包含 prompt-optimize");
	assert.ok(source.includes("if (!featureEnabled) return null;"), "开关关闭时必须不渲染任何东西");
	// 所有 hook 必须在提前 return 之前执行完毕，否则会触发 React 的 hook 顺序错误。
	const start = source.indexOf("function PromptOptimizeButton(");
	const end = source.indexOf('const inject = ["slots", "locale"];', start);
	assert.ok(start > 0 && end > start, "必须能定位到按钮组件本体");
	const component = source.slice(start, end);
	const eager = component.indexOf("if (!featureEnabled) return null;");
	assert.ok(eager > 0, "组件里必须有开关关闭时的提前 return");
	for (const hook of ["react.useState(", "react.useRef(", "react.useEffect(", "react.useSyncExternalStore(", "react.useCallback(", "react.useMemo("]) {
		const at = component.indexOf(hook);
		assert.ok(at > 0 && at < eager, `hook ${hook} 必须在提前 return 之前调用`);
	}
});
