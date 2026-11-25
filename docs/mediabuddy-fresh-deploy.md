# MediaBuddy 全新部署指南（PostgreSQL / Kubernetes）

确认日期：2026-11-25。代码分支：`szmg-mediabuddy-workbuddy-new`；核对的 main 基线：`30f4aecd2e14e7eeee639b8c6c33c9f404463df8`。

## 1. 本次采用的方案

**全新开始。用户自行导出并保留线上旧库，新版连接一个新空 PostgreSQL 数据库。** 不带入旧用户、会话、定时任务、专家或技能，不执行 `scripts/migrate_mediabuddy_pg.py`，不恢复旧 SQL 到新库，不手动修改 `_schema_version`。旧库、旧镜像和旧存储保留作为回退点。

应用仍使用 main 原生存储，未增加旧版快照兼容代码：

| 内容 | 原生持久化位置 | 正确录入入口 |
| --- | --- | --- |
| 已发布专家信息 | `published_experts` | 我的专家 → 发布专家 |
| 已发布专家模板、提示词及随包技能文件 | `control_files`，`namespace='published_expert'` | 发布／更新已发布专家 |
| 技能包信息 | `skill_packages` | 技能 → 公共资源管理 → 新建技能包 |
| 技能包里的技能正文、附件和二进制文件 | PostgreSQL 的 `public.skill_package_files` | 技能 → 导入技能 → 选择可写技能包；或包内新增／编辑技能 |

“媒体专家”默认显示当前实例的已发布专家。“为你推荐”是公司公共技能库，只展示明确设为“所有人”可见的技能包（`shared=true`、`visibility=all`）中的技能。私有包和指定用户组的包不进入该目录。新库初始为空，管理员发布公司技能后，普通用户无需先创建专家即可浏览；仍保留 main 的 `skill_packages` 权限校验，不提升用户为管理员。

**不要混淆公共源包和个人安装副本。** 公共源包通过 main 原生接口保存，配置 PostgreSQL 后其文件也入库。“为你推荐”的“安装”通过原生复制接口，仅复制所选技能（含附件）到当前用户自己的专家工作区；不会挂载整包，不覆盖同名技能，也不影响其他用户和公共原件。个人副本的持久化取决于专家工作区后端／PVC，不能承诺它自动存入控制平面 PostgreSQL。需要进入公司目录的技能请保存到全员共享技能包；工作区已有技能可使用 main 的“推送到技能包”。原有整包挂载能力仍保留，但不是推荐目录的安装方式。

### 公司技能发布与个人安装

1. 管理员在“技能 → 公共资源管理”创建或编辑公司技能包，将“谁可以使用”设置为“所有人”，复制策略选择“可复制”（快照副本，用户可修改）或“可复制（控制台只读）”。不要选择“禁止复制”。
2. 从“导入技能”选择该公共包，导入 ZIP／URL；推荐入口只列出可写、全员可见且允许复制的包，不会自动公开私人包。后续向同一包新增技能，所有具备技能包访问权限的登录用户刷新即可看到。
3. 用户打开“为你推荐”查看技能，选择自己的专家，再在详情点击“安装”。没有专家时先通过“前往我的专家”创建／选择；安装不调用模型、不执行技能脚本。
4. “已安装”和“隐藏已安装”按当前专家工作区内的单个技能判断；切换专家后重新读取。已有整包挂载不会被当成单项个人安装。工作区已有同名技能时不覆盖。
5. 用两个普通账号验收：都能浏览公司目录；各自安装一个技能；另一账号的工作区不变化；普通用户不能修改公司源包或安装到别人的专家。

现有本地预览只需将 `KR7REJ` 的共享范围改为“所有人”，无需执行 SQL、增加表或迁移旧实现。正式新库部署时重新创建／导入公共包；本地技能包 ID 不是线上固定配置。

## 2. 创建新空数据库

由 DBA 在 PostgreSQL 管理连接中执行以下 SQL（数据库名示例可替换；不能填旧库 `mediabuddy`）。沿用已存在的 `mediabuddy` 数据库角色，不在文档中写密码：

