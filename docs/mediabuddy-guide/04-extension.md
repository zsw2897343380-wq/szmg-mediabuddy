# 04　从热点助手胶囊到独立业务系统

**学习目标**　能解释为什么“主站已登录、业务页却要登录”，并划清同一域名下的两个前端应用。

## 1. 先认准入口

- 聊天首页里的业务胶囊由 [`components/StarterCapsuleTrigger.tsx`](../../dashboard/src/components/StarterCapsuleTrigger.tsx) 处理。测试时按当前发布配置找「热点助手」，分类名称可以调整。
- 「全部功能」可能打开配置的内嵌网页。若地址仍在 `/embed/dyxz/client-pages/…`，先查看配置和内嵌目标。不要拿这个入口验证扩展胶囊。参见 [客户端菜单](../client-menu-customization.md)。
- 内置扩展入口形如 `/extensions/media-buddy/?chat=embedded#/hotspot`。路径定位静态应用，查询参数标识返回场景，井号后内容交给前端路由。服务器不会收到 `#/hotspot`。切换到 `#/news` 可在同一应用中完成。

## 2. 正常路径的九个观察点

```mermaid
sequenceDiagram
  participant D as Dashboard
  participant O as Octop
  participant E as 业务扩展页面
  participant B as 智慧制作平台
  D->>O: POST /api/media-buddy/session-grant
  O-->>D: 一次性凭证
  D->>E: 同标签页导航
  E->>O: GET /extensions/media-buddy/login-policy
  O-->>E: require_login
  E->>O: POST /extensions/media-buddy/session
  O->>B: POST /auth/login
  B-->>O: 业务登录结果
  O-->>E: 业务会话
  E->>O: GET /extensions/media-buddy/gateway/app/hotspot-assistant/categories
  O->>B: GET /app/hotspot-assistant/categories
  B-->>O: 行业和垂类
  O-->>E: 业务 JSON
```

1. [`components/StarterCapsuleTrigger.tsx:36`](../../dashboard/src/components/StarterCapsuleTrigger.tsx#L36) 解析目标 URL，对比当前 origin 和扩展路径。不同域名、不同协议、不同端口都可能让它成为普通链接。先看实际 href。
2. [`api/modules/mediaReferences.ts:30`](../../dashboard/src/api/modules/mediaReferences.ts#L30) 清理旧的一次性凭证，有主站登录态才申请新凭证。失败时链接仍可能打开，打开页面不代表已授权。
3. [`extensions/media_buddy/session.py:105`](../../src/octop/extensions/media_buddy/session.py#L105) 要求 `current_user`，共享业务配置不可用时可以返回空 grant。检查返回的“是否存在”，不要复制值。
4. 凭证只在原标签页的会话存储中短暂交接。扩展在 [`features/auth/api/auth.api.ts:80`](../../extensions/media-buddy/src/features/auth/api/auth.api.ts#L80) 清理旧业务登录态，获取策略，读取后移除凭证。隐藏的过期会话不会自动继承给下一位用户。
5. `require_login=true` 会要求手动登录。为 false 时仍要满足授权条件。顶层管理端的特定入口允许从主站登录态补申请，`chat=embedded` 和选择器场景有限制。直接刷新 H5 业务页可能没有新凭证，复测要返回胶囊重进。
6. [`extensions/media_buddy/origin.py:8`](../../src/octop/extensions/media_buddy/origin.py#L8) 校验页面来源。[`extensions/media_buddy/session.py:129`](../../src/octop/extensions/media_buddy/session.py#L129) 消费一次性 grant，再检查业务配置。注意 `pop` 的语义，即使上游登录失败，已消费的凭证也不能再用。
7. [`extensions/media_buddy/session.py:32`](../../src/octop/extensions/media_buddy/session.py#L32) 按业务协议提交登录，检查 HTTP、业务码和返回字段。该阶段失败与 Octop 的第一现场身份验证是不同故障。
8. [`services/auth/session.ts:11`](../../extensions/media-buddy/src/services/auth/session.ts#L11) 切换到内存会话，[`services/http/client.ts:29`](../../extensions/media-buddy/src/services/http/client.ts#L29) 统一设置请求头、处理业务会话失效。只记录是否有会话和状态码。
9. [`extensions/media_buddy/gateway.py:48`](../../src/octop/extensions/media_buddy/gateway.py#L48) 根据 GET 或 POST 匹配允许的路径，选择性转发请求头和请求参数。[`features/hotspot/api/hotspot.api.ts`](../../extensions/media-buddy/src/features/hotspot/api/hotspot.api.ts) 定义分类、滚动热点、搜索、预测、详情和趋势接口。[`features/hotspot/pages/HotspotPage.tsx`](../../extensions/media-buddy/src/features/hotspot/pages/HotspotPage.tsx) 负责展示。

## 3. 不同层的凭证为什么不能混用

| 名称 | 谁签发、谁使用 | 生命周期与调试 |
|---|---|---|
| 第一现场会员身份 | 客户端提供，Octop 服务端验证 | 用户切换或恢复前台时重查 |
| Octop 登录态 | 主站接口、聊天使用 | H5 与管理端的来源分开看 |
| 一次性 grant | Octop 发给扩展入口 | 当前实现 60 秒、单次消费、进程内 |
| 业务登录态 | 智慧制作平台授权 | 热点、资讯等业务调用使用 |

**集群陷阱**　grant 当前保存在 `app.state.media_grants`。请求分配到不同 worker 或 Pod 时，第一次申请的凭证可能无法在另一个进程找到。即使是同一 Pod，也要考虑多个 worker。遇到偶发 404，比较申请和兑换的实例、进程、间隔及来源校验。不要把所有登录失败都归为密码错误。

## 4. 热点数据加载练习

打开 [`features/hotspot/hooks/useHotspotList.ts`](../../extensions/media-buddy/src/features/hotspot/hooks/useHotspotList.ts) 和 [`features/hotspot/model/hotspot.utils.ts:12`](../../extensions/media-buddy/src/features/hotspot/model/hotspot.utils.ts#L12)。预测和搜索走两个方法，参数也不同。切换模式并记录关键字、预测类型、时间窗与分页。再看 [`services/http/query.ts`](../../extensions/media-buddy/src/services/http/query.ts) 怎样跳过空值，避免把“没有筛选”变成字符串 `undefined`。

记录一次成功样本的字段形状。分类看 `data.industries` 和 `data.verticals`，滚动热点看 `data.items`，搜索和预测看 `data.list`、`data.total`。热榜内容和数量会变化，测试不要依赖某条真实标题。

**自测**　热点助手可用而资讯汇聚列表空白，是否应先重置密码？先比较业务响应。共享登录成功后各功能仍有独立的路由、接口契约和查询参数。下一章重现这个差异。

---

[总目录](README.md) · [上一章](03-h5.md) · [下一章](05-news.md)
