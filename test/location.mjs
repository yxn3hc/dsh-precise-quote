/** 文件改动卡片的选区与定位回归；样式可见性由桩提供，不模拟浏览器布局。 */
import { loadClient } from './load-client.mjs';

let styleReads = 0;
const cssHidden = new WeakSet();
const { exports, dom } = loadClient({
	getComputedStyle: (element) => {
		styleReads += 1;
		return { display: cssHidden.has(element) ? 'none' : 'block', backgroundColor: 'rgb(20, 21, 24)' };
	},
});
const t = exports.__testing;
let count = 0;
const ok = (condition, label) => {
	count += 1;
	if (!condition) throw new Error(label);
};
const element = (tag, text = '') => {
	const node = dom.document.createElement(tag);
	if (text !== '') node.append(dom.document.createTextNode(text));
	return node;
};
const select = (startNode, startOffset, endNode, endOffset, text) => {
	const range = {
		startContainer: startNode, startOffset,
		endContainer: endNode, endOffset,
		getBoundingClientRect: () => ({ left: 10, top: 20, right: 200, bottom: 100, width: 190, height: 80 }),
	};
	dom.document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => range, toString: () => text });
	return t.readSelection();
};

// DSH 的文件改动卡片（ChangedFiles.tsx）：标题下面一行平时显示行数，鼠标放上去换成“在侧边栏预览”。
// 两段字只靠样式表的 :hover 互换，页面结构不变；这一组不算内容，不管鼠标在不在卡片上，引用和位置都一样。
const key = '9:turn-tail20';
const root = element('div');
root.setAttribute('data-conversation-content', '');
root.setAttribute('data-conversation-session', 's1');
const row = element('div');
row.setAttribute('data-chat-node-key', key);
const card = element('div');
card.setAttribute('data-changed-files', '');
const header = element('button');
const titles = element('span');
const title = element('span', '已编辑 2 个文件');
const stat = element('span');
const statCounts = element('span');
statCounts.append(element('span', '+208'), element('span', '-0'));
const previewHint = element('span', '在侧边栏预览');
cssHidden.add(previewHint); // 只有样式表隐藏，无 hidden 属性或内联 display。
stat.append(statCounts, previewHint);
titles.append(title, stat);
header.append(element('span'), titles);
const list = element('ul');
const first = element('li');
const firstRow = element('button');
const firstCounts = element('span');
firstCounts.append(element('span', '+183'), element('span', '-0'));
firstRow.append(element('span', 'src/example.js'), firstCounts);
const firstPath = element('span', '/work/src/example.js');
firstPath.setAttribute('hidden', '');
first.append(firstRow, firstPath);
const last = element('li');
const lastRow = element('button');
const lastPath = element('span', 'docs/example.md');
const lastCounts = element('span');
lastCounts.append(element('span', '+25'), element('span', '-0'));
lastRow.append(lastPath, lastCounts);
last.append(lastRow);
list.append(first, last);
card.append(header, list);
const actions = element('div');
actions.append(element('span', '用量 6.5M tok'), element('span', '01:34'));
row.append(card, actions);
root.append(row);
dom.document.body.append(root);

const expected = '已编辑 2 个文件\n\nsrc/example.js\n+183\n-0\n\ndocs/example.md';
const captured = select(title.firstChild, 0, lastPath.firstChild, lastPath.textContent.length,
	'已编辑 2 个文件\n+208\n-0\n\nsrc/example.js\n+183\n-0\n\ndocs/example.md');
ok(captured !== null && captured.text === expected, '文件卡片应能创建引用，会换字的那一行不进引用: ' + JSON.stringify(captured && captured.text));
ok(captured.anchor.start === 0 && captured.anchor.nodeKey === key, '文件卡片应保留正确的起点和行键');
const sent = t.decodeRef(t.encodeRef(captured.anchor));
const located = t.rangeForQuote(row, captured.text, sent.a, new Map());
ok(located !== null, '已发送的文件卡片引用必须能跳回');
ok(located.startContainer === title.firstChild && located.startOffset === 0, '跳回必须从选中的标题开始');
ok(located.endContainer === lastPath.firstChild && located.endOffset === lastPath.textContent.length, '跳回必须结束在选中的文件路径，不扩大为整行');

// 鼠标在卡片上时选的：浏览器给的是“在侧边栏预览”，引用和坐标与平时完全一样。
cssHidden.delete(previewHint);
cssHidden.add(statCounts);
const hovered = select(title.firstChild, 0, lastPath.firstChild, lastPath.textContent.length,
	'已编辑 2 个文件\n在侧边栏预览\n\nsrc/example.js\n+183\n-0\n\ndocs/example.md');
