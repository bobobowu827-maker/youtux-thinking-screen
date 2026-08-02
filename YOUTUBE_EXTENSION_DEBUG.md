# YouTube 扩展环境修复过程记录

> **状态（2026-07-11）：主路径已弃用。**  
> v2 改为 YouTube 页内思考屏（见 `README.md`、`docs/FEASIBILITY-youtube-focus.md`）。  
> 下文仅作历史排查档案，勿继续在此方向打补丁。

## 目标（历史）

让 Chrome 扩展（MV3）页面 `chrome-extension://<id>/app/index.html` 能正常内嵌播放 YouTube 视频，包括时间同步、seek、错误回退等。

## 环境约束

- Chrome 149（branded）。
- Google 在 Chrome 137+ 的 branded 版本中移除了 `--load-extension` 命令行加载未打包扩展的支持，因此**无法做 headless 自动化扩展加载测试**，只能手动到 `chrome://extensions/` 加载/重载。
- 扩展页 CSP 由 `manifest.json` 的 `content_security_policy.extension_pages` 控制，默认禁止加载远程脚本。

## 已尝试方案与结论

### 1. sandbox.html 沙箱页（已废弃）

- **思路**：把 YouTube 播放器放进 `extension/sandbox.html`，利用 sandbox 的独立 CSP 加载 YouTube IFrame API。
- **失败原因**：sandbox 页的 origin 是 opaque（`null`），YouTube 嵌入 iframe 向父页 `postMessage` 时，`event.origin` 为 `https://www.youtube.com`，而父页（sandbox）origin 为 `null`，YouTube IFrame API 无法把 `onReady` / `onError` / `infoDelivery` 事件传回沙箱页，导致播放器永远等不到就绪事件，20 秒后超时。
- **处理**：已移除 `extension/sandbox.html`、`extension/sandbox.js` 及 manifest 中的 `sandbox` 配置。

### 2. DNR 动态 Referer 规则（已废弃）

- **思路**：通过 `declarativeNetRequest` 为 YouTube 嵌入请求补 Referer，试图绕过 Error 150/153。
- **失败原因**：Error 150/153 是 YouTube 对 embedder origin/Referer 的校验，DNR 规则无法改变扩展页本身的 origin，且部分视频上传者本身禁止嵌入，无法绕过。
- **处理**：`background.js` 安装时移除动态规则 ID 100；`extension/rules.json` 仅保留 Bilibili CDN Referer 规则。

### 3. 扩展页直接加载远程 YouTube IFrame API（已废弃）

- **思路**：直接在 `chrome-extension://.../app/index.html` 中创建 `YT.Player`，通过远程 `https://www.youtube.com/iframe_api` 加载 API。
- **失败原因**：MV3 扩展页 CSP 禁止加载远程脚本，Remote API 脚本会被 CSP 拦截。
- **处理**：改为本地打包 API 脚本。

### 4. 本地打包 YouTube IFrame API（当前方案）

- **思路**：把 YouTube IFrame API 的 loader 与 widget 脚本抓取到扩展目录，扩展页只加载本地副本。
- **新增 / 修改文件**：
  - `extension/youtube_iframe_api_loader.js`：官方 loader，被修改成根据自身 `src` 计算 widget 脚本绝对路径；v1.0.3 进一步改为优先读取 `window.__YOUTUBE_IFRAME_API_WIDGET_URL__`，回退到 `document.currentScript` / `querySelector` 查找，防止动态注入 async 脚本时 `currentScript` 为 `null` 导致相对路径 404。
  - `extension/youtube_iframe_api.js`：官方 widget 脚本；v1.0.3 修改了 embed URL 构建逻辑，在 `chrome-extension:` / `moz-extension:` 协议下不再向 YouTube 写入 `origin` 参数，避免扩展 origin 触发 150/153。
- **调用方式**：
  - `src/components/YouTubePlayer.tsx` 中通过 `chrome.runtime.getURL('youtube_iframe_api_loader.js')` 注入脚本。
  - 普通网页/直接模式仍使用远程 `https://www.youtube.com/iframe_api`。
- **CSP 变更**：
  - `script-src` 从 `'self' https://www.youtube.com https://s.ytimg.com` 收紧为 `'self'`。
  - `frame-src` 仍保留 YouTube / nocookie 域。
- **回退策略**：
  - 先尝试 `https://www.youtube.com`，若触发 Error 150/153，则回退到 `https://www.youtube-nocookie.com`。
  - 若仍失败，显示“该视频禁止嵌入或加载失败”并提供“在 YouTube 打开”。

## 已完成的本地验证

由于 branded Chrome 禁止命令行加载扩展，自动化真实扩展测试不可行，只做了以下模拟测试：

