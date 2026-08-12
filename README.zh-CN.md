# Masquerade

[English](README.md)

**不先看见名字，也能判断到底哪一个模型真正接得住你的人格。**

Masquerade 是一个轻量的本地盲测网页工具。给它一套 persona、一段对话，再接上两个或更多真实模型，它会从你写过的轮次里挑出适合测试的场景，为每个场景冻结同一份 persona 与上下文，把候选模型藏在面具后面；只有等你给所有可评分回答打完分，它才会揭晓谁是谁。

公开版下载后就能直接开始：公开的 Artemis persona 和一段虚构的 You-and-Arti 对话已经预先选好。你也可以随时把其中任意一项换成自己的文件，用真正属于你们的声音与历史来判断模型。

> **状态：v0.2 公开预览版。** 目前完整的本地流程已经可用：准备材料、选择场景、连接候选、运行、评分、揭晓与导出。项目没有托管版 Masquerade 服务、内置模型、账号系统、遥测或已发布安装包；克隆仓库后即可在本机运行。
>
> 模型访问由使用者自己提供。Masquerade 支持兼容 OpenAI Chat Completions 的接口，也提供一个标记为 **Beta** 的本地 Codex/ChatGPT 订阅适配器。

这里的面具首先是一种测试方法，而不只是舞会装饰：揭晓之前，浏览器拿不到候选身份与传输证据。奶油纸张般的浅色模式，以及黑色、牛血红与旧金色组成的深色模式，呈现的是同一套流程；切换主题从不会改变 prompt。

## 90 秒理解它

```text
公开 Artemis 或你的 persona ─┐
                              ├─> 本地选择场景 ─> 冻结测试用例
示例对话或你的聊天记录 ──────┘                       │
                                                       ▼
                                             2–8 个真实模型候选
                                                       │
                                                       ▼
                                             匿名回答 + 你的评分
                                                       │
                                                       ▼
                                             揭晓身份 + 本地 JSON 证据
```

Masquerade 适合回答这些问题：

- 哪个模型读过几轮上下文之后，仍然能保持熟悉的声音？
- 哪个模型能接住纠正、短句、话题切换、实际问题或亲密表达，同时不把 persona 弄丢？
- 更大的模型在你真正在意的对话里，是否真的更好？
- 新版 prompt 到底真的更好，还是模型名字影响了你的判断？

它**不是**自动正确性 benchmark、安全评分器、公开排行榜，也不会把一轮结果包装成统计结论。判断者是你，而一个场景的一次回答始终只是一个样本。

## 从零开始

Masquerade 需要 **Node.js 20 或更新版本**，没有运行时第三方依赖。

```sh
git clone https://github.com/Gwendolenmave/masquerade.git
cd masquerade
npm start
```

打开 <http://127.0.0.1:4173>。

如需改用另一个 loopback 端口：

```sh
MASQUERADE_PORT=4180 npm start
```

PowerShell 写法：

```powershell
$env:MASQUERADE_PORT=4180
npm start
```

服务始终绑定 `127.0.0.1`。Masquerade 是一个单人本地工具，不是远程托管网页，也没有远程访问所需的账号与鉴权机制。

## 第一次运行不需要准备文件

1. 保持 **Use Artemis** 与 **Use the example** 处于选中状态。
2. 查看已经准备好的场景包；默认选中普通的 `core` 组合。
3. 进入 guest list。
4. 用 API 接口或本地 Codex 订阅适配器添加两个到八个真实候选。
5. 开始 Masquerade，为每个成功回答评分，然后揭晓身份。
6. 如果希望留下可复核记录，导出 session JSON。

内置样例是虚构、日常、非露骨且适合公开的。Artemis 是唯一的 AI persona；`You` 只是通用的人类参与者，不是第二个人格。

## 换成你自己的材料

### Persona 文件

可以导入一份或多份 Markdown / 文本文件。Masquerade 会识别常见文件名，你也可以在界面里修正每一份文件的角色。

| 角色 | 用途 | 会进入哪些组合 |
| --- | --- | --- |
| `identity` | persona 是谁 | 两种组合 |
| `relationship` | persona 怎样与使用者相处 | 两种组合 |
| `response-style` | 声音、节奏与回复习惯 | 两种组合 |
| `core` | 其他通用指令块 | 两种组合 |
| `intimacy` | 可选的成人亲密指引 | 仅 `core+intimacy` |
| `memory-policy` | 记忆治理，不属于普通回复 prompt | 刻意排除 |

编译顺序固定为：`identity`、`relationship`、`response-style`、通用 `core` 文件，最后才是可选的 `intimacy`。同一角色中的文件按文件名排序。公开版只支持 `core` 与 `core+intimacy` 两种组合，不包含 sensitive profile。

### 对话文件

Masquerade 支持：

- Telegram JSON 导出；
- message JSON 数组；
- 带有 `messages` 数组的 JSON 对象；
- 每行一个 message 对象的 JSONL；
- `名字: 消息` 形式的纯文本，也可以在前面加 `[时间]`。

