import type { UIStrings } from "../types";

export default {
  site: {
    description:
      "熊天宇（Lucas）的个人博客 — MLSys、大模型推理、算子与 AI 系统笔记。",
    rssTitle: "UrsaBits (中文)",
  },
  nav: {
    home: "首页",
    posts: "文章",
    categories: "分类",
    tags: "标签",
    tools: "工具",
    about: "关于",
    archives: "归档",
    search: "搜索",
  },
  post: {
    publishedAt: "发布于",
    updatedAt: "更新于",
    sharePostIntro: "分享这篇文章：",
    sharePostOn: "分享到 {{platform}}",
    sharePostViaEmail: "通过邮件分享",
    tagLabel: "标签",
    backToTop: "回到顶部",
    tableOfContents: "文章目录",
    goBack: "返回",
    editPage: "编辑此页",
    previousPost: "上一篇",
    nextPost: "下一篇",
    fallbackToZh: "本文目前仅提供中文版本。",
    fallbackToEn: "本文目前仅提供英文版本。",
    readInOtherLang: "Read in English",
    langBadgeEn: "EN",
    langBadgeZh: "中文",
  },
  pagination: {
    prev: "上一页",
    next: "下一页",
    page: "第",
  },
  home: {
    heroBio:
      "你好，我是熊天宇（Lucas）。平时做 MLSys，重心在大模型推理和算子，也关注后训练与大规模 AI 集群。这里留些技术笔记，偶尔写写日常。",
    heroTagline:
      "Ursa — 挂在天宇之上的熊（熊 · 天宇）；Bits — 二进制比特与生活点滴。",
    socialLinks: "社交链接",
    featured: "精选文章",
    recentPosts: "最新文章",
    allPosts: "全部文章",
  },
  footer: {
    owner: "Lucas",
  },
  pages: {
    categoryTitle: "分类",
    categoryDesc: "当前分类下的全部文章：",

    categoriesTitle: "分类",
    categoriesDesc: "按分类浏览全部文章。",
    subcategories: "子分类",

    tagTitle: "标签",
    tagDesc: "包含该标签的全部文章：",

    tagsTitle: "标签",
    tagsDesc: "文章中使用的全部标签。",

    postsTitle: "文章",
    postsDesc: "这里收录了所有已发布的文章。",

    archivesTitle: "归档",
    archivesDesc: "按发布时间整理的全部文章。",

    searchTitle: "搜索",
    searchDesc: "搜索任意文章内容 ...",
  },
  a11y: {
    skipToContent: "跳转到正文",
    skipTableOfContents: "跳过目录",
    openMenu: "打开菜单",
    closeMenu: "关闭菜单",
    toggleTheme: "切换明暗主题",
    switchLanguage: "Switch to English",
    searchPlaceholder: "搜索文章...",
    noResults: "未找到相关结果",
    goToPreviousPage: "上一页",
    goToNextPage: "下一页",
  },
  notFound: {
    title: "404 页面未找到",
    message: "找不到该页面",
    goHome: "返回首页",
  },
} satisfies UIStrings;