```sql
-- 在 postgres 等管理数据库执行；CREATE DATABASE 不可放入 BEGIN/COMMIT。
CREATE DATABASE mediabuddy_new_20261125 OWNER mediabuddy ENCODING 'UTF8' TEMPLATE template0;
```

切换连接到 **`mediabuddy_new_20261125`**，确认名称后设置应用建表权限：

```sql
SELECT current_database(), current_user;
GRANT USAGE, CREATE ON SCHEMA public TO mediabuddy;
```

应用账号需要新库的建表、改表、索引及读写权限，不需要授予超级用户。若使用知识库向量检索，由 DBA 在服务器安装可用的 pgvector 扩展并在**新库**执行 `CREATE EXTENSION IF NOT EXISTS vector;`；专家／技能包文件的本次持久化验证不依赖该扩展。

不要复用旧 `OCTOP_HOME` 或把旧 PVC 挂到新版，以免启动时采用旧磁盘内容。使用新的存储路径／PVC，旧 PVC 保留。备份不止数据库：旧镜像 digest、Secret、配置和工作区存储也需保留，注意备份访问权限。

## 3. 构建自己的 MediaBuddy 镜像

在本分支仓库根目录执行（替换镜像仓库和唯一版本号；推送由发布人员执行）：

```bash
docker build -f deploy/docker/Dockerfile -t <registry>/mediabuddy:<unique-tag> .
docker push <registry>/mediabuddy:<unique-tag>
```

Dockerfile 会重新构建 dashboard；不能使用未包含本分支修改的上游 Octop 镜像。正式发布请记录镜像 digest，不覆盖旧版本 tag。

## 4. Kubernetes 配置

推荐先创建隔离的新 Deployment／Helm release，暂不绑定正式域名，初始化完成后再切入口。不在原 Deployment 上滚动替换数据库指向，避免升级期间用户随机进入新旧两个数据库。

必需的应用环境变量如下，密码从 Kubernetes Secret 注入；`OCTOP_` 是 main 的配置协议名称，品牌改名不会改变这些变量：

```yaml
env:
  - name: OCTOP_HOME
    value: /data/.octop
  - name: OCTOP_BIND_HOST
    value: 0.0.0.0
  - name: OCTOP_PORT
    value: "8088"
  - name: OCTOP_DATABASE_DRIVER
    value: postgresql
  - name: OCTOP_DATABASE_HOST
    value: "10.85.26.10"
  - name: OCTOP_DATABASE_PORT
    value: "5432"
  - name: OCTOP_DATABASE_NAME
    value: mediabuddy_new_20261125
  - name: OCTOP_DATABASE_USER
    valueFrom:
      secretKeyRef: {name: mediabuddy-new-pg, key: user}
  - name: OCTOP_DATABASE_PASSWORD
    valueFrom:
      secretKeyRef: {name: mediabuddy-new-pg, key: password}
  - name: OCTOP_ADMIN_USERNAME
    valueFrom:
      secretKeyRef: {name: mediabuddy-new-admin, key: username}
  - name: OCTOP_DEFAULT_PASSWORD
    valueFrom:
      secretKeyRef: {name: mediabuddy-new-admin, key: password}
  - name: OCTOP_DEFAULT_TIMEZONE
    value: Asia/Shanghai
```

清理新部署配置中的旧 `OCTOP_DATABASE_URL`、旧 SQLite 变量及旧数据库连接配置，确认所有设置均指向新库。不要把真实 Secret 放入 Git、镜像或聊天记录。控制台管理员密码与数据库密码应不同；默认管理员仅在首次初始化创建，密码至少 8 位且包含字母和数字，不使用弱密码。首次上线先运行 **1 个副本**，完成初始化和验收后再考虑扩容。

数据库连接应通过受控网络，并由运维按证书配置 TLS；上面分字段配置并不表示已启用 `verify-full`。需要显式 TLS 参数时可用 Secret 提供 `OCTOP_DATABASE_URL`（URI 内特殊字符须编码）并移除冲突配置。不要通过关闭证书校验解决连接问题。

