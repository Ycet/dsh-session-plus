// 账户行设置齿轮与账户菜单语言行的纯逻辑镜像。
// 与 lib/client.js 内的实现保持同样的判定规则，但刻意不碰 DOM：
// 这样在没有浏览器的环境里也能覆盖「语言快照清洗」「导航下标定位」「收起态判定」
// 「官方状态元素判定」等易错分支。
// 修改这里时请同步修改 lib/client.js 中对应的函数，二者必须给出相同结果。

/**
 * 清洗 locale 快照：只保留 id 与原生名都非空的条目，并保持官方给出的顺序。
 * @param {{ active?: unknown, locales?: unknown }} snapshot
 * @returns {{ active: string, options: Array<{ id: string, label: string }> }}
 */
export function localeState(snapshot) {
	const empty = { active: '', options: [] };
	if (!snapshot || typeof snapshot !== 'object') return empty;
	const list = Array.isArray(snapshot.locales) ? snapshot.locales : [];
	const options = list
		.filter(item => item && typeof item.id === 'string' && item.id && typeof item.label === 'string' && item.label)
		.map(item => ({ id: item.id, label: item.label }));
	const active = typeof snapshot.active === 'string' ? snapshot.active : '';
	return { active, options };
}

/**
 * 取某个语言的展示名（原生名）。
 * @param {Array<{ id: string, label: string }>} options
 * @param {string} id
 * @returns {string}
 */
export function localeLabel(options, id) {
	if (!Array.isArray(options)) return '';
	for (const option of options) if (option && option.id === id) return option.label;
	return '';
}

/**
 * 按 order 升序（相同 order 保持注册顺序）排列设置分区，返回目标分区的下标。
 * 官方设置面板的导航按钮就是这个顺序，插件需要靠它点到「通用设置」。
 * @param {Array<{ id?: unknown, order?: unknown, index?: number }>} sections
 * @param {string} id
 * @returns {number} 找不到时返回 -1
 */
export function navIndex(sections, id) {
	if (!Array.isArray(sections)) return -1;
	const rows = sections
		.map((entry, index) => {
			const options = entry && entry.options ? entry.options : entry || {};
			const rowId = typeof options.id === 'string' ? options.id : '';
			const order = typeof options.order === 'number' ? options.order : Number.POSITIVE_INFINITY;
			return rowId ? { id: rowId, order, index: typeof options.index === 'number' ? options.index : index } : null;
		})
		.filter(Boolean)
		.sort((a, b) => (a.order === b.order ? a.index - b.index : a.order - b.order));
	return rows.findIndex(row => row.id === id);
}

/**
 * 侧栏是否处于收起态：官方账户行用 data-collapsed="true" 标记。
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function isCollapsed(value) {
	return value === 'true';
}

/**
 * 官方状态元素的 DOM 特征快照。由 client.js 从真实节点上取出，这里只做判定。
 * @typedef {{
 *   tag?: unknown,
 *   role?: unknown,
 *   ariaDisabled?: unknown,
 *   dataPhase?: unknown,
 *   ariaHaspopup?: unknown,
 * }} StatusProbe
 */

/**
 * 判定单个官方状态元素属于哪一类。
 *
 * 依赖的是官方 `dsh-client-ui-settings-general` / `dsh-client-ui-primitives` 的语义契约，
 * 不依赖任何 CSS Module 类名（类名带构建哈希，不可移植）：
 * - 更新胶囊（`DesktopUpdateIndicator`）：`<button type="button" aria-disabled=…>`，
 *   不带 `data-phase`、不带 `aria-haspopup`。下载态是 spinner、错误态只有一个圆点，
 *   两种情况都没有 svg，所以关键条件里刻意不含图标。
 * - 连接状态（`ConnectionIndicator`）：恢复态是 `div[role="status"]`，
 *   断线 / 重连态是带 `data-phase` 的 button。
 *
 * @param {StatusProbe | null | undefined} probe
 * @returns {'update' | 'connection' | ''} 未命中返回空串
 */
export function officialStatusKind(probe) {
	if (!probe || typeof probe !== 'object') return '';
	const tag = typeof probe.tag === 'string' ? probe.tag.toLowerCase() : '';
	const role = typeof probe.role === 'string' ? probe.role : '';
	const popup = typeof probe.ariaHaspopup === 'string' ? probe.ariaHaspopup : '';
	const phase = probe.dataPhase === true;
	if (tag === 'button' && probe.ariaDisabled === true && !phase && !popup) return 'update';
	if (role === 'status') return 'connection';
	if (tag === 'button' && phase) return 'connection';
	return '';
}

/**
 * 账户行右侧是否已被某个官方状态元素占用（任意一类命中即为真）。
 * 命中时应隐藏插件齿轮，把位置与点击区让给官方元素。
 * @param {Array<StatusProbe | null | undefined> | null | undefined} probes
 * @returns {boolean}
 */
export function occupiedByOfficialStatus(probes) {
	if (!Array.isArray(probes)) return false;
	for (const probe of probes) if (officialStatusKind(probe)) return true;
	return false;
}