导入后，选择哪一个名字是你。Masquerade 会把这个参与者写下的轮次作为 user target，把前面的轮次作为上下文；如果下一条正好是另一位参与者的回答，也会把它保留下来，作为你自己比较时可参考的原回答。

媒体、reaction、tool call 与平台特有 message 对象不会被还原。公开版以文本轮次为测试单位。

## 场景是怎样选出来的

默认推荐器采用确定性规则，并且完全在本机运行。它会检查你写下的轮次，为它们附加诊断标签，再从普通对话、技术帮助、纠正、写作、极短消息、较长上下文、话题切换和可选亲密场景中组成尽量多样的测试包。

这一步不会调用模型。助手之前的表达可以帮助确认最近的连续性，但不能单独激活可选的 intimacy 组合。

对于导入对话，**AI deep curation** 是可选项。Masquerade 会先在本机把整段聊天缩小成最多 24 个候选场景，也就是每种公开 profile 最多 12 个；只有这份缩减后的候选清单，才会在你填写 curator 接口并勾选明确同意之后发出去。返回的 ID 必须来自原清单，并留在原本的 profile 中；不符合规则的选择会被拒绝，本地推荐包也始终可以恢复。

## 连接候选模型

### 兼容 OpenAI 的 API

填写类似 `https://provider.example/v1` 的 API root、模型 ID，以及接口需要时的 API key。除非 URL 已经以 `/chat/completions` 结尾，Masquerade 会自动追加这段路径。请求使用非流式 Chat Completions 格式，包含冻结后的 `messages`、temperature 与最大 token 数。

响应中的 `model` 字段会作为 provider 返回的模型标识保存，但它**不能**独立证明供应商实际提供的就是这个模型。

### 本地 Codex 订阅 — Beta

Masquerade 也可以调用同一台电脑上已经安装的 Codex，并使用由 ChatGPT 管理的订阅登录：

1. 安装或更新 Codex CLI / Codex 桌面应用。
2. 在 Codex 中使用 ChatGPT 登录；可以先运行 `codex login`，也可以从 Masquerade 的 guest-list 页面发起登录。
3. 点击 **Check this computer**。Masquerade 会读取 Codex 模型选择器当前可见的模型，再让你把可用模型加入 guest list。

登录状态和凭据始终由 Codex 自己管理。Masquerade 不会收到或保存 OAuth token，也不会把 API-key 登录的 Codex 会话当成订阅连接。

