/**
 * 宁可提示无法定位，也不跳错：没有坐标的文字不能引用；行键找不到不按文字另找；
 * 偏移对不上且前后文对不上不猜；跨条首尾对不上整条不画；原消息未加载时自动往前加载历史。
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
function select(startNode, startOffset, endNode, endOffset, text) {
	const range = {
		startContainer: startNode, startOffset, endContainer: endNode, endOffset,
		commonAncestorContainer: startNode.parentNode,
		getBoundingClientRect: () => ({ left: 1, top: 1, right: 50, bottom: 20, width: 49, height: 19 }),
	};
	dom.document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => range, toString: () => text });
	return t.readSelection();
}

// 对话：两条回复里都有“同样的一句话”；输入框上方有排队列表。
const reply1 = el('div', { 'data-chat-anchor-key': 'a:1', 'data-chat-node-key': 'a:1' }, [el('p', {}, ['第一条：同样的一句话在这里。'])]);
const reply2 = el('div', { 'data-chat-anchor-key': 'a:2', 'data-chat-node-key': 'a:2' }, [el('p', {}, ['第二条：同样的一句话在那里。'])]);
const queued = el('div', { 'data-queue-dock': '' }, [el('span', {}, ['同样的一句话（排队中）'])]);
const inline = el('span', { class: 'qctx-quote-inline', 'data-qctx': 'quote' }, [el('span', {}, ['同样的一句话'])]);
const loose = el('div', {}, ['不在任何消息行里的同样的一句话']);
visible(reply1, reply2);
const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'nl' }, [reply1, reply2, queued, inline, loose]);
dom.document.body.append(root);
const textOf = (row) => row.firstChild.firstChild;

// 1. 排队列表、紧凑摘要、不在消息行里的文字：都不能引用。
ok(select(queued.firstChild.firstChild, 0, queued.firstChild.firstChild, 6, '同样的一句话') === null, '1 排队列表里的文字不能引用');
ok(select(inline.firstChild.firstChild, 0, inline.firstChild.firstChild, 6, '同样的一句话') === null, '1 紧凑摘要不能引用');
ok(select(loose.firstChild, 8, loose.firstChild, 14, '同样的一句话') === null, '1 不在消息行里的文字不能引用');
ok(select(textOf(reply2), 4, loose.firstChild, 14, '同样的一句话在那里。\n不在任何消息行里的同样的一句话') === null, '1 终点不在消息行里也不能引用');
ok(select(textOf(reply1), 4, textOf(reply1), 10, '同样的一句话') !== null, '1 （对照）消息里的文字照常可以引用');

// 2. 行键找不到：不按文字去别的消息里找。
{
	const anchor = { key: 'a:gone', nodeKey: 'a:gone', start: 4, ordinal: 1, total: 1, prefix: '第一条：', suffix: '在这里。' };
	ok(t.findRowForAnchor(root, anchor, '同样的一句话') === null, '2 行键找不到时返回找不到');
	ok(t.resolveSegmentsForQuote(root, anchor, '同样的一句话', new Map()) === null, '2 不会落到另一条消息的同样文字上');
	ok(t.findRowForAnchor(root, null, '同样的一句话') === null, '2 没有坐标时也不按文字找');
}

// 3. 同一行里同样的文字出现两次：原偏移对不上时不猜，前后文不当证据。
{
	const row = el('div', { 'data-chat-anchor-key': 'r:3' }, [el('p', {}, ['甲：完成。乙：完成。'])]);
	visible(row);
	const ok1 = t.rangeForQuote(row, '完成', { start: 7, ordinal: 2, total: 2, prefix: '甲：完成。乙：', suffix: '。' }, new Map());
	ok(ok1 !== null && ok1.startOffset === 7, '3 原偏移与前后文都对：命中第二处');
	const drift = t.rangeForQuote(row, '完成', { start: 9, ordinal: 2, total: 2, prefix: '甲：完成。乙：', suffix: '。' }, new Map());
	ok(drift === null, '3 偏移漂移、同样的文字有两处：前后文完整对上也不当证据，不画');
	const changed = t.rangeForQuote(row, '完成', { start: 7, ordinal: 2, total: 2, prefix: '丙：', suffix: '！' }, new Map());
	ok(changed !== null && changed.startOffset === 7, '3 原偏移处正好是当时的第 2 处、出现次数没变：前后文变了也照常命中');
	const guess = t.rangeForQuote(row, '完成', { start: 30, ordinal: 2, total: 2, prefix: '丁：', suffix: '？' }, new Map());
	ok(guess === null, '3 出现次数相同但前后文对不上：不再按“第几次出现”去猜');
	const noOffset = t.rangeForQuote(row, '完成', { ordinal: 1, total: 2, prefix: '', suffix: '' }, new Map());
	ok(noOffset === null, '3 没有偏移、有两处都可能：不猜');
}

// 4. 跨条：首行前面多了文字，起点按前文找回；尾行内容变了，整条不画。
{
	const a = el('div', { 'data-chat-anchor-key': 'x:1', 'data-chat-node-key': 'x:1' }, [el('p', {}, ['新增的提示。前文一二三四五开头的句子'])]);
	const b = el('div', { 'data-chat-anchor-key': 'x:2', 'data-chat-node-key': 'x:2' }, [el('p', {}, ['结尾的句子在这里'])]);
	visible(a, b);
	const r = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'nl4' }, [a, b]);
	dom.document.body.append(r);
	const quote = '开头的句子\n结尾的句子';
	const anchor = { key: 'x:1', nodeKey: 'x:1', endKey: 'x:2', endNodeKey: 'x:2', start: 5, end: 5, ordinal: 1, total: 1, prefix: '前文一二三四五', suffix: '在这里' };
	const segs = t.resolveSegmentsForQuote(r, anchor, quote, new Map());
	ok(segs !== null && segs.length === 2, '4 首行前面多了 6 个字：按前文找回起点');
	ok(segs[0].range.startOffset === '新增的提示。前文一二三四五'.length, '4 起点落在“开头的句子”');
	b.firstChild.firstChild.nodeValue = '完全不同的内容';
	ok(t.resolveSegmentsForQuote(r, anchor, quote, new Map()) === null, '4 尾行内容变了：整条不画');
}

// 5. 跨条：中间行当时没被选中（后来展开的内容）——不画它，首尾照画。
{
	const a = el('div', { 'data-chat-anchor-key': 'y:1', 'data-chat-node-key': 'y:1' }, [el('p', {}, ['甲行开头'])]);
	const mid = el('div', { 'data-chat-anchor-key': 'y:2', 'data-chat-node-key': 'y:2' }, [el('p', {}, ['当时没有选中的中间内容'])]);
	const c = el('div', { 'data-chat-anchor-key': 'y:3', 'data-chat-node-key': 'y:3' }, [el('p', {}, ['丙行结尾'])]);
	visible(a, mid, c);
	const r = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'nl5' }, [a, mid, c]);
	dom.document.body.append(r);
	const anchor = { key: 'y:1', nodeKey: 'y:1', endKey: 'y:3', endNodeKey: 'y:3', start: 0, end: 4, ordinal: 1, total: 1, prefix: '', suffix: '' };
	const segs = t.resolveSegmentsForQuote(r, anchor, '甲行开头\n丙行结尾', new Map());
	ok(segs !== null && segs.length === 2 && segs.every((seg) => seg.row !== mid), '5 当时没选中的中间行不画');
}

// 6. 找不到时不闪标题。
ok(t.scrollAndFlashSegments(root, null, null) === false, '6 没有分段、也没有按行键找到的所在行时返回失败');

console.log('OK  不跳错断言:', count, '组');
