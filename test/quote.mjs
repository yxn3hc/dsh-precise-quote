/**
 * 线格式/ref明文坐标/折叠纯函数测试。全部跑在 Node 里，不依赖浏览器。
 */
import { loadClient } from './load-client.mjs';

const { exports } = loadClient();
const t = exports.__testing;
let count = 0;
const eq = (actual, expected, label) => {
	count += 1;
	if (JSON.stringify(actual) !== JSON.stringify(expected)) {
		throw new Error(label + '\n期望: ' + JSON.stringify(expected) + '\n实际: ' + JSON.stringify(actual));
	}
};

// 1. 基本线格式：原文多行 + 批注 + 无效坐标忽略
const block = t.quoteBlock('第一行\n第二行', '第一条批注\n第二条批注', 'ref:invalid');
eq(t.splitQuoteRuns(block), [{ type: 'quote', quote: '第一行\n第二行', comment: '第一条批注\n第二条批注' }], '多行引用块回读（坏坐标降级为纯文本引用）');

// 2. 无批注/无坐标
eq(t.quoteBlock('原文'), '> ❝ 原文', '无批注无坐标');
eq(t.splitQuoteRuns('> ❝ 原文'), [{ type: 'quote', quote: '原文', comment: '' }], '无批注回读');

// 3. 以 ※ 开头的正文要转义，回读还原
const escaped = t.quoteBlock('※ 正文不是坐标', '', '');
if (!escaped.startsWith('> ❝ \\※ 正文')) throw new Error('※ 行未转义: ' + escaped);
eq(t.splitQuoteRuns(escaped), [{ type: 'quote', quote: '※ 正文不是坐标', comment: '' }], '转义正文回读');

// 4. ref 明文坐标往返（含重复次数 ordinal/total、前后各 16 字符截断、特殊分隔符 │ 与 \ 转义）
const anchor = {
	key: '14:assistant-step68:3',
	nodeKey: '14:assistant-step68:3',
	ordinal: 2,
	total: 5,
	prefix: '前│1\\23456789',
	suffix: '后\n16字│尾多余',
	start: 1504,
};
const encoded = t.encodeRef(anchor);
if (!encoded.startsWith('ref:14:assistant-step68:3@1504#2/5│')) {
	throw new Error('ref 明文格式不符合预期: ' + encoded);
}
eq(t.decodeRef(encoded), {
	v: 2,
	a: {
		key: '14:assistant-step68:3',
		nodeKey: '14:assistant-step68:3',
		ordinal: 2,
		total: 5,
		prefix: '前│1\\23456789',
		suffix: '后 16字│尾多余',
		start: 1504,
	},
}, 'ref 明文坐标与特殊符号转义往返');

// 边界：前文保留紧邻引用的末尾 16 字符，后文保留开头 16 字符；不补齐英文单词。
const bounded = t.decodeRef(t.encodeRef({
	...anchor,
	prefix: '0123456789abcdefghijklmnop',
	suffix: 'ABCDEFGHIJKLMNOP0123456789',
}));
eq({ prefix: bounded.a.prefix, suffix: bounded.a.suffix }, {
	prefix: 'abcdefghijklmnop',
	suffix: 'ABCDEFGHIJKLMNOP',
}, '前后文各 16 字符，截取方向正确');
const shortContext = t.decodeRef(t.encodeRef({ ...anchor, prefix: '短前', suffix: '短后' }));
eq({ prefix: shortContext.a.prefix, suffix: shortContext.a.suffix }, { prefix: '短前', suffix: '短后' }, '不足 16 字符不填充');
const cutWords = t.decodeRef(t.encodeRef({ ...anchor, prefix: 'abcdefghijklmnopq', suffix: 'abcdefghijklmnopq' }));
eq({ prefix: cutWords.a.prefix, suffix: cutWords.a.suffix }, { prefix: 'bcdefghijklmnopq', suffix: 'abcdefghijklmnop' }, '英文按字符截取，不补齐单词');

// 4b. nodeKey 与 key 不同时保留两者；无锚点（无锚行）编码为 ref:-；跨条选区（startKey@s>endKey@e）往返
const diffNode = t.encodeRef({ key: 'row-1', nodeKey: 'node-9', ordinal: 1, total: 1, prefix: '前六字', suffix: '后六字', start: 10 });
eq(t.decodeRef(diffNode), {
	v: 2,
	a: { key: 'row-1', nodeKey: 'node-9', ordinal: 1, total: 1, prefix: '前六字', suffix: '后六字', start: 10 },
}, '不同 nodeKey 往返');
const crossRowAnchor = {
	key: 'row-1',
	nodeKey: 'row-1',
	ordinal: 1,
	total: 1,
	prefix: '第一条前',
	suffix: '第二条后',
	start: 12,
	endKey: 'row-2',
	endNodeKey: 'row-2',
	end: 8,
};
const crossEncoded = t.encodeRef(crossRowAnchor);
if (!crossEncoded.startsWith('ref:row-1@12>row-2@8#1/1│')) {
	throw new Error('跨条 ref 格式不对: ' + crossEncoded);
}
eq(t.decodeRef(crossEncoded), { v: 2, a: crossRowAnchor }, '跨条选区 ref 坐标往返');
// 已发送引用卡片的原文/批注是消息正文的一部分：坐标与普通文字相同，不再带 !c 卡片序号。
const cardAnchor = { key: 'message-1', nodeKey: 'message-1', ordinal: 1, total: 1, prefix: '前', suffix: '后', start: 4 };
const cardEncoded = t.encodeRef(cardAnchor);
if (!cardEncoded.startsWith('ref:message-1@4#1/1│')) throw new Error('引用卡片 ref 格式不对: ' + cardEncoded);
eq(t.decodeRef(cardEncoded), { v: 2, a: cardAnchor }, '引用卡片里的选区按普通坐标往返');
eq(t.decodeRef('ref:message-1!c2@4#1/1│前│后'), null, '不再解析旧的 !c 卡片序号');
eq(t.encodeRef(null), 'ref:-', '空锚点编码为 ref:-');
eq(t.decodeRef('ref:-'), { v: 2, a: null }, '空锚点解码');
eq(t.decodeRef('qc1:eyJ2IjoxfQ'), null, '不再解析旧版 qc1 Base64');
for (const legacy of [
	'qc2:-',
	'qc2:row-1@12#1/1│前文│后文',
	'qc2:row-1@12>row-2@8#1/1│前文│后文',
]) {
	eq(t.decodeRef(legacy), null, '不再解析旧版 qc2: ' + legacy);
}
const legacyLine = '※ │qc2:row-1@12#1/1│前文│后文';
eq(t.splitQuoteRuns('> ❝ 旧引用\n> ' + legacyLine), [{ type: 'quote', quote: '旧引用\n' + legacyLine, comment: '' }], '旧 qc2 定位行按普通内容保留，不恢复坐标');
for (const ordinary of ['q', 'q:', 'ref', 'ref:', '普通文字 ref:row-1@12#1/1│前文│后文']) {
	eq(t.splitQuoteRuns(ordinary), null, '普通输入不误识别: ' + ordinary);
}
eq(t.decodeRef('ref:row-1@bad#1/1│前文│后文'), null, '非法偏移不能解析为坐标');