ok(hovered !== null && hovered.text === expected, '悬停时选的引用与平时一致: ' + JSON.stringify(hovered && hovered.text));
ok(JSON.stringify(hovered.anchor) === JSON.stringify(captured.anchor), '悬停时选的坐标与平时一致');
ok(t.rangeForQuote(row, expected, sent.a, new Map()) !== null, '悬停时也能定位');
cssHidden.delete(statCounts);
cssHidden.add(previewHint);
ok(t.rangeForQuote(row, expected, sent.a, new Map()) !== null, '悬停结束后照样能定位');

// 终点落在会换字的那一行里：收到前面的标题上。
const tail = select(title.firstChild, 4, previewHint.firstChild, 3, '2 个文件\n在侧边');
ok(tail !== null && tail.text === '2 个文件', '终点落在悬停提示里时只引用标题: ' + JSON.stringify(tail && tail.text));
ok(t.rangeForQuote(row, tail.text, t.decodeRef(t.encodeRef(tail.anchor)).a, new Map()) !== null, '收到标题上的引用能定位');
// 只选中会换字的那一行：没有可引用的字。
ok(select(statCounts.firstChild.firstChild, 0, previewHint.firstChild, 6, '+208\n-0') === null, '只选中会换字的那一行时不能引用');

// 模拟已发送的 ref 引用，验证不重新创建引用也能恢复定位；真正改了正文时仍拒绝。
const existing = t.decodeRef('ref:9:turn-tail20@0#1/1││src/example.js+1');
ok(t.rangeForQuote(row, '已编辑 2 个文件', existing.a, new Map()) !== null, '已有 ref 引用也应恢复定位');
ok(t.rangeForQuote(row, '已编辑 3 个文件', existing.a, new Map()) === null, '真正改了正文时仍应拒绝误定位');

// 字多的段落里藏着一段字不算“会换字的一组”：普通正文照常可以引用。
const longPara = element('div');
longPara.setAttribute('data-chat-node-key', '9:long');
const hiddenNote = element('span', '藏起来的注');
cssHidden.add(hiddenNote);
const para = element('p');
para.append(element('span', '这是一段足够长的正文，'.repeat(16)), element('span', '后半句。'), hiddenNote);
longPara.append(para);
root.append(longPara);
ok(t.rangeForQuote(longPara, '后半句。', 1, new Map()) !== null, '长段落不按会换字的一组排除');
// 短的一组里有一段藏着：整组不算内容（这正是悬停换字的样子）。
const shortRow = element('div');
shortRow.setAttribute('data-chat-node-key', '9:short');
const shortGroup = element('span');
const shortHidden = element('span', '提示');
cssHidden.add(shortHidden);
shortGroup.append(element('span', '说明'), shortHidden);
shortRow.append(element('span', '标题'), shortGroup);
root.append(shortRow);
ok(t.rangeForQuote(shortRow, '说明', 1, new Map()) === null, '会换字的一组不能定位');
ok(t.rangeForQuote(shortRow, '标题', 1, new Map()) !== null, '同一行里的标题照常定位');

// ChatGroupSeat 外框内可以嵌套多个 DisclosureRow；组状态只能由自己的过程体决定，不能被第一个子折叠污染。
const group = element('div');
group.setAttribute('data-step-process', '');
group.setAttribute('data-chat-group-key', 'process:test');
const groupBody = element('div');
groupBody.setAttribute('data-step-process-body', '');
const groupTitle = '过程组标题示例';
const groupHeader = element('button', groupTitle);
group.append(groupHeader);
const nestedDisclosure = element('div');
nestedDisclosure.setAttribute('data-disclosure-row', '');
nestedDisclosure.setAttribute('aria-expanded', 'false');
nestedDisclosure.append(element('span', '上下文注入'), element('span', 'user-approval'));
groupBody.append(nestedDisclosure);
group.append(groupBody);
root.append(group);
const groupQuote = '上下文注入user-approval';
ok(t.isRowDisclosureClosed(group) === false, '展开的过程组不得被嵌套折叠误判为收起');
ok(t.rangeForQuote(group, groupQuote, { ordinal: 1, start: 0 }, new Map()) !== null, '展开的过程组内引用应能生成高亮范围');
groupBody.setAttribute('hidden', '');
ok(t.isRowDisclosureClosed(group) === true, '收起的过程组应被识别为不可见');
ok(t.rangeForQuote(group, groupTitle, { ordinal: 1, start: 0 }, new Map()) !== null, '收起的过程组标题仍应能生成高亮范围');

