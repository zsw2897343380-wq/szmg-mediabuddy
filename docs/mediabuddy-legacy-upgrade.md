# MediaBuddy PostgreSQL / Kubernetes 迁移升级指南（历史备选，不用于本次上线）

> 2026-11-25 决定更新：用户选择全新开始，旧库自行导出保留。本次请使用 [全新部署指南](mediabuddy-fresh-deploy.md)，不执行本文的旧库转换、快照迁移或恢复步骤。以下内容仅保留为历史备选资料。

核对日期：2026-11-25。目标分支：`szmg-mediabuddy-workbuddy-new`；main 基线：`30f4aecd2e14e7eeee639b8c6c33c9f404463df8`；旧分支参考：`szmg-mediabuddy-workbuddy-bak`。

## 1. 结论与适用边界

采用 **main 原生 PostgreSQL 存储**。旧快照只经过一次性离线转换，不把旧版存储实现加入新服务运行时。不要直接将新镜像连接旧生产库，也不要降低 `_schema_version` 强行重放迁移。

顺序：原库核对 → 原生备份 → 恢复到独立新库 → 离线转换 → 隔离验收 → 维护窗口重新备份、恢复、转换 → 同时切换镜像与数据库 → 新 Pod 验收 → 开放业务。

本文命令供运维人员在有权限的管理机执行，使用 Bash 语法；Windows 可在 WSL/Linux 管理环境执行。所有 `<...>` 都必须替换，不是已发现的部署名称。本次没有执行生产写入、生产切换或镜像推送。

### 已确认的旧库情况

线上 PostgreSQL 为 18.6，数据库 `mediabuddy`，旧 schema 版本为 23。

| 对象 | 旧存储 | main 目标 | 本次预期 |
| --- | --- | --- | --- |
| 已发布专家 | `published_experts` + `published_expert_snapshots.archive` ZIP | 元数据保留；文件进入 `control_files`，namespace=`published_expert` | 42 个专家，126 个文件 |
| 技能包 | `skill_packages` + `skill_package_snapshots.archive` ZIP | 元数据保留；文件进入 `public.skill_package_files`，使用 harness 原生文件编码 | 保留 10 包、13 文件，其中 10 个 `SKILL.md` |
| 无快照技能包 | `YHV9HW`，名称“标题备选” | 用户已批准舍弃；只从目标副本移除及清理对应引用 | 0 条 |
| 另一个标题技能 | `YJE6BA`，名称 `mediabuddy-headline-options` | 保留，不受上项影响 | 1 条 |

以上是核对时点的结果。如果维护窗口前有业务增删，重新核对，不能为了凑数删除内容。42 份专家快照及 10 份技能快照已通过 SHA256 / ZIP CRC 检查；唯一已知无快照技能为 `YHV9HW`。

### 为什么不能直接启动新版

| 迁移编号 | 旧分支含义 | 当前 main 含义 |
| --- | --- | --- |
| 22 | 专家 ZIP 快照表 | 技能包 `shared` 列 |
| 23 | 技能 ZIP 快照表 | `user_group` / `user_group_member` / `resource_group_grant` |
| 24 | 无 | 用户组资料等，PG SQL 会修改 `user_group` |
| 25 | 无 | MFA、实体约束等 |

旧库已标记 23，但没有 main 23 的三张表。直接启动会跳过这些 DDL，后续迁移可能失败；即使表结构升级，旧 ZIP 也不会自动变成 main 的文件存储。

首次备份必须用 PostgreSQL 原生工具。不要用新版 `octop backup create` 打开旧库：它在备份前会运行迁移。`octop migrate` 是其他产品导入入口，也不是此次升级命令。

## 2. 上线前准备清单

