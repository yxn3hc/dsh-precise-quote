/**
 * 不算内容的字与时间前的日期：读屏专用的隐藏字不进引用（每行“已停止”前面都藏着一个）；
 * 消息时间过了当天会加上日期，精确比对失败后容许“时刻前面多了/换了日期”；
 * 前后文不参与定位：变了不影响，对上了也不当证据；同样的文字有好几处又分不清时不跳；
 * 淡出看不见的字（鼠标移开后的时间、用量）不画高亮。
 */
import { loadClient } from './load-client.mjs';

/** 样式桩：clipped 里的元素是“缩成 1px 并裁掉”的读屏写法；faded 里的元素此刻淡出（opacity 0）。 */
const clipped = new WeakSet();
const faded = new WeakSet();
const { exports, dom } = loadClient({
	getComputedStyle: (element) => ({
		backgroundColor: 'rgb(20, 21, 24)',
		overflow: clipped.has(element) ? 'hidden' : 'visible',
		opacity: faded.has(element) ? '0' : '1',
	}),
});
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
const session = (id, rows) => {
	const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': id }, rows);
	dom.document.body.append(root);
	return root;
};

// 1. 四行“已停止”：DSH 在每个按钮前放了一个给读屏软件播报的隐藏“已停止”，浏览器复制时会把它也带上。
//    不看类名：标了播报（role="status"）而且缩成 1px 并裁掉，才算读屏专用。
{
	const rows = [];
	for (let index = 1; index <= 4; index += 1) {
		const announce = el('span', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, ['已停止']);
		announce.rect = { left: 0, top: 0, width: 1, height: 1 };
		clipped.add(announce);
		const row = el('div', { 'data-chat-anchor-key': 'p:' + index, 'data-chat-node-key': 'p:' + index }, [
			announce,
			el('button', {}, [el('span', {}, ['已停止'])]),
		]);
		rows.push(row);
	}
	visible(...rows);
	session('c1', rows);
	const firstHidden = rows[0].firstChild.firstChild;
	const lastShown = rows[3].lastChild.firstChild.firstChild;
	const found = select(firstHidden, 0, lastShown, 3, '已停止已停止\n\n已停止已停止\n\n已停止已停止\n\n已停止已停止');
	ok(found !== null, '1 四行已停止可以引用');
	ok(found.text === '已停止\n\n已停止\n\n已停止\n\n已停止', '1 引用里只有看得见的四个: ' + JSON.stringify(found.text));
	ok(found.anchor.start === 0 && found.anchor.end === 3, '1 起点落在隐藏字里时收到旁边的正文');
	const segs = t.resolveSegmentsForQuote(rows[0].parentNode, t.decodeRef(t.encodeRef(found.anchor)).a, found.text, new Map());
	ok(segs !== null && segs.length === 4, '1 四行都能定位: ' + (segs && segs.length));
	ok(segs.every((seg) => seg.range.startContainer.parentNode.parentNode.tagName === 'BUTTON'), '1 高亮落在看得见的那个上');
	// 浏览器没把隐藏字带上（另一种实现）：结果一样。
	const plain = select(firstHidden, 0, lastShown, 3, '已停止\n\n已停止\n\n已停止\n\n已停止');
	ok(plain !== null && plain.text === found.text, '1 复制结果里本来就没有隐藏字时照样对得上');
	// 看得见的播报区域（DSH 的报错行也标了 role="status"）是正文，照常引用。
	const errorRow = el('div', { 'data-chat-anchor-key': 'p:err', 'data-chat-node-key': 'p:err' }, [
		el('div', { role: 'status' }, ['请求失败：网络错误']),
	]);
	errorRow.firstChild.rect = { left: 0, top: 0, width: 600, height: 24 };
	visible(errorRow);
	rows[0].parentNode.append(errorRow);
	const err = select(errorRow.firstChild.firstChild, 0, errorRow.firstChild.firstChild, 4, '请求失败');
	ok(err !== null && err.text === '请求失败', '1 看得见的报错行照常引用');
	ok(t.rangeForQuote(errorRow, err.text, t.decodeRef(t.encodeRef(err.anchor)).a, new Map()) !== null, '1 看得见的报错行照常定位');
}

