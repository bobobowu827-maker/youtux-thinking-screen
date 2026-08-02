# Youtux 思考屏 v2.11

在 **YouTube / Bilibili** 上一键进入思考屏：时间码碎念、DeepSeek、Obsidian 文件夹直写、Canvas、双通道原声。

## 社区期望（请先读）

本项目以 **MIT** 协议发布（见 [LICENSE](LICENSE)），法律上允许他人使用与再分发。

作者的期望是：

- 欢迎个人学习、自用、改代码、提 PR、非商业分享安装包  
- **不希望**他人把本项目（含改版）做成收费产品、付费扩展商店上架、或以此为主的商业服务拿去卖钱  

若你打算商用，请先联系作者沟通。感谢理解。

## Obsidian 写入

1. 「选择 Obsidian 文件夹」→ 选你的库（**只做一次**，会记住）  
2. 「写入 Obsidian」→ `库/Youtux/标题-碎念.md`，若已 DeepSeek 整理再写 `标题-整理.md`  

无需安装 Local REST 插件。

## DeepSeek 整理 Prompt

面板内可编辑整理 Prompt，支持「保存 Prompt / 恢复默认」。占位符 `{{platform}}` 会替换为 `youtube` / `bilibili`。

## 安装 / 打包

见 [INSTALL.md](INSTALL.md)。`npm run pack` → `release/*.zip`。

## License

[MIT](LICENSE)
