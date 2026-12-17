# MediaBuddy 媒体扩展

四个移动页面复用 Hotspot-Workshop 的业务 API 和登录协议。页面源码位于本目录，构建产物由 Octop 在自己的域名下提供，也可以独立部署为静态网页。

## 本地运行

```powershell
npm --prefix extensions/media-buddy ci
npm --prefix extensions/media-buddy run dev
```

开发服务默认使用 5190 端口，并将 `/ns-api` 转发给原业务网关。构建并通过 Octop 提供页面时，运行 `npm --prefix extensions/media-buddy run build`，然后启动 Octop。Docker 镜像和 `make build-wheel` 会构建并打包该扩展。

Octop 内的扩展默认通过同源路由转发到 Hotspot-Workshop 使用的业务网关。独立部署时可用 `VITE_API_BASE_URL` 指定 API 地址，该地址须允许 H5 的来源或由部署网关提供同源转发。Octop 的身份令牌不会发送给业务接口。

本地演示可设置 `OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME` 和 `OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD`。仅从本机回环地址打开扩展时使用演示账号，凭据留在 Octop 服务端。未配置或自动登录失败时会显示登录表单。

### 登录开关

在 Octop 服务端环境或本机 Octop 的 `env` 文件中设置 `OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN=true` 后重启服务。四个胶囊重新打开时都会进入登录页，手动登录仅在当前页面有效，页面内切换功能和查看详情无需重复登录。此时服务端停止发放演示令牌。已由上游签发的令牌仍按上游规则过期。

默认值为 `false`，保留本机自动登录行为。未配置演示凭据或非本机访问时仍需手动登录。该配置只控制 Octop 内置扩展，不改变 Octop 主站的登录方式。

## 配置聊天胶囊

在 Octop「管理 → 客户端配置 → 胶囊与场景配置」中，为所需工作模式新增 H5 胶囊。在下表路径前加上 Octop 的完整访问域名，将完整链接填入「H5 链接」，保存并发布。路径里的 `#` 属于链接的一部分。

| 胶囊     | Octop 内的 H5 路径                  |
| -------- | ----------------------------------- |
| 热点助手 | `/extensions/media-buddy/#/hotspot` |
| 资讯汇聚 | `/extensions/media-buddy/#/news`    |
| AI 配音  | `/extensions/media-buddy/#/studio`  |
| 视频审核 | `/extensions/media-buddy/#/review`  |
