# AGENTS.md

给在这个仓库里工作的 AI 代理。人类贡献者读 [CONTRIBUTING.md](CONTRIBUTING.md)；这里只列 AI 最容易做错的地方。

## 命令

```bash
npm run check       # 测试 + 发布包完整性 + 目录守卫
```

## 不要做的事

- 只改任务要求的文件，不顺手重排、重命名或「优化」没被要求的代码。
- 不新增依赖。`dependencies` 为空是刻意的。
- 不改 `package.json` 的 `version`，不执行 `npm publish`，不改 `icon.svg`，不动 `locale/`。
- 不提交 `qa/`、`*.tgz`、`*.log`、`desktop-state/`、`desktop-browser/`。
- 不把密钥、token、Cookie、浏览器登录数据写进任何文件、日志或提交信息。
- 不用删断言、改期望值的方式让测试变绿。先判断是实现错了，还是期望过期了。

## 新增或修改模块

- 新能力：`lib/<name>.js` 加 `test/<name>.test.mjs`，并把模块写进 `package.json` 的 `files`；`test/repo-layout.test.mjs` 会检查。
- 工具注册留在 `lib/index.js`，handler 的逻辑放到独立模块。
- CSS 只用 `--dsw-*`、`--dsh-*` 宿主 token；状态不能只用颜色表达，要带文字。
- 用户可见文案用通俗中文，不用「赋能」「无缝」「智能」「一键」这类词，不堆感叹号。
- 回复和交付物直接说结果，不写过程旁白。

## 验证

- 改行为必须跑 `npm test`；UI 改动还要在真实宿主里看正常宽度和 700px、375px。
- 完成后报告三件事：改了什么、跑了什么、还有什么没验证。

## 交接

- 未完成的工作留在工作区并写清状态，不提交半成品。
- 同一仓库的并行工作用独立 worktree 和独立分支，不在主工作树里来回切分支。
- 本地派活、验收和发版流程见 [docs/local-ai-workflow.md](docs/local-ai-workflow.md)。
