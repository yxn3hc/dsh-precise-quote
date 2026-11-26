/**
 * 重画时角标原地留用：指针停在角标上时，重画不能删掉重建它（会丢掉悬停放大和批注提示，看起来闪一下）。
 * 只在淡入淡出的那块里有高亮的字时才因为淡入淡出重画。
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
const rect = { left: 0, top: 0, width: 800, height: 400 };

const p = el('p', {}, ['第一句话。第二句话。']);
const copy = el('button', {}, ['复制']);
const row = el('div', { 'data-chat-anchor-key': 'b:1', 'data-chat-node-key': 'b:1' }, [p, copy]);
const flow = el('div', { 'data-chat-flow': '' }, [row]);
const root = el('div', { 'data-conversation-content': '', 'data-conversation-session': 'bk' }, [flow]);
for (const node of [row, flow, root]) node.rect = rect;
dom.document.body.append(root);

const items = t.quoteItemsOf('bk');
items.push({ id: 'qc-1', text: '第二句话', comment: '批注', anchor: { key: 'b:1', nodeKey: 'b:1', start: 5, ordinal: 1, total: 1, prefix: '', suffix: '' } });

t.renderPendingMarks();
const badges = () => Array.from(dom.document.querySelectorAll('.qctx-pending-badge'));
ok(badges().length === 1, '画出一个角标: ' + badges().length);
const first = badges()[0];
ok(first.getAttribute('data-tip') === '#1 · 批注', '角标带着批注');

// 1. 强制重画：还是同一个角标元素，没有被删掉重建。
t.renderPendingMarks();
ok(badges().length === 1 && badges()[0] === first, '重画后角标是同一个元素');
ok(first.isConnected === true, '角标一直挂在页面上');

// 2. 批注改了、序号变了：同一个元素上更新。
items[0].comment = '改过的批注';
items.unshift({ id: 'qc-0', text: '第一句话', comment: '', anchor: { key: 'b:1', nodeKey: 'b:1', start: 0, ordinal: 1, total: 1, prefix: '', suffix: '' } });
t.renderPendingMarks();
const now = badges();
ok(now.length === 2 && now.includes(first), '多了一条引用：原来的角标留用');
ok(first.textContent === '2' && first.getAttribute('data-tip') === '#2 · 改过的批注', '原来的角标就地改成第 2 条、新批注');

// 3. 删掉的引用：它的角标跟着删掉。
items.shift();
t.renderPendingMarks();
ok(badges().length === 1 && badges()[0] === first && first.textContent === '1', '删掉的那条角标没了，剩下的仍是同一个元素');

// 4. 淡入淡出只在那块里有高亮的字时才算。
ok(t.fadeTouchesHighlight(p) === true, '正文淡入淡出：里面有高亮，要重画');
ok(t.fadeTouchesHighlight(copy) === false, '复制按钮淡入淡出：没有高亮，不重画');

console.log('OK  角标留用断言:', count, '组');
