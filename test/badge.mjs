/**
 * 序号角标跟着引用结尾走：同一视觉行被拆成几块、几块之间差零点几像素时，
 * 角标不能按几何排序落到标题后面（换成衬线标题、等宽数字等字体时就会这样）。
 */
import { loadClient } from './load-client.mjs';

const { exports, dom } = loadClient();
const t = exports.__testing;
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

/** 让每个文本节点的子范围返回给定矩形（垫片没有排版）。 */
function withRects(table, run) {
	const real = dom.document.createRange.bind(dom.document);
	dom.document.createRange = () => {
		const range = real();
		range.getClientRects = () => {
			const entry = table.get(range.startContainer);
			if (entry === undefined) return [];
			return typeof entry === 'function' ? entry(range.startOffset, range.endOffset) : entry;
		};
		return range;
	};
	try {
		return run();
	} finally {
		dom.document.createRange = real;
	}
}
const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
function rangeOver(startNode, startOffset, endNode, endOffset, common) {
	const range = dom.document.createRange();
	range.setStart(startNode, startOffset);
	range.setEnd(endNode, endOffset);
	range.commonAncestorContainer = common;
	return range;
}

// DSH 折叠头：[标题] [2px 点，左右各 8px] [说明]。标题换了字体后比说明低 0.6px。
function header(titleDrop) {
	const title = el('span', {}, ['上下文注入']);
	const sep = el('span', { 'data-shimmer-decoration': '', 'aria-hidden': 'true' });
	const summary = el('span', {}, ['subagent-settled · Background subagent finished']);
	const row = el('div', { 'data-disclosure-row': '' }, [title, sep, summary]);
	dom.document.body.append(row);
	const rects = new Map([
		[title.firstChild, [box(30, 4 + titleDrop, 65, 17)]],
		[summary.firstChild, [box(113, 4, 320, 17)]],
	]);
	return { row, title, summary, rects };
}

// 1. 标题略低：旧取法（排序后最后一块）落到标题后面；新取法落在说明结尾。
{
	const h = header(0.6);
	withRects(h.rects, () => {
		const range = rangeOver(h.title.firstChild, 0, h.summary.firstChild, h.summary.firstChild.nodeValue.length, h.row);
		const lines = t.mergeSameLineRects(t.textNodeRectsForRange(range));
		ok(lines.length === 2, '1 标题与说明相隔 18px，不合并成一块');
		ok(lines[lines.length - 1].right === 95, '1 （对照）按几何排序，最后一块是标题');
		const anchor = t.badgeAnchorRect(lines);
		ok(anchor.right === 433, '1 角标落在说明结尾');
	});
}
// 2. 标题略高、两者等高：结果一样，不依赖零点几像素的先后。
for (const drop of [-0.6, 0]) {
	const h = header(drop);
	withRects(h.rects, () => {
		const range = rangeOver(h.title.firstChild, 0, h.summary.firstChild, h.summary.firstChild.nodeValue.length, h.row);
		ok(t.badgeAnchorRect(t.mergeSameLineRects(t.textNodeRectsForRange(range))).right === 433, '2 标题偏移 ' + drop + 'px 时角标仍在说明结尾');
	});
}
// 3. 引用只到标题：角标在标题后面（结尾就在那里）。
{
	const h = header(0.6);
	withRects(h.rects, () => {
		const range = rangeOver(h.title.firstChild, 0, h.title.firstChild, 5, h.row);
		ok(t.badgeAnchorRect(t.mergeSameLineRects(t.textNodeRectsForRange(range))).right === 95, '3 引用到标题为止时角标在标题后');
	});
}
// 4. 折行：第一行比第二行长，结尾在第二行中间——角标在第二行结尾处，不在第一行右边。
{
	const p = el('p', {}, ['很长的一段文字一直写到第二行的中间']);
	dom.document.body.append(p);
	const rects = new Map([[p.firstChild, [box(10, 100, 600, 20), box(10, 122, 140, 20)]]]);
	withRects(rects, () => {
		const range = rangeOver(p.firstChild, 0, p.firstChild, p.firstChild.nodeValue.length, p);
		const anchor = t.badgeAnchorRect(t.mergeSameLineRects(t.textNodeRectsForRange(range)));
		ok(anchor.top === 122 && anchor.right === 150, '4 折行时角标在第二行结尾');
	});
}
// 5. 经过裁剪、再合并一次（绘制待发高亮时的实际路径）仍认得结尾。
{
	const h = header(0.6);
	withRects(h.rects, () => {
		const range = rangeOver(h.title.firstChild, 0, h.summary.firstChild, h.summary.firstChild.nodeValue.length, h.row);
		const clipped = t.clipRectsToAncestorScrollboxes(t.mergeSameLineRects(t.textNodeRectsForRange(range)), range, h.row);
		ok(t.badgeAnchorRect(t.mergeSameLineRects(clipped)).right === 433, '5 裁剪与二次合并之后角标仍在说明结尾');
	});
}
// 6. 同一视觉行里，结尾那块的右边缘不是整行最右（例如后面还紧挨着一块更早的文字）：角标贴结尾文字。
{
	const merged = t.mergeSameLineRects([box(10, 0, 100, 18), box(112, 0, 60, 18), box(40, 0, 20, 18)]);
	ok(merged.length === 1 && t.badgeAnchorRect(merged).right === 60, '6 角标贴在结尾文字的右边缘');
}

console.log('OK  角标位置断言:', count, '组');
