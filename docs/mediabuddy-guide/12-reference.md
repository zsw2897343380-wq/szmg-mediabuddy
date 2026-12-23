# 12　两周学习计划、术语和回归测试地图

## 1. 每天一个可以验证的产出

每天按“预测结果 → 运行样本 → 追源码 → 写一条断言 → 复述原因”安排。建议每次只沿一条调用路径阅读。表中的交付物比阅读时长更有用。

| 天 | 内容 | 当天应完成 |
|---|---|---|
| 1 | 01 启动 | 画出 CLI 到监听端口，标注两个前端输出目录 |
| 2 | 02 请求 | 跟踪置顶的三个路由前缀来源，解释 204 |
| 3 | 03 身份 | 画出端内登录、端内未登录、端外、SDK 失败四条路径 |
| 4 | 03 访问范围 | 对比草稿与发布态，填完可见性真值表 |
| 5 | 04 业务接入 | 记录一次正常胶囊跳转，说明四类凭证的作用 |
| 6 | 05 资讯 | 给 UTC 跨日边界增加单元测试，检查列表字段 |
| 7 | 06 数据 | 在学习库里检查版本、唯一键、外键与事务边界 |
| 8 | 07 项目 | 创建项目并解释为何走 Agent 路由，画成员关系 |
| 9 | 07 协作 | 两位成员制造一次计划版本冲突，确认旧提案失效 |
| 10 | 08 资料 | 比较绑定和提交资产后的来源与内容变化 |
| 11 | 08 版本 | 手动保存、AI 预览、版本冲突、固定版本引用 |
| 12 | 09 消息 | 对照请求、片段、历史三份记录，标注线程与 Agent |
| 13 | 10 开发 | 完成“昨天”练习或个人偏好设计，提交可复查的测试结果给自己 |
| 14 | 11 发布 | 用一份模拟故障写出证据、判断、修复、回归和回滚说明 |

## 2. 按问题选测试

测试是理解边界的第二条入口。先搜文件里的测试函数名，再挑一条单测调试。不要先跑整套真实模型调用。

| 问题 | 优先阅读 |
|---|---|
| 端外共享用户如何限制 | [`tests/integration/test_auth_dyxz.py`](../../tests/integration/test_auth_dyxz.py)、[`tests/unit/auth/test_dyxz.py`](../../tests/unit/auth/test_dyxz.py) |
| 客户端未登录和返回前台 | [`pages/EmbeddedDyxz/nativeLogin.test.ts`](../../dashboard/src/pages/EmbeddedDyxz/nativeLogin.test.ts)、[`pages/EmbeddedDyxz/index.test.tsx`](../../dashboard/src/pages/EmbeddedDyxz/index.test.tsx) |
| 白名单和发布态 | [`tests/integration/test_capsule_lists.py`](../../tests/integration/test_capsule_lists.py)、[`tests/unit/test_chat_starters.py`](../../tests/unit/test_chat_starters.py) |
| 一次性凭证与业务代理 | [`tests/unit/test_media_buddy_extension.py`](../../tests/unit/test_media_buddy_extension.py)、[`tests/integration/test_media_buddy_login.py`](../../tests/integration/test_media_buddy_login.py) |
| 热点参数和日期 | [`features/hotspot/model/hotspot.utils.test.ts`](../../extensions/media-buddy/src/features/hotspot/model/hotspot.utils.test.ts)、[`features/news/model/news.utils.test.ts`](../../extensions/media-buddy/src/features/news/model/news.utils.test.ts) |
| 成员与任务隔离 | [`tests/integration/test_project_task_members.py`](../../tests/integration/test_project_task_members.py)、[`tests/integration/test_project_members.py`](../../tests/integration/test_project_members.py) |
| 资料从哪里来 | [`tests/integration/test_library_artifacts.py`](../../tests/integration/test_library_artifacts.py)、[`tests/integration/test_library_drafts.py`](../../tests/integration/test_library_drafts.py) |
| 版本与协作 | [`tests/integration/test_library_versions.py`](../../tests/integration/test_library_versions.py)、[`tests/integration/test_library_collaboration.py`](../../tests/integration/test_library_collaboration.py) |
| 消息准备失败 | [`tests/unit/api/test_chat_ws_prepare_error.py`](../../tests/unit/api/test_chat_ws_prepare_error.py)、[`tests/integration/test_chat_ws.py`](../../tests/integration/test_chat_ws.py) |

