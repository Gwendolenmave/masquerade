# Masquerade

[English](README.md)

**不先看见名字，也能判断到底哪一个模型真正接得住你的人格。**

Masquerade 是一个轻量的本地盲测网页工具。给它一套 persona、一段对话，再接上两个或更多真实模型，它会从你写过的轮次里挑出适合测试的场景，为同一个场景冻结完全一致的输入，把模型身份藏在面具后面，等你评分完成后才揭晓谁是谁。

公开版下载后就能直接开始：仓库已经准备好公开的 Artemis persona，以及一段虚构的 You-and-Arti 对话。你也可以随时把其中任意一项换成自己的文件，用真正属于你们的声音与历史来判断模型。

> **状态：v0.2 公开预览版。** 目前完整的本地流程已经可用：准备材料、选择场景、连接候选、运行、评分、揭晓与导出。项目没有托管版 Masquerade 服务、内置模型、账号系统、遥测或已发布安装包。
>
> 模型访问由使用者自己提供。Masquerade 支持兼容 OpenAI Chat Completions 的接口，也提供一个标记为 **Beta** 的本地 Codex/ChatGPT 订阅适配器。

这里的面具首先是一种测试方法，而不只是舞会装饰：揭晓之前，候选身份不会进入浏览器的 sealed session 视图。奶油纸张般的浅色模式，以及黑色、牛血红与旧金色组成的深色模式，只改变呈现方式，从不会改变 prompt。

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

它不是自动正确性 benchmark，也不是公开排行榜。判断者是你，而一个场景的一次回答始终只是一个样本。

## 三行开始

Masquerade 需要 **Node.js 20 或更新版本**，没有运行时第三方依赖。

```sh
git clone https://github.com/Gwendolenmave/masquerade.git
cd masquerade
npm start
```

打开 <http://127.0.0.1:4173>。

服务始终绑定 `127.0.0.1`。如需改用另一个 loopback 端口，在启动前设置 `MASQUERADE_PORT` 即可。

## 一场舞会怎么玩

1. 直接使用仓库自带的 Artemis persona 与示例对话，或者换成你自己的材料。
2. 让 Masquerade 从对话里推荐测试场景；你可以直接选一整套，也可以再手动微调具体轮次。
3. 添加 **2–8** 个真实模型候选。
4. 开始 Masquerade。对于同一种连接类型，每个候选都会回答同一个已经冻结的场景输入。
5. 给每个成功回答打 `5`、`4`、`3`、`2` 或 `0` 分；`0` 专门表示 hard failure。你也可以给任意候选留下可选的私人评论。
6. 所有成功回答评分完成后，点击 **Unmask the Ballroom**。Masquerade 会揭晓候选身份，并允许你导出完整 session JSON。

供应商调用失败时不需要伪造一个分数。汇总会先看你实际打出的 hard failure，再比较平均分和场景 win；并列最高分都会记作一次 win。

## 换成你自己的 persona 和对话

### Persona 文件

Masquerade 可以导入一份或多份 Markdown / 纯文本 persona 文件。**它并不要求你使用某一种固定的人格 prompt 架构。** 只有一份完整 prompt 也完全可以；如果你本来就把 persona 拆成多个文件，也可以直接一起导入。

仓库自带的 Artemis starter kit 会把 prompt 分成 `identity`、`relationship`、`response-style`，再加一个可选的 `intimacy`，只是因为我们的 Public Delos persona 本来就是这样组织的。**这只是示例，不是其他用户需要照抄的通用规范。**

Masquerade 内部会把你导入的文件映射到一小组 role，目的是让同一套 prompt 可以稳定、可复现地编译给所有候选：

| Masquerade role | 在程序内部代表什么 | 会进入哪些组合 |
| --- | --- | --- |
| `identity` | 可选的基础身份块 | 两种组合 |
| `relationship` | 可选的关系块 | 两种组合 |
| `response-style` | 可选的声音 / 回复风格块 | 两种组合 |
| `core` | 通用指令，或不需要特殊分类的其他文件 | 两种组合 |
| `intimacy` | 可选的成人亲密块 | 仅 `core+intimacy` |

