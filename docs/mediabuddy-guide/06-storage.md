# 06　数据库、事务和升级脚本

**学习目标**　能回答“生产版本落后会不会跳脚本”“SQL 执行一半失败怎么办”“版本号和实际表结构冲突怎么看”。

## 1. 先画出数据所在位置

| 资源 | 入口 | 注意 |
|---|---|---|
| 用户、项目、会话元数据、权限、迁移水位 | [`infra/db/services.py`](../../src/octop/infra/db/services.py) | SQLite 或 PostgreSQL 的业务数据 |
| 资料版本与内容 | [`infra/db/repos/library.py:299`](../../src/octop/infra/db/repos/library.py#L299)、[`infra/library/blobs.py`](../../src/octop/infra/library/blobs.py) | 分清条目标识、版本记录、内容载荷 |
| Agent 工作区 | [`infra/agents/manager.py:4665`](../../src/octop/infra/agents/manager.py#L4665)、[工作区约定](../agent-backend-file-io.md) | 可能是远端后端，使用 Harness 工作区接口 |
| 历史和执行轨迹 | [`infra/history/projection.py`](../../src/octop/infra/history/projection.py)、[`infra/db/repos/trajectory_events.py`](../../src/octop/infra/db/repos/trajectory_events.py) | 展示消息、完整轨迹和运行状态不是同一层数据 |

**标识约定**　资源表常见整数 `id` 是物理主键，`agent_id`、`thread_id` 等字符串是业务公开标识。Repo 映射后对象的 `id` 可能对应字符串，`pk` 才是内部整数。用户表等有例外。写关联时必须先读具体 DDL，不能从变量名推断类型。资料条目、项目资产、版本号也不可混用。

## 2. 读一次迁移

在 [`infra/db/migrate.py:39`](../../src/octop/infra/db/migrate.py#L39) 看编号和方言选择，在 [`infra/db/migrate.py:65`](../../src/octop/infra/db/migrate.py#L65) 看当前水位，再进 [`infra/db/migrate.py:3236`](../../src/octop/infra/db/migrate.py#L3236)。按这个顺序记笔记。

```mermaid
flowchart TD
  A[确定数据库方言] --> B[发现对应编号文件]
  B --> C{编号大于当前水位}
  C -->|否| D[检查下一个编号]
  C -->|是| E{是否有兼容分支}
  E -->|有| F[专门的修复或迁移逻辑]
  E -->|无| G[按方言应用 SQL]
  F --> H[核对版本水位与实际结构]
  G --> H
  H --> D
```

例如数据库版本为 1，代码包含 2、3、4、5，正常情况依次应用四个版本。同一编号的 `.sql` 和 `.pg.sql` 属于不同方言，一次只采用适合当前数据库的逻辑。部分编号由兼容函数处理，不能把实现简单理解为拼接整个目录后一次执行。

## 3. 为什么不能承诺每个失败都整份回滚

- 普通 SQLite 业务写入可读 [`infra/db/pool.py:79`](../../src/octop/infra/db/pool.py#L79)。进入显式事务时先争取写锁，成功 COMMIT，抛异常 ROLLBACK。
- SQLite 迁移另有 [`infra/db/migrate.py:2810`](../../src/octop/infra/db/migrate.py#L2810)。有专用分支，也有通过 `db.connect()` 调用 `executescript` 的路径。要检查对应脚本本身是否显式开始事务以及何时更新水位。一般业务事务的回滚行为不能套到所有迁移上。
- PostgreSQL 常规脚本路径使用 `conn.transaction()`。部分前后置兼容操作在不同上下文中运行，判断原子性要看具体范围。
- 若第 3 版失败且水位仍为 2，下一次启动仍会尝试待执行的 3。已提交的语句可能留下部分表或索引。若水位已经前进，旧脚本通常不会重跑。不要为“重试”直接改生产水位。

## 4. 用一个真实版本做练习

当前基线最新一对为 [`infra/db/migrations/054_capsule_whitelists.sql`](../../src/octop/infra/db/migrations/054_capsule_whitelists.sql) 和 [`infra/db/migrations/054_capsule_whitelists.pg.sql`](../../src/octop/infra/db/migrations/054_capsule_whitelists.pg.sql)。先对比字段类型、唯一约束、删除策略、索引和版本更新语句。再对照 [`tests/unit/db/test_db_pool.py`](../../tests/unit/db/test_db_pool.py) 的版本断言。不要依赖旧说明文件里写死的数字。

在隔离 SQLite 数据库上，只读查看版本和相关表。把路径替换为学习实例实际数据库。以下命令会在文件不存在时停止，避免误建空库。

```powershell
$env:STUDY_DB = 'D:\study\octop.db'
@'
from pathlib import Path
import os, sqlite3
p = Path(os.environ["STUDY_DB"]).resolve(strict=True)
db = sqlite3.connect(p.as_uri() + "?mode=ro", uri=True)
try:
    print("schema", db.execute("SELECT version FROM _schema_version").fetchall())
    for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'capsule_%' ORDER BY name"):
        print(row[0])
    print("foreign key issue count", len(db.execute("PRAGMA foreign_key_check").fetchall()))
finally:
    db.close()
'@ | uv run python -
```

PostgreSQL 使用获授权的只读连接查询 `SELECT version FROM _schema_version`，并在 `information_schema.columns` 检查目标表。外键检查为空只说明对应完整性检查未报错，不证明业务回填和权限正确。

## 5. 二次开发时怎么增加一列

以“给练习资源增加可选备注”为例，先确定既有行默认值、读写客户端兼容性、是否需要检索索引。检查当前分支最新迁移是否已被实例执行。已经执行的编号只改原文件将被水位跳过。尚未发布且没有数据库使用的工作按仓库约定合并到当前未发布版本。

1. 同步准备两个方言，更新版本断言和与数据结构有关的测试。
2. 对旧库升级、从零建库、重复启动做三组测试。已有列或索引的历史库另测。
3. 给回填逻辑准备空记录、重复记录和部分完成的样本。观察中断后的重启行为。
4. 检查新版本写入后旧代码能否继续读取。发布前验证可用备份与恢复方式。回滚镜像不会自动撤销数据库结构变更。

```powershell
uv run pytest tests/unit/db/test_db_pool.py -q
uv run pytest tests/integration/test_capsule_lists.py -q
```

**答辩题**　连接池的锁能否替代数据库唯一约束？不能。进程内锁只协调本进程，其他副本可同时写入。唯一约束和事务是跨进程一致性的重要依据。

---

[总目录](README.md) · [上一章](05-news.md) · [下一章](07-projects.md)
