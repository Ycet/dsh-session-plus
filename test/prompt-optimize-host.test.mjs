// dsh-session-plus — 提示词优化宿主路由单测（node --test）
//
// 覆盖：模型调用参数形状、只消费 text-delta、失败码映射、
// 以及硬约束「优化请求不向当前会话追加任何事件」。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createOptimizeHandler, optimizePrompt } from "../lib/index.js";
import { OPTIMIZE_MAX_TEXT_LENGTH } from "../lib/prompt-optimize.js";

// ── 假宿主 ─────────────────────────────────────────────────────────────────

/** 造一个只记录调用的 session 服务：append 一旦被调用就记为违规。 */
function fakeSession() {
	const appended = [];
	return {
		appended,
		append(...args) {
			appended.push(args);
		},
	};
}

/** 造宿主上下文：llm 由 yield 函数决定，额外服务按需注册。 */
function fakeCtx(options = {}) {
	const session = fakeSession();
	const services = { session, ...(options.services ?? {}) };
	return {
		session,
		get(name) {
			if (name === "llm") return options.llm;
			return services[name];
		},
	};
}

/** 收集一次 llm.stream 的入参，并按脚本产出 chunk。 */
function fakeLlm(script, calls = []) {
	return {
		calls,
		async *stream(args) {
			calls.push(args);
			for (const chunk of script) yield chunk;
		},
	};
}

/** 一个正常的文本流：两段 delta + 正常结束。 */
function textStream(text) {
	const half = Math.ceil(text.length / 2);
	return [
		{ type: "text-delta", text: text.slice(0, half) },
		{ type: "text-delta", text: text.slice(half) },
		{ type: "finish", reason: { kind: "stop" } },
	];
}

// ── 成功路径 ───────────────────────────────────────────────────────────────

test("成功路径：拼接 text-delta 并回传原始文本", async () => {
	const llm = fakeLlm(textStream("优化后的内容"));
	const ctx = fakeCtx({ llm });
	const result = await optimizePrompt(ctx, { text: "原文", provider: "deepseek", model: "deepseek-chat" });
	assert.deepEqual(result, { text: "优化后的内容" });
	assert.equal(llm.calls.length, 1);
});

test("调用参数：带上当前模型、会话 id 与固定温度", async () => {
	const llm = fakeLlm(textStream("x"));
	const ctx = fakeCtx({ llm });
	await optimizePrompt(ctx, {
		text: "帮我改这个函数",
		provider: "openai",
		model: "gpt-5-codex",
		// 旧客户端可能还会带这个字段：宿主一律忽略，改由模型元数据决定。
		reasoningEffort: "high",
		sessionId: "s-1",
	});
	const args = llm.calls[0];
	assert.equal(args.provider, "openai");
	assert.equal(args.model, "gpt-5-codex");
	assert.equal(args.sessionId, "s-1");
	assert.equal(args.temperature, 0.3);
	assert.equal(typeof args.system, "string");
	assert.ok(args.system.includes("精确 > 完整 > 简洁"));
	assert.ok(args.system.includes("要求："));
	assert.deepEqual(args.messages, [{ role: "user", content: [{ type: "text", text: "帮我改这个函数" }] }]);
	// 消息必须只有一条 user，且不得把会话历史拼进去
	assert.equal(args.messages.length, 1);
});

test("调用参数：maxTokens 随原文长度增长且落在夹取区间内", async () => {
	const short = fakeLlm(textStream("x"));
	await optimizePrompt(fakeCtx({ llm: short }), { text: "短", provider: "p", model: "m" });
	assert.equal(short.calls[0].maxTokens, 8192);

	const long = fakeLlm(textStream("x"));
	await optimizePrompt(fakeCtx({ llm: long }), { text: "长".repeat(20000), provider: "p", model: "m" });
	assert.equal(long.calls[0].maxTokens, 32000);
});

