/**
 * 跨消息引用经过「… 其余 N 行」与搜索结果按文件收起：只画看得见且真被选中的部分，
 * 原文被藏起来时角标挂到折叠按钮/文件头，跳回时按阶段切回引用时的状态。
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

// 两个文件：a.js 18 条（100–117）、b.js 2 条；文件头各一行，共 22 行；DSH 最多 16 行：
// 收起时前 8 行（a.js 头 + 100–106）、「… 其余 6 行」（107–112）、后 8 行（113–117 + b.js 头 + 2 条）。
const files = [
	{ path: 'lib/a.js', lines: Array.from({ length: 18 }, (_, i) => ({ num: 100 + i, text: 'alpha ' + (i + 1) + ' text' })) },
	{ path: 'lib/b.js', lines: [{ num: 7, text: 'beta one' }, { num: 9, text: 'beta two' }] },
];
let sessionSeq = 0;
function buildView({ capped = false, collapsedFiles = [] } = {}) {
	const rows = [];
	files.forEach((file, index) => {
		const isCollapsed = collapsedFiles.includes(index);
		rows.push(el('div', {}, [el('button', { 'aria-expanded': isCollapsed ? 'false' : 'true' }, [el('span', {}, [file.path]), el('span', {}, [String(file.lines.length)])])]));
		if (!isCollapsed) for (const line of file.lines) rows.push(el('div', {}, [el('div', {}, [el('span', {}, [line.num + ': ']), line.text])]));
	});
	let toggle = null;
	let bodyKids = rows;
	const hidden = rows.length - 16;
	if (hidden > 0) {
		toggle = el('button', { 'aria-expanded': capped ? 'false' : 'true', 'aria-label': capped ? '展开其余 ' + hidden + ' 行' : '收起' }, [capped ? '… 其余 ' + hidden + ' 行' : '收起']);
		bodyKids = capped ? [...rows.slice(0, 8), toggle, ...rows.slice(rows.length - 8)] : [...rows, toggle];
	}
	const card = el('div', { 'data-search': 'matches' }, [el('div', {}, [el('span', {}, ['20 处匹配 · 2 个文件']), el('button', {}, ['复制'])]), el('div', {}, bodyKids)]);
	const row = el('div', { 'data-chat-anchor-key': 'call:s', 'data-chat-node-key': 'call:s' }, [el('div', {}, [el('span', {}, ['搜索文件内容 · alpha'])]), card]);
	const before = el('div', { 'data-chat-anchor-key': 'msg:a', 'data-chat-node-key': 'msg:a' }, [el('p', {}, ['前一条回复的最后一句。'])]);
	const after = el('div', { 'data-chat-anchor-key': 'msg:c', 'data-chat-node-key': 'msg:c' }, [el('p', {}, ['后一条回复的第一句。'])]);
	for (const node of [row, before, after]) node.rect = { left: 0, top: 0, width: 800, height: 40 };
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': 's' + (sessionSeq += 1) }, [before, row, after]);
	dom.document.body.append(root);
	const headers = files.map((_, index) => row.querySelectorAll('[aria-expanded]').find((b) => !b.hasAttribute('aria-label') && b.textContent.startsWith(files[index].path)) || null);
	return { root, row, before, after, toggle, headers };
}
const textNodes = (node, into = []) => {
	for (const child of node.childNodes) {
		if (child.nodeType === 3) into.push(child);
		else if (child.nodeType === 1) textNodes(child, into);
	}
	return into;
};
const textOf = (node) => textNodes(node).map((n) => n.nodeValue).join('');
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
const pieces = (view, segs) => (segs || []).map((s) => (s.row === view.before ? 'A|' : s.row === view.after ? 'C|' : 'S|') + rangeText(s.row, s.range));
const cardPieces = (view, segs) => (segs || []).filter((s) => s.row === view.row).map((s) => rangeText(s.row, s.range));

/** 在 sel 视图里跨消息选区：从前一条第 6 个字起，到 endRow 的 endText 结束（endRow 为卡片时按文字定位）。 */
function crossSelect(sel, endText, endIn) {
	const aText = textOf(sel.before);
	const start = aText.indexOf('最后一句。');
	const rowText = textOf(sel.row);
	let quote;
	let endKey;
	let endOffset;
	if (endIn === 'card') {
		endOffset = rowText.indexOf(endText) + endText.length;
		quote = aText.slice(start) + '\n' + rowText.slice(0, endOffset);
		endKey = 'call:s';
	} else {
		const cText = textOf(sel.after);
		endOffset = cText.indexOf(endText) + endText.length;
		quote = aText.slice(start) + '\n' + rowText + '\n' + cText.slice(0, endOffset);
		endKey = 'msg:c';
	}
	const endFull = endIn === 'card' ? rowText : textOf(sel.after);
	const anchor = t.decodeRef(t.encodeRef({
		key: 'msg:a', nodeKey: 'msg:a', endKey: endKey, endNodeKey: endKey, start: start, end: endOffset, ordinal: 1, total: 1,
		prefix: aText.slice(Math.max(0, start - 16), start), suffix: endFull.slice(endOffset, endOffset + 16),
	})).a;
	return { quote, anchor };
}