// 2. 单条消息：时间在消息下面那一行，过了当天加上日期，跨年再加上年份。
{
	const time = el('span', {}, ['01:34']);
	const row = el('div', { 'data-chat-anchor-key': 't:1', 'data-chat-node-key': 't:1' }, [
		el('p', {}, ['已编辑 check.mjs']),
		el('div', {}, [el('span', {}, ['用量 1.31M tok']), time]),
	]);
	visible(row);
	const root = session('c2', [row]);
	const title = row.firstChild.firstChild;
	// 后文正好截在时刻中间：“用量 1.31M tok01:3”。
	const a = select(title, 4, title, 13, 'check.mjs');
	ok(a !== null && a.anchor.suffix === '用量 1.31M tok01:3', '2 后文截在时刻中间: ' + JSON.stringify(a && a.anchor.suffix));
	const anchorA = t.decodeRef(t.encodeRef(a.anchor)).a;
	// 选区经过时间：引用里带着 01:34。
	const b = select(title, 0, time.firstChild, 5, '已编辑 check.mjs\n用量 1.31M tok\n01:34');
	ok(b !== null && b.text === '已编辑 check.mjs\n用量 1.31M tok\n01:34', '2 选区经过时间时引用带上时间');
	const anchorB = t.decodeRef(t.encodeRef(b.anchor)).a;
	ok(t.resolveSegmentsForQuote(root, anchorA, a.text, new Map()) !== null, '2 当天照常定位');

	time.firstChild.nodeValue = '11月25日 01:34';
	const segA = t.resolveSegmentsForQuote(root, anchorA, a.text, new Map());
	ok(segA !== null && segA[0].range.startOffset === 4 && segA[0].range.endOffset === 13, '2 第二天：后文里的时刻前多了日期，照样定位');
	const segB = t.resolveSegmentsForQuote(root, anchorB, b.text, new Map());
	ok(segB !== null && segB[0].range.endContainer === time.firstChild && segB[0].range.endOffset === '11月25日 01:34'.length, '2 第二天：引用里的时间连同新加的日期一起高亮');

	const c = select(title, 0, time.firstChild, '11月25日 01:34'.length, '已编辑 check.mjs\n用量 1.31M tok\n11月25日 01:34');
	const anchorC = t.decodeRef(t.encodeRef(c.anchor)).a;
	time.firstChild.nodeValue = '2025年11月25日 01:34';
	ok(t.resolveSegmentsForQuote(root, anchorC, c.text, new Map()) !== null, '2 跨年：日期换了写法照样定位');
	ok(t.resolveSegmentsForQuote(root, anchorA, a.text, new Map()) !== null, '2 跨年：当天记下的引用照样定位');

	time.firstChild.nodeValue = '2025年11月25日 01:35';
	ok(t.resolveSegmentsForQuote(root, anchorB, b.text, new Map()) === null, '2 时刻本身变了：不认');
	time.firstChild.nodeValue = '11月25日 01:34';
	title.nodeValue = '已编辑 check.mjx';
	ok(t.resolveSegmentsForQuote(root, anchorB, b.text, new Map()) === null, '2 别的字变了：容差不放过');
	title.nodeValue = '已编辑 check.mjs';
	ok(t.resolveSegmentsForQuote(root, anchorB, b.text, new Map()) !== null, '2 改回来后照常定位');
}

// 3. 跨条：从上一条消息选到下一条结尾的时间。
{
	const upper = el('div', { 'data-chat-anchor-key': 'u:1', 'data-chat-node-key': 'u:1' }, [el('p', {}, ['上一条的结尾一句'])]);
	const time = el('span', {}, ['23:58']);
	const lower = el('div', { 'data-chat-anchor-key': 'u:2', 'data-chat-node-key': 'u:2' }, [
		el('p', {}, ['下一条的正文']),
		el('div', {}, [el('span', {}, ['用量 12K tok']), time]),
	]);
	visible(upper, lower);
	const root = session('c3', [upper, lower]);
	const found = select(upper.firstChild.firstChild, 3, time.firstChild, 5, '的结尾一句\n下一条的正文\n用量 12K tok\n23:58');
	ok(found !== null && found.anchor.endKey === 'u:2', '3 跨条引用');
	const anchor = t.decodeRef(t.encodeRef(found.anchor)).a;
	time.firstChild.nodeValue = '11/25 23:58';
	const segs = t.resolveSegmentsForQuote(root, anchor, found.text, new Map());
	ok(segs !== null && segs.length === 2, '3 第二天（英文日期写法）：跨条照样定位');
	ok(segs[1].range.endContainer === time.firstChild && segs[1].range.endOffset === '11/25 23:58'.length, '3 尾段一直画到时间结尾');
	time.firstChild.nodeValue = '11/25 23:59';
	ok(t.resolveSegmentsForQuote(root, anchor, found.text, new Map()) === null, '3 时刻变了：整条不画');
}