test("思考等级：把模型能力压到最低档（off 优先，其次最低档）", async () => {
	// 优化是格式化元任务：同类插件 4/5 都主动降档，避免 Max 下首字节前长时间空等。
	const withOff = fakeLlm(textStream("x"));
	withOff.resolveModelInfo = async () => ({ reasoning: { efforts: [{ id: "off" }, { id: "low" }, { id: "max" }] } });
	await optimizePrompt(fakeCtx({ llm: withOff }), { text: "原文", provider: "p", model: "m" });
	assert.equal(withOff.calls[0].reasoningEffort, "off");

	const noOff = fakeLlm(textStream("x"));
	noOff.resolveModelInfo = async () => ({ reasoning: { efforts: [{ id: "minimal" }, { id: "high" }] } });
	await optimizePrompt(fakeCtx({ llm: noOff }), { text: "原文", provider: "p", model: "m" });
	assert.equal(noOff.calls[0].reasoningEffort, "minimal");
});

test("思考等级：旧运行时没有 resolveModelInfo、或解析失败时一律不传", async () => {
	const legacy = fakeLlm(textStream("x"));
	await optimizePrompt(fakeCtx({ llm: legacy }), { text: "原文", provider: "p", model: "m" });
	assert.equal(legacy.calls[0].reasoningEffort, undefined);

	const broken = fakeLlm(textStream("x"));
	broken.resolveModelInfo = async () => {
		throw new Error("模型目录不可用");
	};
	await optimizePrompt(fakeCtx({ llm: broken }), { text: "原文", provider: "p", model: "m" });
	assert.equal(broken.calls[0].reasoningEffort, undefined);

	const noReasoning = fakeLlm(textStream("x"));
	noReasoning.resolveModelInfo = async () => ({});
	await optimizePrompt(fakeCtx({ llm: noReasoning }), { text: "原文", provider: "p", model: "m" });
	assert.equal(noReasoning.calls[0].reasoningEffort, undefined);
});

test("空闲超时：思考期间持续有事件就不中止（Max 等级不再误杀）", async () => {
	// 每 25ms 才来一个思考块，总耗时约 100ms；把空闲阈值设成 60ms：
	// 只要「有流事件就重新计时」，就不会被误判成挂住（这正是墙钟时代的误杀点）。
	const slow = {
		async *stream() {
			for (let i = 0; i < 4; i += 1) {
				await new Promise((resolve) => setTimeout(resolve, 25));
				yield { type: "reasoning-delta", text: `思考 ${i}` };
			}
			yield { type: "text-delta", text: "正文" };
			yield { type: "finish", reason: { kind: "stop" } };
		},
	};
	const result = await optimizePrompt(fakeCtx({ llm: slow }), { text: "原文", provider: "p", model: "m" }, { idleTimeoutMs: 60, timeoutMs: 5000 });
	assert.deepEqual(result, { text: "正文" });
});

test("max-tokens 结束是正常产出：继续消费到流尾并返回文本", async () => {
	const llm = fakeLlm([
		{ type: "text-delta", text: "被截断的正文" },
		{ type: "finish", reason: { kind: "max-tokens" } },
	]);
	const result = await optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" });
	assert.equal(result.text, "被截断的正文");
});

test("模型返回空串也走 200（由客户端判定为「未产生变化」）", async () => {
	const llm = fakeLlm([{ type: "finish", reason: { kind: "stop" } }]);
	const result = await optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" });
	assert.equal(result.text, "");
});

// ── 硬约束：不污染会话 ─────────────────────────────────────────────────────

test("优化请求不向会话追加任何事件", async () => {
	const llm = fakeLlm(textStream("结果"));
	const ctx = fakeCtx({ llm });
	await optimizePrompt(ctx, { text: "原文", provider: "p", model: "m", sessionId: "s-1" });
	assert.deepEqual(ctx.session.appended, [], "不得调用 session.append");
});

// ── 参数与依赖校验 ─────────────────────────────────────────────────────────

test("空草稿拒绝（empty-text）", async () => {
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm: fakeLlm([]) }), { text: "   ", provider: "p", model: "m" }), {
		status: 400,
		code: "empty-text",
	});
});

test("非字符串 text 拒绝（bad-request）", async () => {
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm: fakeLlm([]) }), { text: 42, provider: "p", model: "m" }), {
		status: 400,
		code: "bad-request",
	});
});