// 同一条引用内部不应出现嵌套高亮：行内 code 等元素的外层盒与内部文字矩形只保留一层。
const nestedRects = [
	{ left: 0, top: 100, right: 300, bottom: 120, width: 300, height: 20 },
	{ left: 40, top: 101, right: 96, bottom: 119, width: 56, height: 18 },
	{ left: 96, top: 100, right: 180, bottom: 120, width: 84, height: 20 },
];
const dedupedRects = t.dropCoveredRects(nestedRects);
ok(dedupedRects.length < nestedRects.length, '被外层矩形覆盖的内层高亮应被去掉');
ok(dedupedRects.every((rect) => !(rect.width === 56 && rect.left === 40)), '内层小矩形不应参与绘制');
const adjacentRects = [
	{ left: 0, top: 100, right: 80, bottom: 120, width: 80, height: 20 },
	{ left: 80, top: 100, right: 160, bottom: 120, width: 80, height: 20 },
];
ok(t.dropCoveredRects(adjacentRects).length === 2, '相邻但不重叠的矩形都应保留');
const duplicatedRects = [
	{ left: 0, top: 100, right: 80, bottom: 120, width: 80, height: 20 },
	{ left: 0, top: 100, right: 80, bottom: 120, width: 80, height: 20 },
];
ok(t.dropCoveredRects(duplicatedRects).length === 1, '完全重复的矩形只保留一层');
const normalizedRects = t.normalizedLineRects({ getClientRects: () => nestedRects });
ok(normalizedRects.length === 1, '整行高亮不应在内层重复叠色: ' + normalizedRects.length);
const multilineRects = [
	{ left: 0, top: 100, right: 300, bottom: 140, width: 300, height: 40 },
	{ left: 0, top: 100, right: 280, bottom: 120, width: 280, height: 20 },
	{ left: 0, top: 120, right: 260, bottom: 140, width: 260, height: 20 },
];
ok(t.dropCoveredRects(multilineRects).length === 3, '跨多行的块级盒不得吞掉各行文字矩形');

// 浏览器把同一行拆成多块互相重叠的矩形（行片段、行内盒）时，只能画出一层。
const runRects = [
	{ left: 0, top: 100, right: 60, bottom: 116, width: 60, height: 16 },
	{ left: 60, top: 98, right: 120, bottom: 118, width: 60, height: 20 },
	{ left: 120, top: 100, right: 200, bottom: 116, width: 80, height: 16 },
];
const runMerged = t.mergeSameLineRects(runRects);
ok(runMerged.length === 1, '同一行的重叠片段应合并成一块: ' + runMerged.length);
ok(runMerged[0].left === 0 && runMerged[0].right === 200, '合并后应覆盖整行选区');
ok(t.normalizedLineRects({ getClientRects: () => runRects }).length === 1, '整行高亮不应出现内层叠色');
const columnRects = [
	{ left: 0, top: 100, right: 60, bottom: 116, width: 60, height: 16 },
	{ left: 240, top: 100, right: 300, bottom: 116, width: 60, height: 16 },
];
ok(t.mergeSameLineRects(columnRects).length === 2, '分栏左右两块不得连成一片');
const overlapped = [
	{ left: 0, top: 100, right: 200, bottom: 120, width: 200, height: 20 },
	{ left: 60, top: 98, right: 140, bottom: 122, width: 80, height: 24 },
];
const disjoint = t.subtractRectsAgainst(t.mergeSameLineRects(overlapped), []);
ok(disjoint.length === 1, '同一行内互相重叠的两块应先合并成一块: ' + disjoint.length);
const twice = t.subtractRectsAgainst(
	[{ left: 0, top: 100, right: 200, bottom: 120, width: 200, height: 20 }],
	[{ left: 0, top: 100, right: 200, bottom: 120, width: 200, height: 20 }],
);
ok(twice.length === 0, '已画过的同一块区域不得再画第二次');

// 文本节点级矩形：只描述文字本身，不会带出外层元素盒子。
const textHost = element('div', '更容易触发手型；');
root.append(textHost);
const textRange = dom.document.createRange();
textRange.setStart(textHost.firstChild, 0);
textRange.setEnd(textHost.firstChild, textHost.textContent.length);
textRange.commonAncestorContainer = textHost.firstChild;
const textRects = t.textNodeRectsForRange(textRange);
ok(Array.isArray(textRects) && textRects.length >= 1, '文本节点应能取到矩形');
const textNormalized = t.normalizedLineRects(textRange);
ok(textNormalized.length === 1, '单个文本节点只应产出一块高亮: ' + textNormalized.length);