- 数据库账号须有目标库的建表、修改表、读写权限。创建新库可由 DBA 完成，不给应用账号长期增加超级用户权限。
- 使用 PostgreSQL **18** 的 `pg_dump` / `pg_restore` / `psql` / `createdb`，先检查 `--version`。目标使用同一主版本 18，本次不是 PostgreSQL 大版本升级。
- 记录旧镜像不可变 digest、部署清单 / Helm values、namespace、容器名、副本数、HPA、GitOps 管理方式。
- 安全备份 Secret、`config.json`、应用加密密钥、JWT/连接器密钥及证书，不输出到公开日志或提交 Git。更换密钥可能导致旧凭据无法解密。
- 盘点 `OCTOP_HOME`、PVC、agent 工作区、上传附件、知识库、外部存储 / 对象存储 / 向量库。**专家技能进 PG 不代表所有数据都在 PG。** 使用已验证的存储快照/备份方案，保留同一时间点的回退副本。
- 核对 `pg_extension`，尤其知识检索扩展。`vector` 属于 DBA 准备项，不能假定应用会安装。恢复前处理缺失的扩展、角色、tablespace 或权限；遇错即停。
- 保留旧库与旧卷，禁止删除 PVC、执行 `down -v`，或让新旧服务共写同一工作区。
- 演练副本中的定时任务、IM、Webhook、连接器可能调用生产系统。用隔离网络/测试配置阻止外发，只放行目标 PG 和管理访问；不要直接联网启动生产配置副本。
- 当前线上核对连接未启用 TLS。生产优先配置证书与 `verify-full`。若临时只能 `prefer`，需批准其可能明文连接的风险并限受控管理网络，不把它当作 TLS 已验证。

## 3. 原生备份与恢复演练

目标库可在隔离服务器上，名称必须以 `mediabuddy_main_` 开头。脚本拒绝直接写入原名 `mediabuddy`。

```bash
set -euo pipefail
umask 077
export PGHOST='<源 PostgreSQL 主机>'
export PGPORT='5432'
export PGUSER='mediabuddy'
export PGSSLMODE='verify-full'  # 先配置可信证书；临时 prefer 需单独批准
SOURCE_DB='mediabuddy'
TARGET_HOST='<目标 PostgreSQL 主机>'
TARGET_PORT='5432'
TARGET_USER='mediabuddy'
TARGET_DB='mediabuddy_main_rehearsal'
BACKUP_DIR='<受限访问的已有备份目录>'
BACKUP_FILE="$BACKUP_DIR/mediabuddy-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --version
pg_restore --version
pg_dump --format=custom --file="$BACKUP_FILE" --dbname="$SOURCE_DB" -W
test -s "$BACKUP_FILE"
sha256sum "$BACKUP_FILE" > "$BACKUP_FILE.sha256"
sha256sum -c "$BACKUP_FILE.sha256"
pg_restore --list "$BACKUP_FILE" > "$BACKUP_FILE.contents"
```

`-W` 交互输入密码，不在命令行写密码；也可使用权限保护的 libpq 密码文件。`pg_dump` 是一致性数据库快照，但不能保证与运行中的外部文件同一时点；正式切换必须先停写。`pg_restore --list` 只是目录检查，不能替代真正恢复演练。

DBA 在目标创建**不存在的空库**。不要用 `--clean` 清理已有库，也不要复用其他应用的库。

```bash
createdb -h "$TARGET_HOST" -p "$TARGET_PORT" -U '<DBA账号>' -W \
  --template=template0 --owner="$TARGET_USER" "$TARGET_DB"
pg_restore -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$TARGET_USER" -W \
  --dbname="$TARGET_DB" --exit-on-error --single-transaction \
  --no-owner --no-acl "$BACKUP_FILE"
psql -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$TARGET_USER" -W \
  -d "$TARGET_DB" -v ON_ERROR_STOP=1 -c 'SELECT version FROM public._schema_version;'
```

`--no-owner --no-acl` 不复制原对象 owner/ACL，恢复对象由执行恢复的角色拥有。若使用不同角色，DBA 必须授予应用所需权限；不能假定旧数据库权限已原样恢复。角色/全局设置不包含在单库 dump 中，由 DBA 另行安全备份。恢复失败保留日志，排除原因后在另一个全新空库重试。

## 4. 一次性离线转换

在此分支源码根目录、Python 3.12+ 环境执行，使用锁定依赖，不安装任意最新版 harness：

```bash
uv sync --frozen
uv run python scripts/migrate_mediabuddy_pg.py --help
```

断开目标的 GUI 查询会话、监控和应用连接，目标仅供转换。运维访问隔离必须防止过程中有新写入方连接；脚本的会话检查不是持续访问隔离。

### 4.1 默认只读审核

```bash
uv run python scripts/migrate_mediabuddy_pg.py \
  --host "$TARGET_HOST" --port "$TARGET_PORT" \
  --database "$TARGET_DB" --user "$TARGET_USER" \
  --sslmode "$PGSSLMODE" --discard-missing-title
```

