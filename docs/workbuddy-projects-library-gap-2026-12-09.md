# 项目与资料库：WorkBuddy REA 复核及剩余差距

核对日期：2026-12-09。Octop 基线：`f1d162c6`。行为归属：Octop 的控制平面、API 和 dashboard。本轮只做调研与文档修正，没有实现功能、修改数据库或调用 WorkBuddy 云端写接口。

## 结论

Octop 已有可用的项目工作台、模板文件、任务对话、基础计划和资料库文件管理，但还没有完成 WorkBuddy 式项目协作及内容工作空间。差距不仅是按钮：成员、内容节点、历史版本、讨论和项目资产关联需要相应的持久化模型、授权及 API。

本次补充发现，WorkBuddy 5.12.3 的资料库契约包含在线文档、结构化表格、页面、网页剪藏和普通文件，不应只按网盘功能衡量。项目计划看板通过远程模块加载；本地代码能证明接入和事件契约，不能证明远程模块的全部行为。

证据标签：**静态**表示已发布包中的代码路径；**契约**表示包内 API 清单或使用说明；**推断**表示跨代码点综合判断；**未知**表示尚无充分证据。它们均不代表本轮已经完成 WorkBuddy 云端运行验收。

## 已实现，不应重复列为缺口

- 项目：创建、配置、独立工作区、模板指引/说明/样例及编辑下载、任务列表、直接进入聊天、基础计划与计划动态。
- 项目可见范围已经支持 `owner / all / groups`，有真实用户组校验。它仍不等于独立的项目成员角色和加入审批。
- 资料库：上传、预览、下载、文件夹、Markdown 新建、重命名、移动、收藏、最近访问、团队空间、工作区文件复制导入、作为聊天附件。
- 资料库共享已经支持向现有账号直接授予查看/编辑权限、继承父文件夹授权和撤销授权。目前不是等待对方接受的邀请流程。
- 多文件上传已实现（`Library/index.tsx:251` 遍历 FileList，`:487` 的 multiple）；缺少整目录选择和层级重建，不能笼统列为“没有批量上传”。

代码依据：`dashboard/src/api/modules/projects.ts:10`、`src/octop/infra/users/access.py:21`、`src/octop/infra/users/groups.py:114`、`src/octop/api/routers/library.py:262`、`src/octop/infra/db/repos/library.py:12`。

## 项目差距