// 4. 原偏移对不上，同样的文字又不止一处：不按离原偏移远近去猜。
{
	const row = el('div', { 'data-chat-anchor-key': 'd:1', 'data-chat-node-key': 'd:1' }, [el('p', {}, ['甲：完成。甲：完成。'])]);
	visible(row);
	session('c4', [row]);
	const near = t.rangeForQuote(row, '完成', { start: 3, ordinal: 1, total: 2, prefix: '甲：', suffix: '。' }, new Map());
	ok(near === null, '4 两处前后文都对上、原偏移哪处都不是：不跳');
	const exact = t.rangeForQuote(row, '完成', { start: 7, ordinal: 2, total: 2, prefix: '甲：', suffix: '。' }, new Map());
	ok(exact !== null && exact.startOffset === 7, '4 原偏移正好对上：照常跳');
}

// 5. 前后文变了不影响定位：这段文字在消息里只出现一次，就是它。
{
	const row = el('div', { 'data-chat-anchor-key': 'e:1', 'data-chat-node-key': 'e:1' }, [el('p', {}, ['完成。其余说明'])]);
	visible(row);
	session('c5', [row]);
	const head = { start: 0, ordinal: 1, total: 1, prefix: '', suffix: '。其余说明' };
	ok(t.rangeForQuote(row, '完成', head, new Map()) !== null, '5 开头的引用照常定位');
	row.firstChild.firstChild.nodeValue = '未完成。其余说明';
	ok(t.rangeForQuote(row, '完成', head, new Map()) !== null, '5 前面多了字：只出现一次，照样定位');
	row.firstChild.firstChild.nodeValue = '  完成。其余说明';
	ok(t.rangeForQuote(row, '完成', head, new Map()) !== null, '5 前面只多了空白：照样认');
	const whole = { start: 0, ordinal: 1, total: 1, prefix: '', suffix: '' };
	row.firstChild.firstChild.nodeValue = '已经完成';
	ok(t.rangeForQuote(row, '完成', whole, new Map()) !== null, '5 整条引用，后来前面多了字：照样定位');
	row.firstChild.firstChild.nodeValue = '完成';
	ok(t.rangeForQuote(row, '完成', whole, new Map()) !== null, '5 整条引用照常定位');
	ok(t.rangeForQuote(row, '完成', 1, new Map()) !== null, '5 没带前后文的锚点不核对两侧');
	// 跨条：起点在上一条开头、终点在下一条结尾；后来两头多了字。
	const a = el('div', { 'data-chat-anchor-key': 'e:2', 'data-chat-node-key': 'e:2' }, [el('p', {}, ['开头的句子'])]);
	const b = el('div', { 'data-chat-anchor-key': 'e:3', 'data-chat-node-key': 'e:3' }, [el('p', {}, ['结尾'])]);
	visible(a, b);
	const r = session('c5b', [a, b]);
	const cross = { key: 'e:2', nodeKey: 'e:2', endKey: 'e:3', endNodeKey: 'e:3', start: 0, end: 2, ordinal: 1, total: 1, prefix: '', suffix: '' };
	ok(t.resolveSegmentsForQuote(r, cross, '开头的句子\n结尾', new Map()) !== null, '5 跨条照常定位');
	a.firstChild.firstChild.nodeValue = '新增：开头的句子';
	ok(t.resolveSegmentsForQuote(r, cross, '开头的句子\n结尾', new Map()) !== null, '5 跨条：起点前面多了字，只有一处，照样定位');
	a.firstChild.firstChild.nodeValue = '开头的句子';
	b.firstChild.firstChild.nodeValue = '结尾之后又加了字';
	ok(t.resolveSegmentsForQuote(r, cross, '开头的句子\n结尾', new Map()) !== null, '5 跨条：终点原处的字没变，后面多了字不影响');
	const moved2 = el('div', { 'data-chat-anchor-key': 'e:5', 'data-chat-node-key': 'e:5' }, [el('p', {}, ['新加的：结尾的一句话之后'])]);
	ok(t.calibrateCrossRowEndOffset(moved2, 6, '开头\n结尾的一句话', new Map(), '') === 10, '5 跨条：终点挪了位置，只有一处，照样定位');
	// 同样的文字出现多次：原偏移处正好是当时那一处（它前面同样文字的个数没变）才认。
	const twice = el('div', { 'data-chat-anchor-key': 'e:4', 'data-chat-node-key': 'e:4' }, [el('p', {}, ['好的，我来看看。好的'])]);
	visible(twice);
	session('c5c', [twice]);
	const atHead = t.rangeForQuote(twice, '好的', { start: 0, ordinal: 1, total: 2, prefix: '', suffix: '，我来看看。好的' }, new Map());
	ok(atHead !== null && atHead.startOffset === 0, '5 重复文字：原偏移命中开头那处');
	twice.firstChild.firstChild.nodeValue = '嗯，好的，我来看看。好的';
	ok(t.rangeForQuote(twice, '好的', { start: 0, ordinal: 1, total: 2, prefix: '', suffix: '，我来看看。好的' }, new Map()) === null, '5 重复文字、原偏移对不上：后文 16 个字完全对上也不认');
	// 33 个字完全相同的两段：引用第二段，后来它后面的时间变了、前面多了字——前后文只剩第一段对得上，也不能跳到第一段。
	const block = '这是一段在代码和日志里很常见的完全相同的三十多个字的内容';
	const rep = el('div', { 'data-chat-anchor-key': 'e:6', 'data-chat-node-key': 'e:6' }, [el('p', {}, [block + '。' + block + '。'])]);
	visible(rep);
	session('c5d', [rep]);
	const second = block.length + 1;
	// 第二段里“内容”的前文是同一段的前 16 个字，后文是消息结尾的“。”。
	const repAnchor = { start: second + block.length - 2, ordinal: 2, total: 2, prefix: block.slice(-18, -2), suffix: '。' };
	ok(t.rangeForQuote(rep, '内容', repAnchor, new Map()) !== null, '5 原偏移对上：照常定位');
	rep.firstChild.firstChild.nodeValue = '新增' + block + '。' + block + '！';
	ok(t.rangeForQuote(rep, '内容', repAnchor, new Map()) === null, '5 两段完全相同、偏移挪了：不跳到前后文碰巧对上的第一段');
	// 引用时出现两次，现在只剩一次（另一处被折叠藏起来或没了）：剩下那处不一定是原来那处，不跳。
	twice.firstChild.firstChild.nodeValue = '我来看看。好的';
	ok(t.rangeForQuote(twice, '好的', { start: 0, ordinal: 1, total: 2, prefix: '', suffix: '，我来看看。好的' }, new Map()) === null, '5 引用时两处、现在只剩一处：不跳');
}