// 普通聊天和既有公式/折叠过滤不增加样式扫描或放松误匹配保护。
const plain = element('div');
plain.append(element('span', '普通正文'));
root.append(plain);
styleReads = 0;
ok(t.rangeForQuote(plain, '普通正文', 1, new Map()) !== null, '普通正文定位保持可用');
ok(styleReads === 0, '普通正文不得增加 CSS 可见性扫描');
const math = element('div');
const hiddenMath = element('span', '重复公式源码');
hiddenMath.className = 'katex-mathml';
math.append(element('span', '前'), hiddenMath, element('span', '后'));
root.append(math);
ok(t.rangeForQuote(math, '前后', 1, new Map()) !== null, '既有 KaTeX 隐藏层过滤保持生效');
const closed = element('div');
const details = element('details');
details.append(element('summary', '折叠标题'), element('div', '隐藏正文'));
closed.append(details);
root.append(closed);
ok(t.rangeForQuote(closed, '隐藏正文', 1, new Map()) === null, '收起正文不得误匹配或整行高亮');

// <summary> 折叠标题始终可见，展开后应能参与定位与高亮。
const openDetails = element('details');
openDetails.setAttribute('open', '');
openDetails.append(element('summary', '折叠标题可引用'), element('div', '展开正文'));
root.append(openDetails);
ok(t.rangeForQuote(openDetails, '折叠标题可引用', 1, new Map()) !== null, '展开折叠块的标题文字应可定位');
ok(t.rangeForQuote(openDetails, '展开正文', 1, new Map()) !== null, '展开折叠块的正文也应可定位');

// 键位只落在工具卡标题外壳上、正文在兄弟节点时，仍按文档顺序取第一个匹配行，
// 不做“最小行”优选——否则跳转会落到引用卡自身。
const callShell = element('div');
callShell.setAttribute('data-chat-anchor-key', 'call:call_x');
callShell.append(element('span', '读取 D:/work/client.js'));
const callBody = element('div');
callBody.setAttribute('data-chat-node-key', '9:tool-callcall_x');
callBody.append(element('div', '显示 20 / 5833 行'));
root.append(callShell, callBody);
const toolQuote = '显示 20 / 5833 行';
ok(t.findRowForAnchor(root, { key: 'call:call_x', nodeKey: '9:tool-callcall_x' }, toolQuote) === callShell, '键位命中时保持命中的行，不改用最小行');
ok(t.rangeForQuote(callBody, toolQuote, 1, new Map()) !== null, '正文行本身应能生成高亮范围');

// 代码块行号栏不可选中，但会出现在 textContent 中间：整段文字在 DOM 里不是连续字符串。
const gutterRow = element('div');
gutterRow.setAttribute('data-chat-node-key', '9:tool-callgutter');
const numbers = element('div');
numbers.append(element('span', '4160'), element('span', '4161'), element('span', '4162'));
const codeLines = element('div');
codeLines.append(element('div', 'function cleanupEmptyFlowLayer(layer) {'), element('div', 'if (layer !== null) {'), element('div', 'continue;'));
gutterRow.append(numbers, codeLines);
root.append(gutterRow);
const gutterQuote = 'function cleanupEmptyFlowLayer(layer) {\nif (layer !== null) {\ncontinue;';
ok(t.textMatchesQuote(String(gutterRow.textContent || ''), gutterQuote) === true, '行号夹在中间时仍应判定包含该文字');
ok(t.subsequenceSpanIgnoringDigits('4160function4161if4162continue;', 'functionifcontinue;') !== null, '子序列匹配应能跳过行号');
ok(t.rangeForQuote(gutterRow, gutterQuote, 1, new Map()) !== null, '行号夹在中间时仍应能生成高亮范围');

// 只排除真正被跳过的行号，纯数字正文不应被当成行号丢掉。
const numberRow = element('div');
numberRow.setAttribute('data-chat-node-key', '9:tool-callnumbers');
numberRow.append(element('div', '4162'), element('div', 'continue;'));
const numberQuote = '4162\ncontinue;';
const numberRange = t.rangeForQuote(numberRow, numberQuote, 1, new Map());
ok(numberRange !== null, '纯数字正文与下一行一起引用时应能定位');
ok(Array.isArray(numberRange.__qctxExclude) === false, '正文里的数字不应被判定为行号而排除');
const skippedOnly = t.subsequenceSpanIgnoringDigits('4160function4161if', 'functionif');
ok(skippedOnly !== null && skippedOnly.skips.length === 1, '只有夹在引用中间的行号才应被记录为跳过区间');
ok(JSON.stringify(skippedOnly.skips) === JSON.stringify([[12, 16]]), '跳过区间应精确对应行号位置');

