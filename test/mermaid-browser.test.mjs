import test from 'node:test';
import assert from 'node:assert/strict';
import { browserAvailable, mermaidHarness } from './helpers/browser-harness.mjs';

const options = { skip: !browserAvailable, timeout: 30000 };

/** 读取 mermaid fence 层的 DOM 快照。 */
async function readState(page) {
	return page.evaluate(() => {
		const figure = document.querySelector('figure.sp-mmd');
		const source = document.querySelector('figure.sp-mmd-source');
		const svg = document.querySelector('figure.sp-mmd svg');
		const hint = document.querySelector('.sp-mmd-hint');
		const pre = document.querySelector('pre[data-stub-code]');
		const buttons = [...document.querySelectorAll('figure.sp-mmd .sp-mmd-btn')].map(button => ({
			label: button.getAttribute('aria-label'),
			text: button.textContent,
			pressed: button.getAttribute('aria-pressed'),
			disabled: button.disabled === true,
		}));
		return {
			figureCount: document.querySelectorAll('figure.sp-mmd').length,
			hasSourceFigure: Boolean(source),
			hasCodeBlock: Boolean(pre),
			codeText: pre ? pre.textContent : null,
			svgStub: svg ? svg.getAttribute('data-stub') : null,
			svgText: svg ? svg.textContent : null,
			hintText: hint ? hint.textContent : null,
			buttons,
			rootMarkup: figure ? figure.className : null,
		};
	});
}

test('mermaid：流式期间保留代码块，结束后替换为 SVG，chunk 只加载一次', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.waitForSelector('pre[data-stub-code]');
		const streaming = await page.evaluate(() => ({
			registered: window.fixture.fenceRegistered(),
			chunkCalls: window.fixture.chunkCalls(),
			figures: document.querySelectorAll('figure.sp-mmd').length,
			code: document.querySelector('pre[data-stub-code]').textContent,
		}));
		assert.equal(streaming.registered, true, '应在 conversation.chat.markdown.fence 注册 key=mermaid 的层');
		assert.equal(streaming.figures, 0, '流式期间不应渲染图表');
		assert.equal(streaming.chunkCalls, 0, '流式期间不应加载 mermaid chunk');
		assert.match(streaming.code, /flowchart LR/, '流式期间应透出官方代码块');

		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		const settled = await readState(page);
		assert.equal(settled.figureCount, 1, '结束后应替换为一张图表');
		assert.equal(settled.hasCodeBlock, false, '图表态不应再显示代码块');
		assert.equal(settled.svgStub, '1', '应渲染第一次生成的 SVG');
		assert.equal(settled.buttons.length, 3, '图表态工具条应有源码/复制/下载三个按钮');
		assert.deepEqual(settled.buttons.map(button => button.label), ['源码', '复制 mermaid 源码', '下载 SVG']);
		assert.equal(settled.buttons[2].disabled, false, '渲染完成后下载按钮应可用');

		const calls = await page.evaluate(() => ({ chunk: window.fixture.chunkCalls(), render: window.fixture.renderCalls() }));
		assert.equal(calls.chunk, 1, 'chunk 只应加载一次');
		assert.equal(calls.render, 1, '同一段代码只应渲染一次');

		// 第二张图复用同一个 chunk，验证单例缓存没有重复下载。
		await page.evaluate(() => window.fixture.setCode('flowchart TD\n  C-->D'));
		await page.waitForFunction(() => document.querySelector('figure.sp-mmd svg')?.getAttribute('data-stub') === '2');
		const again = await page.evaluate(() => ({ chunk: window.fixture.chunkCalls(), render: window.fixture.renderCalls() }));
		assert.equal(again.chunk, 1, '第二张图不应重复加载 chunk');
		assert.equal(again.render, 2, '第二张图应进入渲染队列');
		assert.equal(fixture.errors.length, 0, `页面不应有未捕获异常：${fixture.errors.join(' | ')}`);
	} finally {
		await fixture.close();
	}
});

