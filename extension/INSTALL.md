# 安装 Youtux 思考屏

1. 解压本压缩包，得到文件夹（内含 `manifest.json`）。
2. Chrome 打开 `chrome://extensions/` → 打开「开发者模式」。
3. 「加载已解压的扩展程序」→ 选中**解压后的整个文件夹**。
4. 打开 YouTube 或 Bilibili 视频页，点工具栏图标进入思考屏。

## 可选

- **Typeless**：系统听写，对着碎念框说即可。
- **DeepSeek**：在面板填 API Key，点「DeepSeek 整理」。整理 Prompt 可直接改并「保存 Prompt」，不满意点「恢复默认」。占位符 `{{platform}}` 会换成 youtube / bilibili。
- **Obsidian 直写（推荐）**：
  1. 点「选择 Obsidian 文件夹」→ 选中你的 Obsidian 库（或库里任意目录），**只需一次**。
  2. 之后点「写入 Obsidian」：会在该目录下创建 `Youtux/标题-碎念.md`，若已整理过再写 `标题-整理.md`。
  3. 浏览器若提示重新授权，点允许即可。
- **b23.tv**：点扩展图标会自动展开短链再进思考屏。

改代码后：扩展页点「重新加载」，并刷新视频页。
