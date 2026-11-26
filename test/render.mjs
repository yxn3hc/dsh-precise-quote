/**
 * userText 规则与 React 卡片组件测试：验证 DSH UserText 契约下的区间解析、坐标剥离与卡片渲染。
 */
import { loadClient } from './load-client.mjs';

const { exports } = loadClient();
const t = exports.__testing;
let count = 0;
const ok = (value, label) => {
	count += 1;
	if (!value) throw new Error(label);
};

function vnodeText(vnode) {
	if (vnode === null || vnode === undefined || typeof vnode === 'boolean') return '';
	if (typeof vnode === 'string' || typeof vnode === 'number') return String(vnode);
	return (vnode.children || []).map(vnodeText).join('');
}

function vnodeFind(vnode, predicate) {
	if (vnode === null || vnode === undefined || typeof vnode !== 'object') return null;
	if (predicate(vnode)) return vnode;
	for (const child of vnode.children || []) {
		const hit = vnodeFind(child, predicate);
		if (hit !== null) return hit;
	}
	return null;
}

/** 复现 DSH UserTextDocument 的核心前向校验与归并契约，确保区间 100% 合法。 */
function evaluateWithRule(text, facts = {}) {
	const rule = t.quoteUserTextRule;
	const nodes = [];
	let cursor = 0;
	while (true) {
		const candidate = rule.match(text, cursor, { read: (key) => facts[key] });
		if (candidate === undefined) {
			if (cursor < text.length) {
				nodes.push({ id: 'text', start: cursor, end: text.length, data: { text: text.slice(cursor, text.length) } });
			}
			return nodes;
		}
		ok(Number.isInteger(candidate.start) && Number.isInteger(candidate.end), '候选区间必须是整数');
		ok(candidate.start >= cursor && candidate.end > candidate.start && candidate.end <= text.length, `候选区间越界: [${candidate.start}, ${candidate.end}) cursor=${cursor}`);
		if (candidate.id === 'text') {
			ok(candidate.data.text === text.slice(candidate.start, candidate.end), 'text 候选必须保留原始子串');
		} else {
			ok(candidate.id === rule.id, '业务候选 id 必须等于 rule.id');
		}
		if (cursor < candidate.start) {
			nodes.push({ id: 'text', start: cursor, end: candidate.start, data: { text: text.slice(cursor, candidate.start) } });
		}
		nodes.push(candidate);
		cursor = candidate.end;
	}
}

// 1. 单张卡片组件渲染（含跳回按钮、原文、批注）
const ref = t.decodeRef(t.encodeRef({ key: 'row-1', nodeKey: 'row-1', ordinal: 1, total: 1, prefix: '前六字', suffix: '后六字', start: 8 }));
const card = t.QuoteContextTextNode({
	sessionId: 's1',
	node: { id: 'quote-context', start: 0, end: 10, data: { quote: '原文', comment: '批注', ref, trailing: '', compact: false } },
});

ok(card.props['data-qctx'] === 'quote', '卡片缺 data-qctx');
ok(card.props.role === 'group', '卡片缺 role=group');
ok(vnodeText(card).includes('引自上文'), '卡片缺来源标题');
ok(vnodeText(card).includes('原文'), '卡片缺原文');
ok(vnodeText(card).includes('批注'), '卡片缺批注');
ok(vnodeFind(card, (n) => n.props?.className === 'qctx-quote-reveal') !== null, '卡片缺跳回按钮');

const noRef = t.QuoteContextTextNode({
	sessionId: 's1',
	node: { id: 'quote-context', start: 0, end: 10, data: { quote: '没有坐标', comment: '', ref: null, trailing: '', compact: false } },
});
ok(vnodeFind(noRef, (n) => n.props?.className === 'qctx-quote-reveal') === null, '无坐标不应有跳回按钮');