// ChatGroupSeat 跨行选区的三个核心场景：
// 1) 收起态从组标题框选到组外后续消息，收起态标题与后续消息都应高亮；展开后只高亮标题与后续消息，不得把未选中的子项一起高亮；
// 2) 展开态从组前 turn-process 框进组内子项，组标题必须正常高亮；
// 3) 展开态从组标题框到组内第一条子项，只高亮组标题与第一条子项，不得把组内其余未选中子项一起高亮。
const stepRoot = element('div');
stepRoot.setAttribute('data-conversation-content', '');
stepRoot.setAttribute('data-conversation-session', 's-step');
const rectVisible = { left: 10, top: 10, right: 300, bottom: 30, width: 290, height: 20 };
const turnRow = element('div');
turnRow.setAttribute('data-chat-anchor-key', '12:turn-process175');
turnRow.setAttribute('data-chat-node-key', '12:turn-process175');
turnRow.rect = rectVisible;
const turnText = element('button', '已完成，用时 52秒');
turnText.rect = rectVisible;
turnRow.append(turnText);

const stepGroup = element('div');
stepGroup.setAttribute('data-step-process', '');
stepGroup.setAttribute('data-chat-group-key', 'process-9-tool-call1');
stepGroup.setAttribute('data-chat-anchor-key', 'group:process-9-tool-call1');
stepGroup.rect = { left: 10, top: 40, right: 300, bottom: 160, width: 290, height: 120 };

const stepHeaderWrap = element('div');
stepHeaderWrap.rect = { left: 10, top: 40, right: 300, bottom: 60, width: 290, height: 20 };
const stepHeaderBtn = element('button', '过程组汇总标题');
stepHeaderBtn.setAttribute('data-process-activity', 'read');
stepHeaderBtn.rect = { left: 10, top: 40, right: 300, bottom: 60, width: 290, height: 20 };
stepHeaderWrap.append(stepHeaderBtn);

const stepBody = element('div');
stepBody.setAttribute('data-step-process-body', '');
stepBody.rect = { left: 10, top: 65, right: 300, bottom: 160, width: 290, height: 95 };
const stepContent = element('div');
stepContent.setAttribute('data-step-process-content', '');
const child1 = element('div');
child1.setAttribute('data-chat-anchor-key', 'call:c1');
child1.setAttribute('data-chat-node-key', '9:tool-call1');
child1.rect = { left: 10, top: 65, right: 300, bottom: 90, width: 290, height: 25 };
child1.append(element('span', '读取 alpha.js'));
const child2 = element('div');
child2.setAttribute('data-chat-anchor-key', 'call:c2');
child2.setAttribute('data-chat-node-key', '9:tool-call2');
child2.rect = { left: 10, top: 95, right: 300, bottom: 120, width: 290, height: 25 };
child2.append(element('span', '读取 beta.js'));
const child3 = element('div');
child3.setAttribute('data-chat-anchor-key', 'call:c3');
child3.setAttribute('data-chat-node-key', '9:tool-call3');
child3.rect = { left: 10, top: 125, right: 300, bottom: 150, width: 290, height: 25 };
child3.append(element('span', '读取 gamma.js'));
stepContent.append(child1, child2, child3);
stepBody.append(stepContent);
stepGroup.append(stepHeaderWrap, stepBody);

const replyRow = element('div');
replyRow.setAttribute('data-chat-anchor-key', '14:assistant-step175:12');
replyRow.setAttribute('data-chat-node-key', '14:assistant-step175:12');
replyRow.rect = { left: 10, top: 170, right: 300, bottom: 195, width: 290, height: 25 };
replyRow.append(element('span', '已按约定的方案改完。'));

stepRoot.append(turnRow, stepGroup, replyRow);
dom.document.body.append(stepRoot);

ok(t.processGroupHeaderEl(stepGroup) === stepHeaderWrap, '应识别出 ChatGroupSeat 的过程标题容器');

