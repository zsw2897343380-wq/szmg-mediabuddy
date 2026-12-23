# 08　资料库、稿件版本、AI 改稿与持久引用

**学习目标**　能说清一篇稿件由谁拥有，哪一个版本被引用，权限变化后有哪些环节需要重新验证。先读 [项目与资料库](../projects-library.md)。

## 1. 沿着一篇稿件走完整个生命周期

假设你用虚构的采访纪要写了《海边读书会》。先存个人资料，再提交一个项目资产，由同事提出修改意见，最后在另一个对话引用定稿。下面每一步都可以单独读测试。

| 操作 | 入口 | 交接数据 |
|---|---|---|
| 页面上传或新建 | [`pages/Library/index.tsx`](../../dashboard/src/pages/Library/index.tsx) → [`api/modules/library.ts`](../../dashboard/src/api/modules/library.ts) → [`api/routers/library.py:605`](../../src/octop/api/routers/library.py#L605) | 文件、父目录、用户 |
| 从对话保存 | [`api/routers/library.py:811`](../../src/octop/api/routers/library.py#L811) → [`infra/library/drafts.py:380`](../../src/octop/infra/library/drafts.py#L380) | 标题、格式、目标、会话线索、来源 |
| 提交项目 | [`infra/projects.py:291`](../../src/octop/infra/projects.py#L291) → [`infra/db/repos/projects.py:155`](../../src/octop/infra/db/repos/projects.py#L155) | 原条目、原版本、独立资产和初始内容 |
| 预览和编辑 | [`pages/Library/LibraryPreview.tsx`](../../dashboard/src/pages/Library/LibraryPreview.tsx) → [`api/routers/library.py:831`](../../src/octop/api/routers/library.py#L831) | 条目或资产 ID、项目上下文、版本 ID |
| 查找 | [`api/routers/library.py:905`](../../src/octop/api/routers/library.py#L905) → [`infra/library/search.py:101`](../../src/octop/infra/library/search.py#L101) | 搜索范围、关键词、可见候选 |
| 跨会话使用 | [`infra/library/live_references.py:21`](../../src/octop/infra/library/live_references.py#L21) | 来源、指定版本、局部偏移、正文片段 |

## 2. 绑定与提交资产是两个不同动作

```mermaid
flowchart LR
  P[个人条目] --> V[个人版本 v1]
  P -->|绑定| L[项目资料关联]
  V -->|提交时读取| A[项目资产 A]
  A --> R1[项目修订 1]
  R1 --> R2[项目修订 2]
  V --> V2[个人版本 v2]
```

打开 [`infra/projects.py:304`](../../src/octop/infra/projects.py#L304)，沿着关联操作检查作用域。再看 `submit_asset`，要求项目管理权限，校验个人文件归属并读取版本。Repo 在事务里创建 `asset_id`，保留 `source_item` 与 `source_version`，首版来源是 `submission`。之后对项目版本的编辑不会自动同步回个人稿件。不要通过重名判断是否同一个资源。

**验证**　改动个人原文后，分别预览关联项和已提交资产；记录版本和来源。再解除绑定，检查个人条目和已提交资产的独立性。参考 [`tests/integration/test_project_library.py`](../../tests/integration/test_project_library.py)。

## 3. 对话式保存如何分派

看 [`infra/library/drafts.py:31`](../../src/octop/infra/library/drafts.py#L31) 的模型验证。已有项目和新项目互斥。[`infra/library/drafts.py:260`](../../src/octop/infra/library/drafts.py#L260) 处理正文来源，`_encode` 处理输出格式，`_store` 负责后续存储。路径组件逐段处理，保存流程限制目录层级。`copy_on_conflict` 决定同名时是否允许生成副本。

| 用户表达 | 重点检查 |
|---|---|
| “把刚才那一版保存到我的资料库” | 是否找到了正确消息、标题和格式，是否混入其他轮次 |
| “存到现有项目的资料目录” | 有效项目 ID、管理权限、绑定目录与重名规则 |
| “新建一个读书会项目保存” | 新项目权限、同名冲突、`AgentManager.create` 的初始化回调 |
| “在另一个对话引用定稿” | 查询结果、来源 ID、版本、当前权限 |

保存已有项目、创建项目并保存、把个人文件提交为独立资产分别有自己的流程。看到页面上都写着“项目资料”时，回到具体 API 和回执判断真实归属。对话层的文字回复不能替代落库验证。用 [`tests/integration/test_library_drafts.py`](../../tests/integration/test_library_drafts.py) 检查可读、可再查找和错误分支。

## 4. 多人编辑的边界

读 [`infra/library/versions.py:50`](../../src/octop/infra/library/versions.py#L50)。个人项目与项目资产在构造时选择不同的读取路径。项目文件的编辑条件包括项目独立归属，以及 owner、admin 或符合退回给当前编辑者条件的 editor。归档也会改变角色。仅有普通成员身份不等于可编辑。

```text
甲、乙打开同一份稿件，基线都是 v1
甲保存 base=v1 → 新版本 v2
乙保存 base=v1 → 版本冲突
乙读取 v2，合并自己的修改 → 以 v2 为基线保存
```

这属于乐观并发控制。多人可以同时打开页面，没有由此推导出的固定人数上限；不能据此承诺多人光标、逐字合并或实时协同。并发容量还要由实际部署压测。不要用自动覆盖重试掩盖冲突。

从 [`infra/library/versions.py:131`](../../src/octop/infra/library/versions.py#L131) 追到 [`infra/db/repos/library.py:299`](../../src/octop/infra/db/repos/library.py#L299)。Repo 依据 base 计算下一修订，遇冲突不插入，服务将对应异常转成 `LIBRARY_VERSION_CONFLICT`。项目写入还检查归档与资产关联，更新大小和项目事件。恢复旧稿通过 `change` 读取历史内容，再提交一个新版本，原有版本链仍可追溯。

## 5. AI 局部改稿为何可能被拒绝

在 [`infra/library/versions.py:175`](../../src/octop/infra/library/versions.py#L175) 看三项判断。必须可编辑、基线是当前头版本、原片段在原文中恰好出现一次且与改后内容不同。`Proposal` 带位置、共享情况和项目上下文，供用户预览。[`infra/library/versions.py:193`](../../src/octop/infra/library/versions.py#L193) 再走一次校验，替换一次后提交来源为 `ai` 的新版本。

**练习**　正文里放两句相同的“活动将在周六举行”。只给这句话应无法唯一定位。扩大选区至带前后文的唯一段落，再预览。预览后让同事提交新版，此时确认旧提案应失败。避免把重复定位、权限不足和版本冲突都显示成“保存失败”。

## 6. 检索、引用和回收站

- 检索先确定用户和范围。[`infra/library/search.py:101`](../../src/octop/infra/library/search.py#L101) 中目录与项目参数不能同时指定。空白查询提前返回，有语义选项时还检查嵌入模型与运行条件。查不到文件时，先用确定存在的标题缩小范围，再查正文、扩展名、提取和语义选项。
- [`api/routers/chat/turn.py:264`](../../src/octop/api/routers/chat/turn.py#L264) 在准备消息时调用 `refresh_references`。普通引用会重新定位当前版本；存在 `pinnedVersion` 则选择指定版本。`revisionId` 指这次实际使用的版本，`version` 是内容摘要，两者用途不同。固定版本仍须按当前身份读取。
- 在本提交，批量快照处理的有效数量为 1～8。传入偏移时摘取最多 4,000 个字符，否则最多 20,000 个字符。段落号按换行计算。选择特定段落时要考虑正文改变可能让旧偏移失效。见 [`infra/library/live_references.py:62`](../../src/octop/infra/library/live_references.py#L62)。
- [`api/routers/library.py:641`](../../src/octop/api/routers/library.py#L641)、[`api/routers/library.py:658`](../../src/octop/api/routers/library.py#L658)、[`api/routers/library.py:675`](../../src/octop/api/routers/library.py#L675) 是三个独立入口。用测试文件验证移入回收站、恢复及重名行为。永久清除只通过隔离测试验证。
- 团队访问请对照 [`infra/db/migrations/048_library_access.sql`](../../src/octop/infra/db/migrations/048_library_access.sql) 和 [`tests/integration/test_library_access.py`](../../tests/integration/test_library_access.py)。区分直接分享、空间管理、用户组和邀请。撤掉一条授权后仍能访问，要检查是否还存在另一条有效授权路径。

**本章验收**　[`tests/integration/test_library_versions.py`](../../tests/integration/test_library_versions.py) 覆盖版本场景，[`tests/integration/test_library_collaboration.py`](../../tests/integration/test_library_collaboration.py) 可用于阅读协作用例。记录“原稿 ID、项目资产 ID、基线 ID、新版 ID、引用实际版本”五列，每一列都要解释从哪里来。

---

[总目录](README.md) · [上一章](07-projects.md) · [下一章](09-agent.md)
