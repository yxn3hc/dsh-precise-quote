/**
 * 读取文件卡片（带行号）收起后：引用从“其余 N 行”前一直选到它后面的第一行时，尾段那一行也要画出来；
 * 主题拦下折叠按钮的点击（先播动画再放行，或放行丢失）时，跳回仍能切换折叠。
 */
import { loadClient } from './load-client.mjs';

const { exports, dom } = loadClient();
const t = exports.__testing;
const proto = Object.getPrototypeOf(dom.document.body);
if (typeof proto.click !== 'function') proto.click = function () { this.dispatch('click', { type: 'click', target: this }); };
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

// README 第 83–94 行；DSH 显示 12 行时收起成：前 4 行、「… 其余 4 行」、后 4 行。
const LINES = [
	[83, '## 来源与协作'], [84, ''], [85, '本项目 Fork 自 dsh-quote-context'], [86, ''],
	[87, '项目由仓库作者维护'], [88, ''], [89, '- Gemini 参与架构'], [90, '- GPT 参与协议'],
	[91, ''], [92, '## 许可证'], [93, ''], [94, '[MIT](LICENSE)'],
];
function line([number, text]) {
	const gutter = el('span', { class: '_gutter_cf6qc_7', 'aria-hidden': 'true' }, [String(number)]);
	return el('div', {}, [gutter, el('span', { class: '_content_x' }, text === '' ? [] : [text])]);
}
function buildRead(collapsed) {
	const rows = LINES.map(line);
	const toggle = el('button', { 'aria-expanded': collapsed ? 'false' : 'true', 'aria-label': collapsed ? '展开其余 4 行' : '收起' }, [collapsed ? '… 其余 4 行' : '收起']);
	const body = el('div', {}, collapsed ? [...rows.slice(0, 4), toggle, ...rows.slice(8)] : [...rows, toggle]);
	const card = el('div', { 'data-read': '' }, [el('div', {}, [el('span', {}, ['md']), el('span', {}, ['README.md'])]), body]);
	const row = el('div', { 'data-chat-anchor-key': 'call:read', 'data-chat-node-key': 'call:read' }, [el('div', {}, [el('span', {}, ['读取 · README.md'])]), card]);
	row.rect = { left: 0, top: 0, width: 800, height: 400 };
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'read-' + (collapsed ? 'c' : 'e') }, [row]);
	dom.document.body.append(root);
	return { root, row, toggle };
}
const textNodes = (node, into = []) => {
	for (const child of node.childNodes) {
		if (child.nodeType === 3) into.push(child);
		else if (child.nodeType === 1) textNodes(child, into);
	}
	return into;
};
function rangeText(row, range) {
	let out = '';
	let on = false;
	for (const node of textNodes(row)) {
		let from = 0;
		if (node === range.startContainer) {
			on = true;
			from = range.startOffset;
		}
		if (!on) continue;
		if (node === range.endContainer) return out + node.nodeValue.slice(from, range.endOffset);
		out += node.nodeValue.slice(from);
	}
	return out;
}
const visibleText = (row) => t.collectTextNodes(row, []).map((n) => n.nodeValue).join('');

// 展开时选：从第 85 行开头选到第 92 行 “## 许可证” 为止（行号不可选，不在选区文字里）。
const expanded = buildRead(false);
const full = visibleText(expanded.row);
const start = full.indexOf('本项目');
const quote = LINES.slice(2, 10).map(([, text]) => text).join('\n');
const anchor = {
	key: 'call:read', nodeKey: 'call:read', start: start, ordinal: 1, total: 1,
	prefix: full.slice(Math.max(0, start - 16), start), suffix: full.slice(full.indexOf('## 许可证') + 6).slice(0, 16),
};

