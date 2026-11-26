/**
 * 清单/契约检查：包名、导出、bundle patch、locale、图标、client bundle 特征。
 * 不启动浏览器；Node 直接跑。
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadClient } from './load-client.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(root, name), 'utf8');
const manifest = JSON.parse(read('package.json'));

if (manifest.name !== 'dsh-precise-quote') throw new Error('包名必须是 dsh-precise-quote');
if (manifest.type !== 'module') throw new Error('package.json 必须是 ESM');
if (manifest.main !== 'lib/index.js') throw new Error('main 必须是 lib/index.js');
if (manifest.exports?.['./client'] !== './lib/client.js') throw new Error('必须导出 ./client');
if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') throw new Error('dsh.bundle.patch 缺失');
if (manifest.dsh?.client?.platform !== 'web') throw new Error('dsh.client.platform 必须是 web');
if (!Array.isArray(manifest.files) || !manifest.files.includes('lib') || !manifest.files.includes('locale')) throw new Error('files 必须包含 lib/locale');

for (const file of ['lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'README.md', 'CHANGELOG.md']) {
	if (!existsSync(join(root, file))) throw new Error('缺少文件: ' + file);
}

const patch = read('cordis.patch.yml');
if (!patch.includes('id: precise-quote') || !patch.includes('name: dsh-precise-quote')) throw new Error('cordis.patch.yml 行不正确');

const zh = JSON.parse(read('locale/zh.json'));
const en = JSON.parse(read('locale/en.json'));
if (typeof zh.meta?.title !== 'string' || typeof zh.meta?.description !== 'string') throw new Error('zh meta 不完整');
if (typeof en.meta?.title !== 'string' || typeof en.meta?.description !== 'string') throw new Error('en meta 不完整');
for (const key of Object.keys(zh)) {
	if (key === 'meta') continue;
	if (typeof en[key] !== 'string') throw new Error('英文词典缺键: ' + key);
}

const client = read('lib/client.js');
const exposedVersionPattern = /window\.__dshPreciseQuote\s*=\s*window\.__dshQuoteContext\s*=\s*\{\s*version:\s*"([^"]+)"/g;
const exposedVersions = [...client.matchAll(exposedVersionPattern)];
if (exposedVersions.length !== 1) throw new Error('client 必须恰好暴露一个运行时版本号');
if (exposedVersions[0][1] !== manifest.version) {
	throw new Error('client 版本与 package.json 不一致: ' + exposedVersions[0][1] + ' !== ' + manifest.version);
}
for (const needle of ['conversation.input.overlay', 'precise-quote.bridge', 'quoteBlock', 'splitQuoteRuns', 'composeOutgoing', 'DRAFT_MARKER', 'qctx-chip', 'qctx-panel', 'onSendKeyDownCapture', 'data-qctx', '-webkit-line-clamp:4', 'text-overflow:ellipsis']) {
	if (!client.includes(needle)) throw new Error('client bundle 缺特征: ' + needle);
}
if (client.includes('@deepseek-ai/dsh-client-runtime')) throw new Error('client 不应依赖 dsh-client-runtime');

// 样式表完整性：每条 CSS 条目必须括号平衡、不能有游离声明（0.2.3 曾因一条规则提前闭合，
// 把后面的 .qctx-chip 规则整个吞掉，芯片退回浏览器默认按钮样式）。
{
	const styleStart = client.indexOf('const STYLE_TEXT = [');
	const styleEnd = client.indexOf('].join("\\n");', styleStart);
	if (styleStart < 0 || styleEnd < 0) throw new Error('找不到 STYLE_TEXT 样式块');
	const styleBlock = client.slice(styleStart, styleEnd);
	const entries = [...styleBlock.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"'));
	if (entries.length < 40) throw new Error('样式条目过少: ' + entries.length);
	for (const entry of entries) {
		const open = (entry.match(/{/g) || []).length;
		const close = (entry.match(/}/g) || []).length;
		if (open !== close) throw new Error('CSS 括号不平衡: ' + entry.slice(0, 80));
		if (/^[a-z-]+\s*:/.test(entry)) throw new Error('CSS 出现游离声明: ' + entry.slice(0, 80));
	}
	const css = entries.join('\n');
	for (const selector of ['.qctx-chip{', '.qctx-anchor{', '.qctx-panel{', '.qctx-quote-card{']) {
		if (!css.includes(selector)) throw new Error('样式表缺规则: ' + selector);
	}
}

const loaded = loadClient();
if (loaded.exports.inject.join(',') !== 'slots,locale') throw new Error('client inject 必须是 slots,locale');
if (loaded.exports.__testing.quoteBlock('正文') !== '> ❝ 正文') throw new Error('quoteBlock 契约失败');

console.log('OK  manifest:', manifest.name + '@' + manifest.version);
console.log('OK  exports :', Object.keys(manifest.exports).join(' '));
console.log('OK  patch   : precise-quote / dsh-precise-quote');
console.log('OK  locale  :', Object.keys(zh).length, 'keys (zh/en aligned)');
console.log('OK  bundle  :', client.length, 'chars, key markers present');
