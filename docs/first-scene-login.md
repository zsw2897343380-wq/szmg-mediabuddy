# 第一现场 SDK 登录

Octop 登录页可提供第一现场扫码与短信验证码入口。后端验证 SDK 凭证后，以会员资料中的完整手机号查询本地用户名。

- 已有手机号账号：复用账号并绑定会员身份，保留密码、权限和注册来源。
- 新账号：以手机号为用户名，继承默认普通用户角色，写入 `registration_source = "dyxz"`。
- 每个新账号生成独立随机初始密码，使用 Argon2id 保存哈希；密码不会返回给浏览器。需要本地密码登录时，由管理员重置密码。
- 后续以第一现场稳定会员 ID 查找绑定。手机号改变不会自动把身份转移到另一个账号。
- 禁用用户、身份冲突与已启用的 MFA 继续生效。

## 部署配置

默认启用第一现场登录并使用生产会员环境，内置官方公开 SDK Lite 2.0.0 的环境对应参数。可通过 Octop 进程环境覆盖：

| 环境变量 | 用途 |
| --- | --- |
| `OCTOP_DYXZ_ENV` | `prod`（默认，SDK `setEnv(1)`）或 `test`（SDK `setEnv(0)`），统一控制前后端会员环境 |
| `OCTOP_DYXZ_ENABLED` | 默认 `true`；显式设为 `false` 可停用 |
| `OCTOP_DYXZ_HMAC_SECRET` | 会员接口 `yszmember` HMAC-SHA512 密钥 |
| `OCTOP_DYXZ_MEMBER_KEY` | 会员接口 `yszmember` 请求头的值 |
| `OCTOP_DYXZ_SM4_KEY` | 当前环境手机号 SM4 解密密钥，UTF-8 编码后 16 字节 |

三个参数未设置或为空时使用当前环境内置默认值；测试与生产的手机号解密默认值不同，签名密钥与会员请求头遵循 SDK 的共用配置。覆盖值优先于环境默认值，切换环境时应移除旧环境的密钥覆盖，或更新为目标环境对应值。未知的 `OCTOP_DYXZ_ENV` 会禁用登录，不回退到生产。显式配置了无效长度的 SM4 密钥时入口不显示，凭证交换返回 `DYXZ_NOT_CONFIGURED`。运行时不记录参数或会员凭证。内置值仅标识 SDK 接入，登录仍须由会员接口验证 token 与 uid，并获取手机号。

### 容器和 GitLab 发布

这五项是**后端运行时环境变量**，不是 Vite 构建参数，也不是 `config.json` 字段。包含本次修改的新镜像默认即可显示入口，无需额外配置。已有环境若显式设置 `OCTOP_DYXZ_ENABLED=false`，仍会停用入口。

仓库 Docker Compose 模板已透传五个变量，开关默认 `true`。需要覆盖参数时，将值保存在部署机器的 `deploy/docker/.env`（不要提交）中：

```dotenv
OCTOP_DYXZ_ENABLED=true
OCTOP_DYXZ_ENV=prod
# 以下通常不需要设置；如覆盖，必须使用目标环境参数
OCTOP_DYXZ_HMAC_SECRET=
OCTOP_DYXZ_MEMBER_KEY=
OCTOP_DYXZ_SM4_KEY=
```

之后使用实际部署的 Compose 文件重建容器，例如 `docker compose -f deploy/docker/docker-compose.yml up -d --force-recreate`。单纯 `docker restart` 不会把新环境变量写入已有容器。

当前 `.gitlab-ci.yml` 执行 Runner 上的 `~/bin/deploy.sh`，脚本不在本仓库中。如果线上使用该脚本发布，需要在脚本使用的 Docker/Compose/Kubernetes 配置中注入上述变量。GitLab masked/protected 变量只有在部署脚本显式传入容器时才生效；Kubernetes 可通过 Secret 的 `envFrom` 或 `secretKeyRef` 注入。所有后端副本都需要一致配置。

### Kubernetes 环境切换

在 Octop 后端 Deployment 的容器 `env` 中设置（使用包含本次变更的镜像）：

```yaml
spec:
  template:
    spec:
      containers:
        - name: octop
          env:
            - name: OCTOP_DYXZ_ENABLED
              value: "true"
            - name: OCTOP_DYXZ_ENV
              value: "prod" # 联调测试环境可改为 "test"
```