密码会交互输入。应显示 `mode: read-only-audit`，版本 23，42 专家 / 126 文件、10 技能包 / 13 文件，丢弃项仅 `YHV9HW`。若与基线不同先调查合法增删。

### 4.2 应用到离线副本

确认备份恢复成功、库名及隔离措施无误后执行：

```bash
uv run python scripts/migrate_mediabuddy_pg.py \
  --host "$TARGET_HOST" --port "$TARGET_PORT" \
  --database "$TARGET_DB" --user "$TARGET_USER" \
  --sslmode "$PGSSLMODE" --discard-missing-title \
  --apply --confirm-target-database "$TARGET_DB" --offline-backup-confirmed
```

工具校验 SHA256、CRC、路径、重复项和展开大小，补 main 原版 22/23 缺失 DDL（不调低版本），调用 main 原生迁移至 25。专家用 `ControlFileRepo`、技能用 harness `PostgresBackend` 写入并逐文件读回比对，不只写容器缓存。

`--discard-missing-title` 仅接受 ID `YHV9HW`、名称仍为“标题备选”且快照仍缺失的情况。如果后来补齐内容或更名会拒绝继续。它只从目标副本删除该包，并清理 agent 两种技能引用字段及旧个人技能库中的对应引用；不会删除 `YJE6BA`，不会修改源生产库。

成功标志：退出码 0，`mode: applied-and-byte-verified`、`schema_version: 25`。旧两张快照表保留用于核对，新服务不依赖它们。工具不建立旧运行时兼容层，不把所有包强行共享，不自动等价映射旧定制权限/“我的技能”安装状态。

**失败处理：不是全程单事务。** 官方迁移与文件后端分连接提交，失败目标可能已部分升级。不要启动半成品目标。若仍离线、快照未变且现有目标文件与源一致，可用相同命令重跑；存在不同/多余文件会拒绝覆盖，应查明原因或重新恢复到另一空库。版本不是 23/25 时先调查，禁止手改版本号绕过。上线后不能再拿旧快照重跑。

## 5. 数据与隔离应用验收

在目标库执行只读 SQL。以下适用于本次已审计基线；技能文件表包含目录标记，不用总行数判断文件数。

```sql
SELECT version FROM public._schema_version;                     -- 25
SELECT count(*) FROM public.published_experts;                  -- 42
SELECT count(*) FROM public.control_files
 WHERE namespace = 'published_expert';                          -- 126
SELECT count(*) FROM public.skill_packages;                     -- 10
SELECT count(*) FROM public.skill_package_files
 WHERE path NOT LIKE '%/';                                      -- 13
SELECT count(*) FROM public.skill_package_files
 WHERE path LIKE '%/SKILL.md';                                  -- 10
SELECT count(*) FROM public.skill_packages
 WHERE skill_package_id = 'YHV9HW';                             -- 0
SELECT skill_package_id, name FROM public.skill_packages
 WHERE skill_package_id = 'YJE6BA';                             -- 必须保留
SELECT to_regclass('public.user_group'),
       to_regclass('public.user_group_member'),
       to_regclass('public.resource_group_grant');               -- 全部非空
SELECT value FROM public.settings
 WHERE key = 'mediabuddy.legacy_pg_conversion';                  -- main-schema25-files-v1
SELECT count(*) FROM public.published_expert_snapshots;          -- 42，保留
SELECT count(*) FROM public.skill_package_snapshots;             -- 10，保留
```

同时对比源备份和目标的 users、agents、threads、channels、cron_jobs、knowledge_bases、knowledge_documents 等业务表计数，抽检关键关系和会话。仅专家技能计数正确不代表整站迁移成功。

使用隔离工作区副本启动单实例新版，检查：

