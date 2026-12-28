# 十二列收纳铺

**[直接打开游戏](https://jiangyt1412.github.io/twelve-trays/)** · [下载单文件离线版](https://raw.githubusercontent.com/Jiangyt1412/twelve-trays/main/docs/index.html)

一款随开随玩的中文单人磁贴分类游戏。首次打开和刷新都会洗牌，游戏不读写存档。图案、音效和全部逻辑内联在同一个 HTML 文件中，无需登录、广告或网络连接。离线游玩时，保存原始文件或从源码包中取出 `docs/index.html`，直接双击即可。

## 怎样玩

1. **整理 11 列。** 12 列各有 12 格。把同类牌叠到一起，每类装满一列，剩一列空着，右侧六槽清空即可通关。已完成的列会保留全部 12 张牌并标出对勾。
2. **点两次搬牌。** 点一列选中顶部连续的同类明牌。再点同类列或空列，绿色落点显示可放几张。点原列或按 Esc 可以取消。列中的问号和炸弹都占格子。
3. **灵活暂存。** 选一列再点右侧空槽，只暂存一张。点任意有牌的槽再点棋盘就能取回。六槽都满时仍可在列间搬牌或从槽中取回。
4. **翻问号才算一步。** 移走牌后，新露出的问号会翻开一张。即便图案相同，也要等下次操作。未翻开问号的搬运、存入、取回都不计步。炸弹预先可见，露出炸弹不计步，移走它翻开底牌才算一步。炸弹没有爆炸或清场效果。
5. **按翻牌撤回。** 点撤回，或按 ⌘ Z、Ctrl Z，回到上次触发翻牌的操作之前。该次操作和之后的普通搬运会一起还原。最近 5 次翻牌各占一个撤回位置，普通搬运不消耗可撤次数。再次揭开同一位置，图案不变。
6. **声音和动画。** 顶部小喇叭可直接静音，齿轮中也能切换音效和减少动态效果。音效从第一次操作开始，系统启用减少动态效果时优先跟随系统。

**平板操作**　手指按下即可预览合法落点，松手确认。连续操作不必等动画播完。想取消本次轻触，可在松手前滑开。平板横竖屏都能操作，齿轮内可关闭动画。

例如在设置中切到参考局，把第 6 列的牛奶搬到第 12 列，翻出薯条，计 1 步。再将第 12 列顶部一盒牛奶暂存，下面还有一盒明牌，计数仍为 1。此时按一次撤回，棋盘和道具区一起回到开局。

## 随机局、重玩与参考局

- 每次打开、刷新或点“新一局”都用 Fisher–Yates 算法打乱全部 120 张普通牌。小草、小羊、奶酪、草莓、南瓜、牛奶、薯条、大葱、葡萄、蓝莓各 12 张。固定每列第 11 格为可见炸弹，开局最上面一格为空，第二格为普通明牌，第 3–10 格和第 12 格均为问号。所有牌在开局时已确定。
- 随机局不使用固定路线，也不筛选可解性。**有些牌局可能无解。** 只有遍历所有合法操作均不可行时，才会提示“暂时无路可走”。若仍能搬牌也不保证可以通关，随时可以换局。
- “重玩本局”保留当局完整初始牌序。“新一局”重新洗牌。齿轮内的“参考局”是唯一固定开局。局面、偏好和撤回历史只留在当前页面内存里。刷新、关闭后不会恢复。旧版已存在的存档不会被读取、修改或删除。
- 顶部数字显示已翻开的问号数量。每局共 108 张问号，所以通关时一定显示 108/108。翻完所有问号后，仍需把牌归位才算赢。

## 规则依据与测试样例

参考局来自提供的固定开局及回放数据，部分暗牌为构造可解样例而补齐。未逐张核对原视频。电脑版采用按容量部分搬运、整列原位保留、任意完成顺序、无路时可撤回或换局等约定。当前休闲版改为全盘随机发牌，只按翻牌计步和撤回。

测试样例共 145 次操作，包含 108 次翻牌。第 143 次操作翻完最后一张问号，第 145 次才真正归位。145 仅为这条路线的操作次数，没有操作上限。参考路线只在测试包里，不随游戏加载，也不向玩家自动提示。

## 开发与测试

| 路径 | 内容 |
| --- | --- |
| src/engine.js | 合法性、翻牌、五次撤回、通关及无路判断 |
| src/deals.js | 全副普通牌洗牌和可选参考局 |
| src/render.js、src/input.js、src/pointer.js | 牌格复用、动画、触摸与鼠标输入、对话框 |
| src/sound.js、src/sounds/ | Web Audio 播放控制与三段本地 WAV 音效 |
| src/index.html、src/style.css、src/*.svg | 页面、样式和原创矢量图案 |
| tests/reference.js、tests/rules.test.js | 固定回放、翻牌节点及随机局验证 |
| tests/build.test.js、tests/browser.cjs、tests/touch.cjs | 单文件资源、鼠标和模拟平板触摸测试 |
| build.js | 将页面、牌面、脚本、样式、音效内联至 docs/index.html |

音效使用 Sound 生成的木质轻触、落牌与铃声素材，经裁剪、淡化和响度调整后以 24 kHz 单声道 WAV 保存。游戏通过不同的播放速度和时间间隔区分选牌、落牌、翻面、撤回和完成整列。关闭音效后仍可正常操作。

使用 Node.js 20 或更高版本。构建和规则测试无需安装依赖。在项目根目录执行以下命令。

```sh
node build.js     # 生成独立 HTML 与 docs/.nojekyll
npm test          # 运行规则、洗牌及内联音效测试
```

浏览器测试需要 Google Chrome 和 Playwright。以下使用 macOS 或 Linux 的 Shell 语法。Windows 也可直接运行默认浏览器测试命令。

```sh
npm install --no-save --package-lock=false playwright@1.62.1   # 安装浏览器测试工具
npm run test:browser                                          # 测试离线单文件、翻牌、撤回、静音与刷新洗牌
FULL_ROUTE=1 SCREENSHOT=board.png npm run test:browser         # 逐次点击完成参考局，保存开局截图
npx playwright install webkit                                 # 安装可选的第二个测试引擎
CHANNEL=webkit npm run test:browser                           # 用 WebKit 阻断网络请求并测试本地页面
FULL_ROUTE=1 npm run test:touch                               # 默认动画下快速连点走完参考局
FULL_ROUTE=1 CHANNEL=webkit npm run test:touch                # 用 WebKit 模拟平板横竖屏
LIVE_URL=https://jiangyt1412.github.io/twelve-trays/ npm run test:touch    # 验收线上触屏操作
LIVE_URL=https://jiangyt1412.github.io/twelve-trays/ npm run test:browser  # 增测线上游戏
```

规则测试覆盖 1,000 个不同种子的牌局，检查全部普通位置、炸弹、数量守恒、开局结构和重玩一致性。随机局不做可解性断言。浏览器测试覆盖 1280×720、1440×900、1920×1080 三种视口。实测环境为 macOS 27.2.1、Chrome 159.0.8154.113 和 Playwright WebKit 26.5。平板测试使用 1024×768 和 820×1180 触屏模拟，检查落点、连续操作、立即撤回和重复触发。补充的滑动及多指取消测试使用合成指针事件。未在实体平板、触控板、Windows、Safari 应用、Edge 或 Firefox 上实测。

## 发布

修改源码后重新构建并运行测试。将源码、音效、测试、中文说明、docs/index.html 和 docs/.nojekyll 提交到 main。GitHub Pages 发布源选择 Settings → Pages → Deploy from a branch，分支 main，目录 /docs。发布任务完成后用正式网址验证。详见 [GitHub 官方发布源配置说明](https://docs.github.com/zh/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