应用 Deployment 后等待新 Pod 就绪。若通过 ConfigMap/Secret 的环境变量注入，修改配置后还需滚动重启 Pod；全部副本必须一致。刷新 H5/登录页后，前端从 `/api/auth/dyxz/status` 获取环境并在任何 SDK 登录调用之前执行 `setEnv`，无需重建前端。状态接口应返回 `environment=prod`（或显式配置的 `test`），H5 临时登录诊断版本 `2026-11-26.2` 中的 `member_environment` 应与之相同。

环境首次标记或发生切换时，仅清除 SDK 两项会员缓存，保留原生登录 token 和其他业务存储。客户端原生登录也必须属于对应会员环境；网页 `setEnv` 不会替手机客户端切换账号或原生认证环境。

测试会员身份使用独立的 `dyxz_test` 身份提供方保存数据库绑定，避免测试与生产相同会员 ID 被误识别为同一身份；生产 `dyxz` 绑定保持不变，用户注册来源仍为 `dyxz`。两种环境仍按已验证手机号匹配本地账号，因此切换 SDK 环境不会切换 Octop 数据库。

也可以使用挂载数据目录中的 `$OCTOP_HOME/env`（默认 `~/.octop/env`），保存相同键值并重启服务。该文件包含密钥，应仅由部署管理员访问。

现有启动逻辑中 `$OCTOP_HOME/env` 会覆盖同名进程环境变量。使用 Kubernetes 管理配置时，应移除该文件中的同名 `OCTOP_DYXZ_*` 设置，避免覆盖 Pod 注入值。

通过 `GET /api/auth/dyxz/status` 验证：`enabled=true` 才会显示登录入口；`enabled=false` 表示开关被显式关闭、覆盖的参数格式不符或系统尚未初始化；404 表示需要检查镜像版本和反向代理路由。检查配置时只检查是否存在和 SM4 字节长度，不输出密钥本身。

服务端按环境调用测试地址 `https://te3console.mp.sztv.com.cn/memberapi/api/users/profile` 或生产地址 `https://memberrestysz.mp.sztv.com.cn/memberapi/api/users/profile`。两者均按实际 SDK 2.0.0 的固定签名 host `memberrestysz.mp.sztv.com.cn` 生成 HMAC（签名 host 与测试请求域名不同，不要自行改为测试域名），使用 SDK Lite 2.0.0 的 HMAC 请求签名、`tenantId=ysz`、会员 `token` 和 `uid`。只接受 `code="0000"` 且会员 ID、uid、完整手机号有效的资料响应；不会在上游失败时回退到客户端用户资料。手机号支持明文、SM4 ECB/PKCS#7 十六进制或 Base64。

前端以实际发布的 Lite 2.0.0 SDK 导出为准：`LoginUtil` 没有文档中的 `loginPanel`。Octop 短信表单通过 `AuthUtil.getCaptchaRequired`、`fCCI`、`sendYSMS({ mobile, verifyCode, captchaKey })` 和 `loginYSMS({ mobile, code, bl: false })` 完成图形验证码、短信发送和登录；用户需自行确认协议并输入验证码。

扫码使用 `LoginUtil.scanLogin`、`scanCheckLogin`；`waiting` 为等待扫码，`scaned` 为已扫码等待手机确认，两者均继续轮询，仅返回会员凭证时才交换 Octop 会话。轮询由页面管理，在关闭、刷新、过期和卸载时停止；SDK 请求超过 15 秒仍未返回则提示重试。`dyxz` 是 Octop 本地注册来源，不能由浏览器指定。

## API

- `GET /api/auth/dyxz/status`：公开返回 `{ "enabled": true|false, "environment": "test"|"prod" }`。
- `POST /api/auth/dyxz/exchange`：提交 `{ "token": "会员凭证", "uid": "SDK UserInfo.MemberUid（旧凭证回退 Eszid）" }`，不接收手机号或来源标记。返回标准 Octop 登录响应，或已有账号的 MFA 挑战。
- `GET /api/auth/me`、管理员用户 API：包含 `registration_source`，SDK 新建账号为 `dyxz`，原有账号为原值。

## 上线前联调

### 客户端内嵌聊天（SDK 2.0.0）