// 6. 日期容差只管“日期 + 时刻”：别的像日期的字变了照样不认。
{
	const row = el('div', { 'data-chat-anchor-key': 'f:1', 'data-chat-node-key': 'f:1' }, [el('p', {}, ['进度 1/2 已完成'])]);
	visible(row);
	const root = session('c6', [row]);
	const anchor = { key: 'f:1', nodeKey: 'f:1', start: 6, ordinal: 1, total: 1, prefix: '进度 1/2 ', suffix: '' };
	ok(t.resolveSegmentsForQuote(root, anchor, '已完成', new Map()) !== null, '6 原样能定位');
	row.firstChild.firstChild.nodeValue = '进度 3/4 已完成';
	ok(t.resolveSegmentsForQuote(root, anchor, '已完成', new Map()) !== null, '6 前文里的“1/2”变成“3/4”：只是前后文变了，照样定位');
	ok(t.resolveSegmentsForQuote(root, anchor, '进度 1/2', new Map()) === null, '6 引用里的“1/2”变了：原文变了，不能被当成日期去掉');
	// 引用从时刻开始，前文正好截在日期后面。
	const time = el('span', {}, ['11月25日 01:34']);
	const tail = el('div', { 'data-chat-anchor-key': 'f:2', 'data-chat-node-key': 'f:2' }, [el('span', {}, ['用量 12K tok']), time]);
	visible(tail);
	const root2 = session('c6b', [tail]);
	const atTime = select(time.firstChild, 7, time.firstChild, 12, '01:34');
	ok(atTime !== null && atTime.anchor.prefix.endsWith('11月25日 '), '6 前文截在日期后面: ' + JSON.stringify(atTime && atTime.anchor.prefix));
	const a2 = t.decodeRef(t.encodeRef(atTime.anchor)).a;
	time.firstChild.nodeValue = '2025年11月25日 01:34';
	const seg = t.resolveSegmentsForQuote(root2, a2, '01:34', new Map());
	ok(seg !== null && seg[0].range.startOffset === '2025年11月25日 '.length, '6 跨年后：前文里的日期换了写法，照样定位到时刻');
}

