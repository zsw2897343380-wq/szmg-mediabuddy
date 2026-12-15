# 热点工坊（news-studio）

`news-studio` 是打包在 Octop 内的服务端扩展 + 同源前端子项目，用于联调：

- 资讯汇集
- 热点助手
- 粗剪（算法任务）
- 视频审核

前端构建产物由 Octop 同源托管，接口统一经 Octop 后端代理访问外部网关；外部登录的 RSA/AES 加密和 access token 保存在服务端，浏览器只携带 Octop JWT。

## 路径约定

所有项目内容通过路径区分：

| 路径 | 内容 |
|---|---|
| `/news-studio/` | 前端入口（自动跳转到 `/news-studio/news`） |
| `/news-studio/news` | 资讯汇集列表 |
| `/news-studio/news/{newsId}` | 资讯详情抽屉 |
| `/news-studio/hotspot` | 热点助手（搜索 / 预测 / 今日脉搏） |
| `/news-studio/hotspot/events/{eventId}` | 热点事件详情与趋势 |
| `/news-studio/rough-cut` | 粗剪任务中心 |
| `/news-studio/rough-cut/task/{taskId}` | 粗剪 / 打标任务详情 |
| `/news-studio/review` | 视频审核列表 |
| `/news-studio/review/{fileId}` | 视频审核详情、时间点评论与审批 |

后端代理统一挂在 `/api/news-studio/...`，需要携带 Octop JWT（由浏览器本地 `auth_token` 提供）：

| 代理前缀 | 外部网关前缀 |
|---|---|
| `/api/news-studio/news/...` | `/admin/ns/news/...` |
| `/api/news-studio/hotspot/...` | `/app/hotspot-assistant/...` |
| `/api/news-studio/rough-cut/...` | `/file/algo/...` |
| `/api/news-studio/review/...` | `/admin/video/review/...` |
| `/api/news-studio/session`、`/login`、`/logout` | 外部登录会话管理 |

## 配置

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `OCTOP_NEWS_STUDIO_BASE_URL` | `https://int-rag.sztv.com.cn/ns-api` | 外部网关前缀 |
| `OCTOP_NEWS_STUDIO_CLIENT_ID` | 文档联调客户端 ID | 请求头 `clientid` |
| `OCTOP_NEWS_STUDIO_PUBLIC_KEY` | 文档 RSA 公钥 | `api-decrypt.publicKey`，Base64 DER |
| `OCTOP_NEWS_STUDIO_USERNAME` | 空 | 服务端默认登录账号；同时配置密码时自动登录 |
| `OCTOP_NEWS_STUDIO_PASSWORD` | 空 | 服务端默认登录密码 |
| `OCTOP_NEWS_STUDIO_TIMEOUT` | `30` | 上游请求超时（秒） |

未配置默认账号时，首次访问会显示外部系统登录页，由用户输入账号密码；Octop 后端加密请求并缓存 token（进程内、按 Octop 用户隔离）。

## 构建前端

前端源码在 `extensions/news-studio/`，使用 Vite + React + TypeScript，构建输出到 `src/octop/extensions/news_studio/static/`：

```bash
cd extensions/news-studio
npm install
npm run build
```

本地开发可运行 `npm run dev`（默认代理 `/api` 到 `http://127.0.0.1:8088`）。

## 在 Octop 导航中添加入口

当前扩展只负责路径托管，不改内置导航。可在 **管理后台 → 客户端定制 → 导航菜单** 新增「网页菜单」：

- 地址：`https://<octop-host>/news-studio/`
- 打开方式：建议「新窗口打开」，也可以「内容区嵌入」

## 实现位置

| 文件 | 作用 |
|---|---|
| `src/octop/extensions/news_studio/extension.py` | `octop.extensions` 入口，挂载 API 与静态路由 |
| `src/octop/extensions/news_studio/client.py` | 上游登录、token 缓存与请求转发 |
| `src/octop/extensions/news_studio/crypto.py` | AES-ECB/PKCS7 + RSA 登录加密 |
| `src/octop/extensions/news_studio/router.py` | 代理接口与 `/news-studio/*` SPA fallback |
| `extensions/news-studio/` | 前端源码 |
| `tests/unit/extensions/test_news_studio.py` | 加密、代理、静态托管测试 |