test('mermaid：可在图表与源码之间来回切换', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.click('figure.sp-mmd button[aria-label="源码"]');
		await page.waitForSelector('figure.sp-mmd-source pre[data-stub-code]');
		const source = await readState(page);
		assert.equal(source.hasSourceFigure, true, '切到源码态应使用 .sp-mmd-source');
		assert.equal(source.hasCodeBlock, true, '源码态应透出官方代码块');
		assert.equal(source.svgStub, null, '源码态不应残留 SVG');
		assert.equal(source.hintText, null, '主动切源码不应显示错误提示');
		assert.deepEqual(source.buttons.map(button => button.label), ['mermaid 图表', '复制 mermaid 源码'], '源码态只留切换与复制两个按钮');

		await page.click('figure.sp-mmd-source button[aria-label="mermaid 图表"]');
		await page.waitForSelector('figure.sp-mmd svg');
		const chart = await readState(page);
		assert.equal(chart.hasSourceFigure, false, '应切回图表态');
		assert.equal(chart.svgStub, '1', '切回后复用已渲染的 SVG');
	} finally {
		await fixture.close();
	}
});

test('mermaid：点击图表打开放大浮层，卡片式工具条，Esc 关闭', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.click('figure.sp-mmd .sp-mmd-view');
		await page.waitForSelector('.sp-mmd-lightbox-card');
		const opened = await page.evaluate(() => {
			const dialog = document.querySelector('.sp-mmd-lightbox');
			const card = document.querySelector('.sp-mmd-lightbox-card');
			const bar = document.querySelector('.sp-mmd-lightbox-bar');
			const percent = document.querySelector('.sp-mmd-lightbox-percent');
			const iconButtons = [...document.querySelectorAll('.sp-mmd-lightbox-bar .sp-mmd-btn')]
				.filter(button => button.getAttribute('aria-label') !== null);
			return {
				role: dialog ? dialog.getAttribute('role') : null,
				modality: dialog ? dialog.getAttribute('aria-modal') : null,
				hasCard: Boolean(card),
				hasBar: Boolean(bar),
				percent: percent ? percent.textContent : null,
				labels: iconButtons.map(button => button.getAttribute('aria-label')),
				hasSvg: Boolean(document.querySelector('.sp-mmd-lightbox-stage svg[data-stub]')),
			};
		});
		assert.equal(opened.role, 'dialog', '放大浮层应是 dialog');
		assert.equal(opened.modality, 'true', '放大浮层应是模态');
		assert.equal(opened.hasCard, true, '浮层应是居中卡片结构');
		assert.equal(opened.hasBar, true, '工具条应位于卡片内');
		assert.equal(opened.hasSvg, true, '浮层内应复制同一张 SVG');
		assert.equal(opened.percent, '100%', '初始比例应为 100%');
		assert.deepEqual(opened.labels, ['缩小', '放大', '适应窗口', '关闭'], '工具条应是缩小/放大/适应/关闭四个图标按钮');

		await page.keyboard.press('Escape');
		await page.waitForFunction(() => document.querySelector('.sp-mmd-lightbox') === null);
	} finally {
		await fixture.close();
	}
});

test('mermaid：仅 Ctrl / Command + 滚轮或触控板捏合缩放，普通滚轮与双击都不缩放', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.click('figure.sp-mmd .sp-mmd-view');
		await page.waitForSelector('.sp-mmd-lightbox-card');
		await page.waitForFunction(() => {
			const stage = document.querySelector('.sp-mmd-lightbox-stage');
			return stage !== null && /px$/.test(stage.style.width);
		});

		const wheel = (mods) => page.evaluate((modifiers) => {
			const frame = document.querySelector('.sp-mmd-lightbox-frame');
			const stage = document.querySelector('.sp-mmd-lightbox-stage');
			const rect = frame.getBoundingClientRect();
			const stageRect = stage.getBoundingClientRect();
			const clientX = stageRect.left + stageRect.width * 0.35;
			const clientY = stageRect.top + stageRect.height * 0.4;
			frame.dispatchEvent(new WheelEvent('wheel', {
				bubbles: true,
				cancelable: true,
				deltaY: -120,
				clientX,
				clientY,
				ctrlKey: modifiers.ctrl === true,
				metaKey: modifiers.meta === true,
			}));
			return { clientX, clientY, frameWidth: rect.width };
		}, mods);

		// 普通滚轮不缩放，比例保持 100%。
		const point = await wheel({});
		const plain = await page.evaluate(() => document.querySelector('.sp-mmd-lightbox-percent').textContent);
		assert.equal(plain, '100%', '普通滚轮不应缩放');

		// Ctrl + 滚轮放大。
		await wheel({ ctrl: true });
		const zoomed = await page.evaluate(() => document.querySelector('.sp-mmd-lightbox-percent').textContent);
		assert.notEqual(zoomed, '100%', 'Ctrl + 滚轮应缩放');
		assert.match(zoomed, /^\d+%$/, '比例应是百分比文本');

		// Command（macOS）+ 滚轮同样缩放。
		await wheel({ meta: true });
		const metaZoomed = await page.evaluate(() => document.querySelector('.sp-mmd-lightbox-percent').textContent);
		assert.notEqual(metaZoomed, zoomed, 'Command + 滚轮应继续缩放');

		// 触控板捏合在浏览器里就是 ctrlKey=true 的 wheel 事件，同样走缩放。
		assert.equal(point.frameWidth > 0, true, '工具函数应读到可视区宽度');

		// 双击不再做任何操作（产品决定：避免与拖拽 / 选中手势冲突）。
		await page.keyboard.press('0');
		await page.waitForFunction(() => document.querySelector('.sp-mmd-lightbox-percent').textContent === '100%');
		const frame = await page.$('.sp-mmd-lightbox-frame');
		await frame.dblclick();
		await frame.dblclick();
		await page.waitForTimeout(120);
		const afterDoubleClick = await page.evaluate(() => document.querySelector('.sp-mmd-lightbox-percent').textContent);
		assert.equal(afterDoubleClick, '100%', '双击不应改变缩放比例');
	} finally {
		await fixture.close();
	}
});

