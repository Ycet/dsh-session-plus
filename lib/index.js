// dsh-session-plus — host half
//
// 宿主侧只提供一个能力：输入框「提示词优化」按钮所需的一次性模型调用路由。
// 其余全部能力都在浏览器半区（lib/client.js）：模型选择菜单的「提供商」头部、
// 账户菜单主题切换、推理等级滑条、新建会话页「在应用中打开」按钮、通用设置开关
// 与提示词优化按钮本身。
//
// 为什么必须保留 host 行（哪怕没有路由时也一样）：
//
//   dsh-client-modules 只从「宿主 Loader entries 中声明了 dsh.client、entry.fiber
//   存在且未被 disabled」的包发现并组装浏览器半区 —— 见其 processOne 的跳过分支
//   `entry.fiber === void 0 || entry.disabled`。删除本文件、或让这一行 disabled /
//   无法成 fiber，都会让上述功能一起静默失效。
//
// 为什么模型调用必须走宿主：`@deepseek-ai/dsh-llm` 的远程面只暴露
// listProviders / listModels / resolveCall 三个查询方法，浏览器半区拿不到
// `llm.stream`，无法在客户端直接调模型。宿主这里用官方 `llm.stream` 消费一次
// 文本流；它不写会话消息流，本文件也**不 append 任何事件**，因此优化请求不会在
// 当前会话里留下任何痕迹（官方会话标题生成同样是「借 llm.stream 但不进消息流」）。
//
// 路由契约（与 lib/client.js 的镜像一致）：
//   POST /session-plus/api/prompt-optimize
//     body { text, provider, model, sessionId? }
//           （思考等级由宿主决定：压到模型最低档，见 resolveOptimizeEffort）
//   200 { ok:true, text }       text 可为空串，由客户端分类为「未产生变化」
//   400 { ok:false, code:"bad-request"|"empty-text"|"too-large" }
//   403 { ok:false, code:"forbidden" }     405 { ok:false, code:"method" }
//   503 { ok:false, code:"llm-unavailable" }  504 { ok:false, code:"timeout" }
//   502 { ok:false, code:"llm-error" }
//
// 插件名必须等于 package.json 的 name（npm 发布名为 @ycet/dsh-session-plus）。
import { isTrustedRequest } from "./trust.js";
import {
	OPTIMIZE_HOST_TIMEOUT_MS,
	OPTIMIZE_IDLE_TIMEOUT_MS,
	OPTIMIZE_MAX_TEXT_LENGTH,
	OPTIMIZE_ROUTE,
	buildOptimizeSystemPrompt,
	computeOptimizeMaxTokens,
	resolveOptimizeEffort,
} from "./prompt-optimize.js";

export const name = "@ycet/dsh-session-plus";

/** 依赖宿主 Web 服务：没有 Web 载体时本插件没有可用能力，不进入激活。 */
export const inject = ["webServer"];

/** 请求体上限：草稿上限 400000 字符，CJK 按 UTF-8 最多 3 字节/字符，留足 JSON 开销。 */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** 改写任务用低温：既要通顺，又不能自由发挥（只改表达、不增信息）。 */
const OPTIMIZE_TEMPERATURE = 0.3;

/** 写 JSON 响应；响应已发出时静默返回，避免二次 end 抛错。 */
function writeJson(res, status, value) {
	if (res.headersSent === true) return;
	res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
	res.end(JSON.stringify(value));
}

/** 带结构化状态码/错误码的失败，供路由统一翻译成 HTTP 响应。 */
function fail(status, code, message) {
	return Object.assign(new Error(message), { status, code });
}

/**
 * 读取 JSON 请求体（带字节上限）。
 * @param {import("node:http").IncomingMessage} req
 * @returns {Promise<Record<string, unknown>>}
 */
function readJsonBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let bytes = 0;
		req.on("data", (chunk) => {
			bytes += chunk.length;
			if (bytes > MAX_BODY_BYTES) {
				reject(fail(400, "too-large", "请求体过大"));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => {
			try {
				resolve(chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
			} catch {
				reject(fail(400, "bad-request", "请求体不是合法 JSON"));
			}
		});
		req.on("error", (error) => reject(fail(400, "bad-request", error instanceof Error ? error.message : String(error))));
	});
}