// 5. 发送瞬间的折叠：引用块在前、用户正文在后，中间空一行，全程无 Base64
const item = { id: 'qc-1', text: '正文', comment: '批注', anchor: null };
const folded = t.composeOutgoing('s1', '我的问题', [item]);
if (!folded.startsWith('> ❝ 正文\n> ❞ 批注\n> ※ │ref:-')) throw new Error('折叠后引用块格式不对: ' + JSON.stringify(folded));
if (!folded.endsWith('\n\n我的问题')) throw new Error('折叠后用户正文没接在引用块后面: ' + JSON.stringify(folded));
const foldedRef = folded.split('> ※ │')[1].split('\n')[0];
eq(t.decodeRef(foldedRef), { v: 2, a: null }, '折叠坐标可回读');

const boundedWire = t.composeOutgoing('s1', '提问', [{
	id: 'wire-16', text: '引用原文', comment: '测试',
	anchor: { key: 'row-1', nodeKey: 'row-1', start: 12, ordinal: 1, total: 1, prefix: '0123456789abcdefghijklmnop', suffix: 'ABCDEFGHIJKLMNOP0123456789' },
}]);
eq(boundedWire, '> ❝ 引用原文\n> ❞ 测试\n> ※ │ref:row-1@12#1/1│abcdefghijklmnop│ABCDEFGHIJKLMNOP\n\n提问', '发送仅附 ref 坐标与 16 字符上下文，不额外添加来源或说明');

// 6. 只有引用、没有正文：不留尾随空格；零宽标记必须被剔除
const onlyQuotes = t.composeOutgoing('s1', '\u200B', [item]);
eq(onlyQuotes, '> ❝ 正文\n> ❞ 批注\n> ※ │ref:-', '纯引用折叠');
eq(t.stripMarker('\u200B用户\u200B正文'), '用户正文', '零宽标记剔除');

// 7. 多条引用按顺序折叠
const many = t.composeOutgoing('s1', '问题', [item, { id: 'qc-2', text: '第二段', comment: '', anchor: anchor }]);
if (many.indexOf('> ❝ 正文') > many.indexOf('> ❝ 第二段')) throw new Error('多条引用顺序不对');
if (!many.endsWith('\n\n问题')) throw new Error('多条引用后用户正文丢失');

// 8. 单行截断/空白折叠
if (t.firstLineOf('一二三四五六七八九十', 6) !== '一二三四五…') throw new Error('单行截断不正确');
if (t.firstLineOf('短', 6) !== '短') throw new Error('短文本不应截断');

// 8. 行首“空格/反斜杠 + 特殊符号”往返；旧消息按旧规则读，结果逐字不变
for (const [q, c] of [
	['第一行\n  ❞ 第二行', ''],
	['第一行\n  ※ │ref:-', ''],
	['\\❞ 反斜杠', ''],
	['原文', '\\❞ 反斜杠'],
	['\\\\❞ 两个反斜杠', ''],
	['❞ 顶格', ''],
]) {
	const seg = t.splitQuoteRuns(t.quoteBlock(q, c, 'ref:-')).find((s) => s.type === 'quote');
	eq([seg.quote, seg.comment], [q, c], '行首特殊符号往返: ' + q);
}
eq(t.quoteBlock('普通文字', '批注', 'ref:-'), '> ❝ 普通文字\n> ❞ 批注\n> ※ │ref:-', '不含反斜杠+符号的块与旧格式逐字相同');
if (!t.quoteBlock('\\❞ x', '', 'ref:-').includes('\n> ※ esc │ref:-')) throw new Error('反斜杠+符号的块缺少 esc 标记');
const legacyDouble = t.splitQuoteRuns('> ❝ \\\\❞ 旧消息\n> ※ │ref:-').find((s) => s.type === 'quote');
eq(legacyDouble.quote, '\\\\❞ 旧消息', '旧消息里的 \\\\❞ 不少反斜杠');

console.log('OK  ref 线格式/坐标断言:', count, '组');
