[English](README.en.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

# dsh-superagent

[![npm](https://img.shields.io/npm/v/@xiangyixie/dsh-superagent.svg)](https://www.npmjs.com/package/@xiangyixie/dsh-superagent) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

你说一句目标，它拆成几条能并行的任务线，派给会话去跑；进度、你中途补的要求和产物回到同一条对话；跑完给一份汇总。宿主重启后接着跑。

用在 DeepSeek Harness（`dsh`）上，装完侧边栏多一个「超级智能体」。

![桌面端任务面板：两项已完成，一项停在「待你决定」](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/desktop-playtest.jpg)

![首屏一个示例入口，点下去三路并行，跑完给一份汇总](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/demo.gif)

## 装

```bash
dsh plugin --profile web add @xiangyixie/dsh-superagent@0.27.11
```

桌面端也可以：侧边栏 **插件** → **Add plugin** → 粘贴 `@xiangyixie/dsh-superagent@0.27.11`。装完重启 DSH。

它跟你当前会话走同一条模型路由，**不额外要 key**。只有你想让子任务换一个模型时，才需要配 `childProvider` / `childModel`。

## 用

1. 侧边栏点 **超级智能体**（命令行宿主：打开它打印的本地控制台地址）。第一次打开不想自己想目标，就点「跑个示例看看」：它在当前仓库上跑一条只读目标，三路并行，给一份上手说明，不改任何文件。
2. 说一句：

   > 这周的活一起收一下：把 feedback.csv 的反馈归成三类高频问题，再写一页 0.8.0 的发布说明，两份都放到 deliverables/。

3. 它判断哪些能并行，拆成几路同时跑。哪路要改，直接在里面说一句，不用重述背景。
4. 越界或要提权的地方停一次问你，其余跑完给汇总，产物点开就能看。

![任务线：一条进行中、一条已完成，步骤和产物都挂在同一条对话里](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-task-lines.png)

![要动工作区外的文件时，它把来源、路径、理由放在一张卡上等你决定](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/approval-card.png)

## 和开一堆标签页的区别

|  | 手动开多个会话 | dsh-superagent |
| --- | --- | --- |
| 派活 | 逐个写 prompt、重讲项目背景 | 一句目标，它按依赖拆线路 |
| 进度 | 切窗口挨个看，自己记谁在哪一步 | 每条线的进度回到同一处 |
| 中断 | 关掉窗口、宿主重启就断 | 状态落盘，重启后接着跑 |
| 越界 | 出了事才看见 | 动手前停一次，写清来源、路径、理由 |
| 收货 | 自己复制、拼凑、写汇总 | 按本次工作目录校验产物，再出一份汇总 |

## 已经做到的

- 简单任务直接做；复杂任务拆成可并行的子任务，默认最多四条同时跑。
- 先读仓库本体（模块、入口、依赖、约定），派活前知道该动哪里；不调付费模型，不改源码。
- 每条线的进度、你补的要求和产物都在同一条对话里。
- 任务结束写决策、踩过的坑和下一步；下次规划前带上相关的。笔记可搜、可改、可删，每条带时间和来源。
- 用户画像默认开启，存事实、偏好和带理由的决策，跨项目复用，单独存放。
- 浏览器和 Windows 桌面控制在后台跑，不抢焦点；危险动作仍要你确认。
- 声明的产物按工作目录校验，找不到就报错并写清找过哪些目录，不把「我写好了」当完成。
- 长任务能续：goal 模式有机器检查和轮次判定，定时任务按计划触发，宿主重启后继续。
- 花销有上限，跑完打印成本；调用记录和产物一起留在本地。

## 边界

- 一次调用就能答完的活，用它是负收益。
- 子任务只支持一层委派，共用 DSH 的凭据，插件自己不存 key。
- 本地控制台只监听 `127.0.0.1`，启动时生成新 token，请求要带 `Authorization: Bearer`，Host 头不是本机地址直接拒绝。
- 桌面控制默认在后台操作；需要绕过确认的提权动作，要你在卡上点同意。

## 文档

如果它替你把多个会话之间的调度省下来了，点个 Star 让这件事继续做下去：[Star](https://github.com/LittleChenLiya/dsh-superagent)

- [完整中文手册](README.zh.md)（配置项、故障排查、内部结构）
- [宿主兼容性](docs/host-compat.md)
- [更新记录](CHANGELOG.md)
- [English](README.en.md)

MIT License
