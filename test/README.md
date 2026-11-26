# test

纯 Node 回归网，无测试框架：

- `check.mjs`：manifest、exports、bundle patch、locale 对齐、图标、client bundle 特征。
- `quote.mjs`：`ref:` 单条/跨条坐标往返、前后各 16 字符与截取方向、分隔符转义、非 `ref:` 定位行按普通文本处理、普通输入防误识别、发送拼接与零宽标记剔除。
- `render.mjs`：用 React 轻量桩验证 userText 区间、消息内引用卡、`ref:` 定位行不泄漏、非 `ref:` 定位行不恢复跳回和紧凑预览。
- `location.mjs`：文件摘要的 CSS 隐藏提示过滤、选区到发送坐标的往返、已有 `ref:` 引用恢复定位、悬停文字切换、精确端点与普通消息零额外样式读取；样式状态由测试桩提供。
- `dom.mjs`：最小 DOM/Range/MutationObserver/localStorage 垫片（MIT，来自 dsh-quote-deck）。

## 命令

```bash
npm test
```

测试在 Node 中离线运行，DOM、React、样式状态和几何信息由测试桩提供，无需启动 DSH。

## 红线

新增行为必须带断言；不许删断言或放宽期望值换绿。
