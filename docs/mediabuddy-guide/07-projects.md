# 07　项目、成员、计划、任务与讨论

**学习目标**　理解项目如何复用 Agent 基础能力，以及哪些操作需要项目专属授权。建议先看 [项目说明](../projects.md)，再以本章的代码路径为准。

## 1. 为什么搜不到 POST /projects 创建项目

打开 [`api/modules/projects.ts:130`](../../dashboard/src/api/modules/projects.ts#L130)。创建时向 `POST /api/agents` 传入 `kind: "project"`。读取、更新基础信息也沿用 Agent 接口。进入 [`api/routers/agents.py:424`](../../src/octop/api/routers/agents.py#L424) 观察请求如何转换为 `AgentCreateSpec`，再追 [`infra/agents/manager.py:995`](../../src/octop/infra/agents/manager.py#L995) 的持久化和初始化。

项目专属能力在 [`api/routers/projects.py`](../../src/octop/api/routers/projects.py)。[`infra/projects.py:199`](../../src/octop/infra/projects.py#L199) 先读 Agent 记录、校验 kind，再判断调用人可否访问。一个真实存在的普通 Agent ID 并不会自动成为项目。建表时要看外键和现有对象语义，避免再做一套独立的项目身份。

```mermaid
flowchart LR
  A[Agent 且 kind 为 project] --> M[成员及邀请]
  A --> P[事项与待确认变更]
  A --> T[任务和审核]
  A --> F[关联资料与独立资产]
  A --> D[讨论与批注]
  A --> E[动态与个人已读]
  T --> R[返修及审核记录]
  F --> V[稿件版本]
```

这是业务关系图，用于定位代码。字段级关系请以迁移 DDL 为准。

## 2. 项目工作台导航

| 页面 | 客户端 API | 后端入口和阅读问题 |
|---|---|---|
| [`pages/Projects/ProjectMembers.tsx`](../../dashboard/src/pages/Projects/ProjectMembers.tsx) | [`api/modules/projects.ts`](../../dashboard/src/api/modules/projects.ts) | [`api/routers/projects.py:234`](../../src/octop/api/routers/projects.py#L234) 怎样选择系统用户，谁可以邀请 |
| [`pages/Projects/ProjectPlanning.tsx`](../../dashboard/src/pages/Projects/ProjectPlanning.tsx) | [`api/modules/projectPlans.ts`](../../dashboard/src/api/modules/projectPlans.ts) | [`api/routers/projects.py:353`](../../src/octop/api/routers/projects.py#L353) 列表、版本、负责人 |
| [`pages/Projects/TaskWork.tsx`](../../dashboard/src/pages/Projects/TaskWork.tsx) | [`api/modules/projectWork.ts`](../../dashboard/src/api/modules/projectWork.ts) | [`infra/project_work.py:73`](../../src/octop/infra/project_work.py#L73) 任务状态、分配及审核 |
| [`pages/Projects/ProjectLibrary.tsx`](../../dashboard/src/pages/Projects/ProjectLibrary.tsx) | [`api/modules/projectLibrary.ts`](../../dashboard/src/api/modules/projectLibrary.ts) | [`infra/projects.py:242`](../../src/octop/infra/projects.py#L242) 如何返回可见资产与允许动作 |
| [`pages/Projects/ProjectEvents.tsx`](../../dashboard/src/pages/Projects/ProjectEvents.tsx) | [`api/modules/projectEvents.ts`](../../dashboard/src/api/modules/projectEvents.ts) | [`api/routers/projects.py:745`](../../src/octop/api/routers/projects.py#L745) 动态可见性与个人已读 |

项目工作台整体布局看 [`pages/Projects/ProjectWorkbench.tsx`](../../dashboard/src/pages/Projects/ProjectWorkbench.tsx)。不要把“计划事项”“任务对话”“审核版本”当作同一个 ID。事项承载计划，任务有执行上下文，审核要能追到具体交付物。

## 3. 阅读权限时按动作追踪

| 动作 | 关键条件与断点 |
|---|---|
| 个人置顶 | `_project` 要求可访问，写入当前用户自己的关联 |
| 归档和恢复 | [`infra/projects.py:216`](../../src/octop/infra/projects.py#L216) 检查 owner 或 admin，读写状态变化 |
| 邀请、提交资产等管理操作 | `require_manager` 调用 `collaboration_role`，归档时协作角色降为 viewer |
| 分配计划负责人 | [`infra/projects.py:530`](../../src/octop/infra/projects.py#L530) 检查目标账号存在且未被停用，核对项目所有者、admin 或 editor |
| 任务审核 | [`infra/project_work.py:124`](../../src/octop/infra/project_work.py#L124) 按任务及交付物上下文检查 |
| 回复或解决讨论 | [`infra/discussions.py:82`](../../src/octop/infra/discussions.py#L82) 校验项目、目标类型、目标对象和操作能力 |

`library_role` 和 `collaboration_role` 的实现不同。前者返回基础项目角色，后者还考虑归档状态。不能看到能浏览就认为可以编辑，也不要在前端硬编码“编辑者可编辑所有稿件”。遇到行为差异，从当前动作所调用的服务方法往下追。

## 4. AI 对话维护计划为什么要有确认步骤

以“把校稿截止时间改到明天下午，负责人换成乙”为例。先确认目标事项唯一、乙是有效成员，再看时间如何按服务端时区解释。这里追踪后端变化，不要求为阅读文档消耗模型额度。

```mermaid
sequenceDiagram
  participant User as 发起人
  participant API as 项目接口
  participant S as ProjectService
  participant DB as Repository
  User->>API: POST plan-changes
  API->>S: propose_plan
  S->>DB: 保存待确认变更
  User->>API: GET plan-changes/{id}
  API-->>User: 变更前后与过期标记
  User->>API: POST plan-changes/{id}/confirm
  API->>S: confirm_plan
  S->>S: 重验权限和版本
  S->>DB: 创建或按版本更新
```

在 [`api/routers/projects.py:291`](../../src/octop/api/routers/projects.py#L291) 读新增和修改的字段差异。修改时只提交改变的字段，省略字段与显式 null 有不同含义，例如清除负责人。预览响应禁用缓存。[`infra/projects.py:510`](../../src/octop/infra/projects.py#L510) 再次预览，遇到 `stale` 报 `CONFIG_CONFLICT`，否则使用原版本更新或创建。取消走独立路径。持久化见 [`infra/db/migrations/049_project_plan_changes.sql`](../../src/octop/infra/db/migrations/049_project_plan_changes.sql)。

**双人实验**　甲提出修改，不确认。乙先在工作台改同一个事项。甲再确认，应看到冲突，乙的修改保留。另测甲取消后再次确认、乙尝试操作甲的待确认记录、负责人被移除。对应 [`tests/integration/test_project_plans_api.py`](../../tests/integration/test_project_plans_api.py)。

## 5. 讨论、任务、动态的区别

- **讨论**保留沟通内容。Router 的 [`api/routers/projects.py:652`](../../src/octop/api/routers/projects.py#L652) 构造讨论范围。Repo 的 [`infra/db/repos/projects.py:969`](../../src/octop/infra/db/repos/projects.py#L969) 使用范围查找评论。追回复时同时核对目标和父评论，避免只按评论 ID 拼接。
- **批注**把讨论定位到稿件片段。对比 [`infra/db/migrations/044_project_comments.sql`](../../src/octop/infra/db/migrations/044_project_comments.sql) 与 [`infra/db/migrations/045_project_annotations.sql`](../../src/octop/infra/db/migrations/045_project_annotations.sql)。练习给两个相同短语中的第二个加批注，修改文首后再看历史版本的定位。不要把“旧版有批注”直接解释成“新版同偏移必然对应同一句话”。
- **任务**记录谁负责、交付了什么、是否退回。结合 [`pages/Projects/TaskReview.tsx`](../../dashboard/src/pages/Projects/TaskReview.tsx)、[`infra/db/migrations/043_project_work.sql`](../../src/octop/infra/db/migrations/043_project_work.sql) 和 [`tests/integration/test_project_work.py`](../../tests/integration/test_project_work.py)。任务能否访问还要看参与关系，不能只看项目列表。
- **动态**记录发生了什么，已读状态属于具体用户。读 [`infra/db/migrations/046_project_events.sql`](../../src/octop/infra/db/migrations/046_project_events.sql) 和 [`infra/db/repos/projects.py:1159`](../../src/octop/infra/db/repos/projects.py#L1159)。甲已读不应清空乙的未读。不要把个人通知直接当成不可变审计存档。

## 6. 练习题

用两个测试账号完成“邀请 → 加入 → 分配 → 退回 → 修改 → 再审 → 归档”。每一步写下操作者、前置角色、资源 ID 种类、数据库变化、另一用户看到的结果。可拆成以下回归。

```powershell
uv run pytest tests/integration/test_projects_api.py tests/integration/test_project_members.py -q
uv run pytest tests/integration/test_project_invitations.py tests/integration/test_project_archive.py -q
uv run pytest tests/integration/test_project_plans_api.py tests/integration/test_project_work.py -q
```

**验收标准**　你应能解释为何一个成员可见项目，却不能为所有稿件写新版本。下一章用真实权限分支回答。

---

[总目录](README.md) · [上一章](06-storage.md) · [下一章](08-library.md)