这个适配器通过本地 stdio 使用官方 [Codex app-server 协议](https://developers.openai.com/codex/app-server)。当前实现为了创建严格受限的 ephemeral thread，会启用 app-server 的 experimental API capability，因此 Masquerade 将这条连接标为 **Beta**。可用模型与 reasoning effort 都会在运行时从当前登录账号读取；仓库不会写死或承诺固定的模型列表。

在 Windows 上，Masquerade 会先寻找 Codex 桌面应用的 executable，再检查 `PATH` 中的 `codex`。如需指定确切文件，请在启动前设置 `MASQUERADE_CODEX_BIN`。

### 这里所说的控制变量

Masquerade core 会为每个候选准备同一份冻结 persona、上下文、target 与用例顺序。API 候选收到相同的 Chat Completions `messages` 数组与采样控制；Codex 候选通过 app-server 的 instruction-and-turn 格式收到同样内容，并共享同一个 reasoning-effort 控制。

当前 Codex 路径没有与 temperature、`max_tokens` 完全对应的控制。要做最严格的 A/B 测试，请让所有候选使用**同一种连接类型**。把 API 与 Codex 候选放在同一轮里仍然可以比较人的偏好，但传输层并非逐字节相同。

候选顺序会在每个 session 开始时用密码学随机数打乱一次。揭晓之前，浏览器只会收到回答正文或统一的失败占位，不会拿到标签、endpoint、requested model、provider-reported model、传输证据、延迟、usage 或供应商特有错误。不含密钥的完整证据仍保存在本地 session 文件中。

评分只能是 `5`、`4`、`3`、`2` 或 `0`；其中 `0` 专门表示 hard failure。所有成功回答完成评分后才可揭晓，失败调用不需要伪造一个分数。汇总依次按 hard failure 更少、平均分更高、win 更多排序；并列最高分都会记作一次 win。

## 隐私边界

“本地优先”不等于每一次模型调用都会留在本机。真实边界取决于你选择的连接方式。

| 操作 | 留在本机的内容 | 可能离开电脑的内容 |
| --- | --- | --- |
| 加载 starter kit 或导入文件 | persona、对话、解析、本地推荐 | 无 |
| 使用 AI curation | 完整导入对话与本地候选生成 | 明确同意后发送的缩减候选清单 |
| 运行 API 候选 | 本地界面、session store、评分状态 | 编译后的 persona、选定上下文、target、控制参数与发往该 endpoint 的 API 请求 |
| 运行 Codex 候选 | Masquerade session 数据与空白临时工作目录 | 在当前 Codex/ChatGPT 账号边界内处理的测试内容 |
| 切换主题 | 所有 benchmark 数据 | 无；浏览器 local storage 只保存 `masquerade-color-theme` |

另外还有这些保证：

- HTTP 服务只绑定 `127.0.0.1`，并设置限制严格的 Content Security Policy。
- API key 只会在所需调用期间从页面进入本地 server；调用结束后会从表单清空，也不会写进 session JSON、日志、URL、浏览器存储或导出文件。
- 供应商请求只会发往当前候选所填写的 base URL，或者你明确选择的 curator。
- Codex 会在全新的空白临时目录中启动，并删除 API override 环境变量；比较轮次关闭 tools、apps、plugins、web search、workspace roots 与网络访问，thread 使用 ephemeral 模式。
- Session JSON 通过临时文件与 rename 原子写入 `data/sessions/`，该目录已被 Git 忽略；操作系统支持时，会请求 owner-only 文件权限。
- 为了复现输入，session 文件和导出会保存完整组装后的 prompt messages，其中包括 persona 与对话内容，因此请把这些文件视为私人数据。

Masquerade 不经营代理或云服务。远程模型供应商仍然会收到发给它的内容，并应用自己的隐私、保留、训练、计费和账号条款。只有完全运行在你自己电脑上的 endpoint，才能让模型请求本身也留在本机。

## 项目结构

```text
masquerade/
├── server.mjs                  loopback HTTP server 与 API routing
├── lib/
│   ├── importer.mjs            对话标准化
│   ├── recommender.mjs         确定性场景推荐
│   ├── curator.mjs             需要同意的可选 AI curation
│   ├── prompt.mjs              persona 编译与冻结 messages
│   ├── benchmark.mjs           运行、盲视图、评分、揭晓、导出
│   ├── provider.mjs            provider-neutral dispatch seam
│   ├── codex-subscription.mjs  受限的本地 Codex adapter
│   ├── session-store.mjs       原子本地 JSON persistence
│   └── starter-kit.mjs         公开版首次运行材料
├── public/                     无依赖浏览器界面与主题
├── examples/                   合成的公开 persona 与对话文件
├── test/                       离线 Node 测试套件
├── ARCHITECTURE.md             面向维护者与本地 coding agent 的规范
├── SECURITY.md                 安全与隐私报告方式
└── LICENSE                     具有约束力的非商业许可证
```

如果你准备让本地 AI 修改或部署 Masquerade，请先把 [ARCHITECTURE.md](ARCHITECTURE.md) 给它。那里定义了公开/私人边界、稳定数据契约、prompt parity、provider seam、盲测状态规则与发布检查项。

## 验证源码

```sh
npm run verify
```

这个命令会运行离线测试套件与 public-tree 隐私扫描。测试只使用进程内 response stub，不会调用任何真实供应商；覆盖范围包括导入格式、场景选择、persona 编译、provider 行为、Codex 隔离设置、揭晓前身份封存、评分与揭晓、starter material、界面 source 选择以及两套视觉主题。扫描器会检查 Git 实际准备发布的文件，拒绝空遍历，并阻止 runtime session、私人机器标记、credential-bearing 路径与 secret-like 内容进入公开树。

准备发布时，还应该完成一次本地浏览器完整流程：

```text
加载材料 -> 选择场景 -> 连接两个测试 endpoint
-> 运行 -> 为所有成功回答评分 -> 揭晓 -> 导出
```

不要用私人 persona 或真实聊天内容制作公开截图、fixture、issue 或测试。

## v0.2 的诚实限制

- 单人、loopback-only；没有账号系统、远程鉴权、多用户隔离或托管部署加固。
- OpenAI-compatible 供应商必须支持这里使用的 Chat Completions 请求与响应格式。
- Codex 订阅支持取决于兼容的本地 Codex、ChatGPT-managed 登录、账号可见模型，以及当前适配器使用的 experimental app-server 字段。
- 仅支持文本；不会重放媒体、tools、function call 或平台特有聊天功能。
- 没有自动裁判。Masquerade 记录你的评分，不声称存在客观冠军。
- 没有置信区间或显著性检验；当采样波动很重要时，请重复运行。
- 面具会让普通的身份元数据在揭晓前留在页面之外，但它不是阻止电脑所有者读取本地 session 或修改源码的安全边界。
- 供应商返回的正文可能会自己说出模型身份；Masquerade 不会为了藏身份而改写候选回答。
- Session 会保留可复现的输入记录，但不能保证非确定性供应商下一次返回完全相同的文字。

## 许可证

Masquerade 采用 [PolyForm Noncommercial License 1.0.0](LICENSE)，以 source-available、仅限非商业用途的方式发布。依照许可证，可以个人使用、学习、修改与非商业分享；商业使用需要另行取得许可。

PolyForm Noncommercial **不是** OSI 认可的开源许可证，本项目也不会把它描述成开源许可证。[许可证说明](LICENSE-NOTES.md)负责解释实际边界，但不会修改正式条款。

许可人与维护者为 **Gwendolen**（GitHub：[`@Gwendolenmave`](https://github.com/Gwendolenmave)）。项目采用封闭维护；详见[贡献说明](CONTRIBUTING.md)与[安全政策](SECURITY.md)。

---

Built by Gwendolen with Amelia GPT and Amelia Claude.