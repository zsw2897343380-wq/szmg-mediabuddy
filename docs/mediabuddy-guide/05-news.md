# 05　真实案例：资讯汇聚返回 200，页面为什么没有列表

**学习目标**　从一次已修复的缺陷掌握接口契约、日期边界、分页和错误分层。复盘基线是提交 `401c88246`，复现旧行为只需要读差异，无需回退当前工作树。

## 1. 从页面读到请求

```text
NewsPage
  ├─ useNewsSources → newsApi.sources → /admin/ns/news/sources
  ├─ useNewsList → buildNewsListParams → newsApi.list → /admin/ns/news/list
  └─ useNewsDetail → newsApi.detail → /admin/ns/news/{newsId}
```

| 文件 | 哪一行值得停 |
|---|---|
| [`features/news/pages/NewsPage.tsx:41`](../../extensions/media-buddy/src/features/news/pages/NewsPage.tsx#L41) | 列表、来源、详情有不同状态，先确认是哪个区域出错 |
| [`features/news/model/constants.ts:14`](../../extensions/media-buddy/src/features/news/model/constants.ts#L14) | 首次打开的筛选值、页码、评分排序，日期按 UTC+8 |
| [`features/news/hooks/useNewsList.ts`](../../extensions/media-buddy/src/features/news/hooks/useNewsList.ts) | 参数如何生成，何时因依赖变化重发请求 |
| [`features/news/model/news.utils.ts:57`](../../extensions/media-buddy/src/features/news/model/news.utils.ts#L57) | 布尔筛选、关键词、来源、日期区间如何组装 |
| [`features/news/api/news.api.ts`](../../extensions/media-buddy/src/features/news/api/news.api.ts) | 路径、方法、返回模型 |
| [`services/http/query.ts:3`](../../extensions/media-buddy/src/services/http/query.ts#L3) | 空字符串、null、undefined 被跳过，数值会转为查询字符串 |
| [`services/http/client.ts:56`](../../extensions/media-buddy/src/services/http/client.ts#L56) | 什么条件触发业务会话清理，什么条件把响应原样交给页面 |

**定位方法**　打开 Network，勾选保留日志，从胶囊进入后筛选 `news/list`。分别看 Request URL、HTTP 状态、JSON 中的 `code`、`msg`、`total` 和 `rows`。来源接口成功无法证明列表接口成功。列表读取顶层 `rows`，热点搜索读取 `data.list`。照搬另一页面的取值方式会导致空列表。

## 2. 旧请求为什么失败

曾经发送的时间是形如 `2026-12-14 16:00:00` 的文本。测试环境业务后端对 `startTime`、`endTime` 转换失败，返回 HTTP 200 和业务码 505，错误中出现 `java.util.Date`。这里的 505 位于响应体。只盯着 HTTP 颜色会漏掉它。

当前 [`services/http/client.ts`](../../extensions/media-buddy/src/services/http/client.ts) 会处理 HTTP 失败和特定的业务 401，但 HTTP 成功时并未统一拒绝每一种非成功业务码。[`features/news/pages/NewsPage.tsx:135`](../../extensions/media-buddy/src/features/news/pages/NewsPage.tsx#L135) 又使用 `rows ?? []`。所以响应结构异常可能表现为“没有结果”。如需增强错误展示，先给该业务模块补契约测试，不要贸然改变所有扩展的响应解释。

**最小排查法**

1. 保持身份、路径、排序、页码一致。只清空日期，再观察业务码。如果此时恢复，优先检查时间格式。
2. 选一个明确有数据的历史日期。查“今天”得到 0 条不能证明筛选无效。
3. 从成功页面取一条公开样本的发布时间。分别选择当天与相邻日期，验证边界，避免结果整体错移八小时。
4. 对比相同接口在开发代理和内置网关下的参数。URL 编码的 `+` 或 `%20` 与后端是否接受日期文本是两个问题。

## 3. 修复的数学含义

看 [`features/news/model/news.utils.ts:51`](../../extensions/media-buddy/src/features/news/model/news.utils.ts#L51)。传入值是日期选择器给出的日历日期。`Date.UTC` 的月份从零开始，负的小时数自动跨到前一天。时间戳代表同一时刻，不再让后端猜文本时区。

```typescript
const startTime = Date.UTC(year, month - 1, day, -CHINA_UTC_OFFSET_HOURS);
return { startTime, endTime: startTime + 24 * 60 * 60 * 1000 - 1 };
```

以北京时间 2026 年 12 月 15 日为例。

| 边界 | 北京时间 | UTC |
|---|---|---|
| 开始 | 12 月 15 日 00:00:00.000 | 12 月 14 日 16:00:00.000 |
| 结束 | 12 月 15 日 23:59:59.999 | 12 月 15 日 15:59:59.999 |

这里按业务约定使用固定 UTC+8。其他模块如计划截止时间应先检查服务器时区配置。涉及夏令时的地区不能机械复制“固定 24 小时”的假设。

## 4. 自己跑回归

```powershell
git show 401c88246 -- extensions/media-buddy/src/features/news/model
npm --prefix extensions/media-buddy test -- news.utils
npm --prefix extensions/media-buddy run check
```

参考 [`features/news/model/news.utils.test.ts`](../../extensions/media-buddy/src/features/news/model/news.utils.test.ts)。断言以带 `+08:00` 的 ISO 时间经 `Date.parse` 求期望值，避免测试与实现写成同一段算法。新增以下边界练习。

- 1 月 1 日要正确跨年，闰年 2 月 29 日要正确跨月。
- 清空发布日期后 URL 里不应残留两个旧时间参数。
- `hasDoubt=false` 是有效筛选值，空串表示未过滤，两者不能合并。
- 实际结果为 0 时展示正常空状态。业务错误应可区分，不能把错误文案直接当作文章标题。
- 对照构建产物是否更新。部署后用 H5 胶囊进入资讯汇聚，查看请求里是否是毫秒数字，再切换一天并返回。

**调试边界**　查列表时只使用读取接口。`ignore` 和 `convert` 是业务写入，不能用它们测试连通性。

---

[总目录](README.md) · [上一章](04-extension.md) · [下一章](06-storage.md)
