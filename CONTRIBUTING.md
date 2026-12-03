# 给这个仓库提交改动

这份说明写给两类读者：改代码的人，和被派来改代码的 AI 代理。规则一样；AI 额外有一份禁止项，在 [AGENTS.md](AGENTS.md)。Issue 和 PR 用中文或英文都可以。

## 先跑起来

需要 Node >= 24.9.0。这个包没有运行时依赖，不用装任何东西。

```bash
npm test            # node:test，不联网
npm run check-pack  # 检查 npm pack 会不会漏掉被 import 的文件
```

提交前两条都要绿。CI 在 ubuntu 和 windows 上各跑一次 `npm test`。

## 代码放哪

| 位置 | 放什么 |
| --- | --- |
| `lib/<能力>.js` | 一个能力一个模块，node 侧 |
| `lib/sources/` | 外部来源接入（GitHub、飞书） |
| `lib/client.js` | 浏览器里那一半：面板、右栏、样式 |
| `test/<能力>.test.mjs` | 与模块同名的行为测试 |
| `public/` | 独立的本地页面（看板、控制台、工作台） |
| `bin/` | 命令行入口 |

新增能力按这个来：`lib/foo.js` 加 `test/foo.test.mjs`，再把 `lib/foo.js` 写进 `package.json` 的 `files`。`test/repo-layout.test.mjs` 会检查这一步，漏了直接失败。

工具注册（`superagent_*`）留在 `lib/index.js`，handler 的逻辑放到对应模块。不要往 `index.js` 里继续堆业务代码，它已经七千多行。

## 三条硬规则

1. 发布白名单是手写的。`files` 少一项，用户装完就少一个文件，而 `npm pack` 不会报错。
2. UI 只用宿主 token（`--dsw-*`、`--dsh-*`），不引入新配色、渐变球或自绘图标；状态不能只靠颜色表达。
3. 改行为就带回归测试。修 bug 的测试要能在修复前复现问题，否则下一个人会把它改回去。

## 文档

- `README.md` 是英文简版，`README.zh.md` 是完整手册。改用户可见行为时两个都要动；其他语言可以滞后一轮，但要在 PR 里说清楚。
- `docs/` 里 `PROGRESS.md`、`DONE.md`、`GAPS-*.md` 是过程记录，不是规格；PR 不需要更新它们。
- 装包命令里的版本号是钉死的，发版时统一改，PR 里不要动。

## PR

- 一个 PR 只做一件事。修 bug 和重构不要混在一起。
- 提交信息说清「为什么」，历史保持线性。
- 描述里写四件事：问题、改法、怎么验证、怎么回滚。
- UI 改动附截图，正常宽度和 700px、375px 都要看。
- 不要改版本号，不要 `npm publish`；发版由维护者做。

## 拿不准的时候

先在 issue 里问一句，比交一个方向不对的 PR 省时间。