/**
 * 调用宿主模型服务，把一段草稿改写为更清晰的提示词。
 * 只消费 text-delta；aborted/error 视为失败（stop/max-tokens 均为正常产出）。
 * @param {*} ctx 宿主上下文
 * @param {*} payload 客户端请求体
 * @param {{ timeoutMs?: number }} [options] 超时覆盖（仅单测注入，生产走默认值）
 * @returns {Promise<{text: string}>} 原始输出文本（归一化交给客户端）
 */
/**
 * 解析本次优化该用的思考等级：读模型推理元数据，压到最低档。
 * 模型服务没有 `resolveModelInfo`（旧运行时）或解析失败时返回 undefined——
 * 此时不传该字段，由适配器自己的默认档决定，绝不因此让请求失败。
 * @param {*} llm 宿主 llm 服务
 * @param {string} provider 提供方
 * @param {string} model 模型 id
 * @param {AbortSignal} signal 取消信号
 * @returns {Promise<string|undefined>} reasoningEffort
 */
async function resolveHostOptimizeEffort(llm, provider, model, signal) {
	if (typeof llm?.resolveModelInfo !== "function") return undefined;
	try {
		const info = await llm.resolveModelInfo(provider, model, signal);
		return resolveOptimizeEffort(info?.reasoning?.efforts);
	} catch {
		return undefined;
	}
}

export async function optimizePrompt(ctx, payload, options) {
	const request = payload !== null && typeof payload === "object" ? payload : {};
	const text = typeof request.text === "string" ? request.text : "";
	if (typeof request.text !== "undefined" && typeof request.text !== "string") {
		throw fail(400, "bad-request", "text 必须是字符串");
	}
	if (text.trim() === "") throw fail(400, "empty-text", "草稿为空");
	if (text.length > OPTIMIZE_MAX_TEXT_LENGTH) throw fail(400, "too-large", "草稿过长");
	const provider = typeof request.provider === "string" ? request.provider : "";
	const model = typeof request.model === "string" ? request.model : "";
	if (provider === "" || model === "") throw fail(400, "bad-request", "缺少 provider/model");
	const sessionId = typeof request.sessionId === "string" && request.sessionId !== "" ? request.sessionId : undefined;
	const llm = ctx?.get?.("llm");
	if (llm === undefined || llm === null || typeof llm.stream !== "function") {
		throw fail(503, "llm-unavailable", "模型服务不可用");
	}

	// 单次流式调用：独立 AbortController；空闲超时 + 总上限双保险。
	const controller = new AbortController();
	// 客户端取消（或连接断开）时，外部信号会中止上游流，避免白烧 token。
	const external = options?.signal;
	const abortFromExternal = () => controller.abort();
	if (external !== undefined && external !== null && typeof external.addEventListener === "function") {
		external.addEventListener("abort", abortFromExternal, { once: true });
	}
	const timeoutMs =
		typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
			? options.timeoutMs
			: OPTIMIZE_HOST_TIMEOUT_MS;
	const totalTimer = setTimeout(() => controller.abort(), timeoutMs);
	const idleMs =
		typeof options?.idleTimeoutMs === "number" && Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
			? options.idleTimeoutMs
			: OPTIMIZE_IDLE_TIMEOUT_MS;
	// 看门狗：只要有任意流事件（正文、思考、块边界、用量）就重新计时，
	// 因此「模型在思考」不会被当成挂住——这正是 Max 等级此前被误杀的根因。
	let idleTimer = setTimeout(() => controller.abort(), idleMs);
	const armIdle = () => {
		clearTimeout(idleTimer);
		idleTimer = setTimeout(() => controller.abort(), idleMs);
	};
	const parts = [];
	let failure = null;
	try {
		// 优化是格式化元任务：把思考等级压到模型最低档（off 优先），
		// 与同类插件主流做法一致；拿不到推理元数据时不传，交给适配器默认。
		const reasoningEffort = await resolveHostOptimizeEffort(llm, provider, model, controller.signal);
		for await (const chunk of llm.stream({
			provider,
			model,
			reasoningEffort,
			// 仅作为路由元数据（成本/审计归属），不读取会话内容。
			sessionId,
			system: buildOptimizeSystemPrompt(),
			// 手写消息结构，不 import @deepseek-ai/dsh-llm：宿主服务只认消息形状。
			messages: [{ role: "user", content: [{ type: "text", text }] }],
			// 输出上限（非消耗）：按原文长度动态给，思考型路由会先输出思考 token。
			maxTokens: computeOptimizeMaxTokens(text.length),
			temperature: OPTIMIZE_TEMPERATURE,
			signal: controller.signal,
		})) {
			armIdle();
			if (chunk?.type === "text-delta") {
				if (typeof chunk.text === "string") parts.push(chunk.text);
			} else if (chunk?.type === "finish" && (chunk.reason?.kind === "aborted" || chunk.reason?.kind === "error")) {
				failure = chunk.reason;
				break;
			}
		}
	} catch (error) {
		if (external !== undefined && external !== null && external.aborted === true) throw fail(499, "canceled", "请求已取消");
		if (controller.signal.aborted && parts.length === 0) throw fail(504, "timeout", "优化超时");
		if (typeof error?.status === "number") throw error;
		throw fail(502, "llm-error", error instanceof Error ? error.message : String(error));
	} finally {
		clearTimeout(totalTimer);
		clearTimeout(idleTimer);
		if (external !== undefined && external !== null && typeof external.removeEventListener === "function") {
			external.removeEventListener("abort", abortFromExternal);
		}
	}
	if (failure !== null) {
		if (external !== undefined && external !== null && external.aborted === true) throw fail(499, "canceled", "请求已取消");
		if (failure.kind === "aborted" || controller.signal.aborted) throw fail(504, "timeout", "优化超时");
		throw fail(502, "llm-error", failure.failure?.message ?? "provider error");
	}
	return { text: parts.join("") };
}