test('mermaid：高倍缩放下指针锚点仍然有效（图形不会被内联 max-width 卡住）', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.click('figure.sp-mmd .sp-mmd-view');
		await page.waitForSelector('.sp-mmd-lightbox-card');
		await page.waitForFunction(() => {
			const stage = document.querySelector('.sp-mmd-lightbox-stage');
			return stage !== null && /px$/.test(stage.style.width);
		});

		// 取图形内的固定相对位置（35% / 40%）作为锚点，连续放大 6 次都用同一点。
		const setup = await page.evaluate(() => {
			const stage = document.querySelector('.sp-mmd-lightbox-stage');
			const rect = stage.getBoundingClientRect();
			return {
				clientX: rect.left + rect.width * 0.35,
				clientY: rect.top + rect.height * 0.4,
				startWidth: rect.width,
			};
		});

		for (let index = 0; index < 6; index += 1) {
			await page.evaluate((point) => {
				const frame = document.querySelector('.sp-mmd-lightbox-frame');
				frame.dispatchEvent(new WheelEvent('wheel', {
					bubbles: true,
					cancelable: true,
					deltaY: -160,
					clientX: point.clientX,
					clientY: point.clientY,
					ctrlKey: true,
				}));
			}, setup);
		}

		const result = await page.evaluate((point) => {
			const frame = document.querySelector('.sp-mmd-lightbox-frame');
			const stage = document.querySelector('.sp-mmd-lightbox-stage');
			const rect = stage.getBoundingClientRect();
			const svgNode = stage.querySelector('svg');
			return {
				percent: document.querySelector('.sp-mmd-lightbox-percent').textContent,
				width: rect.width,
				fx: (point.clientX - rect.left) / rect.width,
				fy: (point.clientY - rect.top) / rect.height,
				maxWidth: svgNode === null ? null : svgNode.style.maxWidth,
				scrollLeft: frame.scrollLeft,
			};
		}, setup);

		assert.notEqual(result.percent, '100%', '应已放大');
		assert.equal(result.maxWidth, 'none', 'mermaid 的内联 max-width 应被清掉');
		assert.ok(result.width > setup.startWidth * 2, '图形宽度应随缩放明显增长');
		assert.ok(result.scrollLeft > 0, '放大后应产生滚动位移');
		// 锚点有效性：指针下的图形相对位置在连续放大后基本不变（允许 2% 的取整误差）。
		assert.ok(Math.abs(result.fx - 0.35) < 0.02, `横向锚点应保持在指针处，实际 ${result.fx.toFixed(3)}`);
		assert.ok(Math.abs(result.fy - 0.4) < 0.02, `纵向锚点应保持在指针处，实际 ${result.fy.toFixed(3)}`);
	} finally {
		await fixture.close();
	}
});