- 管理员和普通用户登录、角色权限、资源可见性，包括“不应访问”的负面测试。main 技能包 `shared` 默认 0，通过原生界面按需分享/挂载/分配用户组，不能批量 SQL 全公开。
- 专家名称、提示词、头像和附带文件，创建/使用专家做受控测试。
- 10 个技能包的 `SKILL.md`、脚本/二进制附件、挂载与执行。确认 `YJE6BA` 可用、`YHV9HW` 不出现。
- 新技能页仍采用 main 原生技能包/市场数据。旧“本地推荐”聚合入口和旧个人安装记录不等同于 main 安装状态，先在技能包管理和 agent 技能挂载确认内容，不以首页卡片数代替数据验收。
- 原有会话、附件、知识库、模型、连接器凭据解密；外发测试使用测试凭据/接收方，不向生产用户发演练消息。
- 使用**空应用缓存目录或全新测试 Pod**重启，验证专家、技能、二进制附件仍从 PG 恢复。不要删除生产 PVC 做测试，保留必要配置/密钥和独立工作区副本。
- 重新登录、硬刷新/更新 PWA，检查品牌及专家/技能/连接器布局。Electron 构建通过不代表正式安装包已生成，本次未产出签名安装包。

完成真实恢复演练记录及审批后，才能进入正式切换。

## 6. 正式维护窗口与 K8s 切换

### 6.1 停止所有写入，重新备份

开启维护页/关闭外部流量，暂停 GitOps 自动同步、HPA 管理、业务 CronJob / worker / IM 接收及其他写入方。记录原配置用于恢复，不停止数据库、不删除存储。

以下仅示例一个 Deployment；必须把所有应用写入方列出并停完。StatefulSet、独立 worker、CronJob 使用各自控制器，不只删除 Pod（控制器会重建）。

```bash
NS='<实际 namespace>'
DEPLOY='<实际应用 Deployment>'
CONTAINER='<实际应用容器名>'
ORIGINAL_REPLICAS='<原始副本数>'
kubectl -n "$NS" get deployment "$DEPLOY" -o wide
kubectl -n "$NS" scale deployment "$DEPLOY" --replicas=0
# 对已确认的业务 CronJob 逐个执行，并记录原 suspend 值：
# kubectl -n "$NS" patch cronjob '<业务 CronJob>' --type=merge -p '{"spec":{"suspend":true}}'
# 已运行的 Job 不会因 suspend 自动结束，需按业务安全停止/等待完成。
```

确认所有旧实例已停止、无业务写入。按第 3 节做最终数据库备份及对应配置/外部工作区快照。**不能把已过期的演练库直接上线。**

创建全新目标库，例如 `mediabuddy_main_prod_20261125`，重复第 3～5 节恢复、审计、转换和 SQL 核验。失败则继续维护或恢复旧服务，不让新服务自行修复原库。

### 6.2 构建镜像

在确认的源码提交构建，不使用浮动 `latest` 作为回退凭据：

```bash
IMAGE='<registry>/mediabuddy:<唯一发布标签>'
docker build -f deploy/docker/Dockerfile -t "$IMAGE" .
# 由正常发布流水线上传，记录 digest，在部署中使用该 digest。
```

Dockerfile 自行构建 dashboard 并打包 Python 源码。一次性转换在管理机源码环境运行，不加入应用启动流程。不顺带升级未验证的依赖或 PostgreSQL 主版本。

### 6.3 同时切换数据库与镜像

工作负载仍为 0 副本时，通过现有 Helm/GitOps/Secret 流程创建**新 Secret**，保留旧 Secret。变量沿用 main 的 `OCTOP_*`，不是 `MEDIABUDDY_*`：

```yaml
env:
  - name: OCTOP_DATABASE_DRIVER
    value: postgresql
  - name: OCTOP_DATABASE_HOST
    value: "<目标 PG 主机>"
  - name: OCTOP_DATABASE_PORT
    value: "5432"
  - name: OCTOP_DATABASE_NAME
    value: mediabuddy_main_prod_20261125
  - name: OCTOP_DATABASE_USER
    valueFrom:
      secretKeyRef:
        name: "<新数据库 Secret>"
        key: username
  - name: OCTOP_DATABASE_PASSWORD
    valueFrom:
      secretKeyRef:
        name: "<新数据库 Secret>"
        key: password
```

也可统一使用 Secret 中的 `OCTOP_DATABASE_URL`。**不能同时遗留旧 URL 和新的分项配置。** main 连接方法保留并优先使用 URL，单改 `NAME` 可能仍连旧库。检查 `env`、`envFrom`、Secret、`config.json` 的残留设置。

