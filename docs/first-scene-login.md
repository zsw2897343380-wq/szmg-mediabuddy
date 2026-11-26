# 第一现场 SDK 登录

Octop 登录页可提供第一现场扫码与短信验证码入口。后端验证 SDK 凭证后，以会员资料中的完整手机号查询本地用户名。

- 已有手机号账号：复用账号并绑定会员身份，保留密码、权限和注册来源。
- 新账号：以手机号为用户名，继承默认普通用户角色，写入 `registration_source = "dyxz"`。
- 每个新账号生成独立随机初始密码，使用 Argon2id 保存哈希；密码不会返回给浏览器。需要本地密码登录时，由管理员重置密码。
- 后续以第一现场稳定会员 ID 查找绑定。手机号改变不会自动把身份转移到另一个账号。
- 禁用用户、身份冲突与已启用的 MFA 继续生效。

## 部署配置

默认启用第一现场登录，并内置本地扫码、短信联调成功时使用的官方公开 SDK Lite 2.0.0 参数。可通过 Octop 进程环境覆盖：

| 环境变量 | 用途 |
| --- | --- |
| `OCTOP_DYXZ_ENABLED` | 默认 `true`；显式设为 `false` 可停用 |
| `OCTOP_DYXZ_HMAC_SECRET` | 生产会员接口 `yszmember` HMAC-SHA512 密钥 |
| `OCTOP_DYXZ_MEMBER_KEY` | 生产会员接口 `yszmember` 请求头的值 |
| `OCTOP_DYXZ_SM4_KEY` | 生产手机号 SM4 解密密钥，UTF-8 编码后 16 字节 |

三个参数未设置或为空时使用内置默认值；显式配置了无效长度的 SM4 密钥时入口不显示，凭证交换返回 `DYXZ_NOT_CONFIGURED`。运行时不记录参数或会员凭证。内置值仅标识 SDK 接入，登录仍须由会员接口验证 token 与 uid，并获取手机号。

### 容器和 GitLab 发布

这四项是**后端运行时环境变量**，不是 Vite 构建参数，也不是 `config.json` 字段。包含本次修改的新镜像默认即可显示入口，无需额外配置。已有环境若显式设置 `OCTOP_DYXZ_ENABLED=false`，仍会停用入口。

仓库 Docker Compose 模板已透传四个变量，开关默认 `true`。需要覆盖参数时，将值保存在部署机器的 `deploy/docker/.env`（不要提交）中：

```dotenv
OCTOP_DYXZ_ENABLED=true
OCTOP_DYXZ_HMAC_SECRET=<生产签名密钥>
OCTOP_DYXZ_MEMBER_KEY=<生产会员请求头值>
OCTOP_DYXZ_SM4_KEY=<UTF-8 编码后恰好 16 字节的密钥>
```

之后使用实际部署的 Compose 文件重建容器，例如 `docker compose -f deploy/docker/docker-compose.yml up -d --force-recreate`。单纯 `docker restart` 不会把新环境变量写入已有容器。

当前 `.gitlab-ci.yml` 执行 Runner 上的 `~/bin/deploy.sh`，脚本不在本仓库中。如果线上使用该脚本发布，需要在脚本使用的 Docker/Compose/Kubernetes 配置中注入上述变量。GitLab masked/protected 变量只有在部署脚本显式传入容器时才生效；Kubernetes 可通过 Secret 的 `envFrom` 或 `secretKeyRef` 注入。所有后端副本都需要一致配置。

也可以使用挂载数据目录中的 `$OCTOP_HOME/env`（默认 `~/.octop/env`），保存相同键值并重启服务。该文件包含密钥，应仅由部署管理员访问。

通过 `GET /api/auth/dyxz/status` 验证：`enabled=true` 才会显示登录入口；`enabled=false` 表示开关被显式关闭、覆盖的参数格式不符或系统尚未初始化；404 表示需要检查镜像版本和反向代理路由。检查配置时只检查是否存在和 SM4 字节长度，不输出密钥本身。

服务端固定调用 `https://memberrestysz.mp.sztv.com.cn/memberapi/api/users/profile`，使用 SDK Lite 2.0.0 的 HMAC 请求签名、`tenantId=ysz`、会员 `token` 和 `uid`。只接受 `code="0000"` 且会员 ID、uid、完整手机号有效的资料响应；不会在上游失败时回退到客户端用户资料。手机号支持明文、SM4 ECB/PKCS#7 十六进制或 Base64。

前端以实际发布的 Lite 2.0.0 SDK 导出为准：`LoginUtil` 没有文档中的 `loginPanel`。Octop 短信表单通过 `AuthUtil.getCaptchaRequired`、`fCCI`、`sendYSMS({ mobile, verifyCode, captchaKey })` 和 `loginYSMS({ mobile, code, bl: false })` 完成图形验证码、短信发送和登录；用户需自行确认协议并输入验证码。

扫码使用 `LoginUtil.scanLogin`、`scanCheckLogin`；`waiting` 为等待扫码，`scaned` 为已扫码等待手机确认，两者均继续轮询，仅返回会员凭证时才交换 Octop 会话。轮询由页面管理，在关闭、刷新、过期和卸载时停止；SDK 请求超过 15 秒仍未返回则提示重试。`dyxz` 是 Octop 本地注册来源，不能由浏览器指定。

## API

- `GET /api/auth/dyxz/status`：公开返回 `{ "enabled": true|false }`。
- `POST /api/auth/dyxz/exchange`：提交 `{ "token": "会员凭证", "uid": "SDK UserInfo.MemberUid（旧凭证回退 Eszid）" }`，不接收手机号或来源标记。返回标准 Octop 登录响应，或已有账号的 MFA 挑战。
- `GET /api/auth/me`、管理员用户 API：包含 `registration_source`，SDK 新建账号为 `dyxz`，原有账号为原值。

## 上线前联调

SDK 文档和发布文件仅能确定调用契约。本地模拟测试不替代生产联调。配置由接口维护方确认的参数后，必须用真实扫码、短信登录分别验证有效凭证成功；失效凭证、错误 uid 和缺失手机号失败；并确认资料接口确实校验 token 与 uid 的归属关系。

参考：第一现场 SDK 文档 `https://www.sztv.com.cn/huodong/sj/yszsdk/index.html#/docs/Lite_v2.0.0.md`。
