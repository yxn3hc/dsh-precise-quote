/**
 * 已发送引用卡片里的文字：原文与批注是消息正文的一部分，可以和普通文字混选、跨消息经过；
 * 标题行不参与定位；原文被 4 行截断藏起来时能识别、跳回时自动展开。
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
const visible = (...nodes) => {
	for (const node of nodes) node.rect = { left: 0, top: 0, width: 800, height: 40 };
};

const BODY = '第一行原文\n第二行原文\n第三行原文\n第四行原文\n第五行原文\n第六行原文末尾';
let seq = 0;
/** 一条已发送的用户消息：引用卡片（标题 + 原文 + 批注）+ 用户自己的问题；前后各一条普通回复。 */
function buildView(title = '引自上文') {
	seq += 1;
	const head = el('span', { class: 'qctx-quote-head' }, [el('span', { class: 'qctx-quote-title' }, [title]), el('button', { class: 'qctx-quote-reveal' }, [])]);
	const body = el('span', { class: 'qctx-quote-body' }, [BODY]);
	const comment = el('span', { class: 'qctx-quote-comment' }, ['批注开头的一句话']);
	const card = el('span', { class: 'qctx-quote-card', 'data-qctx': 'quote', 'data-has-body': 'true' }, [el('span', { class: 'qctx-quote-main' }, [head, body]), comment]);
	const own = el('span', {}, ['用户自己的问题']);
	const row = el('div', { 'data-chat-anchor-key': 'u:1', 'data-chat-node-key': 'u:1' }, [el('div', {}, [card, own])]);
	const before = el('div', { 'data-chat-anchor-key': 'a:0', 'data-chat-node-key': 'a:0' }, [el('p', {}, ['上一条回复的结尾'])]);
	const after = el('div', { 'data-chat-anchor-key': 'a:2', 'data-chat-node-key': 'a:2' }, [el('p', {}, ['下一条回复的开头'])]);
	visible(row, card, body, comment, before, after);
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'card-' + seq }, [before, row, after]);
	dom.document.body.append(root);
	return { root, row, card, head, body, comment, own, before, after };
}
function select(startNode, startOffset, endNode, endOffset, text) {
	const range = {
		startContainer: startNode, startOffset, endContainer: endNode, endOffset,
		commonAncestorContainer: startNode.parentNode,
		getBoundingClientRect: () => ({ left: 1, top: 1, right: 50, bottom: 20, width: 49, height: 19 }),
	};
	dom.document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => range, toString: () => text });
	return t.readSelection();
}
const textNodes = (node, into = []) => {
	for (const child of node.childNodes) {
		if (child.nodeType === 3) into.push(child);
		else if (child.nodeType === 1) textNodes(child, into);
	}
	return into;
};
function rangeText(range) {
	let out = '';
	let on = false;
	for (const node of textNodes(dom.document.body)) {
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
const relocate = (view, found) => t.resolveSegmentsForQuote(view.root, t.decodeRef(t.encodeRef(found.anchor)).a, found.text, new Map());
const bodyAt = (needle) => BODY.indexOf(needle);

// 1. 只选原文：坐标就是消息行坐标，不带卡片序号；跳回精确。
{
	const v = buildView();
	const s = bodyAt('第二行原文');
	const found = select(v.body.firstChild, s, v.body.firstChild, s + 5, '第二行原文');
	ok(found !== null && found.anchor.key === 'u:1' && found.anchor.surface === undefined, '1 原文可引用，坐标是消息行坐标');
	ok(!t.encodeRef(found.anchor).includes('!c'), '1 线格式不再带 !c');
	const segs = relocate(v, found);
	ok(segs !== null && segs.length === 1 && segs[0].range.startContainer === v.body.firstChild && segs[0].range.startOffset === s, '1 跳回落在原文的准确位置');
}
// 2. 从原文选到批注：以前跳回必失败。
{
	const v = buildView();
	const s = bodyAt('第六行');
	const found = select(v.body.firstChild, s, v.comment.firstChild, 4, '第六行原文末尾\n批注开头');
	ok(found !== null, '2 原文→批注可引用');
	const segs = relocate(v, found);
	ok(segs !== null && segs.length === 1, '2 原文→批注能跳回');
	ok(segs[0].range.startContainer === v.body.firstChild && segs[0].range.endContainer === v.comment.firstChild && segs[0].range.endOffset === 4, '2 范围从原文到批注，端点精确');
}
// 3. 从卡片原文一直选到用户自己写的问题：以前直接不能引用。
{
	const v = buildView();
	const s = bodyAt('第六行');
	const found = select(v.body.firstChild, s, v.own.firstChild, 4, '第六行原文末尾\n批注开头的一句话\n用户自己');
	ok(found !== null && found.anchor.endKey === undefined, '3 卡片与普通文字混选可引用（同一条消息）');
	const segs = relocate(v, found);
	ok(segs !== null && segs.length === 1 && segs[0].range.endContainer === v.own.firstChild && segs[0].range.endOffset === 4, '3 混选能跳回，结尾落在用户正文');
}
// 4. 从上一条回复选进卡片原文。
{
	const v = buildView();
	const startNode = v.before.firstChild.firstChild;
	const found = select(startNode, 3, v.body.firstChild, 5, '回复的结尾\n第一行原文');
	ok(found !== null && found.anchor.key === 'a:0' && found.anchor.endKey === 'u:1', '4 跨消息选进卡片可引用');
	const segs = relocate(v, found);
	ok(segs !== null && segs.length === 2 && segs[1].range.endContainer === v.body.firstChild && segs[1].range.endOffset === 5, '4 跨消息跳回，结尾落在卡片原文');
	ok(rangeText(segs[1].range) === '第一行原文', '4 卡片这一段只有原文，没有标题');
}
// 5. 跨消息经过整张卡片：卡片原文与批注也要高亮。
{
	const v = buildView();
	// 终点偏移和选中的字要一致：“下一条回复”是 5 个字。
	const found = select(v.before.firstChild.firstChild, 3, v.after.firstChild.firstChild, 5, '回复的结尾\n' + BODY + '\n批注开头的一句话\n用户自己的问题\n下一条回复');
	ok(found !== null, '5 跨消息经过卡片可引用');
	const segs = relocate(v, found);
	const mid = segs === null ? undefined : segs.find((seg) => seg.row === v.row);
	ok(mid !== undefined && mid.range.startContainer === v.body.firstChild && mid.range.startOffset === 0, '5 中间这条从卡片原文开头画起');
	ok(mid.range.endContainer === v.own.firstChild, '5 中间这条画到用户正文末尾');
}
// 6. 标题行不参与：不在行文字里；选区端点落在标题上不创建引用。
{
	const v = buildView();
	const rowText = t.collectTextNodes(v.row, []).map((node) => node.nodeValue).join('');
	ok(!rowText.includes('引自上文') && rowText.startsWith('第一行原文') && rowText.endsWith('用户自己的问题'), '6 行文字只含原文、批注与正文');
	const title = v.head.firstChild.firstChild;
	ok(select(title, 0, v.body.firstChild, 3, '引自上文\n第一行') === null, '6 选区从标题开始时不创建引用');
}
// 7. 坐标不含标题：切换界面语言（标题变长）后仍按原偏移精确命中。
{
	const zh = buildView();
	const found = select(zh.body.firstChild, 0, zh.body.firstChild, 2, '第一');
	ok(found.anchor.start === 0, '7 原文开头的坐标是 0，不含标题长度');
	const en = buildView('From earlier');
	const segs = t.resolveSegmentsForQuote(en.root, t.decodeRef(t.encodeRef(found.anchor)).a, found.text, new Map());
	ok(segs !== null && segs[0].range.startContainer === en.body.firstChild && segs[0].range.startOffset === 0, '7 英文界面下精确命中');
}
// 8. 4 行截断：引用落在被截断的行时能识别；展开后不再算截断；跳回时会展开卡片。
{
	const v = buildView();
	v.body.rect = { left: 0, top: 0, width: 800, height: 80 };
	v.body.scrollHeight = 120;
	v.body.clientHeight = 80;
	const lineTop = (offset) => 20 * BODY.slice(0, offset).split('\n').length - 20;
	const realCreateRange = dom.document.createRange.bind(dom.document);
	dom.document.createRange = () => {
		const range = realCreateRange();
		range.getClientRects = () => {
			const top = range.startContainer === v.body.firstChild ? lineTop(range.startOffset) : 0;
			return [{ left: 0, top, right: 100, bottom: top + 18, width: 100, height: 18 }];
		};
		return range;
	};
	const pick = (needle) => {
		const s = bodyAt(needle);
		const range = realCreateRange();
		range.setStart(v.body.firstChild, s);
		range.setEnd(v.body.firstChild, s + needle.length);
		range.commonAncestorContainer = v.body.firstChild; // 垫片的 Range 没有这个属性
		return [{ row: v.row, range }];
	};
	ok(t.clampedCardsHiding(pick('第二行原文')).length === 0, '8 前 4 行里的引用不算被截断');
	ok(t.clampedCardsHiding(pick('第六行原文'))[0] === v.card, '8 第 6 行的引用被截断藏起来');
	const segs = pick('第六行原文');
	ok(t.scrollAndFlashSegments(v.root, segs, null) === true && v.card.getAttribute('data-expanded') === 'true', '8 跳回时先展开卡片');
	ok(t.clampedCardsHiding(pick('第六行原文')).length === 0, '8 展开后不再算截断');
	dom.document.createRange = realCreateRange;
}
// 9. 旧格式 !c 不再解析。
ok(t.decodeRef('ref:u:1!c1@0#1/1││') === null, '9 旧的 !c 卡片坐标不再解析');

console.log('OK  引用卡片选区/定位断言:', count, '组');
