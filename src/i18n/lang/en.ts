import type { UIStrings } from "../types";

export default {
  site: {
    description: "Notes on MLSys, LLM inference, kernels, and AI systems.",
    rssTitle: "UrsaBits",
  },
  nav: {
    home: "Home",
    posts: "Posts",
    categories: "Categories",
    tags: "Tags",
    tools: "Tools",
    about: "About",
    archives: "Archives",
    search: "Search",
  },
  post: {
    publishedAt: "Published at",
    updatedAt: "Updated",
    sharePostIntro: "Share this post:",
    sharePostOn: "Share this post on {{platform}}",
    sharePostViaEmail: "Share this post via email",
    tagLabel: "Tags",
    backToTop: "Back to top",
    tableOfContents: "Table of contents",
    goBack: "Go back",
    editPage: "Edit page",
    previousPost: "Previous Post",
    nextPost: "Next Post",
    fallbackToZh: "This post is currently available in Chinese only.",
    fallbackToEn: "This post is currently available in English only.",
    readInOtherLang: "阅读中文版",
    langBadgeEn: "EN",
    langBadgeZh: "中文",
  },
  pagination: {
    prev: "Prev",
    next: "Next",
    page: "Page",
  },
  home: {
    heroBio:
      "Hi, I'm Lucas (Tianyu Xiong). I work on MLSys — mainly LLM inference and kernels, with an eye on post-training and large-scale AI clusters. Mostly engineering notes, sometimes life.",
    heroTagline:
      "Ursa — the bear in the sky (熊 · 天宇); Bits — binary bits & bits of life.",
    socialLinks: "Social Links",
    featured: "Featured",
    recentPosts: "Recent Posts",
    allPosts: "All Posts",
  },
  footer: {
    owner: "Lucas",
  },
  pages: {
    categoryTitle: "Category",
    categoryDesc: "All the articles in the category",

    categoriesTitle: "Categories",
    categoriesDesc: "Browse posts by category.",
    subcategories: "Subcategories",

    tagTitle: "Tag",
    tagDesc: "All the articles with the tag",

    tagsTitle: "Tags",
    tagsDesc: "All the tags used in posts.",

    postsTitle: "Posts",
    postsDesc: "All the articles I've posted.",

    archivesTitle: "Archives",
    archivesDesc: "All the articles I've archived.",

    searchTitle: "Search",
    searchDesc: "Search any article ...",
  },
  a11y: {
    skipToContent: "Skip to content",
    skipTableOfContents: "Skip table of contents",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    toggleTheme: "Toggle theme",
    switchLanguage: "Switch to Chinese",
    searchPlaceholder: "Search posts...",
    noResults: "No results found",
    goToPreviousPage: "Go to previous page",
    goToNextPage: "Go to next page",
  },
  notFound: {
    title: "404 Not Found",
    message: "Page Not Found",
    goHome: "Go back home",
  },
} satisfies UIStrings;
