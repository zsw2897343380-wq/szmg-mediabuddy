# 共享技能和默认对话

共享技能采用独立数据库目录。管理员先在“共享技能管理”的“分类管理”中配置一级、二级分类及顺序，再在导入或上架时选择。分类名称可修改；有关联内容或子分类时不可删除。二级分类留空时显示“未分类”。旧“为你推荐”内容升级时并入“媒体技能”，文件内容保持不变。

`shared_skills` 保存技能标识、slug、分类、发布者、清单以及 ZIP 原包的文件 ID 和包内路径。新发布内容只在统一文件存储中保存 ZIP 原件，采用当前默认的 local/S3/MinIO/COS/OSS 配置；数据库不保存解压后的资源文件。发布时只读取 ZIP 目录和 `SKILL.md`，用户安装时才读取原包并解压到其工作区。每个原包记录自己的存储配置，切换默认配置不影响已有技能安装。

ZIP 导入通过 multipart 传输原文件，保留原文件名和字节内容。一个 ZIP 包含多个技能时，各技能共用同一条原件记录；全部重名且未勾选覆盖时，不新增原件。支持根目录 `SKILL.md`、单技能目录和多技能目录，最大 64 MiB、2000 个 ZIP 条目，解压总量同样不超过 64 MiB。服务器拒绝路径越界、符号链接、加密条目和无效清单。

所有已登录用户均可浏览、预览和安装已上架技能。管理入口是 `/admin/shared-skills`（侧栏“共享技能管理”），需要独立权限 `shared_skills_manage`：管理员默认拥有，也可在用户权限中单独授予普通用户；原 `skill_packages` 权限不再允许发布共享技能。管理页面可导入 ZIP/URL、调整一级/二级分类、上架下架，也可从“系统内置”列表选择技能发布。普通“导入技能”始终导入自己的“我的技能”，不再选择个人或共享。

导入可选择立即上架或暂不上架。同名覆盖需显式勾选，且上传内容不能覆盖系统内置来源，内置技能也不能覆盖同名上传条目。下架后，公开列表、详情及新安装均不可访问，但管理界面仍可编辑和重新上架。已安装的个人副本和机器人运行时的内置能力不受影响。内置上架及兼容的 JSON/URL 导入会将完整文件树打包为 ZIP，再走同一存储流程；普通用户安装时复制到个人机器人工作区，保留脚本、图片和空目录，不覆盖已有个人技能。

管理界面对 ZIP 技能的 `SKILL.md` 提供只读预览，更新内容通过“上传新版本 ZIP”完成。替换只接受单技能包，即使 ZIP 内目录改名也保留原技能 ID 和 slug；已安装副本保持不变。旧版 `shared_skill_files` 中的文件树仍可读取、编辑和安装，替换为 ZIP 后转用原包存储。已有散文件原件不自动删除或迁移。

版本 26 创建共享技能表；版本 27 增加一级分类、上架状态及来源字段；版本 29 增加可排序的分类表并迁移旧分类；版本 34 增加 ZIP 原包关联，保留旧文件树数据。本地和线上均直接使用共享技能表，不迁移或同步旧技能包中的共享技能。共享技能统一通过管理页面导入和维护。

技能包仍保留 main 原本的作用：将一组技能集中管理、批量挂载给专家，以及按照既有策略共享和复制。它不再是“为你推荐”的发布前置条件。

打开工作台时，如果当前用户没有自己的机器人，前端通过 `POST /api/agents/default` 创建个人通用助手。模板随程序内置，不依赖专家市场网络。重复请求复用已有机器人；不同用户的工作区和聊天归属独立。管理员仍需配置可用的模型供应商，现有配额和工作区策略仍然生效。

共享技能 API：`GET/POST /api/shared-skills`、`POST /api/shared-skills/import`、`GET /api/shared-skills/{slug}`、`POST /api/shared-skills/{slug}/install/{agent_id}`。发布请求的 `primary_category` 与 `category` 分别为已配置一级、二级分类的 `category_key`，`published` 控制是否上架。分类通过 `/api/shared-categories/skills` 管理；专家分类独立通过 `/api/shared-categories/experts` 管理。

ZIP API：`POST /api/shared-skills/import-zip` 接收 `file`、`overwrite`、`published`、`primary_category`、`category`，返回 `imported/skipped/failed` 数量；`POST /api/shared-skills/management/skills/{slug}/archive` 替换原包。列表和详情中的 `archive_backed` 表示是否使用 ZIP 存储。个人技能和技能包分别通过 `/api/agents/{agent_id}/skills/import-zip`、`/api/skill-packages/{package_id}/skills/import-zip` 导入，同样只归档一个 ZIP，但导入时立即生成运行所需的文件树。

管理 API：`GET /api/shared-skills/management/skills`（含未上架记录）、`GET /api/shared-skills/management/builtins`（内置候选）、`PUT /api/shared-skills/management/skills/{slug}`（修改分类和状态）、`POST /api/shared-skills/management/builtins/{slug}`（发布内置技能）。管理读写及原共享导入接口均要求 `shared_skills_manage`，返回的 `source` 区分 `upload` 和 `builtin`。