// 1. 收起后：头段（第 85 行）+ 尾段（第 92 行 “## 许可证”），角标挂在「… 其余 4 行」上。
{
	const collapsed = buildRead(true);
	const segs = t.resolveSegmentsForQuote(collapsed.root, anchor, quote, new Map());
	ok(segs !== null && segs.length === 2, '1 收起后画头尾两段（实际 ' + (segs === null ? 'null' : segs.length) + ' 段）');
	ok(rangeText(collapsed.row, segs[0].range).startsWith('本项目'), '1 头段从第 85 行开始');
	ok(rangeText(collapsed.row, segs[1].range) === '## 许可证', '1 尾段正好是 “## 许可证”，不多不少');
	ok(segs.foldHidden === collapsed.toggle, '1 角标挂在折叠按钮上');
}
// 2. 多选一行（到第 94 行）时同样正确。
{
	const collapsed = buildRead(true);
	const longer = LINES.slice(2, 12).map(([, text]) => text).join('\n');
	const segs = t.resolveSegmentsForQuote(collapsed.root, Object.assign({}, anchor, { suffix: '收起' }), longer, new Map());
	ok(segs !== null && segs.length === 2 && rangeText(collapsed.row, segs[1].range).endsWith('[MIT](LICENSE)'), '2 选到第 94 行时尾段到 [MIT](LICENSE)');
}
// 3. 展开状态下仍整段命中。
{
	const segs = t.resolveSegmentsForQuote(expanded.root, anchor, quote, new Map());
	ok(segs !== null && segs.length === 1 && rangeText(expanded.row, segs[0].range).endsWith('## 许可证'), '3 展开时整段命中');
}

// 4. 主题拦下点击、播一段动画后再放行：等动画播完再判断，不误判失败。
{
	const button = el('button', { 'aria-expanded': 'false' }, ['… 其余 4 行']);
	const host = el('div', { 'data-read': '' }, [el('div', {}, [button])]);
	dom.document.body.append(host);
	let animatingUntil = 0;
	host.getAnimations = () => (Date.now() < animatingUntil ? [{ playState: 'running' }] : []);
	button.addEventListener('click', () => {
		animatingUntil = Date.now() + 1500;
		setTimeout(() => button.setAttribute('aria-expanded', 'true'), 1500);
	});
	let finished = false;
	const entry = { button, was: 'false' };
	button.click();
	t.waitFoldStates([entry], true, () => { finished = true; });
	await wait(1200);
	ok(finished === false, '4 动画还在播：继续等，不提前判定失败');
	await wait(700);
	ok(finished === true && button.getAttribute('aria-expanded') === 'true', '4 动画播完后切换成功');
}
// 5. 主题拦下点击后放行丢失（没有动画、状态不变）：补点一次。
{
	const button = el('button', { 'aria-expanded': 'false' }, ['… 其余 4 行']);
	const host = el('div', { 'data-read': '' }, [el('div', {}, [button])]);
	dom.document.body.append(host);
	host.getAnimations = () => [];
	let clicks = 0;
	button.addEventListener('click', () => {
		clicks += 1;
		if (clicks >= 2) button.setAttribute('aria-expanded', 'true');
	});
	let finished = false;
	button.click();
	t.waitFoldStates([{ button, was: 'false' }], true, () => { finished = true; });
	await wait(2200);
	ok(clicks === 2 && finished && button.getAttribute('aria-expanded') === 'true', '5 第一次点击被吞掉：补点一次后切换（共点 ' + clicks + ' 次）');
}
// 6. 正常页面：点了立刻切换，只点一次。
{
	const button = el('button', { 'aria-expanded': 'false' }, ['… 其余 4 行']);
	const host = el('div', { 'data-read': '' }, [el('div', {}, [button])]);
	dom.document.body.append(host);
	let clicks = 0;
	button.addEventListener('click', () => {
		clicks += 1;
		button.setAttribute('aria-expanded', button.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
	});
	let finished = false;
	button.click();
	t.waitFoldStates([{ button, was: 'false' }], true, () => { finished = true; });
	await wait(100);
	ok(finished && clicks === 1, '6 正常切换：不补点');
}

console.log('OK  读取卡片折叠/折叠等待断言:', count, '组');