// 场景 1：收起态从组标题跨选到组外后续消息
stepBody.setAttribute('hidden', '');
const s1Anchor = {
	key: 'group:process-9-tool-call1',
	nodeKey: '',
	endKey: '14:assistant-step175:12',
	endNodeKey: '14:assistant-step175:12',
	start: 0,
	end: 10,
	inBody: false,
};
const s1Quote = '过程组汇总标题\n已按约定的方案改完。';
const s1ClosedSegs = t.resolveSegmentsForQuote(stepRoot, s1Anchor, s1Quote, new Map());
ok(s1ClosedSegs !== null && s1ClosedSegs.length === 2, '场景1收起态应产出组标题+后续消息两段高亮');
ok(stepHeaderWrap.contains(s1ClosedSegs[0].range.startContainer) && stepHeaderWrap.contains(s1ClosedSegs[0].range.endContainer), '场景1收起态首段必须只落在组标题壳内');
// 展开过程组后重算：不得把未选中的 child1/child2/child3 高亮出来！
stepBody.removeAttribute('hidden');
const s1OpenSegs = t.resolveSegmentsForQuote(stepRoot, s1Anchor, s1Quote, new Map());
ok(s1OpenSegs !== null && s1OpenSegs.length === 2, '场景1展开后不得把未选中的子项一起高亮，实际段数=' + (s1OpenSegs ? s1OpenSegs.length : 0));
ok(stepHeaderWrap.contains(s1OpenSegs[0].range.endContainer), '场景1展开后首段仍应停在组标题壳末尾');
ok(s1OpenSegs[1].row === replyRow, '场景1展开后次段应为组外后续消息');

// 场景 2：展开态从组前 turn-process 框进组内子项 child2
const s2Anchor = {
	key: '12:turn-process175',
	nodeKey: '12:turn-process175',
	endKey: 'call:c2',
	endNodeKey: '9:tool-call2',
	start: 0,
	end: 10,
};
const s2Quote = '已完成，用时 52秒\n\n过程组汇总标题\n读取 alpha.js\n读取 beta.js';
const s2Segs = t.resolveSegmentsForQuote(stepRoot, s2Anchor, s2Quote, new Map());
ok(s2Segs !== null && s2Segs.length === 4, '场景2展开态应产出 turn-process + 组标题 + child1 + child2 共四段，实际=' + (s2Segs ? s2Segs.length : 0));
ok(stepHeaderWrap.contains(s2Segs[1].range.startContainer) && stepHeaderWrap.contains(s2Segs[1].range.endContainer), '场景2必须单独高亮组标题');
ok(!s2Segs.some((seg) => seg.row === child3), '场景2不得高亮终点之后的 child3');

// 场景 3：展开态从组标题框到组内第一条子项 child1
const s3Anchor = {
	key: 'group:process-9-tool-call1',
	nodeKey: '',
	endKey: 'call:c1',
	endNodeKey: '9:tool-call1',
	start: 0,
	end: 11,
	inBody: false,
};
const s3Quote = '过程组汇总标题\n读取 alpha.js';
const s3Segs = t.resolveSegmentsForQuote(stepRoot, s3Anchor, s3Quote, new Map());
ok(s3Segs !== null && s3Segs.length === 2, '场景3只应产出组标题 + child1 两段，不得误高亮 child2/child3，实际=' + (s3Segs ? s3Segs.length : 0));
ok(stepHeaderWrap.contains(s3Segs[0].range.startContainer) && stepHeaderWrap.contains(s3Segs[0].range.endContainer), '场景3首段必须限定在组标题壳内');
ok(s3Segs[1].row === child1, '场景3尾段应为 child1');

// 场景 4：收起态选区从组标题跨到组外后续消息，且选区起点从组标题中间开始（非 0），测试反方向/局部起点也正确。
stepBody.setAttribute('hidden', '');
const s4Anchor = {
	key: 'group:process-9-tool-call1',
	nodeKey: '',
	endKey: '14:assistant-step175:12',
	endNodeKey: '14:assistant-step175:12',
	start: 3,
	end: 5,
	inBody: false,
};
const s4Segs = t.resolveSegmentsForQuote(stepRoot, s4Anchor, '汇总标题\n已按约定的', new Map());
ok(s4Segs !== null && s4Segs.length === 2, '场景4收起态应产出2段高亮');
ok(s4Segs[0].range.startOffset === 3, '场景4组标题应保留局部起点偏移');

// 场景 5：展开态选区只在组内 child1 → child2 之间（未经过组标题），不得误高亮组标题！
stepBody.removeAttribute('hidden');
const s5Anchor = {
	key: 'call:c1',
	nodeKey: '9:tool-call1',
	endKey: 'call:c2',
	endNodeKey: '9:tool-call2',
	start: 0,
	end: 10,
};
const s5Segs = t.resolveSegmentsForQuote(stepRoot, s5Anchor, '读取 alpha.js\n读取 beta.js', new Map());
ok(s5Segs !== null && s5Segs.length === 2, '场景5组内跨选不应纳入组标题');
ok(!s5Segs.some((seg) => stepHeaderWrap.contains(seg.range.startContainer)), '场景5不得误高亮组标题');