// 7. 淡出看不见的字不画高亮；显出来后照常画。
{
	const usage = el('span', {}, ['用量 12K tok']);
	const clock = el('span', {}, ['01:34']);
	const actions = el('div', {}, [usage, clock]);
	const row = el('div', { 'data-chat-anchor-key': 'g:1', 'data-chat-node-key': 'g:1' }, [el('p', {}, ['正文一句']), actions]);
	visible(row);
	session('c7', [row]);
	const range = dom.document.createRange();
	range.setStart(row.firstChild.firstChild, 0);
	range.setEnd(clock.firstChild, 5);
	range.commonAncestorContainer = row;
	const shown = t.textNodeRectsForRange(range).length;
	faded.add(actions);
	const hidden = t.textNodeRectsForRange(range).length;
	ok(shown === 3 && hidden === 1, '7 淡出时只画正文: ' + shown + ' → ' + hidden);
	faded.delete(actions);
	ok(t.textNodeRectsForRange(range).length === 3, '7 显出来后三段都画');
	t.onMarksHoverChange({ type: 'pointerover', target: actions });
	ok(true, '7 没有高亮时鼠标进出不出错');
	// 角标位置不随淡入淡出变：淡出时高亮只画正文，角标照样按时间结尾算。
	faded.add(actions);
	ok(t.textNodeRectsForRange(range).length === 1 && t.badgeLineRects(range).length >= 1, '7 淡出时角标位置仍算上时间');
	const shownBadge = (() => { faded.delete(actions); const r = t.badgeLineRects(range); faded.add(actions); return r; })();
	const edges = (list) => list.map((r) => [r.left, r.top, r.right, r.bottom].join(',')).join(';');
	ok(edges(t.badgeLineRects(range)) === edges(shownBadge), '7 淡出前后角标位置一样');
	// 只引用了时间：淡出时什么都不画，不退回整块矩形把空白涂上。
	const onlyClock = dom.document.createRange();
	onlyClock.setStart(clock.firstChild, 0);
	onlyClock.setEnd(clock.firstChild, 5);
	onlyClock.commonAncestorContainer = clock.firstChild;
	ok(t.normalizedLineRects(onlyClock).length === 0, '7 只引用时间、淡出时不画');
	ok(t.badgeLineRects(onlyClock).length === 1, '7 只引用时间、淡出时角标照样有位置');
	faded.delete(actions);
	// 指针进出角标：不算离开消息。
	const badge = el('button', { 'data-qctx': 'badge' }, ['1']);
	t.onMarksHoverChange({ type: 'pointerout', target: row, relatedTarget: badge });
	ok(true, '7 指针移到角标上不出错');
}

// 8. 分不清是哪一处时单独说明：只在“同样的文字有好几处、位置又找不回来”时才这样报，原文真没了仍是“原文已变”。
{
	const row = el('div', { 'data-chat-anchor-key': 'h:1', 'data-chat-node-key': 'h:1' }, [el('p', {}, ['好的。好的。'])]);
	visible(row);
	const root = session('c8', [row]);
	const anchor = { key: 'h:1', nodeKey: 'h:1', start: 3, ordinal: 2, total: 2, prefix: '', suffix: '' };
	ok(t.resolveSegmentsForQuote(root, anchor, '好的', new Map()) !== null && t.lastLocateWasAmbiguous() === false, '8 找到了：不算分不清');
	row.firstChild.firstChild.nodeValue = '嗯，好的。好的。';
	ok(t.resolveSegmentsForQuote(root, anchor, '好的', new Map()) === null && t.lastLocateWasAmbiguous() === true, '8 两处、位置挪了：分不清');
	row.firstChild.firstChild.nodeValue = '都改掉了';
	ok(t.resolveSegmentsForQuote(root, anchor, '好的', new Map()) === null && t.lastLocateWasAmbiguous() === false, '8 原文没了：是“原文已变”，不是分不清');
	row.firstChild.firstChild.nodeValue = '只剩一处好的';
	ok(t.resolveSegmentsForQuote(root, anchor, '好的', new Map()) === null && t.lastLocateWasAmbiguous() === false, '8 当时两处、现在只剩一处：不是“有多处”');
	ok(t.translateFor('none', 'sourceAmbiguous') === '同样的文字有多处，分不清是哪一处', '8 有中文文案');
}

console.log('OK  不算内容的字/时间前日期断言:', count, '组');