### 使用仓库现有 Helm chart（可选）

已有部署清单可直接按上表修改，无需更换为 Helm。若选择仓库 chart，先在新 namespace 创建 `mediabuddy-new-pg`（键为 `user/password/database`，database 为新库名）与 `mediabuddy-new-admin`（键为 `username/password`），再使用以下 values：

```yaml
replicaCount: 1
image:
  repository: <registry>/mediabuddy
  tag: <unique-tag>
postgresql:
  enabled: false
database:
  host: "10.85.26.10"
  port: 5432
secrets:
  database: mediabuddy-new-pg
  admin: mediabuddy-new-admin
config:
  timezone: Asia/Shanghai
ingress:
  enabled: false
```

```bash
helm upgrade --install mediabuddy-new deploy/helm/octop \
  -n <new-namespace> -f <protected-values-file> --wait --timeout 10m
kubectl -n <new-namespace> get deployment,service,pod
kubectl -n <new-namespace> port-forward svc/<actual-service-name> 18088:8088
curl -fsS http://127.0.0.1:18088/api/health
```

名称以 `kubectl get` 输出为准。私有镜像仓库的拉取凭据、资源配额、Ingress/TLS 按现有集群发布规范配置。原生 chart 的 `OCTOP_HOME` 使用 **emptyDir**，只适合工作区等也配置成可跨 Pod 恢复的后端；若使用本地工作区，必须改成新建的持久卷并保持单实例。数据库专家／技能持久化不代表上传文件、浏览器状态、聊天运行态等所有内容都自动入库。

## 5. 初始化与验收

应用首次启动会自动执行 main 的 PostgreSQL 建表迁移，无需逐个执行 `*.pg.sql`。当前基线初始化后 `_schema_version` 的最高版本为 **25**。运行时文件表可能在首次使用技能包时才创建。

1. `/api/health` 返回 `ok=true`、`db=true`，检查没有迁移或连接错误。登录新管理员，配置模型供应商及工作区存储。
2. 创建一个测试专家，编辑提示词并**发布**。返回“媒体专家”，确认默认展示且可打开详情；只创建未发布的个人专家不等于发布到公共列表。
3. 在“技能 → 公共资源管理”新建技能包，设为“所有人”可见且允许复制，录入一个 `SKILL.md`，再测试带附件的 ZIP 导入。用普通账号返回“为你推荐”并刷新，确认技能标题、描述、正文正确，再验证单项安装到自己的专家。
4. 更新技能正文，刷新已发布专家模板；确认变化已保存。按需要设置包的可见范围，使用普通账号验收权限，不要为了可见而给所有用户管理员权限。
5. 在新部署的测试窗口重建 Pod，再次登录并检查专家、技能及附件。技能包缓存为空时应从 PostgreSQL 恢复。只在这个新环境执行重启，不要对旧线上部署执行。

```bash
kubectl -n <new-namespace> rollout restart deployment/<actual-deployment-name>
kubectl -n <new-namespace> rollout status deployment/<actual-deployment-name> --timeout=300s
```

DBA 可在新库执行只读检查（先录入资源再查）：

```sql
SELECT current_database();
SELECT MAX(version) FROM _schema_version;
SELECT COUNT(*) FROM published_experts;
SELECT COUNT(*) FROM control_files WHERE namespace = 'published_expert';
SELECT COUNT(*) FROM skill_packages;
SELECT to_regclass('public.skill_package_files');
-- 上一行非 NULL 后执行：
SELECT COUNT(*) FROM public.skill_package_files;
```

行数只是辅助信号，必须结合正文／附件及重建 Pod 后的功能检查。正常更新仍需备份数据库，避免多人同时覆盖同一技能包文件；本次未改变 main 的并发写入实现。

## 6. 切换与回退

