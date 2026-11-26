/**
 * 头尾折叠（「… 其余 N 行」）回归：折叠把原文藏起来时不得落到别处的同文字；
 * 横跨折叠的引用只画看得见的头尾两段，角标挂到折叠按钮；跳回时知道该切换哪个按钮。
 */
import { loadClient } from './load-client.mjs';

const { exports, dom } = loadClient();
const t = exports.__testing;
const firstFlips = (segs, rows, quote) => t.foldFlipStages(segs, rows, quote)[0] || [];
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

// 20 条匹配 + 1 个文件头 = 21 行；DSH 默认最多 16 行：收起时显示前 8 行、「… 其余 5 行」、后 8 行。
const lines = [];
for (let n = 1; n <= 20; n += 1) lines.push({ num: 5200 + n * 3, text: 'line ' + n + ' filler text' });
lines[3].text = 'ctx.effect(() => installComposer(), [])';
lines[9].text = 'ctx.effect(() => {'; // 收起时在被藏起来的中间
lines[14].text = 'ctx.effect(() => {'; // 收起时在尾部，仍可见

function buildCard(collapsed, sessionId) {
	const rows = [el('div', {}, [el('button', { 'aria-expanded': 'true' }, [el('span', {}, ['lib/client.js']), el('span', {}, ['20'])])])];
	for (const line of lines) rows.push(el('div', {}, [el('div', {}, [el('span', {}, [line.num + ': ']), line.text])]));
	const hidden = rows.length - 16;
	const toggle = el('button', {
		'aria-expanded': collapsed ? 'false' : 'true',
		'aria-label': collapsed ? '展开其余 ' + hidden + ' 行' : '收起',
	}, [collapsed ? '… 其余 ' + hidden + ' 行' : '收起']);
	const body = el('div', {}, collapsed ? [...rows.slice(0, 8), toggle, ...rows.slice(rows.length - 8)] : [...rows, toggle]);
	const card = el('div', { 'data-search': 'matches' }, [el('div', {}, [el('span', {}, ['21 处匹配 · 1 个文件'])]), body]);
	const row = el('div', { 'data-chat-anchor-key': 'call:s', 'data-chat-node-key': 'call:s' }, [el('div', {}, [el('span', {}, ['搜索文件内容'])]), card]);
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': sessionId }, [row]);
	row.rect = { left: 0, top: 0, width: 800, height: 400 }; // 行可见（垫片默认是零尺寸盒，会被当成隐藏）
	return { root, row, toggle };
}

const textNodes = (node, into = []) => {
	for (const child of node.childNodes) {
		if (child.nodeType === 3) into.push(child);
		else if (child.nodeType === 1) textNodes(child, into);
	}
	return into;
};
const rowText = (row) => textNodes(row).map((node) => node.nodeValue).join('');
function anchorFor(view, quote, occurrence) {
	const full = rowText(view.row);
	let at = -1;
	for (let i = 0; i < occurrence; i += 1) at = full.indexOf(quote, at + 1);
	if (at < 0) throw new Error('测试选区不存在: ' + quote);
	let total = 0;
	for (let p = full.indexOf(quote); p !== -1; p = full.indexOf(quote, p + 1)) total += 1;
	const ctx = (value, fromEnd) => {
		const normalized = value.replace(/[\r\n\t]+/g, ' ');
		return fromEnd ? normalized.slice(-16) : normalized.slice(0, 16);
	};
	return t.decodeRef(t.encodeRef({
		key: 'call:s', nodeKey: 'call:s', start: at, ordinal: occurrence, total: total,
		prefix: ctx(full.slice(Math.max(0, at - 16), at), true),
		suffix: ctx(full.slice(at + quote.length, at + quote.length + 16), false),
	})).a;
}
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
const between = (view, from, to) => {
	const full = rowText(view.row);
	const start = full.indexOf(from);
	return full.slice(start, full.indexOf(to, start) + to.length);
};

const expanded = buildCard(false, 'expanded');
const collapsed = buildCard(true, 'collapsed');
dom.document.body.append(expanded.root, collapsed.root);
const fullOf = (view) => rowText(view.row);

