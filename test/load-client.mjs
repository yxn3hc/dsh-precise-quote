/**
 * 在 Node 里加载 client 半的 ModuleLoader bundle。
 * 不启动浏览器：用 test/dom.mjs 的最小 DOM 垫片，只调用纯函数/渲染函数。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createDom } from './dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** react 轻量桩：支持 useRef/useEffect/useState 与 VNode createElement，供离线测试验证组件树。 */
const reactStub = {
	useRef: (value) => ({ current: value }),
	useEffect: () => undefined,
	useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
	createElement: (type, props, ...children) => ({
		type,
		props: props ?? {},
		children: children.flat().filter((child) => child !== null && child !== undefined && child !== false),
	}),
};

export function loadClient(options = {}) {
	const dom = createDom();
	const registrations = [];
	const window = {
		__ModuleLoader__: { load: (registration) => registrations.push(registration) },
		innerWidth: 1200,
		innerHeight: 800,
		addEventListener: () => {},
		removeEventListener: () => {},
		visualViewport: { width: 1200, height: 800, offsetLeft: 0, offsetTop: 0 },
	};
	const context = {
		window,
		document: dom.document,
		navigator: dom.navigator,
		localStorage: dom.localStorage,
		getComputedStyle: options.getComputedStyle || dom.getComputedStyle,
		MutationObserver: dom.MutationObserver,
		KeyboardEvent: dom.KeyboardEvent,
		Element: dom.Element,
		btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
		atob: (value) => Buffer.from(value, 'base64').toString('binary'),
		// 浏览器里真实存在；垫片按原样转义，让 data-chat-*-key 的查找路径能在测试中跑通。
		CSS: { escape: (value) => String(value) },
		TextEncoder,
		TextDecoder,
		console,
		setTimeout,
		clearTimeout,
		queueMicrotask,
	};
	const source = readFileSync(join(here, '..', 'lib', 'client.js'), 'utf8');
	runInNewContext(source, context, { filename: 'lib/client.js' });
	const registration = registrations[0];
	if (registration === undefined) throw new Error('client bundle 没有调用 __ModuleLoader__.load');
	if (registration.id !== 'dsh-precise-quote') throw new Error('module id 不对: ' + registration.id);
	const exports = registration.factory((specifier) => {
		if (specifier === 'react') return reactStub;
		throw new Error('unexpected require: ' + specifier);
	});
	return { exports, dom, window };
}
