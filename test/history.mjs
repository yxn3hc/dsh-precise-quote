/**
 * 原消息还没加载（长对话只加载最近一段）：跳回时自动点“加载更早的消息”，一页页往前找；
 * 找到就精确跳回，到对话开头仍没有就提示无法定位；只按行键找，不会落到别处同样的文字上。
 */
import { loadClient } from './load-client.mjs';

const { exports, dom } = loadClient();
const t = exports.__testing;
// 垫片补两个浏览器自带的方法：click() 与 appendChild()（插件的提示条用到）。
const proto = Object.getPrototypeOf(dom.document.body);
if (typeof proto.click !== 'function') proto.click = function () { this.dispatch('click', { type: 'click', target: this }); };
if (typeof proto.appendChild !== 'function') proto.appendChild = function (node) { this.append(node); return node; };
let count = 0;
const ok = (condition, label) => {
	count += 1;
	if (!condition) throw new Error(label);
};
const el = (tag, attrs = {}, kids = []) => {
	const node = dom.document.createElement(tag);
	for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
	for (const kid of kids) node.append(typeof kid === 'string' ? dom.document.createTextNode(kid) : kid);
	return node;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const toastText = () => {
	// 垫片里 node.id 不会写成属性，每次提示都会新建一个节点：取最后一个。
	const nodes = dom.document.querySelectorAll('[role="status"]');
	return nodes.length === 0 ? '' : nodes[nodes.length - 1].textContent;
};

/** 一个会话：最近一页已加载；更早的 pages 页每点一次加载一页（120ms 后出现）。 */
function buildSession(sessionId, olderPages) {
	const flow = el('div', { 'data-chat-flow': '' });
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': sessionId }, [flow]);
	const edge = el('div', { 'data-chat-history': 'more' });
	const button = el('button', {}, ['加载更早的消息']);
	let clicks = 0;
	button.addEventListener('click', () => {
		clicks += 1;
		const page = olderPages.shift();
		setTimeout(() => {
			if (page !== undefined) {
				const anchorRow = flow.childNodes[1] || null;
				for (const [key, text] of page.slice().reverse()) {
					const row = el('div', { 'data-chat-anchor-key': key, 'data-chat-node-key': key }, [el('p', {}, [text])]);
					row.rect = { left: 0, top: 0, width: 800, height: 40 };
					flow.insertBefore(row, anchorRow === null ? null : flow.childNodes[1]);
				}
			}
			if (olderPages.length === 0) button.setAttribute('disabled', '');
		}, 120);
	});
	edge.append(button);
	flow.append(edge);
	const latest = el('div', { 'data-chat-anchor-key': 'k:latest', 'data-chat-node-key': 'k:latest' }, [el('p', {}, ['最近一条：同样的一句话。'])]);
	latest.rect = { left: 0, top: 0, width: 800, height: 40 };
	flow.append(latest);
	dom.document.body.append(root);
	return { root, flow, button, clicks: () => clicks };
}

const anchorOf = (key) => ({ key, nodeKey: key, start: 3, ordinal: 1, total: 1, prefix: '第三页', suffix: '在这里。' });

// 1. 原消息在第 3 页：自动点 3 次后找到并跳回；最近一条里同样的文字不受干扰。
{
	const s = buildSession('h1', [
		[['k:p1', '第一页的内容']],
		[['k:p2', '第二页的内容']],
		[['k:p3', '第三页同样的一句话在这里。']],
		[['k:p4', '第四页的内容']],
	]);
	ok(t.jumpToAnchor('h1', anchorOf('k:p3'), '同样的一句话') === true, '1 开始往前加载');
	ok(toastText().includes('加载更早的消息'), '1 提示正在加载');
	await wait(2000);
	ok(s.clicks() === 3, '1 加载到第 3 页就停，不多翻（实际 ' + s.clicks() + ' 次）');
	ok(s.flow.querySelector('[data-chat-anchor-key="k:p3"]') !== null, '1 原消息已加载出来');
	ok(!toastText().includes('无法定位'), '1 找到后不提示无法定位');
}

// 2. 翻到对话开头仍没有：提示无法定位，不跳到最近一条里同样的文字。
{
	const s = buildSession('h2', [[['k:q1', '第一页']], [['k:q2', '第二页']]]);
	t.jumpToAnchor('h2', anchorOf('k:gone'), '同样的一句话');
	await wait(2000);
	ok(s.clicks() === 2, '2 翻到开头为止（实际 ' + s.clicks() + ' 次）');
	ok(toastText().includes('无法定位'), '2 到开头仍找不到：提示无法定位');
}

// 3. 没有更早的消息（按钮禁用）：直接提示，不去点。
{
	const s = buildSession('h3', []);
	s.button.setAttribute('disabled', '');
	ok(t.jumpToAnchor('h3', anchorOf('k:none'), '同样的一句话') === false, '3 没有更早的消息时直接返回找不到');
	ok(s.clicks() === 0, '3 不去点禁用的按钮');
}

// 4. 引用来自另一个会话（不在页面上）：不去点当前会话的加载按钮。
{
	const s = buildSession('h4', [[['k:r1', '第一页']]]);
	t.jumpToAnchor('other-session', anchorOf('k:r1'), '第一页');
	await wait(500);
	ok(s.clicks() === 0, '4 不会去点别的会话的加载按钮');
}

// 5. 新的跳回取消旧的历史查找。
{
	const s = buildSession('h5', [[['k:s1', 'a']], [['k:s2', 'b']], [['k:s3', 'c']], [['k:s4', 'd']]]);
	t.jumpToAnchor('h5', anchorOf('k:s4'), 'd');
	await wait(150);
	t.jumpToAnchor('h5', anchorOf('k:latest'), '最近一条');
	const clicksAfterCancel = s.clicks();
	await wait(1500);
	ok(s.clicks() === clicksAfterCancel, '5 新的跳回会取消正在进行的历史查找');
}

console.log('OK  历史加载断言:', count, '组');