新环境验收通过后，由运维在维护窗口将正式入口切到新 Service，核对 TLS、CORS、WebSocket 和长连接配置；旧服务停止承接业务并保留。重新建立用户、权限、模型、连接器、任务和资源，按业务需要逐一启用，不恢复旧库到新库。

如需回退，将流量切回**旧镜像＋旧数据库＋旧存储**组合。不要让旧镜像连接新版库；新版已录入的数据保留在新库供后续处理，回退不会自动合并两边数据。不要删除旧库、旧 PVC 或新库，直到业务方另行批准。

## 7. 本地验证记录

2026-11-25：在仅绑定 `127.0.0.1:15439` 的临时 PostgreSQL 18 中，以 main 原生迁移建立空库；通过原生 `SkillPackageStore.create/write_skill` 和 `publish_agent_expert` 录入新技能、专家。随后关闭进程，使用另一个进程和全新空缓存目录读取：schema=25，专家 4 个快照文件、1 项技能、二进制附件和空目录均完整恢复。测试未读取或修改线上旧库。此验证证明原生持久化路径，不替代生产环境上述 Pod 重建验收。

同日，通过本地预览的“导入技能”入口，将 `F:\works\mediabuddy-skill\skills` 中的 10 个 ZIP 导入“MediaBuddy 媒体技能”（本地 ID：`KR7REJ`）。最初误设为私有，本轮已通过原生管理界面改为“所有人”可见、允许复制。10 项技能、13 个文件与源 ZIP 逐字节一致；已检查分类、搜索、详情正文和刷新后展示。未执行包内脚本或调用模型。该预览使用独立 **SQLite** 数据库，技能包文件位于本地磁盘，与上段 PostgreSQL 空缓存恢复验证是两个不同环境；不要把预览配置用于线上持久化验收。另有独立的“本地验收测试（非线上数据）”包，不属于这 10 项导入技能，仍保持私有。

前轮代码验证：`npm run build`（含 TypeScript）通过；当时变更的 6 个前端测试文件共 23 项通过；`uv run --no-sync pytest tests/unit/i18n -q -p no:cacheprovider` 共 86 项通过。前轮 `make all PYTEST_JOBS=4` 的 Ruff 和 mypy 通过，后端测试 5757 通过、243 跳过、1 失败：main 既有的 `test_env_sqlite_path_without_database_section` 在 Windows 上使用 `/tmp` 路径断言。额外复测 `publishedExperts.test.ts` 仍有 main 基线失败（refresh 测试漏断言请求 body）。完整测试未全绿，只按用户授权进行跳过钩子的本地保存，不代表上线验收通过。

### 公共目录与单项安装回归（2026-11-25）

- 普通账号 `zsw` 在独立登录会话中能看到全部 10 项技能，私有测试包不出现在推荐目录；未修改该账号密码或权限。
- 浏览器实测把“极速快讯能手”单独安装到该账号的“小通 · 通用助手”，出现成功提示，刷新后仍显示已安装；同包“采访提纲能手”仍显示可安装。此前已有“财经报道能手”副本，未覆盖或删除。
- 长篇说明在详情弹窗内部滚动，安装按钮保留在底部可见区域。页面已留在内部浏览器供继续测试。
- 新增原生接口集成测试，覆盖两名普通用户均可读公司目录、单项复制、其他用户工作区不受影响、不可修改公共原件、不可向别人专家安装及同名冲突不覆盖。测试使用隔离数据与模拟模型，不执行导入技能脚本。
- `npm run build`（含 `tsc -b`）通过；6 个相关前端测试文件共 **30 项通过**；修改文件 ESLint 与 `git diff --check` 通过。`make all PYTEST_JOBS=4` 的 Ruff、mypy 通过，后端 **5758 通过、243 跳过、1 失败**，仍是上述 main Windows `/tmp` 路径断言，未出现本次新增失败。完整验证仍不能视为上线验收通过。
- 这次只验收目录和安装，不代表模型执行链路已通过；验收时另观察到普通账号的聊天存在存储根目录路径错误，未在本次技能目录修复中扩大范围处理。
