# FileUploadButton

统一文件选择、客户端格式/大小/数量校验、上传期间禁用与错误提示。业务 API 仍由调用页面通过 `api/` 模块调用，存储目的地由后端当前默认配置决定。

```tsx
<FileUploadButton
  label="上传图标"
  accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif"
  maxSizeBytes={5 * 1024 * 1024}
  onSelect={async ([file]) => {
    await sharedSkillsApi.uploadAvatar(slug, file);
  }}
/>
```

| 参数                               | 行为                                                        |
| ---------------------------------- | ----------------------------------------------------------- |
| `accept`                           | 逗号分隔的扩展名、MIME 类型或 MIME 通配符；省略表示不限格式 |
| `maxSizeBytes`                     | 每个文件的字节上限；省略时由后端限制                        |
| `multiple` / `maxFiles`            | 默认单选；多选时可限制数量                                  |
| `disabled`                         | 禁止选择；异步回调执行期间组件也自动禁用                    |
| `onSelect`                         | 全部文件校验通过后调用；返回 Promise，失败可抛错显示提示    |
| `label` / `icon` / `size` / `type` | 按钮文案和外观                                              |
| `inputId`                          | 可选输入框 ID，供表单标签绑定                               |

文件格式在前端按扩展名或 MIME 匹配，仅用于交互提示。服务端必须继续校验内容和大小，不能信任扩展名或浏览器 MIME。

头像统一通过 `ResourceAvatarPicker` 使用本组件，选择后先本地预览，再由调用页面决定立即上传或随表单保存。技能 ZIP 替换和文件存储列表也使用本组件。
