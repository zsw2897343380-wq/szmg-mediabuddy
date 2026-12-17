# MediaBuddy 媒体扩展

四个移动页面复用 Hotspot-Workshop 的业务 API 和登录协议。页面源码位于本目录，构建产物由 Octop 在自己的域名下提供，也可以独立部署为静态网页。

## 本地运行

```powershell
npm --prefix extensions/media-buddy ci
npm --prefix extensions/media-buddy run dev
```

开发服务默认使用 5190 端口，并将 `/ns-api` 转发给原业务网关。构建并通过 Octop 提供页面时，运行 `npm --prefix extensions/media-buddy run build`，然后启动 Octop。Docker 镜像和 `make build-wheel` 会构建并打包该扩展。

Octop 内的扩展默认通过同源路由转发到 Hotspot-Workshop 使用的业务网关。独立部署时可用 `VITE_API_BASE_URL` 指定 API 地址，该地址须允许 H5 的来源或由部署网关提供同源转发。Octop 的身份令牌不会发送给业务接口。

默认业务账号为 `ceshi`。可在 Octop 服务端设置 `OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME` 和 `OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD` 覆盖默认凭据。密码未设置或为空时，仅 `ceshi` 会使用服务端数据目录下的 `media-buddy-ceshi.secret`。文件内容为单行 UTF-8 密码，仅服务账号可读。新环境需安全挂载该文件或显式配置密码，仓库和镜像不包含真实密码。显式密码错误时不会改用默认密码。请使用专用低权限业务账号。所有已登录的 Octop 用户都能通过胶囊以该共享账号访问业务数据和执行操作。密码仅保存在服务端。使用仓库的 Docker Compose 部署时，在 Compose 环境文件中设置这三个变量后重新创建容器，或在挂载的 Octop 数据目录的 `env` 文件中设置并重启。

### 登录开关

在 Octop 服务端环境或本机 Octop 的 `env` 文件中设置 `OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN=true` 后重启服务。四个胶囊重新打开时都会进入登录页，手动登录仅在当前页面有效，页面内切换功能和查看详情无需重复登录。此时服务端停止发放演示令牌。已由上游签发的令牌仍按上游规则过期。

默认值为 `false`，允许自动登录内置扩展。主站登录方式保持不变。

- 本机回环访问可直接打开扩展。测试域名或局域网访问时，先登录 Octop，再正常点击同源胶囊。页面在当前标签页打开，PC 入口返回 PC 聊天，嵌入式入口返回 H5 聊天。
- 远程访问通过 `POST /api/media-buddy/session-grant` 领取 60 秒内有效的一次性凭证，再经 `POST /extensions/media-buddy/session` 登录。多进程部署需让两个请求到达同一进程。反向代理需保留浏览器的 Origin，覆盖客户端传入的 `X-Forwarded-Host` 和 `X-Forwarded-Proto`，并传递真实外部域名与协议。多层代理无法还原外部地址时，设置 `OCTOP_PUBLIC_BASE_URL=https://media.example.com`（替换为实际访问地址，含非默认端口），重启后生效。
- 远程直接打开链接、未登录 Octop、未配置业务账号、凭证失效或业务登录失败时，若没有可用会话，页面会提示手动登录。

## 配置聊天胶囊

在 Octop「管理 → 客户端配置 → 胶囊与场景配置」中，为所需工作模式新增 H5 胶囊。在下表路径前加上 Octop 的完整访问域名，将完整链接填入「H5 链接」，保存并发布。路径里的 `#` 属于链接的一部分。

| 胶囊     | Octop 内的 H5 路径                  |
| -------- | ----------------------------------- |
| 热点助手 | `/extensions/media-buddy/#/hotspot` |
| 资讯汇聚 | `/extensions/media-buddy/#/news`    |
| AI 配音  | `/extensions/media-buddy/#/studio`  |
| 视频审核 | `/extensions/media-buddy/#/review`  |

## 从热点和资讯转入聊天

从详情页转入后，聊天输入区展示引用卡片。展开卡片可核对本次实际带入的指标、趋势、关联报道或资讯正文。修改分析要求并发送后，快照会随消息保留在聊天记录里。只有发送该引用的这一轮默认禁用工具，勾选“允许联网补充或核实”后恢复普通对话的工具权限。该限制适用于 Octop 原生助手，托管及桥接助手不支持受限分析。

转入依赖同源 Octop 服务及当前标签页的会话存储。单份请求上限为 128 KiB。待领取的资料在服务进程中暂存 10 分钟，首次读取后绑定当前 Octop 账号。服务重启、超时或更换标签页后需要从详情页重新转入。多进程部署时，暂存和领取请求需路由到同一进程。
