/**
 * dsh-precise-quote — 面向 DSH (>= 0.2.2) 的精准划词引用插件。
 * 全部代码是 ModuleLoader bundle，不依赖构建链。
 */
window.__ModuleLoader__.load({
	id: "dsh-precise-quote",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");

		/** 本插件的 locale 命名空间。 */
		const NS = "ui-precise-quote";

		/** 中文文案。 */
		const zh = {
			"quote": "引用",
			"comment": "评论",
			"quoteLabel": "引用",
			"commentPlaceholder": "写一条批注（可选）…",
			"addToChat": "添加到对话",
			"cancel": "取消",
			"confirm": "添加",
			"dockTitle": "引用",
			"dockCount": "{n} 条",
			"dockClear": "清空",
			"edit": "编辑批注",
			"save": "保存",
			"remove": "移除这条引用",
			"quoteMeta": "{lines} 行",
			"sourceFrom": "引自上文",
			"showSource": "在原消息中显示",
			"sourceLost": "原文已变，无法定位",
			"sourceAmbiguous": "同样的文字有多处，分不清是哪一处",
			"loadingEarlier": "正在加载更早的消息，查找原文…",
			"jumpFailed": "原文不在当前视图里",
			"failed": "操作失败，请重试",
			"commentEmpty": "写一句批注再添加",
			"dockEditPlaceholder": "写一条批注…",
			"quoteTooLong": "引用太长，已截断到 {n} 字",
			"emptyQuote": "没有可引用的文字",
			"expand": "展开",
			"collapse": "收起",
			"chipLabel": "聊天引用",
			"chipTitle": "聊天引用 · {n} 条",
			"selectedText": "所选文本",
			"userComment": "用户评论",
			"addComment": "添加评论…",
			"editComment": "编辑评论",
			"saveComment": "保存评论",
			"cancelEdit": "取消编辑",
			"clearAll": "清空",
			"commandQuotes": "命令消息不附带引用，引用会留在输入卡上",
			"foldFailed": "引用没能折进消息，已退回输入卡"
		};

		/** 英文文案。 */
		const en = {
			"quote": "Quote",
			"comment": "Comment",
			"quoteLabel": "Quote",
			"commentPlaceholder": "Add an optional comment…",
			"addToChat": "Add to chat",
			"cancel": "Cancel",
			"confirm": "Add",
			"dockTitle": "Quotes",
			"dockCount": "{n}",
			"dockClear": "Clear",
			"edit": "Edit comment",
			"save": "Save",
			"remove": "Remove this quote",
			"quoteMeta": "{lines} lines",
			"sourceFrom": "From earlier",
			"showSource": "Show in the original message",
			"sourceLost": "The source has changed",
			"sourceAmbiguous": "This text appears in several places; can't tell which one",
			"loadingEarlier": "Loading earlier messages to find the source…",
			"jumpFailed": "The source is not in view right now",
			"failed": "Could not do that, try again",
			"commentEmpty": "Write a comment first",
			"dockEditPlaceholder": "Write a comment…",
			"quoteTooLong": "The quote was too long; cut to {n} characters",
			"emptyQuote": "Nothing to quote",
			"expand": "Expand",
			"collapse": "Collapse",
			"chipLabel": "Chat quotes",
			"chipTitle": "Chat quotes · {n}",
			"selectedText": "Selected text",
			"userComment": "Your comment",
			"addComment": "Add a comment…",
			"editComment": "Edit comment",
			"saveComment": "Save comment",
			"cancelEdit": "Cancel edit",
			"clearAll": "Clear",
			"commandQuotes": "A command message carries no quotes; they stay on the composer",
			"foldFailed": "The quotes could not fold into the message; they are back on the composer"
		};

		/** 插件名，ModuleLoader 与样式标记共用。 */
		const PLUGIN_ID = "dsh-precise-quote";

		/** 每个会话在宿主输入框里的能力面；由不可见桥接组件写入。 */
		const sessions = new Map();

		/** 当前插件的 ctx，供读取宿主服务用。 */
		let pluginCtx = null;

		/** 把 props 里的翻译函数包成带默认回退的版本。 */
		function translateFor(sessionId, key) {
			const entry = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
			if (entry !== undefined && entry !== null) {
				const value = entry.translate(key);
				if (typeof value === "string" && value !== "" && value !== key) return value;
			}
			return zh[key] === undefined ? key : zh[key];
		}

		/** 文本里替换 {n} 这类占位。 */
		function withCount(text, count) {
			return String(text).replace("{n}", String(count));
		}

		/**
		 * 不可见桥接：宿主在 conversation.input.overlay 里渲染它，并把
		 * sessionId、inputActions、t 作为 props 传进来。引用芯片与浮层是文档级
		 * 单例，必须靠这张表找到"当前看得见的会话"对应的输入框。
		 */
		function QuoteBridge(props) {
			const latest = react.useRef(props);
			latest.current = props;

			react.useEffect(() => {
				const sessionId = props.sessionId;
				if (typeof sessionId !== "string") return undefined;
				const entry = {
					actions: () => {
						const actions = latest.current === null || latest.current === undefined ? null : latest.current.inputActions;
						return actions === null || actions === undefined ? null : actions;
					},
					translate: (key) => {
						const t = latest.current === null || latest.current === undefined ? null : latest.current.t;
						if (typeof t === "function") return t(key);
						return zh[key] === undefined ? key : zh[key];
					},
				};
				sessions.set(sessionId, entry);
				ensureShellSinkHook(sessionId);
				const stopInputWatch = bindSessionInputWatch(sessionId);
				renderComposer(sessionId);
				clearPendingRetryTimer();
				scheduleSettledPendingMarks();
				return () => {
					stopInputWatch();
					if (sessions.get(sessionId) === entry) sessions.delete(sessionId);
					lastPlainDraft.delete(sessionId);
					lastUnfoldedRaw.delete(sessionId);
					renderComposer(sessionId);
					clearPendingRetryTimer();
					schedulePendingMarks(true);
				};
			}, [props.sessionId]);

			return null;
		}

		/* ------------------------------------------------------------------ *
		 * 常量与文档级状态
		 * ------------------------------------------------------------------ */

		const BAR_ID = "dsh-quote-context-bar";
		const STYLE_ID = "dsh-quote-context-style";
		const TOAST_ID = "dsh-quote-context-toast";
		const PANEL_ID = "dsh-quote-context-panel";
		const CONTENT_SELECTOR = "[data-conversation-content]";
		const CARD_SELECTOR = "[data-composer-card]";
		const COMPOSER_SELECTOR = "[data-composer-input]";
		const GAP = 8;
		const EDGE = 8;
		const SETTLE_MS = 180;
		const TOAST_MS = 1800;
		const PANEL_CLOSE_MS = 420;
		const PANEL_MAX_WIDTH = 560;
		/** 只有引用没有正文时用来点亮发送按钮的零宽标记。 */
		const DRAFT_MARKER = "\u200B";

		/** 每个会话的待发引用。 */
		const draftQuotes = new Map();
		/** 当前选区浮条的状态。文档级单例，不分会话重复创建。 */
		const barState = {
			bar: null,
			quote: null,
			anchor: null,
			sessionId: null,
			mode: null,
			settle: null,
			suppress: false,
			pointerOnTranscript: false,
			toastTimer: null,
		};
		/** 输入卡里的芯片与预览浮层。 */
		const composerState = {
			anchors: new Map(),
			panel: null,
			sessionId: null,
			open: false,
			pinned: false,
			hover: false,
			editing: null,
			closeTimer: null,
			syncTimer: null,
			observer: null,
			ticker: null,
		};
		/** 发送瞬间折叠出去的引用，等待宿主确认或退回。 */
		const folds = new Map();
		/** 记录每个会话在 plain 闲置态下上一次见到的草稿，用于区分“空框一次性回填”与“用户正在打字”。 */
		const lastPlainDraft = new Map();
		/** 防止同一段回填原文被重复拆解。 */
		const lastUnfoldedRaw = new Map();
		/** 标记插件内部正在把拆解结果写回草稿，防止自身写回触发二次判断。 */
		const unfoldingSessions = new Set();
		/** 每个会话已绑定的 shell.state 退订函数。 */
		const inputWatches = new Map();
		/** 已挂载内存发送出口钩子的 SessionInputShell -> 还原函数。 */
		const shellSinkRestores = new Map();

		/** 浮条、芯片、浮层、消息块与提示共用的一份样式。 */
		const STYLE_TEXT = [
			"body{--dshq-accent:var(--dsw-static-deepseek-500,#4176e6);--dshq-accent-soft:color-mix(in srgb,var(--dsw-static-deepseek-500,#4176e6) 12%,transparent);--dshq-accent-hover:var(--dsw-alias-button-info-hover,#7aaaff)}",
			"body[data-ds-dark-theme]{--dshq-accent:var(--dsw-static-deepseek-450,#5686fe);--dshq-accent-soft:color-mix(in srgb,var(--dsw-static-deepseek-450,#5686fe) 18%,transparent);--dshq-accent-hover:var(--dsw-static-deepseek-400,#7aaaff)}",
			"#dsh-quote-context-bar{position:fixed;z-index:80;box-sizing:border-box;display:flex;align-items:center;gap:4px;padding:4px;border-radius:999px;background:var(--dsw-specific-input-major,#fff);border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.14));box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary,#0f1115);font-family:inherit;animation:qctx-bar-in .14s cubic-bezier(.2,.8,.25,1)}",
			"@keyframes qctx-bar-in{from{opacity:0;transform:translateY(2px) scale(.985)}to{opacity:1;transform:none}}",
			"#dsh-quote-context-bar[data-visible=false]{display:none}",
			"#dsh-quote-context-bar[data-mode=comment]{display:block;border-radius:16px;background:var(--dsw-specific-input-major,#fff);border-color:var(--dsw-alias-border-l1,rgba(15,23,42,.14))}",
			"#dsh-quote-context-bar .qctx-bar-btn{box-sizing:border-box;min-height:0;min-width:0;display:inline-flex;align-items:center;height:28px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:500;line-height:20px;cursor:pointer;white-space:nowrap;transition:background-color .15s ease,color .15s ease,opacity .15s ease}",
			"#dsh-quote-context-bar .qctx-bar-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06))}",
			"#dsh-quote-context-bar .qctx-bar-btn[data-action=quote]{color:var(--dshq-accent,#4176e6)}",
			"#dsh-quote-context-bar .qctx-bar-sep{width:.5px;height:16px;margin:0 4px;background:var(--dsw-alias-border-l1,rgba(15,23,42,.14));flex:none}",
			"#dsh-quote-context-bar .qctx-comment-box{display:flex;flex-direction:column;gap:8px;width:300px;max-width:calc(100vw - 32px);padding:10px 12px 12px;border-radius:16px}",
			"#dsh-quote-context-bar .qctx-comment-input{box-sizing:border-box;width:100%;min-height:52px;max-height:160px;padding:4px 2px;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;font-size:13px;line-height:20px;resize:none;outline:none}",
			"#dsh-quote-context-bar .qctx-comment-input::placeholder{color:var(--dsw-alias-label-caption,rgba(15,23,42,.4))}",
			"#dsh-quote-context-bar .qctx-comment-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px}",
			"#dsh-quote-context-bar .qctx-comment-actions .qctx-bar-btn{height:28px;padding:0 12px;font-size:12px;line-height:18px}",
			"#dsh-quote-context-bar .qctx-comment-actions .qctx-bar-btn[data-action=confirm]{background:var(--dshq-accent,#4176e6);color:var(--dsw-alias-label-primary-foreground,#fff)}",
			"#dsh-quote-context-bar .qctx-comment-actions .qctx-bar-btn[data-action=confirm]:hover{background:var(--dshq-accent-hover,#7aaaff)}",
			"#dsh-quote-context-bar .qctx-comment-actions .qctx-bar-btn[data-action=confirm]:disabled{opacity:.45;cursor:default}",
			"#dsh-quote-context-toast{position:fixed;z-index:90;transform:translateX(-50%);box-sizing:border-box;max-width:320px;padding:8px 12px;border-radius:12px;background:var(--dsw-alias-toast-bg,rgba(15,23,42,.92));color:var(--dsw-alias-toast-label,#fff);font:inherit;font-size:12px;line-height:18px;box-shadow:var(--dsw-elevation-prominent,0 10px 24px rgba(15,23,42,.2));display:none}",
			".qctx-anchor{order:-1;flex:none;height:36px;box-sizing:border-box;display:flex;align-items:flex-start;gap:8px;min-width:0;padding:4px 12px 0;overflow:hidden}",
			".qctx-chip{flex:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;height:26px;min-height:0;min-width:0;margin:0;padding:0 9px;border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 2%,transparent);color:var(--dsw-alias-label-secondary,rgba(15,23,42,.62));font:inherit;font-size:12px;font-weight:400;line-height:18px;cursor:pointer;-webkit-user-select:none;user-select:none;transition:background-color .14s ease,color .14s ease,border-color .14s ease}",
			".qctx-chip:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));border-color:var(--dsw-alias-border-l2,rgba(15,23,42,.14));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-chip[data-open=true]{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));border-color:var(--dsw-alias-border-l2,rgba(15,23,42,.14));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-chip svg{flex:none;width:14px;height:14px}",
			".qctx-chip-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".qctx-chip-count{font-weight:600;color:var(--dshq-accent,#4176e6);font-variant-numeric:tabular-nums}",
			".qctx-chip-chevron{flex:none;width:12px;height:12px;color:var(--dsw-alias-label-caption,rgba(15,23,42,.4));transition:transform .16s ease}",
			"@keyframes qctx-chip-bump{0%{transform:scale(.96)}60%{transform:scale(1.03)}100%{transform:scale(1)}}",
			".qctx-chip{animation:qctx-chip-bump .28s cubic-bezier(.2,.8,.25,1)}",
			".qctx-chip[data-open=true] .qctx-chip-chevron{transform:rotate(180deg)}",
			".qctx-strip-wrap{flex:1 1 auto;min-width:0;height:32px;position:relative;display:flex;flex-direction:column}",
			".qctx-strip{position:relative;flex:none;width:100%;min-width:0;height:26px;box-sizing:border-box;display:flex;align-items:center;gap:6px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none!important;-ms-overflow-style:none!important}",
			".qctx-strip::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}",
			".qctx-strip[data-reordering=true]{cursor:grabbing}",
			".qctx-strip-bar{position:absolute;left:0;right:0;bottom:0;height:5px;display:flex;align-items:center;opacity:0;pointer-events:none;transition:opacity .15s ease;-webkit-user-select:none;user-select:none}",
			".qctx-strip-bar[data-overflow=true]{opacity:1;pointer-events:auto;cursor:pointer}",
			".qctx-strip-thumb{height:2px;border-radius:999px;background:var(--dsw-alias-scrollbar-bg-l2,rgba(15,23,42,.22));will-change:transform,width;transition:height .12s ease,background-color .12s ease}",
			".qctx-strip-bar:hover .qctx-strip-thumb,.qctx-strip-bar[data-dragging=true] .qctx-strip-thumb{height:3.5px;background:var(--dshq-accent,#4176e6)}",
			".qctx-mini{position:relative;flex:0 0 auto;min-width:152px;max-width:248px;height:26px;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;padding:0 4px 0 8px;border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 2.2%,transparent);color:var(--dsw-alias-label-secondary,rgba(15,23,42,.66));font:inherit;font-size:12px;line-height:18px;cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;transition:background-color .14s ease,border-color .14s ease,color .14s ease,box-shadow .14s ease}",
			".qctx-mini:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));border-color:var(--dsw-alias-border-l2,rgba(15,23,42,.14));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-mini[data-dragging=true]{z-index:5;cursor:grabbing;border-color:var(--dshq-accent,#4176e6);background:var(--dsw-specific-input-major,#fff);color:var(--dsw-alias-label-primary,#0f1115);box-shadow:0 4px 14px rgba(15,23,42,.18);will-change:transform}",
			".qctx-mini-idx{flex:none;font-size:11px;font-weight:600;color:var(--dshq-accent,#4176e6);font-variant-numeric:tabular-nums}",
			".qctx-mini-body{min-width:0;flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".qctx-mini-note{color:var(--dsw-alias-label-primary,#0f1115);font-weight:500}",
			".qctx-mini-del{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;min-width:0;min-height:0;margin:0;padding:0;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-caption,rgba(15,23,42,.42));font:inherit;font-size:13px;line-height:1;cursor:pointer;transition:background-color .12s ease,color .12s ease}",
			".qctx-mini-del:hover{background:var(--dsw-alias-interactive-bg-hover-danger,rgba(239,68,68,.12));color:var(--dsw-alias-state-error-primary,#dc2626)}",
			".qctx-panel{position:fixed;z-index:80;box-sizing:border-box;display:flex;flex-direction:column;min-width:0;border-radius:14px;background:var(--dsw-specific-input-major,#fbfcfd);-webkit-backdrop-filter:blur(24px) saturate(160%);backdrop-filter:blur(24px) saturate(160%);box-shadow:0 1px 2px rgba(15,23,42,.06),0 14px 36px -10px rgba(15,23,42,.22),inset 0 1px 0 rgba(255,255,255,.45);border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));color:var(--dsw-alias-label-primary,#0f1115);font-family:var(--dsw-font-family,inherit);overflow:hidden;transform-origin:bottom left;animation:qctx-panel-in .16s cubic-bezier(.2,.8,.25,1)}",
			"@keyframes qctx-panel-in{from{opacity:0;transform:translateY(4px) scale(.985)}to{opacity:1;transform:none}}",
			".qctx-panel[data-visible=false]{display:none}",
			"body[data-ds-dark-theme] .qctx-panel{box-shadow:0 1px 2px rgba(0,0,0,.28),0 16px 40px -12px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.05)}",
			".qctx-panel-scroll{position:relative;flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}",
			".qctx-panel-scroll[data-reordering=true]{cursor:grabbing}",
			".qctx-panel-scroll::-webkit-scrollbar{width:8px}",
			".qctx-panel-scroll::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2,rgba(15,23,42,.18));border-radius:999px}",
			".qctx-panel-scroll::-webkit-scrollbar-track{background:transparent}",
			".qctx-entry{position:relative;transition:background-color .28s ease,box-shadow .14s ease}",
			".qctx-entry[data-dragging=true]{z-index:6;background:var(--dsw-specific-input-major,#fbfcfd);box-shadow:0 6px 20px rgba(15,23,42,.2);border-radius:8px;will-change:transform}",
			".qctx-entry[data-focus-pulse=true]{background:color-mix(in srgb,var(--dshq-accent,#4176e6) 10%,transparent)}",
			".qctx-entry[data-focus-pulse=true] .qctx-entry-head{background:color-mix(in srgb,var(--dshq-accent,#4176e6) 18%,transparent)}",
			".qctx-entry[data-focus-pulse=true] .qctx-entry-index{color:var(--dshq-accent,#4176e6)}",
			".qctx-entry+.qctx-entry{border-top:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1))}",
			".qctx-entry-head{display:flex;align-items:center;gap:6px;padding:6px 8px 6px 12px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 3%,transparent);transition:background-color .3s ease;-webkit-user-select:none;user-select:none}",
			".qctx-entry-head[data-sortable=true]{cursor:grab;touch-action:none}",
			".qctx-entry[data-dragging=true] .qctx-entry-head{cursor:grabbing;background:var(--dshq-accent-soft,rgba(65,118,230,.14))}",
			".qctx-entry-grip{flex:none;font-size:11px;line-height:1;letter-spacing:-1px;color:var(--dsw-alias-label-caption,rgba(15,23,42,.34));opacity:.75}",
			".qctx-entry-index{flex:none;font-size:11px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-caption,rgba(15,23,42,.4));font-variant-numeric:tabular-nums}",
			".qctx-entry-title{min-width:0;flex:1 1 auto;font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary,rgba(15,23,42,.62));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".qctx-entry-tools{display:flex;align-items:center;gap:2px;flex:none;margin-inline-start:auto}",
			".qctx-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;min-height:0;min-width:0;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-caption,rgba(15,23,42,.48));cursor:pointer;opacity:.72;transition:opacity .12s ease,background-color .12s ease,color .12s ease}",
			".qctx-icon-btn svg{width:13px;height:13px}",
			".qctx-entry:hover .qctx-icon-btn,.qctx-entry:focus-within .qctx-icon-btn,.qctx-icon-btn:hover{opacity:1}",
			".qctx-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-icon-btn[data-danger=true]:hover{background:var(--dsw-alias-interactive-bg-hover-danger,rgba(239,68,68,.12));color:var(--dsw-alias-state-error-primary,#dc2626)}",
			".qctx-entry-body{display:flex;flex-direction:column;gap:3px;padding:8px 12px 10px}",
			".qctx-entry-label{font-size:10px;line-height:16px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-caption,rgba(15,23,42,.4));opacity:.85}",
			".qctx-entry-quote{display:block;box-sizing:border-box;width:100%;min-width:0;margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-primary,#0f1115);font:inherit;font-size:13px;line-height:20px;text-align:start;white-space:pre-wrap;word-break:break-word;cursor:pointer;transition:color .14s ease}",
			".qctx-entry-quote:hover{color:var(--dshq-accent,#4176e6);text-decoration:underline;text-underline-offset:2px;text-decoration-color:var(--dshq-accent-soft)}",
			".qctx-entry-comment{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#0f1115);white-space:pre-wrap;word-break:break-word}",
			".qctx-entry-comment[data-empty=true]{color:var(--dsw-alias-label-caption,rgba(15,23,42,.4));cursor:pointer}",
			".qctx-entry-comment[data-empty=true]:hover{color:var(--dshq-accent,#4176e6)}",
			".qctx-entry-edit{box-sizing:border-box;width:100%;min-height:52px;max-height:180px;margin:0;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:13px;line-height:20px;resize:none;outline:none;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2,rgba(15,23,42,.14));transition:box-shadow .14s ease}",
			".qctx-entry-edit:focus{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 26%,transparent)}",
			".qctx-entry-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-top:2px}",
			".qctx-entry-btn{height:24px;min-height:0;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,rgba(15,23,42,.62));font:inherit;font-size:12px;line-height:18px;cursor:pointer;transition:background-color .12s ease,color .12s ease}",
			".qctx-entry-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-entry-btn[data-primary=true]{background:var(--dshq-accent,#4176e6);color:var(--dsw-alias-label-primary-foreground,#fff)}",
			".qctx-entry-btn[data-primary=true]:hover{background:var(--dshq-accent-hover,#7aaaff)}",
			".qctx-panel-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:5px 10px;border-top:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));background:color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 3%,transparent)}",
			".qctx-foot-btn{height:24px;min-height:0;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,rgba(15,23,42,.62));font:inherit;font-size:12px;line-height:18px;cursor:pointer}",
			".qctx-foot-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-quote-card{display:block;box-sizing:border-box;max-width:100%;margin:6px 0 10px;padding:0;border:0;background:transparent;font-family:inherit}",
			".qctx-quote-main{display:block;min-width:0;padding-inline-start:12px;border-inline-start:2px solid var(--dsw-alias-border-l2,rgba(15,23,42,.14))}",
			".qctx-quote-card[data-has-body=true] .qctx-quote-main{cursor:pointer}",
			".qctx-quote-head{display:flex;align-items:center;gap:4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-caption,rgba(15,23,42,.48));-webkit-user-select:none;user-select:none}",
			".qctx-quote-title{min-width:0;flex:0 1 auto;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:inherit}",
			".qctx-quote-reveal{flex:none;margin-left:-5px;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;min-height:0;min-width:0;padding:0;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-caption,rgba(15,23,42,.48));cursor:pointer;transition:background-color .12s ease,color .12s ease}",
			".qctx-quote-reveal:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.06));color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-quote-reveal svg{width:13px;height:13px}",
			".qctx-quote-body{margin-top:2px;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,rgba(15,23,42,.62));display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}",
			".qctx-quote-card[data-expanded=true] .qctx-quote-body{display:block;-webkit-line-clamp:unset;overflow:visible}",
			".qctx-quote-comment{display:block;margin-top:6px;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#0f1115)}",
			".qctx-quote-loose{display:block;white-space:pre-wrap;word-break:break-word}",
			".qctx-quote-wrap{display:contents}",
			".qctx-quote-inline{display:inline-flex;align-items:center;gap:4px;max-width:100%;vertical-align:bottom;color:var(--dsw-alias-label-secondary,rgba(15,23,42,.62))}",
			".qctx-quote-inline>svg{flex:none;width:12px;height:12px;opacity:.85}",
			// 引号：宽 .67em、按字形裁边，和旁边文字的顶端对齐（引号在左上角）。卡片标题 12px 字下是 8px 宽。
			// 图标先跟文字行居中，再往上提到字顶：拉丁字母的字顶（F、l 的顶）比居中位置高 .07em，汉字的字顶高 .18em。
			".qctx-chip svg.qctx-quote-mark,.qctx-quote-head svg.qctx-quote-mark,.qctx-quote-inline svg.qctx-quote-mark{flex:none;width:.67em;height:.57em;transform:translateY(-.07em);opacity:.9}",
			"svg.qctx-quote-mark[data-cjk]{transform:translateY(-.18em)}",
			"[data-qctx-rel=true]{position:relative}",
			".qctx-flow-layer{position:absolute;top:0;left:0;width:0;height:0;margin:0!important;padding:0;border:0;pointer-events:none;user-select:none;-webkit-user-select:none;z-index:6;overflow:visible;font-size:0;line-height:0}",
			".qctx-pending-group{position:absolute;inset:0;pointer-events:none}",
			".qctx-pending-mark{position:absolute;border-radius:4px;background:color-mix(in srgb,var(--dshq-accent,#4176e6) 24%,transparent);pointer-events:none;transition:background-color .15s ease}",
			".qctx-pending-badge{position:absolute;z-index:1;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:max-content;min-width:16px;height:16px;flex:none;margin:0;padding:0 3px;border:1.5px solid var(--dsw-specific-input-major,#fff);border-radius:999px;background:var(--dshq-accent,#4176e6);color:#fff;font-family:var(--dsw-font-family,system-ui,sans-serif);font-size:10px;font-weight:600;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums;box-shadow:0 1px 3px rgba(15,23,42,.22);pointer-events:auto;cursor:pointer;user-select:none;-webkit-user-select:none;transform:translate(-35%,-55%);transition:transform .12s ease,background-color .12s ease}",
			".qctx-pending-badge::after{content:\"\";position:absolute;inset:-4px;border-radius:999px}",
			".qctx-pending-badge:hover{background:var(--dshq-accent-hover,#7aaaff);transform:translate(-35%,-55%) scale(1.08)}",
			".qctx-badge-tip{position:fixed;z-index:95;max-width:280px;padding:5px 8px;border-radius:6px;background:var(--dsw-alias-tooltip-bg,rgba(15,23,42,.94));color:var(--dsw-alias-tooltip-label,#fff);font-family:var(--dsw-font-family,system-ui,sans-serif);font-size:12px;font-weight:400;line-height:18px;white-space:pre-wrap;word-break:break-word;pointer-events:none;box-shadow:0 4px 14px rgba(15,23,42,.2)}",
			"body[data-ds-dark-theme] .qctx-pending-badge{border-color:var(--dsw-alias-bg-layer-1,#17181c)}",
			".qctx-flash-layer{position:fixed;inset:0;pointer-events:none;z-index:75}",
			".qctx-flash-group{position:absolute;inset:0;pointer-events:none}",
			".qctx-flash-mark{position:absolute;border-radius:4px;background:color-mix(in srgb,var(--dshq-accent,#4176e6) 28%,transparent);pointer-events:none;animation:qctx-flash 1.6s ease-out forwards}",
			".qctx-flash-layer>.qctx-flash-mark{position:fixed}",
			"@keyframes qctx-flash{0%{opacity:1}80%{opacity:1}100%{opacity:0}}",
			"#dsh-quote-context-toast[data-visible=true]{display:block}"
		].join("\n");

		function ensureStyle(doc) {
			if (doc === undefined || doc === null) return;
			let style = doc.getElementById(STYLE_ID);
			if (style === null) {
				style = doc.createElement("style");
				style.id = STYLE_ID;
				style.setAttribute("data-plugin", PLUGIN_ID);
				(doc.head === null || doc.head === undefined ? doc.documentElement : doc.head).appendChild(style);
			}
			if (style.textContent !== STYLE_TEXT) {
				style.textContent = STYLE_TEXT;
			}
		}

		/* ------------------------------------------------------------------ *
		 * 小工具
		 * ------------------------------------------------------------------ */

		const SVG_NS = "http://www.w3.org/2000/svg";
		/** 线性图标路径；16×16 视图，描边 1.5。 */
		const ICONS = {
			pencil: "M11.2 2.6l2.2 2.2-7.4 7.4-2.9.7.7-2.9z",
			trash: "M2.8 4.4h10.4M6.4 4.4V2.9h3.2v1.5M4.4 4.4l.6 8.2h6l.6-8.2",
			chevron: "M4 6.2l4 3.8 4-3.8",
			arrowUp: "M8 12.4V3.8M4.6 7.2L8 3.8l3.4 3.4",
			quote: "M2.862 0.633L3.25 1.216C2.489 1.721 1.935 2.462 1.655 3.307H3.039V6.756H0.05V4.571C0.05 2.753 0.961 1.056 2.476 0.05L2.862 0.633ZM7.558 0.633L7.946 1.216C7.184 1.721 6.63 2.462 6.351 3.307H7.735V6.756H4.745V4.571C4.745 2.753 5.656 1.056 7.171 0.05L7.558 0.633Z"
		};

		/** 实心图标：引号画成描边会像数字“66”，实心才认得出是引号。字形取自 DSH 自己的引号（QuotePreview 的 QuoteMarkIcon），方底尖钩。 */
		const FILLED_ICONS = new Set(["quote"]);
		/** 非 16×16 的图标：引号按字形本身裁边，不留空白，左上对齐靠样式（.qctx-quote-mark）。 */
		const ICON_VIEWBOX = { quote: "0 0 8 6.8" };
		/** 图标自带的类名：引号统一用 .qctx-quote-mark 定大小和位置。 */
		const ICON_CLASS = { quote: "qctx-quote-mark" };

		/** 文字里有汉字、假名、谚文：引号按汉字的字顶对齐（比拉丁字母的字顶高一点）。 */
		const CJK_TEXT = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/u;
		function hasCjk(text) {
			return CJK_TEXT.test(String(text === null || text === undefined ? "" : text));
		}

		function iconClass(name, className) {
			const own = ICON_CLASS[name];
			const extra = typeof className === "string" && className !== "" ? className : "";
			return own === undefined ? extra : (extra === "" ? own : own + " " + extra);
		}

		/** 造一个描边 SVG 图标；没有 SVG 能力时退回文字占位。 */
		function iconNode(name, className) {
			const doc = document;
			const path = ICONS[name];
			if (typeof doc.createElementNS === "function" && typeof path === "string") {
				const svg = doc.createElementNS(SVG_NS, "svg");
				svg.setAttribute("viewBox", ICON_VIEWBOX[name] || "0 0 16 16");
				if (FILLED_ICONS.has(name)) {
					svg.setAttribute("fill", "currentColor");
					svg.setAttribute("stroke", "none");
				} else {
					svg.setAttribute("fill", "none");
					svg.setAttribute("stroke", "currentColor");
					svg.setAttribute("stroke-width", "1.5");
					svg.setAttribute("stroke-linecap", "round");
					svg.setAttribute("stroke-linejoin", "round");
				}
				svg.setAttribute("aria-hidden", "true");
				const cls = iconClass(name, className);
				if (cls !== "") svg.setAttribute("class", cls);
				const shape = doc.createElementNS(SVG_NS, "path");
				shape.setAttribute("d", path);
				svg.append(shape);
				return svg;
			}
			const fallback = doc.createElement("span");
			fallback.setAttribute("aria-hidden", "true");
			if (typeof className === "string" && className !== "") fallback.className = className;
			fallback.textContent = "•";
			return fallback;
		}

		function clamp(value, min, max) {
			return Math.min(Math.max(value, min), Math.max(min, max));
		}

		function closestFrom(node, selector) {
			if (node === null || node === undefined) return null;
			let element = node.nodeType === 1 ? node : node.parentElement;
			if (element === null || element === undefined || typeof element.closest !== "function") return null;
			if (typeof selector === "string" && selector.indexOf(",") !== -1) {
				for (const part of selector.split(",")) {
					const hit = element.closest(part.trim());
					if (hit !== null) return hit;
				}
				return null;
			}
			return element.closest(selector);
		}

		function insideBar(node) {
			return closestFrom(node, "#" + BAR_ID + ", #" + TOAST_ID) !== null;
		}

		/** 把一段文字里目标串出现的次数数出来，用于同文本多次出现时选第几个。 */
		function occurrenceCount(haystack, needle) {
			const text = String(haystack);
			const target = String(needle);
			if (target === "") return 0;
			let count = 0;
			let at = text.indexOf(target);
			while (at !== -1) {
				count += 1;
				at = text.indexOf(target, at + 1);
			}
			return count;
		}

		/** 选区矩形在视觉视口里的副本；getBoundingClientRect 直接返回也能用。 */
		function rectOf(range) {
			if (range === null || range === undefined || typeof range.getBoundingClientRect !== "function") return null;
			let rect = range.getBoundingClientRect();
			if (rect === null || rect === undefined || (rect.width === 0 && rect.height === 0)) {
				const rects = typeof range.getClientRects === "function" ? range.getClientRects() : null;
				rect = rects === null || rects.length === 0 ? null : rects[0];
			}
			if (rect === null || rect === undefined) return null;
			return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
		}

		/**
		 * 计算 DOM 点 (container, offset) 在 collectTextNodes(root) 拼接文本中的精确字符偏移量。
		 * 与 rangeForQuote 使用完全相同的文本节点序列，消除 Range.toString() 与 textContent 口径差异。
		 */
		function domPointOffsetInRow(row, nodes, container, offset) {
			if (row === null || container === null || container === undefined) return null;
			let total = 0;
			for (let index = 0; index < nodes.length; index += 1) {
				const textNode = nodes[index];
				const len = textNode.nodeValue === null ? 0 : textNode.nodeValue.length;
				if (textNode === container) {
					return total + Math.max(0, Math.min(Number(offset) || 0, len));
				}
				total += len;
			}
			// 端点不在采集到的文字里（落在元素边界上，或落在不算内容的字里）：数一数它前面有多少采集到的字，
			// 也就是收到它后面的第一个正文字。按文档顺序走，不依赖 Range.comparePoint。
			if (typeof row.contains === "function" && !row.contains(container)) return null;
			const stop = container.nodeType === 3
				? container
				: (container.childNodes[Number(offset) || 0] || nextInDocument(container, true));
			const collected = new Set(nodes);
			let acc = 0;
			for (let node = row.firstChild; node !== null && node !== undefined && node !== stop; node = nextInDocument(node, false)) {
				if (typeof row.contains === "function" && !row.contains(node)) break;
				if (node.nodeType === 3 && collected.has(node)) acc += node.nodeValue === null ? 0 : node.nodeValue.length;
			}
			return acc;
		}

		/** 从 at 起跳过空白，返回第一个非空白字符的位置。 */
		function skipSpaceForward(text, at) {
			let index = Math.max(0, Math.min(text.length, at));
			while (index < text.length && /\s/u.test(text[index])) index += 1;
			return index;
		}

		/** 从 at 往回跳过空白，返回最后一个非空白字符之后的位置。 */
		function skipSpaceBackward(text, at) {
			let index = Math.max(0, Math.min(text.length, at));
			while (index > 0 && /\s/u.test(text[index - 1])) index -= 1;
			return index;
		}

		function anchorRowOf(node) {
			return closestFrom(node, "[data-chat-anchor-key]") || closestFrom(node, "[data-chat-node-key]");
		}

		/** 文档顺序里的下一个节点；skipChildren 为真时跳过当前节点的子树。 */
		function nextInDocument(node, skipChildren) {
			if (!skipChildren && node.firstChild !== null && node.firstChild !== undefined) return node.firstChild;
			for (let cur = node; cur !== null && cur !== undefined; cur = cur.parentNode) {
				if (cur.nextSibling !== null && cur.nextSibling !== undefined) return cur.nextSibling;
			}
			return null;
		}

		/** 选区覆盖的文字节点（按文档顺序，端点处已裁好），每段标明算不算内容。只走选区内部，不扫整个对话。 */
		function textPiecesInRange(range) {
			const out = [];
			const sc = range.startContainer;
			const ec = range.endContainer;
			if (sc === null || sc === undefined || ec === null || ec === undefined) return null;
			let node = sc.nodeType === 3 ? sc : (sc.childNodes[range.startOffset] || nextInDocument(sc, true));
			const stop = ec.nodeType === 3 ? null : (ec.childNodes[range.endOffset] || nextInDocument(ec, true));
			const cache = new Map();
			let guard = 0;
			while (node !== null && node !== undefined && node !== stop) {
				guard += 1;
				if (guard > 20000) return null;
				if (node.nodeType === 3) {
					const value = String(node.nodeValue || "");
					const from = node === sc ? Math.max(0, Math.min(value.length, Number(range.startOffset) || 0)) : 0;
					const to = node === ec ? Math.max(0, Math.min(value.length, Number(range.endOffset) || 0)) : value.length;
					if (to > from) out.push({ text: value.slice(from, to), excluded: isOutsideContent(node, cache) });
					if (node === ec) break;
				}
				node = nextInDocument(node, false);
			}
			return out;
		}

		/**
		 * 选中的文字，去掉不算内容的部分。浏览器的 selection.toString() 保留换行和段落，但会带上读屏专用的隐藏字
		 * （每行“已停止”前面都藏着一个）和会换字的那一组里正显示的那段。这里按文档顺序把选区里的文字逐段对回
		 * toString 的结果，删掉不算内容的那几段；不显示的段（toString 里本来就没有）直接跳过。
		 * 对不上（浏览器改写了文字，如 text-transform）时返回 null，交给旧的取法。
		 */
		function contentTextOfSelection(raw, range) {
			if (range === null || range === undefined || range.startContainer === undefined) return null;
			const pieces = textPiecesInRange(range);
			if (pieces === null) return null;
			if (!pieces.some((piece) => piece.excluded && /\S/u.test(piece.text))) return raw;
			const drop = new Uint8Array(raw.length);
			let at = 0;
			for (const piece of pieces) {
				const chars = piece.text.replace(/\s+/gu, "");
				if (chars === "") continue;
				let q = at;
				const hits = [];
				for (const ch of chars) {
					while (q < raw.length && /\s/u.test(raw[q])) q += 1;
					if (q >= raw.length || raw[q] !== ch) break;
					hits.push(q);
					q += 1;
				}
				if (hits.length === chars.length) {
					if (piece.excluded) for (const index of hits) drop[index] = 1;
					at = q;
				} else if (!piece.excluded) {
					return null;
				}
			}
			let out = "";
			for (let index = 0; index < raw.length; index += 1) if (drop[index] === 0) out += raw[index];
			return out.replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/gu, "\n\n");
		}

		/** 选中的文字（规则同 collectTextNodes：不算内容的字不进引用）。 */
		function extractCleanSelectionText(selection, range) {
			const raw = String(selection.toString());
			try {
				const clean = contentTextOfSelection(raw, range);
				if (clean !== null) return clean;
			} catch (error) {
				// 对不上时用旧的取法
			}
			return legacySelectionText(raw, range);
		}

		/** 旧的取法：KaTeX 公式剥掉隐藏的 MathML 层，其余用 toString 并去掉多出来的卡片标题。 */
		function legacySelectionText(raw, range) {
			if (range !== null && typeof range.cloneContents === "function") {
				try {
					const container = range.commonAncestorContainer;
					const el = container && container.nodeType === 1 ? container : container ? container.parentElement : null;
					const hasKatex = el !== null && (closestFrom(el, ".katex") !== null || (typeof el.querySelector === "function" && el.querySelector(".katex-mathml") !== null));
					if (hasKatex) {
						const frag = range.cloneContents();
						if (frag && typeof frag.querySelectorAll === "function") {
							for (const hidden of Array.from(frag.querySelectorAll(".katex-mathml, math, [hidden], .qctx-quote-head, .qctx-flow-layer, [data-qctx=\"badge\"], [data-qctx=\"badge-tip\"]"))) {
								hidden.remove();
							}
							return String(frag.textContent || "");
						}
					}
				} catch (error) {
					// 回退默认 selection.toString()
				}
			}
			return stripQuoteCardHeads(raw, range);
		}

		/**
		 * 引用卡片的标题行已设为不可选中；个别浏览器仍会把夹在选区中间的不可选文字算进 toString。
		 * 只剔除“多出来”的那几次：选区真正覆盖的正文里本来就有的同样文字原样保留。
		 */
		/** 引用卡片标题在各语言下的文字。 */
		const QUOTE_HEAD_LABELS = [zh.sourceFrom, en.sourceFrom].filter((label) => typeof label === "string" && label !== "");

		function stripQuoteCardHeads(text, range) {
			// 绝大多数选区里没有卡片标题字样：直接返回，不去扫描页面。
			if (!QUOTE_HEAD_LABELS.some((label) => text.includes(label))) return text;
			if (range === null || range === undefined || typeof range.intersectsNode !== "function") return text;
			const container = range.commonAncestorContainer;
			const scope = container === null || container === undefined ? null : (container.nodeType === 1 ? container : container.parentElement);
			if (scope === null || typeof scope.querySelectorAll !== "function") return text;
			const heads = Array.from(scope.querySelectorAll(".qctx-quote-head")).filter((head) => {
				try {
					return range.intersectsNode(head);
				} catch (error) {
					return false;
				}
			});
			if (heads.length === 0) return text;
			const label = String(heads[0].textContent || "").trim();
			if (label === "") return text;
			const count = (value) => {
				let total = 0;
				for (let at = value.indexOf(label); at !== -1; at = value.indexOf(label, at + label.length)) total += 1;
				return total;
			};
			let bodyText = "";
			for (const node of collectTextNodes(scope, [])) {
				try {
					if (range.intersectsNode(node)) bodyText += node.nodeValue === null ? "" : node.nodeValue;
				} catch (error) {
					// 判断失败时按未覆盖处理
				}
			}
			let extra = count(text) - count(bodyText);
			let out = text;
			while (extra > 0) {
				const at = out.indexOf(label);
				if (at === -1) break;
				let end = at + label.length;
				if (out.charAt(end) === "\n") end += 1;
				out = out.slice(0, at) + out.slice(end);
				extra -= 1;
			}
			return out;
		}

		function quoteCardTextOf(node) {
			return closestFrom(node, ".qctx-quote-body, .qctx-quote-comment");
		}

		/** 节点是否属于已发送引用卡片里的正文内容：原文、批注，以及同一行 ref 之后的旧式散文。 */
		function isQuoteCardContent(node) {
			return quoteCardTextOf(node) !== null || closestFrom(node, '[data-qctx="loose"]') !== null;
		}

		/** 不在对话里的文字：排队待发的消息。 */
		const NOT_QUOTABLE_SELECTOR = "[data-queue-dock]";

		/** 插件自己的界面：标题行、角标、高亮层、浮条、芯片、紧凑摘要……不属于任何消息的正文。 */
		function isPluginChrome(node) {
			const owner = closestFrom(node, "[data-qctx]");
			if (owner === null) return false;
			// 紧凑摘要（排队列表等处的一行“💬 原文…”）只是摘要，不是消息里真实的文字。
			if (closestFrom(node, ".qctx-quote-inline") !== null) return true;
			if (isQuoteCardContent(node)) return false;
			// 卡片外框本身（选区端点落在卡片元素上、而不是文字里）不算界面；标题行算。
			if (owner.getAttribute("data-qctx") === "quote" && closestFrom(node, ".qctx-quote-head") === null) return false;
			return true;
		}

		/** 只收集引用卡片里的原文与批注文字，跳过标题行。 */
		function collectQuoteCardText(node, into) {
			for (let child = node.firstChild; child !== null; child = child.nextSibling) {
				if (child.nodeType !== 1) continue;
				const cls = typeof child.className === "string" ? child.className : "";
				if (/(^|\s)qctx-quote-(body|comment)(\s|$)/u.test(cls)) collectTextNodes(child, into);
				else if (!/(^|\s)qctx-quote-head(\s|$)/u.test(cls)) collectQuoteCardText(child, into);
			}
			return into;
		}
		/**
		 * 一段选区在消息里的坐标：行键、偏移、出现序号与总次数、前后文，以及分层编号（见 blockPathAt）。
		 * 选区和发送前按高亮刷新坐标（anchorFromLiveSegments）共用。text 是选中的文字（已去掉不算内容的字和首尾空白）。
		 */
		function anchorForRange(range, text) {
			const todoStart = closestFrom(range.startContainer, '[data-testid="todo-panel"]');
			const todoEnd = closestFrom(range.endContainer, '[data-testid="todo-panel"]');
			const startRow = todoStart !== null && todoStart === todoEnd ? todoStart : anchorRowOf(range.startContainer);
			const endRow = todoStart !== null && todoStart === todoEnd ? todoEnd : anchorRowOf(range.endContainer);
			// 必须声明：否则 anchor 会漏成全局变量，选区不在任何消息行里时还会沿用上一次选区的坐标。
			let anchor = null;

			if (startRow !== null && startRow === endRow) {
				const row = startRow;
				let ordinal = 1;
				let total = 1;
				let startOffset = null;
				let prefix = "";
				let suffix = "";
				let startPath = null;
				try {
					const nodes = collectTextNodes(row, []);
					let full = "";
					for (const node of nodes) full += node.nodeValue === null ? "" : node.nodeValue;
					const normalizedFull = full.replace(/\u00a0/gu, " ");
					const rawStart = domPointOffsetInRow(row, nodes, range.startContainer, range.startOffset);
					const rawEnd = domPointOffsetInRow(row, nodes, range.endContainer, range.endOffset);
					if (rawStart !== null) {
						// 端点落在空白或不算内容的字上时，收到旁边的正文：按行里实际的文字跳过空白，不按 toString 的空白去数。
						startOffset = skipSpaceForward(normalizedFull, rawStart);
						const trimmedEnd = rawEnd === null ? null : skipSpaceBackward(normalizedFull, rawEnd);
						const endOffsetInFull = trimmedEnd !== null && trimmedEnd >= startOffset
							? trimmedEnd
							: startOffset + text.length;
						let count = 0;
						let at = normalizedFull.indexOf(text);
						let bestOrdinal = 1;
						let bestDist = Infinity;
						while (at !== -1) {
							count += 1;
							const dist = Math.abs(at - startOffset);
							if (dist < bestDist) {
								bestDist = dist;
								bestOrdinal = count;
							}
							at = normalizedFull.indexOf(text, at + 1);
						}
						if (count === 0) {
							const compactFull = stripAllWhitespaceMap(normalizedFull);
							const compactTarget = stripAllWhitespaceMap(text);
							if (compactTarget.text !== "") {
								let cAt = compactFull.text.indexOf(compactTarget.text);
								while (cAt !== -1) {
									count += 1;
									const mappedStart = compactFull.map[cAt];
									const dist = Math.abs(mappedStart - startOffset);
									if (dist < bestDist) {
										bestDist = dist;
										bestOrdinal = count;
									}
									cAt = compactFull.text.indexOf(compactTarget.text, cAt + 1);
								}
							}
						}
						total = Math.max(1, count);
						ordinal = Math.min(Math.max(1, bestOrdinal), total);
						prefix = normalizedFull.slice(Math.max(0, startOffset - REF_CONTEXT_LENGTH), startOffset);
						suffix = normalizedFull.slice(endOffsetInFull, endOffsetInFull + REF_CONTEXT_LENGTH);
						startPath = blockPathAt(row, nodes, startOffset, false);
					} else {
						const before = document.createRange();
						before.setStart(row, 0);
						before.setEnd(range.startContainer, range.startOffset);
						const beforeText = before.toString();
						const rowText = String(row.textContent || "");
						ordinal = occurrenceCount(beforeText, text) + 1;
						total = Math.max(ordinal, occurrenceCount(rowText, text));
						prefix = rowText.slice(Math.max(0, beforeText.length - REF_CONTEXT_LENGTH), beforeText.length);
						suffix = rowText.slice(beforeText.length + text.length, beforeText.length + text.length + REF_CONTEXT_LENGTH);
					}
				} catch (error) {
					ordinal = 1;
					total = 1;
				}
				const isTodoPanel = row.getAttribute && row.getAttribute("data-testid") === "todo-panel";
				anchor = {
					key: isTodoPanel ? "dock:todo-panel" : String(row.getAttribute("data-chat-anchor-key") || ""),
					nodeKey: isTodoPanel ? "dock:todo-panel" : String((row.getAttribute("data-chat-node-key") || (closestFrom(row, "[data-chat-node-key]") ? closestFrom(row, "[data-chat-node-key]").getAttribute("data-chat-node-key") : "")) || ""),
					inBody: !isInsideDisclosureSummary(range.startContainer, row),
					ordinal: ordinal,
					total: total,
					prefix: prefix,
					suffix: suffix,
				};
				if (Number.isSafeInteger(startOffset) && startOffset >= 0) anchor.start = startOffset;
				if (startPath !== null) anchor.path = startPath;
			} else if (startRow !== null && endRow !== null && startRow !== endRow) {
				// 跨两条消息/跨块拖选：同时记录起点行与终点行精确偏移，实现跨条常驻高亮与跳回闪烁
				let sOffset = null;
				let eOffset = null;
				let prefix = "";
				let suffix = "";
				let sPath = null;
				let ePath = null;
				try {
					const sTarget = processGroupHeaderEl(startRow) !== null && isInsideDisclosureSummary(range.startContainer, startRow)
						? processGroupHeaderEl(startRow)
						: startRow;
					const sNodes = collectTextNodes(sTarget, []);
					let sFull = "";
					for (const n of sNodes) sFull += n.nodeValue === null ? "" : n.nodeValue;
					sFull = sFull.replace(/\u00a0/gu, " ");
					const rawS = domPointOffsetInRow(sTarget, sNodes, range.startContainer, range.startOffset);
					if (rawS !== null) {
						sOffset = skipSpaceForward(sFull, Math.min(sFull.length, Math.max(0, rawS)));
						prefix = sFull.slice(Math.max(0, sOffset - REF_CONTEXT_LENGTH), sOffset);
						sPath = blockPathAt(sTarget, sNodes, sOffset, false);
					}
					const eTarget = processGroupHeaderEl(endRow) !== null && isInsideDisclosureSummary(range.endContainer, endRow)
						? processGroupHeaderEl(endRow)
						: endRow;
					const eNodes = collectTextNodes(eTarget, []);
					let eFull = "";
					for (const n of eNodes) eFull += n.nodeValue === null ? "" : n.nodeValue;
					eFull = eFull.replace(/\u00a0/gu, " ");
					const rawE = domPointOffsetInRow(eTarget, eNodes, range.endContainer, range.endOffset);
					if (rawE !== null) {
						eOffset = skipSpaceBackward(eFull, Math.min(eFull.length, Math.max(0, rawE)));
						suffix = eFull.slice(eOffset, eOffset + REF_CONTEXT_LENGTH);
						ePath = blockPathAt(eTarget, eNodes, eOffset, true);
					}
				} catch (error) {
					// 忽略局部测量异常，使用已得端点
				}
				anchor = {
					key: String(startRow.getAttribute("data-chat-anchor-key") || ""),
					nodeKey: String((startRow.getAttribute("data-chat-node-key") || (closestFrom(startRow, "[data-chat-node-key]") ? closestFrom(startRow, "[data-chat-node-key]").getAttribute("data-chat-node-key") : "")) || ""),
					endKey: String(endRow.getAttribute("data-chat-anchor-key") || ""),
					endNodeKey: String((endRow.getAttribute("data-chat-node-key") || (closestFrom(endRow, "[data-chat-node-key]") ? closestFrom(endRow, "[data-chat-node-key]").getAttribute("data-chat-node-key") : "")) || ""),
					inBody: !isInsideDisclosureSummary(range.startContainer, startRow),
					endInBody: !isInsideDisclosureSummary(range.endContainer, endRow),
					ordinal: 1,
					total: 1,
					prefix: prefix,
					suffix: suffix,
				};
				if (Number.isSafeInteger(sOffset) && sOffset >= 0) anchor.start = sOffset;
				if (Number.isSafeInteger(eOffset) && eOffset >= 0) anchor.end = eOffset;
				if (sPath !== null) anchor.path = sPath;
				if (ePath !== null) anchor.endPath = ePath;
			}
			return anchor;
		}

		/** 读取消息正文或已发送引用卡正文/评论的当前选区。 */
		function readSelection() {
			const selection = document.getSelection === undefined ? null : document.getSelection();
			if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return null;
			const range = selection.getRangeAt(0);
			if (closestFrom(range.startContainer, CARD_SELECTOR) !== null) return null;
			if (closestFrom(range.endContainer, CARD_SELECTOR) !== null) return null;
			// 已发送引用卡片的原文与批注就是消息正文的一部分；只有插件自己的界面（标题、角标、浮条等）不能作选区端点。
			if (isPluginChrome(range.startContainer) || isPluginChrome(range.endContainer)) return null;
			// 排队待发的消息（输入框上方的排队列表）还没进入对话，没有原文可跳回。
			if (closestFrom(range.startContainer, NOT_QUOTABLE_SELECTOR) !== null || closestFrom(range.endContainer, NOT_QUOTABLE_SELECTOR) !== null) return null;
			const host = closestFrom(range.startContainer, CONTENT_SELECTOR);
			if (host === null) return null;
			let sessionId = host.getAttribute("data-conversation-session");
			if (typeof sessionId !== "string" || sessionId === "") {
				const active = document.querySelector(CONTENT_SELECTOR + "[data-conversation-session]");
				sessionId = active === null ? null : active.getAttribute("data-conversation-session");
			}
			if (typeof sessionId !== "string" || sessionId === "") return null;
			const rawSelected = extractCleanSelectionText(selection, range).replace(/\u00a0/gu, " ");
			const text = rawSelected.replace(/^\s+|\s+$/gu, "");
			if (text === "") return null;
			const rect = rectOf(range);
			if (rect === null || (rect.width === 0 && rect.height === 0)) return null;
			const anchor = anchorForRange(range, text);
			// 起点或终点不在任何消息行里：没有坐标就无法跳回，不能引用（以前会退回按文字找，跳到同样文字的别处）。
			if (!isLocatableAnchor(anchor)) return null;
			return {
				text: text,
				sessionId: sessionId,
				anchor: anchor,
				rect: rect,
				// 留一份选区，浮条按它“看得见的部分”定位，滚动时也能跟上。
				range: typeof range.cloneRange === "function" ? range.cloneRange() : null,
			};
		}

		/**
		 * 选区里真正看得见的部分：逐行取文字矩形，再按会裁剪它的滚动框（横向滚动的代码块、限高的过程框等）裁掉看不见的部分。
		 * 一行很长、大半被代码块横向滚动藏起来时，浮条不会再按整行的外框居中、被推到屏幕最右边。
		 */
		function visibleSelectionRect(range) {
			if (range === null || range === undefined) return null;
			let rects;
			try {
				rects = clipRectsToAncestorScrollboxes(normalizedLineRects(range), range, null);
			} catch (error) {
				return null;
			}
			if (!Array.isArray(rects) || rects.length === 0) return null;
			let left = Infinity;
			let top = Infinity;
			let right = -Infinity;
			let bottom = -Infinity;
			for (const rect of rects) {
				left = Math.min(left, rect.left);
				top = Math.min(top, rect.top);
				right = Math.max(right, rect.right);
				bottom = Math.max(bottom, rect.bottom);
			}
			if (!(right > left) || !(bottom > top)) return null;
			return { left: left, top: top, right: right, bottom: bottom, width: right - left, height: bottom - top };
		}

		/** 浮条可以停放的横向范围：选区所在对话区与视口的交集。 */
		function barHorizontalBounds(found, viewportLeft, viewportWidth) {
			let left = viewportLeft;
			let right = viewportLeft + viewportWidth;
			const range = found.range;
			const host = range === null || range === undefined ? null : closestFrom(range.startContainer, CONTENT_SELECTOR);
			if (host !== null && typeof host.getBoundingClientRect === "function") {
				const box = host.getBoundingClientRect();
				if (box !== null && box.width > 0) {
					left = Math.max(left, box.left);
					right = Math.min(right, box.right);
				}
			}
			return right > left ? { left: left, right: right } : { left: viewportLeft, right: viewportLeft + viewportWidth };
		}

		/** 坐标里有能找回原消息的行键。 */
		function isLocatableAnchor(anchor) {
			if (anchor === null || anchor === undefined || typeof anchor !== "object") return false;
			return (typeof anchor.key === "string" && anchor.key !== "") || (typeof anchor.nodeKey === "string" && anchor.nodeKey !== "");
		}
		
		/* ------------------------------------------------------------------ *
		 * 划词浮条
		 * ------------------------------------------------------------------ */

		/** 浮条可见时让芯片淡出：它就在评论框背后，任何透光都会被当成多出来的小气泡。 */
		function setQuoting(active) {
			if (typeof document === "undefined" || document.body === null) return;
			if (active === true) document.body.setAttribute("data-qctx-quoting", "true");
			else document.body.removeAttribute("data-qctx-quoting");
		}

		function ensureBar() {
			ensureStyle(document);
			if (barState.bar !== null && barState.bar.isConnected) return barState.bar;
			const bar = document.createElement("div");
			bar.id = BAR_ID;
			bar.setAttribute("data-visible", "false");
			bar.addEventListener("mousedown", onBarMouseDown);
			bar.addEventListener("click", onBarClick);
			document.body.appendChild(bar);
			barState.bar = bar;
			return bar;
		}

		function onBarMouseDown(event) {
			const target = event.target;
			const tag = target === null || target === undefined ? "" : String(target.tagName || "").toLowerCase();
			if (tag === "textarea" || tag === "input") return;
			event.preventDefault();
		}

		function onBarClick(event) {
			const target = closestFrom(event.target, "[data-action]");
			if (target === null) return;
			const action = target.getAttribute("data-action");
			if (action === "quote") commitQuote("");
			else if (action === "comment") openComment();
			else if (action === "cancel") hideBar();
			else if (action === "confirm") {
				const input = barState.bar === null ? null : barState.bar.querySelector(".qctx-comment-input");
				commitQuote(input === null ? "" : String(input.value || ""));
			}
		}

		function renderMenu() {
			const bar = ensureBar();
			bar.setAttribute("data-mode", "menu");
			bar.setAttribute("role", "menu");
			bar.setAttribute("aria-label", translateFor(barState.sessionId, "quoteLabel"));
			bar.replaceChildren();
			const quote = document.createElement("button");
			quote.type = "button";
			quote.className = "qctx-bar-btn";
			quote.setAttribute("data-action", "quote");
			quote.setAttribute("role", "menuitem");
			quote.textContent = translateFor(barState.sessionId, "quote");
			const sep = document.createElement("span");
			sep.className = "qctx-bar-sep";
			const comment = document.createElement("button");
			comment.type = "button";
			comment.className = "qctx-bar-btn";
			comment.setAttribute("data-action", "comment");
			comment.setAttribute("role", "menuitem");
			comment.textContent = translateFor(barState.sessionId, "comment");
			bar.append(quote, sep, comment);
			bar.setAttribute("data-visible", "true");
			setQuoting(true);
		}

		function renderCommentBox() {
			const bar = ensureBar();
			bar.setAttribute("data-mode", "comment");
			bar.setAttribute("role", "dialog");
			bar.setAttribute("aria-label", translateFor(barState.sessionId, "comment"));
			bar.replaceChildren();
			const box = document.createElement("div");
			box.className = "qctx-comment-box";
			const input = document.createElement("textarea");
			input.className = "qctx-comment-input";
			input.rows = 2;
			input.placeholder = translateFor(barState.sessionId, "commentPlaceholder");
			input.value = "";
			const actions = document.createElement("div");
			actions.className = "qctx-comment-actions";
			const cancel = document.createElement("button");
			cancel.type = "button";
			cancel.className = "qctx-bar-btn";
			cancel.setAttribute("data-action", "cancel");
			cancel.textContent = translateFor(barState.sessionId, "cancel");
			const confirm = document.createElement("button");
			confirm.type = "button";
			confirm.className = "qctx-bar-btn";
			confirm.setAttribute("data-action", "confirm");
			confirm.textContent = translateFor(barState.sessionId, "confirm");
			input.addEventListener("input", () => {
				input.style.height = "auto";
				const next = input.scrollHeight;
				if (Number.isFinite(next) && next > 0) input.style.height = Math.min(next, 160) + "px";
			});
			input.addEventListener("compositionstart", markImeComposing);
			input.addEventListener("compositionupdate", markImeComposing);
			input.addEventListener("compositionend", markImeCompositionEnd);
			input.addEventListener("keydown", (event) => {
				if (isImeComposingEvent(event)) return;
				if (event.key === "Escape") {
					event.stopPropagation();
					hideBar();
					return;
				}
				if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
					event.preventDefault();
					commitQuote(String(input.value || ""));
				}
			});
			actions.append(cancel, confirm);
			box.append(input, actions);
			bar.append(box);
			bar.setAttribute("data-visible", "true");
			setQuoting(true);
			return input;
		}

		function positionBar() {
			const bar = barState.bar;
			const found = barState.quote;
			if (bar === null || found === null) return;
			bar.style.visibility = "hidden";
			bar.setAttribute("data-visible", "true");
			const viewport = window.visualViewport;
			const width = viewport === null || viewport === undefined ? window.innerWidth : viewport.width;
			const height = viewport === null || viewport === undefined ? window.innerHeight : viewport.height;
			const offsetLeft = viewport === null || viewport === undefined ? 0 : viewport.offsetLeft;
			const offsetTop = viewport === null || viewport === undefined ? 0 : viewport.offsetTop;
			const barWidth = bar.offsetWidth;
			const barHeight = bar.offsetHeight;
			const rect = visibleSelectionRect(found.range) || found.rect;
			const bounds = barHorizontalBounds(found, offsetLeft, width);
			let left = rect.left + rect.width / 2 - barWidth / 2;
			left = clamp(left, bounds.left + EDGE, bounds.right - barWidth - EDGE);
			let top = rect.top - barHeight - GAP;
			if (top < offsetTop + EDGE) top = rect.bottom + GAP;
			top = clamp(top, offsetTop + EDGE, offsetTop + height - barHeight - EDGE);
			bar.style.left = Math.round(left) + "px";
			bar.style.top = Math.round(top) + "px";
			bar.style.visibility = "";
		}

		function showBar(found) {
			const bar = ensureBar();
			barState.quote = found;
			barState.sessionId = found.sessionId;
			barState.anchor = found.anchor;
			barState.mode = "menu";
			barState.suppress = false;
			renderMenu();
			positionBar();
		}

		function openComment() {
			const bar = ensureBar();
			barState.mode = "comment";
			renderCommentBox();
			positionBar();
			const input = bar.querySelector(".qctx-comment-input");
			if (input !== null) input.focus({ preventScroll: true });
		}

		function hideBar(options) {
			const clearSelection = options === undefined || options === null ? true : options.clearSelection !== false;
			setQuoting(false);
			barState.mode = null;
			barState.quote = null;
			barState.anchor = null;
			barState.sessionId = null;
			barState.suppress = true;
			if (barState.bar !== null) {
				barState.bar.setAttribute("data-visible", "false");
				barState.bar.removeAttribute("role");
				barState.bar.removeAttribute("data-mode");
				barState.bar.replaceChildren();
			}
			if (clearSelection === true) {
				const selection = document.getSelection === undefined ? null : document.getSelection();
				if (selection !== null) selection.removeAllRanges();
			}
		}

		/** 把焦点交回输入框，接着写正文。 */
		function focusComposer() {
			if (typeof document === "undefined") return;
			const editor = document.querySelector(COMPOSER_SELECTOR);
			if (editor === null) return;
			const editable = editor.querySelector('[contenteditable="true"]') || editor;
			if (editable !== null && typeof editable.focus === "function") editable.focus({ preventScroll: true });
		}

		function toast(text) {
			ensureStyle(document);
			let node = document.getElementById(TOAST_ID);
			if (node === null) {
				node = document.createElement("div");
				node.id = TOAST_ID;
				node.setAttribute("role", "status");
				node.setAttribute("aria-live", "polite");
				document.body.appendChild(node);
			}
			node.textContent = text;
			node.style.left = Math.round(window.innerWidth / 2) + "px";
			node.style.top = "24px";
			node.setAttribute("data-visible", "true");
			if (barState.toastTimer !== null) clearTimeout(barState.toastTimer);
			barState.toastTimer = setTimeout(() => {
				barState.toastTimer = null;
				node.setAttribute("data-visible", "false");
			}, TOAST_MS);
		}

		function refreshSelection() {
			if (barState.suppress === true) return;
			if (barState.pointerOnTranscript === true) return;
			if (barState.mode === "comment") return;
			const found = readSelection();
			if (found === null) {
				if (barState.mode !== null) hideBar({ clearSelection: false });
				return;
			}
			showBar(found);
		}

		function onSelectionChange() {
			if (insideBar(document.activeElement)) return;
			if (barState.pointerOnTranscript === true) return;
			if (barState.settle !== null) clearTimeout(barState.settle);
			barState.settle = setTimeout(() => {
				barState.settle = null;
				if (barState.pointerOnTranscript === true) return;
				refreshSelection();
			}, SETTLE_MS);
		}

		function onPointerDown(event) {
			if (insideBar(event.target)) return;
			if (barState.settle !== null) {
				clearTimeout(barState.settle);
				barState.settle = null;
			}
			barState.pointerOnTranscript = closestFrom(event.target, CONTENT_SELECTOR) !== null;
			barState.suppress = false;
		}

		function onPointerUp(event) {
			if (barState.pointerOnTranscript !== true) return;
			barState.pointerOnTranscript = false;
			if (insideBar(event.target)) return;
			barState.suppress = false;
			refreshSelection();
		}

		function onMouseDown(event) {
			if (insideBar(event.target)) return;
			const selection = document.getSelection === undefined ? null : document.getSelection();
			if (event.button === 0 && event.detail > 1 && selection !== null && selection.rangeCount === 1 && !selection.isCollapsed) {
				const range = selection.getRangeAt(0);
				const element = event.target !== null && event.target.nodeType === 1 ? event.target : event.target.parentElement;
				if (element !== null && typeof range.intersectsNode === "function" && range.intersectsNode(element)) return;
			}
			if (barState.mode !== null || barState.quote !== null) hideBar({ clearSelection: false });
		}

		function onKeyDown(event) {
			if (event.key !== "Escape" || event.isComposing === true) return;
			if (insideBar(event.target)) return;
			hideBar({ clearSelection: false });
		}

		function onScrollOrResize(event) {
			if (barState.mode === null) return;
			if (event !== undefined && insideBar(event.target)) return;
			positionBar();
		}

		let p2Listeners = false;
		function attachP2Listeners() {
			if (p2Listeners === true) return;
			p2Listeners = true;
			document.addEventListener("selectionchange", onSelectionChange);
			document.addEventListener("pointerdown", onPointerDown, true);
			document.addEventListener("pointerup", onPointerUp, true);
			document.addEventListener("pointercancel", onPointerUp, true);
			document.addEventListener("mousedown", onMouseDown, true);
			document.addEventListener("keydown", onKeyDown, true);
			document.addEventListener("scroll", onScrollOrResize, true);
			window.addEventListener("resize", onScrollOrResize);
		}

		function detachP2Listeners() {
			if (p2Listeners !== true) return;
			p2Listeners = false;
			document.removeEventListener("selectionchange", onSelectionChange);
			document.removeEventListener("pointerdown", onPointerDown, true);
			document.removeEventListener("pointerup", onPointerUp, true);
			document.removeEventListener("pointercancel", onPointerUp, true);
			document.removeEventListener("mousedown", onMouseDown, true);
			document.removeEventListener("keydown", onKeyDown, true);
			document.removeEventListener("scroll", onScrollOrResize, true);
			window.removeEventListener("resize", onScrollOrResize);
			hideBar();
			if (barState.bar !== null) barState.bar.remove();
			barState.bar = null;
			const style = document.getElementById(STYLE_ID);
			if (style !== null) style.remove();
		}

		/* ------------------------------------------------------------------ *
		 * 线格式（ref 明文极简协议，无 Base64）
		 *
		 * 引用块以 > ❝ 原文 / > ❞ 批注 / > ※ │ref:<key>@<start>#<ord>/<total>│<前16字符>│<后16字符>
		 * 三段落进消息正文：模型直接可读上下文与重复次数，前端无需 Base64 即可精准跳回。
		 * ------------------------------------------------------------------ */

		const REF_PREFIX = "ref:";
		const REF_CONTEXT_LENGTH = 16;
		const QUOTE_MARK = "\u275D";
		const COMMENT_MARK = "\u275E";
		const REF_LINE = /^\u203B\s*[^\u2502\n]*?\u2502(ref:[^\r\n]+)()$/u;
		/** 定位行里的 esc 标记：这一块用了“多反斜杠转义”。没有标记的块（含所有旧消息）按旧规则读，结果与旧版逐字一致。 */
		const REF_ESC_FLAG = "esc";
		const REF_ESC_LINE = /^\u203B\s*esc\s*\u2502/u;
		const DRAFT_KEY = "dsh-precise-quote:v1:drafts";

		function blockLines(text) {
			return String(text === null || text === undefined ? "" : text).replace(/\r\n?/gu, "\n").split("\n");
		}

		const MARK_HEAD = /^[\u275D\u275E\u203B\u2502]/u;
		const SLASHED_MARK_HEAD = /^\\*[\u275D\u275E\u203B\u2502]/u;
		const NEEDS_ESC_FLAG = /^\\+[\u275D\u275E\u203B\u2502]/u;

		/** full=false：旧规则，只转义行首紧贴的 ❝❞※│；full=true：行首“若干反斜杠 + 符号”也多加一个反斜杠。 */
		function escapeBodyLine(line, full) {
			return (full === true ? SLASHED_MARK_HEAD : MARK_HEAD).test(line) ? "\\" + line : line;
		}

		function unescapeBodyLine(line, full) {
			if (line.charAt(0) !== "\\") return line;
			return (full === true ? SLASHED_MARK_HEAD : MARK_HEAD).test(line.slice(1)) ? line.slice(1) : line;
		}

		/** 引用块线格式：> ❝ 原文 / > ❞ 批注 / > ※ │ref:<ref>（需要时为 > ※ esc │ref:<ref>）。 */
		function quoteBlock(text, comment, wireRef) {
			const body = String(text === null || text === undefined ? "" : text).replace(/\r\n?/gu, "\n").replace(/\s+$/u, "");
			if (body.trim() === "") return "";
			const commentBody = String(comment === null || comment === undefined ? "" : comment).replace(/\r\n?/gu, "\n").replace(/\s+$/u, "");
			const quoteLines = blockLines(body);
			const commentLines = commentBody.trim() !== "" ? blockLines(commentBody) : [];
			const hasRef = typeof wireRef === "string" && wireRef !== "";
			// 只有出现“行首反斜杠 + 符号”的块才启用新转义并打 esc 标记；其余块的输出与旧版逐字相同。
			const full = hasRef && quoteLines.concat(commentLines).some((line) => NEEDS_ESC_FLAG.test(line));
			const out = [];
			for (let index = 0; index < quoteLines.length; index += 1) {
				const line = quoteLines[index];
				if (index === 0) out.push(line === "" ? "> " + QUOTE_MARK : "> " + QUOTE_MARK + " " + escapeBodyLine(line, full));
				else out.push(line === "" ? ">" : "> " + escapeBodyLine(line, full));
			}
			for (let index = 0; index < commentLines.length; index += 1) {
				const line = commentLines[index];
				if (index === 0) out.push(line === "" ? "> " + COMMENT_MARK : "> " + COMMENT_MARK + " " + escapeBodyLine(line, full));
				else out.push(line === "" ? ">" : "> " + escapeBodyLine(line, full));
			}
			if (hasRef) out.push("> \u203B " + (full ? REF_ESC_FLAG + " " : "") + "\u2502" + wireRef);
			return out.join("\n");
		}

		/** 一行是否以 ❝ 开启引用块：返回 ❝ 的位置与它前面 ">" 之前的散文；不是则返回 null。 */
		function quoteBlockOpener(line) {
			const mark = line.indexOf(QUOTE_MARK);
			if (mark === -1) return null;
			const head = line.slice(0, mark);
			const opens = head !== "" && (head.replace(/^[>\s]*$/u, "") === "" || />[ \t]*$/u.test(head));
			if (!opens) return null;
			return { mark: mark, prefix: head.replace(/>[ \t]*$/u, "") };
		}

		/** 从第 index 行（含 ❝ 的那一行）起收集引用块的正文行；返回正文行与块后下一行的下标。 */
		function collectQuoteBodyLines(lines, index, mark) {
			const body = [lines[index].slice(mark + QUOTE_MARK.length).replace(/^\s/u, "")];
			let next = index + 1;
			while (next < lines.length && lines[next].startsWith(">")) {
				const nextBody = lines[next].replace(/^>\s?/u, "");
				// 连续多段引用之间可能没有空行；遇到下一段的 ❝ 必须收口，
				// 否则后一段会被吞进前一段的批注里，ref 行也会原样漏出来。
				if (nextBody.startsWith(QUOTE_MARK)) break;
				body.push(nextBody);
				next += 1;
			}
			return { body: body, next: next };
		}

		/** 插件发的引用都单独带一行定位行（※ │…）；没有这一行的 “> ❝ …” 是用户自己打的或粘贴来的，不画成卡片。 */
		const LOCATOR_LINE = /^\u203B\s*[^\u2502\n]*?\u2502/u;

		/** 把引用块正文行拆成原文、批注、定位 ref，以及同一行 ref 之后的旧式散文（已去首尾空白）。 */
		function parseQuoteBody(body) {
			const carried = [];
			let wireRef = null;
			let escFull = false;
			let trailing = "";
			for (const entry of body) {
				const match = REF_LINE.exec(entry);
				if (match !== null) {
					if (wireRef === null) {
						wireRef = decodeRef(match[1]);
						escFull = REF_ESC_LINE.test(entry);
					}
					trailing += String(match[2] || "").replace(/^\s+/u, "");
					continue;
				}
				carried.push(entry);
			}
			const cut = carried.findIndex((entry) => entry.startsWith(COMMENT_MARK));
			const quoteLines = cut === -1 ? carried : carried.slice(0, cut);
			const commentLines = cut === -1 ? [] : carried.slice(cut);
			if (commentLines.length > 0) {
				commentLines[0] = commentLines[0].slice(COMMENT_MARK.length).replace(/^\s/u, "");
			}
			return {
				quote: quoteLines.map((line) => unescapeBodyLine(line, escFull)).join("\n").replace(/\s+$/u, ""),
				comment: commentLines.map((line) => unescapeBodyLine(line, escFull)).join("\n").replace(/\s+$/u, ""),
				wireRef: wireRef,
				trailing: trailing.trim(),
			};
		}

		/** 从发送后的消息正文里读回引用块；解析失败返回 null。 */
		function splitQuoteRuns(text) {
			const value = String(text === null || text === undefined ? "" : text);
			if (value.indexOf(QUOTE_MARK) === -1) return null;
			const lines = value.split("\n");
			const segments = [];
			let loose = "";
			let index = 0;
			while (index < lines.length) {
				const line = lines[index];
				const opener = quoteBlockOpener(line);
				if (opener === null) {
					loose += (loose === "" ? "" : "\n") + line;
					index += 1;
					continue;
				}
				if (opener.prefix !== "") loose += (loose === "" ? "" : "\n") + opener.prefix;
				const collected = collectQuoteBodyLines(lines, index, opener.mark);
				index = collected.next;
				const before = loose.replace(/^\s+/u, "").replace(/\s+$/u, "");
				if (before !== "") segments.push({ type: "text", text: before });
				loose = "";
				const parsed = parseQuoteBody(collected.body);
				if (parsed.quote.trim() !== "" || parsed.comment.trim() !== "") {
					const segment = { type: "quote", quote: parsed.quote, comment: parsed.comment };
					if (parsed.wireRef !== null) segment.ref = parsed.wireRef;
					segments.push(segment);
					if (parsed.trailing !== "") segments.push({ type: "text", text: parsed.trailing });
				}
			}
			const tail = loose.replace(/^\s+/u, "").replace(/\s+$/u, "");
			if (tail !== "") segments.push({ type: "text", text: tail });
			return segments.length === 0 ? null : segments;
		}

		function encodeKeyPart(value) {
			return String(value === null || value === undefined ? "" : value).replace(/[^A-Za-z0-9:._-]/gu, (ch) =>
				encodeURIComponent(ch).replace(/[~@#/]/gu, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())
			);
		}

		function decodeKeyPart(value) {
			try {
				return decodeURIComponent(String(value || ""));
			} catch (error) {
				return String(value || "");
			}
		}

		function escapeCtxText(value, fromEnd = false) {
			const normalized = String(value === null || value === undefined ? "" : value).replace(/[\r\n\t]+/gu, " ");
			const context = fromEnd ? normalized.slice(-REF_CONTEXT_LENGTH) : normalized.slice(0, REF_CONTEXT_LENGTH);
			return context.replace(/\\/gu, "\\\\").replace(/\u2502/gu, "\\|");
		}

		function unescapeCtxText(value) {
			return String(value === null || value === undefined ? "" : value).replace(/\\([\\|])/gu, (_m, ch) =>
				ch === "|" ? "\u2502" : "\\"
			);
		}

		/** 偏移后面跟着的分层编号：“!编号”，没有时为空。 */
		function pathToken(path) {
			const encoded = encodePath(path);
			return encoded === "" ? "" : "!" + encoded;
		}

		/** 编码 ref 明文定位行（支持单条 key@start!编号 与跨条 startKey@start!编号>endKey@end!编号）。 */
		function encodeRef(input) {
			const anchor = input !== null && typeof input === "object" && ("a" in input) ? input.a : input;
			if (anchor === null || anchor === undefined || typeof anchor !== "object") {
				return REF_PREFIX + "-";
			}
			const key = typeof anchor.key === "string" ? anchor.key : "";
			const nodeKey = typeof anchor.nodeKey === "string" ? anchor.nodeKey : "";
			if (key === "" && nodeKey === "") {
				return REF_PREFIX + "-";
			}
			const mainKey = key !== "" ? key : nodeKey;
			const keyToken = nodeKey !== "" && nodeKey !== mainKey
				? encodeKeyPart(mainKey) + "~" + encodeKeyPart(nodeKey)
				: encodeKeyPart(mainKey);
			const startToken = (Number.isSafeInteger(anchor.start) && anchor.start >= 0 ? String(anchor.start) : "-") + pathToken(anchor.path);
			let rangeSpec = keyToken + "@" + startToken;
			const endKey = typeof anchor.endKey === "string" ? anchor.endKey : "";
			const endNodeKey = typeof anchor.endNodeKey === "string" ? anchor.endNodeKey : "";
			const endMainKey = endKey !== "" ? endKey : endNodeKey;
			if (endMainKey !== "" && (endMainKey !== mainKey || (endNodeKey !== "" && endNodeKey !== nodeKey))) {
				const endKeyToken = endNodeKey !== "" && endNodeKey !== endMainKey
					? encodeKeyPart(endMainKey) + "~" + encodeKeyPart(endNodeKey)
					: encodeKeyPart(endMainKey);
				const endToken = (Number.isSafeInteger(anchor.end) && anchor.end >= 0 ? String(anchor.end) : "-") + pathToken(anchor.endPath);
				rangeSpec += ">" + endKeyToken + "@" + endToken;
			}
			const ordinal = Math.max(1, Math.floor(Number(anchor.ordinal) || 1));
			const total = Math.max(ordinal, Math.floor(Number(anchor.total) || ordinal));
			const prefix = escapeCtxText(anchor.prefix, true);
			const suffix = escapeCtxText(anchor.suffix);
			return REF_PREFIX + rangeSpec + "#" + String(ordinal) + "/" + String(total) + "\u2502" + prefix + "\u2502" + suffix;
		}

		function splitEscapedPipe(text) {
			const out = [];
			let cur = "";
			for (let i = 0; i < text.length; i += 1) {
				const ch = text[i];
				if (ch === "\\" && i + 1 < text.length) {
					cur += ch + text[i + 1];
					i += 1;
					continue;
				}
				if (ch === "\u2502") {
					out.push(cur);
					cur = "";
					continue;
				}
				cur += ch;
			}
			out.push(cur);
			return out;
		}

		/** 解码 ref 明文定位行 -> { v: 2, a: anchor | null }；非法格式返回 null。 */
		function decodeRef(value) {
			if (typeof value !== "string" || !value.startsWith(REF_PREFIX)) return null;
			const raw = value.slice(REF_PREFIX.length);
			if (raw === "-") return { v: 2, a: null };
			const parts = splitEscapedPipe(raw);
			if (parts.length !== 3) return null;
			const m = /^([A-Za-z0-9:._%~-]+)@(-|\d+)(?:!([0-9a-z._]*:\d+))?(?:>([A-Za-z0-9:._%~-]+)@(-|\d+)(?:!([0-9a-z._]*:\d+))?)?#(\d+)\/(\d+)$/u.exec(parts[0]);
			if (m === null) return null;
			const keyTokens = m[1].split("~");
			const key = decodeKeyPart(keyTokens[0]);
			const nodeKey = keyTokens.length > 1 ? decodeKeyPart(keyTokens[1]) : key;
			if (key === "" && nodeKey === "") return null;
			const ordinal = Math.max(1, Number(m[7]) || 1);
			const total = Math.max(ordinal, Number(m[8]) || ordinal);
			const anchor = {
				key: key,
				nodeKey: nodeKey,
				ordinal: ordinal,
				total: total,
				prefix: unescapeCtxText(parts[1]),
				suffix: unescapeCtxText(parts[2]),
			};
			if (m[2] !== "-") anchor.start = Number(m[2]);
			if (m[3] !== undefined) {
				const path = decodePath(m[3]);
				if (path === null) return null;
				anchor.path = path;
			}
			if (m[4] !== undefined) {
				const endTokens = m[4].split("~");
				const endKey = decodeKeyPart(endTokens[0]);
				const endNodeKey = endTokens.length > 1 ? decodeKeyPart(endTokens[1]) : endKey;
				if (endKey !== "" || endNodeKey !== "") {
					anchor.endKey = endKey;
					anchor.endNodeKey = endNodeKey;
					if (m[5] !== undefined && m[5] !== "-") anchor.end = Number(m[5]);
					if (m[6] !== undefined) {
						const endPath = decodePath(m[6]);
						if (endPath === null) return null;
						anchor.endPath = endPath;
					}
				}
			}
			return { v: 2, a: anchor };
		}

		function firstLineOf(text, max) {
			const flat = String(text === null || text === undefined ? "" : text).replace(/\s+/gu, " ").replace(/^ +| +$/gu, "");
			const limit = Number.isSafeInteger(max) && max > 0 ? max : 48;
			return flat.length > limit ? flat.slice(0, limit - 1) + "…" : flat;
		}

		/* ------------------------------------------------------------------ *
		 * 待发引用：每会话一张表，按会话持久化
		 * ------------------------------------------------------------------ */

		function quoteItemsOf(sessionId) {
			if (typeof sessionId !== "string" || sessionId === "") return [];
			let list = draftQuotes.get(sessionId);
			if (list === undefined) {
				list = [];
				draftQuotes.set(sessionId, list);
			}
			return list;
		}

		function makeQuoteItem(found, comment) {
			return {
				id: "qc-" + String(Date.now()) + "-" + String(Math.floor(Math.random() * 100000)),
				text: found.text,
				comment: typeof comment === "string" ? comment.trim() : "",
				anchor: found.anchor,
				createdAt: Date.now(),
			};
		}

		function findItem(sessionId, itemId) {
			const list = draftQuotes.get(sessionId);
			return Array.isArray(list) ? list.find((item) => item.id === itemId) || null : null;
		}

		/** 一条引用在消息里的 ref 明文传输坐标（含行键、偏移、分层编号、重复次数、前后各 16 字符上下文）。发送时先按高亮刷新一次。 */
		function refForItem(item, sessionId) {
			if (item === null || item === undefined) return encodeRef(null);
			return encodeRef(refreshedAnchorFor(sessionId, item) || item.anchor || null);
		}

		/**
		 * 发送前按高亮的真实位置刷新坐标：待发引用画着高亮时，插件手里一直有原文在页面上的真实位置。
		 * 消息输出结束（公式渲染成公式等）、折叠开合之后，只要这个位置还在、圈住的还是原文，就按它重新算一遍坐标——
		 * 这是直接读出来的，比按旧坐标推算准。高亮不在、被折叠藏着或对不上时，沿用原来的坐标。
		 */
		function refreshedAnchorFor(sessionId, item) {
			if (typeof sessionId !== "string" || sessionId === "" || item === null || item === undefined) return null;
			const cached = pendingMarkState.rangeCache.get(item.id);
			if (cached === undefined || cached === null || cached.text !== item.text) return null;
			const root = transcriptRoot(sessionId);
			if (root === null) return null;
			const column = typeof root.querySelector === "function" ? root.querySelector("[data-chat-flow]") : null;
			if (!isCachedEntryLive(cached, column, root)) return null;
			return anchorFromLiveSegments(root, item, cached.segs);
		}

		/**
		 * 按高亮分段重新算坐标。分段必须完整（没有被折叠藏起来的部分），新坐标要能原样找回这段高亮，
		 * 行键也要和原来一样；任何一条不满足都返回 null。
		 */
		function anchorFromLiveSegments(root, item, segs) {
			if (root === null || root === undefined || item === null || item === undefined || !Array.isArray(segs) || segs.length === 0) return null;
			if (segs.foldHidden !== undefined && segs.foldHidden !== null) return null;
			if (Array.isArray(segs.foldMismatch) && segs.foldMismatch.length > 0) return null;
			const first = segs[0].range;
			const last = segs[segs.length - 1].range;
			if (first === null || first === undefined || last === null || last === undefined) return null;
			if (first.startContainer === null || first.startContainer === undefined || first.startContainer.isConnected === false) return null;
			if (last.endContainer === null || last.endContainer === undefined || last.endContainer.isConnected === false) return null;
			const range = { startContainer: first.startContainer, startOffset: first.startOffset, endContainer: last.endContainer, endOffset: last.endOffset };
			let fresh = null;
			try {
				fresh = anchorForRange(range, String(item.text));
			} catch (error) {
				return null;
			}
			if (!isLocatableAnchor(fresh)) return null;
			const old = item.anchor;
			if (old !== null && old !== undefined && typeof old === "object") {
				if (String(old.key || "") !== String(fresh.key || "") || String(old.nodeKey || "") !== String(fresh.nodeKey || "")) return null;
				if (String(old.endKey || "") !== String(fresh.endKey || "") || String(old.endNodeKey || "") !== String(fresh.endNodeKey || "")) return null;
			}
			let check = null;
			try {
				check = resolveSegmentsExactly(root, fresh, String(item.text), new Map());
			} catch (error) {
				return null;
			}
			if (!Array.isArray(check) || check.length === 0) return null;
			const a = check[0].range;
			const z = check[check.length - 1].range;
			if (a.startContainer !== range.startContainer || a.startOffset !== range.startOffset) return null;
			if (z.endContainer !== range.endContainer || z.endOffset !== range.endOffset) return null;
			return fresh;
		}

		function loadDrafts() {
			try {
				if (typeof localStorage === "undefined") return;
				const raw = localStorage.getItem(DRAFT_KEY);
				if (typeof raw !== "string" || raw === "") return;
				const parsed = JSON.parse(raw);
				if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return;
				for (const [sessionId, list] of Object.entries(parsed)) {
					if (!Array.isArray(list)) continue;
					const items = [];
					for (const value of list) {
						if (value === null || typeof value !== "object") continue;
						if (typeof value.id !== "string" || typeof value.text !== "string") continue;
						items.push({
							id: value.id,
							text: value.text,
							comment: typeof value.comment === "string" ? value.comment : "",
							anchor: value.anchor !== null && typeof value.anchor === "object" ? value.anchor : {},
							createdAt: Number(value.createdAt) || Date.now(),
						});
					}
					if (items.length > 0) draftQuotes.set(sessionId, items);
				}
			} catch (error) {
				// 坏掉的本地草稿不影响插件启动。
			}
		}

		let draftSaveTimer = null;
		function saveDrafts() {
			if (draftSaveTimer !== null) clearTimeout(draftSaveTimer);
			draftSaveTimer = setTimeout(() => {
				draftSaveTimer = null;
				try {
					if (typeof localStorage === "undefined") return;
					const plain = {};
					for (const [sessionId, list] of draftQuotes) {
						plain[sessionId] = list.map((item) => ({
							id: item.id,
							text: item.text,
							comment: item.comment,
							anchor: item.anchor,
							createdAt: item.createdAt,
						}));
					}
					localStorage.setItem(DRAFT_KEY, JSON.stringify(plain));
				} catch (error) {
					// 存储满了也不能让引用芯片消失。
				}
			}, 120);
		}

		/* ------------------------------------------------------------------ *
		 * 输入卡能力面
		 * ------------------------------------------------------------------ */

		function inputShellFor(sessionId) {
			if (pluginCtx === null || typeof sessionId !== "string" || sessionId === "") return null;
			try {
				const conversation = pluginCtx.get("conversation");
				if (conversation === null || conversation === undefined || conversation.input === undefined) return null;
				if (typeof conversation.input.shell !== "function") return null;
				const shell = conversation.input.shell(sessionId);
				return shell === null || shell === undefined ? null : shell;
			} catch (error) {
				return null;
			}
		}

		/** 读当前草稿与宿主输入状态；会话没挂载时返回 null。 */
		function composerSliceOf(sessionId) {
			const shell = inputShellFor(sessionId);
			if (shell === null) return null;
			try {
				if (shell.state !== null && shell.state !== undefined && typeof shell.state.getSnapshot === "function") {
					const state = shell.state.getSnapshot();
					if (state !== null && state !== undefined) return { shell: shell, state: state };
				}
				if (typeof shell.compose === "function") {
					const state = shell.compose();
					return state === null || state === undefined ? null : { shell: shell, state: state };
				}
			} catch (error) {
				return null;
			}
			return null;
		}

		function actionsOf(sessionId) {
			const entry = sessions.get(sessionId);
			if (entry !== undefined && entry !== null) {
				const actions = entry.actions();
				if (actions !== null && actions !== undefined) return actions;
			}
			const shell = inputShellFor(sessionId);
			if (shell !== null && shell.actions !== null && shell.actions !== undefined) return shell.actions;
			return null;
		}

		function draftOf(sessionId) {
			const slice = composerSliceOf(sessionId);
			return slice === null ? "" : String(slice.state.draft || "");
		}

		function writeDraft(sessionId, text) {
			const actions = actionsOf(sessionId);
			if (actions === null || typeof actions.setDraft !== "function") return false;
			try {
				actions.setDraft(text);
				return true;
			} catch (error) {
				return false;
			}
		}

		function sessionOfCard(card) {
			const host = closestFrom(card, CONTENT_SELECTOR);
			const id = host === null ? null : host.getAttribute("data-conversation-session");
			if (typeof id === "string" && id !== "") return id;
			return sessions.size === 1 ? Array.from(sessions.keys())[0] : null;
		}

		
		/* ------------------------------------------------------------------ *
		 * 输入卡里的「聊天引用 N」芯片
		 * ------------------------------------------------------------------ */

		function composerCards() {
			if (typeof document === "undefined") return [];
			return Array.from(document.querySelectorAll(CARD_SELECTOR));
		}

		function ensureAnchor(card) {
			const known = composerState.anchors.get(card);
			if (known !== undefined && known.isConnected) return known;
			const anchor = document.createElement("div");
			anchor.className = "qctx-anchor";
			anchor.setAttribute("data-qctx", "anchor");
			// 追加在卡片末尾、靠 CSS order:-1 排到最前，避免和 React 抢子节点顺序。
			card.append(anchor);
			composerState.anchors.set(card, anchor);
			return anchor;
		}

		function removeAnchor(card) {
			const anchor = composerState.anchors.get(card);
			composerState.anchors.delete(card);
			if (anchor !== undefined) {
				if (anchor._qctxRo) {
					anchor._qctxRo.disconnect();
					anchor._qctxRo = null;
				}
				if (anchor.isConnected) anchor.remove();
			}
		}

		function findChipFor(sessionId) {
			for (const [card, anchor] of composerState.anchors) {
				if (anchor.isConnected !== true) continue;
				if (sessionOfCard(card) !== sessionId) continue;
				const chip = typeof anchor.querySelector === "function" ? anchor.querySelector(".qctx-chip") : null;
				if (chip !== null) return chip;
			}
			return null;
		}

		function anchorSignatureOf(sessionId, items) {
			return sessionId + "|" + items.map((it) => it.id + ":" + it.text + ":" + (it.comment || "")).join("\u0001");
		}

		function refreshStripIndices(strip) {
			const minis = Array.from(strip.querySelectorAll(".qctx-mini"));
			for (let i = 0; i < minis.length; i += 1) {
				const el = minis[i];
				const idxNode = el.querySelector(".qctx-mini-idx");
				if (idxNode !== null) idxNode.textContent = String(i + 1);
				const prevTip = String(el.title || "");
				if (prevTip.startsWith("#")) {
					el.title = prevTip.replace(/^#\d+/u, "#" + String(i + 1));
				}
			}
		}

		function flipGlideElement(element, dx, dy) {
			if (element === null || element === undefined || typeof element.animate !== "function") return;
			if (dx === 0 && dy === 0) return;
			try {
				element.animate(
					[
						{ transform: "translate3d(" + String(Math.round(dx)) + "px," + String(Math.round(dy)) + "px,0)" },
						{ transform: "translate3d(0,0,0)" },
					],
					{ duration: 190, easing: "cubic-bezier(.2,.8,.2,1)" }
				);
			} catch (error) {
				// 忽略无动画支持环境
			}
		}

		/** 通用重排落盘：按有序 ID 列表更新会话待发引用，联动顶栏、展开面板与原文角标。 */
		function applyReorderedIds(sessionId, orderedIds, source) {
			const list = quoteItemsOf(sessionId);
			if (list.length <= 1) return false;
			const byId = new Map(list.map((it) => [it.id, it]));
			const validIds = orderedIds.filter((id) => typeof id === "string" && byId.has(id));
			if (validIds.length !== list.length) return false;
			const unchanged = validIds.every((id, idx) => list[idx].id === id);
			if (unchanged) return false;
			const nextList = validIds.map((id) => byId.get(id));
			draftQuotes.set(sessionId, nextList);
			saveDrafts();
			// 更新所有挂载输入卡顶栏
			for (const [card, anchor] of composerState.anchors) {
				if (!anchor.isConnected || sessionOfCard(card) !== sessionId) continue;
				if (source === "strip") {
					anchor.setAttribute("data-signature", anchorSignatureOf(sessionId, nextList));
					const st = anchor.querySelector(".qctx-strip");
					if (st !== null) refreshStripIndices(st);
				} else {
					renderAnchor(anchor, sessionId, nextList);
				}
			}
			// 更新展开面板
			if (composerState.open === true && composerState.sessionId === sessionId && composerState.panel !== null) {
				if (source === "panel") {
					composerState.panel.setAttribute("data-signature", panelSignature(sessionId));
					refreshPanelIndices(composerState.panel);
				} else {
					renderPanel();
					positionPanel();
				}
			}
			renderPendingMarks();
			return true;
		}

		function refreshPanelIndices(panel) {
			if (panel === null || typeof panel.querySelectorAll !== "function") return;
			const entries = Array.from(panel.querySelectorAll(".qctx-entry"));
			for (let i = 0; i < entries.length; i += 1) {
				const idxNode = entries[i].querySelector(".qctx-entry-index");
				if (idxNode !== null) idxNode.textContent = String(i + 1);
			}
		}

		/** 按拖拽后的 DOM 顺序写回当前会话的引用顺序，并联动更新角标与展开面板。 */
		function commitStripOrder(anchor, strip, sessionId) {
			const orderedIds = Array.from(strip.querySelectorAll(".qctx-mini")).map((el) => el.getAttribute("data-item-id"));
			void anchor;
			return applyReorderedIds(sessionId, orderedIds, "strip");
		}

		function syncStripScrollbar(strip, bar, thumb) {
			if (strip === null || bar === null || thumb === null || !strip.isConnected) return;
			const sw = Number(strip.scrollWidth) || 0;
			const cw = Number(strip.clientWidth) || 0;
			if (sw <= cw + 2 || cw <= 0) {
				bar.setAttribute("data-overflow", "false");
				return;
			}
			bar.setAttribute("data-overflow", "true");
			const thumbW = Math.max(24, Math.min(cw, Math.round((cw / sw) * cw)));
			const maxScroll = Math.max(1, sw - cw);
			const maxLeft = Math.max(0, cw - thumbW);
			const x = Math.round((Math.min(maxScroll, Math.max(0, strip.scrollLeft)) / maxScroll) * maxLeft);
			thumb.style.width = String(thumbW) + "px";
			thumb.style.transform = "translate3d(" + String(x) + "px,0,0)";
		}

		/** 顶栏：左侧「聊天引用 N ▾」主芯片 + 右侧横向单行摘要小条（2px 极细自绘滚动条 + 跟手 FLIP 拖拽排序 + 单条 × 删除）。 */
		function renderAnchor(anchor, sessionId, items) {
			const count = items.length;
			const signature = anchorSignatureOf(sessionId, items);
			if (anchor.getAttribute("data-signature") === signature) {
				syncChipStates();
				const st = typeof anchor.querySelector === "function" ? anchor.querySelector(".qctx-strip") : null;
				const br = typeof anchor.querySelector === "function" ? anchor.querySelector(".qctx-strip-bar") : null;
				const th = typeof anchor.querySelector === "function" ? anchor.querySelector(".qctx-strip-thumb") : null;
				if (st !== null && br !== null && th !== null) syncStripScrollbar(st, br, th);
				return;
			}
			if (anchor._qctxRo) {
				anchor._qctxRo.disconnect();
				anchor._qctxRo = null;
			}
			anchor.setAttribute("data-signature", signature);
			anchor.replaceChildren();
			const chip = document.createElement("button");
			chip.type = "button";
			chip.className = "qctx-chip";
			chip.setAttribute("data-qctx", "chip");
			chip.setAttribute("data-session", sessionId);
			chip.setAttribute("aria-haspopup", "dialog");
			chip.setAttribute("aria-expanded", "false");
			chip.title = withCount(translateFor(sessionId, "chipTitle"), count);
			const label = document.createElement("span");
			label.className = "qctx-chip-label";
			label.textContent = translateFor(sessionId, "chipLabel");
			const badge = document.createElement("span");
			badge.className = "qctx-chip-count";
			badge.textContent = String(count);
			const chipMark = iconNode("quote");
			if (hasCjk(label.textContent) && typeof chipMark.setAttribute === "function") chipMark.setAttribute("data-cjk", "");
			chip.append(chipMark, label, badge, iconNode("chevron", "qctx-chip-chevron"));
			chip.addEventListener("pointerenter", () => {
				cancelPanelClose();
				if (composerState.open !== true || composerState.sessionId !== sessionId) openPanel(sessionId, { hover: true });
				else composerState.hover = true;
			});
			chip.addEventListener("pointerleave", () => {
				composerState.hover = false;
				schedulePanelClose();
			});
			chip.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				if (composerState.open === true && composerState.sessionId === sessionId && composerState.pinned === true) closePanel();
				else openPanel(sessionId, { pin: true });
			});

			const stripWrap = document.createElement("div");
			stripWrap.className = "qctx-strip-wrap";
			stripWrap.setAttribute("data-qctx", "strip-wrap");

			const strip = document.createElement("div");
			strip.className = "qctx-strip";
			strip.setAttribute("data-qctx", "strip");

			const bar = document.createElement("div");
			bar.className = "qctx-strip-bar";
			bar.setAttribute("data-qctx", "strip-bar");
			bar.setAttribute("data-overflow", "false");
			const thumb = document.createElement("div");
			thumb.className = "qctx-strip-thumb";
			bar.append(thumb);

			const refreshBar = () => syncStripScrollbar(strip, bar, thumb);
			strip.addEventListener("scroll", refreshBar, { passive: true });
			strip.addEventListener("wheel", (event) => {
				if (event.deltaY !== 0 && event.deltaX === 0 && strip.scrollWidth > strip.clientWidth) {
					event.preventDefault();
					strip.scrollLeft += event.deltaY * 0.65;
					refreshBar();
				}
			}, { passive: false });

			// 支持直接点击或拖动 2px 极细滚动条
			bar.addEventListener("pointerdown", (event) => {
				event.preventDefault();
				event.stopPropagation();
				if (typeof window === "undefined") return;
				const cw = Number(strip.clientWidth) || 0;
				const sw = Number(strip.scrollWidth) || 0;
				if (sw <= cw + 2 || cw <= 0) return;
				const thumbW = Math.max(24, Math.min(cw, Math.round((cw / sw) * cw)));
				const maxScroll = Math.max(1, sw - cw);
				const maxLeft = Math.max(1, cw - thumbW);
				if (event.target !== thumb) {
					const barRect = bar.getBoundingClientRect();
					const clickX = (Number(event.clientX) || 0) - barRect.left - thumbW / 2;
					strip.scrollLeft = Math.round((clamp(clickX, 0, maxLeft) / maxLeft) * maxScroll);
					refreshBar();
				}
				const startX = Number(event.clientX) || 0;
				const startScroll = strip.scrollLeft;
				bar.setAttribute("data-dragging", "true");
				const onThumbMove = (me) => {
					const deltaX = (Number(me.clientX) || 0) - startX;
					strip.scrollLeft = Math.round(startScroll + (deltaX / maxLeft) * maxScroll);
					refreshBar();
				};
				const onThumbUp = () => {
					bar.removeAttribute("data-dragging");
					window.removeEventListener("pointermove", onThumbMove, true);
					window.removeEventListener("pointerup", onThumbUp, true);
					window.removeEventListener("pointercancel", onThumbUp, true);
				};
				window.addEventListener("pointermove", onThumbMove, true);
				window.addEventListener("pointerup", onThumbUp, true);
				window.addEventListener("pointercancel", onThumbUp, true);
			});

			items.forEach((item, index) => {
				const mini = document.createElement("div");
				mini.className = "qctx-mini";
				mini.setAttribute("data-qctx", "mini");
				mini.setAttribute("data-item-id", item.id);
				const hasNote = typeof item.comment === "string" && item.comment.trim() !== "";
				mini.title = "#" + String(index + 1) + " " + firstLineOf(item.text, 80) + (hasNote ? "\n💬 " + firstLineOf(item.comment, 80) : "");

				const idx = document.createElement("span");
				idx.className = "qctx-mini-idx";
				idx.textContent = String(index + 1);

				const body = document.createElement("span");
				body.className = "qctx-mini-body";
				body.append(document.createTextNode(firstLineOf(item.text, 24)));
				if (hasNote) {
					body.append(document.createTextNode(" · "));
					const note = document.createElement("span");
					note.className = "qctx-mini-note";
					note.textContent = firstLineOf(item.comment.trim(), 14);
					body.append(note);
				}

				const del = document.createElement("button");
				del.type = "button";
				del.className = "qctx-mini-del";
				del.setAttribute("data-qctx", "mini-del");
				del.setAttribute("aria-label", translateFor(sessionId, "remove"));
				del.title = translateFor(sessionId, "remove");
				del.textContent = "×";
				const targetItemId = item.id;
				del.addEventListener("pointerdown", (event) => {
					event.stopPropagation();
				});
				del.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					removeQuoteItem(sessionId, targetItemId);
				});

				let suppressNextClick = false;
				mini.addEventListener("pointerdown", (event) => {
					event.stopPropagation();
					if (event.button !== undefined && event.button !== 0) return;
					if (closestFrom(event.target, ".qctx-mini-del") !== null) return;
					if (quoteItemsOf(sessionId).length <= 1 || typeof window === "undefined") return;

					const initialX = Number(event.clientX) || 0;
					let anchorX = initialX;
					let anchorScroll = Number(strip.scrollLeft) || 0;
					let lastX = initialX;
					let currentDx = 0;
					let dragging = false;
					let edgeDir = 0;
					let edgeEnteredAt = 0;
					let scrollRaf = null;

					const updateDragTransform = () => {
						currentDx = (lastX - anchorX) + ((Number(strip.scrollLeft) || 0) - anchorScroll);
						mini.style.transform = "translate3d(" + String(Math.round(currentDx)) + "px,0,0) scale(1.02)";
					};

					const maybeSwapAt = (clientX) => {
						const siblings = Array.from(strip.querySelectorAll(".qctx-mini"));
						const curIdx = siblings.indexOf(mini);
						if (curIdx === -1) return;
						const stripRect = strip.getBoundingClientRect();
						const scrollX = Number(strip.scrollLeft) || 0;
						if (curIdx > 0) {
							const prev = siblings[curIdx - 1];
							const prevOffsetLeft = typeof prev.offsetLeft === "number" ? prev.offsetLeft : 0;
							const prevWidth = (typeof prev.offsetWidth === "number" && prev.offsetWidth > 0) ? prev.offsetWidth : prev.getBoundingClientRect().width;
							const prevScreenLeft = prevWidth > 0 && typeof prev.offsetLeft === "number"
								? stripRect.left - scrollX + prevOffsetLeft
								: prev.getBoundingClientRect().left;
							if (clientX < prevScreenLeft + prevWidth * 0.48) {
								const myBefore = typeof mini.offsetLeft === "number" ? mini.offsetLeft : 0;
								const prevBefore = prevOffsetLeft;
								strip.insertBefore(mini, prev);
								const myAfter = typeof mini.offsetLeft === "number" ? mini.offsetLeft : 0;
								const prevAfter = typeof prev.offsetLeft === "number" ? prev.offsetLeft : 0;
								anchorX += (myAfter - myBefore);
								refreshStripIndices(strip);
								flipGlideElement(prev, prevBefore - prevAfter, 0);
								return;
							}
						}
						if (curIdx < siblings.length - 1) {
							const next = siblings[curIdx + 1];
							const nextOffsetLeft = typeof next.offsetLeft === "number" ? next.offsetLeft : 0;
							const nextWidth = (typeof next.offsetWidth === "number" && next.offsetWidth > 0) ? next.offsetWidth : next.getBoundingClientRect().width;
							const nextScreenLeft = nextWidth > 0 && typeof next.offsetLeft === "number"
								? stripRect.left - scrollX + nextOffsetLeft
								: next.getBoundingClientRect().left;
							if (clientX > nextScreenLeft + nextWidth * 0.52) {
								const myBefore = typeof mini.offsetLeft === "number" ? mini.offsetLeft : 0;
								const nextBefore = nextOffsetLeft;
								strip.insertBefore(mini, next.nextSibling);
								const myAfter = typeof mini.offsetLeft === "number" ? mini.offsetLeft : 0;
								const nextAfter = typeof next.offsetLeft === "number" ? next.offsetLeft : 0;
								anchorX += (myAfter - myBefore);
								refreshStripIndices(strip);
								flipGlideElement(next, nextBefore - nextAfter, 0);
							}
						}
					};

					const stopEdgeScroll = () => {
						if (scrollRaf !== null) {
							if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(scrollRaf);
							else clearTimeout(scrollRaf);
							scrollRaf = null;
						}
						edgeDir = 0;
						edgeEnteredAt = 0;
					};

					const tickEdgeScroll = () => {
						scrollRaf = null;
						if (!dragging || !strip.isConnected) return;
						const stripRect = strip.getBoundingClientRect();
						const EDGE_ZONE = 22;
						let dir = 0;
						let ratio = 0;
						if (lastX < stripRect.left + EDGE_ZONE && strip.scrollLeft > 0) {
							dir = -1;
							ratio = Math.min(1, Math.max(0, (stripRect.left + EDGE_ZONE - lastX) / EDGE_ZONE));
						} else if (lastX > stripRect.right - EDGE_ZONE && strip.scrollLeft < strip.scrollWidth - strip.clientWidth - 1) {
							dir = 1;
							ratio = Math.min(1, Math.max(0, (lastX - (stripRect.right - EDGE_ZONE)) / EDGE_ZONE));
						}
						if (dir === 0) {
							stopEdgeScroll();
							return;
						}
						const now = Date.now();
						if (dir !== edgeDir) {
							edgeDir = dir;
							edgeEnteredAt = now;
						}
						if (now - edgeEnteredAt >= 150) {
							const step = 0.8 + ratio * ratio * 2.4;
							strip.scrollLeft += dir * step;
							refreshBar();
							maybeSwapAt(lastX);
							updateDragTransform();
						}
						const sched = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
						scrollRaf = sched(tickEdgeScroll);
					};

					const onMove = (moveEvent) => {
						const curX = Number(moveEvent.clientX) || 0;
						lastX = curX;
						if (!dragging) {
							if (Math.abs(curX - initialX) < 5) return;
							dragging = true;
							suppressNextClick = true;
							mini.setAttribute("data-dragging", "true");
							strip.setAttribute("data-reordering", "true");
						}
						moveEvent.preventDefault();
						maybeSwapAt(curX);
						updateDragTransform();
						if (strip.scrollWidth > strip.clientWidth + 2 && scrollRaf === null) {
							const stripRect = strip.getBoundingClientRect();
							if (curX < stripRect.left + 22 || curX > stripRect.right - 22) {
								tickEdgeScroll();
							}
						}
					};

					const onUp = () => {
						window.removeEventListener("pointermove", onMove, true);
						window.removeEventListener("pointerup", onUp, true);
						window.removeEventListener("pointercancel", onUp, true);
						stopEdgeScroll();
						if (dragging) {
							const settleDx = currentDx;
							mini.style.transform = "";
							mini.removeAttribute("data-dragging");
							strip.removeAttribute("data-reordering");
							if (typeof mini.animate === "function" && Math.abs(settleDx) > 1) {
								try {
									mini.animate(
										[
											{ transform: "translate3d(" + String(Math.round(settleDx)) + "px,0,0) scale(1.02)" },
											{ transform: "translate3d(0,0,0) scale(1)" },
										],
										{ duration: 160, easing: "cubic-bezier(.2,.8,.2,1)" }
									);
								} catch (error) {}
							}
							commitStripOrder(anchor, strip, sessionId);
							refreshBar();
							setTimeout(() => { suppressNextClick = false; }, 0);
						}
					};

					window.addEventListener("pointermove", onMove, true);
					window.addEventListener("pointerup", onUp, true);
					window.addEventListener("pointercancel", onUp, true);
				});

				mini.addEventListener("click", (event) => {
					if (suppressNextClick) {
						suppressNextClick = false;
						event.preventDefault();
						event.stopPropagation();
						return;
					}
					if (closestFrom(event.target, ".qctx-mini-del") !== null) return;
					event.preventDefault();
					event.stopPropagation();
					focusPanelItem(sessionId, targetItemId);
				});

				mini.append(idx, body, del);
				strip.append(mini);
			});

			stripWrap.append(strip, bar);
			anchor.append(chip, stripWrap);
			syncChipStates();
			if (typeof ResizeObserver === "function") {
				const ro = new ResizeObserver(refreshBar);
				ro.observe(strip);
				anchor._qctxRo = ro;
			}
			const schedInit = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 0);
			schedInit(refreshBar);
		}

		function syncChipStates() {
			for (const [card, anchor] of composerState.anchors) {
				if (anchor.isConnected !== true) continue;
				const chip = typeof anchor.querySelector === "function" ? anchor.querySelector(".qctx-chip") : null;
				if (chip === null) continue;
				const open = composerState.open === true && composerState.sessionId === sessionOfCard(card);
				chip.setAttribute("data-open", open ? "true" : "false");
				chip.setAttribute("aria-expanded", open ? "true" : "false");
			}
		}

		/** 只有引用、没有正文时给草稿放一枚零宽标记，让宿主自己的发送按钮可用；无引用时立即清干净，避免阻塞撤回、回退类操作的草稿回填。 */
		const markerCooldown = new Map();
		function maintainMarker(sessionId) {
			const slice = composerSliceOf(sessionId);
			if (slice !== null && typeof slice.state.phase === "string" && slice.state.phase !== "plain") return;
			const draft = slice === null ? draftOf(sessionId) : String(slice.state.draft || "");
			const items = quoteItemsOf(sessionId).length;
			if (items === 0) {
				if (draft === DRAFT_MARKER) {
					markerCooldown.delete(sessionId);
					writeDraft(sessionId, "");
				}
				return;
			}
			const now = Date.now();
			const until = markerCooldown.get(sessionId) || 0;
			if (now < until) return;
			if (draft === "") {
				markerCooldown.set(sessionId, now + 800);
				writeDraft(sessionId, DRAFT_MARKER);
			}
		}

		function panelSignature(sessionId) {
			const items = quoteItemsOf(sessionId);
			const parts = items.map((item) => item.id + ":" + item.comment);
			return sessionId + "|" + String(composerState.editing || "") + "|" + parts.join("\u0001");
		}

		function syncComposers() {
			if (typeof document === "undefined") return;
			const cards = composerCards();
			const liveSessions = new Set();
			for (const card of cards) {
				const sessionId = sessionOfCard(card);
				if (sessionId === null) continue;
				liveSessions.add(sessionId);
				const items = quoteItemsOf(sessionId);
				if (items.length === 0) {
					removeAnchor(card);
					maintainMarker(sessionId);
					continue;
				}
				renderAnchor(ensureAnchor(card), sessionId, items);
			}
			for (const card of Array.from(composerState.anchors.keys())) {
				if (card.isConnected !== true || !liveSessions.has(sessionOfCard(card))) removeAnchor(card);
			}
			renderPendingMarks(liveSessions);
			if (composerState.open !== true || composerState.sessionId === null) return;
			const sessionId = composerState.sessionId;
			if (!liveSessions.has(sessionId) || quoteItemsOf(sessionId).length === 0) {
				closePanel();
				return;
			}
			const panel = composerState.panel;
			const signature = panelSignature(sessionId);
			if (panel === null || panel.getAttribute("data-signature") !== signature) renderPanel();
			positionPanel();
		}

		function scheduleSync() {
			if (composerState.syncTimer !== null) return;
			composerState.syncTimer = setTimeout(() => {
				composerState.syncTimer = null;
				syncComposers();
			}, 24);
		}

		function renderComposer(sessionId) {
			if (typeof sessionId !== "string" || sessionId === "") {
				scheduleSync();
				return;
			}
			const items = quoteItemsOf(sessionId);
			for (const card of composerCards()) {
				if (sessionOfCard(card) !== sessionId) continue;
				if (items.length === 0) removeAnchor(card);
				else {
					renderAnchor(ensureAnchor(card), sessionId, items);
					maintainMarker(sessionId);
				}
			}
		}

		/* ------------------------------------------------------------------ *
		 * 预览浮层：OpenChamber 式的堆叠条目
		 * ------------------------------------------------------------------ */

		/** 中文输入法组字状态保护：候选词窗口弹出/消隐及组字结束瞬间（45ms内）不误触 Esc/Enter/自动收起。 */
		let imeActive = false;
		let imeComposingUntil = 0;
		function markImeComposing() {
			imeActive = true;
			imeComposingUntil = Date.now() + 200;
		}
		function markImeCompositionEnd() {
			imeActive = false;
			imeComposingUntil = Date.now() + 45;
		}
		function isImeComposingEvent(event) {
			if (imeActive === true || Date.now() < imeComposingUntil) return true;
			if (event !== null && event !== undefined) {
				if (event.isComposing === true) return true;
				if (event.keyCode === 229 || event.which === 229) return true;
			}
			return false;
		}

		function isEditingInPanel() {
			if (composerState.editing !== null || imeActive === true || Date.now() < imeComposingUntil) return true;
			const panel = composerState.panel;
			if (panel !== null && typeof document !== "undefined" && document.activeElement !== null && typeof panel.contains === "function") {
				if (panel.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA") return true;
			}
			return false;
		}

		function ensurePanel() {
			ensureStyle(document);
			if (composerState.panel !== null && composerState.panel.isConnected) return composerState.panel;
			const panel = document.createElement("div");
			panel.id = PANEL_ID;
			panel.className = "qctx-panel";
			panel.setAttribute("data-qctx", "panel");
			panel.setAttribute("data-visible", "false");
			panel.addEventListener("pointerenter", () => {
				composerState.hover = true;
				cancelPanelClose();
			});
			panel.addEventListener("pointerleave", () => {
				composerState.hover = false;
				schedulePanelClose();
			});
			panel.addEventListener("compositionstart", markImeComposing);
			panel.addEventListener("compositionupdate", markImeComposing);
			panel.addEventListener("compositionend", markImeCompositionEnd);
			panel.addEventListener("click", onPanelClick);
			panel.addEventListener("keydown", onPanelKeyDown);
			document.body.append(panel);
			composerState.panel = panel;
			return panel;
		}

		function cancelPanelClose() {
			if (composerState.closeTimer !== null) {
				clearTimeout(composerState.closeTimer);
				composerState.closeTimer = null;
			}
		}

		function schedulePanelClose() {
			if (composerState.pinned === true || isEditingInPanel()) return;
			cancelPanelClose();
			composerState.closeTimer = setTimeout(() => {
				composerState.closeTimer = null;
				if (composerState.pinned === true || composerState.hover === true || isEditingInPanel()) return;
				closePanel();
			}, PANEL_CLOSE_MS);
		}

		let panelCardObserver = null;
		function disconnectPanelCardObserver() {
			if (panelCardObserver !== null) {
				panelCardObserver.disconnect();
				panelCardObserver = null;
			}
		}

		function openPanel(sessionId, options) {
			const items = quoteItemsOf(sessionId);
			if (items.length === 0) return;
			const opts = options === null || options === undefined ? {} : options;
			if (composerState.sessionId !== sessionId) {
				composerState.editing = null;
				composerState.pinned = false;
				}
			composerState.sessionId = sessionId;
			composerState.open = true;
			if (findChipFor(sessionId) === null) syncComposers();
			if (opts.hover === true) composerState.hover = true;
			if (opts.pin === true) composerState.pinned = true;
			const panel = ensurePanel();
			panel.setAttribute("role", "dialog");
			panel.setAttribute("aria-label", translateFor(sessionId, "chipLabel"));
			renderPanel();
			panel.setAttribute("data-visible", "true");
			positionPanel();
			syncChipStates();
			disconnectPanelCardObserver();
			if (typeof ResizeObserver === "function") {
				const chip = findChipFor(sessionId);
				const card = chip === null ? null : closestFrom(chip, CARD_SELECTOR);
				if (card !== null) {
					panelCardObserver = new ResizeObserver(() => {
						if (composerState.open === true) positionPanel();
					});
					panelCardObserver.observe(card);
				}
			}
		}

		function closePanel() {
			composerState.open = false;
			composerState.pinned = false;
			composerState.hover = false;
			composerState.editing = null;
			cancelPanelClose();
			disconnectPanelCardObserver();
			if (composerState.panel !== null) {
				composerState.panel.setAttribute("data-visible", "false");
				composerState.panel.removeAttribute("role");
			}
			syncChipStates();
		}

		function positionPanel() {
			const panel = composerState.panel;
			const sessionId = composerState.sessionId;
			if (panel === null || sessionId === null || panel.isConnected !== true) return;
			if (typeof window === "undefined" || typeof document === "undefined") return;
			const chip = findChipFor(sessionId);
			if (chip === null) {
				closePanel();
				return;
			}
			const chipRect = chip.getBoundingClientRect();
			const card = closestFrom(chip, CARD_SELECTOR);
			const cardRect = card === null ? chipRect : card.getBoundingClientRect();
			const viewportWidth = Number(window.innerWidth) || 1200;
			const viewportHeight = Number(window.innerHeight) || 800;
			const width = Math.round(Math.min(Math.max(Number(cardRect.width) || 0, 280), PANEL_MAX_WIDTH));
			const left = Math.round(clamp(Number(cardRect.left) || EDGE, EDGE, viewportWidth - width - EDGE));
			let topBound = EDGE;
			const chat = document.querySelector("[data-conversation-scroll]");
			if (chat !== null) topBound = Math.max(EDGE, Math.round(chat.getBoundingClientRect().top) + 6);
			const anchorTop = Math.round(Number(chipRect.top) || 0);
			const bottomEdge = Math.min(viewportHeight - EDGE, anchorTop - GAP);
			const maxHeight = Math.max(140, bottomEdge - topBound);
			panel.style.left = left + "px";
			panel.style.width = width + "px";
			panel.style.bottom = Math.round(viewportHeight - Math.max(bottomEdge, topBound + 140)) + "px";
			panel.style.maxHeight = maxHeight + "px";
		}

		function panelEntry(item, index, sessionId, totalCount) {
			const entry = document.createElement("div");
			entry.className = "qctx-entry";
			entry.setAttribute("data-qctx-item", item.id);
			const head = document.createElement("div");
			head.className = "qctx-entry-head";
			if (totalCount > 1) {
				head.setAttribute("data-sortable", "true");
				const grip = document.createElement("span");
				grip.className = "qctx-entry-grip";
				grip.setAttribute("aria-hidden", "true");
				grip.textContent = "⋮⋮";
				head.append(grip);
			}
			const num = document.createElement("span");
			num.className = "qctx-entry-index";
			num.textContent = String(index + 1);
			const title = document.createElement("span");
			title.className = "qctx-entry-title";
			title.textContent = translateFor(sessionId, "sourceFrom");
			title.title = firstLineOf(item.text, 80);
			const tools = document.createElement("div");
			tools.className = "qctx-entry-tools";
			const canJump = typeof item.text === "string" && item.text.trim() !== "" && isLocatableAnchor(item.anchor);
			if (canJump) {
				const jumpBtn = document.createElement("button");
				jumpBtn.type = "button";
				jumpBtn.className = "qctx-icon-btn";
				jumpBtn.setAttribute("data-act", "jump");
				jumpBtn.setAttribute("aria-label", translateFor(sessionId, "showSource"));
				jumpBtn.title = translateFor(sessionId, "showSource");
				jumpBtn.append(iconNode("arrowUp"));
				tools.append(jumpBtn);
			}
			const edit = document.createElement("button");
			edit.type = "button";
			edit.className = "qctx-icon-btn";
			edit.setAttribute("data-act", "edit");
			edit.setAttribute("aria-label", translateFor(sessionId, "editComment"));
			edit.title = translateFor(sessionId, "editComment");
			edit.append(iconNode("pencil"));
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "qctx-icon-btn";
			remove.setAttribute("data-act", "remove");
			remove.setAttribute("data-danger", "true");
			remove.setAttribute("aria-label", translateFor(sessionId, "remove"));
			remove.title = translateFor(sessionId, "remove");
			remove.append(iconNode("trash"));
			tools.append(edit, remove);
			head.append(num, title, tools);

			if (totalCount > 1) {
				head.addEventListener("pointerdown", (event) => {
					if (event.button !== undefined && event.button !== 0) return;
					if (closestFrom(event.target, "button") !== null) return;
					if (composerState.editing !== null || typeof window === "undefined") return;
					const scrollBox = closestFrom(entry, ".qctx-panel-scroll");
					if (scrollBox === null) return;
					event.stopPropagation();

					const initialY = Number(event.clientY) || 0;
					let anchorY = initialY;
					let anchorScroll = Number(scrollBox.scrollTop) || 0;
					let lastY = initialY;
					let currentDy = 0;
					let dragging = false;
					let edgeDir = 0;
					let edgeEnteredAt = 0;
					let scrollRaf = null;

					const updateVerticalTransform = () => {
						currentDy = (lastY - anchorY) + ((Number(scrollBox.scrollTop) || 0) - anchorScroll);
						entry.style.transform = "translate3d(0," + String(Math.round(currentDy)) + "px,0) scale(1.01)";
					};

					const maybeSwapVertical = (clientY) => {
						const siblings = Array.from(scrollBox.querySelectorAll(".qctx-entry"));
						const curIdx = siblings.indexOf(entry);
						if (curIdx === -1) return;
						const boxRect = scrollBox.getBoundingClientRect();
						const scrollY = Number(scrollBox.scrollTop) || 0;
						if (curIdx > 0) {
							const prev = siblings[curIdx - 1];
							const prevOffsetTop = typeof prev.offsetTop === "number" ? prev.offsetTop : 0;
							const prevHeight = (typeof prev.offsetHeight === "number" && prev.offsetHeight > 0) ? prev.offsetHeight : prev.getBoundingClientRect().height;
							const prevScreenTop = prevHeight > 0 && typeof prev.offsetTop === "number"
								? boxRect.top - scrollY + prevOffsetTop
								: prev.getBoundingClientRect().top;
							if (clientY < prevScreenTop + prevHeight * 0.48) {
								const myBefore = typeof entry.offsetTop === "number" ? entry.offsetTop : 0;
								const prevBefore = prevOffsetTop;
								scrollBox.insertBefore(entry, prev);
								const myAfter = typeof entry.offsetTop === "number" ? entry.offsetTop : 0;
								const prevAfter = typeof prev.offsetTop === "number" ? prev.offsetTop : 0;
								anchorY += (myAfter - myBefore);
								if (composerState.panel !== null) refreshPanelIndices(composerState.panel);
								flipGlideElement(prev, 0, prevBefore - prevAfter);
								return;
							}
						}
						if (curIdx < siblings.length - 1) {
							const next = siblings[curIdx + 1];
							const nextOffsetTop = typeof next.offsetTop === "number" ? next.offsetTop : 0;
							const nextHeight = (typeof next.offsetHeight === "number" && next.offsetHeight > 0) ? next.offsetHeight : next.getBoundingClientRect().height;
							const nextScreenTop = nextHeight > 0 && typeof next.offsetTop === "number"
								? boxRect.top - scrollY + nextOffsetTop
								: next.getBoundingClientRect().top;
							if (clientY > nextScreenTop + nextHeight * 0.52) {
								const myBefore = typeof entry.offsetTop === "number" ? entry.offsetTop : 0;
								const nextBefore = nextOffsetTop;
								scrollBox.insertBefore(entry, next.nextSibling);
								const myAfter = typeof entry.offsetTop === "number" ? entry.offsetTop : 0;
								const nextAfter = typeof next.offsetTop === "number" ? next.offsetTop : 0;
								anchorY += (myAfter - myBefore);
								if (composerState.panel !== null) refreshPanelIndices(composerState.panel);
								flipGlideElement(next, 0, nextBefore - nextAfter);
							}
						}
					};

					const stopEdgeScroll = () => {
						if (scrollRaf !== null) {
							if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(scrollRaf);
							else clearTimeout(scrollRaf);
							scrollRaf = null;
						}
						edgeDir = 0;
						edgeEnteredAt = 0;
					};

					const tickEdgeScroll = () => {
						scrollRaf = null;
						if (!dragging || !scrollBox.isConnected) return;
						const boxRect = scrollBox.getBoundingClientRect();
						const EDGE_ZONE = 26;
						let dir = 0;
						let ratio = 0;
						if (lastY < boxRect.top + EDGE_ZONE && scrollBox.scrollTop > 0) {
							dir = -1;
							ratio = Math.min(1, Math.max(0, (boxRect.top + EDGE_ZONE - lastY) / EDGE_ZONE));
						} else if (lastY > boxRect.bottom - EDGE_ZONE && scrollBox.scrollTop < scrollBox.scrollHeight - scrollBox.clientHeight - 1) {
							dir = 1;
							ratio = Math.min(1, Math.max(0, (lastY - (boxRect.bottom - EDGE_ZONE)) / EDGE_ZONE));
						}
						if (dir === 0) {
							stopEdgeScroll();
							return;
						}
						const now = Date.now();
						if (dir !== edgeDir) {
							edgeDir = dir;
							edgeEnteredAt = now;
						}
						if (now - edgeEnteredAt >= 140) {
							const step = 1 + ratio * ratio * 2.6;
							scrollBox.scrollTop += dir * step;
							maybeSwapVertical(lastY);
							updateVerticalTransform();
						}
						const sched = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
						scrollRaf = sched(tickEdgeScroll);
					};

					const onMove = (moveEvent) => {
						const curY = Number(moveEvent.clientY) || 0;
						lastY = curY;
						if (!dragging) {
							if (Math.abs(curY - initialY) < 5) return;
							dragging = true;
							composerState.pinned = true;
							cancelPanelClose();
							syncChipStates();
							entry.setAttribute("data-dragging", "true");
							scrollBox.setAttribute("data-reordering", "true");
						}
						moveEvent.preventDefault();
						maybeSwapVertical(curY);
						updateVerticalTransform();
						if (scrollBox.scrollHeight > scrollBox.clientHeight + 2 && scrollRaf === null) {
							const boxRect = scrollBox.getBoundingClientRect();
							if (curY < boxRect.top + 26 || curY > boxRect.bottom - 26) {
								tickEdgeScroll();
							}
						}
					};

					const onUp = () => {
						window.removeEventListener("pointermove", onMove, true);
						window.removeEventListener("pointerup", onUp, true);
						window.removeEventListener("pointercancel", onUp, true);
						stopEdgeScroll();
						if (dragging) {
							const settleDy = currentDy;
							entry.style.transform = "";
							entry.removeAttribute("data-dragging");
							scrollBox.removeAttribute("data-reordering");
							if (typeof entry.animate === "function" && Math.abs(settleDy) > 1) {
								try {
									entry.animate(
										[
											{ transform: "translate3d(0," + String(Math.round(settleDy)) + "px,0) scale(1.01)" },
											{ transform: "translate3d(0,0,0) scale(1)" },
										],
										{ duration: 160, easing: "cubic-bezier(.2,.8,.2,1)" }
									);
								} catch (error) {}
							}
							const orderedIds = Array.from(scrollBox.querySelectorAll(".qctx-entry")).map((el) => el.getAttribute("data-qctx-item"));
							applyReorderedIds(sessionId, orderedIds, "panel");
						}
					};

					window.addEventListener("pointermove", onMove, true);
					window.addEventListener("pointerup", onUp, true);
					window.addEventListener("pointercancel", onUp, true);
				});
			}

			const body = document.createElement("div");
			body.className = "qctx-entry-body";
			const quoteLabel = document.createElement("div");
			quoteLabel.className = "qctx-entry-label";
			quoteLabel.textContent = translateFor(sessionId, "selectedText");
			const quote = document.createElement("button");
			quote.type = "button";
			quote.className = "qctx-entry-quote";
			quote.setAttribute("data-act", "jump");
			quote.textContent = item.text;
			quote.title = translateFor(sessionId, "showSource");
			body.append(quoteLabel, quote);

			const commentLabel = document.createElement("div");
			commentLabel.className = "qctx-entry-label";
			commentLabel.textContent = translateFor(sessionId, "userComment");
			body.append(commentLabel);

			const editing = composerState.editing === item.id;
			if (editing === true) {
				const editor = document.createElement("textarea");
				editor.className = "qctx-entry-edit";
				editor.setAttribute("data-role", "comment");
				editor.rows = 2;
				editor.placeholder = translateFor(sessionId, "dockEditPlaceholder");
				editor.value = item.comment || "";
				const actions = document.createElement("div");
				actions.className = "qctx-entry-actions";
				const cancel = document.createElement("button");
				cancel.type = "button";
				cancel.className = "qctx-entry-btn";
				cancel.setAttribute("data-act", "cancel-edit");
				cancel.textContent = translateFor(sessionId, "cancel");
				const save = document.createElement("button");
				save.type = "button";
				save.className = "qctx-entry-btn";
				save.setAttribute("data-act", "save-comment");
				save.setAttribute("data-primary", "true");
				save.textContent = translateFor(sessionId, "save");
				actions.append(cancel, save);
				body.append(editor, actions);
			} else if (item.comment.trim() !== "") {
				const comment = document.createElement("div");
				comment.className = "qctx-entry-comment";
				comment.textContent = item.comment;
				body.append(comment);
			} else {
				const empty = document.createElement("div");
				empty.className = "qctx-entry-comment";
				empty.setAttribute("data-empty", "true");
				empty.setAttribute("data-act", "edit");
				empty.textContent = translateFor(sessionId, "addComment");
				body.append(empty);
			}
			entry.append(head, body);
			return entry;
		}

		function renderPanel() {
			const sessionId = composerState.sessionId;
			if (sessionId === null) return;
			const panel = ensurePanel();
			const items = quoteItemsOf(sessionId);
			if (items.length === 0) {
				closePanel();
				return;
			}
			const prevScroll = typeof panel.querySelector === "function" ? panel.querySelector(".qctx-panel-scroll") : null;
			const savedScrollTop = prevScroll !== null ? Number(prevScroll.scrollTop) || 0 : 0;
			panel.setAttribute("data-signature", panelSignature(sessionId));
			panel.replaceChildren();
			const scroll = document.createElement("div");
			scroll.className = "qctx-panel-scroll";
			items.forEach((item, index) => scroll.append(panelEntry(item, index, sessionId, items.length)));
			panel.append(scroll);
			if (items.length > 1) {
				const foot = document.createElement("div");
				foot.className = "qctx-panel-foot";
				const clear = document.createElement("button");
				clear.type = "button";
				clear.className = "qctx-foot-btn";
				clear.setAttribute("data-act", "clear");
				clear.textContent = translateFor(sessionId, "clearAll");
				foot.append(clear);
				panel.append(foot);
			}
			if (savedScrollTop > 0) {
				scroll.scrollTop = savedScrollTop;
			}
		}

		function editingTextarea() {
			const panel = composerState.panel;
			if (panel === null) return null;
			return typeof panel.querySelector === "function" ? panel.querySelector(".qctx-entry-edit") : null;
		}

		function saveEditedComment() {
			const sessionId = composerState.sessionId;
			const editor = editingTextarea();
			if (sessionId === null || editor === null) return;
			const items = quoteItemsOf(sessionId);
			const index = items.findIndex((item) => item.id === composerState.editing);
			if (index === -1) return;
			items[index].comment = String(editor.value || "").trim();
			composerState.editing = null;
			saveDrafts();
			renderPanel();
			positionPanel();
			renderComposer(sessionId);
			schedulePendingMarks();
		}

		function onPanelClick(event) {
			const target = closestFrom(event.target, "[data-act]");
			if (target === null) return;
			const sessionId = composerState.sessionId;
			if (sessionId === null) return;
			const act = target.getAttribute("data-act");
			const entry = closestFrom(target, "[data-qctx-item]");
			const itemId = entry === null ? null : entry.getAttribute("data-qctx-item");
			if (act === "jump" && itemId !== null) {
				event.preventDefault();
				const item = findItem(sessionId, itemId);
				if (item !== null) jumpToAnchor(sessionId, item.anchor, item.text);
				return;
			}
			if (act === "edit" && itemId !== null) {
				event.preventDefault();
				const panelEl = composerState.panel;
				const prevScrollBox = panelEl !== null && typeof panelEl.querySelector === "function" ? panelEl.querySelector(".qctx-panel-scroll") : null;
				const prevScrollTop = prevScrollBox !== null ? Number(prevScrollBox.scrollTop) || 0 : 0;
				composerState.pinned = true;
				cancelPanelClose();
				composerState.editing = itemId;
				renderPanel();
				positionPanel();
				syncChipStates();
				const nextScrollBox = composerState.panel !== null && typeof composerState.panel.querySelector === "function"
					? composerState.panel.querySelector(".qctx-panel-scroll")
					: null;
				if (nextScrollBox !== null) {
					nextScrollBox.scrollTop = prevScrollTop;
					// 若展开后的编辑框与保存按钮超出当前可视下沿，轻轻向下微推刚好露全即可，绝不跳回顶端
					let editingEntry = null;
					for (const candidate of Array.from(nextScrollBox.querySelectorAll("[data-qctx-item]"))) {
						if (candidate.getAttribute("data-qctx-item") === itemId) {
							editingEntry = candidate;
							break;
						}
					}
					if (editingEntry !== null && typeof nextScrollBox.getBoundingClientRect === "function" && typeof editingEntry.getBoundingClientRect === "function") {
						const boxRect = nextScrollBox.getBoundingClientRect();
						const entryRect = editingEntry.getBoundingClientRect();
						if (entryRect.bottom > boxRect.bottom) {
							nextScrollBox.scrollTop = Math.round(prevScrollTop + (entryRect.bottom - boxRect.bottom) + 8);
						} else if (entryRect.top < boxRect.top) {
							nextScrollBox.scrollTop = Math.max(0, Math.round(prevScrollTop - (boxRect.top - entryRect.top) - 6));
						}
					}
				}
				const editor = editingTextarea();
				if (editor !== null) {
					editor.focus({ preventScroll: true });
					try {
						editor.setSelectionRange(editor.value.length, editor.value.length);
					} catch (error) {
						// 垫片没有选区 API。
					}
				}
				return;
			}
			if (act === "remove" && itemId !== null) {
				event.preventDefault();
				removeQuoteItem(sessionId, itemId);
				return;
			}
			if (act === "clear") {
				event.preventDefault();
				clearQuoteItems(sessionId);
				return;
			}
			if (act === "cancel-edit") {
				event.preventDefault();
				composerState.editing = null;
				renderPanel();
				positionPanel();
				return;
			}
			if (act === "save-comment") {
				event.preventDefault();
				saveEditedComment();
			}
		}

		let panelFocusPulseTimer = null;
		/** 展开并固定输入卡顶部的引用详情浮层，自动滚到指定引注条目并闪烁定位。 */
		function focusPanelItem(sessionId, itemId) {
			if (typeof sessionId !== "string" || sessionId === "") return;
			openPanel(sessionId, { pin: true });
			const panel = composerState.panel;
			if (panel === null || typeof panel.querySelector !== "function") return;
			let targetEntry = null;
			for (const entry of Array.from(panel.querySelectorAll("[data-qctx-item]"))) {
				if (entry.getAttribute("data-qctx-item") === itemId) {
					targetEntry = entry;
				} else {
					entry.removeAttribute("data-focus-pulse");
				}
			}
			if (targetEntry === null) return;
			targetEntry.setAttribute("data-focus-pulse", "true");
			if (panelFocusPulseTimer !== null) clearTimeout(panelFocusPulseTimer);
			panelFocusPulseTimer = setTimeout(() => {
				panelFocusPulseTimer = null;
				if (targetEntry.isConnected) targetEntry.removeAttribute("data-focus-pulse");
			}, 1400);
			const scrollBox = panel.querySelector(".qctx-panel-scroll");
			if (scrollBox !== null && typeof scrollBox.getBoundingClientRect === "function" && typeof targetEntry.getBoundingClientRect === "function") {
				try {
					const boxRect = scrollBox.getBoundingClientRect();
					const entryRect = targetEntry.getBoundingClientRect();
					if (entryRect.top < boxRect.top || entryRect.bottom > boxRect.bottom) {
						const nextTop = (Number(scrollBox.scrollTop) || 0) + (entryRect.top - boxRect.top) - Math.max(8, (boxRect.height - entryRect.height) / 2);
						scrollBox.scrollTop = Math.max(0, Math.round(nextTop));
					}
				} catch (error) {
					if (typeof targetEntry.scrollIntoView === "function") targetEntry.scrollIntoView({ block: "nearest" });
				}
			} else if (typeof targetEntry.scrollIntoView === "function") {
				targetEntry.scrollIntoView({ block: "nearest" });
			}
		}

		function onPanelKeyDown(event) {
			if (isImeComposingEvent(event)) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				if (composerState.editing !== null) {
					composerState.editing = null;
					renderPanel();
					positionPanel();
					return;
				}
				closePanel();
				return;
			}
			const target = event.target;
			const className = target === null || target === undefined ? "" : String(target.className || "");
			if (className.indexOf("qctx-entry-edit") === -1) return;
			if (event.key === "Enter" && event.shiftKey !== true && event.isComposing !== true) {
				event.preventDefault();
				saveEditedComment();
			}
		}

		/* ------------------------------------------------------------------ *
		 * 发送瞬间：把引用块折进正文，交给宿主自己的发送路径
		 * ------------------------------------------------------------------ */

		function stripMarker(text) {
			return String(text === null || text === undefined ? "" : text).split(DRAFT_MARKER).join("");
		}

		/** 折叠后的正文：引用块在前，用户正文在后。 */
		function composeOutgoing(sessionId, draft, items) {
			const text = stripMarker(draft).replace(/^\s+/, "");
			const blocks = [];
			for (const item of items) {
				const block = quoteBlock(item.text, item.comment || "", refForItem(item, sessionId));
				if (block !== "") blocks.push(block);
			}
			if (blocks.length === 0) return text;
			const head = blocks.join("\n\n");
			return text === "" ? head : head + "\n\n" + text;
		}

		function menuOpenIn(card) {
			if (card === null) return false;
			try {
				if (card.querySelector('[role="listbox"]') !== null) return true;
				if (card.querySelector('[role="menu"]') !== null) return true;
			} catch (error) {
				return false;
			}
			return false;
		}

		/**
		 * 识别并拆解外部一次性回填进空输入框的历史引用消息（撤回、回退、排队消息撤回、分叉会话均适用）。
		 * 必须同时含 `> ❝` 与合法解码的 `ref:` 定位标记。
		 */
		function tryUnfoldReturnedDraft(sessionId, rawText) {
			if (typeof sessionId !== "string" || sessionId === "" || typeof rawText !== "string") return null;
			if (rawText.indexOf(QUOTE_MARK) === -1 || rawText.indexOf(REF_PREFIX) === -1) return null;
			const segments = splitQuoteRuns(rawText);
			if (segments === null || segments.length === 0) return null;
			const hasValidQuote = segments.some(
				(seg) => seg.type === "quote" && seg.ref !== undefined && seg.ref !== null && seg.ref.v === 2
			);
			if (!hasValidQuote) return null;
			const restoredItems = [];
			const textParts = [];
			for (const seg of segments) {
				if (seg.type === "quote") {
					const ref = seg.ref !== undefined && seg.ref !== null ? seg.ref : null;
					const anchor = ref !== null && ref.a !== null && typeof ref.a === "object" ? ref.a : null;
					const dedupeKey = anchor !== null && typeof anchor.key === "string" && anchor.key !== ""
						? "qc-" + anchor.key + "@" + String(anchor.start ?? anchor.ordinal ?? 1) + "-" + String(seg.quote.length)
						: "qc-" + String(Date.now()) + "-" + String(Math.floor(Math.random() * 100000));
					restoredItems.push({
						id: dedupeKey,
						text: seg.quote,
						comment: seg.comment || "",
						anchor: anchor,
						createdAt: Date.now(),
					});
				} else if (seg.type === "text" && typeof seg.text === "string" && seg.text.trim() !== "") {
					textParts.push(seg.text);
				}
			}
			if (restoredItems.length === 0) return null;
			const existing = quoteItemsOf(sessionId);
			const restoredIds = new Set(restoredItems.map((item) => item.id));
			const merged = restoredItems.concat(existing.filter((item) => !restoredIds.has(item.id)));
			draftQuotes.set(sessionId, merged);
			saveDrafts();
			scheduleSync();
			return stripMarker(textParts.join("\n\n")).replace(/^\s+/, "");
		}

		function onSessionInputState(sessionId) {
			if (unfoldingSessions.has(sessionId)) return;
			const slice = composerSliceOf(sessionId);
			if (slice === null) return;
			const phase = typeof slice.state.phase === "string" ? slice.state.phase : "plain";
			const draft = String(slice.state.draft || "");
			const activeFold = folds.get(sessionId);
			if (activeFold !== undefined) {
				if (phase !== "plain") {
					activeFold.seenSending = true;
					return;
				}
				if (draft !== activeFold.composed) {
					activeFold.seenOther = true;
					if (draft === "" || draft === DRAFT_MARKER) {
						finishFold(sessionId, activeFold);
						lastPlainDraft.set(sessionId, draft);
					}
					return;
				}
				if (activeFold.seenSending === true && draft === activeFold.composed) {
					finishFold(sessionId, activeFold);
					restoreFold(sessionId, activeFold);
					lastPlainDraft.set(sessionId, activeFold.userDraft);
				}
				return;
			}
			if (phase !== "plain") return;
			const prev = lastPlainDraft.get(sessionId);
			lastPlainDraft.set(sessionId, draft);
			if (draft === "" || draft === DRAFT_MARKER) {
				lastUnfoldedRaw.delete(sessionId);
				if (draft === "" && quoteItemsOf(sessionId).length > 0) {
					maintainMarker(sessionId);
				}
				return;
			}
			// 只有从“空输入框”（或会话初次挂载）一次性跃迁出完整带签名引用块时才拆解；
			// 用户在激活的输入框里逐字手打 ref 或任何内容绝不会触发。
			const wasEmpty = prev === undefined || prev === "" || prev === DRAFT_MARKER;
			if (!wasEmpty) return;
			if (draft.indexOf(QUOTE_MARK) === -1 || draft.indexOf(REF_PREFIX) === -1) return;
			if (lastUnfoldedRaw.get(sessionId) === draft) return;
			queueMicrotask(() => {
				if (folds.has(sessionId) || unfoldingSessions.has(sessionId)) return;
				const latest = composerSliceOf(sessionId);
				if (latest === null) return;
				const latestPhase = typeof latest.state.phase === "string" ? latest.state.phase : "plain";
				const latestDraft = String(latest.state.draft || "");
				if (latestPhase !== "plain" || latestDraft !== draft) return;
				if (lastUnfoldedRaw.get(sessionId) === latestDraft) return;
				const unfolded = tryUnfoldReturnedDraft(sessionId, latestDraft);
				if (unfolded === null) return;
				lastUnfoldedRaw.set(sessionId, latestDraft);
				unfoldingSessions.add(sessionId);
				try {
					writeDraft(sessionId, unfolded);
					lastPlainDraft.set(sessionId, unfolded);
				} finally {
					unfoldingSessions.delete(sessionId);
				}
				maintainMarker(sessionId);
			});
		}

		function isShellSinkHooked(sessionId) {
			const shell = inputShellFor(sessionId);
			return shell !== null && shellSinkRestores.has(shell);
		}

		/**
		 * 挂载宿主输入壳的内存级发送出口（shell.deps.defaultSink）：
		 * 发送瞬间直接在内存参数里把待发引用拼进发往后台的 text，完全不修改界面上的 Lexical
		 * 输入框文本，从而在宿主 await nextPaint() 期间实现 0 帧 Base64 暴露。
		 */
		function ensureShellSinkHook(sessionId) {
			if (typeof sessionId !== "string" || sessionId === "") return false;
			const shell = inputShellFor(sessionId);
			if (shell === null || shell.deps === null || shell.deps === undefined) return false;
			if (typeof shell.deps.defaultSink !== "function") return false;
			if (shellSinkRestores.has(shell)) return true;
			const originalSink = shell.deps.defaultSink;
			const wrappedSink = function qctxDefaultSink(text, attachmentIds, mode, signal, accept) {
				if (!shellSinkRestores.has(shell)) {
					return originalSink.call(this, text, attachmentIds, mode, signal, accept);
				}
				const rawInput = String(text === null || text === undefined ? "" : text);
				const items = quoteItemsOf(sessionId).slice();
				if (items.length === 0) {
					const cleanBare = stripMarker(rawInput);
					if (cleanBare === "" && (!Array.isArray(attachmentIds) || attachmentIds.length === 0)) {
						if (typeof accept === "function") accept();
						return Promise.resolve({ kind: "success" });
					}
					return originalSink.call(this, cleanBare, attachmentIds, mode, signal, accept);
				}
				const outgoing = composeOutgoing(sessionId, rawInput, items);
				if (outgoing === "") {
					return originalSink.call(this, rawInput, attachmentIds, mode, signal, accept);
				}
				const consumedIds = new Set(items.map((item) => item.id));
				const remaining = (draftQuotes.get(sessionId) || []).filter((item) => !consumedIds.has(item.id));
				draftQuotes.set(sessionId, remaining);
				saveDrafts();
				if (composerState.open === true && composerState.sessionId === sessionId && remaining.length === 0) {
					closePanel();
				}
				scheduleSync();

				let settledAccepted = false;
				let restored = false;
				const restoreConsumedQuotes = () => {
					if (settledAccepted || restored) return;
					restored = true;
					const current = draftQuotes.get(sessionId) || [];
					const currentIds = new Set(current.map((item) => item.id));
					const back = items.filter((item) => !currentIds.has(item.id)).concat(current);
					draftQuotes.set(sessionId, back);
					saveDrafts();
					scheduleSync();
					toast(translateFor(sessionId, "foldFailed"));
				};
				const wrappedAccept = () => {
					settledAccepted = true;
					markerCooldown.delete(sessionId);
					if (typeof accept === "function") accept();
				};
				try {
					const pending = originalSink.call(this, outgoing, attachmentIds, mode, signal, wrappedAccept);
					return Promise.resolve(pending).then(
						(outcome) => {
							if (outcome !== null && outcome !== undefined && outcome.kind === "success") {
								settledAccepted = true;
							} else {
								restoreConsumedQuotes();
							}
							return outcome;
						},
						(error) => {
							restoreConsumedQuotes();
							throw error;
						}
					);
				} catch (error) {
					restoreConsumedQuotes();
					throw error;
				}
			};
			try {
				shell.deps.defaultSink = wrappedSink;
				if (shell.deps.defaultSink !== wrappedSink) return false;
				shellSinkRestores.set(shell, () => {
					try {
						if (shell.deps && shell.deps.defaultSink === wrappedSink) {
							shell.deps.defaultSink = originalSink;
						}
					} catch (error) {
						// 卸载还原容错
					}
				});
				return true;
			} catch (error) {
				return false;
			}
		}

		function bindSessionInputWatch(sessionId) {
			const existing = inputWatches.get(sessionId);
			if (existing !== undefined) existing();
			const shell = inputShellFor(sessionId);
			if (shell === null || shell.state === null || shell.state === undefined || typeof shell.state.subscribe !== "function") {
				return () => {};
			}
			const unsubscribe = shell.state.subscribe(() => {
				onSessionInputState(sessionId);
			});
			const stop = () => {
				unsubscribe();
				if (inputWatches.get(sessionId) === stop) inputWatches.delete(sessionId);
			};
			inputWatches.set(sessionId, stop);
			onSessionInputState(sessionId);
			return stop;
		}

		function foldPendingQuotes(sessionId) {
			const items = quoteItemsOf(sessionId).slice();
			if (items.length === 0) return false;
			const slice = composerSliceOf(sessionId);
			if (slice === null) return false;
			const draft = String(slice.state.draft || "");
			if (draft.trim().charAt(0) === "/") {
				toast(translateFor(sessionId, "commandQuotes"));
				return false;
			}
			const composed = composeOutgoing(sessionId, draft, items);
			if (composed === "") return false;
			const userDraft = stripMarker(draft).replace(/^\s+/, "");
			const record = { composed: composed, userDraft: userDraft, items: items, at: Date.now(), seenOther: false, seenSending: false, timer: null };
			folds.set(sessionId, record);
			if (writeDraft(sessionId, composed) !== true) {
				folds.delete(sessionId);
				return false;
			}
			draftQuotes.set(sessionId, []);
			saveDrafts();
			scheduleSync();
			if (composerState.open === true && composerState.sessionId === sessionId) closePanel();
			watchFold(sessionId);
			return true;
		}

		function finishFold(sessionId, record) {
			if (record.timer !== null) {
				clearInterval(record.timer);
				record.timer = null;
			}
			if (folds.get(sessionId) === record) folds.delete(sessionId);
		}

		/** 宿主拒绝发送时会把折叠后的正文还原回草稿：把它拆回引用 + 用户正文。 */
		function restoreFold(sessionId, record) {
			const existing = draftQuotes.get(sessionId) || [];
			draftQuotes.set(sessionId, record.items.concat(existing));
			saveDrafts();
			scheduleSync();
			writeDraft(sessionId, record.userDraft);
			toast(translateFor(sessionId, "foldFailed"));
		}

		function watchFold(sessionId) {
			const record = folds.get(sessionId);
			if (record === undefined) return;
			if (record.timer !== null) clearInterval(record.timer);
			const started = Date.now();
			record.timer = setInterval(() => {
				const current = folds.get(sessionId);
				if (current !== record) {
					if (record.timer !== null) clearInterval(record.timer);
					return;
				}
				const slice = composerSliceOf(sessionId);
				if (slice === null) {
					finishFold(sessionId, record);
					return;
				}
				const draft = String(slice.state.draft || "");
				if (draft !== record.composed) record.seenOther = true;
				if (record.seenOther === true && draft === record.composed) {
					finishFold(sessionId, record);
					restoreFold(sessionId, record);
					return;
				}
				if (Date.now() - started > 30000) finishFold(sessionId, record);
			}, 240);
		}

		function notifyIfCommandWithQuotes(sessionId) {
			const slice = composerSliceOf(sessionId);
			if (slice === null) return false;
			const draft = String(slice.state.draft || "");
			if (slice.state.phase === "claimed" || draft.trim().charAt(0) === "/") {
				toast(translateFor(sessionId, "commandQuotes"));
				return true;
			}
			return false;
		}

		function onSendKeyDownCapture(event) {
			if (event.key !== "Enter" || event.isComposing === true) return;
			if (event.shiftKey === true || event.altKey === true) return;
			const card = closestFrom(event.target, CARD_SELECTOR);
			if (card === null) return;
			if (closestFrom(event.target, "[data-qctx]") !== null) return;
			if (closestFrom(event.target, COMPOSER_SELECTOR) === null) return;
			if (menuOpenIn(card) === true) return;
			const sessionId = sessionOfCard(card);
			if (sessionId === null) return;
			if (quoteItemsOf(sessionId).length === 0) return;
			if (notifyIfCommandWithQuotes(sessionId)) return;
			ensureShellSinkHook(sessionId);
			if (isShellSinkHooked(sessionId)) return;
			foldPendingQuotes(sessionId);
		}

		function isPrimarySendButton(button) {
			if (button === null || button.disabled === true) return false;
			const className = typeof button.className === "string" ? button.className : String(button.getAttribute("class") || "");
			if (className.indexOf("_primary") === -1) return false;
			// 停止按钮用方块图标，发送按钮用纸飞机。
			try {
				if (button.querySelector("svg rect") !== null) return false;
			} catch (error) {
				return false;
			}
			return true;
		}

		function onSendClickCapture(event) {
			const target = event.target;
			if (target === null || target === undefined || target.nodeType !== 1) return;
			// 用户在对话区内点击任意折叠头（思考过程、工具卡片、底部任务清单 TodoPanel、加载历史等）时触发多帧稳定校准；
			// 插件替用户按的折叠不算（跳回流程按完会自己重画）。
			if (
				ownFoldClickDepth === 0 &&
				(closestFrom(target, "[data-chat-flow]") !== null || closestFrom(target, CONTENT_SELECTOR) !== null) &&
				closestFrom(target, "[data-qctx]") === null &&
				closestFrom(target, COMPOSER_SELECTOR) === null
			) {
				let hasAnyPending = false;
				for (const list of draftQuotes.values()) {
					if (Array.isArray(list) && list.length > 0) {
						hasAnyPending = true;
						break;
					}
				}
				if (hasAnyPending) {
					scheduleSettledPendingMarks();
				}
			}
			const card = closestFrom(target, CARD_SELECTOR);
			if (card === null) return;
			const button = typeof target.closest === "function" ? target.closest("button") : null;
			if (button === null) return;
			if (closestFrom(button, "[data-qctx]") !== null) return;
			if (isPrimarySendButton(button) !== true) return;
			const sessionId = sessionOfCard(card);
			if (sessionId === null) return;
			if (quoteItemsOf(sessionId).length === 0) return;
			if (notifyIfCommandWithQuotes(sessionId)) return;
			ensureShellSinkHook(sessionId);
			if (isShellSinkHooked(sessionId)) return;
			foldPendingQuotes(sessionId);
		}

		let badgeTooltip = null;
		let badgeTooltipOwner = null;
		function hideBadgeTooltip(owner) {
			if (owner !== undefined && badgeTooltipOwner !== owner) return;
			badgeTooltipOwner = null;
			if (badgeTooltip !== null) {
				badgeTooltip.remove();
				badgeTooltip = null;
			}
		}

		function showBadgeTooltip(badge, event) {
			const text = badge === null ? "" : String(badge.getAttribute("data-tip") || badge.getAttribute("aria-label") || "");
			if (text === "") {
				hideBadgeTooltip();
				return;
			}
			badgeTooltipOwner = badge;
			if (badgeTooltip === null || !badgeTooltip.isConnected) {
				badgeTooltip = document.createElement("div");
				badgeTooltip.className = "qctx-badge-tip";
				badgeTooltip.setAttribute("data-qctx", "badge-tip");
				badgeTooltip.setAttribute("role", "tooltip");
				document.body.append(badgeTooltip);
			}
			badgeTooltip.textContent = text;
			const rect = typeof badge.getBoundingClientRect === "function" ? badge.getBoundingClientRect() : null;
			const anchorX = rect !== null && rect.width > 0 ? rect.right : (Number(event && event.clientX) || 0);
			const anchorY = rect !== null && rect.height > 0 ? rect.top : (Number(event && event.clientY) || 0);
			badgeTooltip.style.left = Math.max(8, Math.min(window.innerWidth - 288, Math.round(anchorX) + 8)) + "px";
			badgeTooltip.style.top = Math.max(8, Math.round(anchorY) - 30) + "px";
		}

		function onGlobalPointerDown(event) {
			const target = event.target;
			// 用户点击任意可展开/折叠行时，提前在多帧窗口安排稳定校准（兼容捕获期拦截延迟展开动画）
			if (
				target !== null &&
				target !== undefined &&
				target.nodeType === 1 &&
				(closestFrom(target, "[data-disclosure-row]") !== null || closestFrom(target, "[aria-expanded]") !== null) &&
				closestFrom(target, "[data-qctx]") === null
			) {
				for (const list of draftQuotes.values()) {
					if (Array.isArray(list) && list.length > 0) {
						pendingMarkState.retryStep = 0;
						scheduleSettledPendingMarks();
						break;
					}
				}
			}
			// 若用户在输入框外点击确认弹窗（如撤回、回退确认框），且当前输入框仅含零宽占位符 DRAFT_MARKER，
			// 先临时清空零宽占位符，避免回填逻辑把输入框判为非空而丢弃回填内容；若取消弹窗则到期单次恢复。
			if (target !== null && target !== undefined && closestFrom(target, '[role="dialog"]') !== null && closestFrom(target, "#" + PANEL_ID) === null && closestFrom(target, "#" + BAR_ID) === null) {
				for (const sessionId of Array.from(sessions.keys())) {
					if (!folds.has(sessionId) && draftOf(sessionId) === DRAFT_MARKER) {
						markerCooldown.set(sessionId, Date.now() + 2500);
						writeDraft(sessionId, "");
						const prevTimer = cooldownTimers.get(sessionId);
						if (prevTimer !== undefined) clearTimeout(prevTimer);
						cooldownTimers.set(sessionId, setTimeout(() => {
							cooldownTimers.delete(sessionId);
							maintainMarker(sessionId);
						}, 2550));
					}
				}
			}
			if (composerState.open !== true) return;
			if (isImeComposingEvent(event)) return;
			if (closestFrom(target, "#" + PANEL_ID) !== null) return;
			if (closestFrom(target, ".qctx-chip") !== null) return;
			if (closestFrom(target, ".qctx-mini") !== null) return;
			if (closestFrom(target, ".qctx-pending-badge") !== null) return;
			if (closestFrom(target, "#" + BAR_ID) !== null) return;
			closePanel();
		}

		function onGlobalKeyDown(event) {
			if (event.key !== "Escape" || isImeComposingEvent(event)) return;
			if (composerState.open !== true) return;
			if (closestFrom(event.target, "#" + PANEL_ID) !== null) return;
			closePanel();
		}

		function onGlobalScroll(event) {
			if (badgeTooltip !== null) hideBadgeTooltip();
			const target = event.target;
			// 仅当存在被小滚动容器包裹、却被迫挂载在外层容器的跨框标注时，才按帧校准；挂载在小滚动区内部的标注随浏览器原生滚动与裁剪
			if (
				pendingMarkState.observedColumn !== null &&
				target !== null &&
				target !== undefined &&
				target !== document &&
				target !== window &&
				target.nodeType === 1 &&
				!target.hasAttribute("data-conversation-scroll") &&
				typeof pendingMarkState.observedColumn.contains === "function" &&
				pendingMarkState.observedColumn.contains(target) &&
				shouldResyncMarksForInnerScroll(target)
			) {
				schedulePendingMarks(true);
			}
			if (composerState.open !== true) return;
			if (closestFrom(target, "#" + PANEL_ID) !== null) return;
			const chip = composerState.sessionId === null ? null : findChipFor(composerState.sessionId);
			if (chip !== null && target !== null && target !== undefined && target !== document && target !== window && typeof target.contains === "function" && !target.contains(chip)) {
				// 聊天记录容器在模型流式出字时自动滚屏，输入卡并未移动，不能把悬浮展开的气泡误关掉
				return;
			}
			positionPanel();
		}

		function onGlobalFoldToggle(event) {
			const target = event.target;
			if (target !== null && target !== undefined && closestFrom(target, "[data-chat-flow]") !== null) {
				scheduleSettledPendingMarks();
			}
		}

		function onGlobalResize() {
			if (composerState.open === true) positionPanel();
			scheduleSettledPendingMarks();
			scheduleSync();
		}

		/* ------------------------------------------------------------------ *
		 * 待发引用的增删改
		 * ------------------------------------------------------------------ */

		function commitQuote(comment) {
			const found = barState.quote;
			if (found === null || typeof found.text !== "string" || found.text.trim() === "") {
				hideBar();
				return;
			}
			const item = makeQuoteItem(found, comment);
			const sessionId = found.sessionId;
			const list = quoteItemsOf(sessionId);
			list.push(item);
			saveDrafts();
			hideBar();
			markerCooldown.delete(sessionId);
			scheduleSync();
			maintainMarker(sessionId);
			// 不加自动预览：提交后一律收起，只让芯片计数和跳动说明"已加入"。
			closePanel();
			queueMicrotask(focusComposer);
		}

		function removeQuoteItem(sessionId, itemId) {
			const list = draftQuotes.get(sessionId);
			if (!Array.isArray(list)) return false;
			const next = list.filter((entry) => entry.id !== itemId);
			if (next.length === list.length) return false;
			draftQuotes.set(sessionId, next);
			if (composerState.editing === itemId) composerState.editing = null;
			saveDrafts();
			maintainMarker(sessionId);
			scheduleSync();
			if (composerState.open === true && composerState.sessionId === sessionId) {
				if (next.length === 0) closePanel();
				else {
					renderPanel();
					positionPanel();
				}
			}
			return true;
		}

		function clearQuoteItems(sessionId) {
			const list = draftQuotes.get(sessionId);
			if (!Array.isArray(list) || list.length === 0) return false;
			draftQuotes.set(sessionId, []);
			composerState.editing = null;
			saveDrafts();
			maintainMarker(sessionId);
			scheduleSync();
			if (composerState.open === true && composerState.sessionId === sessionId) closePanel();
			return true;
		}

		
		/* ------------------------------------------------------------------ *
		 * 已发送消息里的引用块
		 *
		 * 通过宿主 uiConversation.userText 规则与 conversation.user.text.node 插槽
		 * 原生解析 > ❝ / > ❞ / > ※ │ref:<ref> 线格式并直接渲染引用卡片，无需后台
		 * MutationObserver 扫描整页 DOM。
		 * ------------------------------------------------------------------ */

		const QUOTE_TEXT_RULE_ID = "quote-context";

		function transcriptRoot(sessionId) {
			const roots = Array.from(document.querySelectorAll(CONTENT_SELECTOR));
			if (typeof sessionId !== "string" || sessionId === "") return roots[0] || null;
			return roots.find((root) => root.getAttribute("data-conversation-session") === sessionId) || roots[0] || null;
		}

		/** 判断节点是否落在已收起的 <details> 元素中（非 <summary> 子树）。 */
		function isInsideClosedDetails(node) {
			let cur = node === null || node === undefined ? null : (node.nodeType === 1 ? node : node.parentElement);
			let child = null;
			while (cur !== null && cur !== undefined) {
				const tag = typeof cur.tagName === "string" ? cur.tagName.toUpperCase() : "";
				if (tag === "DETAILS") {
					const isOpen = typeof cur.hasAttribute === "function" ? cur.hasAttribute("open") : Boolean(cur.open);
					if (!isOpen) {
						const childTag = child !== null && typeof child.tagName === "string" ? child.tagName.toUpperCase() : "";
						if (childTag !== "SUMMARY") return true;
					}
				}
				child = cur;
				cur = cur.parentElement;
			}
			return false;
		}

		function isNonSelectableGutter(node) {
			if (node === null || node === undefined) return false;
			const el = node.nodeType === 1 ? node : node.parentElement;
			if (el === null || el === undefined) return false;
			// 只对纯数字（或带前后空白的纯数字）短文本节点检查，绝不误伤普通文字与普通数字正文！
			if (node.nodeType === 3) {
				const raw = String(node.nodeValue || "").trim();
				if (raw === "" || raw.length > 8 || !/^[0-9]+$/u.test(raw)) return false;
			}
			// 1. ReadBlock / SearchBlock 行号栏自带 gutter/lineNumber 类名且 aria-hidden="true"，零样式读取直接跳过
			let cur = el;
			for (let depth = 0; depth < 3 && cur !== null && cur !== undefined; depth += 1) {
				const cls = typeof cur.className === "string" ? cur.className : "";
				if (cls !== "" && (cls.indexOf("gutter") !== -1 || cls.indexOf("lineNumber") !== -1)) {
					if (cur.getAttribute && cur.getAttribute("aria-hidden") === "true") return true;
				}
				cur = cur.parentElement;
			}
			// 2. 兜底检查 user-select: none（最多向上 3 层，仅针对纯数字短文本节点）
			if (typeof getComputedStyle === "function") {
				cur = el;
				for (let depth = 0; depth < 3 && cur !== null && cur !== undefined; depth += 1) {
					try {
						const st = getComputedStyle(cur);
						const us = String(st.userSelect || st.webkitUserSelect || "").toLowerCase();
						if (us === "none") return true;
					} catch (error) {
						// 忽略样式读取异常
					}
					cur = cur.parentElement;
				}
			}
			return false;
		}

		/**
		 * 哪些字不算消息内容：引用文字、位置、高亮三处共用这一条规则。
		 * - [hidden]、MathML（KaTeX 的隐藏无障碍层）、读屏专用的视觉隐藏文字（类名带 visuallyHidden / sr-only）；
		 * - 会换字的一组：几段字并排，鼠标放上去时互相替换（如文件卡片的“+6 -0 ⇄ 在侧边栏预览”）。
		 * 收起的 <details> 只排除正文，标题照常算内容，见 collectTextNodes / isInsideClosedDetails。
		 */
		function isNotContentElement(el) {
			if (el === null || el === undefined || el.nodeType !== 1) return false;
			if (typeof el.hasAttribute === "function" && el.hasAttribute("hidden")) return true;
			const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
			if (tag === "MATH") return true;
			const cls = typeof el.className === "string" ? el.className : "";
			if (cls !== "" && (cls.indexOf("katex-mathml") !== -1 || cls.indexOf("visuallyHidden") !== -1 || cls.indexOf("sr-only") !== -1)) return true;
			if (isHiddenAnnouncement(el)) return true;
			return isSwapGroup(el);
		}

		/**
		 * 给读屏软件播报用、屏幕上看不见的文字（如每行“已停止”前面藏着的那一个）：
		 * 元素标明是播报区域（role 为 status / alert / log / timer，或带 aria-live），而且被缩成 1px 并裁掉。
		 * 两个条件都要满足：DSH 的报错行、重试提示也标了 role="status"，但它们看得见，是正文。
		 * 只有标了播报的元素才读尺寸，普通元素不多读一次。
		 */
		const ANNOUNCE_ROLES = new Set(["status", "alert", "log", "timer"]);
		function isHiddenAnnouncement(el) {
			if (typeof el.getAttribute !== "function") return false;
			const role = String(el.getAttribute("role") || "").toLowerCase();
			const live = el.getAttribute("aria-live");
			const announces = ANNOUNCE_ROLES.has(role) || (live !== null && live !== undefined && String(live).toLowerCase() !== "off");
			if (!announces) return false;
			return isClippedTinyBox(el);
		}

		/** 元素被缩成不超过 1px 并裁掉（overflow 隐藏、clip 或 clip-path）：常见的“只给读屏软件看”写法。 */
		function isClippedTinyBox(el) {
			if (typeof el.getBoundingClientRect !== "function" || typeof getComputedStyle !== "function") return false;
			let r = null;
			try {
				r = el.getBoundingClientRect();
			} catch (error) {
				return false;
			}
			if (r === null || r === undefined || !(r.width <= 1 || r.height <= 1)) return false;
			try {
				const st = getComputedStyle(el);
				if (st === null || st === undefined) return false;
				const ox = String(st.overflowX || st.overflow || "").toLowerCase();
				const oy = String(st.overflowY || st.overflow || "").toLowerCase();
				const clipPath = String(st.clipPath || "none").toLowerCase();
				const clip = String(st.clip || "auto").toLowerCase();
				return /(hidden|clip)/u.test(ox) || /(hidden|clip)/u.test(oy)
					|| (clipPath !== "" && clipPath !== "none")
					|| (clip !== "" && clip !== "auto");
			} catch (error) {
				return false;
			}
		}

		const swapGroupCache = new WeakMap();

		/**
		 * 会换字的一组：同一个父元素下并排几段短文字，其中有一段此刻不显示（样式表 display:none，不是 hidden 属性）。
		 * 不管鼠标在不在上面，这样的一组里总有一段藏着，所以判断结果和悬停状态无关，可以缓存。
		 * 只看 2～6 个子元素、合计不超过 160 字的父元素；普通段落和单个元素不读样式。
		 */
		function isSwapGroup(el) {
			const cached = swapGroupCache.get(el);
			if (cached !== undefined) return cached;
			let result = false;
			// 消息行本身不算一组：行里藏着一段字，不能让整条消息都不能引用。
			if (typeof el.hasAttribute === "function" && (el.hasAttribute("data-chat-node-key") || el.hasAttribute("data-chat-anchor-key"))) {
				swapGroupCache.set(el, false);
				return false;
			}
			const members = [];
			let elements = 0;
			let length = 0;
			for (let child = el.firstChild; child !== null; child = child.nextSibling) {
				if (child.nodeType !== 1) continue;
				elements += 1;
				if (elements > 6) break;
				const text = String(child.textContent || "");
				if (text.trim() === "") continue;
				length += text.length;
				members.push(child);
			}
			if (elements <= 6 && members.length >= 2 && length <= 160 && typeof getComputedStyle === "function") {
				let shown = 0;
				let hidden = 0;
				for (const member of members) {
					if (typeof member.hasAttribute === "function" && member.hasAttribute("hidden")) continue;
					let display = "";
					try {
						const style = getComputedStyle(member);
						display = style === null || style === undefined ? "" : String(style.display || "");
					} catch (error) {
						display = "";
					}
					if (display === "none") hidden += 1;
					else shown += 1;
				}
				result = hidden > 0 && shown > 0;
			}
			swapGroupCache.set(el, result);
			return result;
		}

		/** 文字节点是否不算消息内容（规则同 collectTextNodes）。cache 是同一次调用里共用的 Map。 */
		function isOutsideContent(node, cache) {
			if (node === null || node === undefined) return true;
			if (closestFrom(node, "[data-qctx]") !== null && !isQuoteCardContent(node)) return true;
			if (node.nodeType === 3 && isNonSelectableGutter(node)) return true;
			if (isInsideClosedDetails(node)) return true;
			for (let cur = node.nodeType === 1 ? node : node.parentElement; cur !== null && cur !== undefined && cur.nodeType === 1; cur = cur.parentElement) {
				if (cache instanceof Map && cache.has(cur)) {
					if (cache.get(cur)) return true;
					continue;
				}
				const out = isNotContentElement(cur);
				if (cache instanceof Map) cache.set(cur, out);
				if (out) return true;
			}
			return false;
		}

		function collectTextNodes(node, into) {
			for (let child = node.firstChild; child !== null; child = child.nextSibling) {
				if (child.nodeType === 3) {
					if (!isNonSelectableGutter(child)) into.push(child);
				} else if (child.nodeType === 1) {
					if (typeof child.hasAttribute === "function" && child.hasAttribute("data-qctx")) {
						// 已发送引用卡片的原文与批注是消息正文，和普通文字一样参与定位；标题、角标、高亮层等插件界面不参与。
						const kind = child.getAttribute("data-qctx");
						if (kind === "quote") collectQuoteCardText(child, into);
						else if (kind === "loose") collectTextNodes(child, into);
						continue;
					}
					if (isNotContentElement(child)) continue;
					const tag = typeof child.tagName === "string" ? child.tagName.toUpperCase() : "";
					// 收起的 <details> 只采集标题（<summary> 始终可见），正文跳过。
					if (tag === "DETAILS" && !(typeof child.hasAttribute === "function" ? child.hasAttribute("open") : Boolean(child.open))) {
						for (let part = child.firstChild; part !== null; part = part.nextSibling) {
							if (part.nodeType === 1 && String(part.tagName || "").toUpperCase() === "SUMMARY") collectTextNodes(part, into);
						}
						continue;
					}
					collectTextNodes(child, into);
				}
			}
			return into;
		}

		/** 折叠空白并保留“折叠后字符 -> 原文字符”的映射，跨段落引用也能找回。 */
		function foldWhitespace(value) {
			const source = String(value);
			let folded = "";
			const map = [];
			let spaced = false;
			for (let index = 0; index < source.length; index += 1) {
				const char = source[index];
				if (/\s/u.test(char)) {
					if (!spaced && folded !== "") {
						folded += " ";
						map.push(index);
						spaced = true;
					}
					continue;
				}
				folded += char;
				map.push(index);
				spaced = false;
			}
			if (folded.endsWith(" ")) {
				folded = folded.slice(0, -1);
				map.pop();
			}
			return { text: folded, map };
		}

		/*
		 * 时间前的日期容差。DSH 给消息标的时间是 24 小时制的“时:分”，当天只写“01:34”，过了当天在前面加上日期，
		 * 跨年再加上年份：中文“11月25日 01:34”“2025年11月25日 01:34”；英日西法德俄葡都是“11/25 01:34”“2025-11-25 01:34”。
		 * 引用经过时间时，精确比对失败后才用容差再找一次：只把“时刻前面有没有日期、日期怎么写”当成一样，其余任何字不同都照样算对不上。
		 * 日期后面必须紧跟“两位数:”——是完整的时刻，或者引用正好结束在时刻中间（“01:3”“01:”）。
		 * 别的看起来像日期的字（“进度 1/2”“3-4 节”）后面没有时刻，不受影响。
		 */
		let dateTolerant = false;
		const DATE_BEFORE_TIME = /(?:\d{4}年)?\d{1,2}月\d{1,2}日(?=\d{2}:(?:\d{2}|\d?$))|(?:\d{4}-)?\d{1,2}-\d{1,2}(?=\d{2}:(?:\d{2}|\d?$))|\d{1,2}\/\d{1,2}(?=\d{2}:(?:\d{2}|\d?$))/gu;

		/** 剥离全部空白并保留“去空白字符 -> 原文字符下标”精确映射，解决跨 </li><li> / </p><p> 块边界无文本换行节点的定位。 */
		function stripAllWhitespaceMap(value) {
			const source = String(value);
			let stripped = "";
			const map = [];
			for (let index = 0; index < source.length; index += 1) {
				const char = source[index];
				if (/\s/u.test(char)) continue;
				stripped += char;
				map.push(index);
			}
			if (dateTolerant && /\d/u.test(stripped)) return dropDatesBeforeTimes(stripped, map);
			return { text: stripped, map: map };
		}

		/** 去掉时刻前面的日期（输入已去掉空白），并保留到原文下标的映射。 */
		function dropDatesBeforeTimes(text, map) {
			let out = "";
			const outMap = [];
			let last = 0;
			DATE_BEFORE_TIME.lastIndex = 0;
			for (let m = DATE_BEFORE_TIME.exec(text); m !== null; m = DATE_BEFORE_TIME.exec(text)) {
				if (m[0] === "") {
					DATE_BEFORE_TIME.lastIndex += 1;
					continue;
				}
				out += text.slice(last, m.index);
				for (let index = last; index < m.index; index += 1) outMap.push(map[index]);
				last = m.index + m[0].length;
			}
			out += text.slice(last);
			for (let index = last; index < text.length; index += 1) outMap.push(map[index]);
			return { text: out, map: outMap };
		}

		/** 引用的文字里有数字，才可能是时间前多了日期导致的对不上。 */
		function mayHaveDateDrift(quote) {
			return typeof quote === "string" && /\d/u.test(quote);
		}

		function commonPrefixLen(left, right) {
			const a = String(left);
			const b = String(right);
			let index = 0;
			while (index < a.length && index < b.length && a[index] === b[index]) index += 1;
			return index;
		}

		function commonSuffixLen(left, right) {
			const a = String(left);
			const b = String(right);
			let index = 0;
			while (index < a.length && index < b.length && a[a.length - 1 - index] === b[b.length - 1 - index]) index += 1;
			return index;
		}

		/* ------------------------------------------------------------------ *
		 * 头尾折叠（搜索结果、命令输出、读取文件的「… 其余 N 行」）
		 *
		 * DSH 收起时只渲染开头和结尾若干行，中间的行直接不在 DOM 里（headTailCap）。
		 * 展开按钮是 FoldToggle：带 aria-expanded 与 aria-label，和行并列放在内容区里。
		 * ------------------------------------------------------------------ */

		const HEAD_TAIL_FOLD_HOSTS = "[data-search], [data-terminal-output], [data-read]";

		/** 行内所有头尾折叠按钮（不认按文件收起的分组头：它没有 aria-label，且单独包在一层 div 里）。 */
		function headTailFoldToggles(row) {
			if (row === null || row === undefined || typeof row.querySelectorAll !== "function") return [];
			let buttons = [];
			try {
				buttons = Array.from(row.querySelectorAll("[aria-expanded]"));
			} catch (error) {
				return [];
			}
			const out = [];
			for (const button of buttons) {
				if (String(button.tagName || "").toUpperCase() !== "BUTTON") continue;
				if (typeof button.hasAttribute !== "function" || !button.hasAttribute("aria-label")) continue;
				if (closestFrom(button, HEAD_TAIL_FOLD_HOSTS) === null) continue;
				if (closestFrom(button, "[data-terminal-banner], [data-qctx]") !== null) continue;
				const parent = button.parentElement;
				if (parent === null || parent === undefined) continue;
				let lineSiblings = 0;
				for (const child of Array.from(parent.childNodes || [])) {
					if (child === button || child.nodeType !== 1) continue;
					if (String(child.tagName || "").toUpperCase() !== "BUTTON") lineSiblings += 1;
				}
				if (lineSiblings < 2) continue;
				out.push(button);
			}
			return out;
		}

		function isFoldToggleCollapsed(button) {
			return button !== null && button !== undefined && typeof button.getAttribute === "function" && button.getAttribute("aria-expanded") === "false";
		}

		/** 记下折叠按钮当时的开合状态；任何一个变了，缓存的高亮就作废重算。 */
		function foldSnapshotOf(toggles) {
			return toggles.map((button) => ({ el: button, expanded: button.getAttribute("aria-expanded") }));
		}

		/** 元素内文字在行拼接文本中的 [start, end)；元素里没有被采集的文字时返回 null。 */
		function textSpanOfElementInScan(scan, el) {
			if (scan === null || el === null || el === undefined || typeof el.contains !== "function") return null;
			let consumed = 0;
			let start = null;
			let end = null;
			for (const node of scan.nodes) {
				const length = node.nodeValue === null ? 0 : node.nodeValue.length;
				if (el.contains(node)) {
					if (start === null) start = consumed;
					end = consumed + length;
				}
				consumed += length;
			}
			return start === null ? null : { start: start, end: end };
		}

		/* ------------------------------------------------------------------ *
		 * 折叠感知的逐节点对齐（跨消息引用经过「… 其余 N 行」、搜索结果按文件收起）
		 *
		 * 把一行的文本节点依次与引用文字（去空白）对齐：
		 * - 对得上就前进；引用在这一行里结束就是 done；走到行尾就是 rowEnd。
		 * - 碰到对不上的「… 其余 N 行」按钮（现在收起、引用时展开）停下：后面的原文被藏起来了。
		 * - 刚对完一个收起的文件头、下一段就对不上：这个文件的匹配行被收起来了。
		 * - 对不上的位置落在展开的折叠内容里：引用时它是收起的，中间那些行当时不在页面上。
		 * 只有能用折叠解释的不一致才接手；其余情况返回 null，交回原有逻辑。
		 * ------------------------------------------------------------------ */

		/** 搜索结果里的文件分组头：带 aria-expanded、没有 aria-label，单独包在一层里。 */
		function searchGroupHeaders(row) {
			if (row === null || row === undefined || typeof row.querySelectorAll !== "function") return [];
			let buttons = [];
			try {
				buttons = Array.from(row.querySelectorAll("[aria-expanded]"));
			} catch (error) {
				return [];
			}
			const out = [];
			for (const button of buttons) {
				if (String(button.tagName || "").toUpperCase() !== "BUTTON") continue;
				if (typeof button.hasAttribute === "function" && button.hasAttribute("aria-label")) continue;
				if (closestFrom(button, "[data-search]") === null || closestFrom(button, "[data-qctx]") !== null) continue;
				const parent = button.parentElement;
				if (parent === null || parent === undefined) continue;
				let elementSiblings = 0;
				for (const child of Array.from(parent.childNodes || [])) {
					if (child !== button && child.nodeType === 1) elementSiblings += 1;
				}
				if (elementSiblings !== 0) continue;
				out.push(button);
			}
			return out;
		}

		/** 行内全部折叠：头尾折叠按钮与文件分组头，带文字区间与（分组的）内容结束位置。 */
		function collectRowFolds(row, scan) {
			const folds = [];
			for (const button of headTailFoldToggles(row)) {
				const span = textSpanOfElementInScan(scan, button);
				if (span === null) continue;
				folds.push({ kind: "headtail", button: button, collapsed: isFoldToggleCollapsed(button), startRaw: span.start, endRaw: span.end, host: closestFrom(button, HEAD_TAIL_FOLD_HOSTS) });
			}
			for (const button of searchGroupHeaders(row)) {
				const span = textSpanOfElementInScan(scan, button);
				if (span === null) continue;
				folds.push({ kind: "group", button: button, collapsed: isFoldToggleCollapsed(button), startRaw: span.start, endRaw: span.end, host: closestFrom(button, "[data-search]") });
			}
			folds.sort((left, right) => left.startRaw - right.startRaw);
			const hostSpans = new Map();
			for (const fold of folds) {
				if (fold.kind !== "group") continue;
				const next = folds.find((other) => other !== fold && other.host === fold.host && other.startRaw >= fold.endRaw);
				if (next !== undefined) {
					fold.contentEndRaw = next.startRaw;
					continue;
				}
				if (!hostSpans.has(fold.host)) hostSpans.set(fold.host, textSpanOfElementInScan(scan, fold.host));
				const hostSpan = hostSpans.get(fold.host);
				fold.contentEndRaw = hostSpan === null ? scan.full.length : hostSpan.end;
			}
			return folds;
		}

		function nodeIndexOf(scan) {
			if (Array.isArray(scan.nodeIndex)) return scan.nodeIndex;
			const index = [];
			let consumed = 0;
			for (const node of scan.nodes) {
				const length = node.nodeValue === null ? 0 : node.nodeValue.length;
				index.push({ node: node, start: consumed, end: consumed + length });
				consumed += length;
			}
			scan.nodeIndex = index;
			return index;
		}

		/** 从 node 文本的 from 处起，吃掉 count 个非空白字符后的原文偏移（相对 node）。 */
		function rawAfterCompact(text, from, count) {
			let eaten = 0;
			let at = from;
			while (at < text.length && eaten < count) {
				if (!/\s/u.test(text[at])) eaten += 1;
				at += 1;
			}
			return at;
		}

		function compactMatchLen(cq, q, compact) {
			let length = 0;
			while (length < compact.length && q + length < cq.length && cq.charCodeAt(q + length) === compact.charCodeAt(length)) length += 1;
			return length;
		}

		/** 从原文偏移 fromRaw、引用位置 q 起逐节点对齐。返回 { type, raw, q, fold? }。 */
		function alignRowWithQuote(scan, folds, cq, q, fromRaw) {
			const index = nodeIndexOf(scan);
			let afterGroup = null;
			let raw = fromRaw;
			for (const entry of index) {
				if (entry.end <= fromRaw) continue;
				const local = Math.max(0, fromRaw - entry.start);
				const text = String(entry.node.nodeValue || "").replace(/\u00a0/gu, " ");
				const compact = stripAllWhitespaceMap(text.slice(local)).text;
				if (compact === "") {
					raw = entry.end;
					continue;
				}
				const owner = folds.find((fold) => typeof fold.button.contains === "function" && fold.button.contains(entry.node)) || null;
				const k = compactMatchLen(cq, q, compact);
				if (owner !== null && owner.kind === "headtail" && k < compact.length && q + k < cq.length) {
					// 收起的「… 其余 N 行」对不上：后面的原文被藏起来了。展开的「收起」对不上：引用时它不在这里，按普通分岔处理。
					if (owner.collapsed) return { type: "toggle", raw: entry.start + local, q: q, fold: owner };
					return { type: "diverge", raw: entry.start + local, q: q, clean: true, afterGroup: afterGroup, atToggle: owner };
				}
				if (k === compact.length) {
					q += k;
					raw = entry.end;
					afterGroup = owner !== null && owner.kind === "group" && owner.collapsed && entry.end >= owner.endRaw ? owner : (owner !== null ? afterGroup : null);
					if (q === cq.length) return { type: "done", raw: raw, q: q };
					continue;
				}
				if (q + k === cq.length) return { type: "done", raw: entry.start + rawAfterCompact(text, local, k), q: cq.length };
				// 文件头之类的按钮文字没被选进来时跳过（复制按钮当时显示“已复制”等）。
				if (k === 0 && owner === null && closestFrom(entry.node, "button") !== null) {
					raw = entry.end;
					continue;
				}
				return { type: "diverge", raw: entry.start + rawAfterCompact(text, local, k), q: q + k, clean: k === 0, afterGroup: afterGroup };
			}
			return { type: "rowEnd", raw: scan.full.length, q: q };
		}

		/** 行内第一个有字的文本节点（从 fromRaw 起，跳过按钮里没被选中的字）的去空白文字及其起点。 */
		function firstCompactAt(scan, fromRaw, toRaw) {
			for (const entry of nodeIndexOf(scan)) {
				if (entry.end <= fromRaw) continue;
				if (toRaw !== undefined && entry.start >= toRaw) break;
				const local = Math.max(0, fromRaw - entry.start);
				const compact = stripAllWhitespaceMap(String(entry.node.nodeValue || "").slice(local)).text;
				if (compact !== "") return { compact: compact, raw: entry.start + local, entry: entry };
			}
			return null;
		}

		/** 一行开头的文字在引用里可能出现很多次（如“1.”“$”），每个候选都要整行对齐一次，所以封顶。 */
		const MAX_ALIGN_CANDIDATES = 8;
		/** 用来在引用里找起点的探针长度：越长误中越少。 */
		const ALIGN_PROBE_LENGTH = 24;

		function occurrencesOf(haystack, needle, from, limit, maxCount) {
			const out = [];
			if (needle === "") return out;
			let at = haystack.indexOf(needle, Math.max(0, from));
			while (at !== -1 && (limit === undefined || at <= limit)) {
				out.push(at);
				if (maxCount !== undefined && out.length >= maxCount) break;
				at = haystack.indexOf(needle, at + 1);
			}
			return out;
		}

		/**
		 * 从 fromRaw 起拼出探针：第一个有字的节点开始，跨节点凑够 ALIGN_PROBE_LENGTH 个非空白字符，
		 * 但不跨进另一个按钮（按钮文字可能和选区当时不一样，如“复制/已复制”）。
		 */
		function leadProbeAt(scan, fromRaw) {
			const lead = firstCompactAt(scan, fromRaw);
			if (lead === null) return null;
			const owner = closestFrom(lead.entry.node, "button");
			let probe = lead.compact;
			if (probe.length < ALIGN_PROBE_LENGTH) {
				for (const entry of nodeIndexOf(scan)) {
					if (entry.start <= lead.entry.start) continue;
					if (closestFrom(entry.node, "button") !== owner) break;
					probe += stripAllWhitespaceMap(String(entry.node.nodeValue || "")).text;
					if (probe.length >= ALIGN_PROBE_LENGTH) break;
				}
			}
			return { raw: lead.raw, probe: probe.slice(0, ALIGN_PROBE_LENGTH) };
		}

		/**
		 * 折叠之后的可见部分：从 resumeRaw 起在引用的 q 之后找回去。
		 * role 为 single/last 时引用要在这一行结束；first/middle 时要一路对到行尾。
		 */
		function resumeAfterFold(scan, folds, cq, q, resumeRaw, role, maxGap) {
			const lead = leadProbeAt(scan, resumeRaw);
			if (lead === null) return role === "first" || role === "middle" ? { raw: scan.full.length, endRaw: scan.full.length, q: q } : null;
			const limit = maxGap === undefined ? undefined : q + maxGap;
			const wantDone = role === "single" || role === "last";
			for (const p of occurrencesOf(cq, lead.probe, q, limit, MAX_ALIGN_CANDIDATES)) {
				const result = alignRowWithQuote(scan, folds, cq, p, lead.raw);
				if (wantDone && result.type === "done") return { raw: lead.raw, endRaw: result.raw, q: result.q };
				if (!wantDone && result.type === "rowEnd") return { raw: lead.raw, endRaw: result.raw, q: result.q };
			}
			// 引用在这里结束、而且结束得比探针还早（例如只选到折叠后的第一行 “## 许可证”，探针却连着后面几行）：
			// 找引用里最长的一段结尾，它恰好是这里可见文字的开头。
			if (wantDone) {
				const p = quoteTailOpeningAt(scan, lead.raw, cq, q, limit);
				if (p !== -1) {
					const result = alignRowWithQuote(scan, folds, cq, p, lead.raw);
					if (result.type === "done") return { raw: lead.raw, endRaw: result.raw, q: result.q };
				}
			}
			return null;
		}

		/**
		 * 引用（去空白）里从 minQ 起、最靠前的位置 p，使 cq.slice(p) 正好是 fromRaw 处可见文字的开头。
		 * 用于“引用在这一段里结束”：结尾那部分就是可见文字的前缀。找不到返回 -1。
		 */
		function quoteTailOpeningAt(scan, fromRaw, cq, minQ, maxQ) {
			const need = cq.length - Math.max(0, minQ);
			if (need <= 0) return -1;
			let visible = "";
			for (const entry of nodeIndexOf(scan)) {
				if (entry.end <= fromRaw) continue;
				const local = Math.max(0, fromRaw - entry.start);
				visible += stripAllWhitespaceMap(String(entry.node.nodeValue || "").slice(local).replace(/\u00a0/gu, " ")).text;
				if (visible.length >= need) break;
			}
			if (visible === "") return -1;
			const first = visible.charAt(0);
			const upper = maxQ === undefined ? cq.length - 1 : Math.min(cq.length - 1, maxQ);
			for (let p = cq.indexOf(first, Math.max(minQ, cq.length - visible.length)); p !== -1 && p <= upper; p = cq.indexOf(first, p + 1)) {
				if (visible.startsWith(cq.slice(p))) return p;
			}
			return -1;
		}

		function consistentFor(role, result) {
			return (role === "single" || role === "last") ? result.type === "done" : result.type === "rowEnd";
		}

		/**
		 * 一行（或单条引用）的折叠感知分段。
		 * role: single（单条，起点已知）/ first（跨条首行，起点已知）/ middle / last（跨条中间行、尾行，起点在引用里找）。
		 * 返回 { pieces: [[rawFrom, rawTo]], hiddenBy, flip } ；状态一致或无法用折叠解释时返回 null。
		 */
		function foldAwareRowPieces(row, quote, role, startRaw, anchor, rowScanMemo) {
			const scan = getRowScan(row, rowScanMemo);
			const folds = collectRowFolds(row, scan);
			if (folds.length === 0) return null;
			const cq = stripAllWhitespaceMap(String(quote === null || quote === undefined ? "" : quote).replace(/\u00a0/gu, " ")).text;
			if (cq === "") return null;
			const full = scan.full;

			// 起点：single/first 用记下的偏移；middle/last 在引用里找本行开头。
			const starts = [];
			if (role === "single" || role === "first") {
				if (Number.isSafeInteger(startRaw) && startRaw >= 0 && startRaw <= full.length) starts.push({ raw: startRaw, q: 0 });
			} else {
				const lead = leadProbeAt(scan, 0);
				if (lead === null) return null;
				for (const p of occurrencesOf(cq, lead.probe, 0, undefined, MAX_ALIGN_CANDIDATES)) starts.push({ raw: lead.raw, q: p });
				// 尾行里被选中的部分比探针还短：引用的结尾就是本行开头。
				if (starts.length === 0 && role === "last") {
					const p = quoteTailOpeningAt(scan, lead.raw, cq, 0);
					if (p !== -1) starts.push({ raw: lead.raw, q: p });
				}
			}

			const explain = (from, result) => {
				// a. 「… 其余 N 行」现在收起、引用时展开：头段到按钮前，后面接着找尾段。
				if (result.type === "toggle" && result.fold.collapsed) {
					const fold = result.fold;
					const pieces = from.raw < fold.startRaw ? [[from.raw, fold.startRaw]] : [];
					const tail = resumeAfterFold(scan, folds, cq, result.q, fold.endRaw, role);
					if (tail !== null) pieces.push([tail.raw, tail.endRaw]);
					else if (role === "first" || role === "middle") return null;
					return { pieces: pieces, hiddenBy: fold.button, flip: [fold.button] };
				}
				if (result.type !== "diverge") return null;
				// b. 刚对完一个收起的文件头就对不上：这个文件的匹配行被收起来了。
				if (result.clean && result.afterGroup !== null) {
					const fold = result.afterGroup;
					const pieces = from.raw < result.raw ? [[from.raw, result.raw]] : [];
					const tail = resumeAfterFold(scan, folds, cq, result.q, result.raw, role);
					if (tail !== null) pieces.push([tail.raw, tail.endRaw]);
					else if (role === "first" || role === "middle") return null;
					return { pieces: pieces, hiddenBy: fold.button, flip: [fold.button] };
				}
				// c. 对不上的位置落在展开的折叠内容里：引用时它是收起的。
				for (const fold of folds) {
					if (fold.collapsed) continue;
					if (fold.kind === "headtail") {
						if (!(result.raw < fold.startRaw) || fold.host === null) continue;
						const hostSpan = textSpanOfElementInScan(scan, fold.host);
						if (hostSpan === null || result.raw < hostSpan.start) continue;
						// 引用里夹着当时的按钮文字（可能还有补回的文件头），之后接上现在按钮前的尾部几行。
						for (const entry of nodeIndexOf(scan)) {
							if (entry.start <= result.raw) continue;
							if (entry.start >= fold.startRaw) break;
							const compact = stripAllWhitespaceMap(String(entry.node.nodeValue || "")).text;
							if (compact === "") continue;
							const probe = compact.slice(0, Math.min(24, compact.length));
							for (const p of occurrencesOf(cq, probe, result.q, result.q + 240, MAX_ALIGN_CANDIDATES)) {
								if (p === result.q) continue;
								const tail = alignRowWithQuote(scan, folds, cq, p, entry.start);
								const pieces = [[from.raw, result.raw]];
								if ((role === "single" || role === "last") && tail.type === "done" && tail.raw <= fold.startRaw) {
									pieces.push([entry.start, tail.raw]);
									return { pieces: pieces, hiddenBy: null, flip: [fold.button] };
								}
								if ((role === "first" || role === "middle") && tail.type === "diverge" && tail.atToggle === fold) {
									pieces.push([entry.start, fold.startRaw]);
									const after = alignRowWithQuote(scan, folds, cq, tail.q, fold.endRaw);
									if (after.type === "rowEnd") {
										if (after.raw > fold.endRaw) pieces.push([fold.endRaw, after.raw]);
										return { pieces: pieces, hiddenBy: null, flip: [fold.button] };
									}
								}
							}
						}
						continue;
					}
					// 文件分组现在展开、引用时收起：文件头之后直接接下一个文件头（或折叠按钮、卡片末尾）。
					if (!result.clean || result.raw < fold.endRaw || result.raw >= fold.contentEndRaw) continue;
					const pieces = [[from.raw, result.raw]];
					const tail = resumeAfterFold(scan, folds, cq, result.q, fold.contentEndRaw, role, 4);
					if (tail !== null) pieces.push([tail.raw, tail.endRaw]);
					else if (role === "first" || role === "middle") continue;
					else if (result.q < cq.length) continue;
					return { pieces: pieces, hiddenBy: null, flip: [fold.button] };
				}
				return null;
			};

			for (const from of starts) {
				const result = alignRowWithQuote(scan, folds, cq, from.q, from.raw);
				if (consistentFor(role, result)) return null;
				const explained = explain(from, result);
				if (explained !== null) return explained;
			}

			// d. 起点本身被藏起来（single/first）：起点之前有收起的折叠，引用的可见部分只在它后面。
			if (role === "single" || role === "first") {
				const candidates = folds
					.filter((fold) => fold.collapsed && (fold.kind === "headtail" ? fold.startRaw : fold.endRaw) <= startRaw)
					.sort((left, right) => right.startRaw - left.startRaw);
				for (const fold of candidates) {
					// 可见部分前面至少还有一个被藏起来的字，所以从引用第 1 个字之后开始找。
					const tail = resumeAfterFold(scan, folds, cq, 1, fold.endRaw, role);
					if (tail !== null) return { pieces: [[tail.raw, tail.endRaw]], hiddenBy: fold.button, flip: [fold.button] };
					if (role === "single") {
						// 原文整段藏在折叠里：不画正文，只把角标挂到折叠按钮上。
						return { pieces: [], hiddenBy: fold.button, flip: [fold.button], others: candidates.filter((other) => other !== fold).map((other) => other.button) };
					}
				}
				// 起点只是挪了位置（前面有折叠状态变化）：在可见文字里找引用开头，前文也要完整对上才算。
				if (role === "first") {
					const probe = cq.slice(0, Math.min(16, cq.length));
					const compactRow = scan.compact || (scan.compact = stripAllWhitespaceMap(full));
					// 从这里一直对到行尾的只能有一处；不止一处就分不清，不按前文去猜。
					const found = [];
					for (const c of occurrencesOf(compactRow.text, probe, 0, undefined, MAX_ALIGN_CANDIDATES)) {
						const raw = compactRow.map[c];
						if (raw === startRaw) continue;
						const result = alignRowWithQuote(scan, folds, cq, 0, raw);
						if (result.type === "rowEnd") found.push({ pieces: [[raw, result.raw]], hiddenBy: null, flip: [] });
					}
					if (found.length === 1) return found[0];
					if (found.length > 1) locateAmbiguous = true;
				}
			}
			return null;
		}

		/** 把折叠感知分段转成 [{ row, range }]，并带上角标、跳回切换与缓存快照。 */
		function segmentsFromFoldPieces(row, result, rowScanMemo) {
			const out = [];
			for (const piece of result.pieces) {
				if (piece[1] <= piece[0]) continue;
				const range = rangeFromRowSlice(row, piece[0], piece[1], rowScanMemo);
				if (range !== null) out.push({ row: row, range: range, wasClosed: false });
			}
			return out;
		}

		function foldButtonsOf(row) {
			return headTailFoldToggles(row).concat(searchGroupHeaders(row));
		}

		/* ------------------------------------------------------------------ *
		 * 分层编号：引用开头（或结尾）在消息里“第几块 › 第几块 › … › 块内第几个字”。
		 *
		 * 每一层只数和它同级的块，一个折叠在它那一层永远只算一块：折叠的标题总在页面上，
		 * 折叠里面的字只在它自己那一层里数。所以折叠开合、思考摘要变化、后面流式输出，都不影响别的块的编号。
		 * 走到包含引用开头的最里面那一块（段落、标题、代码块、按钮、表格格子……）为止，再记块内的偏移。
		 *
		 * 「… 其余 N 行」收起时去掉的是中间几行：这一层开头的行从前数、结尾的行从后数，两种状态下都指同一行。
		 * 按文件收起的搜索分组：每个文件头算一块，文件下的行从它前面最近的文件头往后数。
		 * ------------------------------------------------------------------ */

		/** 块内的字不再往下分层的元素：段落、标题、代码块、表格格子、折叠标题、按钮、链接与行内格式。 */
		const PATH_LEAF_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "CODE", "TD", "TH", "SUMMARY", "BUTTON", "A", "STRONG", "EM", "DEL", "LABEL"]);

		function isPathLeaf(el) {
			const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
			if (PATH_LEAF_TAGS.has(tag)) return true;
			// 直接含有文字的元素（行内格式在它里面）也不再往下分。
			for (let child = el.firstChild; child !== null && child !== undefined; child = child.nextSibling) {
				if (child.nodeType === 3 && /\S/u.test(String(child.nodeValue || ""))) return true;
			}
			return false;
		}

		/**
		 * 一层里算一块的元素：里面有字，而且不是插件自己的界面、不是给读屏软件看的隐藏字（运行中的“运行中”会来来去去）。
		 * 被 hidden 藏起来的块照样算：它的位置不会因为显隐而变。
		 */
		function isCountedBlock(el) {
			if (el === null || el === undefined || el.nodeType !== 1) return false;
			if (!/\S/u.test(String(el.textContent || ""))) return false;
			if (isPluginChrome(el)) return false;
			const cls = typeof el.className === "string" ? el.className : "";
			if (cls !== "" && (cls.indexOf("visuallyHidden") !== -1 || cls.indexOf("sr-only") !== -1)) return false;
			return !isHiddenAnnouncement(el);
		}

		/** 一层里的块，以及这一层的「其余 N 行」按钮和文件分组头。 */
		function pathLevelOf(container, folds) {
			const blocks = [];
			let toggle = null;
			const groups = [];
			for (let child = container.firstChild; child !== null && child !== undefined; child = child.nextSibling) {
				if (!isCountedBlock(child)) continue;
				if (folds.toggles.has(child)) {
					if (toggle === null) toggle = child;
					continue;
				}
				if (folds.groupWrappers.has(child)) groups.push(blocks.length);
				blocks.push(child);
			}
			return { blocks: blocks, toggle: toggle, groups: groups };
		}

		function pathFoldsOf(row) {
			const groupWrappers = new Map();
			for (const button of searchGroupHeaders(row)) {
				if (button.parentElement !== null && button.parentElement !== undefined) groupWrappers.set(button.parentElement, button);
			}
			return { toggles: new Set(headTailFoldToggles(row)), groupWrappers: groupWrappers };
		}

		/** child 在 container 这一层的编号。 */
		function pathSegmentOf(container, child, folds) {
			const level = pathLevelOf(container, folds);
			const i = level.blocks.indexOf(child);
			if (i === -1) return null;
			const seg = { i: i };
			if (level.toggle !== null) {
				seg.e = level.blocks.length - 1 - i;
				if (!isFoldToggleCollapsed(level.toggle)) seg.side = "x";
				else seg.side = Array.prototype.indexOf.call(container.childNodes, child) < Array.prototype.indexOf.call(container.childNodes, level.toggle) ? "a" : "b";
			}
			if (level.groups.length > 0) {
				let k = -1;
				for (let index = 0; index < level.groups.length; index += 1) if (level.groups[index] <= i) k = index;
				seg.g = k + 1;
				seg.j = k === -1 ? i : i - level.groups[k];
			}
			return seg;
		}

		/**
		 * 按编号在 container 这一层里找回那一块：{ el } 找到；{ hidden: 按钮 } 被这个折叠藏起来了；null 结构对不上。
		 */
		function resolvePathSegment(container, seg, folds) {
			const level = pathLevelOf(container, folds);
			const blocks = level.blocks;
			const at = (index) => (index >= 0 && index < blocks.length ? { el: blocks[index] } : null);
			if (seg.side !== undefined && level.toggle !== null) {
				const recordedCollapsed = seg.side !== "x";
				const collapsed = isFoldToggleCollapsed(level.toggle);
				if (collapsed !== recordedCollapsed) {
					if (!recordedCollapsed) {
						// 引用时展开、现在收起：开头几行从前数，结尾几行从后数，中间的被按钮藏起来了。
						const togglePos = Array.prototype.indexOf.call(container.childNodes, level.toggle);
						let head = 0;
						for (const block of blocks) if (Array.prototype.indexOf.call(container.childNodes, block) < togglePos) head += 1;
						const tail = blocks.length - head;
						if (seg.i < head) return at(seg.i);
						if (seg.e < tail) return at(blocks.length - 1 - seg.e);
						return { hidden: level.toggle };
					}
					// 引用时收起、现在展开：当时在按钮前的从前数，在按钮后的从后数。
					return seg.side === "a" ? at(seg.i) : at(blocks.length - 1 - seg.e);
				}
			}
			if (seg.g !== undefined && level.groups.length > 0) {
				const k = seg.g - 1;
				if (k >= level.groups.length) return null;
				const base = k === -1 ? 0 : level.groups[k];
				const limit = k + 1 < level.groups.length ? level.groups[k + 1] : blocks.length;
				const index = base + seg.j;
				if (index < limit) return at(index);
				// 这个文件分组现在收起，下面的行不在页面上。
				if (k >= 0) {
					const button = folds.groupWrappers.get(blocks[base]);
					if (button !== undefined && isFoldToggleCollapsed(button)) return { hidden: button };
				}
				return null;
			}
			return at(seg.i);
		}

		/**
		 * 记下 rowOffset 处那个字的分层编号。forEnd 为真时记的是结尾：取结尾前一个字所在的块，块内偏移是结尾的位置。
		 * nodes 是 collectTextNodes(row) 的结果，rowOffset 按它们拼起来的文字算。
		 */
		function blockPathAt(row, nodes, rowOffset, forEnd) {
			if (row === null || row === undefined || !Array.isArray(nodes) || !Number.isSafeInteger(rowOffset)) return null;
			const charAt = forEnd ? rowOffset - 1 : rowOffset;
			if (charAt < 0) return null;
			let consumed = 0;
			let target = null;
			for (const node of nodes) {
				const length = node.nodeValue === null ? 0 : node.nodeValue.length;
				if (charAt < consumed + length) {
					target = node;
					break;
				}
				consumed += length;
			}
			if (target === null) return null;
			const chain = [];
			let cur = target.parentElement;
			while (cur !== null && cur !== undefined && cur !== row) {
				chain.unshift(cur);
				cur = cur.parentElement;
			}
			if (cur !== row) return null;
			const folds = pathFoldsOf(row);
			const segs = [];
			let container = row;
			let leaf = row;
			if (!isPathLeaf(row)) {
				for (const el of chain) {
					const seg = pathSegmentOf(container, el, folds);
					if (seg === null) return null;
					segs.push(seg);
					container = el;
					leaf = el;
					if (isPathLeaf(el)) break;
				}
			}
			const span = textSpanOfElementInScan({ nodes: nodes }, leaf);
			if (span === null) return null;
			const off = rowOffset - span.start;
			if (off < 0 || off > span.end - span.start) return null;
			return { segs: segs, off: off };
		}

		/**
		 * 按分层编号在 row 里找回位置：{ start } 行内偏移；{ hidden: 按钮 } 被「其余 N 行」或文件分组藏起来了；null 找不回来
		 * （中间哪一层的结构变了，或者那一块在收起的折叠里、现在不在页面上）。
		 */
		function resolveBlockPath(row, path, rowScanMemo) {
			if (row === null || row === undefined || path === null || path === undefined || !Array.isArray(path.segs)) return null;
			const folds = pathFoldsOf(row);
			let el = row;
			for (const seg of path.segs) {
				const found = resolvePathSegment(el, seg, folds);
				if (found === null) return null;
				if (found.hidden !== undefined) return { hidden: found.hidden };
				el = found.el;
			}
			const scan = getRowScan(row, rowScanMemo);
			const span = textSpanOfElementInScan(scan, el);
			if (span === null) return null;
			if (path.off > span.end - span.start) return null;
			return { start: span.start + path.off };
		}

		/** 分层编号写进定位行的样子：段之间用“.”，每段是“第几块”加上可选的「其余 N 行」（h从后数+状态）和文件分组（g分组_组内第几行），最后“:块内偏移”。 */
		function encodePath(path) {
			if (path === null || path === undefined || !Array.isArray(path.segs) || !Number.isSafeInteger(path.off)) return "";
			const segs = path.segs.map((seg) => String(seg.i)
				+ (seg.side !== undefined ? "h" + String(seg.e) + seg.side : "")
				+ (seg.g !== undefined ? "g" + String(seg.g) + "_" + String(seg.j) : ""));
			return segs.join(".") + ":" + String(path.off);
		}

		function decodePath(value) {
			if (typeof value !== "string") return null;
			const colon = value.lastIndexOf(":");
			if (colon === -1) return null;
			const off = Number(value.slice(colon + 1));
			if (!Number.isSafeInteger(off) || off < 0) return null;
			const body = value.slice(0, colon);
			const segs = [];
			if (body !== "") {
				for (const part of body.split(".")) {
					const m = /^(\d+)(?:h(\d+)([xab]))?(?:g(\d+)_(\d+))?$/u.exec(part);
					if (m === null) return null;
					const seg = { i: Number(m[1]) };
					if (m[2] !== undefined) {
						seg.e = Number(m[2]);
						seg.side = m[3];
					}
					if (m[4] !== undefined) {
						seg.g = Number(m[4]);
						seg.j = Number(m[5]);
					}
					segs.push(seg);
				}
			}
			return { segs: segs, off: off };
		}

		function rangeForQuote(row, quote, ordinalOrAnchor, rowScanMemo) {
			const target = String(quote === null || quote === undefined ? "" : quote).replace(/\u00a0/gu, " ");
			if (target === "" || row === null) return null;
			const anchorObj = ordinalOrAnchor !== null && typeof ordinalOrAnchor === "object" ? ordinalOrAnchor : null;
			// 关键防误命中 + 防止缓存死锁（前置短路，省去收起态下的无谓文本扫描）：
			// 当引用自折叠展开体（inBody !== false 或未显式声明在头部），而该折叠行当前处于收起关闭态时，
			// 展开体已被 React 卸载，此时绝不能把匹配回退绑到折叠头（如文件名摘要或首行思考预览）上，否则缓存一旦绑死在永久存活的折叠头上，再展开时永远不会重绑回展开体！
			if (isRowDisclosureClosed(row)) {
				const explicitInHeader = anchorObj !== null && anchorObj.inBody === false;
				const isProcessGroup = row.hasAttribute && (row.hasAttribute("data-step-process") || row.hasAttribute("data-chat-group-key"));
				// ChatGroupSeat 收起时仍保留可见的过程标题；只允许在组外框上
				// 尝试扫描该标题，隐藏的过程体仍会被 collectTextNodes 跳过。
				if (!explicitInHeader && !isProcessGroup) {
					return null;
				}
			}
			const ordinal = anchorObj !== null ? (Number(anchorObj.ordinal) || 1) : (Number(ordinalOrAnchor) || 1);
			const savedStart = anchorObj !== null && Number.isSafeInteger(anchorObj.start) && anchorObj.start >= 0 ? anchorObj.start : null;
			let scan = rowScanMemo instanceof Map ? rowScanMemo.get(row) : undefined;
			if (scan === undefined) {
				const nodes = collectTextNodes(row, []);
				let rawFull = "";
				for (const node of nodes) rawFull += node.nodeValue === null ? "" : node.nodeValue;
				scan = { nodes: nodes, full: rawFull.replace(/\u00a0/gu, " "), folded: null, compact: null };
				if (rowScanMemo instanceof Map) rowScanMemo.set(row, scan);
			}
			const nodes = scan.nodes;
			const full = scan.full;
			const spans = [];
			/** 子序列匹配时被跳过的行号字符，换算成「文本节点 + 节点内区间」后精确排除。 */
			let skippedSpans = null;
			/** 收起态折叠头只画标题部分：这类分段本来就和原偏移/后文对不上，不走严格校验。 */
			let headerPartial = false;
			// 2) 判断该行是否是折叠态的“跳过展开体”情形：
			if (isRowDisclosureClosed(row) && anchorObj !== null && anchorObj.inBody === false && full !== "") {
				const trimmedHeader = full.trim();
				if (trimmedHeader !== "" && target.length > trimmedHeader.length) {
					const compactHeader = stripAllWhitespaceMap(full);
					const compactTarget = stripAllWhitespaceMap(target);
					const startInHeader = savedStart !== null && savedStart < full.length ? savedStart : 0;
					const compactFromStart = startInHeader > 0 ? stripAllWhitespaceMap(full.slice(startInHeader)) : compactHeader;
					const matchFromStart = commonPrefixLen(compactFromStart.text, compactTarget.text);
					const prefixLen = commonPrefixLen(compactHeader.text, compactTarget.text);
					if (compactFromStart.text !== "" && matchFromStart === compactFromStart.text.length) {
						spans.push({ start: startInHeader, end: full.length });
					} else if (compactHeader.text !== "" && prefixLen === compactHeader.text.length) {
						spans.push({ start: 0, end: full.length });
					} else if (compactFromStart.text !== "" && matchFromStart >= Math.min(4, compactFromStart.text.length)) {
						// 兼容折叠后标题多出/少掉少量尾部徽章（如 “6KB +26 -3” 悬停/收起排版差异）的场景
						spans.push({ start: startInHeader, end: full.length });
					}
					if (spans.length > 0) headerPartial = true;
				}
			}
			if (spans.length === 0) {
				let at = full.indexOf(target);
				while (at !== -1) {
					spans.push({ start: at, end: at + target.length });
					at = full.indexOf(target, at + 1);
				}
			}
			if (spans.length === 0) {
				const foldedFull = scan.folded || (scan.folded = foldWhitespace(full));
				const foldedTarget = foldWhitespace(target);
				if (foldedTarget.text === "") return null;
				let foldedAt = foldedFull.text.indexOf(foldedTarget.text);
				while (foldedAt !== -1) {
					const start = foldedFull.map[foldedAt];
					const after = foldedAt + foldedTarget.text.length;
					const end = after < foldedFull.map.length ? foldedFull.map[after] : full.length;
					spans.push({ start: start, end: end });
					foldedAt = foldedFull.text.indexOf(foldedTarget.text, foldedAt + 1);
				}
			}
			if (spans.length === 0) {
				const compactFull = scan.compact || (scan.compact = stripAllWhitespaceMap(full));
				const compactTarget = stripAllWhitespaceMap(target);
				if (compactTarget.text === "") return null;
				let compactAt = compactFull.text.indexOf(compactTarget.text);
				while (compactAt !== -1) {
					const start = compactFull.map[compactAt];
					const lastCharIdx = compactAt + compactTarget.text.length - 1;
					const end = lastCharIdx < compactFull.map.length ? compactFull.map[lastCharIdx] + 1 : full.length;
					spans.push({ start: start, end: end });
					compactAt = compactFull.text.indexOf(compactTarget.text, compactAt + 1);
				}
				// 代码块行号栏等不可选中文字会夹在正文之间（如 4160、4161），
				// 选区文本里没有这些数字，于是整段文字在 DOM 里从来不是连续字符串。
				// 这里退一步：在去空白文本里按子序列匹配，只允许跳过数字。
				if (spans.length === 0) {
					const gap = subsequenceSpanIgnoringDigits(compactFull.text, compactTarget.text);
					if (gap !== null) {
						const start = compactFull.map[gap.start];
						const lastCharIdx = gap.end - 1;
						const end = lastCharIdx >= 0 && lastCharIdx < compactFull.map.length ? compactFull.map[lastCharIdx] + 1 : full.length;
						spans.push({ start: start, end: end });
						skippedSpans = gap.skips;
					}
				}
			}
			if (spans.length === 0) return null;
			let span = null;
			// 前后文不参与定位：16 个字的前后文加上引用本身，在代码、日志、表格里几十个字完全相同并不少见，不能当成“就是这一处”的证据；
			// 前后文变了（时间、状态标签、展开的内容）也不影响定位。能用的证据只有原偏移和“当时是第几处、一共几处”。
			const recordedTotal = anchorObj !== null && Number.isSafeInteger(anchorObj.total) && anchorObj.total > 0 ? anchorObj.total : null;
			const recordedOrdinal = anchorObj !== null && Number.isSafeInteger(anchorObj.ordinal) && anchorObj.ordinal > 0 ? anchorObj.ordinal : null;
			// 有分层编号的坐标：编号找回的位置（pathStart）是最强的证据；编号找不回来（pathLost）时只认“只出现一次”。
			// 下面的 2、3 只给没有编号的坐标用（编号算不出来时，比如选区端点不在任何块里）。
			const pathStart = anchorObj !== null && anchorObj.pathStart === true;
			const hasPath = pathStart || (anchorObj !== null && anchorObj.pathLost === true);
			// 0. 按分层编号找回的位置正好是这段文字：就是它。前后、别的块怎么变都不影响。
			if (pathStart && savedStart !== null) {
				const hit = spans.find((candidate) => candidate.start === savedStart);
				if (hit !== undefined) span = hit;
			}
			// 1. 只出现一次，引用时也只出现一次：就是它。现在比当时少（有一处被折叠藏起来或没了），剩下那处不一定是原来那处。
			if (span === null && spans.length === 1 && (recordedTotal === null || recordedTotal === 1)) span = spans[0];
			// 2. 原偏移处正好是这段文字，而且它前面同样文字的个数和当时一样（正好是当时的第几处）：就是它。
			//    行里别的文字变了、正好把另一处同样的文字推到原偏移上时，它前面的个数就对不上了。
			if (span === null && !hasPath && savedStart !== null && recordedOrdinal !== null) {
				const index = spans.findIndex((candidate) => candidate.start === savedStart);
				if (index !== -1 && index + 1 === recordedOrdinal) span = spans[index];
			}
			// 3. 折叠收起藏掉了中间一段（同样的文字比当时少，原文跟着往前挪了）：藏起来的是折叠里连续的一段，
			//    折叠后面的字从末尾数的先后不变。原文在一个收起的折叠后面、从末尾数正好是当时那一处，就是它。
			if (span === null && !hasPath && savedStart !== null && recordedTotal !== null && recordedOrdinal !== null && spans.length < recordedTotal) {
				const fromEnd = recordedTotal - recordedOrdinal;
				const candidate = fromEnd < spans.length ? spans[spans.length - 1 - fromEnd] : null;
				if (candidate !== null && candidate.start < savedStart) {
					const firstAfter = spans.length - 1 - fromEnd;
					const fold = collectRowFolds(row, scan).find((item) => item.collapsed && item.endRaw <= candidate.start);
					// 折叠前面的同样文字一个都没少（少掉的都在折叠里），才能从末尾数。
					const beforeFold = fold === undefined ? -1 : spans.filter((item) => item.end <= fold.startRaw).length;
					if (fold !== undefined && firstAfter >= beforeFold && beforeFold >= 0) span = candidate;
				}
			}
			// 4. 都不是：同样的文字有好几处、原偏移又对不上，分不清是哪一处——不按“第几次出现”、不按远近、不按前后文去猜，提示无法定位。
			if (span === null && !headerPartial) {
				if (spans.length > 1) locateAmbiguous = true;
				return null;
			}
			// 5. 收起的折叠头只画标题那部分（上面已按原偏移切好）。
			if (span === null) span = spans[0];
			let consumed = 0;
			let startNode = null;
			let startOffset = 0;
			let endNode = null;
			let endOffset = 0;
			for (const node of nodes) {
				const length = node.nodeValue === null ? 0 : node.nodeValue.length;
				if (startNode === null && span.start < consumed + length) {
					startNode = node;
					startOffset = span.start - consumed;
				}
				if (startNode !== null && span.end <= consumed + length) {
					endNode = node;
					endOffset = span.end - consumed;
					break;
				}
				consumed += length;
			}
			if (startNode === null || endNode === null) return null;
			const range = document.createRange();
			range.setStart(startNode, startOffset);
			range.setEnd(endNode, endOffset);
			if (Array.isArray(skippedSpans) && skippedSpans.length > 0) {
				range.__qctxExclude = nodeRangesForOffsets(nodes, skippedSpans, scan.compact || stripAllWhitespaceMap(full));
			}
			return range;
		}

		/**
		 * 去掉被另一块更大矩形基本覆盖的内层小矩形。
		 * 浏览器对跨行内元素（如 code、strong）的 Range 会同时给出外层内联盒矩形和内部文字矩形，
		 * 两者都画出来就会在同一条引用内部叠出更深的色块；这里只保留外层，去掉内层。
		 */
		function dropCoveredRects(rects) {
			if (!Array.isArray(rects) || rects.length <= 1) return rects;
			const kept = [];
			for (let index = 0; index < rects.length; index += 1) {
				const rect = rects[index];
				if (rect === null || rect === undefined) continue;
				const area = Math.max(0, rect.width) * Math.max(0, rect.height);
				if (area <= 0) continue;
				let covered = false;
				for (let other = 0; other < rects.length; other += 1) {
					if (other === index) continue;
					const host = rects[other];
					if (host === null || host === undefined) continue;
					const hostArea = Math.max(0, host.width) * Math.max(0, host.height);
					if (hostArea < area - 0.5) continue;
					// 覆盖者过大时放弃合并，避免把整块容器当成“外层高亮”而丢掉真实文字范围。
					if (hostArea > area * 12) continue;
					// 只在同一行内去重：跨多行的块级盒高度明显更大，不能吞掉各行文字矩形。
					if (Math.max(0, host.height) > Math.max(rect.height, 1) * 1.8) continue;
					const overlapWidth = Math.min(rect.right, host.right) - Math.max(rect.left, host.left);
					if (overlapWidth <= 0.5) continue;
					const overlapHeight = Math.min(rect.bottom, host.bottom) - Math.max(rect.top, host.top);
					if (overlapHeight <= 0.5) continue;
					if (overlapWidth * overlapHeight < area * 0.8) continue;
					// 面积完全相同（同一块矩形出现两次）时只保留第一个，避免互相删除。
					if (Math.abs(hostArea - area) <= 0.5 && other > index) continue;
					covered = true;
					break;
				}
				if (!covered) kept.push(rect);
			}
			return kept.length === 0 ? rects.slice(0, 1) : kept;
		}

		/** 从一组矩形里减去已经画过的区域，保证同一条引用不会在自己身上叠加出更深的色块。 */
		function subtractRectsAgainst(rects, holes) {
			if (!Array.isArray(rects) || rects.length === 0) return [];
			if (!Array.isArray(holes) || holes.length === 0) return rects;
			let queue = rects.slice();
			for (const hole of holes) {
				if (queue.length === 0) break;
				const next = [];
				for (const rect of queue) {
					const left = Math.max(rect.left, hole.left);
					const right = Math.min(rect.right, hole.right);
					const top = Math.max(rect.top, hole.top);
					const bottom = Math.min(rect.bottom, hole.bottom);
					if (right - left <= 0.5 || bottom - top <= 0.5) {
						next.push(rect);
						continue;
					}
					if (top > rect.top + 0.5) next.push({ left: rect.left, top: rect.top, right: rect.right, bottom: top });
					if (bottom < rect.bottom - 0.5) next.push({ left: rect.left, top: bottom, right: rect.right, bottom: rect.bottom });
					if (left > rect.left + 0.5) next.push({ left: rect.left, top: top, right: left, bottom: bottom });
					if (right < rect.right - 0.5) next.push({ left: right, top: top, right: rect.right, bottom: bottom });
				}
				queue = next;
			}
			return queue
				.filter((rect) => rect.right - rect.left > 0.5 && rect.bottom - rect.top > 0.5)
				.map((rect) => ({
					left: rect.left,
					top: rect.top,
					right: rect.right,
					bottom: rect.bottom,
					width: rect.right - rect.left,
					height: rect.bottom - rect.top,
				}));
		}

		/**
		 * 把同一视觉行内的矩形合并成一块。
		 * Range.getClientRects() 在跨行内元素、以及包含多个文字片段时会给出多块互相重叠的矩形
		 * （外层内联盒、行片段、重复矩形），逐块绘制就会在同一行内部叠出更深的色块。
		 * 这里按“垂直中心接近 + 水平相邻或重叠”聚成一行，再取并集，保证每行只画一层。
		 */
		function mergeSameLineRects(rects) {
			if (!Array.isArray(rects) || rects.length === 0) return [];
			// 输入按阅读顺序排列（textNodeRectsForRange 逐个文本节点产出）；_seq 记下这个顺序，
			// 合并、排序、裁剪之后仍能找到“引用结尾”所在的那一块，序号角标跟着它走。
			const list = rects
				.map((rect, index) => (rect !== null && rect !== undefined && rect.width > 0 && rect.height > 0
					? Object.assign({}, rect, { _seq: Number.isFinite(rect._seq) ? rect._seq : index, _seqRight: Number.isFinite(rect._seqRight) ? rect._seqRight : rect.right })
					: null))
				.filter((rect) => rect !== null);
			if (list.length <= 1) return list;
			const sorted = list.slice().sort((left, right) => (left.top + left.bottom) - (right.top + right.bottom) || left.left - right.left);
			const groups = [];
			for (const rect of sorted) {
				const centerY = (rect.top + rect.bottom) / 2;
				let group = null;
				for (let index = groups.length - 1; index >= 0 && index >= groups.length - 4; index -= 1) {
					const candidate = groups[index];
					const tolerance = Math.max(4, Math.min(rect.height, candidate.height) / 3);
					if (Math.abs(centerY - candidate.centerY) > tolerance) continue;
					// 允许行内元素之间的小间隙，但不会把不同列的两块高亮连成一片。
					const gap = Math.max(rect.left, candidate.left) - Math.min(rect.right, candidate.right);
					if (gap > 16) continue;
					group = candidate;
					break;
				}
				if (group === null) {
					groups.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, centerY: centerY, height: rect.height, _node: rect._node || null, _nodeWidth: rect._node ? rect.width : -1, _seq: rect._seq, _seqRight: rect._seqRight });
					continue;
				}
				if (rect._seq > group._seq) {
					group._seq = rect._seq;
					group._seqRight = rect._seqRight;
				}
				group.left = Math.min(group.left, rect.left);
				group.top = Math.min(group.top, rect.top);
				group.right = Math.max(group.right, rect.right);
				group.bottom = Math.max(group.bottom, rect.bottom);
				group.height = Math.min(group.height, rect.height);
				// 合并后的整行按 _node 的祖先裁剪盒裁剪：取最宽的那块文字作代表，
				// 避免一小段被单独裁剪的文字（隐藏标签、内层滚动盒里的片段）把整行裁没。
				if (rect._node && rect.width > group._nodeWidth) {
					group._node = rect._node;
					group._nodeWidth = rect.width;
				}
			}
			return groups
				.sort((left, right) => left.top - right.top || left.left - right.left)
				.map((group) => ({
					left: group.left,
					top: group.top,
					right: group.right,
					bottom: group.bottom,
					width: group.right - group.left,
					height: group.bottom - group.top,
					_node: group._node,
					_seq: group._seq,
					_seqRight: group._seqRight,
				}));
		}

		/**
		 * 序号角标挂在哪一块：引用结尾所在的那一块（阅读顺序最靠后），角标贴在结尾文字的右边缘。
		 * 不能取“排序后的最后一块”：同一视觉行常被拆成几块（DSH 标题与说明之间的点状分隔有 18px，超过合并阈值），
		 * 这几块的先后由字体差出来的零点几像素决定，换一套字体（衬线标题、等宽数字）角标就会跑到标题后面。
		 */
		function badgeAnchorRect(rects) {
			if (!Array.isArray(rects) || rects.length === 0) return null;
			let best = null;
			for (const rect of rects) {
				if (rect === null || rect === undefined) continue;
				if (best === null || (Number.isFinite(rect._seq) && (!Number.isFinite(best._seq) || rect._seq >= best._seq))) best = rect;
			}
			if (best === null) return null;
			if (!Number.isFinite(best._seq)) return rects[rects.length - 1];
			const right = Number.isFinite(best._seqRight) ? Math.min(best.right, Math.max(best.left, best._seqRight)) : best.right;
			return Object.assign({}, best, { right: right });
		}

		/**
		 * 判断文本节点是否属于“视觉隐藏”的无障碍文字（如终端卡片的「已完成」运行状态标签）：
		 * 这类元素通常是 1px 盒 + overflow:hidden / clip-path / clip，文字能被选中复制，但屏幕上看不见。
		 * 它们的文字矩形仍按真实字宽返回，若参与绘制，会和同一视觉行的正文合并，
		 * 再按它自己的 1px 裁剪盒裁剪，把整行高亮裁没。只做尺寸检查，盒子极小时才读样式。
		 */
		function isVisuallyHiddenText(node, cache) {
			let cur = node === null || node === undefined ? null : (node.nodeType === 1 ? node : node.parentElement);
			for (let depth = 0; depth < 4 && cur !== null && cur !== undefined; depth += 1) {
				if (cache instanceof Map && cache.has(cur)) return cache.get(cur);
				const hidden = isClippedTinyBox(cur);
				if (cache instanceof Map) cache.set(cur, hidden);
				if (hidden) return true;
				cur = cur.parentElement;
			}
			return false;
		}

		/**
		 * 此刻看不见的字（自己或外层 opacity 为 0、visibility 隐藏），比如 DSH 消息下面那一行时间和用量，
		 * 鼠标不在这条消息上时淡出，但还占着位置。它们照样算内容，只是不画高亮，免得涂出一块空白；
		 * 鼠标移进来、它们显出来后重画（见 onMarksHoverChange）。只往上看到所在消息行为止。
		 */
		function isTransparentText(node, cache) {
			if (typeof getComputedStyle !== "function") return false;
			let cur = node === null || node === undefined ? null : (node.nodeType === 1 ? node : node.parentElement);
			for (let depth = 0; depth < 12 && cur !== null && cur !== undefined && cur.nodeType === 1; depth += 1) {
				let hidden = cache instanceof Map ? cache.get(cur) : undefined;
				if (hidden === undefined) {
					hidden = false;
					try {
						const st = getComputedStyle(cur);
						if (st !== null && st !== undefined) {
							const opacity = Number.parseFloat(String(st.opacity === undefined || st.opacity === null || st.opacity === "" ? "1" : st.opacity));
							const visibility = depth === 0 ? String(st.visibility || "").toLowerCase() : "";
							hidden = (Number.isFinite(opacity) && opacity < 0.05) || visibility === "hidden" || visibility === "collapse";
						}
					} catch (error) {
						hidden = false;
					}
					if (cache instanceof Map) cache.set(cur, hidden);
				}
				if (hidden) return true;
				if (typeof cur.hasAttribute === "function" && (cur.hasAttribute("data-chat-node-key") || cur.hasAttribute("data-chat-anchor-key"))) break;
				cur = cur.parentElement;
			}
			return false;
		}

		/**
		 * 按 Range 实际覆盖的文本节点取矩形。
		 * Range.getClientRects() 会把行内元素的外层盒子也一并返回，和文字矩形叠在一起；
		 * 逐个文本节点取矩形只描述文字本身，天然不会出现“盒子套文字”的重复块。
		 */
		function textNodeRectsForRange(range) {
			const rects = [];
			if (range === null || range === undefined) return rects;
			const root = range.commonAncestorContainer;
			if (root === null || root === undefined) return rects;
			const doc = root.ownerDocument === null || root.ownerDocument === undefined ? document : root.ownerDocument;
			const startIsText = range.startContainer !== null && range.startContainer !== undefined && range.startContainer.nodeType === 3;
			const endIsText = range.endContainer !== null && range.endContainer !== undefined && range.endContainer.nodeType === 3;
			const textNodes = [];
			if (root.nodeType === 3) {
				textNodes.push(root);
			} else if (typeof doc.createTreeWalker === "function") {
				try {
					const walker = doc.createTreeWalker(root, 4, null);
					let node = walker === null || typeof walker.nextNode !== "function" ? null : walker.nextNode();
					// 仅收集 [startContainer .. endContainer] 区间内的文本节点，遇到 endContainer 立即终止，
					// 避免大段 Shiki 高亮代码块（500+ token 节点）在只选前 2 行时白白扫完全块而触发上限回退。
					let inRange = !startIsText;
					while (node !== null) {
						if (node === range.startContainer) inRange = true;
						if (inRange) {
							textNodes.push(node);
							if (textNodes.length > 1500) return [];
						}
						if (endIsText && node === range.endContainer) break;
						node = walker.nextNode();
					}
				} catch (error) {
					return rects;
				}
			}
			const excluded = Array.isArray(range.__qctxExclude) ? range.__qctxExclude : [];
			const hiddenCache = new Map();
			const contentCache = new Map();
			const opacityCache = new Map();
			const piece = typeof doc.createRange === "function" ? doc.createRange() : null;
			if (piece === null || typeof piece.getClientRects !== "function") return rects;
			for (const node of textNodes) {
				const length = node.nodeValue === null || node.nodeValue === undefined ? 0 : String(node.nodeValue).length;
				if (length === 0) continue;
				let start = 0;
				let end = length;
				if (node === range.startContainer) start = Math.max(0, Math.min(length, Number(range.startOffset) || 0));
				if (node === range.endContainer) end = Math.max(0, Math.min(length, Number(range.endOffset) || 0));
				if (end <= start) continue;
				// 不算内容的字（规则同 collectTextNodes）不画；另外跳过看不见的 1px 裁剪文字，免得把整行高亮裁掉。
				if (isOutsideContent(node, contentCache)) continue;
				if (isVisuallyHiddenText(node, hiddenCache)) continue;
				// 淡出的字（时间、用量）：高亮不画；角标位置照样算上它（includeFadedText），免得鼠标进出时角标挪来挪去。
				if (!includeFadedText && isTransparentText(node, opacityCache)) {
					rects.skippedFaded = true;
					continue;
				}
				if ((!startIsText || !endIsText) && node !== range.startContainer && node !== range.endContainer && typeof range.intersectsNode === "function") {
					try {
						if (!range.intersectsNode(node)) continue;
					} catch (error) {
						// 判断失败时保留该文本节点，避免漏画。
					}
				}
				// 子序列匹配跨过的行号字符会被精确排除，其余文字照常保留。
				let pieces = [[start, end]];
				for (const hole of excluded) {
					if (hole === null || hole === undefined || hole.node !== node) continue;
					const next = [];
					for (const span of pieces) {
						if (hole.end <= span[0] || hole.start >= span[1]) {
							next.push(span);
							continue;
						}
						if (hole.start > span[0]) next.push([span[0], hole.start]);
						if (hole.end < span[1]) next.push([hole.end, span[1]]);
					}
					pieces = next;
				}
				for (const span of pieces) {
					if (span[1] <= span[0]) continue;
					try {
						piece.setStart(node, span[0]);
						piece.setEnd(node, span[1]);
					} catch (error) {
						continue;
					}
					for (const rect of Array.from(piece.getClientRects())) {
						if (rect === null || rect === undefined) continue;
						if (!(rect.width > 0) || !(rect.height > 0)) continue;
						rects.push({
							left: rect.left,
							top: rect.top,
							right: rect.right,
							bottom: rect.bottom,
							width: rect.width,
							height: rect.height,
							_node: node,
						});
					}
				}
			}
			return rects;
		}

		/** 把「去空白坐标下的区间」换算成「文本节点 + 节点内区间」，供绘制时精确排除被跳过的行号。 */
		function nodeRangesForOffsets(nodes, compactSpans, compactScan) {
			const out = [];
			if (!Array.isArray(nodes) || nodes.length === 0) return out;
			if (!Array.isArray(compactSpans) || compactSpans.length === 0) return out;
			const map = compactScan === null || compactScan === undefined ? null : compactScan.map;
			if (!Array.isArray(map) || map.length === 0) return out;
			for (const span of compactSpans) {
				const from = Math.max(0, span[0]);
				const to = Math.min(map.length, span[1]);
				if (to <= from) continue;
				const start = map[from];
				const end = map[to - 1] + 1;
				if (end <= start) continue;
				let consumed = 0;
				for (const node of nodes) {
					const length = node.nodeValue === null || node.nodeValue === undefined ? 0 : String(node.nodeValue).length;
					const nodeStart = consumed;
					const nodeEnd = consumed + length;
					consumed = nodeEnd;
					const localStart = Math.max(start, nodeStart) - nodeStart;
					const localEnd = Math.min(end, nodeEnd) - nodeStart;
					if (localEnd > localStart) out.push({ node: node, start: localStart, end: localEnd });
					if (nodeEnd >= end) break;
				}
			}
			return out;
		}

		/** 合并同一行内紧邻的 Range 子矩形，避免行内 code/strong 拆出接缝叠色。 */
		/** 为真时 textNodeRectsForRange 不跳过淡出的字：只在算角标位置时打开。 */
		let includeFadedText = false;

		/**
		 * 角标挂在哪里：按引用结尾的真实位置算，淡出看不见的字（时间、用量）也算上。
		 * 角标不是消息行的子元素，指针放到角标上时宿主那一行就不算“悬停”，时间、用量会淡出；
		 * 角标要是跟着淡出挪到别处，指针又落回时间上、它又显出来、角标又挪回来，来回闪。所以角标位置不随淡入淡出变。
		 */
		function badgeLineRects(range) {
			includeFadedText = true;
			try {
				return normalizedLineRects(range);
			} finally {
				includeFadedText = false;
			}
		}

		function normalizedLineRects(range) {
			if (range === null || typeof range.getClientRects !== "function") return [];
			const fromText = textNodeRectsForRange(range);
			if (fromText.length > 0) return mergeSameLineRects(fromText);
			// 字都在，只是此刻淡出看不见：什么都不画，不能退回整块 Range 矩形把空白涂上。
			if (fromText.skippedFaded === true) return [];
			const raw = Array.from(range.getClientRects()).filter((rect) => rect !== null && rect.width > 0 && rect.height > 0);
			if (raw.length === 0) return [];
			return mergeSameLineRects(dropCoveredRects(raw));
		}

		function ensureFlowLayer(container) {
			if (container === null || container === undefined) return null;
			if (typeof getComputedStyle === "function" && typeof container.setAttribute === "function") {
				try {
					const pos = getComputedStyle(container).position;
					if (!pos || pos === "static") container.setAttribute("data-qctx-rel", "true");
				} catch (error) {
					container.setAttribute("data-qctx-rel", "true");
				}
			} else if (typeof container.setAttribute === "function" && !container.hasAttribute("data-chat-flow")) {
				container.setAttribute("data-qctx-rel", "true");
			}
			let layer = null;
			for (const child of Array.from(container.childNodes || [])) {
				if (child !== null && child.nodeType === 1 && child.className === "qctx-flow-layer") {
					layer = child;
					break;
				}
			}
			if (layer === null) {
				layer = document.createElement("div");
				layer.className = "qctx-flow-layer";
				layer.setAttribute("data-qctx", "marks");
				layer.setAttribute("aria-hidden", "true");
				container.append(layer);
			}
			return layer;
		}

		function cleanupEmptyFlowLayer(layer) {
			if (layer !== null && layer.isConnected === true && layer.childNodes.length === 0) {
				layer.remove();
			}
		}

		function findRowByKeys(root, key, nodeKey) {
			if (root === null) return null;
			if (key === "dock:todo-panel" || nodeKey === "dock:todo-panel") {
				try {
					return root.querySelector('[data-testid="todo-panel"]');
				} catch (error) {
					return null;
				}
			}
			let row = null;
			// 优先按更细粒度的内层锚点键 key（如 call:<callId>），但若 key 指向整组折叠外框 group:* 则先取具体步骤 nodeKey
			const preferNodeFirst = typeof key === "string" && key.startsWith("group:") && typeof nodeKey === "string" && nodeKey !== "";
			if (preferNodeFirst && typeof CSS !== "undefined" && typeof CSS.escape === "function") {
				try {
					row = root.querySelector('[data-chat-node-key="' + CSS.escape(nodeKey) + '"]');
				} catch (error) {
					row = null;
				}
			}
			if (row === null && typeof key === "string" && key !== "" && typeof CSS !== "undefined" && typeof CSS.escape === "function") {
				try {
					row = root.querySelector('[data-chat-anchor-key="' + CSS.escape(key) + '"]');
				} catch (error) {
					row = null;
				}
			}
			if (row === null && typeof nodeKey === "string" && nodeKey !== "" && typeof CSS !== "undefined" && typeof CSS.escape === "function") {
				try {
					row = root.querySelector('[data-chat-node-key="' + CSS.escape(nodeKey) + '"]');
				} catch (error) {
					row = null;
				}
			}
			return row;
		}

		/** 行文本是否匹配这句引用：原文 → 去空白 → 允许夹入行号数字的子序列。 */
		function textMatchesQuote(text, quote) {
			if (typeof quote !== "string" || quote === "") return true;
			if (text.includes(quote)) return true;
			const compactText = stripAllWhitespaceMap(text).text;
			const compactQuote = stripAllWhitespaceMap(quote).text;
			if (compactQuote === "") return true;
			if (compactText.includes(compactQuote)) return true;
			return subsequenceSpanIgnoringDigits(compactText, compactQuote) !== null;
		}

		/**
		 * 在去空白文本里按子序列匹配目标串，只允许在中间跳过数字。
		 * 代码块行号栏这类不可选中文字会夹在正文之间，选区文本里并不包含它们，
		 * 于是整段文字在 DOM 里从来不是连续字符串；跳过数字即可还原真实的连续范围。
		 * @returns 命中的区间，以及被跳过的那些数字在 haystack 里的精确位置。
		 */
		function subsequenceSpanIgnoringDigits(haystack, needle) {
			if (typeof haystack !== "string" || typeof needle !== "string" || needle === "" || haystack === "") return null;
			const limit = needle.length * 2 + 64;
			let from = haystack.indexOf(needle.charAt(0));
			while (from !== -1) {
				let cursor = from;
				let index = 0;
				const skips = [];
				let skipStart = -1;
				while (index < needle.length && cursor < haystack.length && cursor - from <= limit) {
					if (haystack.charAt(cursor) === needle.charAt(index)) {
						if (skipStart !== -1) {
							skips.push([skipStart, cursor]);
							skipStart = -1;
						}
						cursor += 1;
						index += 1;
						continue;
					}
					const skipped = haystack.charAt(cursor);
					if (skipped >= "0" && skipped <= "9") {
						if (skipStart === -1) skipStart = cursor;
						cursor += 1;
						continue;
					}
					break;
				}
				if (index === needle.length) {
					if (skipStart !== -1) skips.push([skipStart, cursor]);
					return { start: from, end: cursor, skips: skips };
				}
				from = haystack.indexOf(needle.charAt(0), from + 1);
			}
			return null;
		}

		function findRowForAnchor(root, anchor, quote) {
			if (root === null) return null;
			let row = anchor !== null && anchor !== undefined
				? findRowByKeys(root, anchor.key, anchor.nodeKey)
				: null;
			// 组级锚点只记录了 ChatGroupSeat 的 group:* 外框键：组内恰好只有一个子行含这段文字时才换成那一行；
			// 有多个子行都含同样文字时保留组本身，交给偏移量与前后文判断，不猜。
			if (row !== null && anchor !== null && typeof anchor === "object"
				&& typeof anchor.key === "string" && anchor.key.startsWith("group:")
				&& typeof quote === "string" && quote !== "" && typeof row.querySelectorAll === "function") {
				const candidates = [
					...Array.from(row.querySelectorAll("[data-chat-node-key]")),
					...Array.from(row.querySelectorAll("[data-chat-anchor-key]")),
				].filter((candidate, index, all) => candidate !== row && all.indexOf(candidate) === index);
				const compactQuote = stripAllWhitespaceMap(quote).text;
				const holding = compactQuote === ""
					? []
					: candidates.filter((candidate) => stripAllWhitespaceMap(candidate.textContent || "").text.includes(compactQuote));
				// 只取最内层：外层子行包着内层子行时，两者都含这段文字。
				const innermost = holding.filter((candidate) => !holding.some((other) => other !== candidate && candidate.contains(other)));
				if (innermost.length === 1) row = innermost[0];
			}
			// 行键查不到行（消息不在页面上、被编辑或撤回）就是找不到：不按文字在整段对话里另找，
			// 那只会跳到别处同样的文字上。
			return row;
		}

		function isRowHiddenOrCollapsed(row) {
			if (row === null || row === undefined || row.isConnected === false) return true;
			if (closestFrom(row, "[hidden]") !== null) return true;
			if (typeof row.getBoundingClientRect === "function") {
				const r = row.getBoundingClientRect();
				if (r !== null && r.width <= 0 && r.height <= 0) {
					// display: contents 一类的元素自身没有盒子，但子节点是可见的；
					// 只有整行连同子节点都没有尺寸时，才判定为隐藏。
					const children = row.children;
					if (children === undefined || children === null || children.length === 0) return true;
					let childVisible = false;
					for (const child of children) {
						if (child === null || child === undefined || typeof child.getBoundingClientRect !== "function") continue;
						const box = child.getBoundingClientRect();
						if (box !== null && (box.width > 0 || box.height > 0)) {
							childVisible = true;
							break;
						}
					}
					if (!childVisible) return true;
				}
			}
			return false;
		}

		/** 返回 ChatGroupSeat（[data-step-process]）的过程标题容器：即位于 [data-step-process-body] 之前的标题壳（而非整个含子项的组外框）。 */
		function processGroupHeaderEl(groupRow) {
			if (groupRow === null || groupRow === undefined || groupRow.nodeType !== 1) return null;
			if (!(groupRow.hasAttribute && (groupRow.hasAttribute("data-step-process") || groupRow.hasAttribute("data-chat-group-key")))) {
				return null;
			}
			const body = typeof groupRow.querySelector === "function" ? groupRow.querySelector("[data-step-process-body]") : null;
			for (let child = groupRow.firstChild; child !== null; child = child.nextSibling) {
				if (child.nodeType !== 1) continue;
				if (child === body) continue;
				if (body !== null && typeof child.contains === "function" && child.contains(body)) continue;
				if (child.hasAttribute && child.hasAttribute("data-qctx")) continue;
				return child;
			}
			return null;
		}

		/** 判断一段文本节点是否位于 DSH 折叠头（[data-disclosure-row]、<summary> 或 ChatGroupSeat 过程组标题）内部。 */
		function isInsideDisclosureSummary(node, stopAt) {
			let cur = node === null || node === undefined ? null : (node.nodeType === 1 ? node : node.parentElement);
			while (cur !== null && cur !== undefined && cur !== stopAt) {
				if (cur.hasAttribute && (cur.hasAttribute("data-disclosure-row") || cur.hasAttribute("data-disclosure-header"))) return true;
				if (cur.hasAttribute && cur.hasAttribute("data-process-activity")) return true;
				const tag = typeof cur.tagName === "string" ? cur.tagName.toUpperCase() : "";
				if (tag === "SUMMARY") return true;
				const parent = cur.parentElement;
				if (parent !== null && parent === stopAt && processGroupHeaderEl(parent) === cur) return true;
				cur = parent;
			}
			return false;
		}

		/** 判断锚点行内的折叠组件当前是否处于收起关闭态（排除正在展开中）。 */
		/** row 里 inner 之外还有没有算内容的字（只看 inner 一路往上的兄弟，找到第一个就停）。 */
		function hasContentOutside(row, inner) {
			for (let cur = inner; cur !== null && cur !== undefined && cur !== row; cur = cur.parentElement) {
				const parent = cur.parentElement;
				if (parent === null || parent === undefined) return false;
				for (let sib = parent.firstChild; sib !== null && sib !== undefined; sib = sib.nextSibling) {
					if (sib === cur) continue;
					if (sib.nodeType === 3) {
						if (/\S/u.test(String(sib.nodeValue || ""))) return true;
						continue;
					}
					if (sib.nodeType !== 1 || !isCountedBlock(sib)) continue;
					if (typeof sib.hasAttribute === "function" && sib.hasAttribute("hidden")) continue;
					return true;
				}
			}
			return false;
		}

		function isRowDisclosureClosed(row) {
			if (row === null || row === undefined || typeof row.querySelector !== "function") return false;
			try {
				// ChatGroupSeat 自身包含多个子行；这里只检查它自己的过程体，不能把组内
				// 任意一个上下文/思考 DisclosureRow 当成组的折叠状态。
				const isProcessGroup = row.hasAttribute && (row.hasAttribute("data-step-process") || row.hasAttribute("data-chat-group-key"));
				if (isProcessGroup) {
					const processBody = row.hasAttribute("data-step-process-body") ? row : row.querySelector("[data-step-process-body]");
					return processBody !== null && (processBody.hasAttribute("hidden") || processBody.getAttribute("aria-hidden") === "true");
				}
				// 1. 思考过程 ReasoningRow: 展开时根带 [data-expanded]，无该属性代表思考正文已卸载收起
				const thinkRoot = row.hasAttribute && row.getAttribute("data-variant") === "think"
					? row
					: row.querySelector('[data-variant="think"]');
				// 思考和正文常在同一行（同一个行键）：思考收起只说明思考收起，正文还露着时整行不算收起。
				if (thinkRoot !== null && !thinkRoot.hasAttribute("data-expanded") && !hasContentOutside(row, thinkRoot)) {
					return true;
				}
				// 2. 通用 DisclosureRow（上下文注入、编辑、运行命令、任务清单工具行等）：展开时带 [data-open] 或 aria-expanded="true"
				const discRow = row.hasAttribute && row.hasAttribute("data-disclosure-row")
					? row
					: row.querySelector("[data-disclosure-row]");
				if (discRow !== null) {
					if (discRow.getAttribute("aria-expanded") === "false") return true;
					const discRoot = discRow.parentElement && discRow.parentElement.parentElement;
					if (discRoot !== null && !discRoot.hasAttribute("data-open") && discRow.getAttribute("aria-expanded") !== "true") {
						return true;
					}
				}
				// 3. 底部停靠任务清单 TodoPanel: 收起时不渲染 <ul>
				if (row.getAttribute && row.getAttribute("data-testid") === "todo-panel") {
					const hdr = row.querySelector("button[aria-expanded]");
					if (hdr !== null && hdr.getAttribute("aria-expanded") === "false") return true;
				}
				// 行自己的折叠头（思考过程 / DisclosureRow）已经说明是展开的：正文里的 <details>
				// （如任务清单的「N 项未变化」）只是正文内部的小折叠，不代表整行收起。
				// 否则缓存会把“收起时只剩标题”的高亮当成仍然有效，展开后高亮不恢复。
				if (thinkRoot !== null || discRow !== null) return false;
				// 4. 原生 <details> 折叠块（如“已重试模型请求” ModelRetryItem）：收起时无 open 属性，但其 textContent 长度不变！
				const det = row.tagName && row.tagName.toUpperCase() === "DETAILS" ? row : row.querySelector("details");
				if (det !== null && !(typeof det.hasAttribute === "function" ? det.hasAttribute("open") : Boolean(det.open))) {
					return true;
				}
			} catch (error) {
				// 忽略选择器异常
			}
			return false;
		}

		/** 判断节点或其折叠祖先是否正处于标准 Web Animation / 宿主过渡动画运行中。 */
		function hasRunningFoldAnimation(node, stopAt) {
			let cur = node === null || node === undefined ? null : (node.nodeType === 1 ? node : node.parentElement);
			while (cur !== null && cur !== undefined && cur !== stopAt && cur !== document.body) {
				if (cur.hasAttribute && (cur.getAttribute("data-chat-motion") === "collapse" || cur.getAttribute("data-chat-motion") === "reveal")) {
					return true;
				}
				if (typeof cur.getAnimations === "function") {
					try {
						const anims = cur.getAnimations();
						if (Array.isArray(anims) && anims.some((a) => a && a.playState === "running")) {
							return true;
						}
					} catch (error) {
						// 忽略环境差异
					}
				}
				cur = cur.parentElement;
			}
			return false;
		}

		function isCrossRowAnchor(anchor) {
			if (anchor === null || anchor === undefined || typeof anchor !== "object") return false;
			const hasEndKey = typeof anchor.endKey === "string" && anchor.endKey !== "";
			const hasEndNode = typeof anchor.endNodeKey === "string" && anchor.endNodeKey !== "";
			if (!hasEndKey && !hasEndNode) return false;
			return anchor.endKey !== anchor.key || anchor.endNodeKey !== anchor.nodeKey;
		}

		function getRowScan(row, rowScanMemo) {
			let scan = rowScanMemo instanceof Map ? rowScanMemo.get(row) : undefined;
			if (scan === undefined) {
				const nodes = collectTextNodes(row, []);
				let rawFull = "";
				for (const node of nodes) rawFull += node.nodeValue === null ? "" : node.nodeValue;
				scan = { nodes: nodes, full: rawFull.replace(/\u00a0/gu, " "), folded: null, compact: null };
				if (rowScanMemo instanceof Map) rowScanMemo.set(row, scan);
			}
			return scan;
		}

		function rangeFromRowSlice(row, startChar, endChar, rowScanMemo) {
			if (row === null || isRowHiddenOrCollapsed(row)) return null;
			const scan = getRowScan(row, rowScanMemo);
			const nodes = scan.nodes;
			const totalLen = scan.full.length;
			if (nodes.length === 0 || totalLen === 0) return null;
			const from = Math.max(0, Math.min(totalLen, startChar));
			const to = Math.max(from, Math.min(totalLen, endChar));
			if (to <= from) return null;
			let consumed = 0;
			let startNode = null;
			let startOffset = 0;
			let endNode = null;
			let endOffset = 0;
			for (const node of nodes) {
				const length = node.nodeValue === null ? 0 : node.nodeValue.length;
				if (startNode === null && from < consumed + length) {
					startNode = node;
					startOffset = from - consumed;
				}
				if (startNode !== null && to <= consumed + length) {
					endNode = node;
					endOffset = to - consumed;
					break;
				}
				consumed += length;
			}
			if (startNode === null || endNode === null) return null;
			const range = document.createRange();
			range.setStart(startNode, startOffset);
			range.setEnd(endNode, endOffset);
			// 记下切片来源，跨条核对文字时用来裁剪。
			range.__qctxSlice = { row: row, from: from, to: to };
			return range;
		}

		/**
		 * 从引用（去空白）的 q 处起，把一段行文字 seg（去空白）逐字对上，允许两边各有少量多出来的字
		 * （选区里有、行文字里没有的可选隐藏文字；或反过来），每处最多跳过 SLACK 个字后重新对齐。
		 * 返回对上的部分在 seg 里的结束位置与在引用里的结束位置。
		 */
		const ALIGN_SLACK = 16;
		const ALIGN_RESYNC = 6;
		function alignSegmentToQuote(seg, cq, q) {
			let a = 0;
			let b = q;
			while (a < seg.length && b < cq.length) {
				if (seg.charCodeAt(a) === cq.charCodeAt(b)) {
					a += 1;
					b += 1;
					continue;
				}
				const need = Math.min(ALIGN_RESYNC, seg.length - a);
				let resumed = false;
				// 引用里多出几个字：在引用前方找 seg 接下来的几个字。
				const ahead = cq.indexOf(seg.slice(a, a + need), b + 1);
				if (ahead !== -1 && ahead - b <= ALIGN_SLACK && need >= Math.min(ALIGN_RESYNC, cq.length - ahead)) {
					b = ahead;
					resumed = true;
				} else {
					// 行文字里多出几个字：在 seg 前方找引用接下来的几个字。
					const want = cq.slice(b, b + Math.min(ALIGN_RESYNC, cq.length - b));
					const skip = seg.indexOf(want, a + 1);
					if (skip !== -1 && skip - a <= ALIGN_SLACK && want.length >= Math.min(ALIGN_RESYNC, seg.length - skip)) {
						a = skip;
						resumed = true;
					}
				}
				if (!resumed) break;
			}
			return { segEnd: a, quoteEnd: b };
		}

		/** 把切片裁到前 segEnd 个非空白字符为止。 */
		function trimSliceToCompact(range, segEnd, rowScanMemo) {
			const slice = range.__qctxSlice;
			const scan = getRowScan(slice.row, rowScanMemo);
			const sub = stripAllWhitespaceMap(scan.full.slice(slice.from, slice.to));
			if (segEnd >= sub.text.length) return range;
			if (segEnd <= 0) return null;
			return rangeFromRowSlice(slice.row, slice.from, slice.from + sub.map[segEnd - 1] + 1, rowScanMemo);
		}

		/**
		 * 跨条引用的每一段都必须能在引用文字里按顺序找到：
		 * - 首段（按记下的起点切的）必须从引用开头对起；末段（按记下的终点切的）必须对到引用结尾；
		 * - 中间段只保留和引用连续对上的那部分，完全对不上的（当时没选中，如后来展开的内容）不画；
		 * - 首段或末段对不上就整条找不到——偏移量被行里别的变化推歪时，宁可不画，也不画到别的字上。
		 */
		function verifyCrossSegments(segments, quote, rowScanMemo) {
			const cq = stripAllWhitespaceMap(String(quote === null || quote === undefined ? "" : quote).replace(/\u00a0/gu, " ")).text;
			if (cq === "") return null;
			const kept = [];
			let pos = 0;
			for (let index = 0; index < segments.length; index += 1) {
				const seg = segments[index];
				const slice = seg.range === null || seg.range === undefined ? undefined : seg.range.__qctxSlice;
				if (slice === undefined) {
					kept.push(seg);
					continue;
				}
				const scan = getRowScan(slice.row, rowScanMemo);
				const text = stripAllWhitespaceMap(scan.full.slice(slice.from, slice.to).replace(/\u00a0/gu, " ")).text;
				if (text === "") continue;
				let at;
				if (seg.pinStart === true) {
					at = pos === 0 && cq.startsWith(text.slice(0, Math.min(ALIGN_RESYNC, text.length))) ? 0 : -1;
				} else {
					const probe = text.slice(0, Math.min(12, text.length));
					at = cq.indexOf(probe, pos);
				}
				if (at === -1) {
					if (seg.pinStart === true || seg.pinEnd === true) return null;
					continue;
				}
				const aligned = alignSegmentToQuote(text, cq, at);
				if (seg.pinEnd === true && aligned.quoteEnd !== cq.length) return null;
				if (aligned.segEnd === 0) {
					if (seg.pinStart === true || seg.pinEnd === true) return null;
					continue;
				}
				const range = aligned.segEnd < text.length ? trimSliceToCompact(seg.range, aligned.segEnd, rowScanMemo) : seg.range;
				if (range === null) continue;
				kept.push(Object.assign({}, seg, { range: range }));
				pos = aligned.quoteEnd;
			}
			if (kept.length === 0 && segments.foldHidden === undefined) return null;
			for (const key of ["foldHidden", "foldMismatch", "foldRow", "foldSnapshot", "spanSnapshot"]) {
				if (segments[key] !== undefined) kept[key] = segments[key];
			}
			return kept;
		}

		/**
		 * 跨条首行：记下的起点之后若不是引用开头（行里前面有文字增减），在本行里找引用开头；
		 * 只有一处才认，有好几处就分不清，返回 null。
		 */
		function calibrateCrossRowStartOffset(row, startChar, endChar, quote, rowScanMemo) {
			const scan = getRowScan(row, rowScanMemo);
			const cq = stripAllWhitespaceMap(String(quote).replace(/\u00a0/gu, " ")).text;
			if (scan.full === "" || cq === "") return null;
			// 只比到本行这一段的结尾（例如原本收起、后来展开的卡片只算标题）。
			const budget = Number.isSafeInteger(endChar) && Number.isSafeInteger(startChar) ? Math.max(0, endChar - startChar) : Infinity;
			const restOf = (raw) => stripAllWhitespaceMap(scan.full.slice(raw, budget === Infinity ? undefined : raw + budget).replace(/\u00a0/gu, " ")).text;
			// 起点处至少前 12 个字（不足就全部）与引用开头一致；之后允许出现选区里没有的隐藏文字，交给逐段核对去裁。
			const opensQuote = (raw) => {
				const rest = restOf(raw);
				const n = Math.min(12, rest.length, cq.length);
				return n > 0 && commonPrefixLen(rest, cq) >= n;
			};
			const from = Number.isSafeInteger(startChar) ? Math.max(0, Math.min(scan.full.length, startChar)) : 0;
			if (opensQuote(from)) return from;
			const compactRow = scan.compact || (scan.compact = stripAllWhitespaceMap(scan.full));
			// 首行里属于引用的那段可能很短（后面的字在下一行）：探针从长到短试，找到能开启引用的位置就停。
			let candidates = [];
			for (let n = Math.min(12, cq.length); n >= Math.min(3, cq.length) && candidates.length === 0; n -= 1) {
				for (const c of occurrencesOf(compactRow.text, cq.slice(0, n), 0, undefined, MAX_ALIGN_CANDIDATES * 4)) {
					const raw = compactRow.map[c];
					if (opensQuote(raw) && !candidates.includes(raw)) candidates.push(raw);
				}
			}
			// 起点挪了位置：只有一处就是它（后面的字再由逐段核对对到行尾）；有好几处就分不清，不按远近、不按前文去猜。
			if (candidates.length > 1) locateAmbiguous = true;
			return candidates.length === 1 ? candidates[0] : null;
		}

		function calibrateCrossRowEndOffset(row, endChar, quote, rowScanMemo) {
			if (row === null || typeof quote !== "string" || quote === "") return endChar;
			const scan = getRowScan(row, rowScanMemo);
			if (scan.full === "") return null;
			const compactQuote = stripAllWhitespaceMap(quote.replace(/\u00a0/gu, " ")).text;
			if (compactQuote === "") return null;
			const compactRow = scan.compact || (scan.compact = stripAllWhitespaceMap(scan.full));
			// 原终点之前的文字就是引用结尾（尾行里引用部分不足 24 字时，整段尾行前缀都是引用结尾）：沿用原终点。
			if (Number.isSafeInteger(endChar) && endChar > 0 && endChar <= scan.full.length) {
				const before = stripAllWhitespaceMap(scan.full.slice(0, endChar)).text;
				const matched = commonSuffixLen(before, compactQuote);
				if (before !== "" && (matched >= Math.min(24, compactQuote.length) || matched === before.length)) return endChar;
			}
			// 否则在尾行里找引用末尾：用尾行里实际存在的最长那段结尾（最多 24 字，至少 4 字）去找。
			let ends = [];
			for (let n = Math.min(24, compactQuote.length, compactRow.text.length); n >= Math.min(4, compactQuote.length); n -= 1) {
				const tail = compactQuote.slice(-n);
				ends = [];
				let at = compactRow.text.indexOf(tail);
				while (at !== -1) {
					const lastIdx = at + tail.length - 1;
					ends.push(lastIdx < compactRow.map.length ? compactRow.map[lastIdx] + 1 : scan.full.length);
					at = compactRow.text.indexOf(tail, at + 1);
				}
				if (ends.length > 0) break;
			}
			// 终点挪了位置：只有一处就是它；有好几处就分不清，不按远近、不按后文去猜。
			if (ends.length === 1) return ends[0];
			if (ends.length > 1) {
				locateAmbiguous = true;
				return null;
			}
			// 兼容尾行内部夹杂未剥离的数字行号
			const tail = compactQuote.slice(-Math.min(24, compactQuote.length));
			const gap = subsequenceSpanIgnoringDigits(compactRow.text, tail);
			if (gap !== null && gap.end > 0) {
				const lastIdx = gap.end - 1;
				return lastIdx < compactRow.map.length ? compactRow.map[lastIdx] + 1 : scan.full.length;
			}
			return null;
		}

		/**
		 * 解析单条或跨条引用的全部可见分段：
		 * 返回 [{ row, range, host }]，或 null（当全部不可见/丢失时）。
		 * 跨条引用按 [startRow .. midRows .. endRow] 逐行重建 Range，自动避开消息间的空白间隙与已折叠块。
		 *
		 * 特别处理 ChatGroupSeat（[data-step-process]）：
		 * 过程组 DOM 的结构是 <div data-step-process><div><button>标题</button></div><div data-step-process-body><子项...></div></div>。
		 * 组标题“修改了文件，已读取文件，执行了命令等”只存在于头部壳里，而子项各自拥有自己的锚点行；
		 * 因此跨条选区里遇到 ChatGroupSeat 时，它只代表自己的标题壳（headerEl），绝不把整个过程组连同所有子项一并整段切片！
		 */
		/**
		 * 最近一次定位失败是不是因为“分不清”：同样的文字在原消息里有好几处，位置又找不回来。
		 * 跳回失败时据此换一句提示；原文真的找不到时仍是“原文已变”。
		 */
		let locateAmbiguous = false;

		function resolveSegmentsForQuote(root, anchor, quote, rowScanMemo) {
			locateAmbiguous = false;
			const exact = resolveSegmentsExactly(root, anchor, quote, rowScanMemo);
			if (exact !== null || root === null || dateTolerant || !mayHaveDateDrift(quote)) return exact;
			// 精确比对失败：时间前面多了（或换了写法的）日期也算对上，再找一次。缓存的去空白文字是精确口径的，不能共用。
			dateTolerant = true;
			try {
				return resolveSegmentsExactly(root, anchor, quote, new Map());
			} finally {
				dateTolerant = false;
			}
		}

		function resolveSegmentsExactly(root, anchor, quote, rowScanMemo) {
			if (root === null) return null;
			if (isCrossRowAnchor(anchor)) {
				const startRow = findRowByKeys(root, anchor.key, anchor.nodeKey);
				const endRow = findRowByKeys(root, anchor.endKey, anchor.endNodeKey);
				if (startRow === null || endRow === null) return null;
				const spanInfo = findRowsInSpan(root, startRow, endRow);
				const allRows = Array.isArray(spanInfo) ? spanInfo : spanInfo.rows;
				const reversed = Array.isArray(spanInfo) ? false : spanInfo.reversed;
				const firstRow = reversed ? endRow : startRow;
				const lastRow = reversed ? startRow : endRow;
				const rawS = Number.isSafeInteger(anchor.start) && anchor.start >= 0 ? anchor.start : 0;
				const rawE = Number.isSafeInteger(anchor.end) && anchor.end >= 0 ? anchor.end : Infinity;
				const firstStart = reversed ? rawE : rawS;
				const lastEnd = reversed ? rawS : rawE;

				// 把跨度内涉及到的行标准化为“待切片目标”：
				// - 普通行：target = row，剔除互为父子的重复行；
				// - ChatGroupSeat 过程组：仅当它是首/尾行，或它夹在首尾之间（含包住 lastRow 但不包住 firstRow 的情况，即从组外前面一路框进组内子项）时，
				//   只把它的标题壳 headerEl 作为独立分段纳入；其内部子项照常由各自的锚点行处理，彻底杜绝“整组连所有子项一起高亮”或“组标题漏画”！
				const spanEntries = [];
				const seenTargets = new Set();
				// 特别保护：如果 firstRow 是收起态的过程组，且选区跨出了该过程组（lastRow 不在该过程组内部），
				// 说明用户在收起态下从组标题跨选到了组外后续消息，当时组内子项都是隐藏不可见的、压根没被选进 quote；
				// 之后用户把过程组展开时，组内所有子项决不能被误当成“跨度中间行”一起高亮！
				const firstGroupBodyHiddenAtSelect = processGroupHeaderEl(firstRow) !== null
					&& typeof firstRow.contains === "function"
					&& !firstRow.contains(lastRow);
				const compactQuoteForCross = typeof quote === "string" && quote !== "" ? stripAllWhitespaceMap(quote).text : "";
				for (const candidate of allRows) {
					const groupHeader = processGroupHeaderEl(candidate);
					if (groupHeader !== null) {
						const isEndpoint = candidate === firstRow || candidate === lastRow;
						const containsFirst = candidate !== firstRow && typeof candidate.contains === "function" && candidate.contains(firstRow);
						// 如果 firstRow 就在该组内部（说明选区从组内开始，未经过组标题），跳过组标题。
						if (!isEndpoint && containsFirst) continue;
						// 其余情况（组本身是首/尾端点，或选区从组前进入组内，或整组夹在首尾中间）：只保留该组的标题壳！
						if (!seenTargets.has(groupHeader)) {
							seenTargets.add(groupHeader);
							spanEntries.push({
								row: candidate,
								sliceTarget: groupHeader,
								isGroupHeader: true,
								isFirst: candidate === firstRow,
								isLast: candidate === lastRow,
							});
						}
						continue;
					}
					const isEndpoint = candidate === firstRow || candidate === lastRow;
					if (!isEndpoint) {
						// 若 candidate 位于一个“选区横跨整组（终点已在组外）”的过程组体内，
						// 必须检查该子项文字是否真的出现在 quote 中——避免收起态跨选后展开过程组时，把当初未选中的全部子项误高亮！
						const parentGroup = closestFrom(candidate, "[data-step-process], [data-chat-group-key]");
						if (parentGroup !== null && typeof parentGroup.contains === "function" && !parentGroup.contains(lastRow)) {
							if (compactQuoteForCross !== "") {
								const childScan = getRowScan(candidate, rowScanMemo);
								const childText = childScan.full.trim();
								if (childText !== "" && !quote.includes(childText.slice(0, Math.min(16, childText.length)))) {
									const compactC = (childScan.compact || (childScan.compact = stripAllWhitespaceMap(childScan.full))).text;
									if (compactC !== "" && !compactQuoteForCross.includes(compactC.slice(0, Math.min(12, compactC.length))) && subsequenceSpanIgnoringDigits(compactQuoteForCross, compactC) === null) {
										continue;
									}
								}
							} else if (firstGroupBodyHiddenAtSelect && parentGroup === firstRow) {
								continue;
							}
						}
						// 排除包住端点或被已有普通行包住的嵌套行（但允许落在过程组内部的普通子行）
						const wrapsEndpoint = typeof candidate.contains === "function"
							&& (candidate.contains(firstRow) || candidate.contains(lastRow));
						const insideEndpoint = (typeof firstRow.contains === "function" && processGroupHeaderEl(firstRow) === null && firstRow.contains(candidate))
							|| (typeof lastRow.contains === "function" && processGroupHeaderEl(lastRow) === null && lastRow.contains(candidate));
						if (wrapsEndpoint || insideEndpoint) continue;
						if (spanEntries.some((prev) => !prev.isGroupHeader && typeof prev.row.contains === "function" && prev.row.contains(candidate))) {
							continue;
						}
					}
					if (!seenTargets.has(candidate)) {
						seenTargets.add(candidate);
						spanEntries.push({
							row: candidate,
							sliceTarget: candidate,
							isGroupHeader: false,
							isFirst: candidate === firstRow,
							isLast: candidate === lastRow,
						});
					}
				}

				// 记录跨度内每一行的隐藏/收起快照：一旦其中任何一行被展开或收起，缓存即自动失效重算完整分段！
				const spanSnapshot = spanEntries.map((entry) => ({
					row: entry.row,
					targetEl: entry.sliceTarget,
					hidden: isRowHiddenOrCollapsed(entry.sliceTarget),
					closed: isRowDisclosureClosed(entry.row),
					textLen: (entry.row.textContent || "").length,
				}));

				const out = [];
				const crossFoldSnapshot = [];
				for (const entry of spanEntries) {
					const row = entry.row;
					const targetEl = entry.sliceTarget;
					if (isRowHiddenOrCollapsed(targetEl)) continue;
					const closed = isRowDisclosureClosed(row);
					let s = entry.isFirst ? firstStart : 0;
					let e = entry.isLast ? lastEnd : Infinity;
					// 分层编号找回首行起点、尾行终点现在的位置；找不回来时沿用记下的偏移，交给下面逐段核对。
					if (!reversed && entry.isFirst && anchor.path !== undefined && anchor.path !== null) {
						const found = resolveBlockPath(targetEl, anchor.path, rowScanMemo);
						if (found !== null && found.start !== undefined) s = found.start;
					}
					if (!reversed && entry.isLast && anchor.endPath !== undefined && anchor.endPath !== null) {
						const found = resolveBlockPath(targetEl, anchor.endPath, rowScanMemo);
						if (found !== null && found.start !== undefined) e = found.start;
					}
					// 本行里有「… 其余 N 行」或文件分组，且与引用时的开合状态不一致：按折叠逐节点对齐，只画看得见、真被选中的部分。
					if (!entry.isGroupHeader && !closed && typeof quote === "string" && quote !== "") {
						const rowFolds = foldButtonsOf(targetEl);
						if (rowFolds.length > 0) {
							crossFoldSnapshot.push(...foldSnapshotOf(rowFolds));
							const role = entry.isFirst ? "first" : entry.isLast ? "last" : "middle";
							const result = foldAwareRowPieces(targetEl, quote, role, entry.isFirst ? s : 0, anchor, rowScanMemo);
							if (result !== null) {
								out.push(...segmentsFromFoldPieces(targetEl, result, rowScanMemo));
								if (result.hiddenBy !== null) {
									out.foldHidden = result.hiddenBy;
									out.foldRow = targetEl;
								}
								out.foldMismatch = (out.foldMismatch || []).concat(result.flip);
								continue;
							}
						}
					}
					if (entry.isGroupHeader) {
						// 过程组标题壳只含标题本身文字：
						// - 无论过程组是收起还是展开，只要标题壳可见，都按标题壳本身范围切片，绝不波及下方子项！
						// - 如果过程组在展开状态下被从头框选（s = 0）或作为尾端点，限制在标题壳长度内。
						const headerScan = getRowScan(targetEl, rowScanMemo);
						const headerLen = headerScan.full.length;
						if (s >= headerLen) continue;
						e = Math.min(e, headerLen);
						const range = rangeFromRowSlice(targetEl, s, e, rowScanMemo);
						if (range !== null) out.push({ row: row, range: range, wasClosed: closed });
						continue;
					}
					if (closed) {
						// 该行处于折叠收起态：折叠标题栏（如“运行命令 · xxx”、“工具调用 · xxx”、“上下文注入 · time-context”）仍然可见！
						// 只保留落在标题栏长度范围内的选中文字高亮，裁掉已卸载隐藏的展开体部分；一旦整段起点都在展开体里（s >= headerLen），则自动为空不误画。
						const scan = getRowScan(row, rowScanMemo);
						const headerLen = scan.full.length;
						if (entry.isFirst && anchor.inBody === true) {
							continue;
						}
						if (s >= headerLen) {
							continue;
						}
						e = Math.min(e, headerLen);
					} else if (!entry.isLast && compactQuoteForCross !== "") {
						// 保护：跨条选区经过某个折叠行（如“编辑”卡片）时，若划选当时它处于收起态（只选了标题，没选展开体），
						// 之后用户把它展开时，绝对不能把当初未选中的整块展开体全部涂蓝！
						// 必须检查 quote 里“紧跟该行标题之后”的文字是否真的匹配该行展开体开头，防止相邻两张编辑同一文件的卡片互相误判！
						const discHeader = typeof row.querySelector === "function"
							? (row.querySelector("[data-disclosure-row]") || row.querySelector("summary"))
							: null;
						if (discHeader !== null && typeof row.contains === "function" && row.contains(discHeader)) {
							const rowScan = getRowScan(row, rowScanMemo);
							const headerScan = getRowScan(discHeader, rowScanMemo);
							const headerLen = headerScan.full.length;
							const startedInBody = entry.isFirst && (anchor.inBody === true || s >= headerLen);
							if (!startedInBody && headerLen > 0 && rowScan.full.length > headerLen + 4) {
								const selectedHeader = headerScan.full.slice(Math.min(s, headerLen));
								const compactHeader = stripAllWhitespaceMap(selectedHeader).text;
								const bodyTail = rowScan.full.slice(headerLen);
								const compactBody = stripAllWhitespaceMap(bodyTail).text;
								const bodyProbe = compactBody.slice(0, Math.min(16, compactBody.length));
								const bodyProbeNoDigits = compactBody.replace(/[0-9]+/gu, "").slice(0, 14);
								let bodySelected = false;
								if (compactHeader !== "" && compactQuoteForCross.includes(compactHeader)) {
									const headCheckLen = Math.min(8, bodyProbe.length);
									const headCheckNoDigLen = Math.min(8, bodyProbeNoDigits.length);
									let pos = compactQuoteForCross.indexOf(compactHeader);
									while (pos !== -1) {
										const afterHeader = compactQuoteForCross.slice(pos + compactHeader.length);
										const afterNoLeadDigits = afterHeader.replace(/^[0-9]+/u, "");
										if (
											(headCheckLen > 0 && afterHeader.startsWith(bodyProbe.slice(0, headCheckLen)))
											|| (headCheckNoDigLen > 0 && afterNoLeadDigits.startsWith(bodyProbeNoDigits.slice(0, headCheckNoDigLen)))
										) {
											bodySelected = true;
											break;
										}
										pos = compactQuoteForCross.indexOf(compactHeader, pos + 1);
									}
								} else if (bodyProbe.length >= 10) {
									bodySelected = compactQuoteForCross.includes(bodyProbe);
								}
								if (!bodySelected) {
									if (s >= headerLen) continue;
									e = Math.min(e, headerLen);
								}
							}
						}
					}
					const pinStart = entry.isFirst && !entry.isGroupHeader;
					const pinEnd = entry.isLast && !closed;
					if (pinStart && typeof quote === "string" && quote !== "") {
						const calibrated = calibrateCrossRowStartOffset(targetEl, s, e, quote, rowScanMemo);
						if (calibrated === null) return null;
						s = calibrated;
					}
					if (pinEnd && typeof quote === "string" && quote !== "") {
						const calibrated = calibrateCrossRowEndOffset(targetEl, e, quote, rowScanMemo);
						if (calibrated === null) return null;
						e = calibrated;
					}
					const range = rangeFromRowSlice(targetEl, s, e, rowScanMemo);
					if (range !== null) out.push({ row: row, range: range, wasClosed: closed, pinStart: pinStart, pinEnd: pinEnd });
					else if (pinStart || pinEnd) return null;
				}
				if (crossFoldSnapshot.length > 0) out.foldSnapshot = crossFoldSnapshot;
				out.spanSnapshot = spanSnapshot;
				return verifyCrossSegments(out, quote, rowScanMemo);
			}
			const row = findRowForAnchor(root, anchor, quote);
			if (row === null || isRowHiddenOrCollapsed(row)) return null;
			const target = row;
			const foldToggles = headTailFoldToggles(target);
			const allFolds = foldToggles.concat(searchGroupHeaders(target));
			// 分层编号：找回引用开头现在在行里的位置；被「其余 N 行」或文件分组藏起来时直接知道是哪个按钮。
			let located = anchor;
			let hiddenBy = null;
			if (anchor !== null && anchor !== undefined && typeof anchor === "object" && anchor.path !== undefined && anchor.path !== null) {
				const found = resolveBlockPath(target, anchor.path, rowScanMemo);
				if (found !== null && found.hidden !== undefined) hiddenBy = found.hidden;
				else if (found !== null) located = Object.assign({}, anchor, { start: found.start, pathStart: true });
				else located = Object.assign({}, anchor, { pathLost: true });
			}
			const range = hiddenBy === null ? rangeForQuote(target, quote, located === null || located === undefined ? 1 : located, rowScanMemo) : null;
			if (range !== null) {
				const single = [{ row: target, range: range, wasClosed: isRowDisclosureClosed(target) }];
				if (allFolds.length > 0) single.foldSnapshot = foldSnapshotOf(allFolds);
				return single;
			}
			if (hiddenBy !== null) {
				// 引用开头被藏起来了：引用后半截可能还露在折叠后面（按原来的偏移去对），对不上就只把角标挂到这个按钮上。
				const savedStart = Number.isSafeInteger(anchor.start) && anchor.start >= 0 ? anchor.start : null;
				const result = savedStart === null ? null : foldAwareRowPieces(target, quote, "single", savedStart, anchor, rowScanMemo);
				const out = result !== null && result.hiddenBy !== null ? segmentsFromFoldPieces(target, result, rowScanMemo) : [];
				out.foldHidden = result !== null && result.hiddenBy !== null ? result.hiddenBy : hiddenBy;
				out.foldMismatch = result !== null && result.hiddenBy !== null ? result.flip : [hiddenBy];
				out.foldRow = target;
				out.foldSnapshot = foldSnapshotOf(allFolds);
				return out;
			}
			if (allFolds.length === 0 || located === null || located === undefined || typeof located !== "object") return null;
			const savedStart = Number.isSafeInteger(located.start) && located.start >= 0 ? located.start : null;
			if (savedStart !== null) {
				const result = foldAwareRowPieces(target, quote, "single", savedStart, located, rowScanMemo);
				if (result !== null) {
					const out = segmentsFromFoldPieces(target, result, rowScanMemo);
					if (result.hiddenBy !== null) out.foldHidden = result.hiddenBy;
					out.foldMismatch = result.flip;
					if (Array.isArray(result.others) && result.others.length > 0) out.foldCandidates = result.others;
					out.foldRow = target;
					out.foldSnapshot = foldSnapshotOf(allFolds);
					return out;
				}
			}
			return null;
		}

		/** 判断一个节点是否本身就是带滚动裁剪的内层小滚动盒（仅匹配 overflow: auto/scroll，天然排除动画期间临时的 overflow: hidden 裁剪壳）。 */
		function isInnerScrollContainer(el, stopAt) {
			if (el === null || el === undefined || el.nodeType !== 1 || el === stopAt) return false;
			const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
			if (tag === "TABLE" || tag === "THEAD" || tag === "TBODY" || tag === "TFOOT" || tag === "TR") return false;
			if (el.hasAttribute && (el.hasAttribute("data-conversation-scroll") || el.hasAttribute("data-chat-flow"))) return false;
			if (el.hasAttribute && el.hasAttribute("data-step-process-body")) return true;
			if (typeof getComputedStyle === "function") {
				try {
					const st = getComputedStyle(el);
					const ox = String(st.overflowX || "");
					const oy = String(st.overflowY || "");
					const scrollableY = /(auto|scroll)/u.test(oy) && (Number(el.scrollHeight) || 0) > (Number(el.clientHeight) || 0) + 1;
					const scrollableX = /(auto|scroll)/u.test(ox) && (Number(el.scrollWidth) || 0) > (Number(el.clientWidth) || 0) + 1;
					if (scrollableY || scrollableX) return true;
				} catch (error) {
					// 忽略样式读取异常
				}
			}
			const sh = Number(el.scrollHeight) || 0;
			const ch = Number(el.clientHeight) || 0;
			const sw = Number(el.scrollWidth) || 0;
			const cw = Number(el.clientWidth) || 0;
			if ((ch > 0 && sh > ch + 1) || (cw > 0 && sw > cw + 1)) {
				if (el.hasAttribute && (el.hasAttribute("data-context-injection-body") || el.hasAttribute("data-qctx-scroll"))) return true;
			}
			return false;
		}

		function findNearestInnerScrollbox(node, stopAt) {
			let cur = node === null || node === undefined ? null : (node.nodeType === 1 ? node : node.parentElement);
			while (cur !== null && cur !== undefined && cur !== stopAt) {
				if (isInnerScrollContainer(cur, stopAt)) return cur;
				cur = cur.parentElement;
			}
			return null;
		}

		/** 仅当存在挂载于滚动目标外层祖先上的标注层（如跨容器退回外层，或内层滚动盒挂在子单元格/被外层裁剪）时，滚动该内层框才需重算。 */
		function shouldResyncMarksForInnerScroll(target) {
			if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return true;
			for (const group of Array.from(document.querySelectorAll(".qctx-pending-group"))) {
				const layer = group.parentElement;
				const host = layer === null ? null : layer.parentElement;
				if (host !== null && host !== target && typeof host.contains === "function" && host.contains(target)) {
					return true;
				}
				// 反向也需重算：当标注层挂在内层 [data-step-process-content] 或 grid 单元格（位于 target 内部）时，
				// 若它内部又被某个祖先裁剪盒裁过（或需要更新裁剪边界），在 target 滚动时应重算！
				if (host !== null && host !== target && typeof target.contains === "function" && target.contains(host)) {
					return true;
				}
			}
			return false;
		}

		/** 返回某容器作为绝对定位包含块时，其视觉边框盒左上角到内部滚动坐标系原点的偏移。 */
		function containerOriginMetrics(container, rect) {
			const clientLeft = Number(container.clientLeft) || 0;
			const clientTop = Number(container.clientTop) || 0;
			const scrollLeft = Number(container.scrollLeft) || 0;
			const scrollTop = Number(container.scrollTop) || 0;
			return {
				left: rect.left + clientLeft - scrollLeft,
				top: rect.top + clientTop - scrollTop,
			};
		}

		/**
		 * 检验已缓存的 Range 是否仍然指向真实挂载且未被折叠卸载/语法高亮替换的文本节点：
		 * 折叠组件收起再展开、或 ReadBlock 异步完成 Shiki 着色时，原文本节点会被卸载替换为多个 <span> token，
		 * 浏览器会自动把旧 Range 的 endContainer/endOffset 偷偷折叠到剩余祖先节点或上一行末尾——
		 * 尽管 startContainer/endContainer 仍 isConnected === true，但范围内容已经萎缩！
		 * 因此必须同时记录并校验 range 缓存时的端点引用与文本快照（seg.snapshotText）。
		 */
		function isCachedRangeLive(seg, column, root) {
			if (seg === null || seg === undefined || seg.row === null || seg.range === null) return false;
			if (isRowHiddenOrCollapsed(seg.row)) return false;
			if (seg.wasClosed !== isRowDisclosureClosed(seg.row)) return false;
			const ownerScope = root || column;
			if (ownerScope !== null && typeof ownerScope.contains === "function" && !ownerScope.contains(seg.row)) return false;
			const sc = seg.range.startContainer;
			const ec = seg.range.endContainer;
			if (seg.origStartContainer !== undefined && (sc !== seg.origStartContainer || seg.range.startOffset !== seg.origStartOffset)) return false;
			if (seg.origEndContainer !== undefined && (ec !== seg.origEndContainer || seg.range.endOffset !== seg.origEndOffset)) return false;
			if (sc !== undefined && sc !== null) {
				if (sc.isConnected === false) return false;
				if (typeof seg.row.contains === "function" && !seg.row.contains(sc)) return false;
				if (closestFrom(sc, "[hidden]") !== null || isInsideClosedDetails(sc)) return false;
			}
			if (ec !== undefined && ec !== null) {
				if (ec.isConnected === false) return false;
				if (typeof seg.row.contains === "function" && !seg.row.contains(ec)) return false;
				if (closestFrom(ec, "[hidden]") !== null || isInsideClosedDetails(ec)) return false;
			}
			if (typeof seg.snapshotText === "string" && typeof seg.range.toString === "function") {
				try {
					if (seg.range.toString() !== seg.snapshotText) return false;
				} catch (error) {
					return false;
				}
			}
			if (typeof seg.range.getBoundingClientRect === "function") {
				const box = seg.range.getBoundingClientRect();
				if (box === null || box === undefined || !(box.width > 0 || box.height > 0)) return false;
				// 位置签名用：原文在页面上挪了位置才需要重画。
				seg.liveBox = box;
			}
			return true;
		}

		/** 校验跨条引用跨度内的所有行是否仍保持当初缓存时的展开/收起与挂载状态。 */
		function isCachedEntryLive(cached, column, root) {
			if (cached === undefined || cached === null || !Array.isArray(cached.segs)) return false;
			// 原文整段藏在折叠里（只在折叠按钮上挂角标）：没有分段，只要折叠状态没变就仍然有效。
			if (cached.segs.length === 0) {
				const hiddenBy = cached.segs.foldHidden;
				if (hiddenBy === undefined || hiddenBy === null || hiddenBy.isConnected === false || !Array.isArray(cached.foldSnapshot)) return false;
			}
			if (Array.isArray(cached.foldSnapshot)) {
				for (const snap of cached.foldSnapshot) {
					if (snap.el === null || snap.el.isConnected === false) return false;
					if (snap.el.getAttribute("aria-expanded") !== snap.expanded) return false;
				}
			}
			if (!cached.segs.every((seg) => isCachedRangeLive(seg, column, root))) return false;
			if (Array.isArray(cached.spanSnapshot)) {
				const ownerScope = root || column;
				for (const snap of cached.spanSnapshot) {
					if (snap.row === null || snap.row.isConnected === false) return false;
					if (ownerScope !== null && typeof ownerScope.contains === "function" && !ownerScope.contains(snap.row)) return false;
					const visTarget = snap.targetEl !== undefined && snap.targetEl !== null ? snap.targetEl : snap.row;
					if (isRowHiddenOrCollapsed(visTarget) !== snap.hidden) return false;
					if (isRowDisclosureClosed(snap.row) !== snap.closed) return false;
					if ((snap.row.textContent || "").length !== snap.textLen) return false;
				}
			}
			return true;
		}

		/**
		 * 沿着 range 起止点向上寻找最贴近的内层滚动容器；
		 * 注意：当目标滚动盒是 CSS Grid（如两列 IN/OUT 面板）或 Flex 横排时，
		 * 不能把 .qctx-flow-layer 作为额外子项直接塞进 Grid/Flex，否则会抢占网格列；
		 * 此时优先放入 range 所在的网格单元格子容器，或退回外层块级容器并由裁剪函数保护视口边界。
		 */
		function resolveMarkContainer(row, defaultColumn, range) {
			const todoPanel = closestFrom(row, '[data-testid="todo-panel"]');
			if (todoPanel !== null) {
				return todoPanel;
			}
			// 避免 CSS content-visibility: auto（自带 contain: paint）对非滚动块外部上浮角标的裁剪：
			// 仅当文本真正在可滚动的小盒子（开启滚动的 [data-step-process-body]、>141px 的上下文注入、>224px 的超长终端输出等）内部时才挂入该内层滚动盒；
			// 其余普通非滚动折叠体一律统一挂在外层主 [data-chat-flow]！
			const col = closestFrom(row, "[data-chat-flow]") || defaultColumn;
			const anchorNode = range !== null && range !== undefined && range.startContainer !== undefined
				? range.startContainer
				: row;
			const endNode = range !== null && range !== undefined && range.endContainer !== undefined
				? range.endContainer
				: anchorNode;
			const startScroll = findNearestInnerScrollbox(anchorNode, col);
			if (startScroll !== null) {
				const endScroll = endNode === anchorNode ? startScroll : findNearestInnerScrollbox(endNode, col);
				if (endScroll === startScroll) {
					if (startScroll.hasAttribute && startScroll.hasAttribute("data-step-process-body")) {
						// 注意：如果 [data-step-process-body] 当前并未产生内部滚动（expandedBody 模式 overflow: visible），直接挂最外层主 [data-chat-flow] 更稳妥！
						const bodyScrollable = (Number(startScroll.scrollHeight) || 0) > (Number(startScroll.clientHeight) || 0) + 2;
						if (bodyScrollable) {
							const content = startScroll.querySelector("[data-step-process-content]");
							if (content !== null && (typeof content.contains !== "function" || content.contains(anchorNode))) {
								return content;
							}
							return startScroll;
						}
					} else {
						if (typeof getComputedStyle === "function") {
							try {
								const disp = String(getComputedStyle(startScroll).display || "");
								if (disp === "grid" || disp === "inline-grid") {
									let cell = anchorNode.nodeType === 1 ? anchorNode : anchorNode.parentElement;
									while (cell !== null && cell.parentElement !== null && cell.parentElement !== startScroll) {
										cell = cell.parentElement;
									}
									if (
										cell !== null &&
										cell.parentElement === startScroll &&
										(typeof cell.contains !== "function" || cell.contains(endNode))
									) {
										return cell;
									}
								}
							} catch (error) {}
						}
						return startScroll;
					}
				}
			}
			// 若外层存在真正开启了内部滚动的 [data-step-process-body]，只有当 range 起止点都在该 body 内部时才挂进它的 [data-step-process-content]；
			// 若 range 在标题或跨出 body，挂在外层主 [data-chat-flow] 并由 clipRectsToAncestorScrollboxes 分轴裁剪！
			const stepBody = closestFrom(row, "[data-step-process-body]");
			if (
				stepBody !== null
				&& (Number(stepBody.scrollHeight) || 0) > (Number(stepBody.clientHeight) || 0) + 2
				&& (typeof stepBody.contains !== "function" || (stepBody.contains(anchorNode) && stepBody.contains(endNode)))
			) {
				const stepContent = stepBody.querySelector("[data-step-process-content]");
				if (stepContent !== null) return stepContent;
				return stepBody;
			}
			const rootHost = closestFrom(row, CONTENT_SELECTOR);
			const topFlow = rootHost !== null && typeof rootHost.querySelector === "function" ? rootHost.querySelector("[data-chat-flow]") : null;
			return topFlow || col;
		}

		/** 分轴判断某祖先是否真正产生了内容溢出且样式会裁剪该轴（不误裁未溢出的圆角/卡片容器，也覆盖宽表 overflow-x:hidden 与代码块 overflow-x:auto）。 */
		function clipAxesOf(el) {
			if (el === null || el === undefined || el.nodeType !== 1) return null;
			if (el.hasAttribute && (el.hasAttribute("data-conversation-scroll") || el.hasAttribute("data-chat-flow"))) return null;
			const sh = Number(el.scrollHeight) || 0;
			const ch = Number(el.clientHeight) || 0;
			const sw = Number(el.scrollWidth) || 0;
			const cw = Number(el.clientWidth) || 0;
			const overflowsY = ch > 0 && sh > ch + 2;
			const overflowsX = cw > 0 && sw > cw + 2;
			if (!overflowsY && !overflowsX) return null;
			if (el.hasAttribute && (el.hasAttribute("data-step-process-body") || el.hasAttribute("data-context-injection-body") || el.hasAttribute("data-qctx-scroll"))) {
				return { clipX: overflowsX, clipY: overflowsY };
			}
			if (typeof getComputedStyle !== "function") return null;
			try {
				const style = getComputedStyle(el);
				const ox = String(style.overflowX || style.overflow || "").toLowerCase();
				const oy = String(style.overflowY || style.overflow || "").toLowerCase();
				const clipX = overflowsX && /(auto|scroll|hidden|clip)/u.test(ox);
				const clipY = overflowsY && /(auto|scroll|hidden|clip)/u.test(oy);
				return (clipX || clipY) ? { clipX: clipX, clipY: clipY } : null;
			} catch (error) {
				return null;
			}
		}

		/** 计算一段高亮矩形落在所属滚动/溢出裁剪祖先视口内的可见裁剪框（逐条矩形按其真实归属节点 _node 分轴裁剪，跨标题与内层滚动代码块时互不误伤且绝不越出块外）。 */
		function clipRectsToAncestorScrollboxes(rects, range, hostContainer) {
			if (!Array.isArray(rects) || rects.length === 0 || range === null || range === undefined) return rects;
			const startNode = range.startContainer !== undefined ? range.startContainer : hostContainer;
			if (startNode === null || startNode === undefined) return rects;
			const ancestorBoxCache = new Map();
			const boxesForNode = (seed) => {
				const startEl = seed === null || seed === undefined ? null : (seed.nodeType === 1 ? seed : seed.parentElement);
				if (startEl === null || startEl === undefined) return [];
				if (ancestorBoxCache.has(startEl)) return ancestorBoxCache.get(startEl);
				const boxes = [];
				let cur = startEl;
				while (cur !== null && cur !== undefined && cur !== hostContainer && cur !== document.body) {
					const axes = clipAxesOf(cur);
					if (axes !== null && typeof cur.getBoundingClientRect === "function") {
						const r = cur.getBoundingClientRect();
						if (r !== null && r.width > 0 && r.height > 0) {
							const cl = Number(cur.clientLeft) || 0;
							const ct = Number(cur.clientTop) || 0;
							const cw = Number(cur.clientWidth) > 0 ? Number(cur.clientWidth) : r.width - cl;
							const ch = Number(cur.clientHeight) > 0 ? Number(cur.clientHeight) : r.height - ct;
							boxes.push({
								left: axes.clipX ? r.left + cl : -Infinity,
								top: axes.clipY ? r.top + ct : -Infinity,
								right: axes.clipX ? r.left + cl + cw : Infinity,
								bottom: axes.clipY ? r.top + ct + ch : Infinity,
							});
						}
					}
					cur = cur.parentElement;
				}
				ancestorBoxCache.set(startEl, boxes);
				return boxes;
			};

			// 优先按每条矩形携带的 _node 精确裁剪（textNodeRectsForRange 产出的每行矩形都带有 _node），
			// 标题行只受标题外层祖先裁剪，代码块内各行只受代码块自身滚动盒及外层滚动盒裁剪！
			const hasPerRectNode = rects.some((rect) => rect !== null && rect !== undefined && rect._node !== undefined && rect._node !== null);
			if (hasPerRectNode) {
				const clipped = [];
				for (const rect of rects) {
					const boxes = boxesForNode(rect._node || startNode);
					let left = rect.left;
					let top = rect.top;
					let right = rect.right;
					let bottom = rect.bottom;
					for (const box of boxes) {
						left = Math.max(left, box.left);
						top = Math.max(top, box.top);
						right = Math.min(right, box.right);
						bottom = Math.min(bottom, box.bottom);
					}
					if (right > left + 0.5 && bottom > top + 0.5) {
						clipped.push({ left, top, right, bottom, width: right - left, height: bottom - top, _seq: rect._seq, _seqRight: Number.isFinite(rect._seqRight) ? Math.min(right, rect._seqRight) : undefined });
					}
				}
				return clipped;
			}

			// 兜底（无 _node 时，例如超长 Range 回退原生 getClientRects）：合并 startNode 与 endNode 滚动祖先，对位于代码块内的矩形应用 endBoxes
			const clipBoxes = boxesForNode(startNode);
			if (range.endContainer !== undefined && range.endContainer !== null && range.endContainer !== startNode) {
				const endBoxes = boxesForNode(range.endContainer).filter((box) => !clipBoxes.some((b) => Math.abs(b.left - box.left) < 1 && Math.abs(b.top - box.top) < 1 && Math.abs(b.right - box.right) < 1 && Math.abs(b.bottom - box.bottom) < 1));
				if (endBoxes.length > 0) {
					const headerBottom = startNode.parentElement && typeof startNode.parentElement.getBoundingClientRect === "function"
						? startNode.parentElement.getBoundingClientRect().bottom
						: -Infinity;
					const out = [];
					for (const rect of rects) {
						let left = rect.left;
						let top = rect.top;
						let right = rect.right;
						let bottom = rect.bottom;
						for (const box of clipBoxes) {
							left = Math.max(left, box.left);
							top = Math.max(top, box.top);
							right = Math.min(right, box.right);
							bottom = Math.min(bottom, box.bottom);
						}
						if (rect.top >= headerBottom - 1) {
							for (const box of endBoxes) {
								left = Math.max(left, box.left);
								top = Math.max(top, box.top);
								right = Math.min(right, box.right);
								bottom = Math.min(bottom, box.bottom);
							}
						}
						if (right > left + 0.5 && bottom > top + 0.5) {
							out.push({ left, top, right, bottom, width: right - left, height: bottom - top, _seq: rect._seq, _seqRight: Number.isFinite(rect._seqRight) ? Math.min(right, rect._seqRight) : undefined });
						}
					}
					return out;
				}
			}
			if (clipBoxes.length === 0) return rects;
			const clipped = [];
			for (const rect of rects) {
				let left = rect.left;
				let top = rect.top;
				let right = rect.right;
				let bottom = rect.bottom;
				for (const box of clipBoxes) {
					left = Math.max(left, box.left);
					top = Math.max(top, box.top);
					right = Math.min(right, box.right);
					bottom = Math.min(bottom, box.bottom);
				}
				if (right > left + 0.5 && bottom > top + 0.5) {
					clipped.push({ left, top, right, bottom, width: right - left, height: bottom - top, _seq: rect._seq, _seqRight: Number.isFinite(rect._seqRight) ? Math.min(right, rect._seqRight) : undefined });
				}
			}
			return clipped;
		}

		const pendingMarkState = {
			raf: null,
			settleTimers: [],
			retryTimer: null,
			retryStep: 0,
			resizeObserver: null,
			observedColumn: null,
			observedScroller: null,
			observedRows: new Set(),
			mountedGroups: new Set(),
			lastColumnWidth: 0,
			lastScrollerWidth: 0,
			lastSignature: "",
			unresolvedCount: 0,
			rangeCache: new Map(),
			/** 上次画出的角标数，签名短路时用来核对。 */
			drawnBadges: 0,
			/** 有暂时找不到的条目时，节流的强制重画探测。 */
			probeTimer: null,
			lastProbeAt: 0,
		};

		function clearPendingSettleTimers() {
			for (const t of pendingMarkState.settleTimers) clearTimeout(t);
			pendingMarkState.settleTimers.length = 0;
		}

		function clearPendingRetryTimer() {
			if (pendingMarkState.retryTimer !== null) {
				clearTimeout(pendingMarkState.retryTimer);
				pendingMarkState.retryTimer = null;
			}
			if (pendingMarkState.probeTimer !== null) {
				clearTimeout(pendingMarkState.probeTimer);
				pendingMarkState.probeTimer = null;
			}
			pendingMarkState.retryStep = 0;
		}

		/** 页面结构变化时，若有暂时找不到的条目，最多每 250ms 强制重画一次去找它们（例如切回会话后行陆续挂载）。 */
		const UNRESOLVED_PROBE_MS = 250;
		function probeUnresolvedSoon() {
			if (pendingMarkState.probeTimer !== null) return;
			const wait = Math.max(0, UNRESOLVED_PROBE_MS - (Date.now() - pendingMarkState.lastProbeAt));
			pendingMarkState.probeTimer = setTimeout(() => {
				pendingMarkState.probeTimer = null;
				pendingMarkState.lastProbeAt = Date.now();
				schedulePendingMarks(true);
			}, wait);
		}

		function disconnectPendingMarkObserver() {
			if (pendingMarkState.resizeObserver !== null) {
				pendingMarkState.resizeObserver.disconnect();
				pendingMarkState.resizeObserver = null;
			}
			clearPendingSettleTimers();
			clearPendingRetryTimer();
			pendingMarkState.observedColumn = null;
			pendingMarkState.observedScroller = null;
			pendingMarkState.observedRows.clear();
			pendingMarkState.lastColumnWidth = 0;
			pendingMarkState.lastScrollerWidth = 0;
			pendingMarkState.lastSignature = "";
		}

		function schedulePendingMarks(force) {
			if (force === true) pendingMarkState.lastSignature = "";
			if (pendingMarkState.raf !== null) return;
			const schedule = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
			pendingMarkState.raf = schedule(() => {
				pendingMarkState.raf = null;
				renderPendingMarks();
			});
		}

		/** 侧栏开闭/折叠展开过渡动画期间与结束后的多帧稳定校准，彻底防止折叠重挂载或过渡延迟导致漏画。 */
		function scheduleSettledPendingMarks() {
			schedulePendingMarks(true);
			clearPendingSettleTimers();
			for (const delay of [40, 120, 260, 480]) {
				pendingMarkState.settleTimers.push(
					setTimeout(() => {
						schedulePendingMarks(true);
					}, delay)
				);
			}
		}

		/** 切回会话或折叠收起期间存在未可见待发引用时，做轻量退避重试；若因用户手动折叠暂不可见则静默等待下次展开事件。 */
		function scheduleUnresolvedRetry() {
			if (pendingMarkState.retryTimer !== null) return;
			const delays = [50, 140, 320, 700, 1400];
			if (pendingMarkState.retryStep >= delays.length) return;
			const delay = delays[pendingMarkState.retryStep];
			pendingMarkState.retryStep += 1;
			pendingMarkState.retryTimer = setTimeout(() => {
				pendingMarkState.retryTimer = null;
				schedulePendingMarks(true);
			}, delay);
		}

		const LAYOUT_TRANSITION_PROPS = new Set([
			"width", "min-width", "max-width", "height", "min-height", "max-height",
			"flex", "flex-basis",
			"margin", "margin-top", "margin-bottom", "margin-left", "margin-right",
			"padding", "padding-top", "padding-bottom", "padding-left", "padding-right",
			"left", "right", "top", "bottom", "transform",
			"grid-template-columns", "grid-template-rows",
		]);

		/** 已画出高亮的消息行。 */
		function highlightedRows() {
			const rows = new Set();
			for (const entry of pendingMarkState.rangeCache.values()) {
				if (entry === null || entry === undefined || !Array.isArray(entry.segs)) continue;
				for (const seg of entry.segs) if (seg !== null && seg !== undefined && seg.row) rows.add(seg.row);
			}
			return rows;
		}

		/** 淡入淡出的元素里有没有高亮着的字。 */
		function fadeTouchesHighlight(el) {
			if (el === null || el === undefined || typeof el.contains !== "function") return false;
			for (const entry of pendingMarkState.rangeCache.values()) {
				if (entry === null || entry === undefined || !Array.isArray(entry.segs)) continue;
				for (const seg of entry.segs) {
					const range = seg === null || seg === undefined ? null : seg.range;
					if (range === null || range === undefined) continue;
					if (el.contains(range.startContainer) || el.contains(range.endContainer)) return true;
					if (typeof range.intersectsNode === "function") {
						try {
							if (range.intersectsNode(el)) return true;
						} catch (error) {
							// 判断失败时按无关处理
						}
					}
				}
			}
			return false;
		}

		function highlightedRowContaining(node) {
			if (node === null || node === undefined || pendingMarkState.rangeCache.size === 0) return null;
			for (const row of highlightedRows()) {
				if (typeof row.contains === "function" && row.contains(node)) return row;
			}
			return null;
		}

		/*
		 * 鼠标进出有高亮的消息时重画。DSH 消息下面那一行（时间、用量）只在鼠标放在这条消息上时显示，靠 opacity 淡入淡出，
		 * 淡出时还占着位置；看不见的字不画高亮（isTransparentText），所以显隐变了要重画一次。
		 * 淡入淡出有过渡时等过渡结束（transitionend）；主题去掉过渡时靠这里的延时补画。
		 */
		const marksHover = { row: null, timers: [] };
		function onMarksHoverChange(event) {
			if (pendingMarkState.rangeCache.size === 0) return;
			const toward = event.type === "pointerout" ? event.relatedTarget : event.target;
			// 指针进出角标、提示框这些插件自己的界面：不算离开消息，不重画。
			if (toward !== null && toward !== undefined && closestFrom(toward, "[data-qctx]") !== null) return;
			const row = highlightedRowContaining(toward === undefined ? null : toward);
			if (row === marksHover.row) return;
			marksHover.row = row;
			for (const timer of marksHover.timers) clearTimeout(timer);
			marksHover.timers.length = 0;
			schedulePendingMarks(true);
			for (const delay of [120, 320]) marksHover.timers.push(setTimeout(() => schedulePendingMarks(true), delay));
		}

		function onGlobalLayoutTransitionEnd(event) {
			const property = event.propertyName ? String(event.propertyName) : "";
			if (property === "opacity" || property === "visibility") {
				const target = event.target;
				// 只有淡入淡出的那一块里有高亮的字时才重画；同一条消息里别的按钮（代码块的复制按钮等）淡入淡出不管。
				if (target !== null && target !== undefined && closestFrom(target, "[data-qctx]") === null && fadeTouchesHighlight(target)) {
					schedulePendingMarks(true);
				}
				return;
			}
			if (pendingMarkState.observedColumn === null && pendingMarkState.unresolvedCount === 0) {
				let anyPending = false;
				for (const list of draftQuotes.values()) {
					if (list.length > 0) { anyPending = true; break; }
				}
				if (!anyPending) return;
			}
			const target = event.target;
			if (target !== null && target !== undefined && closestFrom(target, "[data-qctx]") !== null) return;
			if (event.propertyName && !LAYOUT_TRANSITION_PROPS.has(String(event.propertyName))) return;
			scheduleSettledPendingMarks();
		}

		function clearAllPendingMarkNodes() {
			hideBadgeTooltip();
			pendingMarkState.lastSignature = "";
			pendingMarkState.mountedGroups.clear();
			if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
			for (const group of Array.from(document.querySelectorAll(".qctx-pending-group"))) {
				const parent = group.parentElement;
				group.remove();
				cleanupEmptyFlowLayer(parent);
			}
		}

		/** 优先从当前页面实际挂载的会话容器定位可见会话，避免切会话后误读后台旧会话 ID。 */
		function resolveVisibleSessionForMarks(knownLiveSessions) {
			const candidates = [];
			if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
				for (const host of Array.from(document.querySelectorAll(CONTENT_SELECTOR))) {
					if (host.hasAttribute && host.hasAttribute("hidden")) continue;
					if (host.getAttribute && host.getAttribute("aria-hidden") === "true") continue;
					const sid = host.getAttribute("data-conversation-session");
					if (typeof sid === "string" && sid !== "" && !candidates.includes(sid)) {
						candidates.push(sid);
					}
				}
			}
			if (knownLiveSessions instanceof Set) {
				for (const sid of knownLiveSessions) {
					if (typeof sid === "string" && sid !== "" && !candidates.includes(sid)) candidates.push(sid);
				}
			}
			if (candidates.length === 0) {
				for (const sid of sessions.keys()) {
					if (!candidates.includes(sid)) candidates.push(sid);
				}
			}
			for (const sid of candidates) {
				const list = quoteItemsOf(sid);
				if (list.length > 0) {
					return { sessionId: sid, items: list };
				}
			}
			return null;
		}

		/** 「… 其余 N 行」按钮文字的最后一个可见矩形与挂载容器，用来放被折叠藏起来的引用的角标。 */
		function foldToggleBadgePiece(button, row, column, ensureContainerOrigin) {
			if (typeof document === "undefined" || typeof document.createRange !== "function") return null;
			const nodes = collectTextNodes(button, []);
			if (nodes.length === 0) return null;
			const range = document.createRange();
			const last = nodes[nodes.length - 1];
			range.setStart(nodes[0], 0);
			range.setEnd(last, last.nodeValue === null ? 0 : last.nodeValue.length);
			const rawRects = normalizedLineRects(range);
			if (rawRects.length === 0) return null;
			const container = resolveMarkContainer(row, column, range);
			const containerOrigin = ensureContainerOrigin(container);
			if (containerOrigin === null) return null;
			const rects = clipRectsToAncestorScrollboxes(rawRects, range, container);
			if (rects.length === 0) return null;
			return { container: container, containerOrigin: containerOrigin, rect: badgeAnchorRect(rects) };
		}

		/**
		 * 在 [data-chat-flow] 内部绘制待发引用的常驻柔和圆角高亮与右上角动态序号角标：
		 * 1) 签名未变时 0.001ms 直接短路返回；
		 * 2) 同时观察滚动容器、消息列与被引用消息行尺寸变化 + 监听侧栏 transitionend 收敛重测；
		 * 3) 切回会话历史异步加载期间自动监听高度挂载并退避补画；
		 * 4) 先批量读取全部 Range 矩形，再单次批量写入 DOM，彻底消除多标注布局抖动。
		 */
		function renderPendingMarks(knownLiveSessions) {
			if (typeof document === "undefined") return;
			const target = resolveVisibleSessionForMarks(knownLiveSessions);
			if (target === null) {
				pendingMarkState.rangeCache.clear();
				clearAllPendingMarkNodes();
				disconnectPendingMarkObserver();
				pendingMarkState.unresolvedCount = 0;
				return;
			}
			const activeSessionId = target.sessionId;
			const activeItems = target.items;
			const root = transcriptRoot(activeSessionId);
			const column = root === null || typeof root.querySelector !== "function" ? null : root.querySelector("[data-chat-flow]");
			if (column === null) {
				// 刚切回该会话，ChatView 尚未把 [data-chat-flow] 挂进 DOM，启动退避重试
				clearAllPendingMarkNodes();
				pendingMarkState.unresolvedCount = activeItems.length;
				scheduleUnresolvedRetry();
				return;
			}
			const scroller = findChatScroller(column, root) || root;
			const colRect = typeof column.getBoundingClientRect === "function" ? column.getBoundingClientRect() : null;
			const scrollerRect = scroller !== null && typeof scroller.getBoundingClientRect === "function" ? scroller.getBoundingClientRect() : null;

			if (typeof ResizeObserver === "function" && (pendingMarkState.observedColumn !== column || pendingMarkState.observedScroller !== scroller)) {
				if (pendingMarkState.resizeObserver !== null) {
					pendingMarkState.resizeObserver.disconnect();
					pendingMarkState.resizeObserver = null;
				}
				pendingMarkState.observedRows.clear();
				pendingMarkState.observedColumn = column;
				pendingMarkState.observedScroller = scroller;
				pendingMarkState.lastColumnWidth = colRect ? Math.round(colRect.width) : 0;
				pendingMarkState.lastScrollerWidth = scrollerRect ? Math.round(scrollerRect.width) : 0;
				pendingMarkState.resizeObserver = new ResizeObserver(() => {
					if (pendingMarkState.observedColumn !== column || !column.isConnected) return;
					const cr = column.getBoundingClientRect();
					const sr = scroller !== null && scroller.isConnected && typeof scroller.getBoundingClientRect === "function" ? scroller.getBoundingClientRect() : null;
					const cw = Math.round(cr.width);
					const sw = sr ? Math.round(sr.width) : 0;
					const widthChanged = cw !== pendingMarkState.lastColumnWidth || sw !== pendingMarkState.lastScrollerWidth;
					pendingMarkState.lastColumnWidth = cw;
					pendingMarkState.lastScrollerWidth = sw;
					if (widthChanged) {
						// 宽度变化会让文字重新折行：清空重试计数并在多帧内稳定重画。
						pendingMarkState.retryStep = 0;
						scheduleSettledPendingMarks();
					} else {
						// 只是高度变化（流式输出、折叠展开）：原文挪了位置签名会变，没挪就不重画。
						schedulePendingMarks();
					}
				});
				pendingMarkState.resizeObserver.observe(column);
				if (scroller !== null && scroller !== column) {
					pendingMarkState.resizeObserver.observe(scroller);
				}
				if (root !== null && root !== column && root !== scroller) {
					pendingMarkState.resizeObserver.observe(root);
				}
			}

			if (colRect === null || colRect.width <= 0) {
				pendingMarkState.unresolvedCount = activeItems.length;
				scheduleUnresolvedRetry();
				return;
			}

			const colWidth = Math.round(colRect.width);
			const scrollerWidth = scrollerRect ? Math.round(scrollerRect.width) : 0;
			const colLeftRel = scrollerRect ? Math.round(colRect.left - scrollerRect.left) : 0;

			const liveIds = new Set(activeItems.map((it) => it.id));
			for (const cachedId of Array.from(pendingMarkState.rangeCache.keys())) {
				if (!liveIds.has(cachedId)) pendingMarkState.rangeCache.delete(cachedId);
			}
			let cachedRangeInvalidated = false;
			const liveCachedIds = new Set();
			for (const item of activeItems) {
				const cached = pendingMarkState.rangeCache.get(item.id);
				if (cached !== undefined) {
					if (cached.text === item.text && isCachedEntryLive(cached, column, root)) {
						liveCachedIds.add(item.id);
					} else {
						pendingMarkState.rangeCache.delete(item.id);
						cachedRangeInvalidated = true;
					}
				}
			}

			// 签名：会话、列宽、条目与批注，加上每条已缓存原文相对对话列的位置。
			// 不含列高——AI 流式输出时列高每帧都在变，但上面已画好的高亮并没有挪动。
			const boxKey = (box) => box === undefined || box === null
				? "?"
				: Math.round(box.left - colRect.left) + "," + Math.round(box.top - colRect.top) + "," + Math.round(box.width) + "," + Math.round(box.height);
			const positionKey = (item) => {
				if (!liveCachedIds.has(item.id)) return "-";
				const segs = pendingMarkState.rangeCache.get(item.id).segs;
				const keys = segs.map((seg) => boxKey(seg.liveBox));
				// 角标挂在折叠按钮上时，按钮挪了位置也要重画。
				if (segs.foldHidden !== undefined && segs.foldHidden !== null && typeof segs.foldHidden.getBoundingClientRect === "function") {
					keys.push("f" + boxKey(segs.foldHidden.getBoundingClientRect()));
				}
				return keys.join(";");
			};
			const nextSignature =
				activeSessionId + "|" + String(colWidth) + ":" + String(scrollerWidth) + ":" + String(colLeftRel) + "|" +
				activeItems.map((it, idx) => it.id + "#" + String(idx + 1) + ":" + (it.comment || "") + "@" + positionKey(it)).join("\u0001");

			// 已绘制的角标数必须等于上次画出的数目，才允许走签名短路：
			// 杜绝“1 条高亮仍存活，另 1 条折叠内的高亮被卸载重开后因签名相同而被跳过漏画”。
			let totalRenderedBadges = 0;
			let allMountedGroupsConnected = true;
			for (const g of pendingMarkState.mountedGroups) {
				if (g === null || g.isConnected !== true) {
					allMountedGroupsConnected = false;
					break;
				}
				if (typeof g.querySelectorAll === "function") {
					totalRenderedBadges += g.querySelectorAll(".qctx-pending-badge").length;
				}
			}

			// 暂时找不到的条目（如原文在收起的折叠里）不阻止短路：重新解析它们只能等折叠状态变化，
			// 那由强制重画（折叠属性变化、退避重试、节流探测）负责，不必每帧都做。
			if (
				!cachedRangeInvalidated &&
				pendingMarkState.lastSignature === nextSignature &&
				allMountedGroupsConnected &&
				totalRenderedBadges === pendingMarkState.drawnBadges
			) {
				return;
			}

			// 阶段一（纯读阶段，绝不修改任何 DOM，0 次强制同步重排）：
			const rowScanMemo = new Map();
			const byContainer = new Map();
			const containerOrigins = new Map();
			const ensureContainerOrigin = (container) => {
				if (containerOrigins.has(container)) return containerOrigins.get(container);
				const rect = typeof container.getBoundingClientRect === "function" ? container.getBoundingClientRect() : null;
				if (rect !== null && rect.width > 0) {
					const origin = containerOriginMetrics(container, rect);
					containerOrigins.set(container, origin);
					return origin;
				}
				return null;
			};

			let unresolved = 0;
			let rollingInFlight = false;
			for (let index = 0; index < activeItems.length; index += 1) {
				const item = activeItems[index];
				// 没有坐标的旧条目无从定位：不画，也不算待找。
				if (!isLocatableAnchor(item.anchor)) continue;
				let segs = null;
				const cached = liveCachedIds.has(item.id) ? pendingMarkState.rangeCache.get(item.id) : undefined;
				if (cached !== undefined) {
					segs = cached.segs;
				} else {
					pendingMarkState.rangeCache.delete(item.id);
					segs = resolveSegmentsForQuote(root, item.anchor, item.text, rowScanMemo);
					if (segs !== null) {
						for (const seg of segs) {
							if (seg !== null && seg.range !== null && seg.range !== undefined) {
								seg.origStartContainer = seg.range.startContainer;
								seg.origStartOffset = seg.range.startOffset;
								seg.origEndContainer = seg.range.endContainer;
								seg.origEndOffset = seg.range.endOffset;
								try {
									seg.snapshotText = typeof seg.range.toString === "function" ? seg.range.toString() : undefined;
								} catch (error) {
									seg.snapshotText = undefined;
								}
							}
						}
						pendingMarkState.rangeCache.set(item.id, {
							text: item.text,
							segs: segs,
							spanSnapshot: segs.spanSnapshot || null,
							foldSnapshot: segs.foldSnapshot || null,
						});
					} else if (pendingMarkState.resizeObserver !== null) {
						// 即使当前处于折叠收起态（resolve 返回 null），也把起点与终点外层折叠壳观察起来，一旦再次展开立即唤醒重画！
						const shellRow = findRowForAnchor(root, item.anchor, null);
						if (shellRow !== null && !pendingMarkState.observedRows.has(shellRow)) {
							pendingMarkState.observedRows.add(shellRow);
							pendingMarkState.resizeObserver.observe(shellRow);
						}
						if (isCrossRowAnchor(item.anchor)) {
							const endShell = findRowByKeys(root, item.anchor.endKey, item.anchor.endNodeKey);
							if (endShell !== null && !pendingMarkState.observedRows.has(endShell)) {
								pendingMarkState.observedRows.add(endShell);
								pendingMarkState.resizeObserver.observe(endShell);
							}
						}
					}
				}
				const curCached = pendingMarkState.rangeCache.get(item.id);
				if (curCached && Array.isArray(curCached.spanSnapshot) && pendingMarkState.resizeObserver !== null) {
					for (const snap of curCached.spanSnapshot) {
						if (snap.row !== null && !pendingMarkState.observedRows.has(snap.row)) {
							pendingMarkState.observedRows.add(snap.row);
							pendingMarkState.resizeObserver.observe(snap.row);
						}
					}
				}
				if (segs === null) {
					unresolved += 1;
					continue;
				}
				// 原文（或其中一段）被头尾折叠藏起来：序号角标挂到「… 其余 N 行」按钮上，每条引用仍只有一个角标。
				const foldBadge = segs.foldHidden !== undefined && segs.foldHidden !== null && segs.foldHidden.isConnected !== false
					? foldToggleBadgePiece(segs.foldHidden, segs.foldRow || segs.foldHidden, column, ensureContainerOrigin)
					: null;
				const pieces = [];
				for (const seg of segs) {
					if (pendingMarkState.resizeObserver !== null && !pendingMarkState.observedRows.has(seg.row)) {
						pendingMarkState.observedRows.add(seg.row);
						pendingMarkState.resizeObserver.observe(seg.row);
					}
					const animating = hasRunningFoldAnimation(seg.row, column);
					if (animating) {
						rollingInFlight = true;
					}
					const rawRects = normalizedLineRects(seg.range);
					// 最后一段还要算角标位置（淡出的字也算上）：整段都淡出时不画高亮，但角标照样挂在原处。
					const isLastSeg = seg === segs[segs.length - 1];
					const rawBadgeRects = isLastSeg ? badgeLineRects(seg.range) : [];
					if (rawRects.length === 0 && rawBadgeRects.length === 0) continue;
					const targetContainer = resolveMarkContainer(seg.row, column, seg.range);
					if (pendingMarkState.resizeObserver !== null && targetContainer !== column && !pendingMarkState.observedRows.has(targetContainer)) {
						pendingMarkState.observedRows.add(targetContainer);
						pendingMarkState.resizeObserver.observe(targetContainer);
					}
					if (hasRunningFoldAnimation(targetContainer, column)) {
						rollingInFlight = true;
					}
					const targetOrigin = ensureContainerOrigin(targetContainer);
					if (targetOrigin === null) continue;
					const clippedRects = animating
						? rawRects
						: clipRectsToAncestorScrollboxes(rawRects, seg.range, targetContainer);
					const clippedBadgeRects = !isLastSeg ? [] : animating
						? rawBadgeRects
						: clipRectsToAncestorScrollboxes(rawBadgeRects, seg.range, targetContainer);
					pieces.push({ container: targetContainer, containerOrigin: targetOrigin, rects: clippedRects, badgeRects: clippedBadgeRects });
				}
				const badgeAnchor = foldBadge !== null || pieces.some((p) => p.rects.length > 0 || p.badgeRects.length > 0)
					? foldBadge
					: clampedCardBadgePiece(segs, column, ensureContainerOrigin);
				if (pieces.length === 0 && badgeAnchor === null) {
					unresolved += 1;
					continue;
				}
				const nonEmptyPieces = pieces.filter((p) => p.rects.length > 0 || p.badgeRects.length > 0);
				if (nonEmptyPieces.length === 0 && badgeAnchor === null) {
					// 若因展开过渡中高度暂为 0 被裁空，标记为未稳定以便过渡结束后立即补画，绝不能锁死 lastSignature！
					if (rollingInFlight) {
						unresolved += 1;
					}
					continue;
				}
				if (badgeAnchor !== null) {
					let list = byContainer.get(badgeAnchor.container);
					if (list === undefined) {
						list = { container: badgeAnchor.container, origin: badgeAnchor.containerOrigin, entries: [] };
						byContainer.set(badgeAnchor.container, list);
					}
					list.entries.push({ item: item, num: index + 1, rects: [], withBadge: true, badgeRect: badgeAnchor.rect });
				}
				const lastPiece = badgeAnchor === null ? nonEmptyPieces[nonEmptyPieces.length - 1] : null;
				for (let pIdx = 0; pIdx < nonEmptyPieces.length; pIdx += 1) {
					const p = nonEmptyPieces[pIdx];
					let list = byContainer.get(p.container);
					if (list === undefined) {
						list = { container: p.container, origin: p.containerOrigin, entries: [] };
						byContainer.set(p.container, list);
					}
					list.entries.push({
						item: item,
						num: index + 1,
						rects: p.rects,
						badgeRects: p.badgeRects,
						withBadge: p === lastPiece,
					});
				}
			}

			// 清理不再需要待发层的旧容器（含内层小滚动区折叠收起后的残余）
			if (typeof document.querySelectorAll === "function") {
				for (const old of Array.from(document.querySelectorAll(".qctx-pending-group"))) {
					const oldLayer = old.parentElement;
					const oldContainer = oldLayer === null ? null : oldLayer.parentElement;
					if (oldContainer === null || !byContainer.has(oldContainer)) {
						old.remove();
						cleanupEmptyFlowLayer(oldLayer);
					}
				}
			}

			// 阶段二（分容器单次离线组装 + 一次性写入 DOM）：
			pendingMarkState.mountedGroups.clear();
			let drawnBadges = 0;
			for (const bucket of byContainer.values()) {
				const targetLayer = ensureFlowLayer(bucket.container);
				if (targetLayer === null) continue;
				let targetGroup = null;
				for (const child of Array.from(targetLayer.childNodes || [])) {
					if (child !== null && child.nodeType === 1 && child.className === "qctx-pending-group") {
						targetGroup = child;
						break;
					}
				}
				const baseOrigin = bucket.origin;
				const placedBadges = [];
				const outNodes = [];
				const drawnByItem = new Map();
				// 已经画着的角标按引用留着用：重画时只挪位置、改文字，不删掉重建。
				// 指针正停在角标上时，删掉重建会让它的悬停放大和批注提示消失又出现，看起来就是闪一下。
				const keptBadges = new Map();
				if (targetGroup !== null) {
					for (const child of Array.from(targetGroup.childNodes || [])) {
						if (child === null || child.nodeType !== 1 || child.className !== "qctx-pending-badge") continue;
						const id = child.getAttribute("data-item-id");
						if (typeof id === "string" && id !== "" && !keptBadges.has(id)) keptBadges.set(id, child);
					}
				}
				for (const entry of bucket.entries) {
					const { item, num, withBadge } = entry;
					const lineRects = mergeSameLineRects(entry.rects);
					const badgeLines = withBadge === true && Array.isArray(entry.badgeRects) && entry.badgeRects.length > 0
						? mergeSameLineRects(entry.badgeRects)
						: lineRects;
					if (lineRects.length === 0 && !entry.badgeRect && !(withBadge === true && badgeLines.length > 0)) continue;
					const previous = drawnByItem.get(item.id) || [];
					const rects = subtractRectsAgainst(lineRects, previous);
					if (rects.length > 0) drawnByItem.set(item.id, previous.concat(rects));
					for (const rect of rects) {
						const mark = document.createElement("div");
						mark.className = "qctx-pending-mark";
						mark.style.left = Math.round(rect.left - baseOrigin.left) + "px";
						mark.style.top = Math.round(rect.top - baseOrigin.top) + "px";
						mark.style.width = Math.max(1, Math.round(rect.width)) + "px";
						mark.style.height = Math.max(1, Math.round(rect.height)) + "px";
						outNodes.push(mark);
					}
					if (withBadge === true) {
						const tailRect = entry.badgeRect || badgeAnchorRect(badgeLines);
						const digits = String(num).length;
						const estWidth = Math.max(16, 10 + digits * 6);
						let badgeLeft = Math.round(tailRect.right - baseOrigin.left);
						const badgeTop = Math.round(tailRect.top - baseOrigin.top);
						while (placedBadges.some((b) => Math.abs(b.left - badgeLeft) < Math.max(b.width, estWidth) && Math.abs(b.top - badgeTop) < 12)) {
							badgeLeft += estWidth + 2;
						}
						placedBadges.push({ left: badgeLeft, top: badgeTop, width: estWidth });

						const tip = item.comment && item.comment.trim() !== ""
							? "#" + String(num) + " · " + item.comment.trim()
							: "#" + String(num);
						let badge = keptBadges.get(item.id);
						if (badge !== undefined) {
							keptBadges.delete(item.id);
						} else {
							badge = document.createElement("button");
							badge.type = "button";
							badge.className = "qctx-pending-badge";
							badge.setAttribute("data-qctx", "badge");
							badge.setAttribute("data-item-id", item.id);
							const targetSessionId = activeSessionId;
							const targetItemId = item.id;
							const own = badge;
							badge.addEventListener("pointerenter", (event) => {
								showBadgeTooltip(own, event);
							});
							badge.addEventListener("pointerleave", () => {
								hideBadgeTooltip(own);
							});
							badge.addEventListener("pointerdown", (event) => {
								event.stopPropagation();
							});
							badge.addEventListener("click", (event) => {
								event.preventDefault();
								event.stopPropagation();
								hideBadgeTooltip(own);
								focusPanelItem(targetSessionId, targetItemId);
							});
						}
						badge.setAttribute("data-index", String(num));
						badge.setAttribute("data-session", activeSessionId);
						if (badge.textContent !== String(num)) badge.textContent = String(num);
						badge.setAttribute("data-tip", tip);
						badge.setAttribute("aria-label", tip);
						badge.style.left = badgeLeft + "px";
						badge.style.top = badgeTop + "px";
						outNodes.push(badge);
						drawnBadges += 1;
					}
				}
				if (outNodes.length === 0) {
					if (targetGroup !== null) targetGroup.remove();
					cleanupEmptyFlowLayer(targetLayer);
				} else if (targetGroup === null) {
					targetGroup = document.createElement("div");
					targetGroup.className = "qctx-pending-group";
					targetGroup.setAttribute("data-qctx", "pending-marks");
					targetGroup.replaceChildren(...outNodes);
					if (typeof targetLayer.insertBefore === "function") targetLayer.insertBefore(targetGroup, targetLayer.firstChild || null);
					else targetLayer.append(targetGroup);
					pendingMarkState.mountedGroups.add(targetGroup);
				} else {
					// 只换高亮块；留用的角标原地不动（不移出再插回，免得丢掉悬停状态），新角标放到最后。
					const keep = new Set(outNodes.filter((node) => node.parentNode === targetGroup));
					for (const child of Array.from(targetGroup.childNodes || [])) {
						if (!keep.has(child)) child.remove();
					}
					const firstKept = targetGroup.firstChild || null;
					for (const node of outNodes) {
						if (keep.has(node)) continue;
						if (node.className === "qctx-pending-badge" || firstKept === null) targetGroup.append(node);
						else targetGroup.insertBefore(node, firstKept);
					}
					pendingMarkState.mountedGroups.add(targetGroup);
				}
			}
			if (badgeTooltipOwner !== null && badgeTooltipOwner.isConnected !== true) {
				hideBadgeTooltip();
			}
			// 同步清理已卸载的 observedRows，避免长时间对话里 ResizeObserver Set 持续滞留死节点引用。
			if (pendingMarkState.observedRows.size > 0) {
				for (const observed of Array.from(pendingMarkState.observedRows)) {
					if (observed === null || observed.isConnected !== true) {
						pendingMarkState.observedRows.delete(observed);
						if (pendingMarkState.resizeObserver !== null && observed !== null) {
							try { pendingMarkState.resizeObserver.unobserve(observed); } catch (error) {}
						}
					}
				}
			}

			pendingMarkState.unresolvedCount = unresolved;
			pendingMarkState.drawnBadges = drawnBadges;
			if (rollingInFlight) {
				// 折叠动画还在走：位置还会变，下一次必须重画。
				pendingMarkState.lastSignature = "";
				scheduleUnresolvedRetry();
			} else {
				pendingMarkState.lastSignature = nextSignature;
				if (unresolved === 0) clearPendingRetryTimer();
				else scheduleUnresolvedRetry();
			}
			return;
		}

		/** 画一层临时闪烁高亮；按需挂到内层小滚动区或 [data-chat-flow] 内部随文平滑滚动，绝不错位。 */
		function flashRange(range, anchorElement) {
			const rawRects = normalizedLineRects(range);
			if (rawRects.length === 0) return;
			const hostContainer = anchorElement !== null && anchorElement !== undefined
				? resolveMarkContainer(anchorElement, null, range)
				: null;
			const hostRect = hostContainer !== null && typeof hostContainer.getBoundingClientRect === "function" ? hostContainer.getBoundingClientRect() : null;
			if (hostContainer !== null && hostRect !== null && hostRect.width > 0) {
				const rects = clipRectsToAncestorScrollboxes(rawRects, range, hostContainer);
				if (rects.length === 0) return;
				const hostOrigin = containerOriginMetrics(hostContainer, hostRect);
				const layer = ensureFlowLayer(hostContainer);
				if (layer !== null) {
					const group = document.createElement("div");
					group.setAttribute("data-qctx", "flash");
					group.className = "qctx-flash-group";
					for (const rect of rects) {
						const mark = document.createElement("div");
						mark.className = "qctx-flash-mark";
						mark.style.left = Math.round(rect.left - hostOrigin.left) + "px";
						mark.style.top = Math.round(rect.top - hostOrigin.top) + "px";
						mark.style.width = Math.round(rect.width) + "px";
						mark.style.height = Math.round(rect.height) + "px";
						group.append(mark);
					}
					layer.append(group);
					setTimeout(() => {
						group.remove();
						cleanupEmptyFlowLayer(layer);
					}, 1600);
					return;
				}
			}
			const layer = document.createElement("div");
			layer.setAttribute("data-qctx", "flash");
			layer.className = "qctx-flash-layer";
			for (const rect of rawRects) {
				const mark = document.createElement("div");
				mark.className = "qctx-flash-mark";
				mark.style.left = Math.round(rect.left) + "px";
				mark.style.top = Math.round(rect.top) + "px";
				mark.style.width = Math.round(rect.width) + "px";
				mark.style.height = Math.round(rect.height) + "px";
				layer.append(mark);
			}
			document.body.append(layer);
			setTimeout(() => layer.remove(), 1600);
		}

		function findChatScroller(row, root) {
			if (row !== null) {
				const direct = closestFrom(row, "[data-conversation-scroll]");
				if (direct !== null) return direct;
			}
			if (root !== null) {
				const fromRoot = closestFrom(root, "[data-conversation-scroll]") || (typeof root.querySelector === "function" ? root.querySelector("[data-conversation-scroll]") : null);
				if (fromRoot !== null) return fromRoot;
			}
			let cursor = row === null ? null : row.parentElement;
			while (cursor !== null && cursor !== document.body) {
				if (typeof getComputedStyle === "function") {
					const style = getComputedStyle(cursor);
					if (style && /(auto|scroll)/u.test(String(style.overflowY || "")) && cursor.scrollHeight > cursor.clientHeight + 2) {
						return cursor;
					}
				}
				cursor = cursor.parentElement;
			}
			return null;
		}

		function findRowsInSpan(root, firstRow, lastRow) {
			if (root === null || typeof root.querySelectorAll !== "function") return [firstRow, lastRow];
			const allRows = [];
			const seen = new Set();
			// 必须在一次合并查询中按真实 DOM 文档流顺序返回！分开查两个选择器会把所有 call:* 工具行排在 input-message 之前，导致顺序彻底错乱漏掉前几行！
			let merged = [];
			try {
				merged = Array.from(root.querySelectorAll('[data-chat-anchor-key], [data-chat-node-key], [data-testid="todo-panel"]'));
			} catch (error) {
				merged = [
					...Array.from(root.querySelectorAll("[data-chat-anchor-key]")),
					...Array.from(root.querySelectorAll("[data-chat-node-key]")),
				];
			}
			for (const el of merged) {
				if (!seen.has(el)) {
					seen.add(el);
					allRows.push(el);
				}
			}
			const sIdx = allRows.indexOf(firstRow);
			const eIdx = allRows.indexOf(lastRow);
			if (sIdx === -1 || eIdx === -1) return [firstRow, lastRow];
			const lo = Math.min(sIdx, eIdx);
			const hi = Math.max(sIdx, eIdx);
			return { rows: allRows.slice(lo, hi + 1), reversed: sIdx > eIdx };
		}

		/**
		 * 若跳转目标所在的外层过程组（[data-step-process] / 整轮折叠 [data-turn-process]）或内层折叠行处于收起态，
		 * 自动替用户点开对应的折叠开关；返回是否触发了异步 React 展开重挂载。
		 */
		/**
		 * 引用文字是否落在某个 <details> 的正文里（<summary> 之外）。
		 * 原生 <details> 收起时正文仍在 DOM 中，可以直接读文字判断。没有引用文字时按旧行为返回 true。
		 */
		/** 收集全部文本节点，包括嵌套的已收起 <details>：外层要不要打开，得看里面所有层的文字。 */
		function collectAllTextNodes(node, into) {
			for (let child = node.firstChild; child !== null; child = child.nextSibling) {
				if (child.nodeType === 3) into.push(child);
				else if (child.nodeType === 1 && !(typeof child.hasAttribute === "function" && child.hasAttribute("data-qctx"))) collectAllTextNodes(child, into);
			}
			return into;
		}

		function detailsHoldsQuote(det, quote) {
			if (typeof quote !== "string" || quote.trim() === "") return true;
			const compactQuote = stripAllWhitespaceMap(quote).text;
			if (compactQuote === "") return true;
			const nodes = [];
			for (let child = det.firstChild; child !== null; child = child.nextSibling) {
				const tag = child.nodeType === 1 && typeof child.tagName === "string" ? child.tagName.toUpperCase() : "";
				if (tag === "SUMMARY") continue;
				if (child.nodeType === 3) nodes.push(child);
				else if (child.nodeType === 1) collectAllTextNodes(child, nodes);
			}
			let body = "";
			for (const node of nodes) body += node.nodeValue === null ? "" : node.nodeValue;
			const compactBody = stripAllWhitespaceMap(body.replace(/\u00a0/gu, " ")).text;
			if (compactBody === "") return false;
			// 整句都在里面
			if (compactBody.includes(compactQuote)) return true;
			// 引用从里面开始，或在里面结束
			const probeLen = Math.min(12, compactQuote.length);
			if (compactBody.includes(compactQuote.slice(0, probeLen))) return true;
			if (compactBody.includes(compactQuote.slice(compactQuote.length - probeLen))) return true;
			// 引用横穿里面的某一条（取每段文字开头作指纹，过短的不算，避免“完成”这类短词误判）
			for (const node of nodes) {
				const piece = stripAllWhitespaceMap(String(node.nodeValue || "")).text;
				if (piece.length < 4) continue;
				if (compactQuote.includes(piece.slice(0, Math.min(16, piece.length)))) return true;
			}
			return false;
		}

		function expandCollapsedAncestorsAndRow(root, row, quote) {
			if (row === null || row === undefined) return false;
			let clickedAsync = false;

			// 1. 若整轮过程被收起（[data-turn-process-hidden]），点击同轮的 [data-turn-process] 展开按钮
			const turnHidden = closestFrom(row, "[data-turn-process-hidden]");
			if (turnHidden !== null && root !== null && typeof root.querySelector === "function") {
				const turnNum = turnHidden.getAttribute("data-chat-turn");
				if (turnNum) {
					const turnBtn = root.querySelector('[data-turn-process="' + CSS.escape(turnNum) + '"]');
					if (turnBtn !== null && typeof turnBtn.click === "function") {
						ownClick(turnBtn, "expand-turn");
						clickedAsync = true;
					}
				}
			}

			// 2. 若步骤分组框（ChatGroupSeat）本身就是目标行，或目标行位于其 body 内，
			// 统一点击该组自己的标题，不要误点组内第一个上下文折叠。
			const ownStepBody = row.hasAttribute && row.hasAttribute("data-step-process-body")
				? row
				: (row.hasAttribute && row.hasAttribute("data-step-process") ? row.querySelector("[data-step-process-body]") : null);
			const ownStepGroup = row.hasAttribute && row.hasAttribute("data-step-process")
				? row
				: (ownStepBody === null ? null : closestFrom(ownStepBody, "[data-step-process]"));
			if (ownStepBody !== null && ownStepBody.hasAttribute("hidden")) {
				const ownHeader = ownStepGroup !== null ? processGroupHeaderEl(ownStepGroup) : null;
				const headerScanText = ownHeader !== null ? String(ownHeader.textContent || "").trim() : "";
				const visibleGroupHeader = typeof quote === "string" && quote !== "" && (
					rangeForQuote(row, quote, 1, new Map()) !== null
					|| (headerScanText !== "" && (quote.includes(headerScanText) || stripAllWhitespaceMap(quote).text.includes(stripAllWhitespaceMap(headerScanText).text)))
				);
				const ownGroupBtn = !visibleGroupHeader && ownStepGroup !== null && typeof ownStepGroup.querySelector === "function"
					? ownStepGroup.querySelector('button[aria-expanded="false"]')
					: null;
				if (ownGroupBtn !== null && typeof ownGroupBtn.click === "function") {
					ownClick(ownGroupBtn, "expand-group");
					clickedAsync = true;
				}
			}

			// 3. 若普通子行位于收起的步骤分组框内，点击其标题按钮
			const stepBody = closestFrom(row, "[data-step-process-body]");
			if (stepBody !== null && stepBody.hasAttribute("hidden")) {
				const stepGroup = closestFrom(stepBody, "[data-step-process]");
				const groupBtn = stepGroup !== null && typeof stepGroup.querySelector === "function"
					? stepGroup.querySelector('button[aria-expanded="false"]')
					: null;
				if (groupBtn !== null && typeof groupBtn.click === "function") {
					ownClick(groupBtn, "expand-group");
					clickedAsync = true;
				}
			}

			// 4. 原生 <details>（如“已重试模型请求”）：同步打开，立即可读！
			// 行本身就是 <details> 时照旧打开；行内部的小折叠（如任务清单的「N 项未变化」）
			// 只在引用文字确实落在它里面时才打开，不顺带展开无关内容。
			if (typeof row.querySelectorAll === "function") {
				const rowIsDetails = row.tagName && row.tagName.toUpperCase() === "DETAILS";
				const detailsList = rowIsDetails
					? [row]
					: Array.from(row.querySelectorAll("details")).filter((det) => detailsHoldsQuote(det, quote));
				for (const det of detailsList) {
					if (!(typeof det.hasAttribute === "function" ? det.hasAttribute("open") : Boolean(det.open))) {
						det.setAttribute("open", "");
						try { det.open = true; } catch (e) {}
					}
				}
			}

			// 4. 行内 React 折叠组件（思考过程 ReasoningRow、上下文注入、编辑、运行命令、任务清单 ToolRow、底部 TodoPanel）
			if (isRowDisclosureClosed(row) && typeof row.querySelector === "function") {
				const discRow = row.querySelector('[data-disclosure-row][aria-expanded="false"]') || row.querySelector("[data-disclosure-row]");
				if (discRow !== null && typeof discRow.click === "function") {
					ownClick(discRow, "expand-row");
					clickedAsync = true;
				} else {
					const btn = row.querySelector('button[aria-expanded="false"]');
					if (btn !== null && typeof btn.click === "function") {
						ownClick(btn, "expand-row");
						clickedAsync = true;
					}
				}
			}
			return clickedAsync;
		}

		/* ------------------------------------------------------------------ *
		 * 引用卡片原文的 4 行截断（-webkit-line-clamp）
		 * ------------------------------------------------------------------ */

		/** 卡片元素 -> 展开函数（由卡片组件注册）。 */
		const quoteCardExpanders = new WeakMap();

		/** 与分段的 Range 有交集的引用卡片。 */
		function quoteCardsTouchedBy(seg) {
			if (seg === null || seg === undefined || seg.row === null || seg.range === null || seg.range === undefined) return [];
			if (typeof seg.row.querySelectorAll !== "function") return [];
			const range = seg.range;
			const out = [];
			for (const card of Array.from(seg.row.querySelectorAll(".qctx-quote-card"))) {
				let touched = false;
				if (typeof range.intersectsNode === "function") {
					try {
						touched = range.intersectsNode(card);
					} catch (error) {
						touched = false;
					}
				} else {
					touched = card.contains(range.startContainer) || card.contains(range.endContainer);
				}
				if (touched) out.push(card);
			}
			return out;
		}

		function isQuoteCardClamped(card) {
			if (card === null || card.getAttribute("data-expanded") === "true") return false;
			const body = typeof card.querySelector === "function" ? card.querySelector(".qctx-quote-body") : null;
			if (body === null) return false;
			return (Number(body.scrollHeight) || 0) > (Number(body.clientHeight) || 0) + 1;
		}

		/** 引用的字有没有落在被截断藏起来的那几行。 */
		function rangeHiddenByClamp(card, range) {
			const body = card.querySelector(".qctx-quote-body");
			if (body === null || typeof body.getBoundingClientRect !== "function") return false;
			const box = body.getBoundingClientRect();
			for (const rect of textNodeRectsForRange(range)) {
				if (rect._node && typeof body.contains === "function" && body.contains(rect._node) && rect.bottom > box.bottom + 1) return true;
			}
			return false;
		}

		/** 分段里被截断藏起来的引用卡片。 */
		function clampedCardsHiding(segments) {
			const out = [];
			if (!Array.isArray(segments)) return out;
			for (const seg of segments) {
				for (const card of quoteCardsTouchedBy(seg)) {
					if (out.includes(card) || !isQuoteCardClamped(card)) continue;
					if (rangeHiddenByClamp(card, seg.range)) out.push(card);
				}
			}
			return out;
		}

		function expandQuoteCards(cards) {
			let changed = false;
			for (const card of cards) {
				const expand = quoteCardExpanders.get(card);
				if (typeof expand === "function") expand();
				else card.setAttribute("data-expanded", "true");
				changed = true;
			}
			return changed;
		}

		/** 被截断藏起来的引用：角标挂到卡片标题上。 */
		function clampedCardBadgePiece(segs, column, ensureContainerOrigin) {
			const hidden = clampedCardsHiding(segs);
			if (hidden.length === 0) return null;
			const title = hidden[0].querySelector(".qctx-quote-title");
			if (title === null) return null;
			return foldToggleBadgePiece(title, segs[0].row, column, ensureContainerOrigin);
		}

		function scrollAndFlashSegments(root, segments, fallbackRow) {
			// 原文落在引用卡片被截断的那几行：先展开卡片，等重新排版后再滚动和闪烁（Range 指向的文字节点不变）。
			if (segments !== null && segments !== undefined && segments.length > 0 && segments.clampExpanded !== true) {
				const hidden = clampedCardsHiding(segments);
				if (hidden.length > 0 && expandQuoteCards(hidden)) {
					segments.clampExpanded = true;
					setTimeout(() => {
						scrollAndFlashSegments(root, segments, fallbackRow);
						schedulePendingMarks(true);
					}, 60);
					return true;
				}
			}
			let firstSeg = segments !== null && segments !== undefined && segments.length > 0 ? segments[0] : null;
			// 所在消息按行键找到了，但行里定位不到具体文字（收起或展开体已变的折叠行）：闪烁这条消息自己的折叠标题。
			// fallbackRow 只来自行键，不会是别处文字相同的消息；绝不对整条长篇普通回复整屏涂色。
			if (firstSeg === null && fallbackRow !== null && fallbackRow !== undefined && !isRowHiddenOrCollapsed(fallbackRow)) {
				const headerEl = typeof fallbackRow.querySelector === "function"
					? (fallbackRow.querySelector("[data-disclosure-row]") || fallbackRow.querySelector("summary"))
					: null;
				if (headerEl !== null) {
					const tNodes = collectTextNodes(headerEl, []);
					if (tNodes.length > 0) {
						const fallbackRange = document.createRange();
						const lastN = tNodes[tNodes.length - 1];
						fallbackRange.setStart(tNodes[0], 0);
						fallbackRange.setEnd(lastN, (lastN.nodeValue || "").length);
						firstSeg = { row: fallbackRow, range: fallbackRange };
						segments = [firstSeg];
					}
				}
			}
			if (firstSeg === null) return false;
			const row = firstSeg.row;
			const range = firstSeg.range;
			// 若原文位于内层可滚动区域（如限高 400px 的过程组 [data-step-process-body]、工具卡片、代码块等），先从内到外逐层滚到视口中央！
			// 注意：[data-step-process-content] 自己也带 data-chat-flow 属性，绝不能拿 closestFrom(row, "[data-chat-flow]") 当遍历终点，
			// 否则在过程组内容层就提前停了，外面的 [data-step-process-body] 滚动条永远不会被滚到！
			// 终点必须是外层主聊天滚动容器 scroller（或最顶层主 [data-chat-flow]）。
			const scroller = findChatScroller(row, root);
			const topFlow = root !== null && typeof root.querySelector === "function" ? root.querySelector("[data-chat-flow]") : null;
			const stopAt = scroller || topFlow;
			let innerCursor = range.startContainer !== undefined && range.startContainer !== null
				? (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)
				: row;
			// 若过程组在展开瞬间先被 useProcessScroll 内部初始化滚回顶/底，先发送一次 wheel 打断它自带的平滑跟随，
			// 再设置精确 scrollTop；并触发 scroll / scrollend 刷新淡出遮罩。
			while (innerCursor !== null && innerCursor !== undefined && innerCursor !== stopAt && innerCursor !== document.body) {
				if (isInnerScrollContainer(innerCursor, stopAt) && typeof innerCursor.getBoundingClientRect === "function" && typeof range.getBoundingClientRect === "function") {
					if (typeof Event === "function" && typeof innerCursor.dispatchEvent === "function") {
						try {
							innerCursor.dispatchEvent(new Event("wheel", { bubbles: false, cancelable: false }));
						} catch (error) {}
					}
					try {
						const ibRect = innerCursor.getBoundingClientRect();
						const rRect = range.getBoundingClientRect();
						const innerHeight = Number(innerCursor.clientHeight) || 0;
						const innerScrollHeight = Number(innerCursor.scrollHeight) || 0;
						let moved = false;
						if (innerScrollHeight > innerHeight + 2) {
							const curInnerTop = Number(innerCursor.scrollTop) || 0;
							const desiredInner = Math.round(curInnerTop + (rRect.top - ibRect.top) - Math.max(20, (innerHeight - rRect.height) / 2));
							const clampedInner = Math.max(0, Math.min(innerScrollHeight - innerHeight, desiredInner));
							if (Math.abs(clampedInner - curInnerTop) > 1) {
								innerCursor.scrollTop = clampedInner;
								moved = true;
							}
						}
						const innerWidth = Number(innerCursor.clientWidth) || 0;
						const innerScrollWidth = Number(innerCursor.scrollWidth) || 0;
						if (innerScrollWidth > innerWidth + 2) {
							const curInnerLeft = Number(innerCursor.scrollLeft) || 0;
							const desiredLeft = Math.round(curInnerLeft + (rRect.left - ibRect.left) - Math.max(20, (innerWidth - rRect.width) / 2));
							const clampedLeft = Math.max(0, Math.min(innerScrollWidth - innerWidth, desiredLeft));
							if (Math.abs(clampedLeft - curInnerLeft) > 1) {
								innerCursor.scrollLeft = clampedLeft;
								moved = true;
							}
						}
						if (moved && typeof Event === "function" && typeof innerCursor.dispatchEvent === "function") {
							// 触发内层滚动事件，让过程组的上下淡出遮罩（fadeTop/fadeBottom）和外层挂载的标注同步刷新
							innerCursor.dispatchEvent(new Event("scroll"));
							innerCursor.dispatchEvent(new Event("scrollend"));
						}
					} catch (error) {
						// 忽略内滚动异常
					}
				}
				innerCursor = innerCursor.parentElement;
			}
			if (scroller !== null && typeof scroller.getBoundingClientRect === "function" && typeof range.getBoundingClientRect === "function") {
				try {
					scroller.dispatchEvent(new Event("wheel", { bubbles: false, cancelable: false }));
				} catch (error) {}
				try {
					const scrollerRect = scroller.getBoundingClientRect();
					const rangeRect = range.getBoundingClientRect();
					const composerSeat = typeof scroller.querySelector === "function" ? scroller.querySelector("[data-composer-seat]") : null;
					const composerHeight = composerSeat !== null ? Number(composerSeat.offsetHeight) || 0 : 0;
					const clientHeight = Number(scroller.clientHeight) || scrollerRect.height || 0;
					const usableHeight = Math.max(120, clientHeight - composerHeight);
					const currentTop = Number(scroller.scrollTop) || 0;
					const maxTop = Math.max(0, (Number(scroller.scrollHeight) || 0) - clientHeight);
					const desiredTop = Math.round(currentTop + (rangeRect.top - scrollerRect.top) - Math.max(40, (usableHeight - rangeRect.height) / 2));
					const clampedTop = Math.max(0, Math.min(maxTop, desiredTop));
					if (Math.abs(clampedTop - currentTop) > 1) {
						scroller.scrollTop = clampedTop;
					}
					scroller.dispatchEvent(new Event("scroll"));
					scroller.dispatchEvent(new Event("scrollend"));
				} catch (error) {
					try {
						const host = range.startContainer.parentElement;
						if (host !== null && typeof host.scrollIntoView === "function") host.scrollIntoView({ block: "center", inline: "nearest" });
					} catch (innerError) {}
				}
			} else {
				try {
					const host = range.startContainer.parentElement;
					if (host !== null && typeof host.scrollIntoView === "function") host.scrollIntoView({ block: "center", inline: "nearest" });
				} catch (error) {}
			}
			for (const seg of segments) {
				flashRange(seg.range, seg.row);
			}
			return true;
		}

		/**
		 * 跳回前要切换的折叠，按阶段排列：
		 * 1. 分段已说明哪个折叠与引用时状态相反（有证据）；
		 * 2. 原文整段被藏起来、可能藏在哪几个折叠里的其余候选；
		 * 3. 完全找不到原文时：行里收起的文件分组（只展开，不收起）；
		 * 4. 完全找不到原文时：头尾折叠——引用文字里含有按钮当前文字的，说明引用时就是现在这个状态，不切。
		 * 每一阶段在前一阶段之上叠加；某一阶段后找到完整原文就停下。
		 */
		function foldFlipStages(segments, rows, quote) {
			const live = (list) => (Array.isArray(list) ? list : []).filter((button) => button !== null && button !== undefined && button.isConnected !== false);
			const stages = [];
			const seen = new Set();
			const push = (list) => {
				const fresh = live(list).filter((button) => !seen.has(button));
				for (const button of fresh) seen.add(button);
				if (fresh.length > 0) stages.push(fresh);
			};
			const hasSegments = segments !== null && segments !== undefined && segments.length > 0;
			const evidence = segments !== null && segments !== undefined ? live(segments.foldMismatch) : [];
			if (evidence.length > 0) {
				push(evidence);
				push(segments.foldCandidates);
				return stages;
			}
			if (hasSegments) return stages;
			if (segments !== null && segments !== undefined) push(segments.foldCandidates);
			const compactQuote = stripAllWhitespaceMap(String(quote === null || quote === undefined ? "" : quote)).text;
			const groups = [];
			const toggles = [];
			for (const row of rows) {
				if (row === null || row === undefined) continue;
				for (const button of searchGroupHeaders(row)) if (isFoldToggleCollapsed(button)) groups.push(button);
				for (const button of headTailFoldToggles(row)) {
					const label = stripAllWhitespaceMap(String(button.textContent || "")).text;
					if (label !== "" && compactQuote.includes(label)) continue;
					toggles.push(button);
				}
			}
			push(groups);
			push(toggles);
			return stages;
		}

		function segmentsComplete(segs) {
			if (segs === null || segs === undefined || segs.length === 0) return false;
			return !(Array.isArray(segs.foldMismatch) && segs.foldMismatch.length > 0);
		}

		/** 折叠切换后等多久：宿主或主题可能先播完收起动画才放行点击。 */
		const FOLD_FLIP_WAIT_MS = 1000;

		/**
		 * 等这些按钮的 aria-expanded 离开（changed=true）或回到（changed=false）记下的状态；按钮被卸载也算完成。
		 * 最多等 FOLD_FLIP_WAIT_MS，之后不论结果都调用 done。
		 */
		/* ------------------------------------------------------------------ *
		 * 替用户按折叠按钮
		 *
		 * 页面或主题可能拦下折叠按钮的点击：先播一段收起/展开动画，播完再把点击放行；
		 * 动画期间又来的点击会被排队，放行时一起补发。插件替用户按按钮时因此要守规矩：
		 *   1. 先把按钮露出来（用户也只会点看得见的按钮），等页面安静（没有动画在播）；
		 *   2. 只按一次，然后观察：状态变了就成；有动画在播就继续等；
		 *   3. 期间看到有别的点击落到这个按钮上（主题补发、用户自己点），就不再补点，免得两次抵消；
		 *   4. 安静了很久状态仍没变、也没看到别的点击：这次点击被弄丢了，才补点一次。
		 * ------------------------------------------------------------------ */

		const FOLD_PRESS_POLL_MS = 40;
		/** 按之前最多等页面安静这么久。 */
		const FOLD_QUIET_CAP_MS = 2500;
		/** 连续这么久没有动画，才算安静。 */
		const FOLD_QUIET_MS = 120;
		/** 按下后至少等这么久，才考虑“点击被弄丢”。 */
		const FOLD_LOST_AFTER_MS = 1500;
		/** 判定点击被弄丢前，需要连续安静这么久。 */
		const FOLD_LOST_QUIET_MS = 500;
		/** 一次按压最多等这么久（含补点后的等待）。 */
		const FOLD_PRESS_CAP_MS = 6000;

		/** 插件自己正在派发的点击层数：用来区分“我们的点击”和“别人补发的点击”。 */
		let ownFoldClickDepth = 0;
		/** 进行中的按压数：期间插件自己不因折叠属性变化去重画高亮，免得卡顿拖慢页面的折叠动画。 */
		let foldPressesInFlight = 0;

		function foldTrace(...parts) {
			if (typeof window !== "undefined" && window.__dshPreciseQuoteTrace === true && typeof console !== "undefined") {
				console.debug("[precise-quote]", Math.round(typeof performance !== "undefined" ? performance.now() : Date.now()), ...parts);
			}
		}

		function foldLabel(button) {
			return JSON.stringify(String(button === null || button === undefined ? "" : button.textContent || "").trim().slice(0, 20));
		}

		/** 元素自己的 React 属性（React 17+ 为 __reactProps$…，16 为 __reactEventHandlers$…）；不是 React 渲染的返回 null。 */
		function reactPropsOf(node) {
			if (node === null || node === undefined || typeof node !== "object") return null;
			for (const key of Object.keys(node)) {
				if (key.startsWith("__reactProps$") || key.startsWith("__reactEventHandlers$")) {
					const props = node[key];
					return props !== null && typeof props === "object" ? props : null;
				}
			}
			return null;
		}

		/**
		 * 直接调用按钮自己的点击处理（像宿主自己的代码那样切换），不派发 DOM 点击。
		 * 用于“其余 N 行”和文件分组这类内容折叠：主题若在文档上拦截所有带 aria-expanded 的点击、
		 * 先播动画再放行（甚至放行丢失），派发 DOM 点击就可能被吞掉；直接调用则不经过拦截，结果确定。
		 * 只认按钮自身的 onClick，不往上找祖先的处理（那可能是别的功能）。没有就返回 false，由调用方退回 DOM 点击。
		 */
		function invokeOwnClickHandler(button, why) {
			const props = reactPropsOf(button);
			if (props === null || typeof props.onClick !== "function") return false;
			const box = typeof button.getBoundingClientRect === "function" ? button.getBoundingClientRect() : null;
			const clientX = box === null ? 0 : box.left + box.width / 2;
			const clientY = box === null ? 0 : box.top + box.height / 2;
			let defaultPrevented = false;
			let propagationStopped = false;
			const event = {
				type: "click",
				target: button,
				currentTarget: button,
				nativeEvent: null,
				bubbles: true,
				cancelable: true,
				detail: 1,
				button: 0,
				buttons: 0,
				clientX: clientX,
				clientY: clientY,
				pageX: clientX,
				pageY: clientY,
				screenX: clientX,
				screenY: clientY,
				altKey: false,
				ctrlKey: false,
				metaKey: false,
				shiftKey: false,
				isTrusted: false,
				timeStamp: Date.now(),
				get defaultPrevented() {
					return defaultPrevented;
				},
				preventDefault() {
					defaultPrevented = true;
				},
				stopPropagation() {
					propagationStopped = true;
				},
				isDefaultPrevented() {
					return defaultPrevented;
				},
				isPropagationStopped() {
					return propagationStopped;
				},
				persist() {},
			};
			foldTrace("press", (why || "") + "(handler)", foldLabel(button), "aria-expanded=", button.getAttribute("aria-expanded"));
			ownFoldClickDepth += 1;
			try {
				props.onClick(event);
			} catch (error) {
				return false;
			} finally {
				ownFoldClickDepth -= 1;
			}
			return true;
		}

		/** 切换一个内容折叠：优先直接调用它自己的点击处理，没有再派发 DOM 点击。 */
		function pressToggle(button, why) {
			if (!invokeOwnClickHandler(button, why)) ownClick(button, why);
		}

		/** 插件自己点一下（标记为自己的点击）。 */
		function ownClick(button, why) {
			foldTrace("press", why || "", foldLabel(button), "aria-expanded=", button.getAttribute("aria-expanded"));
			ownFoldClickDepth += 1;
			try {
				button.click();
			} catch (error) {
				// 点击失败时按未切换处理
			} finally {
				ownFoldClickDepth -= 1;
			}
		}

		/** 元素所在的一整条消息（没有就用它所在的卡片或它自己）。 */
		function pressArea(button) {
			return anchorRowOf(button) || closestFrom(button, HEAD_TAIL_FOLD_HOSTS) || (button === null ? null : button.parentElement);
		}

		/** 这些区域里有没有正在播的动画（展开/收起、主题的高度动画等）。 */
		function areasAnimating(areas) {
			for (const area of areas) {
				if (area === null || area === undefined || area.isConnected === false || typeof area.getAnimations !== "function") continue;
				try {
					if (area.getAnimations({ subtree: true }).some((animation) => animation !== null && animation.playState === "running")) return true;
				} catch (error) {
					// 忽略环境差异
				}
			}
			return false;
		}

		/** 等这些区域安静下来（连续 FOLD_QUIET_MS 没有动画），最多 FOLD_QUIET_CAP_MS。 */
		function waitQuiet(areas, then) {
			const startedAt = Date.now();
			let quietSince = null;
			const poll = () => {
				const now = Date.now();
				if (areasAnimating(areas)) quietSince = null;
				else if (quietSince === null) quietSince = now;
				if ((quietSince !== null && now - quietSince >= FOLD_QUIET_MS) || now - startedAt >= FOLD_QUIET_CAP_MS) {
					then();
					return;
				}
				setTimeout(poll, FOLD_PRESS_POLL_MS);
			};
			poll();
		}

		/** 按钮不在视口里时，先把它露出来（就近滚动，不跳到中间），再按。 */
		function revealForPress(button) {
			if (button === null || typeof button.getBoundingClientRect !== "function") return;
			const box = button.getBoundingClientRect();
			const height = typeof window !== "undefined" ? window.innerHeight : 0;
			if (box !== null && box.height > 0 && box.bottom > 0 && box.top < height) return;
			const scroller = findChatScroller(anchorRowOf(button), null);
			if (scroller !== null && typeof Event === "function" && typeof scroller.dispatchEvent === "function") {
				// 打断宿主“跟随到底部”，否则刚滚过去又被拉回去。
				try {
					scroller.dispatchEvent(new Event("wheel", { bubbles: false, cancelable: false }));
				} catch (error) {}
			}
			if (typeof button.scrollIntoView === "function") {
				try {
					button.scrollIntoView({ block: "nearest", inline: "nearest" });
				} catch (error) {}
			}
		}

		/**
		 * 把一组按钮各按一次，切到“和记下的 was 不同”（toward=true）或“回到 was”（toward=false）。
		 * entries: [{ button, was }]；全部完成或放弃后调用 done(changedEntries)。
		 */
		function pressFolds(entries, toward, done) {
			const want = (entry) => entry.button.isConnected === false || (entry.button.getAttribute("aria-expanded") !== entry.was) === toward;
			const todo = entries.filter((entry) => entry.button.isConnected !== false && !want(entry));
			if (todo.length === 0) {
				done(entries.filter((entry) => entry.button.isConnected !== false && entry.button.getAttribute("aria-expanded") !== entry.was));
				return;
			}
			foldPressesInFlight += 1;
			const areas = Array.from(new Set(todo.map((entry) => pressArea(entry.button))));
			/** 我们按下之后，落到这些按钮上的别人的点击（主题补发、用户自己点）。 */
			const foreign = new Set();
			const onClick = (event) => {
				if (ownFoldClickDepth > 0) return;
				const target = event.target;
				for (const entry of todo) {
					if (target !== null && target !== undefined && typeof entry.button.contains === "function" && entry.button.contains(target)) foreign.add(entry);
				}
			};
			if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("click", onClick, true);
			const finish = () => {
				if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("click", onClick, true);
				foldPressesInFlight = Math.max(0, foldPressesInFlight - 1);
				const changed = entries.filter((entry) => entry.button.isConnected !== false && entry.button.getAttribute("aria-expanded") !== entry.was);
				foldTrace("press done", todo.map((entry) => foldLabel(entry.button) + "=" + entry.button.getAttribute("aria-expanded")).join(", "));
				done(changed);
			};
			for (const entry of todo) revealForPress(entry.button);
			waitQuiet(areas, () => {
				const pending = todo.filter((entry) => !want(entry));
				for (const entry of pending) pressToggle(entry.button, toward ? "flip" : "restore");
				const pressedAt = Date.now();
				const reclicked = new Set();
				let quietSince = null;
				const poll = () => {
					const left = todo.filter((entry) => !want(entry));
					if (left.length === 0) return finish();
					const now = Date.now();
					if (areasAnimating(areas)) quietSince = null;
					else if (quietSince === null) quietSince = now;
					if (now - pressedAt >= FOLD_PRESS_CAP_MS) return finish();
					const quietLong = quietSince !== null && now - quietSince >= FOLD_LOST_QUIET_MS;
					if (now - pressedAt >= FOLD_LOST_AFTER_MS && quietLong) {
						// 点击被弄丢：只对没见过别人点击、也没补点过的按钮补点一次。
						const lost = left.filter((entry) => !foreign.has(entry) && !reclicked.has(entry));
						if (lost.length === 0) return finish();
						for (const entry of lost) {
							reclicked.add(entry);
							pressToggle(entry.button, "lost-retry");
						}
						quietSince = null;
					}
					setTimeout(poll, FOLD_PRESS_POLL_MS);
				};
				setTimeout(poll, FOLD_PRESS_POLL_MS);
			});
		}

		/** 旧接口：按下之后的等待（测试用）。entries 已经按过一次。 */
		function waitFoldStates(entries, changed, done) {
			foldPressesInFlight += 1;
			const areas = Array.from(new Set(entries.map((entry) => pressArea(entry.button))));
			const want = (entry) => entry.button.isConnected === false || (entry.button.getAttribute("aria-expanded") !== entry.was) === changed;
			const pressedAt = Date.now();
			const foreign = new Set();
			const onClick = (event) => {
				if (ownFoldClickDepth > 0) return;
				for (const entry of entries) if (entry.button.contains(event.target)) foreign.add(entry);
			};
			if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("click", onClick, true);
			const reclicked = new Set();
			let quietSince = null;
			const end = () => {
				if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("click", onClick, true);
				foldPressesInFlight = Math.max(0, foldPressesInFlight - 1);
				done();
			};
			const poll = () => {
				const left = entries.filter((entry) => !want(entry));
				if (left.length === 0) return end();
				const now = Date.now();
				if (areasAnimating(areas)) quietSince = null;
				else if (quietSince === null) quietSince = now;
				if (now - pressedAt >= FOLD_PRESS_CAP_MS) return end();
				if (now - pressedAt >= FOLD_LOST_AFTER_MS && quietSince !== null && now - quietSince >= FOLD_LOST_QUIET_MS) {
					const lost = left.filter((entry) => !foreign.has(entry) && !reclicked.has(entry));
					if (lost.length === 0) return end();
					for (const entry of lost) {
						reclicked.add(entry);
						pressToggle(entry.button, "lost-retry");
					}
					quietSince = null;
				}
				setTimeout(poll, FOLD_PRESS_POLL_MS);
			};
			setTimeout(poll, FOLD_PRESS_POLL_MS);
		}

		/**
		 * 把折叠逐阶段切到引用时的状态再定位；成功后保持切换后的状态。
		 * 全部阶段后仍找不到完整原文时，全部切回原状态，再闪出仍可见的部分（没有就提示原文已变），不再闪标题。
		 */
		function jumpFlippingHeadTailFolds(sessionId, anchor, quote, stages) {
			const flipped = [];
			let stageIndex = 0;
			foldTrace("jump: flip stages", stages.map((stage) => stage.map(foldLabel).join("+")).join(" | "));
			/** 按下这一阶段的按钮（守规矩地按），切换完成或放弃后再找原文。 */
			const flipStage = (then) => {
				const entries = stages[stageIndex]
					.filter((button) => button.isConnected !== false)
					.map((button) => ({ button: button, was: button.getAttribute("aria-expanded") }));
				stageIndex += 1;
				flipped.push(...entries);
				pressFolds(entries, true, () => then());
			};
			const reportFound = (segs) => {
				schedulePendingMarks(true);
				return scrollAndFlashSegments(transcriptRoot(sessionId), segs);
			};
			const restoreAndReport = () => {
				// 只还原真的切换过的按钮；没切换成的不补点，免得和迟到的那次点击互相抵消。
				const back = flipped.slice().reverse().filter((entry) =>
					entry.button.isConnected !== false && entry.button.getAttribute("aria-expanded") !== entry.was);
				foldTrace("jump: not found, restoring", back.map((entry) => foldLabel(entry.button)).join(", "));
				pressFolds(back, false, () => {
					const liveRoot = transcriptRoot(sessionId);
					const segs = liveRoot === null ? null : resolveSegmentsForQuote(liveRoot, anchor, quote, new Map());
					const ambiguous = locateAmbiguous;
					schedulePendingMarks(true);
					if (liveRoot !== null && segs !== null && segs.length > 0 && scrollAndFlashSegments(liveRoot, segs)) return;
					toast(missText(sessionId, ambiguous));
				});
			};
			let attempts = 0;
			const retry = () => {
				attempts += 1;
				const liveRoot = transcriptRoot(sessionId);
				if (liveRoot === null) return;
				const segs = resolveSegmentsForQuote(liveRoot, anchor, quote, new Map());
				if (segmentsComplete(segs)) {
					foldTrace("jump: found after flipping");
					if (reportFound(segs)) return;
				} else if (attempts < 5) {
					// 按钮已经切换，等 React 挂载新内容。
					setTimeout(retry, 55);
					return;
				}
				if (stageIndex < stages.length) {
					attempts = 0;
					flipStage(retry);
					return;
				}
				restoreAndReport();
			};
			flipStage(retry);
		}

		/* ------------------------------------------------------------------ *
		 * 原消息还没加载：自动往前加载历史，直到找到或到对话开头
		 *
		 * DSH 打开长对话只加载最近一段，更早的消息要点顶部的“加载更早的消息”
		 * （[data-chat-history] 里的按钮；没有更早的消息时按钮禁用或消失）。
		 * ------------------------------------------------------------------ */

		const HISTORY_POLL_MS = 120;
		/** 点一次之后最多等这么多轮（约 12 秒）还没有新消息出现，就当加载不动了。 */
		const HISTORY_PAGE_POLLS = 100;
		/** 最多往前翻这么多页。 */
		const HISTORY_MAX_PAGES = 200;
		const HISTORY_ROW_SELECTOR = "[data-chat-anchor-key], [data-chat-node-key]";
		/** 正在进行的历史查找；新的跳回会取消旧的。 */
		let historySearch = null;

		/** 只认这个会话自己的对话区：找不到就返回 null（不能退而用别的会话，否则会去点别的会话的加载按钮）。 */
		function sessionRootExact(sessionId) {
			if (typeof sessionId !== "string" || sessionId === "") return null;
			return Array.from(document.querySelectorAll(CONTENT_SELECTOR))
				.find((root) => root.getAttribute("data-conversation-session") === sessionId) || null;
		}

		function earlierHistoryEdge(root) {
			return root !== null && typeof root.querySelector === "function" ? root.querySelector("[data-chat-history]") : null;
		}

		/** 还能往前加载的“加载更早的消息”按钮；没有更早的消息、按钮禁用或不存在时返回 null。 */
		function earlierHistoryButton(root) {
			const edge = earlierHistoryEdge(root);
			if (edge === null) return null;
			const button = edge.querySelector("button");
			if (button === null || button.disabled === true || button.hasAttribute("disabled")) return null;
			return button;
		}

		function historyRowsSignature(root) {
			const rows = root.querySelectorAll(HISTORY_ROW_SELECTOR);
			return String(rows.length) + ":" + (rows.length > 0 ? String(rows[0].getAttribute("data-chat-anchor-key") || rows[0].getAttribute("data-chat-node-key") || "") : "");
		}

		/** 停止进行中的历史查找（新的跳回、切换会话时）。 */
		function cancelHistorySearch() {
			if (historySearch !== null) historySearch.cancelled = true;
			historySearch = null;
		}

		/**
		 * 一页一页往前加载，直到按行键找到原消息（随后重新跳回）、已到对话开头、加载出错或加载不动。
		 * 只按行键找，不按文字找：加载过程中不会落到别处同样的文字上。
		 */
		function jumpAfterLoadingHistory(sessionId, anchor, quote) {
			cancelHistorySearch();
			const search = { cancelled: false };
			historySearch = search;
			let pages = 0;
			let announced = false;
			const finish = (found) => {
				if (historySearch === search) historySearch = null;
				if (search.cancelled) return;
				if (found) jumpToAnchor(sessionId, anchor, quote, true);
				else toast(translateFor(sessionId, "sourceLost"));
			};
			const found = (root) => findRowForAnchor(root, anchor, quote) !== null;
			const step = () => {
				if (search.cancelled) return;
				const root = sessionRootExact(sessionId);
				if (root === null) return finish(false);
				if (found(root)) return finish(true);
				const button = earlierHistoryButton(root);
				if (button === null || pages >= HISTORY_MAX_PAGES) return finish(false);
				if (!announced) {
					announced = true;
					toast(translateFor(sessionId, "loadingEarlier"));
				}
				const before = historyRowsSignature(root);
				pages += 1;
				try {
					button.click();
				} catch (error) {
					return finish(false);
				}
				let polls = 0;
				const wait = () => {
					if (search.cancelled) return;
					polls += 1;
					const live = sessionRootExact(sessionId);
					if (live === null) return finish(false);
					if (found(live)) return finish(true);
					const edge = earlierHistoryEdge(live);
					if (edge !== null && edge.getAttribute("data-chat-history") === "error") return finish(false);
					// 新的一页已经出现：再翻下一页（或发现已到开头）。
					if (historyRowsSignature(live) !== before) return step();
					// 按钮消失或禁用：已到对话开头。
					if (edge === null || earlierHistoryButton(live) === null) return finish(false);
					if (polls >= HISTORY_PAGE_POLLS) return finish(false);
					setTimeout(wait, HISTORY_POLL_MS);
				};
				setTimeout(wait, HISTORY_POLL_MS);
			};
			step();
		}

		/** 跳回失败时的提示：分不清是哪一处时单独说明，其余是“原文已变”。 */
		function missText(sessionId, ambiguous) {
			return translateFor(sessionId, ambiguous === true ? "sourceAmbiguous" : "sourceLost");
		}

		/** 「在原消息中显示」：若原消息所在折叠块被收起则自动点开，随后精准滚动并闪烁原文（找不到内层词时兜底闪烁所在行）。 */
		function jumpToAnchor(sessionId, anchor, quote, afterHistory) {
			const root = transcriptRoot(sessionId);
			if (root === null) {
				toast(translateFor(sessionId, "jumpFailed"));
				return false;
			}
			if (!isLocatableAnchor(anchor)) {
				toast(translateFor(sessionId, "sourceLost"));
				return false;
			}
			if (afterHistory !== true) cancelHistorySearch();
			const startTargetRow = findRowForAnchor(root, anchor, quote);
			if (startTargetRow === null) {
				// 原消息可能只是还没加载（长对话只加载最近一段）：自动往前加载再找。
				if (afterHistory !== true && earlierHistoryButton(sessionRootExact(sessionId)) !== null) {
					jumpAfterLoadingHistory(sessionId, anchor, quote);
					return true;
				}
				toast(translateFor(sessionId, "sourceLost"));
				return false;
			}
			const endTargetRow = isCrossRowAnchor(anchor) ? findRowByKeys(root, anchor.endKey, anchor.endNodeKey) : null;
			let triggeredAsyncExpand = false;
			if (startTargetRow !== null) {
				if (expandCollapsedAncestorsAndRow(root, startTargetRow, quote)) triggeredAsyncExpand = true;
			}
			if (triggeredAsyncExpand) foldTrace("jump: expanded enclosing folds");
			if (endTargetRow !== null && endTargetRow !== startTargetRow) {
				if (expandCollapsedAncestorsAndRow(root, endTargetRow, quote)) triggeredAsyncExpand = true;
			}

			if (!triggeredAsyncExpand) {
				const segments = resolveSegmentsForQuote(root, anchor, quote, new Map());
				const ambiguous = locateAmbiguous;
				const foldStages = foldFlipStages(segments, [startTargetRow, endTargetRow], quote);
				if (foldStages.length > 0) {
					jumpFlippingHeadTailFolds(sessionId, anchor, quote, foldStages);
					return true;
				}
				if (scrollAndFlashSegments(root, segments, startTargetRow)) {
					schedulePendingMarks(true);
					// 找到了原消息、只是分不清是哪一处：闪标题的同时说明原因。
					if ((segments === null || segments.length === 0) && ambiguous) toast(missText(sessionId, true));
					return true;
				}
				toast(missText(sessionId, ambiguous));
				return false;
			}

			// 刚刚自动点击了折叠头：主题可能先播完动画才放行点击，React 随后才挂载展开体，展开体还可能有铺开动画。
			// 等外层真正展开、页面安静后再找原文；内层「其余 N 行」也要等这时再按，否则会撞上外层的动画。
			let expandRows = [startTargetRow, endTargetRow].filter((row, index, all) => row !== null && all.indexOf(row) === index);
			const expandStartedAt = Date.now();
			let openedAt = null;
			/** 展开外层后又发现、并点开了的内层折叠次数（防止来回点）。 */
			let nestedPasses = 0;
			/** 行元素可能被宿主重新渲染替换：按行键重新取。 */
			const liveExpandRows = (liveRoot) => {
				const start = startTargetRow !== null && startTargetRow.isConnected !== false ? startTargetRow : findRowForAnchor(liveRoot, anchor, quote);
				const end = endTargetRow === null
					? null
					: (endTargetRow.isConnected !== false ? endTargetRow : findRowByKeys(liveRoot, anchor.endKey, anchor.endNodeKey));
				return [start, end].filter((row, index, all) => row !== null && all.indexOf(row) === index);
			};
			const finishAfterExpand = () => {
				const liveRoot = transcriptRoot(sessionId);
				if (liveRoot === null) return;
				const now = Date.now();
				const withinCap = now - expandStartedAt < FOLD_PRESS_CAP_MS;
				expandRows = liveExpandRows(liveRoot);
				// 1. 等外层折叠真正展开（主题可能先播完动画才放行点击），并且展开动画播完、页面安静。
				if (withinCap && (expandRows.some((row) => isRowDisclosureClosed(row)) || areasAnimating(expandRows))) {
					setTimeout(finishAfterExpand, FOLD_PRESS_POLL_MS);
					return;
				}
				if (openedAt === null) openedAt = now;
				// 2. 外层收起时，展开体（以及里面的小折叠，如任务清单的「N 项未变化」）还不在页面上，
				//    第一次展开时找不到它们：展开体挂载后再展开一遍。<details> 同步打开；若又点开了内层折叠，回到第 1 步等它。
				let clickedNested = false;
				for (const row of expandRows) {
					if (expandCollapsedAncestorsAndRow(liveRoot, row, quote)) clickedNested = true;
				}
				if (clickedNested && nestedPasses < 3 && withinCap) {
					nestedPasses += 1;
					openedAt = null;
					setTimeout(finishAfterExpand, 45);
					return;
				}
				const segs = resolveSegmentsForQuote(liveRoot, anchor, quote, new Map());
				const ambiguous = locateAmbiguous;
				// 3. 展开后 React 还在挂载内容：再等一小会儿（下一轮会再展开一遍内层小折叠）。
				if ((segs === null || segs.length === 0) && withinCap && now - openedAt < FOLD_FLIP_WAIT_MS) {
					setTimeout(finishAfterExpand, 55);
					return;
				}
				const foldStages = foldFlipStages(segs, [startTargetRow, endTargetRow], quote);
				if (foldStages.length > 0) {
					jumpFlippingHeadTailFolds(sessionId, anchor, quote, foldStages);
					return;
				}
				const ok = scrollAndFlashSegments(liveRoot, segs, expandRows[0] || startTargetRow);
				schedulePendingMarks(true);
				if (!ok) toast(missText(sessionId, ambiguous));
				else if ((segs === null || segs.length === 0) && ambiguous) toast(missText(sessionId, true));
			};
			setTimeout(finishAfterExpand, 45);
			return true;
		}

		function sanitizeJsonValue(value) {
			if (value === null || typeof value === "string" || typeof value === "boolean") return value;
			if (typeof value === "number") return Number.isFinite(value) ? value : null;
			if (Array.isArray(value)) return value.map((item) => sanitizeJsonValue(item));
			if (typeof value === "object") {
				const out = {};
				for (const key of Object.keys(value)) {
					const v = value[key];
					if (v !== undefined && typeof v !== "function") out[key] = sanitizeJsonValue(v);
				}
				return out;
			}
			return null;
		}

		function scanLinesWithOffsets(text) {
			const lines = [];
			let pos = 0;
			const len = text.length;
			while (pos <= len) {
				const nl = text.indexOf("\n", pos);
				if (nl === -1) {
					const lineEnd = len > pos && text.charCodeAt(len - 1) === 13 ? len - 1 : len;
					lines.push({ start: pos, end: lineEnd, text: text.slice(pos, lineEnd) });
					break;
				}
				const lineEnd = nl > pos && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
				lines.push({ start: pos, end: lineEnd, text: text.slice(pos, lineEnd) });
				pos = nl + 1;
			}
			return lines;
		}

		/**
		 * 按原始 UTF-16 坐标扫描消息中的所有引用块及其紧邻空行分隔，生成供
		 * uiConversation.userText 使用的有序不重叠候选节点列表。
		 */
		function buildQuoteUserTextNodes(text, compact) {
			if (typeof text !== "string" || text.indexOf(QUOTE_MARK) === -1) return [];
			const lines = scanLinesWithOffsets(text);
			const texts = lines.map((entry) => entry.text);
			const blocks = [];
			let index = 0;
			while (index < lines.length) {
				const entry = lines[index];
				const opener = quoteBlockOpener(entry.text);
				if (opener === null) {
					index += 1;
					continue;
				}
				const blockStart = entry.start + opener.prefix.length;
				const collected = collectQuoteBodyLines(texts, index, opener.mark);
				const blockEnd = lines[collected.next - 1].end;
				index = collected.next;
				const parsed = parseQuoteBody(collected.body);
				const signed = collected.body.some((line) => LOCATOR_LINE.test(line));
				if (signed && (parsed.quote.trim() !== "" || parsed.comment.trim() !== "") && blockEnd > blockStart) {
					blocks.push({
						start: blockStart,
						end: blockEnd,
						data: {
							quote: parsed.quote,
							comment: parsed.comment,
							ref: sanitizeJsonValue(parsed.wireRef),
							trailing: parsed.trailing,
							compact: compact === true,
						},
					});
				}
			}
			if (blocks.length === 0) return [];
			const candidates = [];
			let floor = 0;
			for (let i = 0; i < blocks.length; i += 1) {
				const block = blocks[i];
				let wsBefore = block.start;
				while (wsBefore > floor && /\s/u.test(text.charAt(wsBefore - 1))) wsBefore -= 1;
				if (wsBefore < block.start) {
					const rawBefore = text.slice(wsBefore, block.start);
					if (wsBefore === 0 || /[\r\n]/u.test(rawBefore)) {
						const displayBefore = compact === true && wsBefore > 0 ? " " : "";
						candidates.push({
							id: "text",
							start: wsBefore,
							end: block.start,
							data: { text: rawBefore, display: displayBefore },
						});
					}
				}
				candidates.push({
					id: QUOTE_TEXT_RULE_ID,
					start: block.start,
					end: block.end,
					data: block.data,
				});
				const ceiling = i + 1 < blocks.length ? blocks[i + 1].start : text.length;
				let wsAfter = block.end;
				while (wsAfter < ceiling && /\s/u.test(text.charAt(wsAfter))) wsAfter += 1;
				if (wsAfter > block.end) {
					const rawAfter = text.slice(block.end, wsAfter);
					if (wsAfter === text.length || /[\r\n]/u.test(rawAfter)) {
						const displayAfter = compact === true && wsAfter < text.length ? " " : "";
						candidates.push({
							id: "text",
							start: block.end,
							end: wsAfter,
							data: { text: rawAfter, display: displayAfter },
						});
						floor = wsAfter;
						continue;
					}
				}
				floor = block.end;
			}
			return candidates;
		}

		let cachedRuleQuery = { text: null, compact: false, nodes: [] };
		const quoteUserTextRule = {
			id: QUOTE_TEXT_RULE_ID,
			order: -20,
			match(text, from, context) {
				const compact = context !== null && context !== undefined && typeof context.read === "function"
					? context.read("collapseWhitespace") === true
					: false;
				if (typeof text !== "string" || text.indexOf(QUOTE_MARK) === -1) return undefined;
				let nodes;
				if (cachedRuleQuery.text === text && cachedRuleQuery.compact === compact) {
					nodes = cachedRuleQuery.nodes;
				} else {
					nodes = buildQuoteUserTextNodes(text, compact);
					cachedRuleQuery = { text: text, compact: compact, nodes: nodes };
				}
				for (let i = 0; i < nodes.length; i += 1) {
					if (nodes[i].start >= from) return nodes[i];
				}
				return undefined;
			},
		};

		function reactIcon(name, className, extra) {
			const path = ICONS[name];
			if (typeof path !== "string") {
				return react.createElement("span", { "aria-hidden": "true", className: className || undefined }, "•");
			}
			const paint = FILLED_ICONS.has(name)
				? { fill: "currentColor", stroke: "none" }
				: { fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round" };
			return react.createElement(
				"svg",
				Object.assign({ viewBox: ICON_VIEWBOX[name] || "0 0 16 16" }, paint, {
					"aria-hidden": "true",
					className: iconClass(name, className) || undefined,
				}, extra || {}),
				react.createElement("path", { d: path })
			);
		}

		/** conversation.user.text.node 插槽渲染器：来源标题 + 原文（4 行折叠）+ 批注 + 跳回原消息。 */
		/** 单击切换展开前等一下：双击、三击的第一下也是单击，等过了双击间隔才确定是“单击”。 */
		const QUOTE_CARD_CLICK_DELAY_MS = 250;

		function QuoteContextTextNode(props) {
			const [expanded, setExpanded] = typeof react.useState === "function" ? react.useState(false) : [false, () => {}];
			const clickTimer = typeof react.useRef === "function" ? react.useRef(null) : { current: null };
			if (typeof react.useEffect === "function") {
				react.useEffect(() => () => {
					if (clickTimer.current !== null) clearTimeout(clickTimer.current);
				}, []);
			}
			const node = props === null || props === undefined ? null : props.node;
			const data = node === null || node === undefined || node.data === undefined ? null : node.data;
			if (data === null) return null;
			const sessionId = typeof props.sessionId === "string" ? props.sessionId : null;
			const tr = (key) => {
				if (props !== null && props !== undefined && typeof props.t === "function") {
					const val = props.t(key);
					if (typeof val === "string" && val !== "") return val;
				}
				return translateFor(sessionId, key);
			};
			const quote = typeof data.quote === "string" ? data.quote : "";
			const comment = typeof data.comment === "string" ? data.comment : "";
			const trailing = typeof data.trailing === "string" ? data.trailing : "";
			const ref = data.ref !== undefined && data.ref !== null && typeof data.ref === "object" ? data.ref : null;
			if (data.compact === true) {
				const summary = firstLineOf(quote !== "" ? quote : comment, 36);
				return react.createElement(
					"span",
					{ className: "qctx-quote-inline", "data-qctx": "quote" },
					reactIcon("quote", undefined, hasCjk(summary) ? { "data-cjk": "" } : undefined),
					react.createElement("span", null, summary)
				);
			}
			const hasBody = quote.trim() !== "";
			const hasComment = comment.trim() !== "";
			const canReveal = ref !== null && ref.a !== null && typeof ref.a === "object" && Boolean(ref.a.key || ref.a.nodeKey);
			const onRevealClick = (event) => {
				event.preventDefault();
				event.stopPropagation();
				jumpToAnchor(sessionId, ref.a, quote);
			};
			const hasSelection = () => {
				const selection = typeof document !== "undefined" && typeof document.getSelection === "function" ? document.getSelection() : null;
				return selection !== null && selection.isCollapsed === false;
			};
			const onCardClick = (event) => {
				const target = event.target;
				if (target !== null && target !== undefined && target.nodeType === 1 && typeof target.closest === "function" && target.closest("button") !== null) return;
				if (!hasBody) return;
				if (clickTimer.current !== null) {
					clearTimeout(clickTimer.current);
					clickTimer.current = null;
				}
				// 双击、三击是在选字：不切换展开，免得卡片高度一变，要选的字跑到别处。
				if (Number(event.detail) > 1) return;
				// 拖选结束时也会触发 click。
				if (hasSelection()) return;
				clickTimer.current = setTimeout(() => {
					clickTimer.current = null;
					if (hasSelection()) return;
					setExpanded((prev) => !prev);
				}, QUOTE_CARD_CLICK_DELAY_MS);
			};
			const registerCard = (element) => {
				if (element !== null && element !== undefined) quoteCardExpanders.set(element, () => setExpanded(true));
			};
			const card = react.createElement(
				"span",
				{
					className: "qctx-quote-card",
					"data-qctx": "quote",
					ref: registerCard,
					"data-has-body": hasBody ? "true" : undefined,
					"data-expanded": expanded ? "true" : undefined,
					role: "group",
					onClick: onCardClick,
				},
				react.createElement(
					"span",
					{ className: "qctx-quote-main" },
					react.createElement(
						"span",
						{ className: "qctx-quote-head" },
						reactIcon("quote", undefined, hasCjk(tr("sourceFrom")) ? { "data-cjk": "" } : undefined),
						react.createElement("span", { className: "qctx-quote-title" }, tr("sourceFrom")),
						canReveal
							? react.createElement(
									"button",
									{
										type: "button",
										className: "qctx-quote-reveal",
										"aria-label": tr("showSource"),
										title: tr("showSource"),
										onClick: onRevealClick,
									},
									reactIcon("arrowUp")
								)
							: null
					),
					hasBody ? react.createElement("span", { className: "qctx-quote-body" }, quote) : null
				),
				hasComment ? react.createElement("span", { className: "qctx-quote-comment" }, comment) : null
			);
			if (trailing === "") return card;
			return react.createElement(
				"span",
				{ className: "qctx-quote-wrap" },
				card,
				react.createElement("span", { className: "qctx-quote-loose", "data-qctx": "loose" }, trailing)
			);
		}

		function installUserText(ctx) {
			ensureStyle(document);
			ctx.slots.inject("conversation.user.text.node", () =>
				ctx.slots.register(
					{
						name: "conversation.user.text.node",
						key: QUOTE_TEXT_RULE_ID,
						priority: 100,
						locale: NS,
					},
					QuoteContextTextNode
				)
			);
			const registerRuleOn = (scopeCtx) => {
				const uiConversation = scopeCtx && typeof scopeCtx.get === "function" ? scopeCtx.get("uiConversation") : scopeCtx ? scopeCtx.uiConversation : null;
				if (!uiConversation || !uiConversation.userText || typeof uiConversation.userText.register !== "function") return;
				scopeCtx.effect(() => uiConversation.userText.register(quoteUserTextRule), "quote-context: userText rule");
			};
			if (typeof ctx.inject === "function") {
				ctx.inject(["uiConversation"], (child) => {
					registerRuleOn(child);
				});
			} else {
				registerRuleOn(ctx);
			}
		}

		/* ------------------------------------------------------------------ *
		 * 插件入口
		 * ------------------------------------------------------------------ */

		function installComposer() {
			loadDrafts();
			ensureStyle(document);
			scheduleSync();
			if (typeof MutationObserver === "function" && document.body !== null && composerState.observer === null) {
				composerState.observer = new MutationObserver(onComposerMutations);
				composerState.observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: ["hidden", "open", "aria-expanded", "data-expanded", "data-open", "data-turn-process-hidden"],
				});
			}
			document.addEventListener("keydown", onSendKeyDownCapture, true);
			document.addEventListener("click", onSendClickCapture, true);
			document.addEventListener("pointerdown", onGlobalPointerDown, true);
			document.addEventListener("keydown", onGlobalKeyDown, true);
			document.addEventListener("scroll", onGlobalScroll, true);
			document.addEventListener("toggle", onGlobalFoldToggle, true);
			document.addEventListener("transitionend", onGlobalLayoutTransitionEnd, true);
			document.addEventListener("animationend", onGlobalLayoutTransitionEnd, true);
			document.addEventListener("pointerover", onMarksHoverChange, { capture: true, passive: true });
			document.addEventListener("pointerout", onMarksHoverChange, { capture: true, passive: true });
			window.addEventListener("resize", onGlobalResize);
			return uninstallComposer;
		}

		function onComposerMutations(records) {
			let flowFoldChanged = false;
			let forceRepaintMarks = false;
			let needsComposerSync = false;
			const containsComposerCard = (node) => {
				if (node === null || node === undefined || node.nodeType !== 1) return false;
				if (typeof node.matches === "function" && node.matches(CARD_SELECTOR)) return true;
				return typeof node.querySelector === "function" && node.querySelector(CARD_SELECTOR) !== null;
			};
			for (const record of records) {
				const target = record.target !== null && record.target !== undefined && record.target.nodeType === 1 ? record.target : record.target === null || record.target === undefined ? null : record.target.parentElement;
				if (target !== null && typeof target.closest === "function") {
					if (target.closest("[data-qctx]") !== null) {
						// 引用卡片展开/收起会改变截断与高度：重画待发高亮。
						if (record.type === "attributes" && record.attributeName === "data-expanded" && typeof target.matches === "function" && target.matches(".qctx-quote-card")) {
							flowFoldChanged = true;
							forceRepaintMarks = true;
						}
						continue;
					}
					if (target.closest("#" + PANEL_ID) !== null) continue;
					if (target.closest("[data-chat-flow]") !== null || target.closest('[data-testid="todo-panel"]') !== null) {
						if (record.type === "attributes") {
							flowFoldChanged = true;
							if (record.attributeName === "hidden" || record.attributeName === "open" || record.attributeName === "data-open" || record.attributeName === "data-expanded" || record.attributeName === "aria-expanded" || record.attributeName === "data-turn-process-hidden") {
								forceRepaintMarks = true;
							}
						} else if (record.type === "childList") {
							if (
								pendingMarkState.unresolvedCount > 0 ||
								(record.removedNodes && record.removedNodes.length > 0) ||
								(record.addedNodes && record.addedNodes.length > 0)
							) {
								flowFoldChanged = true;
							}
						}
						continue;
					}
				}
				if (target !== null && typeof target.closest === "function" && target.closest(CARD_SELECTOR) !== null) {
					needsComposerSync = true;
				} else if (record.type === "childList") {
					const added = Array.from(record.addedNodes || []);
					const removed = Array.from(record.removedNodes || []);
					if (added.some(containsComposerCard) || removed.some(containsComposerCard)) needsComposerSync = true;
				}
			}
			if (flowFoldChanged) {
				let anyPending = false;
				for (const list of draftQuotes.values()) {
					if (Array.isArray(list) && list.length > 0) {
						anyPending = true;
						break;
					}
				}
				if (anyPending) {
					if (foldPressesInFlight > 0) {
						// 插件正在替用户按折叠按钮：先别重画，免得在页面的折叠动画进行中做大量排版测量把动画拖慢；
						// 按完后跳回流程会自己重画。
					} else if (forceRepaintMarks) {
						pendingMarkState.retryStep = 0;
						scheduleSettledPendingMarks();
					} else {
						// 纯节点增删（AI 流式输出最常见）不强制：缓存的原文被卸载、换了节点或挪了位置时，
						// 缓存校验与位置签名都会让这次重画照常进行；什么都没变就直接短路。
						// 折叠里重挂载的高亮层被卸载时 mountedGroups 失联，同样不会被短路。
						if (pendingMarkState.unresolvedCount > 0) probeUnresolvedSoon();
						schedulePendingMarks();
					}
				}
			}
			if (needsComposerSync) {
				scheduleSync();
			}
		}

		function uninstallComposer() {
			document.removeEventListener("keydown", onSendKeyDownCapture, true);
			document.removeEventListener("click", onSendClickCapture, true);
			document.removeEventListener("pointerdown", onGlobalPointerDown, true);
			document.removeEventListener("keydown", onGlobalKeyDown, true);
			document.removeEventListener("scroll", onGlobalScroll, true);
			document.removeEventListener("toggle", onGlobalFoldToggle, true);
			document.removeEventListener("transitionend", onGlobalLayoutTransitionEnd, true);
			document.removeEventListener("animationend", onGlobalLayoutTransitionEnd, true);
			document.removeEventListener("pointerover", onMarksHoverChange, { capture: true, passive: true });
			document.removeEventListener("pointerout", onMarksHoverChange, { capture: true, passive: true });
			for (const timer of marksHover.timers) clearTimeout(timer);
			marksHover.timers.length = 0;
			marksHover.row = null;
			window.removeEventListener("resize", onGlobalResize);
			if (composerState.observer !== null) {
				composerState.observer.disconnect();
				composerState.observer = null;
			}
			if (composerState.syncTimer !== null) {
				clearTimeout(composerState.syncTimer);
				composerState.syncTimer = null;
			}
			for (const timer of Array.from(cooldownTimers.values())) clearTimeout(timer);
			cooldownTimers.clear();
			if (pendingMarkState.raf !== null) {
				if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(pendingMarkState.raf);
				else clearTimeout(pendingMarkState.raf);
				pendingMarkState.raf = null;
			}
			if (panelFocusPulseTimer !== null) {
				clearTimeout(panelFocusPulseTimer);
				panelFocusPulseTimer = null;
			}
			imeActive = false;
			imeComposingUntil = 0;
			clearAllPendingMarkNodes();
			hideBadgeTooltip();
			disconnectPendingMarkObserver();
			disconnectPanelCardObserver();
			for (const restore of Array.from(shellSinkRestores.values())) restore();
			shellSinkRestores.clear();
			for (const stop of Array.from(inputWatches.values())) stop();
			inputWatches.clear();
			lastPlainDraft.clear();
			lastUnfoldedRaw.clear();
			unfoldingSessions.clear();
			for (const record of Array.from(folds.values())) {
				if (record.timer !== null) clearInterval(record.timer);
			}
			folds.clear();
			closePanel();
			if (composerState.panel !== null) {
				composerState.panel.remove();
				composerState.panel = null;
			}
			for (const card of Array.from(composerState.anchors.keys())) removeAnchor(card);
		}

		const inject = ["slots", "locale"];

		function apply(ctx) {
			if (typeof document === "undefined") return;
			pluginCtx = ctx;
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "precise-quote: dictionaries");
			ctx.slots.inject("conversation.input.overlay", () =>
				ctx.slots.register(
					{
						name: "conversation.input.overlay",
						id: "precise-quote.bridge",
						order: 10,
						locale: NS,
						inject: () => ({}),
					},
					QuoteBridge
				)
			);
			ctx.effect(() => {
				if (typeof document === "undefined") return () => {};
				ensureStyle(document);
				attachP2Listeners();
				return () => detachP2Listeners();
			}, "precise-quote: selection bar");
			ctx.effect(() => installComposer(), "precise-quote: quote chip");
			if (typeof ctx.inject === "function") {
				ctx.inject(["conversation"], () => {
					for (const sid of Array.from(sessions.keys())) {
						ensureShellSinkHook(sid);
						if (!inputWatches.has(sid)) bindSessionInputWatch(sid);
						maintainMarker(sid);
					}
				});
			}
			installUserText(ctx);
			ctx.effect(() => {
				if (typeof window === "undefined") return () => {};
				window.__dshPreciseQuote = window.__dshQuoteContext = {
					version: "0.7.1",
					sessions: () => Array.from(sessions.keys()),
					probe: () => ({
						sessions: Array.from(sessions.keys()),
						hasSlots: pluginCtx !== null && typeof pluginCtx.get === "function" && pluginCtx.get("slots") !== undefined,
						barMode: barState.mode,
						quoteCount: Array.from(draftQuotes.values()).reduce((sum, list) => sum + list.length, 0),
						panelOpen: composerState.open,
					}),
					state: () => ({
						mode: barState.mode,
						quote: barState.quote === null ? null : barState.quote.text,
						sessionId: barState.sessionId,
						chips: Array.from(composerState.anchors.entries()).map(([card, anchor]) => ({ sessionId: sessionOfCard(card), count: (anchor.querySelector(".qctx-chip-count") || {}).textContent || "" })),
						panel: { open: composerState.open, sessionId: composerState.sessionId, pinned: composerState.pinned, editing: composerState.editing },
						drafts: Array.from(draftQuotes.entries()).map(([id, list]) => ({ sessionId: id, count: list.length, quotes: list.map((item) => ({ id: item.id, text: item.text, comment: item.comment })) })),
					}),
					composeOutgoing: (sessionId, draft, items) => composeOutgoing(sessionId, draft, items || quoteItemsOf(sessionId)),
					fold: (sessionId) => foldPendingQuotes(sessionId),
					openPanel: (sessionId) => openPanel(sessionId, { pin: true }),
					closePanel: () => closePanel(),
					renderPanel: () => { renderPanel(); positionPanel(); },
					addQuote: (sessionId, text, comment) => {
						const item = makeQuoteItem({ text: text, anchor: { key: "", ordinal: 1, prefix: "", suffix: "" } }, comment || "");
						quoteItemsOf(sessionId).push(item);
						saveDrafts();
						markerCooldown.delete(sessionId);
						maintainMarker(sessionId);
						scheduleSync();
						return item.id;
					},
					clearQuotes: (sessionId) => clearQuoteItems(sessionId),
					/** 诊断用：列出当前画在页面上的待发高亮块，并报告同组内互相重叠的块数（单行文本，便于复制）。 */
					marks: () => {
						const groups = typeof document.querySelectorAll === "function" ? Array.from(document.querySelectorAll(".qctx-pending-group")) : [];
						return groups.map((group) => {
							const items = Array.from(group.querySelectorAll(".qctx-pending-mark")).map((mark) => {
								const rect = typeof mark.getBoundingClientRect === "function" ? mark.getBoundingClientRect() : null;
								return rect === null ? null : [rect.left, rect.top, rect.width, rect.height].map((value) => String(Math.round(value))).join(",");
							}).filter((item) => item !== null);
							let overlaps = 0;
							for (let a = 0; a < items.length; a += 1) {
								for (let b = a + 1; b < items.length; b += 1) {
									const one = items[a].split(",").map(Number);
									const other = items[b].split(",").map(Number);
									const overlapX = Math.min(one[0] + one[2], other[0] + other[2]) - Math.max(one[0], other[0]);
									const overlapY = Math.min(one[1] + one[3], other[1] + other[3]) - Math.max(one[1], other[1]);
									if (overlapX > 1 && overlapY > 1) overlaps += 1;
								}
							}
							const layer = group.parentElement;
							const box = layer !== null && typeof layer.getBoundingClientRect === "function" ? layer.getBoundingClientRect() : null;
							return "count=" + String(items.length)
								+ " overlaps=" + String(overlaps)
								+ " layerBox=[" + (box === null ? "?" : [box.left, box.top, box.width, box.height].map((value) => String(Math.round(value))).join(",")) + "]"
								+ " marks=[" + items.join(" | ") + "]";
						});
					},
					jumpToAnchor: (sessionId, anchor, quote) => jumpToAnchor(sessionId, anchor, quote),
					quoteRuns: () => 0,
					userTextRule: quoteUserTextRule,
					quoteBlock: (text, comment, ref) => quoteBlock(text, comment, ref),
					splitQuoteRuns: (text) => splitQuoteRuns(text),
					encodeRef: (data) => encodeRef(data),
					decodeRef: (value) => decodeRef(value),
					/**
					 * 诊断用：逐条待发引用报告解析与绘制结果，用来区分“定位不到”和“画不出来”。
					 * 每项给出：目标行是否找到、是否隐藏/收起、行内是否含该文字、分段数与每段矩形数。
					 */
					diagnose: () => {
						const report = [];
						for (const [sessionId, list] of draftQuotes) {
							if (!Array.isArray(list) || list.length === 0) continue;
							const root = transcriptRoot(sessionId);
							for (const item of list) {
								const anchor = item.anchor === null || item.anchor === undefined ? null : item.anchor;
								const row = root === null ? null : findRowForAnchor(root, anchor, item.text);
								const segs = root === null ? null : resolveSegmentsForQuote(root, anchor, item.text, new Map());
								const parts = [];
								parts.push("text=" + JSON.stringify(String(item.text || "").slice(0, 24)));
								if (anchor === null) parts.push("anchor=null");
								else parts.push("anchor=" + anchor.key + "/" + anchor.nodeKey + "@" + anchor.start + " inBody=" + String(anchor.inBody));
								if (row === null) parts.push("row=null");
								else {
									const rowText = String(row.textContent || "");
									parts.push(
										"row=" + String(row.getAttribute("data-chat-node-key") || "(no-node-key)")
										+ " <" + String(row.tagName || "") + ">"
										+ " hidden=" + String(isRowHiddenOrCollapsed(row))
										+ " closed=" + String(isRowDisclosureClosed(row))
										+ " len=" + String(rowText.length)
										+ " contains=" + String(textMatchesQuote(rowText, item.text))
									);
								}
								parts.push(segs === null ? "segs=null" : "segs=" + String(segs.length) + " rects=[" + segs.map((seg) => String(normalizedLineRects(seg.range).length)).join(",") + "]");
								// 逐段报告挂载容器与其矩形、以及第一块高亮的落点，用于判断“画了但看不到”。
								if (segs !== null && root !== null) {
									const column = typeof root.querySelector === "function" ? root.querySelector("[data-chat-flow]") : null;
									const mounts = segs.map((seg) => {
										const rects = normalizedLineRects(seg.range);
										const container = resolveMarkContainer(seg.row, column, seg.range);
										const box = container !== null && typeof container.getBoundingClientRect === "function" ? container.getBoundingClientRect() : null;
										const first = rects.length > 0 ? rects[0] : null;
										return String(container === null ? "?" : container.tagName || "?")
											+ " box=[" + (box === null ? "?" : [box.left, box.top, box.width, box.height].map((value) => String(Math.round(value))).join(",")) + "]"
											+ " first=[" + (first === null ? "?" : [first.left, first.top, first.width, first.height].map((value) => String(Math.round(value))).join(",")) + "]";
									});
									parts.push("mount=" + mounts.join(" | "));
								}
								report.push(parts.join(" › "));
							}
						}
						return report;
					},
				};
				return () => {
					delete window.__dshPreciseQuote;
					delete window.__dshQuoteContext;
				};
			}, "precise-quote: probe");
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.__testing = {
			readSelection,
			findRowForAnchor,
			textMatchesQuote,
			subsequenceSpanIgnoringDigits,
			isRowDisclosureClosed,
			isCachedRangeLive,
			processGroupHeaderEl,
			resolveSegmentsForQuote,
			foldFlipStages,
			waitFoldStates,
			pressFolds,
			jumpToAnchor,
			clampedCardsHiding,
			collectTextNodes,
			onMarksHoverChange,
			renderPendingMarks,
			quoteItemsOf,
			fadeTouchesHighlight,
			lastLocateWasAmbiguous: () => locateAmbiguous,
			badgeLineRects,
			anchorFromLiveSegments,
			decodePath,
			encodePath,
			calibrateCrossRowEndOffset,
			scrollAndFlashSegments,
			rangeForQuote,
			normalizedLineRects,
			textNodeRectsForRange,
			mergeSameLineRects,
			badgeAnchorRect,
			clipRectsToAncestorScrollboxes,
			subtractRectsAgainst,
			dropCoveredRects,
			translateFor,
			sessions,
			quoteBlock,
			splitQuoteRuns,
			encodeRef,
			decodeRef,
			firstLineOf,
			withCount,
			stripMarker,
			composeOutgoing,
			buildQuoteUserTextNodes,
			quoteUserTextRule,
			QuoteContextTextNode,
		};
		return module.exports;
	},
});
