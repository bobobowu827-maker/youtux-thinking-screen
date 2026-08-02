# Changelog

## v2.11.0
- DeepSeek 整理 Prompt 可在面板编辑、保存到本机、一键恢复默认；支持占位符 `{{platform}}`。点「DeepSeek 整理」时也会自动保存当前 prompt。

## v2.10.7
- 扩展失效时 Obsidian 相关按钮不再刷 `Uncaught Extension context invalidated`；改为中文提示刷新页面。

## v2.10.6
- 碎念双写：`chrome.storage` + 页面 `localStorage` 备份；扩展失效时不再静默丢数据，并红字提示先复制 Markdown。

## v2.10.5
- 扩展在 `chrome://extensions` 重新加载后，旧标签页不再抛 `Extension context invalidated`；操作会提示「请刷新本页面后再用思考屏」。

## v2.10.4
- Obsidian 写入：权限未授予时不再自动 `requestPermission`（会报 User activation）；改为点「开始写入」。已授权时仍自动写入。

## v2.10.3
- 重做输入：去掉 ⌘M/焦点自动暂停等复杂逻辑；光标在输入框时不暂停。
- 修复 Enter 无法记下（快捷键拦截误伤）；Enter 记下，Shift+Enter 换行。

## v2.10.2
- （已回滚思路）曾改 Typeless 收听暂停，导致 Enter 异常。

## v2.10.1
- Typeless：思考屏开启时按 ⌘M / Ctrl+M，自动聚焦碎念框并暂停视频（不必先手动点输入框）。

## v2.10.0
- Obsidian 直写改为**选文件夹**（无需 Local REST 插件）：选一次并记住，之后写入 `Youtux/标题-碎念.md` + `标题-整理.md`（有 DeepSeek 稿时）。

## v2.9.0
- b23.tv 自动展开、分享包、Canvas、双通道音频；曾用 REST 直写（已由 v2.10 替换）。

## v2.8.0

日常自用闭环定版（思考屏 / Typeless / DeepSeek / 快捷键隔离）。

## v2.7.x – v2.5.0

见 git 历史与先前 CHANGELOG 条目。
