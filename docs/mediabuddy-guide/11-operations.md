# 11　部署、配置与真实故障排查

**学习目标**　能判断问题最早出现在哪一跳，并给同事一份可复查的证据。下面命令以当前代码为基线，不表示某个环境此刻已部署。

## 1. 本机、开发服务器、镜像、集群

| 场景 | 路径与端口 | 配置重点 |
|---|---|---|
| 本机已构建主站 | 例 `127.0.0.1:18765`，学习环境用 18766 | Python 挂载两套静态目录，端口由运行参数决定 |
| 扩展 Vite 开发服务器 | 默认 5190，见 [`extensions/media-buddy/vite.config.ts`](../../extensions/media-buddy/vite.config.ts) | 本地 `/ns-api` 前缀由 rewrite 移除；独立开发与内置自动登录条件不同 |
| 根目录 [`Dockerfile`](../../Dockerfile) | 默认 8080 | 看 EXPOSE、健康检查和入口脚本 |
| [`deploy/docker/Dockerfile`](../../deploy/docker/Dockerfile) 与 [`deploy/docker/docker-compose.yml`](../../deploy/docker/docker-compose.yml) | 默认 8088 | 看端口映射和实际 `OCTOP_PORT` |
| Kubernetes | Service 端口、targetPort、容器监听端口可以不同 | Service selector、就绪检查、反代路径、出口 DNS 和实际镜像版本 |

先从 [全新部署](../mediabuddy-fresh-deploy.md)、[旧版升级](../mediabuddy-legacy-upgrade.md)、[多实例说明](../cluster_CN.md) 选择适合现场的路径。不要仅凭目录名猜 CI 使用哪个 Dockerfile。检查流水线的构建上下文和实际镜像 digest。数据目录、数据库和工作区存储也要在升级前分别确认。

## 2. 配置的生效范围