- H5 入口为 `/embed/dyxz`（例如 `https://temediabuddy.sztv.com.cn/embed/dyxz`）。管理端继续使用 `/login` 和原有业务路由。反向代理需将 `/embed/dyxz` 及其所有子路径回退到 SPA 的 `index.html`，并继续代理 `/api` 和聊天 WebSocket。
- 两个入口有独立 React 外壳。H5 不加载管理端导航、登录守卫或管理端主题偏好；使用独立 CSS Modules，移动端布局参考 `MediaBuddy_mobile_v3(1).html`。
- 游客先浏览工作台、选择任务提示、编辑消息和选择本地附件。首页不会获取用户信息、创建助手或上传附件。首次发送或进入需要账号的功能时才加载固定版本 `ysz-sdk-utils/2.0.0/yszsdk.min.js`。
- H5 功能菜单复用管理端的菜单定义和权限校验，包括专家·技能·连接器、媒体助理、自动化、知识库，以及账号获准使用的设置和控制功能。游客菜单展示主要入口，登录后按 `/auth/me` 返回的实际权限显示；直接访问受限路径也会校验权限。H5 不额外授予任何权限。
- 业务页共用原有页面组件，使用 H5 独立外壳与路由 basename：例如 `/embed/dyxz/experts`、`/embed/dyxz/tasks`、`/embed/dyxz/knowledge-bases`。页面内部跳转保持 H5 前缀，登录过期时留在当前路径重新进行原生认证。切换功能不清空聊天首页的草稿。
- 使用真实导出的 `LoginUtil.checkSilent()` 判断端内环境（`env === "Y"`），随后调用 `LoginUtil.check({ bmsLogin: false })`。SDK 在已登录时返回会员身份，未登录时唤起客户端原生登录。2.0.0 不再接受 `showLogin` 参数，不直接调用未导出的 `loginPanel`。
- SDK 的会员缓存可能比原生登录凭证更早失效。仅当服务端凭证交换返回 `DYXZ_INVALID_CREDENTIALS` 时，H5 通过 SDK 清理 `SKSJ_AccessToken` 与 `SKSJ_YszUserInfo` 两项会员缓存，重新执行原生 `check` 和凭证交换一次；不清除原生 `getLoginToken`、管理端登录或其他存储。若刷新得到另一个账号，先清理旧账号线程。网络、配置和 MFA 错误不触发此重试；再次失败或用户取消时保留输入，不自动补发。
- 当前测试版 H5 底部有可折叠、可清空的“临时登录诊断”，最多保存 30 条内存记录，刷新页面清空。它展示后端指定的会员环境（`member_environment=test/prod`）以及 SDK 端内环境/登录布尔值、凭证字段存在性和类型、各阶段耗时、服务端固定失败类别与 HTTP 状态；不展示 token、uid 值、手机号、密钥或原始响应。该诊断面板用于真机验证，验证后应移除。
- 仍由 `/api/auth/dyxz/exchange` 服务端验签、查询会员资料和解密手机号；继续按手机号复用/注册账号，只有 SDK 新注册用户记录来源 `dyxz`。如已有账号要求 MFA，完成 MFA 后才发送。
- Octop JWT 仅保存在嵌入页面的内存中，不读取或覆盖管理端的 `auth_token`。每次发送重新检查端内身份，同账号且未过期时复用已验证会话；账号切换后清理旧会话视图，获取新账号自己的助手和线程。401 留在嵌入入口，保留输入供再次发送时认证。
- 登录成功后发送原始输入一次，复用现有线程 API、附件上传和流式聊天实现。历史任务、新建任务、回答模式和工具审批使用真实功能。首页分类和提示词是任务模板，不代表已安装同名技能；原型中未接入的语音不显示。
- 原生登录等待最多 120 秒，可取消本次发送；取消或超时不会自动补发消息。SDK 没有公开取消其内部轮询的方法，所以重试复用尚未结束的 SDK 请求，避免重复唤起原生登录。
- 普通浏览器可预览页面，但发送时提示在第一现场客户端内打开；不会借用浏览器管理员身份进行聊天。

真机验证需把同源 HTTPS 地址配置为客户端 WebView 入口。检查 Android/iOS 的已登录无感登录、未登录唤起/取消/完成登录、切换账号、软键盘和附件上传。iOS 端需要宿主按 SDK 约定提供 `getLoginToken` 数据，Android 端需要 `callNative` 桥；普通桌面浏览器的模拟测试不能证明原生桥已正确注入。实际对话还需要在 Octop 配置可用模型供应商。

SDK 文档和发布文件仅能确定调用契约。本地模拟测试不替代生产联调。配置由接口维护方确认的参数后，必须用真实扫码、短信登录分别验证有效凭证成功；失效凭证、错误 uid 和缺失手机号失败；并确认资料接口确实校验 token 与 uid 的归属关系。

参考：第一现场 SDK 文档 `https://www.sztv.com.cn/huodong/sj/yszsdk/index.html#/docs/Lite_v2.0.0.md`。