/**
 * 生成路由处理器（导出以便单测直接驱动，无需真实 webServer）。
 * @param {*} ctx 宿主上下文
 * @param {{ timeoutMs?: number, idleTimeoutMs?: number }} [options] 透传给 optimizePrompt（仅单测注入）
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => Promise<void>}
 */
export function createOptimizeHandler(ctx, options) {
	return async function handleOptimize(req, res) {
		try {
			if (!isTrustedRequest(req, ctx)) {
				writeJson(res, 403, { ok: false, error: "forbidden", code: "forbidden" });
				return;
			}
			if (req.method !== "POST") {
				writeJson(res, 405, { ok: false, error: "method not allowed", code: "method" });
				return;
			}
			let payload;
			try {
				payload = await readJsonBody(req);
			} catch (error) {
				const status = Number(error?.status ?? 400);
				writeJson(res, Number.isInteger(status) && status >= 400 && status < 600 ? status : 400, {
					ok: false,
					error: error instanceof Error ? error.message : String(error),
					code: typeof error?.code === "string" ? error.code : "bad-request",
				});
				return;
			}
			// 客户端中途取消或断开连接时，终止上游生成（响应已不可写，直接丢弃结果）。
			const controller = new AbortController();
			const abortOnClose = () => {
				if (res.writableEnded !== true) controller.abort();
			};
			if (typeof res.once === "function") res.once("close", abortOnClose);
			let result;
			try {
				result = await optimizePrompt(ctx, payload, Object.assign({}, options, { signal: controller.signal }));
			} finally {
				if (typeof res.off === "function") res.off("close", abortOnClose);
			}
			writeJson(res, 200, { ok: true, text: result.text });
		} catch (error) {
			const status = Number(error?.status ?? 500);
			writeJson(res, Number.isInteger(status) && status >= 400 && status < 600 ? status : 500, {
				ok: false,
				error: error instanceof Error ? error.message : String(error),
				code: typeof error?.code === "string" ? error.code : "internal",
			});
		}
	};
}

/** 宿主插件体：注册提示词优化路由（其余能力全在浏览器半区）。 */
export function apply(ctx) {
	ctx.effect(
		() =>
			ctx.webServer.register({
				kind: "prefix",
				path: OPTIMIZE_ROUTE,
				handler: createOptimizeHandler(ctx),
			}),
		"dsh-session-plus: prompt-optimize route"
	);
}
