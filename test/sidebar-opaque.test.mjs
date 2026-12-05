import test from 'node:test';
import assert from 'node:assert/strict';
import {
	SIDEBAR_OPAQUE_SOURCE,
	SIDEBAR_OPAQUE_TOKENS,
	readHostPlatform,
	sidebarOpaqueSupported,
} from '../lib/sidebar-opaque.js';

const TOKEN_NAMES = [
	'--dsw-specific-sidebar-tint',
	'--dsw-specific-sidebar-wash-top',
	'--dsw-specific-sidebar-wash-top-clear',
	'--dsw-specific-sidebar-wash-bottom',
	'--dsw-specific-sidebar-wash-bottom-clear',
];

test('覆盖载荷：5 个 token，每个都给 light/dark 一对非空字符串（避免官方 TypeError）', () => {
	assert.deepEqual(Object.keys(SIDEBAR_OPAQUE_TOKENS).sort(), [...TOKEN_NAMES].sort());
	for (const name of TOKEN_NAMES) {
		const pair = SIDEBAR_OPAQUE_TOKENS[name];
		assert.equal(typeof pair, 'object');
		assert.equal(typeof pair.light, 'string');
		assert.equal(typeof pair.dark, 'string');
		assert.notEqual(pair.light.trim(), '', `${name}.light 不能为空`);
		assert.notEqual(pair.dark.trim(), '', `${name}.dark 不能为空`);
	}
});

test('覆盖载荷：tint 引用官方填充色（随配色解析），四个 wash 全部透明', () => {
	assert.deepEqual(SIDEBAR_OPAQUE_TOKENS['--dsw-specific-sidebar-tint'], {
		light: 'var(--dsw-specific-sidebar-fill)',
		dark: 'var(--dsw-specific-sidebar-fill)',
	});
	for (const name of TOKEN_NAMES.slice(1)) {
		assert.deepEqual(SIDEBAR_OPAQUE_TOKENS[name], { light: 'transparent', dark: 'transparent' });
	}
});

test('source 以包名开头，且不同插件不会撞层', () => {
	assert.match(SIDEBAR_OPAQUE_SOURCE, /^@ycet\/dsh-session-plus\//);
});

test('生效条件：只有 macOS 桌面端 + 提供 overrideTokens 才为真', () => {
	assert.equal(sidebarOpaqueSupported({ platform: 'darwin', hasOverrideTokens: true }), true);
	assert.equal(sidebarOpaqueSupported({ platform: 'darwin', hasOverrideTokens: false }), false);
	assert.equal(sidebarOpaqueSupported({ platform: 'darwin' }), false, '缺 hasOverrideTokens 视为不支持');
	assert.equal(sidebarOpaqueSupported({ platform: 'win32', hasOverrideTokens: true }), false);
	assert.equal(sidebarOpaqueSupported({ platform: 'linux', hasOverrideTokens: true }), false);
	assert.equal(sidebarOpaqueSupported({ hasOverrideTokens: true }), false, 'Web 端没有 data-platform');
	for (const input of [undefined, null, 0, 'darwin', []]) {
		assert.equal(sidebarOpaqueSupported(input), false);
	}
});

test('平台读取：无 DOM 返回 undefined，伪 root 按 dataset.platform 返回', () => {
	const original = globalThis.document;
	globalThis.document = undefined;
	try {
		assert.equal(readHostPlatform(), undefined);
	} finally {
		globalThis.document = original;
	}
	assert.equal(readHostPlatform({ dataset: { platform: 'darwin' } }), 'darwin');
	assert.equal(readHostPlatform({ dataset: { platform: '' } }), undefined);
	assert.equal(readHostPlatform({ dataset: {} }), undefined);
	assert.equal(readHostPlatform({}), undefined);
	assert.equal(readHostPlatform(null), undefined);
});

test('平台读取：默认从 document.documentElement 取，非对象安全退化', () => {
	const original = globalThis.document;
	globalThis.document = { documentElement: { dataset: { platform: 'win32' } } };
	try {
		assert.equal(readHostPlatform(), 'win32');
	} finally {
		globalThis.document = original;
	}
});
