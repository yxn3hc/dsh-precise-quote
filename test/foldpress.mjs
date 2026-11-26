/**
 * 替用户按折叠按钮：页面或主题拦下点击、先播动画再放行（动画期间再来的点击会排队、放行时一起补发）时，
 * 插件只按一次、等动画播完；只有点击真的丢了才补点一次；不会因为多点而把折叠来回切两次。
 * 宿主是 React 时直接调用按钮自己的点击处理，完全不经过主题的拦截。
 */
import { loadClient } from './load-client.mjs';

const { exports, dom, window } = loadClient();
const t = exports.__testing;
let count = 0;
const ok = (condition, label) => {
	count += 1;
	if (!condition) throw new Error(label);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const el = (tag, attrs = {}, kids = []) => {
	const node = dom.document.createElement(tag);
	for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
	for (const kid of kids) node.append(typeof kid === 'string' ? dom.document.createTextNode(kid) : kid);
	return node;
};

// 垫片没有事件传播：这里补一个最小的“window 捕获 → 主题的文档捕获 → 按钮自己”的点击顺序。
const windowCapture = [];
window.addEventListener = (type, fn) => { if (type === 'click') windowCapture.push(fn); };
window.removeEventListener = (type, fn) => { const i = windowCapture.indexOf(fn); if (i !== -1) windowCapture.splice(i, 1); };
let themeCapture = null;
const proto = Object.getPrototypeOf(dom.document.body);
proto.click = function () {
	const event = { type: 'click', target: this, stopped: false, stopPropagation() { this.stopped = true; } };
	for (const fn of [...windowCapture]) fn(event);
	if (themeCapture !== null) themeCapture(event);
	if (!event.stopped) this.dispatch('click', event);
};

/**
 * 一个像主题那样拦截折叠按钮的模拟：拦下点击，播 roll 毫秒的动画（getAnimations 可见与否可选），
 * 播完补发原点击，再补发动画期间排队的点击。mode='lost'：动画后不补发原点击（被弄丢）。
 */
function installTheme(host, { roll = 400, visible = true, mode = 'normal' } = {}) {
	let shutting = false;
	let queued = null;
	let replaying = false;
	let animatingUntil = 0;
	host.getAnimations = () => (visible && Date.now() < animatingUntil ? [{ playState: 'running' }] : []);
	const state = { intercepted: 0, lostOnce: mode === 'lost' };
	themeCapture = (event) => {
		if (replaying) return;
		const button = event.target;
		if (!button.hasAttribute || !button.hasAttribute('aria-expanded')) return;
		event.stopPropagation();
		if (shutting) {
			queued = button;
			return;
		}
		state.intercepted += 1;
		shutting = true;
		animatingUntil = Date.now() + roll;
		const drop = state.lostOnce;
		state.lostOnce = false;
		setTimeout(() => {
			shutting = false;
			if (!drop) {
				replaying = true;
				button.click();
				replaying = false;
			}
			const next = queued;
			queued = null;
			if (next !== null) next.click();
		}, roll);
	};
	return state;
}

function buildToggle() {
	const button = el('button', { 'aria-expanded': 'false', 'aria-label': '展开其余 4 行' }, ['… 其余 4 行']);
	let toggles = 0;
	button.addEventListener('click', () => {
		toggles += 1;
		const open = button.getAttribute('aria-expanded') === 'true';
		button.setAttribute('aria-expanded', open ? 'false' : 'true');
		button.textContent = open ? '… 其余 4 行' : '收起';
	});
	const card = el('div', { 'data-read': '' }, [el('div', {}, [el('div', {}, ['83']), el('div', {}, ['84']), button, el('div', {}, ['91'])])]);
	const row = el('div', { 'data-chat-anchor-key': 'call:r', 'data-chat-node-key': 'call:r' }, [card]);
	row.rect = { left: 0, top: 0, width: 800, height: 300 };
	button.rect = { left: 0, top: 100, width: 100, height: 20 };
	dom.document.body.append(row);
	return { button, row, toggles: () => toggles };
}
function press(button) {
	return new Promise((resolve) => t.pressFolds([{ button, was: button.getAttribute('aria-expanded') }], true, resolve));
}

// 1. 主题播 0.4 秒动画后放行：只按一次，切换成功。
{
	const v = buildToggle();
	const theme = installTheme(v.row, { roll: 400 });
	const done = press(v.button);
	await wait(3000);
	const changed = await done;
	ok(changed.length === 1 && v.button.getAttribute('aria-expanded') === 'true', '1 切换成功');
	ok(theme.intercepted === 1 && v.toggles() === 1, '1 只按了一次（拦截 ' + theme.intercepted + ' 次，切换 ' + v.toggles() + ' 次）');
}
// 2. 动画很长（1.8 秒，超过以前的 1 秒窗口）：动画期间不补点，播完后切换成功。
{
	const v = buildToggle();
	const theme = installTheme(v.row, { roll: 1800 });
	const done = press(v.button);
	await wait(4000);
	const changed = await done;
	ok(changed.length === 1 && v.button.getAttribute('aria-expanded') === 'true' && v.toggles() === 1, '2 长动画：等播完，切换一次');
	ok(theme.intercepted === 1, '2 动画期间没有补点（拦截 ' + theme.intercepted + ' 次）');
}
// 3. 点击被弄丢（动画播完却没放行）：安静一阵后补点一次，切换成功，且只切换一次。
{
	const v = buildToggle();
	const theme = installTheme(v.row, { roll: 400, mode: 'lost' });
	const done = press(v.button);
	await wait(5000);
	const changed = await done;
	ok(changed.length === 1 && v.button.getAttribute('aria-expanded') === 'true', '3 丢失后补点，切换成功');
	ok(theme.intercepted === 2 && v.toggles() === 1, '3 只补点一次，最终只切换一次（拦截 ' + theme.intercepted + ' 次，切换 ' + v.toggles() + ' 次）');
}
// 4. 页面正在播别的动画（例如外层刚展开）：先等安静再按，按下不会被排进主题的队列、来回切两次。
{
	const v = buildToggle();
	const theme = installTheme(v.row, { roll: 400 });
	// 外层展开动画还要播 0.6 秒
	const outerUntil = Date.now() + 600;
	const base = v.row.getAnimations;
	v.row.getAnimations = () => (Date.now() < outerUntil ? [{ playState: 'running' }] : base());
	const done = press(v.button);
	await wait(400);
	ok(theme.intercepted === 0, '4 外层动画期间还没按');
	await wait(3000);
	await done;
	ok(v.button.getAttribute('aria-expanded') === 'true' && v.toggles() === 1, '4 安静后按一次，切换一次');
}
// 5. 主题补发时连带补发别人的点击（看到了别人的点击）：不再补点。
{
	const v = buildToggle();
	installTheme(v.row, { roll: 400, visible: false, mode: 'lost' });
	const done = press(v.button);
	await wait(200);
	// 用户自己又点了一下（主题此时还在拦截，排进队列，放行时补发）
	v.button.click();
	await wait(4000);
	await done;
	ok(v.toggles() <= 1, '5 看到别人的点击后不补点，不会来回切（切换 ' + v.toggles() + ' 次）');
}
// 6. 普通页面（不拦截）：立刻切换，只按一次。
{
	themeCapture = null;
	const v = buildToggle();
	const done = press(v.button);
	await wait(500);
	const changed = await done;
	ok(changed.length === 1 && v.toggles() === 1, '6 普通页面只按一次');
}

// 7. 宿主是 React、主题把点击拦下并弄丢：直接调用按钮自己的点击处理，不经过拦截，只切换一次。
{
	const v = buildToggle();
	const theme = installTheme(v.row, { roll: 400, mode: 'lost' });
	let handled = 0;
	v.button['__reactProps$test'] = {
		onClick: (event) => {
			handled += 1;
			event.stopPropagation();
			v.button.setAttribute('aria-expanded', v.button.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
		},
	};
	const done = press(v.button);
	await wait(1000);
	const changed = await done;
	ok(changed.length === 1 && v.button.getAttribute('aria-expanded') === 'true', '7 直接调用点击处理后切换成功');
	ok(handled === 1 && theme.intercepted === 0, '7 只调用一次，主题没有拦到（调用 ' + handled + ' 次，拦截 ' + theme.intercepted + ' 次）');
	// 还原也一样
	const back = new Promise((resolve) => t.pressFolds([{ button: v.button, was: 'false' }], false, resolve));
	await wait(500);
	await back;
	ok(v.button.getAttribute('aria-expanded') === 'false' && handled === 2, '7 还原同样直接调用，一次到位');
}

console.log('OK  替用户按折叠按钮断言:', count, '组');