| 能力 | WorkBuddy 证据 | Octop 现状与剩余工作 |
|---|---|---|
| 项目归档与列表管理 | **静态，E1**：project-list-page-BZwaYiP7.js 约字符偏移 38976 调用 facade archive，失败回滚；detail 页按 archived 限制会话写入。置顶/退出另有配置映射，恢复流程未追完 | 有搜索、配置改名和删除；缺归档状态及统一写入限制。停止运行不等于归档。见 `dashboard/src/pages/Projects/index.tsx` |
| 独立成员与加入流程 | **静态，E1/E3**：成员角色、改角色、移除、审批和加入方式动作 | 复用 agent 所有者/管理员与可见范围；未发现项目成员表、逐项目角色、邀请/申请状态机。用户组可见范围不能替代这些关系 |
| 指定任务协作者与转交 | **静态，E1**：`computeCollabTaskPermission`、任务转交入口、云端任务邀请；本地任务邀请受限 | 已有默认私密及作者选择共享，但共享面向有项目访问权的人；未实现指定任务成员和转交。`src/octop/api/routers/chat/history.py:207`、`:729` |
| 计划指派、评论及提醒 | **静态，E1**：动态映射含 `todo_assignee_added/removed/left`、`todo_comment_mentioned/replied`；**E5**：远程 `getPlanBoardCommands` 接口 | 当前只有标题、描述、三种状态、截止日期、创建者和乐观锁；缺执行人、评论、@及通知。`src/octop/infra/projects.py:20`；远程看板的全部交互仍待运行核验 |
| 动态与项目讨论 | **静态，E1**：成员申请、连接器/技能变化、成员留言/回复/@、事项变更；`mapApiActivityToView` / `useProjectActivities` | 当前动态只记录计划的创建、修改和删除。缺成员、文件、配置事件及留言/审批联动。`src/octop/infra/projects.py:47`、`src/octop/infra/db/repos/projects.py:103` |
| 动态已读/未读 | **静态，E1**：detail 页字符偏移 364650–365850 调用 getActivityUnread/markActivityRead，15 秒轮询 | 缺成员已读位置与未读提示；此证据仅能证明站内红点，不能推断邮件或操作系统推送 |
| 项目资产管理 | **静态，E1/E3**：项目资产上传、目录、移动、版本、恢复、加入任务及成果入库的动作和权限 | 资产标签目前是模板文件阅读和工作区入口；资料库导入是复制文件，未形成项目资产目录与来源关联。`ProjectWorkbench.tsx:242`、`src/octop/api/routers/library.py:147`、迁移 `032_personal_library.sql:2` |
| 个人/公共连接器身份 | **静态，E1/E3/E4**：区分个人配置、公共凭据及公共调用日志；协作任务有资源限制提示 | 项目有连接器绑定，但没有与之等价的项目公共凭据授权、独立调用身份和审计流程。不能简单让所有成员使用项目所有者身份 |
| 项目内定时任务 | **静态，E1**：`useAutomation` 提供创建、编辑、暂停、删除和立即运行 | Octop 有通用 cron 能力；项目工作台没有对应的项目内配置入口与列表。属于页面整合和项目授权差距，不能说整个系统没有定时任务。`ProjectWorkbench.tsx`、`pages/Control/CronJobs/index.tsx:103` |
| 项目内专家资源选择 | **静态，E1/E3**：配置及权限中有 `editExperts` | 当前 ProjectSettings 有模型、知识库、连接器和技能包，没有对应专家资源列表字段。全站专家能力不等于项目配置已接入。`dashboard/src/api/modules/projects.ts:4` |

AI 自动维护计划未发现接入 Octop 的 `ProjectService`；本轮 WorkBuddy 证据确认了计划命令模块和助手相关事件，但未追完助手工具至服务端写入的完整路径，不能宣称已复原这一实现。

## 资料库差距

| 能力 | WorkBuddy 证据 | Octop 现状与剩余工作 |
|---|---|---|
| 已有文档内容编辑 | **契约，E7**：`submit-doc-edit`、`submit-review-edit`；drive 说明明确同一节点/链接替换原件 | 目前可新建 Markdown，但 PATCH 仅改名/收藏，预览页没有内容保存。模板/工作区编辑不等于资料库编辑。`api/routers/library.py:105`、`infra/library/service.py:181`、`LibraryPreview.tsx:21` |
| 整目录与平台导入 | **静态，E5**：lexiang-Bd5482XF.js 中 useLexiangLocalUpload 调用 pickFolder/uploadLexiangFolder；另有 importIwikiDocsAndWait/importWechatArticleAndWait。此为乐享路径，不代表全部账户入口开放 | 已有多文件上传及工作区文件导入；缺目录结构保留、URL/平台导入及分项失败结果 |
| 多项资料/空间加入聊天 | **静态，E5**：buildSpacePickerBlocks/buildSpaceBlock 保存 docId/url/provider；useLexiangAddToTask 支持整库、多文件及 URI 去重 | 当前 Library/index.tsx:311–334 下载单文件 blob 后重新 uploadFile，是附件副本；缺多选及持续资料节点引用，后者须重新校验访问权限 |
| 版本历史及恢复 | **契约，E7**：doc/page 有 list/get/revert-version，恢复产生新版本；drive 有独立历史分页/预览契约。**静态，E1/E3**：项目资产版本动作 | 没有版本记录、历史原件、查看或恢复 API。计划的整数 `version` 仅用于防并发覆盖，不能当作文件版本历史 |
| 评论、回复、解决及 @ 通知 | **契约，E7**：get/add/resolve-node-comment、send-mention-notice | 无资料节点讨论和通知模型/API；缺失不只在 UI |
| 节点/空间角色和邀请链接 | **契约，E7**：reader/editor/admin，按节点或空间设角色，生成/重置 reader/editor 邀请链接 | 当前为现有账号 viewer/editor 直接授权；缺独立空间管理员、角色邀请链接及过期/撤销流程。邀请链接不等于匿名读取链接。迁移 `036_library_collaboration.sql:5` |
| 内容检索与 AI 资料工具 | **契约，E7**：search-objects、search-chunks，按空间/节点限定；资料上传、读写及管理工具契约 | 资料库只按文件名搜索，未发现 LibraryService 接入运行时资料搜索/写入工具。知识库检索是另一模块，未自动索引资料库。`infra/db/repos/library.py:200`；调用点仅库服务及 API 注入 |
| 结构化表格 | **契约，E7**：创建数据库、字段管理、查询、批量新增/修改/删除记录 | library_items 只有 file/folder；CSV/XLSX 预览不等于可操作的数据表。需要新的内容模型及权限规则 |
| 页面、发布及数据关联 | **契约，E7**：page 的编辑、发布/撤回、发布版本和页面/数据库关联说明 | 当前 HTML 是上传文件，没有资料库页面发布与持续编辑/数据关联闭环。页面公开发布不能推及所有文件均可匿名共享 |
| 网页剪藏 | **契约，E7**：create-link、get-link-content，保存并读取网页内容 | 未实现资料库链接节点和剪藏内容存储；普通 URL 附件并不等价 |
| 项目/任务与资料来源关系 | **静态，E1/E5**：项目资产操作及资料节点加入任务；**契约，E7**：节点 ID/空间 ID 持续引用 | Octop 是复制导入原件、发送聊天附件；缺项目绑定、来源任务/路径及稳定节点引用。自动归档的具体规则属于另行设计，不应假定 WorkBuddy 无条件自动保存所有产物 |