// 1. 展开时引用中间那行的 effect，现在收起：不得落到尾部同样的 ctx.effect 上；角标挂到按钮，跳回时点开。
{
	const anchor = anchorFor(expanded, 'effect', 2);
	const segs = t.resolveSegmentsForQuote(collapsed.root, anchor, 'effect', new Map());
	ok(segs !== null && segs.length === 0, '原文被折叠藏起来时不画正文，更不能画到别处');
	ok(segs.foldHidden === collapsed.toggle, '角标应挂到「… 其余 5 行」按钮');
	ok(firstFlips(segs, [collapsed.row], 'effect')[0] === collapsed.toggle, '跳回时应先点开折叠');
	const same = t.resolveSegmentsForQuote(expanded.root, anchor, 'effect', new Map());
	ok(same !== null && same.length === 1 && rangeText(expanded.row, same[0].range) === 'effect', '展开后应精确命中');
	ok(firstFlips(same, [expanded.row], 'effect').length === 0, '已命中时不切换折叠');
}

// 2. 展开时引用尾部那行的 effect，现在收起：仍然可见，折叠后面从末尾数正好是当时那一处。
{
	const anchor = anchorFor(expanded, 'effect', 3);
	const segs = t.resolveSegmentsForQuote(collapsed.root, anchor, 'effect', new Map());
	ok(segs !== null && segs.length === 1 && segs.foldHidden === undefined, '尾部可见的原文照常命中');
	ok(rangeText(collapsed.row, segs[0].range) === 'effect', '命中的是 effect');
	const lineNode = segs[0].range.startContainer.parentNode.firstChild;
	ok(lineNode.textContent === '5245: ', '命中的是尾部 5245 行，不是被藏起来的 5230 行');
}

// 3. 展开时从第 7 条引用到第 14 条（横跨被藏的中间），现在收起：只画头尾两段，角标挂到按钮。
{
	const quote = between(expanded, '5221: line 7', 'line 14 filler');
	const anchor = anchorFor(expanded, quote, 1);
	const segs = t.resolveSegmentsForQuote(collapsed.root, anchor, quote, new Map());
	ok(segs !== null && segs.length === 2, '应画出头尾两段');
	ok(rangeText(collapsed.row, segs[0].range) === '5221: line 7 filler text', '头段停在折叠按钮前');
	ok(rangeText(collapsed.row, segs[1].range) === '5239: line 13 filler text5242: line 14 filler', '尾段从折叠按钮后开始');
	ok(segs.foldHidden === collapsed.toggle, '中间被藏起来，角标挂到按钮');
}

// 4. 收起时越过「… 其余 5 行」引用，现在展开：只画头尾两段，跳回时点「收起」还原。
{
	const quote = between(collapsed, '5221: line 7', 'line 14 filler');
	const anchor = anchorFor(collapsed, quote, 1);
	const segs = t.resolveSegmentsForQuote(expanded.root, anchor, quote, new Map());
	ok(segs !== null && segs.length === 2 && segs.foldHidden === undefined, '展开后只画引用里真有的头尾两段');
	ok(rangeText(expanded.row, segs[0].range) === '5221: line 7 filler text', '头段正确');
	ok(rangeText(expanded.row, segs[1].range) === '5239: line 13 filler text5242: line 14 filler', '尾段正确');
	ok(firstFlips(segs, [expanded.row], quote)[0] === expanded.toggle, '跳回时应点「收起」还原到引用时的状态');
	const same = t.resolveSegmentsForQuote(collapsed.root, anchor, quote, new Map());
	ok(same !== null && same.length === 1 && rangeText(collapsed.row, same[0].range) === quote, '收起时整段精确命中');
}

// 5. 普通消息里同文字重复：原偏移对不上时宁可不画。
{
	const row = el('div', { 'data-chat-anchor-key': 'm1' }, [el('p', {}, ['alpha beta gamma beta delta'])]);
	const exact = t.rangeForQuote(row, 'beta', { start: 17, ordinal: 2, total: 2, prefix: 'alpha beta gamma ', suffix: ' delta' }, new Map());
	ok(exact !== null && exact.startOffset === 17, '原偏移命中');
	const drift = t.rangeForQuote(row, 'beta', { start: 20, ordinal: 2, total: 2, prefix: 'alpha beta gamma ', suffix: ' delta' }, new Map());
	ok(drift === null, '同样的文字有两处、原偏移对不上：前后文对上也不当证据，不画');
	const lost = t.rangeForQuote(row, 'beta', { start: 40, ordinal: 3, total: 3, prefix: 'omega ', suffix: ' sigma' }, new Map());
	ok(lost === null, '出现次数变少且前后文对不上时不得退到别处');
}

console.log('OK  头尾折叠定位断言:', count, '组');