// A1. 展开时选、结尾落在被藏起来的中间行，现在收起：卡片只画到按钮前；角标挂到按钮；跳回先点开。
{
	const { quote, anchor } = crossSelect(buildView(), '111: alpha 12 text', 'card');
	const now = buildView({ capped: true });
	const segs = t.resolveSegmentsForQuote(now.root, anchor, quote, new Map());
	const card = cardPieces(now, segs);
	ok(card.length === 1 && card[0].endsWith('106: alpha 7 text') && !card[0].includes('其余'), 'A1 卡片只画到「… 其余」按钮前，不得落到尾部');
	ok(segs.foldHidden === now.toggle, 'A1 角标挂到折叠按钮');
	ok(firstFlips(segs, [now.before, now.row], quote)[0] === now.toggle, 'A1 跳回先点开折叠');
}
// A2. 展开时选、结尾落在尾部可见行，现在收起：头段 + 尾段，中间不画、按钮文字不画。
{
	const { quote, anchor } = crossSelect(buildView(), '116: alpha 17 text', 'card');
	const now = buildView({ capped: true });
	const card = cardPieces(now, t.resolveSegmentsForQuote(now.root, anchor, quote, new Map()));
	ok(card.length === 2 && card[0].endsWith('106: alpha 7 text') && card[1].startsWith('113: alpha 14') && card[1].endsWith('116: alpha 17 text'), 'A2 头尾两段，结尾精确');
}
// A3. 收起时选、结尾落在尾部行，现在展开：只画引用里真有的头尾两段。
{
	const { quote, anchor } = crossSelect(buildView({ capped: true }), '116: alpha 17 text', 'card');
	const now = buildView();
	const segs = t.resolveSegmentsForQuote(now.root, anchor, quote, new Map());
	const card = cardPieces(now, segs);
	ok(card.length === 2 && card[0].endsWith('106: alpha 7 text') && card[1].startsWith('113: alpha 14') && card[1].endsWith('116: alpha 17 text'), 'A3 展开后只画头尾两段');
	ok(firstFlips(segs, [now.before, now.row], quote)[0] === now.toggle, 'A3 跳回点「收起」还原');
}
// A4. 状态没变：与原逻辑一致，整段照画。
{
	const sel = buildView();
	const { quote, anchor } = crossSelect(sel, '111: alpha 12 text', 'card');
	const segs = t.resolveSegmentsForQuote(sel.root, anchor, quote, new Map());
	const card = cardPieces(sel, segs);
	ok(card.length === 1 && card[0].endsWith('111: alpha 12 text'), 'A4 状态一致时整段命中');
	ok(t.foldFlipStages(segs, [sel.before, sel.row], quote).length === 0, 'A4 状态一致时跳回不切换');
}
// B1. 展开时选、横跨整张卡片，现在收起：卡片画头尾两段，不涂「… 其余」按钮；角标挂到按钮。
{
	const { quote, anchor } = crossSelect(buildView(), '后一条回复', 'after');
	const now = buildView({ capped: true });
	const segs = t.resolveSegmentsForQuote(now.root, anchor, quote, new Map());
	const card = cardPieces(now, segs);
	ok(card.length === 2 && !card.some((p) => p.includes('其余')), 'B1 不涂「… 其余」按钮文字');
	ok(card[1].endsWith('9: beta two'), 'B1 尾段到卡片末尾的匹配行');
	ok(pieces(now, segs).some((p) => p === 'C|后一条回复'), 'B1 后一条照常画');
	ok(segs.foldHidden === now.toggle, 'B1 角标挂到折叠按钮');
}
// B2. 收起时选、横跨整张卡片，现在展开：中间那 6 行和「收起」不画。
{
	const { quote, anchor } = crossSelect(buildView({ capped: true }), '后一条回复', 'after');
	const now = buildView();
	const segs = t.resolveSegmentsForQuote(now.root, anchor, quote, new Map());
	const card = cardPieces(now, segs);
	ok(card.length === 2 && card[0].endsWith('106: alpha 7 text') && card[1].startsWith('113: alpha 14') && card[1].endsWith('9: beta two'), 'B2 只画头尾两段');
	ok(!card.join('').includes('108: alpha 9') && !card.join('').includes('收起'), 'B2 中间行与「收起」不画');
}
// C1. 单条：引用 b.js 的一行后把 b.js 收起：不画正文，角标挂到 b.js 文件头，跳回先展开它。
{
	const sel = buildView();
	const full = textOf(sel.row);
	const at = full.indexOf('beta two');
	const anchor = { key: 'call:s', nodeKey: 'call:s', start: at, ordinal: 1, total: 1, prefix: full.slice(at - 16, at), suffix: full.slice(at + 8, at + 24) };
	const now = buildView({ collapsedFiles: [1] });
	const segs = t.resolveSegmentsForQuote(now.root, anchor, 'beta two', new Map());
	ok(segs !== null && segs.length === 0 && segs.foldHidden === now.headers[1], 'C1 角标挂到 b.js 文件头');
	ok(firstFlips(segs, [now.row], 'beta two')[0] === now.headers[1], 'C1 跳回先展开 b.js');
}
// C2. 跨消息：展开时选、经过 b.js，之后 b.js 收起：卡片画到 b.js 文件头为止，后一条照画。
{
	const { quote, anchor } = crossSelect(buildView(), '后一条回复', 'after');
	const now = buildView({ collapsedFiles: [1] });
	const segs = t.resolveSegmentsForQuote(now.root, anchor, quote, new Map());
	const card = cardPieces(now, segs);
	ok(card.length >= 1 && card[0].endsWith('lib/b.js2') && !card.join('').includes('beta'), 'C2 卡片画到 b.js 文件头（之后只有当时也选中的「收起」）');
	ok(segs.foldHidden === now.headers[1], 'C2 角标挂到 b.js 文件头');
	ok(pieces(now, segs).includes('C|后一条回复'), 'C2 后一条照常画');
}
// C3. 跨消息：b.js 收起时选，现在展开：b.js 的两行不画。
{
	const { quote, anchor } = crossSelect(buildView({ collapsedFiles: [1] }), '后一条回复', 'after');
	const now = buildView();
	const segs = t.resolveSegmentsForQuote(now.root, anchor, quote, new Map());
	const card = cardPieces(now, segs).join('');
	ok(!card.includes('beta one') && !card.includes('beta two') && card.includes('lib/b.js'), 'C3 展开后不画当时没选的 b.js 匹配行');
	ok(firstFlips(segs, [now.before, now.row], quote)[0] === now.headers[1], 'C3 跳回收起 b.js 还原');
}
// D. 找不到原文时的阶段：先展开收起的文件分组，再试头尾折叠。
{
	const now = buildView({ capped: true, collapsedFiles: [1] });
	const stages = t.foldFlipStages(null, [now.row], 'nowhere');
	ok(stages.length === 2 && stages[0][0] === now.headers[1] && stages[1][0] === now.toggle, 'D 阶段顺序：文件分组 → 头尾折叠');
}

console.log('OK  跨消息折叠/文件分组断言:', count, '组');
