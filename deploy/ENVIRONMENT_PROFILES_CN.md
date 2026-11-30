# 分环境配置模板

根目录 `.env.example` 是完整变量目录。与它同级的四个 `*.example` 文件只保留常用运行配置，分别用于本地开发、共享测试、预发和生产：

| 文件 | 数据库 | 第一现场环境 | 用途 |
| --- | --- | --- | --- |
| `.env-local.example` | SQLite | `test` | 本机开发 |
| `.env-testing.example` | 独立 PostgreSQL | `prod` | 集成测试环境（按现有部署配置） |
| `.env-staging.example` | 独立 PostgreSQL | `test` | 预发环境 |
| `.env-prod.example` | PostgreSQL | `prod` | 正式环境 |

这些文件不会被 Octop 自动选择。显式复制或注入目标环境，能避免本地命令误连生产数据库。四个模板还使用不同的 `OCTOP_DATA`，避免 Compose 环境之间共用本地状态。不要把填有真实密码或 API Key 的副本提交到 Git。

## Docker Compose

复制模板到 Compose 自动读取且已被 Git 忽略的位置，然后填写本环境的密码和地址：

```powershell
Copy-Item .env-local.example .env-local
docker compose --env-file .env-local -f deploy/docker/docker-compose.yml up -d
```

切换环境时显式改用对应文件，例如测试环境传 `--env-file .env-testing`，并重新创建容器。Compose 只会向容器传递 `docker-compose.yml` 的 `environment` 中列出的变量。

## 宿主机运行

将需要的键写入 `$OCTOP_HOME/env`；默认位置为 `~/.octop/env`。也可以在启动 Octop 前把同名变量注入进程环境。修改后重启服务。

## Kubernetes / Helm

Kubernetes 不读取这些 `.env` 文件。生产模板与 Helm 的对应关系如下：

- `OCTOP_ADMIN_USERNAME`、`OCTOP_DEFAULT_PASSWORD`：Secret `octop-admin` 的 `username`、`password`。
- `OCTOP_DATABASE_NAME`、`OCTOP_DATABASE_USER`、`OCTOP_DATABASE_PASSWORD`：Secret `octop-pg` 的 `database`、`user`、`password`。
- `OCTOP_DATABASE_HOST`、`OCTOP_DATABASE_PORT`：Helm values 的 `database.host`、`database.port`。使用外部新库时同时设置 `postgresql.enabled=false`。
- `OCTOP_DEFAULT_TIMEZONE`、`OCTOP_CORS_ORIGINS`：Helm values 的 `config.timezone`、`config.corsOrigins`。
- `OCTOP_DYXZ_*`：作为 Octop Deployment 的运行时环境变量注入；所有副本必须一致。修改后执行滚动重启。

正式数据库需要预先支持 `pgvector`。Octop 第一次连接新库时会执行结构迁移。管理员密码至少 8 位，同时包含字母和数字，并且不能是常见弱密码；它只在全新数据库第一次初始化时创建管理员，之后修改环境变量不会重置已存在的管理员密码。

## 测试说明

`.env-testing.example` 表示一套可部署的测试实例，不会被 `uv run pytest` 自动加载。`tests/live` 仍读取仓库根目录、已被 Git 忽略的 `.env`，避免测试凭证与服务部署配置混在一起。