test('mermaid：放大后可用鼠标拖拽与方向键平移' , options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.click('figure.sp-mmd .sp-mmd-view');
		await page.waitForSelector('.sp-mmd-lightbox-card');
		await page.waitForFunction(() => {
			const stage = document.querySelector('.sp-mmd-lightbox-stage');
			return stage !== null && /px$/.test(stage.style.width);
		});
		// 放大到 300%，让内容超出可视区。
		await page.keyboard.press('=');
		await page.keyboard.press('=');
		await page.keyboard.press('=');
		const box = await page.evaluate(() => {
			const frame = document.querySelector('.sp-mmd-lightbox-frame');
			const rect = frame.getBoundingClientRect();
			return { x: rect.left + 40, y: rect.top + 60 };
		});
		await page.mouse.move(box.x, box.y);
		await page.mouse.down();
		await page.mouse.move(box.x - 120, box.y - 90, { steps: 6 });
		await page.mouse.up();
		const dragged = await page.evaluate(() => {
			const frame = document.querySelector('.sp-mmd-lightbox-frame');
			return { left: frame.scrollLeft, top: frame.scrollTop, dragging: frame.classList.contains('is-dragging') };
		});
		assert.equal(dragged.dragging, false, '拖拽结束后应移除 is-dragging');
		assert.ok(dragged.left > 0 || dragged.top > 0, '拖拽应产生滚动位移');

		// 方向键继续平移。
		const before = await page.evaluate(() => document.querySelector('.sp-mmd-lightbox-frame').scrollLeft);
		await page.keyboard.press('ArrowLeft');
		await page.waitForTimeout(60);
		const after = await page.evaluate(() => document.querySelector('.sp-mmd-lightbox-frame').scrollLeft);
		assert.notEqual(after, before, 'ArrowLeft 应平移可视区');
	} finally {
		await fixture.close();
	}
});

test('mermaid：切换主题不重绘图表（零重绘）', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		const before = await page.evaluate(() => ({
			calls: window.fixture.renderCalls(),
			stub: document.querySelector('figure.sp-mmd svg').getAttribute('data-stub'),
		}));
		await page.evaluate(() => window.fixture.themeChange());
		await page.waitForTimeout(600);
		const after = await page.evaluate(() => ({
			calls: window.fixture.renderCalls(),
			stub: document.querySelector('figure.sp-mmd svg').getAttribute('data-stub'),
			hasCodeBlock: document.querySelector('figure.sp-mmd .md-code-block') !== null,
		}));
		assert.equal(after.calls, before.calls, '切主题不应再次调用 mermaid.render');
		assert.equal(after.stub, before.stub, '切主题应复用同一张 SVG');
		assert.equal(after.hasCodeBlock, false, '切主题不应短暂回退成代码块');
	} finally {
		await fixture.close();
	}
});

test('mermaid：复制按钮写入剪贴板并短暂显示已复制', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.click('figure.sp-mmd button[aria-label="复制 mermaid 源码"]');
		await page.waitForFunction(() => window.__copied !== null);
		const copied = await page.evaluate(() => window.__copied);
		assert.match(copied, /flowchart LR/, '复制的应是 mermaid 源码');
		await page.waitForFunction(() => document.querySelector('figure.sp-mmd button[aria-label="复制 mermaid 源码"]')?.textContent === '已复制');
	} finally {
		await fixture.close();
	}
});

test('mermaid：语法错误回落代码块并给出提示', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => {
			window.fixture.setCode('BROKEN diagram');
			window.fixture.setStreaming(false);
		});
		await page.waitForSelector('figure.sp-mmd-source .sp-mmd-hint');
		const state = await readState(page);
		assert.equal(state.hasSourceFigure, true, '失败时应显示源码态');
		assert.equal(state.hasCodeBlock, true, '失败时应保留官方代码块');
		assert.equal(state.hintText, '图表渲染失败，已显示源码', '应给出一行失败提示');
		assert.equal(state.buttons.some(button => button.label === 'mermaid 图表'), false, '失败态不提供图表按钮');
		assert.equal(state.buttons.some(button => button.label === '复制 mermaid 源码'), true, '失败态仍可复制源码');
	} finally {
		await fixture.close();
	}
});

test('mermaid：chunk 加载失败时回落代码块并提示', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => {
			window.fixture.failChunk(true);
			window.fixture.setStreaming(false);
		});
		await page.waitForSelector('figure.sp-mmd-source .sp-mmd-hint');
		const state = await page.evaluate(() => ({
			hint: document.querySelector('.sp-mmd-hint').textContent,
			hasCode: Boolean(document.querySelector('pre[data-stub-code]')),
		}));
		assert.equal(state.hasCode, true, 'chunk 不可用时必须保留代码块');
		assert.equal(state.hint, '图表渲染失败，已显示源码', '加载失败也走统一的失败提示');
		assert.equal(fixture.errors.length, 0, `chunk 失败不应产生未捕获异常：${fixture.errors.join(' | ')}`);
	} finally {
		await fixture.close();
	}
});

