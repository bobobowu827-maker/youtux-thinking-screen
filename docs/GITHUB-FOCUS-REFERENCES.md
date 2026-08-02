# GitHub 屏蔽类扩展对照（2026-07-11）

对照开源项目后，对 v2 思考屏屏蔽层做了吸收。

## 参考仓库

| 项目 | 可学点 |
|------|--------|
| [YouTube-Declutter](https://github.com/Defconn4/YouTube-Declutter) | 选择器限定在 `ytd-watch-flexy`；CSS + MutationObserver |
| [intentional-youtube](https://github.com/gabrielgustavoandrade/intentional-youtube) | 只藏 `#secondary`，扩 `#primary`；**不改** `#movie_player` 宽高 |
| [youtube-focus-mode](https://github.com/IbragimovJasur/youtube-focus-mode) | `html` class 开关；on-watch 只藏 secondary/related |
| [DF Tube MV3](https://github.com/adrianbartnik/distraction-free-youtube-chrome-extension) | 分文件 CSS、按项开关；复杂但易闪烁 |
| [yt-no-distractions](https://github.com/dnl-gentile/yt-no-distractions-ext) | 自动 theater mode |

## 我们踩过的坑

强行设置 `#movie_player { height: auto; aspect-ratio }` → 播放器高度算成 0 → 左侧全黑。

## 现用策略

1. 只 `display:none` 侧栏 / 评论 / `#below` 等，scoped 到 `ytd-watch-flexy`
2. 给 `ytd-watch-flexy` 加 `youtux-no-sidebar` 做 layout reflow
3. 尝试点 theater 按钮，`resize` 触发油管重算
4. MutationObserver 防 SPA 把侧栏刷回来
5. 右侧固定思考屏，`ytd-app` 留 `margin-right`
