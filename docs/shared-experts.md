# 共享专家管理

入口 `/admin/shared-experts`，需要独立权限 `shared_experts_manage`。管理员默认具备，也可单独授权普通用户；共享技能管理权限不包含专家管理权限。

共享目录使用 `published_experts` 元数据表和 `control_files` 中的专家快照。版本 28 增加一级分类、二级分类、上架状态和内置模板关联。`media` 是默认“媒体专家”，也可输入新的一级分类。已发布的原有媒体专家保留上架状态，原有 42 个媒体专家的分类一次性写入表中；此后以管理页保存的分类为准。

管理页提供“共享目录”“我的专家”“系统内置”三个页签。可以从自己的专家制作快照发布，或选择程序内置模板发布，保存时选择分类和是否上架。个人新建专家不会自动发布。只能从本人所有的专家发布，不能借管理员权限将其他人的个人专家发布到共享目录。已发布的个人来源支持更新快照；该操作不改变已有个人副本。

下架后普通用户不能浏览详情、获取头像或新安装；快照仍保存，可以重新上架。已经召唤到个人列表的副本不受影响。通用助手的默认初始化和程序内置模板作为个人创建基础的能力不受共享目录上下架影响。

管理 API（均需 `shared_experts_manage`）：

- `GET /api/experts/management/listings`：包括未上架记录。
- `PUT /api/experts/management/listings/{id}`：调整分类与上下架状态。
- `GET /api/experts/management/builtins`：程序内置候选。
- `POST /api/experts/management/builtins/{id}`：保存内置模板的共享快照；已存在时更新分类和状态。
- `POST /api/agents/{id}/publish-expert`：发布本人的专家快照。
- `POST /api/experts/published/{id}/refresh`：从可管理的原专家更新快照。
- `DELETE /api/experts/published/{id}`：下架并保留快照。

用户端 `GET /api/experts/published` 只返回已上架条目，按数据库中的一级和二级分类展示。安装到个人列表仍通过 `POST /api/experts/published/{id}/install`。