| 测试 | 结果 |
|------|------|
| 本地 HTTP 服务器根目录直接加载 `youtube_iframe_api_loader.js` + widget | ✅ `onReady` 正常触发 |
| 模拟扩展页路径 `/app/index.html` 加载根目录的 loader，widget 从根目录解析 | ✅ `onReady` 正常触发，路径解析正确 |
| 使用可嵌入测试视频 `M7lc1UVf-VE`（nocookie 域） | ✅ 无 150/153 错误，播放器就绪 |
| 使用受限视频 `jfKfPfyJRdk` | ❌ 触发 150，符合预期，无法绕过 |
| `npm run lint` | ✅ 0 warnings / 0 errors |
| `npm run build:extension` | ✅ 构建成功 |

> 注意：以上测试均是在 `http://localhost` 或 `file://` 环境下进行的，**不是真实 `chrome-extension://` origin**。

## 用户反馈

用户手动在真实扩展环境测试后反馈：**还是不行**。

当前尚未拿到真实扩展页面的 DevTools Console / Network 报错，因此无法确定具体失败点。

## 下一步排查清单（请 GLM 重点确认）

1. **确认扩展已重新加载**
   - 每次修改 `extension/` 后，必须到 `chrome://extensions/` 点击「重新加载」按钮。
   - 若未重载，旧代码仍在运行。

2. **打开扩展页 DevTools，查看 Console**
   - 重点寻找：
     - `Refused to load the script` / CSP 相关错误。
     - `GET chrome-extension://<id>/youtube_iframe_api_loader.js net::ERR_FILE_NOT_FOUND`
     - `GET chrome-extension://<id>/youtube_iframe_api.js net::ERR_FILE_NOT_FOUND`
     - YouTube IFrame API 相关的 `onError` 错误码。
     - 任何 `chrome.runtime` 未定义报错。

3. **确认文件存在且路径正确**
   - 构建后应存在：
     - `extension/youtube_iframe_api_loader.js`
     - `extension/youtube_iframe_api.js`
     - `extension/app/index.html`
   - 在扩展页地址栏直接访问：
     - `chrome-extension://<id>/youtube_iframe_api_loader.js`
     - `chrome-extension://<id>/youtube_iframe_api.js`
     - `chrome-extension://<id>/app/index.html`
   - 任一返回 `ERR_FILE_NOT_FOUND` 都说明文件未被打包进扩展。

4. **确认使用的是可嵌入测试视频**
   - 建议先用 `M7lc1UVf-VE` 测试，排除视频本身禁止嵌入的情况。
   - 测试 URL：`chrome-extension://<id>/app/index.html?url=https://www.youtube.com/watch?v=M7lc1UVf-VE`

5. **检查 CSP 是否生效**
   - Console 中不应出现 CSP 拦截 `youtube_iframe_api_loader.js` 或 `youtube_iframe_api.js` 的报错。
   - 当前 CSP：`script-src 'self'; object-src 'self'; frame-src 'self' https://www.youtube.com https://*.youtube.com https://www.youtube-nocookie.com ...`

6. **检查 loader 是否正确注入**
   - 在扩展页 DevTools 的 Elements 中查看 `<head>` 是否出现了：
     ```html
     <script src="chrome-extension://<id>/youtube_iframe_api_loader.js" async=""></script>
     ```
   - 在 Console 中输入 `window.YT` 应在脚本加载完成后返回对象。

7. **确认扩展 ID**
   - manifest 中指定了固定 `key`，理论上扩展 ID 应为：
     ```
     bjdakdpmddgfbbccpgnjipopelfjhlik
     ```
   - 若手动加载后 ID 不是这个值，可能是 key 无效或被忽略。

## 可能的问题方向（待验证）

- **loader 注入失败**：`chrome.runtime.getURL` 在扩展页不可用或返回错误路径。
- **widget 脚本 404**：`youtube_iframe_api.js` 相对路径解析错误（虽然已做本地测试，但真实扩展环境可能不同）。
- **CSP 限制 trustedTypes**：loader 使用了 `trustedTypes.createPolicy`，若扩展页 CSP 有 `trusted-types` 限制可能失败（当前未设置）。
- **YouTube 对 `chrome-extension://` origin 的额外限制**：即使脚本加载成功，YouTube 可能直接拒绝 `chrome-extension://` origin 的嵌入请求，导致 150/153 且 nocookie 也无效。
- **扩展未真正加载**：branded Chrome 对未打包扩展的加载策略变化，导致加载的是旧版本或加载失败。

## 建议交给 GLM 的下一步动作

