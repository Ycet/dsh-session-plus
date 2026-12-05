/**
 * 「关闭半透明侧边栏」（v0.10.0）的纯逻辑镜像 —— 与 lib/client.js 里的同组常量、
 * 判定函数逐条对应，只在无 DOM 的单元测试里使用（bundle 里是私有实现）。
 *
 * 背景：macOS 桌面端窗口开了 `vibrancy: "sidebar"`，渲染层由
 * `dsh-client-ui-layout` 的 AppFrame 给左列铺一层半透明 tint + 两条渐变 wash，
 * 侧栏内部 `.root` 在 darwin 下刻意设为透明（让 vibrancy 透出来）。
 *
 * 这里不注入 CSS、不改 DOM，而是通过官方 `ctx.theme.overrideTokens(source, tokens)`
 * 叠加一层 token：把 tint 换成不透明的官方 sidebar 填充色、把 wash 全部清零。
 * 关闭开关时 dispose 该层，官方半透明即完整还原。
 *
 * 平台判定与官方 dsh-client-shortcuts 的 detectPlatform 同款：只有桌面端 preload
 * 会写 `document.documentElement.dataset.platform`（macOS 为 "darwin"），
 * Web 端该属性为 undefined，因此同一判定同时覆盖「仅 macOS」与「仅桌面端」。
 */

/** 覆盖层的 source：一个 source 一层，重复调用即替换，避免叠出多层。 */
export const SIDEBAR_OPAQUE_SOURCE = "@ycet/dsh-session-plus/sidebar-opaque";

/**
 * 要覆盖的 token：每个都必须给 `{ light, dark }` 一对字符串 ——
 * 官方 ThemeRuntime.overrideTokens 对裸字符串会抛教学错误。
 * tint 的值刻意写成 `var(--dsw-specific-sidebar-fill)`：颜色由使用处按当前
 * 配色解析，切主题时不用重新计算，也不会写死成某一种主题的颜色。
 */
export const SIDEBAR_OPAQUE_TOKENS = Object.freeze({
	"--dsw-specific-sidebar-tint": Object.freeze({
		light: "var(--dsw-specific-sidebar-fill)",
		dark: "var(--dsw-specific-sidebar-fill)",
	}),
	"--dsw-specific-sidebar-wash-top": Object.freeze({ light: "transparent", dark: "transparent" }),
	"--dsw-specific-sidebar-wash-top-clear": Object.freeze({ light: "transparent", dark: "transparent" }),
	"--dsw-specific-sidebar-wash-bottom": Object.freeze({ light: "transparent", dark: "transparent" }),
	"--dsw-specific-sidebar-wash-bottom-clear": Object.freeze({ light: "transparent", dark: "transparent" }),
});

/**
 * 读取宿主平台标记：桌面端为 "darwin" / "win32" / "linux"，Web 端为 undefined。
 * @param {Document | { dataset?: Record<string, string> } | null | undefined} [root]
 * @returns {string | undefined}
 */
export function readHostPlatform(root) {
	const node = root === undefined
		? (typeof document === "undefined" ? undefined : document.documentElement)
		: root;
	if (!node || typeof node !== "object") return undefined;
	const dataset = node.dataset;
	if (!dataset || typeof dataset !== "object") return undefined;
	const platform = dataset.platform;
	return typeof platform === "string" && platform !== "" ? platform : undefined;
}

/**
 * 功能是否具备生效条件：macOS 桌面端 + 当前主题服务提供 overrideTokens。
 * 任一不满足就隐藏设置行，绝不注入 CSS 兜底。
 * @param {{ platform?: string | undefined, hasOverrideTokens?: boolean }} [input]
 * @returns {boolean}
 */
export function sidebarOpaqueSupported(input) {
	const source = input && typeof input === "object" ? input : {};
	return source.platform === "darwin" && source.hasOverrideTokens === true;
}