| 变量 | 消费位置 | 调整时注意 |
|---|---|---|
| `OCTOP_HOME` | [`infra/utils/paths.py`](../../src/octop/infra/utils/paths.py) | 数据根目录。换目录可能读到另一个数据库或没有原来的配置 |
| `OCTOP_PUBLIC_BASE_URL` | [`extensions/media_buddy/origin.py`](../../src/octop/extensions/media_buddy/origin.py) 和 [`api/common/public_base.py`](../../src/octop/api/common/public_base.py) | 对外协议、域名和端口；不同于业务上游 |
| `OCTOP_DYXZ_ENABLED`、`OCTOP_DYXZ_ENV` | [`infra/auth/dyxz.py`](../../src/octop/infra/auth/dyxz.py) | 核对登录环境与会员验证。测试集群名称不决定身份提供方环境 |
| `OCTOP_DYXZ_GUEST_ENABLED` | `DyxzService.browser_guest` | 未开启时不发放共享访客身份 |
| `OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN` | [`extensions/media_buddy/session.py:91`](../../src/octop/extensions/media_buddy/session.py#L91) | 开启时不走业务自动登录 |
| `OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME`、`OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD` | [`extensions/media_buddy/session.py:77`](../../src/octop/extensions/media_buddy/session.py#L77) | 由受控服务端配置提供，密码用 Secret，检查配置是否存在即可 |
| `OCTOP_MEDIA_BUDDY_GATEWAY` | [`extensions/media_buddy/gateway.py:13`](../../src/octop/extensions/media_buddy/gateway.py#L13) | 自动登录和业务代理共用，未配置时取 HTTPS 默认值 |
| `VITE_API_BASE_URL` | [`config/env.ts`](../../extensions/media-buddy/src/config/env.ts) | 前端构建配置，设置后会改变扩展的请求和登录策略，勿放密钥 |

**配置覆盖问题**　[`infra/utils/env_file.py:136`](../../src/octop/infra/utils/env_file.py#L136) 会把文件里允许的键赋给进程环境，部分 shell 专属键跳过。独立执行 `python -c` 与已运行的服务可能读到不同值。排查时先确认镜像、进程启动时间、挂载路径及同名配置。不要把环境变量全集输出到日志。

## 3. 这三个地址各给谁用

```text
浏览器 → 对外站点 → /extensions/media-buddy/gateway/app/hotspot-assistant/categories
                              ↓ Python 选择上游
          HTTPS 网关或允许的集群 Service → /app/hotspot-assistant/categories
```

当前 [`extensions/media-buddy/README.md`](../../extensions/media-buddy/README.md) 对应的两种示例配置，二选一。

```dotenv
OCTOP_MEDIA_BUDDY_GATEWAY=https://teaistudioapi.sztv.com.cn
```

```dotenv
OCTOP_MEDIA_BUDDY_GATEWAY=http://smart-production-platform-boot.szmg-project
```

代码只为这一指定内网 HTTP 地址开例外。HTTP 本身不提供传输加密，使用前确认集群信任边界和传输保护。不要将主站自己的网址、浏览器返回地址、`/auth/login` 或完整分类路径写进网关变量。配置路径前缀时先核对上游部署。历史上新旧网关对 `/ns-api` 的要求不同，不能一律追加。

## 4. 用四步定位“为什么又让我登录”

**第一步，确认用户点击的入口。** 在 H5 首页通过业务胶囊进入，不用历史书签，不刷新目标页。确认路径、主机和 `chat=embedded`。在授权范围内查看 Network。不要复制登录请求体和业务凭证。

**第二步，找第一个失败点。**

| 观察 | 判断方向 |
|---|---|
| `/api/auth/dyxz/guest` 失败 | 先检查是否确实端外、功能开关、安装状态、专用用户有效性 |
| `/api/chat-starters/h5` 成功但入口缺失 | 发布态、模式、员工身份、名单匹配、账号切换 |
| `/api/media-buddy/session-grant` 返回 200 且 grant 为空 | 查看登录策略和业务账号配置。HTTP 成功与发放凭证分开记录 |
| `/extensions/media-buddy/session` 返回 404 | 源校验、凭证到期、不同进程、重复使用或缺少配置 |
| session 返回 502 | 登录请求异常、响应非预期、上游未发会话。不能只凭状态码认定密码错误 |
| gateway 返回 503 | 先查 `gateway_url` 的协议和格式，再辨别是否由上游或入口产生 |
| gateway 返回 502 | [`extensions/media_buddy/gateway.py:67`](../../src/octop/extensions/media_buddy/gateway.py#L67) 会将请求异常映射为 502。还需区分上游原样返回的状态 |
| HTTP 200、HTML | 可能请求到了主站页面兜底，核对目标服务和 Content-Type |
| HTTP 200、JSON 业务码失败 | 继续看业务码、参数及后端契约，如第 5 章 |

**第三步，在同一个已授权的测试容器内分层对照。** 以下示例使用根 Dockerfile 的端口约定。仅请求已知的只读分类接口，不涉及真实登录凭证。`gateway_url()` 是当前实现，早期版本的 `GATEWAY` 常量已被替换。脚本加载配置仅影响本次诊断进程。

```bash
python - <<'PY'
import os
import httpx
from octop.infra.utils.env_file import apply_env_file, env_file_path
from octop.infra.utils.paths import PathLayout
from octop.extensions.media_buddy.gateway import gateway_url

apply_env_file(env_file_path(PathLayout.from_env().root))
path = "/app/hotspot-assistant/categories"
port = os.getenv("OCTOP_PORT", "8080")
targets = {
    "upstream": gateway_url() + path,
    "local_proxy": f"http://127.0.0.1:{port}/extensions/media-buddy/gateway" + path,
}
for label, url in targets.items():
    try:
        r = httpx.get(url, timeout=20)
        print(label, r.status_code, r.headers.get("content-type"))
        body = r.json()
        if isinstance(body, dict):
            data = body.get("data")
            print("business code", body.get("code"))
            if isinstance(data, dict):
                print("industries", len(data.get("industries") or []))
    except (httpx.HTTPError, ValueError) as exc:
        print(label, type(exc).__name__, type(exc.__cause__).__name__)
PY
```

如使用带鉴权的其他接口，不要把密钥写进脚本。诊断进程不会经过已运行服务的所有初始化与中间件。两次结果不同先核对实际配置和时间，尤其注意间歇性故障。

**第四步，对照同一时刻的外部访问。** 记下时间、Pod、镜像、环境、方法、路径、HTTP 状态、业务码和去敏的异常类型。直连和本机代理都成功、对外失败时，再查负载分配、Ingress、路径前缀及其他副本。只有本机代理失败时，优先核对当前进程的实际配置和请求参数。某一次成功不能排除 DNS 抖动。

## 5. 真实案例复盘

一次排查中，容器内分类调用出现 `Name or service not known`。同一容器连续多次对比，解析成功时 HTTP 200，解析失败时 httpx 连接失败。Windows 的虚拟网卡使用不同解析链路，本机成功不足以判断 Pod 的 DNS。改用内部 Service 后仍需先确认目标返回 JSON 和正确字段。另一次把地址填成了主站 Service，虽然 HTTP 200，正文却是 HTML。

当怀疑 DNS 时，在获授权的目标 Pod 查看 `/etc/resolv.conf`，用 `getent hosts` 查询配置的实际主机名，重复小样本并关联同一时间段的请求结果。集群内短名、外部完整域名和本机代理可能有不同答案。不要把本机代理分配的虚拟 IP 写进生产部署。需要调整解析时交由负责该集群的运维核对。

## 6. 发布后验收顺序

1. 确认实际运行的镜像含变更。特别是 HTTP 地址白名单需要更新 Python 代码，旧镜像只改变量仍可能 503。
2. 验证健康检查、数据库水位、两套静态资源、H5 身份和发布配置。
3. 从胶囊点击热点助手，验证无额外登录页、真实分类和列表。返回再进入资讯汇聚，验证列表业务码与日期筛选。
4. 分别覆盖 PC、普通浏览器 H5、第一现场真机。只通过接口时记录“接口通过，界面未测”。真机需覆盖未登录、登录后返回、切换用户。
5. 多副本检查重复进入及会话亲和。后台任务的持久租约见 [`infra/db/lease.py`](../../src/octop/infra/db/lease.py)。这套租约不会自动共享业务 grant 或迁移现有 WebSocket 连接。
6. 记录测试数据清理范围、失败回退方案和未覆盖项。避免直接对生产数据做破坏性验证。

---

[总目录](README.md) · [上一章](10-labs.md) · [下一章](12-reference.md)
