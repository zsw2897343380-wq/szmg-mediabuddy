import type { StarterConfig } from "../api/modules/chatStarters";

export const starterFixture: StarterConfig = {
  title: "MediaBuddy",
  title_en: "MediaBuddy",
  subtitle: "媒体工作伙伴",
  subtitle_en: "Media companion",
  modes: [
    {
      id: "media",
      name: "媒体助理",
      name_en: "Media",
      icon: "💬",
      enabled: true,
      default_capsule_id: "apec",
      capsules: [
        {
          id: "shenzhen",
          name: "深圳动态",
          name_en: "Shenzhen",
          icon: "✨",
          enabled: true,
          templates: [
            {
              id: "brief",
              title: "深圳要闻速览",
              title_en: "Brief",
              prompt: "根据完整材料整理深圳要闻，并列出来源和待核实事项。",
              prompt_en: "Summarize Shenzhen news with sources.",
            },
          ],
        },
        {
          id: "apec",
          name: "APEC专题",
          name_en: "APEC",
          icon: "✨",
          enabled: true,
          templates: [
            {
              id: "daily",
              title: "会议日报",
              title_en: "Daily",
              prompt: "根据我提供的APEC会议材料，整理议程、声明和待核实事项。",
              prompt_en: "Summarize the APEC agenda and statements.",
            },
          ],
        },
      ],
    },
    {
      id: "news",
      name: "新闻采编",
      name_en: "News",
      icon: "📰",
      enabled: true,
      default_capsule_id: "writing",
      capsules: [
        {
          id: "writing",
          name: "稿件写作",
          name_en: "Writing",
          icon: "✨",
          enabled: true,
          templates: [
            {
              id: "write",
              title: "撰写新闻稿",
              title_en: "Write",
              prompt: "根据提供的采访材料撰写新闻稿，不得编造事实。",
              prompt_en: "Write a news story from the supplied material.",
            },
          ],
        },
      ],
    },
  ],
};
