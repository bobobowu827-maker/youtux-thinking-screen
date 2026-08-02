# YoutuxTypeless × Obsidian — PRD

## 1. 产品目标

做一个浏览器插件，让用户可以在看 YouTube / Bilibili 视频时边看边记时间戳笔记，最后一键用 DeepSeek 生成结构化 Obsidian 笔记。

核心诉求：
- **零配置使用**：装插件、点图标就能用，不再需要 `npm run dev`。
- **Bilibili 无 CORS**：用 Extension 的 background service worker 带用户 Cookie 请求 Bilibili API。
- **YouTube 保持简单**：继续用官方 IFrame API，字幕走 no-cors 的第三方转写。
- **笔记 + 导出**：记录时间戳笔记，按视频时间或记录时间排序，生成 Markdown 并复制/下载。

## 2. 用户流程

1. 用户安装并固定扩展图标。
2. 点击扩展图标 → 在新标签页打开 `chrome-extension://<id>/app/index.html`。
3. 粘贴 YouTube 或 Bilibili 链接，点击“开始”。
4. 扩展自动获取视频标题、UP 主 / 作者、封面、字幕列表。
5. 用户加载字幕后，边看边在右侧输入笔记，回车记录当前时间戳。
6. 输入 DeepSeek API key，点击“生成 Obsidian 笔记”。
7. 可复制或下载 `.md` 文件。

## 3. 功能清单

| 模块 | 功能 | 实现方式 |
|------|------|----------|
| 视频播放 | YouTube 内嵌播放 | 直接嵌入 `youtube.com/embed` + `postMessage` 控制/监听时间 |
| 视频播放 | Bilibili 内嵌播放 | `player.bilibili.com` iframe |
| URL 解析 | 支持 `youtube.com`、`youtu.be`、`bilibili.com/video/BV...`、`/BV...`、`b23.tv` | `src/lib/video.ts` + `src/lib/bilibili.ts` |
| BV 号 | 大小写敏感，只规范 `BV` 前缀 | `normalizeBvid` |
| 元数据 | YouTube 标题/作者/封面 | YouTube oEmbed |
| 元数据 | Bilibili 标题/作者/时长/封面/字幕列表 | Extension background fetch（带 Cookie） |
| 字幕 | YouTube 字幕 | `fetchYouTubeTranscript` |
| 字幕 | Bilibili 字幕 | Extension background 通过 WBI 签名调用 `x/player/wbi/v2` 取字幕 URL，失败时允许手动粘贴 JSON |
| 播放器控制 | 点击字幕跳转到对应时间 | `VideoPlayer.seekTo`：YouTube API / Bilibili postMessage |
| 播放器控制 | 记录笔记时取当前时间 | YouTube API；Bilibili 通过 content script 读取 `<video>` 时间 |
| 笔记 | 增删改、撤销删除、按视频时间/记录时间排序 | React state + `localStorage` |
| 总结 | 用 DeepSeek API 生成 Obsidian 风格 Markdown | `src/lib/deepseek.ts` |
| 导出 | 复制到剪贴板、下载 `.md` | Blob + anchor / clipboard API |
| 设置 | DeepSeek key、Bilibili 公共 CORS 代理（非扩展环境兜底） | `localStorage` |

## 4. 技术架构

### 4.1 插件结构（推荐发布形态）

```
extension/
├── manifest.json        # MV3，声明权限、CSP、action、content_scripts
├── background.js        # service worker：Bilibili API 代理 + action 点击打开应用
│                        # 同时识别当前标签页视频 URL，自动预填到应用
├── content.js           # 注入 player.bilibili.com iframe，直接读取 `<video>` 并转发消息
├── sandbox.html         # 沙箱页，用于 YouTube IFrame API 降级兜底
├── sandbox.js           # 沙箱页内加载 YouTube IFrame API 并与父页面通信
└── app/                 # 打包后的 React 应用（npm run build:extension 生成）
    ├── index.html
    └── assets/
```

### 4.2 消息链路

- **扩展页面（app）→ background**：`chrome.runtime.sendMessage({ action, ... })`
  - 支持 `FETCH_VIDEO_INFO`、`FETCH_SUBTITLE_LIST`、`FETCH_SUBTITLE`
- **扩展页面 → Bilibili iframe**：`postMessage({ type: 'YTBL_REQUEST', ... })`
  - 用于 `SEEK`、`GET_CURRENT_TIME`
- **Bilibili iframe（content.js）→ 扩展页面**：`postMessage({ type: 'YTBL_EVENT', ... })`
  - content script 直接操作 DOM 读取 `<video>`，发送 `TIME_UPDATE`、`PLAYER_READY`

### 4.3 开发态（localhost）

`npm run dev` 启动 Vite 开发服务器，Bilibili API 走本地 `/api/proxy` 与 `/api/resolve`，同时扩展也可以桥接带 Cookie 请求。

## 5. 构建与发布

```bash
# 开发
npm run dev

# 构建生产包（dist/）
npm run build

# 构建完整插件（把 dist/ 复制到 extension/app/）
npm run build:extension
```

发布步骤：
1. 执行 `npm run build:extension`。
2. 打开 Chrome `chrome://extensions/`，开启“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择 `extension/` 文件夹。
4. 扩展 ID 固定为 `1930a3fc33651122f6d98fef4b597b8a`（由 `manifest.json` 中的 `key` 派生）。
5. 固定扩展图标到工具栏，点击即可使用。

## 6. 关键实现细节

### 6.1 Bilibili BV 号

```ts
function normalizeBvid(id: string): string {
  if (id.length >= 2 && id.slice(0, 2).toUpperCase() === 'BV') {
    return 'BV' + id.slice(2);
  }
  return id;
}
```

Bilibili BV 号只有前两位前缀大小写不敏感，后面必须原样保留。

### 6.2 扩展页面识别

`src/lib/bilibiliExtension.ts` 优先使用内部消息通道：

```ts
if (chrome.runtime.id) {
  chrome.runtime.sendMessage(request, handleResponse);
} else {
  chrome.runtime.sendMessage(EXTENSION_ID, request, handleResponse);
}
```

这样同一扩展页面直接调用 background，localhost 开发页面则通过外部消息 ID 调用。

### 6.3 CSP

MV3 不允许扩展页面直接加载远程脚本，因此 YouTube 不再使用 `iframe_api` 外部脚本，而是直接嵌入 `youtube.com/embed` 并通过 `postMessage` 控制。`manifest.json` 中声明：

```json
"content_security_policy": {
  "extension_pages": "script-src 'self'; object-src 'self'; frame-src 'self' https://www.youtube.com https://player.bilibili.com; connect-src 'self' https://www.youtube.com https://*.youtube.com https://api.bilibili.com https://aisubtitle.hdslb.com; img-src 'self' https: data:;"
}
```

## 7. 后续可优化方向

- 支持更多视频网站（Twitter/X、抖音等）。
- 笔记持久化到 Obsidian 本地仓库（通过 Obsidian 插件或文件系统访问）。
- 快捷键呼出侧边面板（`chrome.sidePanel`）。
- 自动识别当前标签页视频并填充 URL。
