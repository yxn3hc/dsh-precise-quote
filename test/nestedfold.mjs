/**
 * 外层折叠收起时，展开体（以及里面的小折叠，如任务清单的「2 项未变化」）都不在页面上；
 * 跳回时先展开外层，等展开体挂载后，还要再把引用所在的小折叠打开，然后精确定位，而不是只闪标题。
 */
import { loadClient } from './load-client.mjs';

const { exports, dom } = loadClient();
const t = exports.__testing;
const proto = Object.getPrototypeOf(dom.document.body);
if (typeof proto.click !== 'function') proto.click = function () { this.dispatch('click', { type: 'click', target: this }); };
if (typeof proto.appendChild !== 'function') proto.appendChild = function (node) { this.append(node); return node; };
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
const toastText = () => {
	const nodes = dom.document.querySelectorAll('[role="status"]');
	return nodes.length === 0 ? '' : nodes[nodes.length - 1].textContent;
};

/** 任务清单卡片：DisclosureRow 收起时不渲染展开体，点开后（30ms 后，模拟 React 提交）才挂载。 */
function buildTodoCard(sessionId, { open = false, mountDelay = 30 } = {}) {
	const discRow = el('div', { 'data-disclosure-row': '', role: 'button', 'aria-expanded': open ? 'true' : 'false' }, [
		el('span', {}, ['更新任务清单']), el('span', {}, ['3/3 已完成 更新 1']),
	]);
	const discRoot = el('div', open ? { 'data-open': '' } : {}, [el('div', { 'data-disclosure-header': '' }, [discRow])]);
	let details = null;
	const mountBody = () => {
		details = el('details', {}, [
			el('summary', {}, ['2 项未变化']),
			el('ul', {}, [el('li', {}, ['核对插件实际使用的宿主接口和兼容要求']), el('li', {}, ['修正来源表述与协作署名并同步版本要求'])]),
		]);
		discRoot.append(el('div', {}, [
			el('div', {}, ['与上次清单相比']),
			el('ul', {}, [el('li', {}, ['验证测试和文档清单的一致性 进行中 → 已完成'])]),
			details,
		]));
	};
	if (open) mountBody();
	discRow.addEventListener('click', () => {
		if (discRow.getAttribute('aria-expanded') === 'true') return;
		discRow.setAttribute('aria-expanded', 'true');
		discRoot.setAttribute('data-open', '');
		setTimeout(mountBody, mountDelay);
	});
	const row = el('div', { 'data-chat-anchor-key': 'call:todo', 'data-chat-node-key': 'call:todo' }, [discRoot]);
	row.rect = { left: 0, top: 0, width: 800, height: 200 };
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': sessionId }, [el('div', { 'data-chat-flow': '' }, [row])]);
	dom.document.body.append(root);
	return { root, row, discRow, details: () => details };
}

// 在“卡片展开 + 2 项未变化展开”时选中“际使用的宿主”，记下坐标。
const picked = buildTodoCard('todo-pick', { open: true });
picked.details().setAttribute('open', '');
const pickedText = t.collectTextNodes(picked.row, []).map((n) => n.nodeValue).join('');
const quote = '际使用的宿主';
const at = pickedText.indexOf(quote);
const anchor = {
	key: 'call:todo', nodeKey: 'call:todo', start: at, ordinal: 1, total: 1, inBody: true,
	prefix: pickedText.slice(Math.max(0, at - 16), at), suffix: pickedText.slice(at + quote.length, at + quote.length + 16),
};
ok(at > 0, '0 选区存在');

// 1. 卡片展开、小折叠收起：跳回时打开「2 项未变化」并精确命中。
{
	const v = buildTodoCard('todo-open', { open: true });
	t.jumpToAnchor('todo-open', anchor, quote);
	await wait(800);
	ok(v.details().hasAttribute('open'), '1 卡片展开时：「2 项未变化」被打开');
	const segs = t.resolveSegmentsForQuote(v.root, anchor, quote, new Map());
	ok(segs !== null && segs.length === 1, '1 精确命中原文');
}
// 2. 卡片收起：先展开卡片，等展开体挂载，再打开「2 项未变化」，精确命中，不提示无法定位。
{
	const v = buildTodoCard('todo-closed', { open: false });
	t.jumpToAnchor('todo-closed', anchor, quote);
	await wait(1500);
	ok(v.discRow.getAttribute('aria-expanded') === 'true', '2 卡片被展开');
	ok(v.details() !== null && v.details().hasAttribute('open'), '2 卡片收起时：展开后「2 项未变化」也被打开');
	const segs = t.resolveSegmentsForQuote(v.root, anchor, quote, new Map());
	ok(segs !== null && segs.length === 1, '2 精确命中原文（不是只闪标题）');
	ok(!toastText().includes('无法定位'), '2 没有提示无法定位');
}
// 3. 展开体挂载得很慢（0.4 秒）：照样等到，再打开小折叠。
{
	const v = buildTodoCard('todo-slow', { open: false, mountDelay: 400 });
	t.jumpToAnchor('todo-slow', anchor, quote);
	await wait(2000);
	ok(v.details() !== null && v.details().hasAttribute('open'), '3 展开体挂载慢时也能打开「2 项未变化」');
}

console.log('OK  外层展开后打开内层小折叠断言:', count, '组');
