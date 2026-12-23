# 10　二次开发实验室

以下都是学习任务，未向产品新增入口。建议在独立分支中每次只做一个，写一个能先失败的测试，再实现逻辑。示例路径用当前代码作为参照。提交前检查 `git diff`，保留工作区中已有的其他修改。

## 实验一　给资讯日期增加“昨天”

**目标**　点击“昨天”时，按北京时间选择前一个日历日，自动回第一页，保留来源、排序和其他过滤条件。点击“全部日期”时不发送起止时间。整个实验无需改后端。

1. 在 [`features/news/model/constants.ts:9`](../../extensions/media-buddy/src/features/news/model/constants.ts#L9) 旁阅读日期生成逻辑。保留可注入时间的函数签名，让测试可以固定“现在”。
2. 在 [`features/news/model/news.utils.test.ts`](../../extensions/media-buddy/src/features/news/model/news.utils.test.ts) 先加断言。例子以 UTC 的跨年边界消除测试机器时区差异。
3. 在 [`features/news/pages/NewsPage.tsx`](../../extensions/media-buddy/src/features/news/pages/NewsPage.tsx) 追踪 `setFilters` 和现有筛选组件。复用现有状态，不另存一份“当前是否昨天”的布尔状态。用户手动改变日期也要能正确显示选中态。
4. 只让 [`features/news/model/news.utils.ts:57`](../../extensions/media-buddy/src/features/news/model/news.utils.ts#L57) 负责转换，别在按钮事件中再拼接一次完整 URL。
5. 验证切日期只发起预期的列表查询，空数据仍可切回，详情抽屉与分页状态一致。

下面是仅供练习的纯函数。当前模块 UTC+8 固定，因此这里按 24 小时取前一日。若将来使用会发生夏令时变化的业务时区，改用对应的日历运算。

```typescript
export function getYesterdayDateValue(now = new Date()): string {
  return getTodayDateValue(new Date(now.getTime() - 86_400_000));
}
```

```typescript
it("rolls back the Beijing calendar day across New Year", () => {
  const now = new Date("2026-12-31T16:03:00Z");
  expect(getYesterdayDateValue(now)).toBe("2026-12-31");
});
```

记得在测试文件导入新函数。验证 `npm --prefix extensions/media-buddy test -- news.utils` 和 `npm --prefix extensions/media-buddy run check`。如果测试通过而界面不更新，检查是否构建并发布了正确的静态目录。

## 实验二　接入一个新的只读业务页面

**场景**　业务后端新提供“选题排行”。在编码前向接口提供者确认路径、方法、分页、权限、空值、时间单位、错误码和样例。以下 `ranking` 是练习名称，不代表已有线上接口。

| 层 | 动作 | 验收证据 |
|---|---|---|
| 契约 | 参照 [`features/hotspot/model/types.ts`](../../extensions/media-buddy/src/features/hotspot/model/types.ts) 和 [`features/hotspot/api/hotspot.api.ts`](../../extensions/media-buddy/src/features/hotspot/api/hotspot.api.ts) 定义返回类型及 API | 成功、空列表、业务失败三类固定样本 |
| 代理 | 只将确认的 GET 路径加入 [`extensions/media_buddy/gateway.py:27`](../../src/octop/extensions/media_buddy/gateway.py#L27) | 正确 GET 通过，错误方法和相似路径仍被拒绝 |
| 服务端测试 | 仿照 [`tests/unit/test_media_buddy_extension.py:95`](../../tests/unit/test_media_buddy_extension.py#L95) 使用 MockTransport | 路径、查询参数、转发头、上游失败均有断言 |
| 页面 | 参考 [`features/hotspot/hooks/useHotspotList.ts`](../../extensions/media-buddy/src/features/hotspot/hooks/useHotspotList.ts) 管理加载、重试和刷新 | 切换查询条件后旧响应不会覆盖新结果 |
| 导航 | 从 [`main.tsx`](../../extensions/media-buddy/src/main.tsx) 沿组件树找到路由，在 [`components/layout/AppLayout.tsx`](../../extensions/media-buddy/src/components/layout/AppLayout.tsx) 查看导航约定 | 可从工作台进入并正确返回 |
| 胶囊 | 在隔离管理端新增同源扩展路径及实际 hash 路由，先草稿预览再发布 | H5 与 PC 都从真实入口发起授权，未授权用户不能读业务数据 |

**权限边界**　共享业务账号不能表达主站每个用户的业务侧权限。需求涉及按个人隐藏敏感业务数据时，要先设计服务端授权与身份映射。不要把胶囊白名单当成业务数据权限。浏览器直接带主站令牌访问外部业务服务也不是现有接入模式。

**测试设计**　模拟上游返回合法 JSON、HTTP 200 加失败业务码、无正文、超时、会话失效。检查哪个情况应该进入重新登录，哪个情况应该只给重试。避免把每个网络错误都表现为密码错误。

## 实验三　新增一个个人项目偏好

**场景**　项目成员可以给自己设置“稍后阅读”，不改变其他人的列表，也不改变项目归档状态。先复用第 2 章置顶链路完成设计，再写代码。

1. **语义**：甲在项目 A 开启；乙看不到甲的偏好。甲重复开启仍只有一条有效关系。甲退出项目后重新请求必须被拒绝。产品要明确重新加入后是否恢复偏好。
2. **数据**：对照 [`infra/db/migrations/047_project_archive.sql`](../../src/octop/infra/db/migrations/047_project_archive.sql) 和 [`infra/db/repos/projects.py:90`](../../src/octop/infra/db/repos/projects.py#L90)，设计业务项目 ID 与整数用户 ID 的唯一关系。同步考虑删除、移除成员、批量列表查询和双数据库方言。
3. **服务**：在领域方法中先查当前项目可访问性。用户 ID 从认证主体取得，禁止由请求体指定。用事务处理多条关联写入。个人偏好是否允许在归档项目修改须单独定义。
4. **路由**：参照 [`api/routers/projects.py:64`](../../src/octop/api/routers/projects.py#L64) 定义布尔 DTO 与幂等 PUT。只做参数校验、依赖注入和响应映射。若成功返回 204，则前端使用 `request<void>`。
5. **UI**：先在 [`api/modules/projects.ts`](../../dashboard/src/api/modules/projects.ts) 定义接口，再连接 [`pages/Projects/index.tsx`](../../dashboard/src/pages/Projects/index.tsx)。更新失败时回退临时状态，刷新后应恢复服务端结果。新增文字同步 [`locales/zh.json`](../../dashboard/src/locales/zh.json)、[`locales/en.json`](../../dashboard/src/locales/en.json)。
6. **测试**：新建两个用户、两个项目，覆盖同一用户多项目、不同用户同一项目、重复请求、成员撤权、重启后持久化。验证列表没有退化成每行额外一次查询。

若增加错误码，先读 [`infra/errors.py`](../../src/octop/infra/errors.py) 与 [`api/app.py:189`](../../src/octop/api/app.py#L189)，补齐 [`i18n/zh.json`](../../src/octop/i18n/zh.json)、[`i18n/en.json`](../../src/octop/i18n/en.json) 和 Dashboard 对应的 `apiErrors` 键。运行 `uv run pytest tests/unit/i18n -q`。不要让数据库异常原文、工作区绝对路径和上游堆栈进入用户提示。

## 交付检查

| 检查 | 通过条件 |
|---|---|
| 需求 | 能说清触发人、受影响用户、归属、失效和回退方式 |
| 授权 | 服务端检查主体、作用域和资源，负面测试覆盖越权 |
| 并发 | 重复提交、旧版本、连接中断不会静默覆盖用户成果 |
| 数据 | 新建库、旧库、重复启动，按实际支持方言验证 |
| 界面 | 加载、空数据、错误、重试、返回、多语言和窄屏 |
| 日志 | 记录关联标识与阶段，不记录密码、令牌、完整请求正文 |
| 回归 | 针对性测试、类型检查、对应前端构建、仓库质量门禁 |
| 发布 | 明确要更新哪个镜像、配置、静态资源以及数据库，写清已验证范围 |

**提交前**　先查看 [`Makefile`](../../Makefile) 和 [`.githooks/pre-commit`](../../.githooks/pre-commit)。`make all` 包含会写文件的格式化步骤，应在工作树可控时运行。不要把本地未跑的数据库方言、真机或生产请求记成“通过”。

---

[总目录](README.md) · [上一章](09-agent.md) · [下一章](11-operations.md)