// 2. 回归：一条消息连续 3 段引用（其中一段无批注、一段无坐标 ref:-）+ 用户正文，
// 块之间只有单个换行也不能把 ※ │ref 行漏到界面上，也不留多余空行。
const refFor = (n) => t.encodeRef({ key: 'row-1', nodeKey: 'row-1', ordinal: n, total: 3, prefix: '前│文' + n, suffix: '后│文' + n, start: n * 10 });
const wire = [
	t.quoteBlock('第一段', '', refFor(1)),
	t.quoteBlock('第二段', '第二段批注', refFor(2)),
	t.quoteBlock('第三段', '', 'ref:-'),
].join('\n') + '\n\n真正的问题';

const evaluated = evaluateWithRule(wire);
const quoteNodes = evaluated.filter((n) => n.id === 'quote-context');
ok(quoteNodes.length === 3, '多引用应解析出 3 个引用节点，实际 ' + quoteNodes.length);

let renderedDisplay = '';
for (const n of evaluated) {
	if (n.id === 'quote-context') {
		const vnode = t.QuoteContextTextNode({ sessionId: 's1', node: n });
		const txt = vnodeText(vnode);
		ok(!txt.includes('ref:'), '引用卡泄漏了 ref 坐标');
		ok(!txt.includes('※'), '引用卡泄漏了 ※ 传输行');
		ok(txt.includes('引自上文'), '引用卡缺来源标题');
		renderedDisplay += txt;
	} else {
		const disp = n.data.display ?? n.data.text;
		ok(!disp.includes('ref:'), '文本节点泄漏了 ref 坐标');
		ok(!disp.includes('※'), '文本节点泄漏了 ※ 传输行');
		renderedDisplay += disp;
	}
}
ok(renderedDisplay.includes('第二段批注'), '第二段的批注丢失');
ok(renderedDisplay.includes('第一段') && renderedDisplay.includes('第三段'), '多段原文丢失');
ok(renderedDisplay.endsWith('真正的问题'), '用户正文未紧随其后: ' + JSON.stringify(renderedDisplay));

// 旧协议不恢复坐标或跳回按钮，旧定位行保留为普通引用内容。
const legacyWire = '> ❝ 旧引用\n> ※ │qc2:row-1@12#1/1│前文│后文';
const legacyNodes = evaluateWithRule(legacyWire);
const legacyQuote = legacyNodes.find((n) => n.id === 'quote-context');
ok(legacyQuote !== undefined && legacyQuote.data.ref === null, '旧 qc2 不应恢复定位数据');
const legacyCard = t.QuoteContextTextNode({ sessionId: 's1', node: legacyQuote });
ok(vnodeFind(legacyCard, (n) => n.props?.className === 'qctx-quote-reveal') === null, '旧 qc2 不应显示跳回按钮');
ok(vnodeText(legacyCard).includes('qc2:'), '未支持的旧坐标应保留原文');

// 3. 普通消息与句中引号不应误触发
ok(evaluateWithRule('普通消息没有引用').length === 1, '普通消息应保持单个文本节点');
const midSentence = evaluateWithRule('她说 ❝你好❞ 不是引用块');
ok(midSentence.every((n) => n.id === 'text'), '句中引号不应误判为引用块');
// 没有单独一行定位行（自己打的、粘贴来的，或 ※ 挤在 ❝ 同一行）：不画成卡片。
ok(evaluateWithRule('> ❝ 我自己打的一段\n\n问题').every((n) => n.id === 'text'), '没有定位行：不是引用卡');
ok(evaluateWithRule('> ❝ 原文 > ※ │ref:14:a@5#1/2│前│后\n\n这条结构分析下。').every((n) => n.id === 'text'), '※ 挤在 ❝ 同一行：不是引用卡');

// 4. 紧凑单行模式（如排队消息预览 collapseWhitespace: true）
const compactNodes = evaluateWithRule(t.quoteBlock('紧凑模式原文', '', refFor(1)) + '\n\n后续正文', { collapseWhitespace: true });
const compactQuote = compactNodes.find((n) => n.id === 'quote-context');
ok(compactQuote?.data.compact === true, 'collapseWhitespace 应启用紧凑模式');
const compactVNode = t.QuoteContextTextNode({ sessionId: 's1', node: compactQuote });
ok(compactVNode.props.className === 'qctx-quote-inline', '紧凑模式应渲染内联样式');

console.log('OK  userText 消息内引用卡断言:', count, '组');