Masquerade 会根据常见文件名自动猜测 role，你也可以在界面里手动修正。无法识别的文件默认归到 `core`。

为了保证可复现，多文件模式下 Masquerade 会按照固定的内部顺序编译基础 role：`identity` → `relationship` → `response-style` → `core`；同一个 role 内按文件名排序。`core+intimacy` 会在最后再追加 `intimacy`。**这是 Masquerade 自己的编译规则，不是在建议你应该怎样设计 persona。**

如果你在 role 选择器里看到 `memory-policy`，它只是为了兼容某些 prompt pack 中额外存在的“记忆治理说明”而保留的排除标记。被标成这个 role 的文件不会进入候选模型的 prompt。绝大多数用户可以完全忽略它。

公开版提供两种 prompt profile：`core` 与 `core+intimacy`。

### 对话文件

Masquerade 支持：

- Telegram JSON 导出；
- message JSON 数组；
- 带有 `messages` 数组的 JSON 对象；
- 每行一个 message 对象的 JSONL；
- `名字: 消息` 形式的纯文本，也可以在前面加 `[时间]`。

导入后，选择哪一个名字是你。Masquerade 会把这个参与者写下的轮次作为测试 target，并保留最多前 10 轮作为上下文；如果下一条正好是另一位参与者的直接回答，也可以把它保留下来，作为你自己比较时可参考的原回答。

媒体、reaction、tool call 与平台特有 message 对象不会被还原。公开版以文本轮次为测试单位。

### 场景怎么选

默认推荐器采用确定性本地规则，不会调用模型。它会尽量挑出不同类型的场景，包括普通对话、技术帮助、纠正、写作、极短消息、较长上下文、话题切换，以及可选的亲密场景。

对于导入对话，**AI deep curation** 是可选项。Masquerade 会先在本机把整段聊天缩小成最多 24 个候选场景，也就是每种公开 profile 最多 12 个；只有这份缩减后的候选清单，才会在你填写 curator 接口并明确同意之后发出去。Curator 只能从已经提供的 case ID 中挑选，不能改写原场景，也不能把场景挪到另一个 profile。本地推荐包始终可以恢复。

## 连接候选模型

### 兼容 OpenAI 的 API

填写类似 `https://provider.example/v1` 的 API root、模型 ID，以及接口需要时的 API key。除非 URL 已经以 `/chat/completions` 结尾，Masquerade 会自动追加这段路径，然后发送非流式 Chat Completions 请求，内容包括已经冻结的 `messages`、temperature 与最大 token 设置。

供应商返回的 `model` 字段会作为 provider 自己报告的模型标识保存，揭晓时可以参考，但它不能独立证明供应商实际提供的一定就是这个模型。

### 本地 Codex 订阅 — Beta

Masquerade 也可以调用同一台电脑上已经安装的 Codex，并使用由 ChatGPT 管理的订阅登录。

1. 安装或更新 Codex CLI / Codex 桌面应用，并在 Codex 中使用 ChatGPT 登录。
2. 在 Masquerade 里点击 **Check this computer**。
3. 从当前 Codex 账号可见的模型中选择候选。

登录状态和凭据始终由 Codex 自己管理，Masquerade 不会读取或保存它的 OAuth token。这条适配器通过本地 stdio 使用官方 Codex app-server；当前仍依赖 experimental app-server 字段，所以被标记为 **Beta**。可用模型和 reasoning effort 都会在运行时读取，而不是写死在仓库里。

在 Windows 上，Masquerade 会先寻找 Codex 桌面应用的 executable，再检查 `PATH` 中的 `codex`。如果需要指定确切文件，可以设置 `MASQUERADE_CODEX_BIN`。

## 盲测到底控制了什么

每个场景开始运行之前，Masquerade 会先冻结一份 persona、上下文、target 与用例顺序。API 候选收到相同的 Chat Completions `messages` 数组和共享采样控制；Codex 候选通过 app-server 传输同样的逻辑内容。

当前 Codex 路径没有与 temperature、`max_tokens` 完全对应的控制，所以最严格的 A/B 测试应该让所有候选使用**同一种连接类型**。把 API 与 Codex 候选放在同一轮里仍然很适合比较人的主观偏好，但传输层并非逐字节相同。

