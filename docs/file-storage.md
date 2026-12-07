# 文件存储

文件上传原件由 Octop 控制面统一管理。默认保存在 `OCTOP_HOME/files/`，不需要额外服务。聊天附件、插件等仍会生成各自运行所需的工作副本；本功能不改变助手工作区后端。

## 与“工作区存储”的区别

“工作区存储”（原“存储管理”）配置的是助手工作区后端，由助手配置引用，决定助手运行时从哪里读写工作文件。“文件存储”管理上传原件及其索引，是全站上传入口使用的默认存储。两者当前独立配置；切换上传存储不会修改助手已经绑定的工作区，也不会迁移既有文件。

例如聊天附件的原件可以保存在 COS，助手仍在自己的工作区处理附件的工作副本。资料库文件只有添加到聊天时才需要生成相应工作副本。

## 管理入口

管理员打开“文件存储”菜单（`/admin/stored-files`）搜索、筛选、预览和下载原件；列表顶部的“文件存储配置”按钮打开配置面板。旧地址 `/admin/file-storage` 自动跳转至此页。普通账号不能访问管理 API。文件列表显示所有用户的上传原件，不提供直接删除，以免破坏业务引用。

预览支持图片、文本、PDF、Office 文档以及浏览器支持的音视频格式；HTML 按纯文本展示，不执行其中的脚本。不支持的类型及超过 2 MiB 的文本文件提示下载查看。

新增配置后点击“测试连接”验证写入、读取和删除权限，再点击“设为默认”。选择保存在数据库中，对所有服务进程的后续上传立即生效，无需重启。进行中的上传使用开始时选定的配置。每个文件记录自己的配置 ID，切换默认不会迁移或影响旧文件读取。

存储位置（端点、桶、前缀）不可修改，变更位置请新增配置；凭据可在原配置上更新，后续读取和上传使用新凭据。已使用或当前默认的配置不能删除。密钥在数据库中加密保存，查询 API 不回显密钥。

## 环境变量

未在页面选择配置时使用以下启动环境变量；默认全部不填即可使用本地存储。

| 变量 | 默认 / 含义 |
| --- | --- |
| `OCTOP_FILES_MODE` | `local`；支持 `local`、`s3`、`minio`、`cos`、`oss` |
| `OCTOP_FILES_ENDPOINT` | HTTP(S) 服务端点，不包含桶名或路径 |
| `OCTOP_FILES_BUCKET` | 已存在的桶名；COS 包括 APPID 后缀 |
| `OCTOP_FILES_REGION` | 区域，如 `ap-guangzhou` 或 `cn-hangzhou` |
| `OCTOP_FILES_PREFIX` | 对象键前缀，默认 `octop` |
| `OCTOP_FILES_ACCESS_KEY` | 云存储访问 ID |
| `OCTOP_FILES_SECRET_KEY` | 云存储访问密钥 |
| `OCTOP_FILES_SESSION_TOKEN` | 可选临时凭据 token |
| `OCTOP_FILES_PATH_STYLE` | `true` / `false`；MinIO 默认 `true`，其余默认 `false` |

PowerShell 示例（替换占位值后启动服务）：

```powershell
$env:OCTOP_FILES_MODE = 'minio'
$env:OCTOP_FILES_ENDPOINT = 'http://127.0.0.1:9000'
$env:OCTOP_FILES_BUCKET = 'octop-files'
$env:OCTOP_FILES_ACCESS_KEY = '<access-key>'
$env:OCTOP_FILES_SECRET_KEY = '<secret-key>'
uv run octop run
```

COS 使用服务端点，例如 `https://cos.ap-guangzhou.myqcloud.com`。OSS 使用 S3 兼容端点，例如 `https://s3.oss-cn-hangzhou.aliyuncs.com`，采用兼容接口的 Signature V2；其他模式采用 S3 Signature V4。如果只配置区域，COS/OSS 可自动推导端点。页面表单要求显式填写端点，便于核对实际连接位置。

页面选择优先于环境默认；“恢复环境默认”会撤销页面选择。修改外部环境变量需要重启服务，使进程读取新值；需要实时切换时使用管理页面。切换失败不会降级到本地，上传会明确报错。

## 文件兼容与备份

技能包和共享技能上传的文件原件、技能包头像、个人专家头像、共享技能及共享专家图标均使用当前默认存储。共享管理页面可在编辑窗口选择图标，点击保存后上传；支持 PNG/JPEG/WebP/GIF，最大 5 MiB。图标展示使用带鉴权的应用接口，云桶无需开放公开读取。工作副本用于图标展示与专家快照安装。

前端复用 `dashboard/src/components/FileUploadButton/`，按场景传入 `accept`、`maxSizeBytes`、`multiple`、`maxFiles` 和上传回调。服务器仍执行权限、内容和大小校验。

启用后的资料库新文件、聊天附件、头像、知识库、导入包等上传会进入原件列表。下载到本机或生成分享链接的中转接口不重复归档。已有资料库文件保持原存储读取方式，不自动迁移。文件大小沿用系统上传限制。

系统备份包含数据库中的文件索引、配置以及 `files/` 下的本地原件；远端桶内容不打入系统备份，需要另行备份。跨实例恢复后，如密钥加密材料不同，管理员应通过“更新凭据”重新填写远端凭据。旧备份不含 `files/` 标记时不会清除现有原件目录。

本地与模拟 S3 路径由自动化测试覆盖；实际云厂商或 MinIO 部署仍需使用自己的桶和凭据执行“测试连接”，并验证上传、切换、下载流程。