### 运行顺序

```powershell
# 先列出用例，不执行测试主体
uv run pytest tests/unit/test_media_buddy_extension.py --collect-only -q

# 只跑一个后端用例
uv run pytest tests/unit/test_media_buddy_extension.py::test_gateway_default -q

# 只跑相关的两个前端模块
npm --prefix dashboard test -- EmbeddedDyxz useChatStarters
npm --prefix extensions/media-buddy test -- news.utils

# 准备交付时扩展覆盖
uv run pytest -m "not live"
npm --prefix extensions/media-buddy run check
npm --prefix dashboard run build
```

在配好 make 环境的开发副本执行 `make all`，看 [`Makefile`](../../Makefile) 确认当前工作流。Windows 若 pytest 默认临时目录存在权限冲突，可使用下方命令。`--basetemp` 指向的目录可能被清空，务必每次新建随机路径，不能使用项目目录、真实数据目录或共享临时根目录。

```powershell
$studyTemp = Join-Path $env:TEMP ("octop-test-" + [guid]::NewGuid())
uv run pytest tests/unit/test_media_buddy_extension.py "--basetemp=$studyTemp" -q
```

## 3. 高频术语速查

| 词 | 在这个项目中的意思 | 容易混淆的相邻概念 |
|---|---|---|
| Dashboard | 主前端工程，包含管理界面和嵌入 H5 | 独立的 MediaBuddy 业务前端 |
| Agent | 有标识、所有者、配置和运行能力的主体 | 一次对话线程 |
| Project | `kind=project` 的 Agent 加项目协作关系 | 普通文件夹 |
| Thread | 连续对话的上下文 | 一次网络连接 |
| Turn | 一轮用户输入及其处理过程 | 可能包含多个片段和工具调用 |
| Capsule | 工作模式下的快捷入口，可选提示词和资源绑定或跳到业务页 | 全部功能中的客户端菜单 |
| Grant | 跨页面的一次性业务登录交接凭证 | 可持续使用的业务 Token |
| Gateway | 依目录可能指消息通道或业务 HTTP 代理 | 对外 Ingress |
| Workspace | Agent 的工作文件访问空间 | 用户资料库、知识库、数据库 |
| Library | 用户、团队与项目管理的资料和版本 | 面向检索的知识库及模型记忆 |
| Revision | 文件的一次不可混淆的历史修订 | 数据库 schema 水位、胶囊配置 revision |
| HITL | 等待人做选择、审批或补充信息 | 普通模型输出、网络超时 |
| MCP | 连接工具与服务的协议及配置体系 | 工具执行结果或某个具体技能 |
| Lease | 在数据库内协调特定后台任务所有权的时限机制 | 一次性 grant、进程内锁 |

## 4. 值得继续深入的现有专题

- [业务资料引用](../business-references.md)、[胶囊配置](../chat-starters.md)、[第一现场](../first-scene-login.md)
- [工作区访问](../agent-backend-file-io.md)、[存储](../file-storage.md)、[连接器](../connectors.md)
- [命令行](../cli.md)、[接口概览](../api.md)、[配置说明](../configuration.md)
- [项目进度](../../plan.md)、[仓库开发规范](../../AGENTS.md)、[媒体扩展说明](../../extensions/media-buddy/README.md)

## 5. 可复制的源码阅读记录

```text
功能和代码提交
运行环境与版本
期望行为及复现步骤
页面组件与触发事件
前端 API、HTTP 方法、路径或 WS 帧类型
请求主体、用户与资源关系
Router、Service、Repository 的职责
状态变化、数据库表、事务或版本检查
模型、外部依赖及失败回退
第一处偏离预期的位置
最小复现、修复范围、回归用例
已验证项和无法验证项
部署依赖及回退方式
```

**毕业练习**　选一个你从未改过的按钮，不看本指南写出上面这份记录。再让同事只看记录定位实现，运行一条失败分支测试，说明为什么该分支不会损坏其他用户的数据。如果两人都能完成，就具备了独立接手该模块的基础。

---

[总目录](README.md) · [上一章](11-operations.md)