候选顺序会在每个 session 开始时随机打乱一次。揭晓之前，浏览器只能拿到匿名 candidate ID、回答正文、评分状态，以及调用失败时统一的失败占位；模型名、endpoint、provider-reported model、传输细节、延迟、usage 和供应商特有错误都会留在 sealed view 之外，直到揭晓。

## 隐私边界

“本地优先”指的是 Masquerade 本身在你的电脑上运行，**并不代表每一次远程模型请求也会留在本机**。

| 操作 | 留在本机的内容 | 可能离开电脑的内容 |
| --- | --- | --- |
| 加载 starter kit 或导入文件 | persona、对话、解析、本地推荐 | 无 |
| 使用 AI curation | 完整导入对话与本地候选生成 | 明确同意后发送的缩减候选清单 |
| 运行 API 候选 | 界面、session store、评分状态 | 编译后的 persona、选定上下文、target、控制参数与发往该 endpoint 的请求 |
| 运行 Codex 候选 | Masquerade session 数据与空白临时工作目录 | 在当前 Codex/ChatGPT 账号边界内处理的测试内容 |
| 切换主题 | 所有 benchmark 数据 | 无；浏览器 local storage 只保存 `masquerade-color-theme` |

几个实际保证：

- HTTP 服务只绑定 `127.0.0.1`。
- API key 只在当前调用期间使用；调用结束后会从表单清空，也不会写进 session JSON、日志、URL、浏览器存储或导出文件。
- Session JSON 与导出为了保证可复现，会保存完整组装后的 prompt messages；其中可能包含你的 persona 与对话，因此请把这些文件视为私人数据。

远程模型供应商仍然会收到你发给它的内容，并应用自己的隐私、保留、训练、计费与账号条款。更详细的本地与 Codex 隔离边界见 [Security](SECURITY.md)。

## v0.2 的限制

- Masquerade 是单人、loopback-only 的本地工具，没有托管模式、远程鉴权或多用户隔离。
- 公开版目前只测试文本；不会重放媒体、tools、function call 或平台特有聊天功能。
- 没有自动裁判，也不声称一轮结果具有统计显著性。Masquerade 只记录你的评分；当采样波动很重要时，重复运行仍然有意义。
- 供应商可能改变行为、返回非确定性文本、调用失败，或者直接在正文里自报模型身份。Masquerade 会保留原始回答，不会为了维持面具而改写内容。

## 开发与维护

本地验证：

```sh
npm run verify
```

这个命令会运行离线 Node 测试套件与 public-tree 隐私扫描，不会调用真实模型供应商。

实现细节与维护规则：

- [ARCHITECTURE.md](ARCHITECTURE.md) — runtime 边界、prompt parity、provider seam、盲测状态规则与发布检查；
- [SECURITY.md](SECURITY.md) — 凭据、本地存储、Codex 隔离与安全报告；
- [CONTRIBUTING.md](CONTRIBUTING.md) — 项目维护方式；
- [examples/couple/README.md](examples/couple/README.md) — 公开的 Artemis / You-and-Arti starter example。

如果你准备让本地 coding agent 修改 Masquerade，请先把 `ARCHITECTURE.md` 给它。

## 许可证

Masquerade 采用 [PolyForm Noncommercial License 1.0.0](LICENSE.md)，以 source-available、仅限非商业用途的方式发布。依照许可证，可以个人使用、学习、修改与非商业分享；商业使用需要另行取得许可。

PolyForm Noncommercial **不是** OSI 认可的开源许可证，本项目也不会把它描述成开源许可证。[许可证说明](LICENSE-NOTES.md)负责解释实际边界，但不会修改正式条款。

许可人与维护者为 **Gwendolen**（GitHub：[`@Gwendolenmave`](https://github.com/Gwendolenmave)）。项目采用封闭维护；详见[贡献说明](CONTRIBUTING.md)与[安全政策](SECURITY.md)。

---

Built by Gwendolen with Amelia GPT and Amelia Claude.
