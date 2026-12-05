// dsh-session-plus — 宿主半区挂载冒烟测试（node:test）
//
// 宿主半区仍必须继续可挂载 —— dsh-client-modules 只从「宿主 Loader entries 中声明了
// dsh.client、entry.fiber 存在且未被 disabled」的包发现浏览器半区，删掉宿主半区或让它
// 无法成 fiber，会让浏览器半区的全部功能一起静默失效。
//
// v0.10.0 起宿主半区不再是空 apply：它承担「把草稿交给当前模型」的唯一通路
// （dsh-llm 的远程面只有 listProviders / listModels / resolveCall，浏览器半区拿不到
// llm.stream），因此下面同时守护导出面与路由注册这两件事。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as host from "../lib/index.js";
import { OPTIMIZE_ROUTE } from "../lib/prompt-optimize.js";

// 插件名必须等于 package.json 的 name（npm 发布名为 @ycet/dsh-session-plus）。
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("宿主半区：导出插件名与 package.json 的 name 一致", () => {
	assert.equal(host.name, pkg.name);
});

test("宿主半区：导出面为 name + inject + apply + 路由工厂", () => {
	assert.equal(typeof host.apply, "function");
	assert.equal(typeof host.createOptimizeHandler, "function");
	assert.equal(typeof host.optimizePrompt, "function");
	assert.deepEqual(host.inject, ["webServer"]);
});

test("宿主半区：apply 在 prefix 席位注册提示词优化路由", () => {
	const registrations = [];
	const ctx = {
		webServer: {
			register(options) {
				registrations.push(options);
				return () => {};
			},
		},
		effect(factory) {
			const dispose = factory();
			return typeof dispose === "function" ? dispose : () => {};
		},
	};
	const returned = host.apply(ctx);
	// 与 dsh-awesome-hud 同风格：apply 不返回 disposer，注册的生命周期交给 ctx.effect。
	assert.equal(returned, undefined);
	assert.equal(registrations.length, 1);
	assert.equal(registrations[0].kind, "prefix");
	assert.equal(registrations[0].path, OPTIMIZE_ROUTE);
	assert.equal(typeof registrations[0].handler, "function");
});

test("宿主半区：apply 不触碰会话，也不在装配阶段调用模型", () => {
	let llmCalls = 0;
	const ctx = {
		webServer: { register: () => () => {} },
		effect: (factory) => {
			factory();
			return () => {};
		},
		get(name) {
			if (name === "llm") {
				return {
					async *stream() {
						llmCalls += 1;
					},
				};
			}
			return undefined;
		},
	};
	host.apply(ctx);
	assert.equal(llmCalls, 0);
});