test("超过传输上限拒绝（too-large）", async () => {
	const payload = { text: "a".repeat(OPTIMIZE_MAX_TEXT_LENGTH + 1), provider: "p", model: "m" };
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm: fakeLlm([]) }), payload), { status: 400, code: "too-large" });
});

test("缺少 provider/model 拒绝（bad-request）", async () => {
	const ctx = fakeCtx({ llm: fakeLlm([]) });
	await assert.rejects(() => optimizePrompt(ctx, { text: "原文", model: "m" }), { status: 400, code: "bad-request" });
	await assert.rejects(() => optimizePrompt(ctx, { text: "原文", provider: "p" }), { status: 400, code: "bad-request" });
});

test("模型服务不可用（llm-unavailable）", async () => {
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm: undefined }), { text: "原文", provider: "p", model: "m" }), {
		status: 503,
		code: "llm-unavailable",
	});
});

// ── 上游失败 ───────────────────────────────────────────────────────────────

test("finish.error 视为失败（llm-error）", async () => {
	const llm = fakeLlm([{ type: "finish", reason: { kind: "error", failure: { message: "provider exploded" } } }]);
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" }), {
		status: 502,
		code: "llm-error",
	});
});

test("finish.aborted 视为超时（timeout）", async () => {
	const llm = fakeLlm([{ type: "finish", reason: { kind: "aborted" } }]);
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" }), {
		status: 504,
		code: "timeout",
	});
});

test("流抛错映射为 502（llm-error）", async () => {
	const llm = {
		async *stream() {
			throw new Error("socket hang up");
		},
	};
	await assert.rejects(() => optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" }), {
		status: 502,
		code: "llm-error",
	});
});

test("无产出且超时 → 504 timeout", async () => {
	const llm = {
		async *stream(args) {
			// 一直等到宿主 abort 才结束，模拟上游挂住
			await new Promise((resolve) => {
				args.signal.addEventListener("abort", resolve, { once: true });
			});
			throw Object.assign(new Error("aborted"), { name: "AbortError" });
		},
	};
	await assert.rejects(
		() => optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" }, { timeoutMs: 10 }),
		{ status: 504, code: "timeout" }
	);
});

test("外部取消信号 → 中止上游并抛 499 canceled", async () => {
	const llm = {
		async *stream(args) {
			await new Promise((resolve) => {
				args.signal.addEventListener("abort", resolve, { once: true });
			});
			throw Object.assign(new Error("aborted"), { name: "AbortError" });
		},
	};
	const controller = new AbortController();
	const pending = optimizePrompt(fakeCtx({ llm }), { text: "原文", provider: "p", model: "m" }, { signal: controller.signal });
	setTimeout(() => controller.abort(), 5);
	await assert.rejects(() => pending, { status: 499, code: "canceled" });
});

// ── 路由层 ─────────────────────────────────────────────────────────────────

/** 造一个可写入的假请求：emitBody 控制请求体。 */
function fakeRequest({ method = "POST", host = "127.0.0.1:58403", headers = {}, body = null }) {
	const req = new EventEmitter();
	req.method = method;
	req.headers = { host, ...headers };
	req.destroy = () => {};
	req.emitBody = (raw) => {
		if (raw !== null && raw !== undefined) req.emit("data", Buffer.from(raw));
		req.emit("end");
	};
	return req;
}

/** 假响应：记录状态码与响应体。 */
function fakeResponse() {
	const emitter = new EventEmitter();
	return {
		once: (...args) => emitter.once(...args),
		off: (...args) => emitter.off(...args),
		emit: (...args) => emitter.emit(...args),
		writableEnded: false,
		status: null,
		headers: null,
		body: "",
		headersSent: false,
		writeHead(status, headers) {
			this.status = status;
			this.headers = headers;
			this.headersSent = true;
		},
		end(chunk) {
			if (typeof chunk === "string") this.body += chunk;
		},
		json() {
			return JSON.parse(this.body);
		},
	};
}

/** 驱动一次路由：请求体按需在下一个 tick 发出。 */
async function driveRoute(handler, req, res, raw) {
	const pending = handler(req, res);
	req.emitBody(raw);
	await pending;
	return res;
}