test('mermaid：切主题只换颜色字面量，不重新渲染', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		const before = await page.evaluate(() => ({
			render: window.fixture.renderCalls(),
			stub: document.querySelector('figure.sp-mmd svg').getAttribute('data-stub'),
			fill: document.querySelector('figure.sp-mmd svg .node-rect').getAttribute('fill'),
		}));
		assert.equal(before.stub, '1');
		// 浅色主题的形状底色是浅灰（#F1F3F5），与白色卡片背景区分开。
		assert.equal(before.fill.toLowerCase(), '#f1f3f5');
		await page.evaluate(() => window.fixture.setTokens({
			'--dsw-alias-bg-base': '#0f1115',
			'--dsw-alias-bg-layer-1': '#1c1c1c',
			'--dsw-alias-label-primary': '#ededed',
			'--dsw-alias-border-l1': '#3a3a3a',
			'--dsw-static-neutral-bluish-850': '#3a3a3a',
		}));
		await page.waitForFunction(() => document.querySelector('figure.sp-mmd svg .node-rect')?.getAttribute('fill') === '#3a3a3a');
		const after = await page.evaluate(() => ({
			render: window.fixture.renderCalls(),
			stub: document.querySelector('figure.sp-mmd svg').getAttribute('data-stub'),
			svg: document.querySelector('figure.sp-mmd svg').outerHTML,
		}));
		assert.equal(after.render, before.render, '切主题不应重新调用 mermaid.render');
		assert.equal(after.stub, before.stub, '切主题应复用同一张 SVG');
		assert.equal(after.svg.includes('#3a3a3a'), true, '节点底色应换成新主题色');
		assert.equal(after.svg.includes('var(--sp-mmd-'), false, 'SVG 内不应出现 CSS 变量（下载后外部打开会变黑）');
	} finally {
		await fixture.close();
	}
});

test('mermaid：字体族变化才触发一次静默重绘', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		const before = await page.evaluate(() => ({ render: window.fixture.renderCalls(), stub: document.querySelector('figure.sp-mmd svg').getAttribute('data-stub') }));
		await page.evaluate(() => window.fixture.setFontFamily('Georgia, serif'));
		await page.waitForFunction(() => document.querySelector('figure.sp-mmd svg')?.getAttribute('data-stub') === '2');
		const after = await page.evaluate(() => ({ render: window.fixture.renderCalls(), init: window.fixture.initializeCalls() }));
		assert.equal(after.render, before.render + 1, '字体变化应重绘一次');
		assert.ok(after.init >= 2, '重绘前应重新 initialize 主题变量');
	} finally {
		await fixture.close();
	}
});

test('mermaid：关闭「功能 8」开关后回到代码块且不再加载 chunk', options, async () => {
	const fixture = await mermaidHarness();
	try {
		const { page } = fixture;
		await page.evaluate(() => window.fixture.setStreaming(false));
		await page.waitForSelector('figure.sp-mmd svg');
		await page.evaluate(() => window.fixture.setFlag('mermaid-diagram', false));
		await page.waitForFunction(() => document.querySelector('figure.sp-mmd') === null);
		const off = await page.evaluate(() => ({
			flags: window.fixture.flags(),
			hasCode: Boolean(document.querySelector('pre[data-stub-code]')),
			chunk: window.fixture.chunkCalls(),
		}));
		assert.equal(off.flags['mermaid-diagram'], false, '开关应写入功能状态');
		assert.equal(off.hasCode, true, '关闭开关后应显示官方代码块');
		await page.evaluate(() => window.fixture.setCode('flowchart TB\n  E-->F'));
		await page.waitForTimeout(60);
		const after = await page.evaluate(() => ({ chunk: window.fixture.chunkCalls(), figures: document.querySelectorAll('figure.sp-mmd').length }));
		assert.equal(after.figures, 0, '关闭开关后不应再生成图表');
		assert.equal(after.chunk, off.chunk, '关闭开关后不应再触发 chunk 加载');
	} finally {
		await fixture.close();
	}
});
