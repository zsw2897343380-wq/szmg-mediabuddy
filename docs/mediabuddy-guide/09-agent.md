# 09　一条消息如何到达模型，又如何回来

**学习目标**　把页面状态、双向通信、业务编排、Agent 执行和历史持久化分开调试。先从一次普通 Dashboard 对话开始，桥接、托管专家和 IM 有各自的分支。

## 1. 五个必须分开的标识

| 名称 | 用途 | 排错时的问题 |
|---|---|---|
| user_id | 谁在请求 | 是当前登录用户还是资源所有者 |
| agent_id | 哪个 Agent 接收 | 对应个人、项目或其他运行类型 |
| thread_id | 哪条对话 | 新建任务和续聊是否使用正确线程 |
| client_message_id | 客户端提交的消息线索 | 一次点击是否被多次提交 |
| connection_id | 本次连接 | 重连后是否重新订阅旧会话 |

实际字段以 [`api/routers/chat/models.py`](../../src/octop/api/routers/chat/models.py)、[`api/routers/chat/turn.py:109`](../../src/octop/api/routers/chat/turn.py#L109) 和 [`api/routers/chat/ws.py:55`](../../src/octop/api/routers/chat/ws.py#L55) 为准。不要用 WebSocket 的一次连接来定义对话的持久身份。

## 2. 跟读顺序

```mermaid
sequenceDiagram
  participant V as 聊天视图
  participant C as chatStore
  participant WS as WebSocket 路由
  participant G as 消息通道与 GlobalProcessor
  participant M as AgentManager
  participant H as Harness
  V->>C: 提交消息
  C->>WS: 请求帧
  WS->>WS: 认证、参与者、引用与线程检查
  WS->>G: enqueue 入站消息
  G->>M: stream
  M->>H: 构建执行请求并启动流
  loop 处理每个片段
    H-->>M: chunk
    M-->>G: 流事件
    G-->>WS: 经通道投递
    WS-->>C: 响应帧
    C-->>V: 会话更新
  end
```

### A. 浏览器

读 [`pages/Chat/hooks/chatStore.ts:176`](../../dashboard/src/pages/Chat/hooks/chatStore.ts#L176) 和 [`api/modules/wsChat.ts:4`](../../dashboard/src/api/modules/wsChat.ts#L4)。流和已积累的消息由视图外部的状态维护，用户切换页面与取消执行是不同动作。观察浏览器 Network 的 WS 和 Messages 面板。聊天连接 URL 可能带认证参数，截图前隐藏查询串。不要把完整请求帧粘到工单。

### B. WebSocket 入口

路由是 `/api/agents/{agent_id}/chat/ws`。先确认是否成功建立连接。再读 [`api/routers/chat/ws.py:94`](../../src/octop/api/routers/chat/ws.py#L94) 前的认证、桥接判断和资源检查。连接已建立后仍可能遇到失效身份、请求不合法、资源不可访问。HTTP 接口的统一认证不能代替 WebSocket 的入口和长连接内校验。

在 [`api/routers/chat/turn.py:264`](../../src/octop/api/routers/chat/turn.py#L264) 看参与者校验、内容块组装、引用刷新和仅引用模式限制。`resolve_thread_id` 决定线程上下文。`build_dashboard_inbound` 将准备结果变成入站消息，[`api/routers/chat/ws.py:345`](../../src/octop/api/routers/chat/ws.py#L345) 把它交给通道。入队成功只说明交给了下一层。

### C. 消息处理

[`infra/gateway/process/processor.py:295`](../../src/octop/infra/gateway/process/processor.py#L295) 较长，可以先搜 `self._agent_manager.stream`，再向前读同一个函数如何准备请求。观察 `_attach_turn_knowledge_config`、`_resolve_turn_mcp_servers`、轨迹上下文和历史跟踪。[`infra/gateway/process/processor.py:2063`](../../src/octop/infra/gateway/process/processor.py#L2063) 周围的循环把执行片段交给用量与历史观察器，还处理部分重试与审批逻辑。

这里的 gateway 是消息通道。第 4 章的 `extensions/media_buddy/gateway.py` 是业务 HTTP 代理。遇到同名词时先看它的输入是消息对象还是 HTTP Request。

### D. 真正交给执行引擎

读 [`infra/agents/manager.py:2467`](../../src/octop/infra/agents/manager.py#L2467)。先检查管理器是否就绪，然后进入线程执行锁与调用计数上下文，准备恢复信息、模型访问、人工确认与文件作用域，最终调用 `self._harness_manager.stream(...)`。这里是追踪本仓库和外部依赖的分界点。

| 问题 | 先查哪里 |
|---|---|
| 项目下为什么看不到任务 | 项目成员、线程参与者、历史列表过滤 |
| 为什么选到某个模型或工具 | 请求中的选择、服务端权限、Agent 配置、执行前的组装结果 |
| 在哪里实际调度多轮工具执行 | 与锁文件匹配的 octop-harness 实现 |
| 微信、IM 消息如何接入 | 本仓库 gateway 编排与 octop-gateway 协议层 |
| 持久记忆如何索引和召回 | octop-memory；先确定当前会话是否启用 |
| 浏览器连接与页面操作 | octop-browser；本仓库负责对应控制入口 |

用 `uv pip show octop-harness octop-gateway octop-memory octop-browser` 核对当前环境的安装版本和路径。不要直接修改虚拟环境中的包作为长期修复。需要改变运行库行为时先在对应仓库开发、测试、发布，再在本项目更新依赖。见 [模块边界](../../AGENTS.md)。

## 3. 胶囊、提示词、工具和技能

普通聊天胶囊和外链胶囊走不同路径。[`infra/chat_starters/bindings.py:126`](../../src/octop/infra/chat_starters/bindings.py#L126) 区分显式选择和继承。未显式给出选择时可能从历史中继承。已下架的继承胶囊可以被清除；显式选了不可用胶囊则应处理错误。读这一段要留意 `None`、空字符串和有效 ID 的差异。

[`infra/agents/middleware/chat_capsule.py:31`](../../src/octop/infra/agents/middleware/chat_capsule.py#L31) 根据已选择的标识重新读取系统提示，向已有内容块追加文本。工具是否被允许还受绑定资源、用户权限、Agent 配置与执行策略约束。只在提示词里写“允许访问所有项目”不会授权数据库。

**练习**　在测试环境准备一个只带写作要求的胶囊和一个绑定技能的胶囊。保持用户、Agent、输入一致，比较准备阶段的胶囊 ID、技能集合、发起的工具及审批状态。不要依赖最终文字是否相似来判断技能有没有执行。

## 4. 流、历史与审批

- 流式消息经过实时状态回到页面。历史重载看 [`api/routers/chat/history.py`](../../src/octop/api/routers/chat/history.py) 与 [`infra/history/projection.py`](../../src/octop/infra/history/projection.py)。UI 中的一段气泡未必对应数据库里一个原始事件。调试“刷新后内容不同”要对比最后收到的片段、保存投影和重载响应。
- 轨迹用于理解执行过程，历史用于恢复对话，人类审批用于决定是否继续特定操作。[`infra/gateway/hitl/approval_prompt.py:87`](../../src/octop/infra/gateway/hitl/approval_prompt.py#L87) 处理提示，[`api/routers/chat/routes.py:239`](../../src/octop/api/routers/chat/routes.py#L239) 有 SSE 恢复入口。看到这个端点不能推断所有普通聊天都走 SSE。
- 保留用户确认和安全中断。不要通过自动同意所有动作来“修复”会话等待。测试时区分批准一次、修改会话策略、拒绝和回答追问。调度任务还要考虑单独的审批上下文。
- 首条消息自动命名可查 [`infra/gateway/process/processor.py:2734`](../../src/octop/infra/gateway/process/processor.py#L2734)。如果只想调整标题，先找共享逻辑，避免 PC、H5、IM 各写一套。

## 5. 一次无真实模型的调试练习

```powershell
uv run pytest tests/integration/test_chat_ws.py tests/unit/api/test_chat_ws_prepare_error.py -m "not live" -q
uv run pytest tests/unit/history/test_projection.py -q
```

先在准备失败用例观察是否阻止入队。再看成功用例里测试替身怎样产生响应。把一轮执行从首个请求帧记录到最后一个可见事件。写下最早出现偏差的位置。如果连 `prepare_dashboard_turn` 都没进入，先排查连接与路由；已进入 Harness 才考虑模型和工具执行。

## 6. 一个经常被忽略的细节：省略字段和空数组

打开 [`api/routers/chat/turn.py:424`](../../src/octop/api/routers/chat/turn.py#L424)。这里有意把空列表写进 metadata。如果将判断改为 `if prepared.mcp_servers:`，空列表会被丢弃，“本轮明确关闭默认资源”就可能退化成“沿用默认”。

| 前端表达 | 阅读后端时追踪的语义 |
|---|---|
| 未发送 `knowledge_base_ids` | 查默认打开的知识库及 Agent 上下文 |
| `knowledge_base_ids: []` | 本轮退出默认打开的知识库，继续看其他显式上下文和权限 |
| 明确给出 ID 列表 | 检查这些库是否有效、是否可用，再看工具真正能用的范围 |
| `mcp_servers: []` | 保留用户本轮不采用默认连接器的意图 |

追到 [`infra/gateway/process/processor.py:2604`](../../src/octop/infra/gateway/process/processor.py#L2604)，看选中的 ID 如何交给 `search_knowledge` 使用。知识库选择表示给检索工具提供范围，并不意味着每条知识库文档都会塞进提示词，也不保证本轮一定调用了检索。需要同时检查执行轨迹里的工具事件。

[`infra/gateway/process/processor.py:2628`](../../src/octop/infra/gateway/process/processor.py#L2628) 里有 `raise_on_failure`。Dashboard 和 IM 对连接器加载失败的处理目标不同。排查“网页报工具错误、同样内容在 IM 还能答”时，比较调用方传入的参数及实际可用工具，不能只比较聊天文本。

## 7. 四类扩展从哪里入手

| 需求 | 第一份源码 | 第一次实验 |
|---|---|---|
| 给某类稿件增加写作规范 | [`infra/skills/workspace_catalog.py`](../../src/octop/infra/skills/workspace_catalog.py) 和 [`infra/skills/shared_catalog.py`](../../src/octop/infra/skills/shared_catalog.py) | 比较工作区发现和共享技能安装，验证显示名称与稳定标识是否分开 |
| 接入新的外部系统 | [`infra/connectors/catalog.py`](../../src/octop/infra/connectors/catalog.py) 和 [`infra/connectors/catalog.json`](../../src/octop/infra/connectors/catalog.json) | 沿已有连接器追配置、凭证引用、加载结果，使用模拟服务，禁止在定义中保存真实凭据 |
| 调整记忆抽取 | [`infra/agents/settings/memory_defaults.py`](../../src/octop/infra/agents/settings/memory_defaults.py) | 分别检查辅助模型和提取规则的继承模式，保留已有专家显式设置 |
| 让任务定时运行 | [`infra/cron/delivery.py`](../../src/octop/infra/cron/delivery.py) 和 [`infra/cron/live_run.py:65`](../../src/octop/infra/cron/live_run.py#L65) | 在禁用外发的测试环境中，跟踪计划 ID、单次 run_id、会话和终态 |

对比会话历史与长期记忆时，先问“刷新原线程能否看到消息”，再问“换线程是否能召回允许保留的信息”。前者查历史投影，后者查记忆配置与运行库。测试只用合成内容，避免把密钥、用户联系方式等写入长期记忆。

**诊断作业**　同一测试用户选择一个可用知识库，先用默认选择，再明确取消，最后指定该知识库。每次都从新对话开始，记录准备阶段 metadata 的字段是否存在、最终可见的资源集合、实际工具事件、回复是否列出来源。若三次回答相似，依靠上述记录解释是哪一层发生了变化。

---

[总目录](README.md) · [上一章](08-library.md) · [下一章](10-labs.md)
