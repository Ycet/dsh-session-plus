import test from 'node:test';
import assert from 'node:assert/strict';
import { browserAvailable, sidebarOpaqueHarness } from './helpers/browser-harness.mjs';

// 浏览器验收：只验证「插件让主题层写了什么、什么时候清掉、什么时候完全不出现」，
// 不复制官方 ThemePresenter / AppFrame 的实现细节。
const options = { skip: !browserAvailable, timeout: 30000 };

const TINT = '--dsw-specific-sidebar-tint';
const WASHES = [
	'--dsw-specific-sidebar-wash-top',
	'--dsw-specific-sidebar-wash-top-clear',
	'--dsw-specific-sidebar-wash-bottom',
	'--dsw-specific-sidebar-wash-bottom-clear',
];

test('关闭半透明侧边栏：macOS 桌面端默认生效，叠一层官方 token 覆盖', options, async () => {
	const fixture = await sidebarOpaqueHarness({ platform: 'darwin' });
	try {
		const { page } = fixture;
		await page.waitForSelector('[data-sp-feature-toggle="sidebar-opaque"]');
		assert.equal(await page.evaluate(() => window.fixture.platformNow()), 'darwin');
		assert.equal(await page.evaluate(() => window.fixture.canOpaque()), true);
		assert.equal(await page.evaluate(() => window.fixture.flag('sidebar-opaque')), true, '默认开启');
		assert.equal(await page.evaluate(() => window.fixture.rowTitle()), '关闭半透明侧边栏');

		const calls = await page.evaluate(() => window.fixture.calls());
		assert.equal(calls.length, 1, '启动即覆盖一次，不重复叠层');
		assert.equal(calls[0].source, '@ycet/dsh-session-plus/sidebar-opaque');
		const tokens = calls[0].tokens;
		assert.deepEqual(Object.keys(tokens).sort(), [TINT, ...WASHES].sort());
		assert.deepEqual(tokens[TINT], {
			light: 'var(--dsw-specific-sidebar-fill)',
			dark: 'var(--dsw-specific-sidebar-fill)',
		}, 'tint 必须引用官方填充色，深浅两套写同一个引用');
		for (const name of WASHES) assert.deepEqual(tokens[name], { light: 'transparent', dark: 'transparent' });

		// 变量真的落到了 body 上（官方 ThemePresenter 的写入位置）。
		assert.equal(await page.evaluate(() => window.fixture.hasInlineVar('--dsw-specific-sidebar-tint')), 'var(--dsw-specific-sidebar-fill)');
		for (const name of WASHES) assert.equal(await page.evaluate(n => window.fixture.hasInlineVar(n), name), 'transparent');

		// 切主题：tint 仍是同一条引用（配色由使用处解析），不需要重写新值。
		await page.evaluate(() => window.fixture.toggleTheme());
		assert.equal(await page.evaluate(() => window.fixture.hasInlineVar('--dsw-specific-sidebar-tint')), 'var(--dsw-specific-sidebar-fill)');
		assert.deepEqual(fixture.errors, []);
	} finally { await fixture.close(); }
});

test('关闭半透明侧边栏：关掉开关立即 dispose 并清空变量，重新打开再叠一层', options, async () => {
	const fixture = await sidebarOpaqueHarness({ platform: 'darwin' });
	try {
		const { page } = fixture;
		await page.waitForSelector('[data-sp-feature-toggle="sidebar-opaque"]');
		await page.evaluate(() => window.fixture.setFlag('sidebar-opaque', false));
		assert.equal(await page.evaluate(() => window.fixture.hasInlineVar('--dsw-specific-sidebar-tint')), '', '关闭后不得残留 tint');
		for (const name of WASHES) assert.equal(await page.evaluate(n => window.fixture.hasInlineVar(n), name), '');
		assert.equal(await page.evaluate(() => window.fixture.disposes()), 1);
		assert.deepEqual(await page.evaluate(() => window.fixture.bodyVars()), {});
		assert.equal(await page.evaluate(() => window.fixture.calls()).then(calls => calls.length), 1, '关闭不应再叠新层');

		await page.evaluate(() => window.fixture.setFlag('sidebar-opaque', true));
		assert.equal(await page.evaluate(() => window.fixture.hasInlineVar('--dsw-specific-sidebar-tint')), 'var(--dsw-specific-sidebar-fill)');
		assert.equal(await page.evaluate(() => window.fixture.calls()).then(calls => calls.length), 2, '重新打开再叠一层');
		assert.deepEqual(fixture.errors, []);
	} finally { await fixture.close(); }
});

test('关闭半透明侧边栏：Windows 桌面端与 Web 端都不覆盖、整行隐藏', options, async () => {
	for (const platform of ['win32', undefined]) {
		const fixture = await sidebarOpaqueHarness({ platform });
		try {
			const { page } = fixture;
			await page.waitForFunction(() => window.fixture !== undefined);
			assert.equal(await page.evaluate(() => window.fixture.platformNow()), platform, `平台应为 ${String(platform)}`);
			assert.equal(await page.evaluate(() => window.fixture.canOpaque()), false);
			assert.deepEqual(await page.evaluate(() => window.fixture.calls()), [], '不得写入任何主题覆盖');
			assert.deepEqual(await page.evaluate(() => window.fixture.bodyVars()), {});
			assert.equal(await page.evaluate(() => window.fixture.rowPresent()), false, '设置项必须整行隐藏');
			assert.equal((await page.evaluate(() => window.fixture.registeredRows())).includes('session-plus/sidebar-opaque'), true,
				'注册面仍在（只是渲染为 null），不影响其它七行');
			assert.deepEqual(fixture.errors, []);
		} finally { await fixture.close(); }
	}
});

test('关闭半透明侧边栏：主题服务没有 overrideTokens 时隐藏该行且不注入变量', options, async () => {
	const fixture = await sidebarOpaqueHarness({ platform: 'darwin', capable: false });
	try {
		const { page } = fixture;
		await page.waitForFunction(() => window.fixture !== undefined);
		assert.equal(await page.evaluate(() => window.fixture.canOpaque()), false);
		assert.deepEqual(await page.evaluate(() => window.fixture.calls()), []);
		assert.deepEqual(await page.evaluate(() => window.fixture.bodyVars()), {});
		assert.equal(await page.evaluate(() => window.fixture.rowPresent()), false);
		assert.deepEqual(fixture.errors, []);
	} finally { await fixture.close(); }
});