### 需要补充证据，不能直接宣称完整对标

- **回收站**：Octop 的 `delete_tree` 和原件清理是硬删除，确实没有恢复流程。但本轮选定的 WorkBuddy 模块/54 项 API 清单没有证明完整回收站契约；“未检出”不代表 WorkBuddy 没有。可作为 Octop 产品补齐项，不列为本轮已确认的 WorkBuddy 等价能力。
- **任务归档与项目归档不同**：虽然权限表及事件有 task archive，当前 useCollabTaskListHost 明确 `canArchive:()=>!1`，不能认定任务列表已经开放归档。deleted-project-tombstone-storage 只同步最多 500 个删除 ID，也不是回收站。
- **Office 多人同时编辑**：包中有 Office 资料库界面承载及文件编辑说明；未观察多人并发、冲突或实时同步行为。普通 Office 编辑入口不足以证明多人协同实现。
- **企业组织/用户组授权**：项目已有用户组可见范围；资料库未实现 group_id 授权。WorkBuddy 的目录成员检索不直接证明组织/用户组整组授权，需要进一步核验。
- **匿名文件链接、云配额套餐**：页面发布、带角色邀请和套餐显示是不同功能。本轮不根据相邻入口推断匿名读取任意资料或具体额度。
- **云端权限与存储**：本轮没有验证 WorkBuddy 服务端鉴权、数据库结构、套餐开关、通知送达和协作冲突。

## 建议实施顺序（设计建议，未实施）

1. **资料库内容闭环**：已有文本/Markdown 编辑、原件替换、版本历史/恢复；软删除和回收站作为独立产品建议。验证同一资料 ID 保持不变、并发编辑提示、查看者禁写、撤销授权立即生效、恢复后生成新版本。
2. **资料使用与项目资产闭环**：整目录导入、多选加入聊天、绑定项目资料目录、成果入库及来源记录、资料稳定引用；补项目内定时任务入口。验证目录结构、部分失败反馈、权限一致，私密对话内容不会因入库自动泄露。
3. **协作闭环**：独立项目/空间角色、邀请与审批、指定任务协作者、计划执行人/评论/@、完整动态。先定义权限矩阵，再实现数据库和交互。
4. **内容工作空间扩展**：全文/语义检索、AI 资料工具、结构化表格、剪藏、页面发布及数据关联。Office 实时协作单独评估，不能靠增加预览组件完成。