// 场景 6：同块内从工具标题拖进展开体（inBody: false），折叠收起后高亮应回落到折叠标题而非消失。
const editCard = element('div');
editCard.setAttribute('data-chat-anchor-key', 'call:edit1');
editCard.setAttribute('data-chat-node-key', '9:tool-calledit1');
editCard.rect = rectVisible;
const editDiscRoot = element('div');
const editDiscHeader = element('div');
editDiscHeader.setAttribute('data-disclosure-header', 'true');
const editDiscRow = element('div');
editDiscRow.setAttribute('data-disclosure-row', 'true');
editDiscRow.setAttribute('aria-expanded', 'false');
editDiscRow.append(element('span', '编辑'), element('span', 'client.js'), element('span', '6KB +26 -3'));
editDiscHeader.append(editDiscRow);
editDiscRoot.append(editDiscHeader);
editCard.append(editDiscRoot);
stepRoot.append(editCard);
const collapsedHeaderRange = t.rangeForQuote(
	editCard,
	'编辑\nclient.js\n6KB\n+26 -3\njavascript\nconst spanEntries = [];',
	{ key: 'call:edit1', nodeKey: '9:tool-calledit1', start: 0, inBody: false },
	new Map(),
);
ok(collapsedHeaderRange !== null, '场景6：从标题拖进展开体的单块引用，收起后高亮应落在标题上');

// 场景 7：跨行选区经过一个原本收起的编辑卡片（quote 不含该卡展开体），之后该卡展开时不得把整块展开体全部涂蓝。
const midEdit = element('div');
midEdit.setAttribute('data-chat-anchor-key', 'call:edit_mid');
midEdit.setAttribute('data-chat-node-key', '9:tool-calledit_mid');
midEdit.rect = rectVisible;
const midDiscRoot = element('div');
midDiscRoot.setAttribute('data-open', 'true');
const midDiscHeader = element('div');
midDiscHeader.setAttribute('data-disclosure-header', 'true');
const midDiscRow = element('div');
midDiscRow.setAttribute('data-disclosure-row', 'true');
midDiscRow.setAttribute('aria-expanded', 'true');
midDiscRow.append(element('span', '编辑 client.js 3KB +22 -2'));
midDiscHeader.append(midDiscRow);
const midBody = element('div');
midBody.append(element('div', 'UNSELECTED_DIFF_BODY_CONTENT_12345'));
midDiscRoot.append(midDiscHeader, midBody);
midEdit.append(midDiscRoot);

const endEdit = element('div');
endEdit.setAttribute('data-chat-anchor-key', 'call:edit_end');
endEdit.setAttribute('data-chat-node-key', '9:tool-calledit_end');
endEdit.rect = rectVisible;
endEdit.append(element('span', '编辑 client.js 10KB +74 -20\nconst range = rangeFromRowSlice();'));
stepRoot.append(midEdit, endEdit);

const crossMidSegs = t.resolveSegmentsForQuote(
	stepRoot,
	{
		key: 'call:edit_mid',
		nodeKey: '9:tool-calledit_mid',
		endKey: 'call:edit_end',
		endNodeKey: '9:tool-calledit_end',
		start: 0,
		end: 42,
		inBody: false,
	},
	'编辑 client.js 3KB +22 -2\n编辑 client.js 10KB +74 -20\nconst range = rangeFromRowSlice();',
	new Map(),
);
ok(crossMidSegs !== null && crossMidSegs.length === 2, '场景7：跨行经过编辑卡应返回 2 段');
ok(midDiscRow.contains(crossMidSegs[0].range.endContainer), '场景7：原本收起的编辑卡展开后，高亮不得扩散到未选中的展开体');

// 场景 8：ReadBlock 含 aria-hidden="true" 的 gutter 行号时，不计入偏移也不高亮行号，且跨条尾行能精准落到代码正文末尾。
const readCard = element('div');
readCard.setAttribute('data-chat-anchor-key', 'call:read_gutter');
readCard.setAttribute('data-chat-node-key', '9:tool-callread_gutter');
readCard.rect = rectVisible;
const readTitle = element('div', '读取 client.js');
const line1 = element('div');
const g1 = element('span', '4325');
g1.className = '_gutter_cf6qc_7';
g1.setAttribute('aria-hidden', 'true');
const c1 = element('span', '&& (candidate.contains(firstRow));');
line1.append(g1, c1);
const line2 = element('div');
const g2 = element('span', '4326');
g2.className = '_gutter_cf6qc_7';
g2.setAttribute('aria-hidden', 'true');
const c2 = element('span', 'const insideEndpoint = true;');
line2.append(g2, c2);
readCard.append(readTitle, line1, line2);
stepRoot.append(readCard);
const readSegs = t.resolveSegmentsForQuote(
	stepRoot,
	{
		key: 'call:edit_end',
		nodeKey: '9:tool-calledit_end',
		endKey: 'call:read_gutter',
		endNodeKey: '9:tool-callread_gutter',
		start: 0,
		end: 10, // 模拟含行号/未校准导致的短偏移
	},
	'编辑 client.js 10KB +74 -20\n读取 client.js\n&& (candidate.contains(firstRow));\ncons',
	new Map(),
);
ok(readSegs !== null && readSegs.length === 2, '场景8：跨到带行号的 ReadBlock 应产出 2 段');
ok(readSegs[1].range.endContainer !== g2.firstChild && c2.contains(readSegs[1].range.endContainer), '场景8：尾行终点必须校准到正文 cons，不得缩回行号 4326');

