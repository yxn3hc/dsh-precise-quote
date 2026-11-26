/**
 * 分层编号：引用开头记成“第几块 › 第几块 › … › 块内第几个字”。一个折叠在它那一层永远只算一块，
 * 所以折叠开合、思考摘要变化、后面流式输出都不影响定位；「… 其余 N 行」开头的行从前数、结尾的行从后数；
 * 原文被藏起来时知道是哪个按钮。发送前按高亮的真实位置刷新坐标。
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
	for (const node of nodes) node.rect = { left: 0, top: 0, width: 800, height: 400 };
};
let seq = 0;
const session = (rows) => {
	seq += 1;
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'bp-' + seq }, rows);
	dom.document.body.append(root);
	return root;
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
const roundTrip = (anchor) => t.decodeRef(t.encodeRef(anchor)).a;
const sorted = (value) => JSON.stringify(value, (key, v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
const startText = (segs) => segs[0].range.startContainer;

// 1. 定位行的写法：偏移后面跟“!编号”，跨条两头各一个；写坏的编号整行不认。
{
	const anchor = {
		key: 'k:1', nodeKey: 'k:1', endKey: 'k:2', endNodeKey: 'k:2', start: 12, end: 3, ordinal: 1, total: 1, prefix: '', suffix: '',
		path: { segs: [{ i: 0 }, { i: 2, e: 5, side: 'b' }, { i: 7, g: 1, j: 3 }], off: 4 },
		endPath: { segs: [], off: 3 },
	};
	const encoded = t.encodeRef(anchor);
	ok(encoded.startsWith('ref:k:1@12!0.2h5b.7g1_3:4>k:2@3!:3#1/1'), '1 编号写在偏移后面: ' + encoded);
	ok(sorted(t.decodeRef(encoded).a) === sorted(anchor), '1 编号往返');
	ok(t.decodeRef('ref:k:1@12!0.x:4#1/1││') === null, '1 写坏的编号整行不认');
	ok(t.decodeRef('ref:k:1@12#1/1││').a.path === undefined, '1 没有编号的定位行照常解析');
}

// 2. 你担心的那种巧合：前面的思考收起少了一处同样的话，后面又输出一处，
//    行内偏移和“第几处”都正好对上另一处——按编号仍然找到原来那一处。
{
	const thinkBody = el('div', {}, [el('p', {}, ['重复的一句话。'])]);
	const think = el('div', { 'data-variant': 'think' }, [el('button', {}, ['思考']), thinkBody]);
	const p1 = el('p', {}, ['重复的一句话。']);
	const p2 = el('p', {}, ['重复的一句话。']);
	const markdown = el('div', {}, [p1, p2]);
	const row = el('div', { 'data-chat-anchor-key': 's:1', 'data-chat-node-key': 's:1' }, [think, markdown]);
	visible(row);
	const root = session([row]);
	const found = select(p2.firstChild, 0, p2.firstChild, 6, '重复的一句话');
	ok(found !== null && found.anchor.path !== undefined, '2 选区记下了编号');
	ok(found.anchor.ordinal === 3 && found.anchor.total === 3, '2 当时是第 3 处，一共 3 处');
	const anchor = roundTrip(found.anchor);
	thinkBody.remove(); // 收起思考：正文从页面上移除
	const p3 = el('p', {}, ['重复的一句话。']);
	markdown.append(p3); // 后面又输出一处
	const segs = t.resolveSegmentsForQuote(root, anchor, found.text, new Map());
	ok(segs !== null && startText(segs) === p2.firstChild, '2 仍然是原来那一处，不是挪到原偏移上的第三段');
	const noPath = Object.assign({}, anchor);
	delete noPath.path;
	const old = t.resolveSegmentsForQuote(root, noPath, found.text, new Map());
	ok(old !== null && startText(old) === p3.firstChild, '2 对照：只按行内偏移和第几处会跳到第三段');
	// 思考摘要变了（收起时显示第一行）、再展开：照样找到。
	think.firstChild.firstChild.nodeValue = '思考 · 重复的一句话。';
	think.append(thinkBody);
	const again = t.resolveSegmentsForQuote(root, anchor, found.text, new Map());
	ok(again !== null && startText(again) === p2.firstChild, '2 摘要变了、再展开：照样找到');
}

// 3. 「… 其余 N 行」：开头的行从前数，结尾的行从后数；中间被藏起来时角标挂到按钮上。
const lines = [];
for (let n = 1; n <= 20; n += 1) lines.push({ num: 5200 + n * 3, text: 'line ' + n + ' filler text' });
lines[3].text = 'ctx.effect(() => installComposer(), [])';
lines[9].text = 'ctx.effect(() => {';
lines[14].text = 'ctx.effect(() => {';
function buildCard(collapsed) {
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
	visible(row);
	const root = session([row]);
	return { root, row, toggle, rows, lineText: (index) => rows[index + 1].firstChild.lastChild };
}
const lineNumberOf = (segs) => startText(segs).parentNode.firstChild.textContent;
{
	// 收起时引用尾部那一处（第 15 条），后来展开：按从后数找回。
	const collapsed = buildCard(true);
	const node = collapsed.lineText(14);
	const found = select(node, 4, node, 10, 'effect');
	ok(found !== null && found.anchor.path.segs.some((seg) => seg.side === 'b'), '3 收起时记下“在按钮后面”');
	const expanded = buildCard(false);
	const segs = t.resolveSegmentsForQuote(expanded.root, roundTrip(found.anchor), 'effect', new Map());
	ok(segs !== null && segs.length === 1 && lineNumberOf(segs) === '5245: ', '3 展开后命中尾部那一行');
	// 展开时引用开头、中间、结尾三处，后来收起。
	for (const [index, expect] of [[3, '5212: '], [14, '5245: ']]) {
		const n = expanded.lineText(index);
		const f = select(n, 4, n, 10, 'effect');
		const s = t.resolveSegmentsForQuote(collapsed.root, roundTrip(f.anchor), 'effect', new Map());
		ok(s !== null && s.length === 1 && lineNumberOf(s) === expect, '3 展开时引用 ' + expect + '，收起后照样命中');
	}
	const mid = expanded.lineText(9);
	const f = select(mid, 4, mid, 10, 'effect');
	const hidden = t.resolveSegmentsForQuote(collapsed.root, roundTrip(f.anchor), 'effect', new Map());
	ok(hidden !== null && hidden.length === 0 && hidden.foldHidden === collapsed.toggle, '3 中间那一处被藏起来：不画，角标挂到按钮');
}

// 4. 任务清单的“N 项未变化”：收起时引用后面的一项，打开后不跳到刚露出来的第一项。
{
	const details = el('details', {}, [el('summary', {}, ['3 项未变化']), el('div', {}, ['完成 A']), el('div', {}, ['完成 B'])]);
	const last = el('div', {}, ['完成 C']);
	const row = el('div', { 'data-chat-anchor-key': 'td:1', 'data-chat-node-key': 'td:1' }, [el('div', {}, ['完成 0']), details, last]);
	visible(row);
	const root = session([row]);
	const found = select(last.firstChild, 0, last.firstChild, 2, '完成');
	details.setAttribute('open', '');
	const segs = t.resolveSegmentsForQuote(root, roundTrip(found.anchor), '完成', new Map());
	ok(segs !== null && startText(segs) === last.firstChild, '4 打开后仍是“完成 C”');
	// 打开时引用里面的一项，后来收起：那一项不在页面上，不跳到别的“完成”。
	const inner = details.childNodes[1].firstChild;
	const f = select(inner, 0, inner, 2, '完成');
	details.removeAttribute('open');
	ok(t.resolveSegmentsForQuote(root, roundTrip(f.anchor), '完成', new Map()) === null, '4 收起后那一项看不到：不跳');
}

// 5. 按文件收起的搜索分组：文件下的行被收起来时，角标挂到这个文件头上。
{
	const header = (name, expanded) => el('div', {}, [el('button', { 'aria-expanded': expanded ? 'true' : 'false' }, [name])]);
	const line = (text) => el('div', {}, [el('div', {}, [text])]);
	const hA = header('a.js', true);
	const hB = header('b.js', true);
	const a1 = line('return value');
	const b1 = line('return value');
	const box = el('div', {}, [hA, a1, hB, b1]);
	const row = el('div', { 'data-chat-anchor-key': 'g:1', 'data-chat-node-key': 'g:1' }, [el('div', { 'data-search': '' }, [box])]);
	visible(row);
	const root = session([row]);
	const node = b1.firstChild.firstChild;
	const found = select(node, 0, node, 6, 'return');
	const anchor = roundTrip(found.anchor);
	ok(anchor.path.segs.some((seg) => seg.g === 2 && seg.j === 1), '5 记下“第 2 个文件头后面第 1 行”');
	// 收起 a.js：b.js 下的行照样找到。
	hA.firstChild.setAttribute('aria-expanded', 'false');
	a1.remove();
	const segs = t.resolveSegmentsForQuote(root, anchor, 'return', new Map());
	ok(segs !== null && startText(segs) === node, '5 前一个文件收起：照样找到');
	// 收起 b.js：引用的那一行不在页面上。
	hB.firstChild.setAttribute('aria-expanded', 'false');
	b1.remove();
	const hidden = t.resolveSegmentsForQuote(root, anchor, 'return', new Map());
	ok(hidden !== null && hidden.length === 0 && hidden.foldHidden === hB.firstChild, '5 自己的文件收起：角标挂到这个文件头');
}

// 6. 跨条：上一条里引用前面的思考收起了，下一条后面又输出了——两头都按编号找回。
{
	const thinkBody = el('div', {}, [el('p', {}, ['开头的一句话'])]);
	const think = el('div', {}, [el('button', {}, ['思考']), thinkBody]);
	const start = el('p', {}, ['开头的一句话，后面接着说']);
	const a = el('div', { 'data-chat-anchor-key': 'x:1', 'data-chat-node-key': 'x:1' }, [think, el('div', {}, [start])]);
	const endP = el('p', {}, ['结尾']);
	const b = el('div', { 'data-chat-anchor-key': 'x:2', 'data-chat-node-key': 'x:2' }, [el('div', {}, [endP])]);
	visible(a, b);
	const root = session([a, b]);
	const found = select(start.firstChild, 0, endP.firstChild, 2, '开头的一句话，后面接着说\n结尾');
	ok(found.anchor.path !== undefined && found.anchor.endPath !== undefined, '6 两头都记下了编号');
	const anchor = roundTrip(found.anchor);
	thinkBody.remove();
	b.firstChild.append(el('p', {}, ['结尾']));
	const segs = t.resolveSegmentsForQuote(root, anchor, found.text, new Map());
	ok(segs !== null && segs.length === 2 && segs[0].range.startContainer === start.firstChild && segs[0].range.startOffset === 0, '6 首段从原来那句开头画起');
	ok(segs[1].range.endContainer === endP.firstChild && segs[1].range.endOffset === 2, '6 尾段画到原来那个“结尾”');
}

// 7. 发送前按高亮刷新坐标：同一段里引用前面的公式在输出结束后渲染成了公式，块内偏移变了；
//    高亮还圈着原文，按它重新算出的坐标能原样找回。
{
	const tex = el('span', {}, ['$x^2$']);
	const tail = dom.document.createTextNode(' 之后：重复句。重复句。');
	const p = el('p', {}, ['公式 ', tex, tail]);
	const row = el('div', { 'data-chat-anchor-key': 'm:1', 'data-chat-node-key': 'm:1' }, [el('div', {}, [p])]);
	visible(row);
	const root = session([row]);
	const at = ' 之后：重复句。'.length;
	const found = select(tail, at, tail, at + 3, '重复句');
	const item = { id: 'q1', text: found.text, anchor: found.anchor };
	const live = t.resolveSegmentsForQuote(root, item.anchor, item.text, new Map());
	tex.firstChild.nodeValue = 'x2'; // 渲染成公式：前面少了 3 个字
	ok(t.resolveSegmentsForQuote(root, item.anchor, item.text, new Map()) === null, '7 旧坐标：块内偏移对不上，同样的话又有两处，不跳');
	const fresh = t.anchorFromLiveSegments(root, item, live);
	ok(fresh !== null, '7 按高亮刷新出新坐标');
	const segs = t.resolveSegmentsForQuote(root, roundTrip(fresh), item.text, new Map());
	ok(segs !== null && segs[0].range.startContainer === tail && segs[0].range.startOffset === at, '7 新坐标找回原来那一处');
	// 高亮被折叠藏着、或者分段不完整时不刷新。
	const partial = Object.assign([], live, { foldHidden: tex });
	ok(t.anchorFromLiveSegments(root, item, partial) === null, '7 高亮被藏着时不刷新');
}

console.log('OK  分层编号断言:', count, '组');