1. 请用户重新加载扩展后，打开扩展页 DevTools，完整复制 **Console** 和 **Network** 面板中与 `youtube` / `chrome-extension` 相关的报错。
2. 根据报错定位是：
   - 脚本加载问题（404 / CSP）→ 修复 loader/widget 路径或 CSP。
   - YouTube 150/153 → 尝试把默认 host 改为 `youtube-nocookie.com`，或考虑把播放器迁移到 popup / 后台页面 / 外部网页。
   - 其他 API 初始化失败 → 检查 `window.YT` 是否存在、`onYouTubeIframeAPIReady` 是否触发。
3. 若 YouTube 确实全面禁止 `chrome-extension://` origin 嵌入，可能需要改用 `chrome.tabs.create` 打开一个普通 `https://` 页面（例如项目自托管的播放页）来承载播放器，再通过 `chrome.runtime` 与扩展页通信。

## v1.0.3 修改记录

针对用户反馈"真实扩展环境还是不行"，做了以下定向修复：

1. **修复 loader 路径解析不可靠**
   - 原实现依赖 `document.currentScript`，动态注入的 async 脚本在部分浏览器状态下为 `null`，导致 loader 回退到相对路径 `youtube_iframe_api.js`。
   - 在 `chrome-extension://<id>/app/index.html` 子路径下，该相对路径会解析成 `chrome-extension://<id>/app/youtube_iframe_api.js`，而文件实际在扩展根目录，造成 404。
   - 修复：`YouTubePlayer.tsx` 注入 loader 前先把 `window.__YOUTUBE_IFRAME_API_WIDGET_URL__` 设为 `chrome.runtime.getURL('youtube_iframe_api.js')`；loader 优先读取该全局变量，回退到按文件名查找自身 script。

2. **避免向 YouTube 暴露 `chrome-extension://` origin**
   - 本地 widget 脚本会无条件把 `origin` 参数写成 `window.location.protocol + '//' + window.location.host`，即 `chrome-extension://<id>`。
   - YouTube 服务器可能因此拒绝嵌入（150/153）。
   - 修复：在 `youtube_iframe_api.js` 的 embed URL 构建逻辑中，检测到 `chrome-extension:` / `moz-extension:` 协议时跳过 `origin` 写入。
   - 同时移除 `YouTubePlayer.tsx` 中显式传入的 `origin: window.location.origin`，避免重复/冲突。

3. **用户验证结果：测试视频 `M7lc1UVf-VE` 同样报 153**
   - 说明不是单个视频限制，而是扩展环境本身触发了 YouTube 的嵌入拒绝。
   - Console 出现 `postMessage` target origin 不匹配警告，侧面印证扩展 origin 与 YouTube iframe 的交互存在问题。

4. **重新理解 153：不是 Referer 太多，而是 Referer 缺失 / 不被识别**
   - 查阅 YouTube 2025-07 更新与社区案例（Simon Willison、Invision Community、nopCommerce、Samsung Tizen 论坛）后确认：错误 153 新含义是 `embedder.identity.missing.referrer`，即 YouTube 要求嵌入请求必须带 HTTP `Referer`。
   - 之前把 `referrerpolicy` 改为 `no-referrer` 是错误方向，已撤销并改回 `strict-origin-when-cross-origin`。

5. **用 DNR 为 YouTube embed 请求补 `Referer: https://www.youtube.com/`**
   - 扩展页 iframe 的 `Referer` 默认是 `chrome-extension://<id>/app/index.html`，YouTube 可能不识别该 non-HTTP origin。
   - 在 `extension/rules.json` 新增规则 ID 2：对 `www.youtube.com` / `youtube.com` / `www.youtube-nocookie.com` / `youtube-nocookie.com` 的 `sub_frame` 请求设置 `Referer: https://www.youtube.com/`。
   - 这使 YouTube 服务端看到有效的 HTTPS embedder origin，有望绕过 153。

### 请用户验证的步骤

1. 拉取最新代码后执行 `npm run build:extension`。
2. 到 `chrome://extensions/` 重新加载扩展。
3. 访问测试视频：`chrome-extension://bjdakdpmddgfbbccpgnjipopelfjhlik/app/index.html?url=https://www.youtube.com/watch?v=M7lc1UVf-VE`。
4. 打开 DevTools → **Network**，点击 `embed/M7lc1UVf-VE` 请求：
   - 查看 **Request Headers** 中的 `Referer` 是否为 `https://www.youtube.com/`。
   - 如果 DNR 规则生效但仍是 153，说明 YouTube 还校验了其他字段（如 `Origin`、`Sec-Fetch-Site`、iframe 实际 origin），需要进一步排查。

## 相关文件

- `src/components/YouTubePlayer.tsx`
- `extension/manifest.json`
- `extension/background.js`
- `extension/youtube_iframe_api_loader.js`
- `extension/youtube_iframe_api.js`
- `CHANGELOG.md`
- `package.json`（lint 脚本已排除 extension/ 与 scripts/）