test("路由：受信回环 + POST + 正常体 → 200 ok:text", async () => {
	const llm = fakeLlm(textStream("改写结果"));
	const ctx = fakeCtx({ llm });
	const handler = createOptimizeHandler(ctx);
	const req = fakeRequest({});
	const res = fakeResponse();
	const raw = JSON.stringify({ text: "原文", provider: "deepseek", model: "deepseek-chat" });
	await driveRoute(handler, req, res, raw);
	assert.equal(res.status, 200);
	assert.equal(res.headers["content-type"], "application/json; charset=utf-8");
	assert.equal(res.headers["cache-control"], "no-store");
	assert.deepEqual(res.json(), { ok: true, text: "改写结果" });
});

test("路由：GET 拒绝 405", async () => {
	const handler = createOptimizeHandler(fakeCtx({ llm: fakeLlm([]) }));
	const res = await driveRoute(handler, fakeRequest({ method: "GET" }), fakeResponse(), null);
	assert.equal(res.status, 405);
	assert.equal(res.json().code, "method");
});

test("路由：非受信主机拒绝 403", async () => {
	const handler = createOptimizeHandler(fakeCtx({ llm: fakeLlm([]) }));
	const res = await driveRoute(handler, fakeRequest({ host: "evil.example.com" }), fakeResponse(), "{}");
	assert.equal(res.status, 403);
	assert.equal(res.json().code, "forbidden");
});

test("路由：跨站请求拒绝 403", async () => {
	const handler = createOptimizeHandler(fakeCtx({ llm: fakeLlm([]) }));
	const req = fakeRequest({ headers: { "sec-fetch-site": "cross-site" } });
	const res = await driveRoute(handler, req, fakeResponse(), "{}");
	assert.equal(res.status, 403);
});

test("路由：Origin 与 Host 不同源拒绝 403", async () => {
	const handler = createOptimizeHandler(fakeCtx({ llm: fakeLlm([]) }));
	const req = fakeRequest({ headers: { origin: "http://other.example.com" } });
	const res = await driveRoute(handler, req, fakeResponse(), "{}");
	assert.equal(res.status, 403);
});

test("路由：非法 JSON → 400 bad-request", async () => {
	const handler = createOptimizeHandler(fakeCtx({ llm: fakeLlm([]) }));
	const res = await driveRoute(handler, fakeRequest({}), fakeResponse(), "{not json");
	assert.equal(res.status, 400);
	assert.equal(res.json().code, "bad-request");
});

test("路由：依赖缺失 → 503 并透传 code", async () => {
	const handler = createOptimizeHandler(fakeCtx({ llm: undefined }));
	const raw = JSON.stringify({ text: "原文", provider: "p", model: "m" });
	const res = await driveRoute(handler, fakeRequest({}), fakeResponse(), raw);
	assert.equal(res.status, 503);
	assert.equal(res.json().code, "llm-unavailable");
});

test("路由：上游失败 → 502", async () => {
	const llm = {
		async *stream() {
			throw new Error("boom");
		},
	};
	const handler = createOptimizeHandler(fakeCtx({ llm }));
	const raw = JSON.stringify({ text: "原文", provider: "p", model: "m" });
	const res = await driveRoute(handler, fakeRequest({}), fakeResponse(), raw);
	assert.equal(res.status, 502);
	assert.equal(res.json().ok, false);
});

test("连接中途关闭 → 中止上游并回 499", async () => {
	const llm = {
		async *stream(args) {
			await new Promise((resolve) => {
				args.signal.addEventListener("abort", resolve, { once: true });
			});
			throw Object.assign(new Error("aborted"), { name: "AbortError" });
		},
	};
	const handler = createOptimizeHandler(fakeCtx({ llm }));
	const req = fakeRequest({});
	const res = fakeResponse();
	const pending = handler(req, res);
	req.emitBody(JSON.stringify({ text: "原文", provider: "p", model: "m" }));
	// 模拟浏览器取消：连接关闭（响应尚未写完）
	setTimeout(() => res.emit("close"), 5);
	await pending;
	assert.equal(res.status, 499);
	assert.equal(res.json().code, "canceled");
});