SSL 按实际连接验证：main 文件后端有 `sslmode=prefer` 配置，不能只设置 URL 就宣称所有连接强制 TLS；可配合服务器端仅允许 TLS 的访问规则及 `pg_stat_ssl` 验收。

保留原应用加密密钥。新服务使用最终快照恢复的独立工作区/卷，不与旧回退工作区共写。先按既有发布流程更新数据库、Secret、存储引用，再更新镜像；临时 kubectl 示例：

```bash
# 数据库/Secret/卷配置先通过受控清单完成，此处不传入密码。
kubectl -n "$NS" set image deployment/"$DEPLOY" "$CONTAINER=<新镜像@sha256:digest>"
kubectl -n "$NS" scale deployment "$DEPLOY" --replicas=1
kubectl -n "$NS" rollout status deployment/"$DEPLOY" --timeout=300s
```

维持维护页和外发隔离，检查 `/api/health`、迁移日志、实际连接目标、专家技能。再做一次新 Pod/空缓存恢复验收。完整验收通过后恢复经确认支持的副本数、worker、CronJob、HPA、GitOps、流量。使用 PG 不代表任意多副本/共享工作区模式都安全。

## 7. 回退

必须同时回退**镜像、数据库连接、配置密钥和关联文件快照**，不能只 `rollout undo`，更不能让旧程序连接已转换的新库。

1. 重新开启维护页，停止新版所有写入方和外发任务。
2. 备份当前新库及文件，保留故障分析和上线后新增数据。
3. 恢复记录的旧镜像 digest、旧数据库 Secret/配置和匹配的旧卷/外部快照，确认旧库未被新程序升级。
4. 启动旧版单实例验证登录、专家技能、会话及工作区，再恢复原副本数和流量。
5. 开放新版业务后产生的数据不在旧库中，直接回退会丢失这段变更。上线前约定可接受窗口；超出窗口先确定补偿/人工合并方案，不能静默舍弃。

旧库、镜像、备份及两张旧快照表保留到约定保留期结束。清理是另一个需审批的操作，本次不执行。

## 8. 本次验证记录与交付限制

- 线上只读审计已完成；未修改线上数据、未下载完整生产库。
- 转换脚本 23 项专项单元测试通过，覆盖归档校验、目标库限制、重跑保护、指定包舍弃与另一个标题技能保留。
- 本地 PostgreSQL 18 合成旧 schema 23 演练：42 专家、10 有快照技能包及 1 缺快照包，升级至 25 后逐字节核验通过。合成技能为 20 文件，不是线上真实的 13 文件。
- 合成库追加验证通过：重复转换、两轮全新空缓存恢复（含二进制和技能空目录）、舍弃包各处引用清理、目标文件已变化时拒绝覆盖。未把这等同于真实 K8s Pod 重建验收。
- 本轮 `make all PYTEST_JOBS=4`：格式、Ruff、mypy 通过；5752 测试通过、243 跳过、1 失败。失败为未改动的 `test_env_sqlite_path_without_database_section`，Windows 下硬编码 `/tmp` 的基线问题。
- 前端相关回归、TypeScript、生产构建以及 Electron 构建/测试已有通过记录；前端全量仍有已在纯 main 复现的基线失败，不能宣称全绿。
- 用户批准本次仅本地分功能提交跳过钩子，不代表生产发布批准。
- 仍需运维完成：真实备份恢复演练、生产角色/权限和工作区盘点、完整 K8s 新 Pod 验收、正式维护窗口切换。本文不声称这些已执行。

实现依据：`scripts/migrate_mediabuddy_pg.py`、`src/octop/infra/db/migrate.py`、`src/octop/infra/db/migrations/022_skill_package_shared.pg.sql`、`023_user_groups.pg.sql`、`src/octop/infra/db/repos/control_files.py`、`src/octop/infra/skills/blob_mirror.py`、`src/octop/infra/agents/experts/snapshot_store.py`、`src/octop/config.py`、`deploy/docker/Dockerfile`。main 基线或依赖版本变更后须重新核对与演练。

操作前可进一步查阅 PostgreSQL 18 官方 `pg_dump` / `pg_restore` 及 Kubernetes HPA 文档；集群版本和控制器实现以实际环境为准：

- `https://www.postgresql.org/docs/18/app-pgdump.html`
- `https://www.postgresql.org/docs/18/app-pgrestore.html`
- `https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/`