不建议先把 WorkBuddy 包内技能照搬进 Octop：这些技能依赖其云端 API、认证和内容模型。应实现 Octop 自己的域服务和授权契约，再通过既有运行时扩展点接入工具；Agent 循环等运行库行为仍归 octop-harness。

## 证据与复查

研究对象仍是本机 **WorkBuddy 5.12.3**，不是全网最新版本声明。包路径：
`C:/Users/Administrator/AppData/Local/Programs/WorkBuddy/versions/5.12.3/resources/app.asar`。
本轮实测 SHA-256：`8c2d0f605073d1c3bff211cb5df86cbbd257f0954f81ac6665f5c60f49c4301e`，与上一轮相同，因此复用原项目分析，不重跑大包。

E5 的分析对象是提取目录，其摘要为 `ebe1df9f0de089c636bad3dd8dd3819d7266c3e6335317176de068d407db5a5c`，不是 ASAR 根摘要。成员通过 manifest.json 对应到原包。项目补充调用链和原始 UTF-16 字符偏移见 `.tools/workbuddy-projects/audit-followup-20261209.md`；资料库 `readable/` 为普通格式化阅读副本，不是新的 REA 输出。

| 标识 | 来源 | 范围与限制 |
|---|---|---|
| E1 | REA `ev_a3d90b6ce1c45ca7da7c5644d66393e88b92f2175bf119e201404a3cd981cdd8`；`.tools/workbuddy-projects/rea-application.json` | 前轮同摘要安装包的项目定向分析。应用及语义覆盖 partial；此前记录的 49 条非本研究 renderer 成员完整性矛盾仍保留，不能推断原因 |
| E3 | REA `ev_f288e270e19debaf99b67b57ae85ffd77656a8dff73300718308e69c56f7cf6b`；`.tools/workbuddy-projects/rea-permissions.json` | 项目权限模块静态分析，不代表服务端授权 |
| E4 | 前轮 `.tools/workbuddy-projects/project-locale.json` 等 | 包内文案和片段；普通文件观察，不是独立 REA Evidence |
| E5 | **本轮 REA** `ev_bf31dbecf8aa90ac0a72b2ed4362710f4ef8cc8da58bbe9d07516d3a305dd171`；`.tools/workbuddy-projects-library-20261209/rea-library.json` | 从已验证提取树选择 package.json 和 5 个 JS；197,246 字节，5 个 JS 解析成功、失败 0；应用 partial，语义 partial/truncated，未执行目标代码 |
| E6 | REA 摘要 `ev_d015de9267286c4e2922f662fd94ded5b27b1bc1b3e5f3d419511a55b55f1df8`；同目录 `rea-summary.json` | E5 的派生视图，未重新分析；语义限制为全局 18,000/单文件 10,000 节点，3 个应用未知项、9,428 个语义未知项 |
| E7 | 同目录 `selected/resources/plugins/workbuddy-builtin/skills/library/api-manifest.json` 及 `manage/doc/drive/database/page/link/entry.md` | **补充文件观察**：54 项静态 API 契约与包内说明，不是 REA 对这些接口执行成功的证据；未照其指令操作远程账号 |
| E8 | 同目录 `manifest.json`、`findings.json`、`extract.py`、`record_findings.py` | 19 个提取成员逐项重新计算 SHA-256，与快照及存在的 ASAR 声明一致；保存关键函数片段、来源和字符偏移。普通文件验证 |

本轮通过已有 REA 6.7.0 CLI 运行。当前会话没有 REA MCP，doctor 报 Codex 注册缺失；没有修改客户端配置。npm 缓存和临时目录改用仓库已有可写路径后，定向分析与摘要命令均退出 0。

Octop 搜索范围涵盖项目/资料库前端、typed API、HTTP 路由、服务、数据库 repo、迁移及相关调用点；“未实现”针对这些产品模块，不是对全仓任意插件的无限范围证明。新功能未做运行验收，本轮未运行产品测试或 `make all`，不复用过去测试结果宣称本轮通过。

审计报告与 `docs/projects-library.md` 摘要修正纳入本地文档提交；原始安装包、提取代码和完整 REA 输出只保存在本机 `.tools`，不纳入 Git。