// 场景 9：Shiki 异步语法高亮替换文本节点后，浏览器会把原 Range 的 endContainer 偷偷回缩到父元素/上一行，
// 此时原 Range 的 startContainer 与 endContainer 仍 isConnected === true，但 origEndContainer 已变，isCachedRangeLive 必须判失效以触发重解！
const liveRange = t.rangeForQuote(readCard, 'const insideEndpoint', 1, new Map());
ok(liveRange !== null, '场景9：初始范围应能命中');
const liveSeg = {
	row: readCard,
	range: liveRange,
	wasClosed: false,
	origStartContainer: liveRange.startContainer,
	origStartOffset: liveRange.startOffset,
	origEndContainer: liveRange.endContainer,
	origEndOffset: liveRange.endOffset,
	snapshotText: liveRange.toString(),
};
ok(t.isCachedRangeLive(liveSeg, stepRoot, stepRoot) === true, '场景9：DOM 未变时缓存应保持有效');
// 模拟浏览器在 Shiki 替换 c2 子节点时把 liveRange.endContainer 悄悄缩回 c1（仍 isConnected === true！）
liveRange.setEnd(c1.firstChild, c1.firstChild.nodeValue.length);
ok(t.isCachedRangeLive(liveSeg, stepRoot, stepRoot) === false, '场景9：浏览器暗中回缩 Range 端点后，isCachedRangeLive 必须立刻判失效');

// 场景 10：点击跳转到位于过程组 [data-step-process-body] 内的子项时，
// 虽然 [data-step-process-content] 自身也带有 data-chat-flow 属性，scrollAndFlashSegments 仍必须越过它继续滚到 [data-step-process-body]！
const scrollHost = element('div');
scrollHost.setAttribute('data-conversation-content', '');
scrollHost.setAttribute('data-conversation-scroll', '');
scrollHost.clientHeight = 600;
scrollHost.scrollHeight = 1600;
scrollHost.scrollTop = 0;
scrollHost.rect = { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 };
const topFlow = element('div');
topFlow.setAttribute('data-chat-flow', '');
const procGroup = element('div');
procGroup.setAttribute('data-step-process', '');
const procBody = element('div');
procBody.setAttribute('data-step-process-body', '');
procBody.clientHeight = 300;
procBody.scrollHeight = 1200;
procBody.scrollTop = 0;
procBody.rect = { left: 20, top: 100, right: 620, bottom: 400, width: 600, height: 300 };
const procContent = element('div');
procContent.setAttribute('data-step-process-content', '');
procContent.setAttribute('data-chat-flow', '');
const deepChild = element('div');
deepChild.setAttribute('data-chat-anchor-key', 'call:deep1');
deepChild.setAttribute('data-chat-node-key', '9:tool-calldeep1');
deepChild.rect = { left: 20, top: 750, right: 620, bottom: 770, width: 600, height: 20 };
const deepSpan = element('span', '深层工具调用内容');
deepSpan.rect = { left: 20, top: 750, right: 320, bottom: 770, width: 300, height: 20 };
deepChild.append(deepSpan);
procContent.append(deepChild);
procBody.append(procContent);
procGroup.append(procBody);
topFlow.append(procGroup);
scrollHost.append(topFlow);
dom.document.body.append(scrollHost);

const deepRange = dom.document.createRange();
deepRange.setStart(deepSpan.firstChild, 0);
deepRange.setEnd(deepSpan.firstChild, 4);
deepRange.getBoundingClientRect = () => ({ left: 20, top: 750, right: 120, bottom: 770, width: 100, height: 20 });
const jumped = t.scrollAndFlashSegments(scrollHost, [{ row: deepChild, range: deepRange }], deepChild);
ok(jumped === true, '场景10：跳转过程组内深层子项应返回 true');
ok(procBody.scrollTop > 400, '场景10：过程组内部小滚动容器 [data-step-process-body] 必须同步滚到目标位置，实际 scrollTop=' + procBody.scrollTop);

console.log('OK  文件摘要选区/定位断言:', count, '组');
