# 02　用项目置顶读懂一次完整的请求

**学习目标**　理解前端请求封装、路由前缀、身份、资源可见性和 SQL。这个例子不需要大模型，结果也容易撤销。

## 1. 从可观察行为开始

在隔离实例创建一个练习项目。用能访问同一项目的甲乙两个账号分别打开项目列表。甲置顶，再刷新两边。预期甲的个人置顶状态改变，乙的不会跟着变。取消置顶恢复现场。

浏览器 Network 里筛选 `/pin`，只记录方法、路径、请求体、状态和耗时。不要分享 Authorization、Cookie、完整 HAR 或带签名的链接。预期请求形态如下。

```http
PUT /api/projects/{project_id}/pin
Content-Type: application/json

{"pinned": true}
```

成功状态是 `204 No Content`。前端不应再把空响应当作 JSON 解析。

## 2. 路径是怎样拼出来的

| 步骤 | 打开的代码 | 需要验证 |
|---|---|---|
| 触发 | [`api/modules/projects.ts:63`](../../dashboard/src/api/modules/projects.ts#L63) | 路径 ID 编码、方法 PUT、`pinned` 布尔值 |
| 网络 | [`api/request.ts:484`](../../dashboard/src/api/request.ts#L484) | URL、身份、错误分支及 [`api/request.ts:531`](../../dashboard/src/api/request.ts#L531) |
| 应用 | [`api/app.py:386`](../../src/octop/api/app.py#L386) | 注册的 `/api` 前缀 |
| 路由组 | [`api/routers/projects.py:42`](../../src/octop/api/routers/projects.py#L42) | `/projects/{project_id}` 前缀 |
| 端点 | [`api/routers/projects.py:64`](../../src/octop/api/routers/projects.py#L64) | 请求模型、`Depends`、返回状态 |
| 服务 | [`infra/projects.py:212`](../../src/octop/infra/projects.py#L212) | 根据项目和调用者确认可见性 |
| 持久化 | [`infra/db/repos/projects.py:90`](../../src/octop/infra/db/repos/projects.py#L90) | `project_pins` 按项目和用户写入或删除 |

在端点里停下来读这一行。

```python
await asyncio.to_thread(_service(server).pin, project_id, user, body.pinned)
```

`server` 提供已初始化服务，`_service` 构造当前业务对象，`user` 来自已验证身份，`body` 来自请求体。`to_thread` 让同步调用离开事件循环。它本身不提供数据库事务、并发锁或权限保证。要判断两次写入是否原子，继续进入 Repository 看连接和事务范围。

## 3. 认证、功能权限、资源授权

按顺序读 [`api/deps.py:122`](../../src/octop/api/deps.py#L122)、[`api/deps.py:271`](../../src/octop/api/deps.py#L271)、[`api/deps.py:281`](../../src/octop/api/deps.py#L281)、[`api/deps.py:310`](../../src/octop/api/deps.py#L310)。它们回答四个不同问题。

1. 路径和 HTTP 方法是否属于特定的免登录入口？例如登录请求必须能在没有现有登录态时发起。
2. 请求代表谁？凭证是否合法、用户是否仍有效？查看 [`api/deps.py:174`](../../src/octop/api/deps.py#L174)。
3. 操作是否有额外的功能权限要求？按端点实际依赖判断。不要假设所有端点都使用相同装饰器。
4. 该用户能访问这个具体项目吗？继续追 [`infra/projects.py:199`](../../src/octop/infra/projects.py#L199)。只隐藏前端按钮，无法替代这一步。

**Java 类比**　Pydantic 请求模型近似带校验的 DTO，Router 近似 Controller，`current_user` 提供当前主体，领域服务处理业务约束。Repository 只处理数据访问。注意授权有时也在写入 SQL 中复查，以防读写之间权限变化。

## 4. Debug 时如何定位

```powershell
rg -n 'pin_project|project_pins|class ProjectPin' src/octop
rg -n '/pin|\.pin\(' dashboard/src
rg -n 'pin|archive' tests/integration/test_project_archive.py
```

建议在同一轮操作记录以下 4 个值，验证是否贯穿链路。

| 值 | 来源 | 常见错误 |
|---|---|---|
| project_id | 页面选中的项目 | 误用内部数据库整数主键 |
| user.id | 后端当前主体 | 用项目创建者代替当前用户 |
| pinned | 布尔请求体 | 前端视图已翻转，发出的却是旧值 |
| HTTP 状态 | 真实响应 | 把 204 的空体当失败 |

**验收练习**　再点一次置顶，观察是否出现重复记录。对照 Repo 中冲突处理。让乙通过正常界面退出项目后重新进入旧页面，检查页面和后端如何处理已失效的访问。不要用生产项目做实验。

**扩展思考**　若要求“所有人都看到项目置顶”，原来的用户级关系不能直接表达全局优先级。先明确谁能设置、如何与个人排序共同生效、归档后如何排序，再决定数据结构。

---

[总目录](README.md) · [上一章](01-runtime.md) · [下一章](03-h5.md)
