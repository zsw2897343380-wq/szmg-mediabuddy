# 01　从命令行到能访问的网页

**学习目标**　不靠猜测，找出进程入口、服务对象、配置来源和静态资源目录。先读函数的输入、输出和关键调用，再按需要进入实现。

## 1. 先分清源码、构建产物和运行数据

| 内容 | 编辑入口 | 何时生效 |
|---|---|---|
| Python 后端 | [`launch.py`](../../src/octop/launch.py)、[`infra/server.py`](../../src/octop/infra/server.py) 等 | 运行环境载入新代码后，通常需重启 |
| 主站 PC 和 H5 | [`App.tsx`](../../dashboard/src/App.tsx)，脚本见 [`dashboard/package.json`](../../dashboard/package.json) | 开发用 Vite，随服务交付时构建到 `src/octop/dashboard/` |
| 业务扩展 | [`main.tsx`](../../extensions/media-buddy/src/main.tsx)、[`extensions/media-buddy/vite.config.ts`](../../extensions/media-buddy/vite.config.ts) | 独立构建到 `src/octop/extensions/media_buddy/static/` |
| 配置、数据库与工作区 | [`infra/utils/paths.py:18`](../../src/octop/infra/utils/paths.py#L18)、[`config.py:147`](../../src/octop/config.py#L147) | 取决于启动加载、数据库读取或请求时读取 |

举例：改了资讯日期但只重新构建 Dashboard，业务页仍运行旧代码。反过来，改了后端网关校验，刷新浏览器无法让 Python 进程换代码。不要在两份构建产物里直接修复问题。

## 2. 跟着一次启动读代码

```mermaid
sequenceDiagram
  participant CLI as Click 命令
  participant L as launch.py
  participant S as OctopServer
  participant A as FastAPI
  participant U as Uvicorn
  CLI->>L: run_foreground_blocking
  L->>S: await srv.start()
  S-->>L: 服务就绪
  L->>A: build_app(srv)
  L->>U: 启动监听
  U-->>L: 退出
  L->>S: await srv.stop()
```

1. 在 [`pyproject.toml:116`](../../pyproject.toml#L116) 找 Python 命令入口。依赖版本约束在同一文件，实际解析版本还要对照 [`uv.lock`](../../uv.lock)。
2. [`cli/main.py`](../../src/octop/cli/main.py) 是命令树，[`cli/commands/run.py:20`](../../src/octop/cli/commands/run.py#L20) 把参数交给启动层。若只想理解 Web 服务，可以跳过其他 CLI 命令。
3. [`launch.py:150`](../../src/octop/launch.py#L150) 同时认识领域服务和 HTTP 应用，是组装入口。找 `await srv.start()`、`build_app(srv)`、`await srv.stop()` 三个位置，分别标记启动失败、路由注册失败、退出卡住的排错边界。
4. 在 [`infra/server.py:404`](../../src/octop/infra/server.py#L404) 先读根目录准备、`apply_env_file`、日志和配置载入，然后搜索 `self.services`、`agent_manager`。注意首次启动与已有数据库的分支。对象已创建不意味着内部服务全都可用。
5. [`api/app.py:213`](../../src/octop/api/app.py#L213) 负责 FastAPI、错误处理、中间件与路由挂载。对照 [`api/app.py:478`](../../src/octop/api/app.py#L478) 和 [`extensions/media_buddy/__init__.py:17`](../../src/octop/extensions/media_buddy/__init__.py#L17)。扩展检查静态目录里有没有 `index.html`，缺少它时业务路由也可能没有注册。
6. [`infra/db/services.py:62`](../../src/octop/infra/db/services.py#L62) 按连接池构建 Repository，[`infra/db/services.py:163`](../../src/octop/infra/db/services.py#L163) 提供给业务层。遇到 `services.library_repo`，用这个文件反查具体类。

**Java 类比**　把启动文件看作显式写出的应用组装过程。Spring 开发中常从容器注入的 Bean，在这里经常由普通 Python 对象和 FastAPI 依赖函数连接起来。找依赖时先追构造参数，再追 `Depends`。

## 3. 在独立环境学习

先阅读 [`README.md`](../../README.md) 的安装说明。Python 至少 3.12，扩展 Node 要求见 [`extensions/media-buddy/package.json`](../../extensions/media-buddy/package.json)。下列 PowerShell 命令适用于有依赖下载权限的新开发副本。已有可用依赖时跳过安装，`npm ci` 会重建该目录的依赖。

```powershell
git status --short
git rev-parse --short HEAD
uv --version
node --version
uv sync
npm --prefix dashboard ci
npm --prefix extensions/media-buddy ci
npm --prefix dashboard run build
npm --prefix extensions/media-buddy run build
```

为学习实例分配独立数据根和空闲端口。下面的 18766 是示例。先确认当前终端未继承指向共享 PostgreSQL、存储、消息渠道的配置。独立目录无法隔离显式指定的远程数据库。不要打印完整环境变量值。

```powershell
Get-ChildItem Env: | Where-Object Name -Like 'OCTOP_*' | Select-Object Name
$env:OCTOP_HOME = Join-Path $env:TEMP ("octop-study-" + [guid]::NewGuid())
uv run octop init
uv run octop run --host 127.0.0.1 --port 18766
```

在第二个终端执行 `Invoke-RestMethod http://127.0.0.1:18766/api/health`。打开 [首页](http://127.0.0.1:18766/) 和 [接口文档](http://127.0.0.1:18766/api/docs)。只跑普通页面无需为学习开启共享访客。停止时在启动终端按 Ctrl+C，记录临时目录，后续用相同目录才能继续读到原来的数据。

## 4. 第一个断点实验

用 IDE 在与 `uv run` 一致的 Python 环境中调试。先在 `run_foreground` 内 `srv.start` 前后暂停，查看目录路径、数据库方言和服务是否存在，避开含凭据对象的完整展开。再在 `build_app` 注册扩展后观察路由路径。最后访问健康检查，确认服务已开始监听。

| 现象 | 第一处检查 | 下一步 |
|---|---|---|
| CLI 找不到命令 | 当前 Python 和项目脚本 | 检查是否在仓库根执行 `uv run` |
| 端口已占用 | 进程和端口 | 换学习端口，避免停止别人的服务 |
| API 可用但网页 404 | 两个构建输出与挂载条件 | 确认运行的是这个工作树或镜像 |
| 看到旧界面 | HTML 引用的资源名、缓存 | 对比部署版本，再检查浏览器缓存及 Service Worker |

**自测**　为什么 H5 首页正常而扩展 404？因为它们有独立的构建产物与挂载条件。为什么同一份代码换了数据目录就像新系统？因为默认运行数据与源文件分离。

---

[总目录](README.md) · [上一章](README.md) · [下一章](02-request.md)
