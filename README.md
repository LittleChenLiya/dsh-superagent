[English](README.en.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

# teamlead

一句话说清要做什么，它拆成几条并行的任务线，交给几个子 agent 跑，最后合并成一份报告。

装不装宿主都能用：独立命令行、Claude Code / Cursor 的 MCP 工具、DeepSeek Harness 插件，三种入口共用同一套引擎。

[![npm](https://img.shields.io/npm/v/@xiangyixie/teamlead.svg)](https://www.npmjs.com/package/@xiangyixie/teamlead) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

![在 DeepSeek Harness 的超级智能体里一次真实运行：一句话目标，它接下任务跑完，结果和产物回到会话里](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/demo.gif)

## 它替你省掉什么

|  | 手动开多个会话 | teamlead |
| --- | --- | --- |
| 派活 | 逐个写 prompt、重讲项目背景 | 一句目标，它按依赖拆线路 |
| 进度 | 切窗口挨个看，自己记谁在哪一步 | 每条线的进度回到同一处 |
| 中断 | 关掉窗口、宿主重启就断 | 状态落盘，重启后接着跑 |
| 越界 | 出了事才看见 | 动手前停一次，写清来源、路径、理由 |
| 收货 | 自己复制、拼凑、写汇总 | 按本次工作目录校验产物，再出一份汇总 |

这四条正好是你每天在做的事，就点个 Star。

## 一条命令

```bash
npx -y @xiangyixie/teamlead run "把 feedback.csv 的反馈归成三类高频问题，再写一页 0.8.0 的发布说明，两份都放进 deliverables/"
```

它按这个顺序做事：

1. 读一遍工作目录，把目标拆成能并行的子任务。
2. 用你机器上已经装好、已经登录的 agent 命令跑子任务（默认 `claude`，也可以 `--backend codex` 或 `--backend opencode`）。
3. 盯每条线的进度；失败的留下原因，不假装成功。
4. 合并成一份报告，直接打印出来。

进度和报告都写在 `~/.teamlead/state`，进程被杀掉也能接着跑：

```bash
teamlead status <runId> --wait 600   # 接着等，直到结束或超时
teamlead resume <runId>              # 进程被杀掉后，从记录下来的计划接着跑
teamlead report <runId>              # 只打印合并报告
teamlead cancel <runId>              # 停掉还在跑的
teamlead list                        # 最近的运行
teamlead doctor                      # 用的是哪个命令、状态存在哪
```

先跑一次 `teamlead doctor`，它会告诉你 `claude` / `codex` / `opencode` 找不找得到，找不到时用的是不是桌面版自带的那个。子 agent 用的是这些命令自己的登录状态，teamlead 不存 key。

### OpenCode：装了桌面版就能用

`opencode` 桌面版安装包里带了一份 CLI，Windows 上 teamlead 会自动找到它，不用另外装、也不用加进 PATH：

```bash
teamlead run "把 feedback.csv 归成三类问题，写进 deliverables/" --backend opencode
```

它用的是 `opencode run --auto --format json`：`--auto` 让子 agent 不用等你点同意就能改文件，`--format json` 让 token 和花费能记下来。桌面版里登录过的账号直接生效。

如果 `opencode` 已经在 PATH 上（比如 `npm i -g opencode-ai`），用的就是 PATH 上那个。

### 换别的 agent 命令

`claude`、`codex`、`opencode` 是内置的三家。别的命令用 `--agent-command` 接，整条命令也可以放进 `TEAMLEAD_AGENT_COMMAND`。规则只有一条：命令从 stdin 读到 prompt，把答案写到 stdout。

```bash
teamlead run "把 README 翻译成英文" --agent-command "my-agent"
```

下面两行按官方文档写。我这台机器上没有这两个命令，第一次用请先拿一句话的小目标试：

| 命令 | 写法 | 说明 |
| --- | --- | --- |
| Gemini CLI | `--agent-command "gemini"` | 把内容管道给它就是非交互模式，答案直接打印。要它真去改文件得加 `--yolo`（全自动批准），不加只给建议 |
| Qwen Code | `--agent-command "qwen"` | 和 Gemini CLI 同源，管道输入同样按非交互处理；`-p "..."` 也能用，但 prompt 得写在参数里 |

有的命令不读 stdin，只认一个放 prompt 的文件（例如 `aider`）：把命令里的那段换成 `{prompt_file}`，teamlead 会先把 prompt 写进临时文件，再把路径填进去，跑完删掉。

```bash
teamlead run "把 note.md 改成分步清单" --agent-command "aider --message-file {prompt_file} --yes-always"
```

这些命令的输出一律按纯文本读；能读出用量的只有 claude 的 JSON 和 opencode 的事件流，其余几家的 token 数记不到。没列到的命令（Cursor CLI、Crush 等）只要满足上面那一条也能接；我没装过的不替它们编参数。

`Qoder`、`Trae`、`DeepSeek Harness`、`Codex++`、`ChatGPT`、`豆包` 这些装的是图形界面，没有能从命令行调起的入口，接不上——teamlead 要的是一条能读 stdin、写 stdout 的命令。

### 子 agent 走别的网关

`claude` / `codex` 被配成走宿主或公司的网关时，headless 跑会挂在那个入口上。用 `--agent-env` 只给这次运行换路由，不动全局配置：

```bash
teamlead run "把 README 翻译成英文" --backend codex \
  --agent-env CODEX_HOME=/path/to/relay-codex \
  --agent-env OPENAI_API_KEY=sk-...
```

那个 `CODEX_HOME` 里放一份只给这次运行用的 `config.toml`：`base_url` 指向支持 Responses API 的中转地址，`env_key` 写 `OPENAI_API_KEY`，key 由上面那条命令传进去。

`--agent-env` 可以重复，`KEY=VALUE` 要写成一段。它会出现在进程列表里，长期密钥优先用父进程已有的环境变量，别直接写在命令行。

## 一次真实运行

`--backend codex`，让它在空目录里把 `hello.txt` 写出来：

```
$ teamlead run "在当前目录创建 hello.txt，内容写 teamlead ok。" --backend codex
[teamlead] 已开始 20261204T021135-aa53
20261204T021135-aa53  completed  2/2 子任务完成

- 创建文本文件：已完成，hello.txt 的内容为 teamlead ok（11 字节）。
- 核对文件内容：已确认文件存在且内容符合要求。
```

跑到一半把进程杀掉，第二天回来接着跑：

```
$ teamlead list
20261204T021325-d6ef  interrupted  0/1 子任务完成  host process stopped while the run was active

$ teamlead resume 20261204T021325-d6ef
20261204T021325-d6ef  completed  1/1 子任务完成
```

`note.md` 里就是这次要的内容，子任务只做了必要的那几件事。

## 接到 Claude Code / Cursor（MCP）

在 MCP 配置里加一段，就能在自己的对话里直接派活：

```json
{
  "mcpServers": {
    "teamlead": { "command": "npx", "args": ["-y", "@xiangyixie/teamlead", "mcp"] }
  }
}
```

它暴露六个工具：`teamlead_run`、`teamlead_status`、`teamlead_resume`、`teamlead_list`、`teamlead_report`、`teamlead_cancel`。模型可以用 `waitSeconds` 等结果，也可以先拿 `runId` 再回来查。

### 装成 Claude Code 插件

不想手写上面那段配置，就把这个仓库当成插件市场装一次：装好自动挂上同一个 MCP 服务，另外多六个斜杠命令。

```bash
claude plugin marketplace add LittleChenLiya/teamlead
claude plugin install teamlead@teamlead
```

然后直接在自己的对话里派活：

```
/teamlead:run 把 feedback.csv 的反馈归成三类高频问题，写进 deliverables/
/teamlead:list
/teamlead:status 20261204T021135-aa53
/teamlead:report 20261204T021135-aa53
/teamlead:resume 20261204T021325-d6ef
/teamlead:cancel 20261204T021325-d6ef
```

插件里没有另一套实现，就是几个命令文件和一份 `.mcp.json`，服务仍然是 `npx -y @xiangyixie/teamlead mcp` 那一个。

## 在 DeepSeek Harness 里用

装成插件后，侧边栏多一个「超级智能体」入口：每条任务线的进度、你中途补的要求、审批卡和产物都在同一条对话里，宿主重启后接着跑。

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

装完重启 DSH。插件跟当前会话走同一条模型路由，不用另配 key。

### 任务线卡：几条活一起跑

![控制台对话里的任务线卡](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/console-task-lines.png)

### 全部完成：汇总与产物

![全部完成的汇总与产物](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/console-summary.png)

### 需要你点头时，才出现一张卡

![等待决定的审批卡](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/approval-card.png)

## 已经做到的

- 简单任务直接做；复杂任务拆成可并行的子任务，默认最多四条同时跑。
- 先读仓库本体（模块、入口、依赖、约定），派活前知道该动哪里；不调付费模型，不改源码。
- 每条线的进度、你补的要求和产物都在同一条对话里；独立运行时它们落在状态目录里，随时能翻。
- 任务结束写决策、踩过的坑和下一步；下次规划前带上相关的。笔记可搜、可改、可删，每条带时间和来源。
- 用户画像默认开启，存事实、偏好和带理由的决策，跨项目复用，单独存放。
- 浏览器和 Windows 桌面控制在后台跑，不抢焦点；危险动作仍要你确认。
- 声明的产物按工作目录校验，找不到就报错并写清找过哪些目录，不把「我写好了」当完成。
- 长任务能续：goal 模式有机器检查和轮次判定，定时任务按计划触发，宿主重启后继续。
- 花销有上限，跑完打印成本；调用记录和产物一起留在本地。

## 边界

- 一次调用就能答完的活，用它是负收益。
- 子任务只支持一层委派；独立运行时不存凭据，直接用你已装的 agent 命令登录状态。
- 本地控制台只监听 `127.0.0.1`，启动时生成新 token，请求要带 `Authorization: Bearer`，Host 头不是本机地址直接拒绝。
- 桌面控制默认在后台操作；需要绕过确认的提权动作，要你在卡上点同意。

## 从旧名升级

这个项目原来叫 `dsh-superagent`，包名是 `@xiangyixie/dsh-superagent`。现在对外统一叫 teamlead，安装名是 `@xiangyixie/teamlead`；已装好的旧包继续可用，升级时先 `remove` 再 `add`。DSH 里的插件 id、工具名（`superagent_*`）和状态目录都没变，旧会话和旧状态不用迁移。

两个名字都能装：新包 `@xiangyixie/teamlead` 已发布，旧包在 npm 上标记为 deprecated 并指向新包。

## 文档

如果它替你把多个会话之间的调度省下来了，点个 Star 让这件事继续做下去：[Star](https://github.com/LittleChenLiya/teamlead)

- [完整中文手册](README.zh.md)（配置项、故障排查、内部结构）
- [宿主兼容性](docs/host-compat.md)
- [更新记录](CHANGELOG.md)
- [English](README.en.md)

MIT License
