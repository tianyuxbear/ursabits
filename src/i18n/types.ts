export interface UIStrings {
  site: {
    description: string;
    rssTitle: string;
  };
  nav: {
    home: string;
    posts: string;
    categories: string;
    tags: string;
    tools: string;
    about: string;
    archives: string;
    search: string;
  };
  post: {
    publishedAt: string;
    updatedAt: string;
    sharePostIntro: string;
    sharePostOn: string;
    sharePostViaEmail: string;
    tagLabel: string;
    backToTop: string;
    /** Optional until v8, so older locale files still type-check. */
    tableOfContents?: string;
    goBack: string;
    editPage: string;
    previousPost: string;
    nextPost: string;
    fallbackToZh: string;
    fallbackToEn: string;
    readInOtherLang: string;
    langBadgeEn: string;
    langBadgeZh: string;
  };
  pagination: {
    prev: string;
    next: string;
    page: string;
  };
  home: {
    heroBio: string;
    heroTagline: string;
    socialLinks: string;
    featured: string;
    recentPosts: string;
    allPosts: string;
  };
  footer: {
    owner: string;
  };
  pages: {
    categoryTitle: string;
    categoryDesc: string;

    categoriesTitle: string;
    categoriesDesc: string;
    subcategories: string;

    tagTitle: string;
    tagDesc: string;

    tagsTitle: string;
    tagsDesc: string;

    postsTitle: string;
    postsDesc: string;

    archivesTitle: string;
    archivesDesc: string;

    searchTitle: string;
    searchDesc: string;
  };
  a11y: {
    skipToContent: string;
    /** Optional until v8, so older locale files still type-check. */
    skipTableOfContents?: string;
    openMenu: string;
    closeMenu: string;
    toggleTheme: string;
    switchLanguage: string;
    searchPlaceholder: string;
    noResults: string;
    goToPreviousPage: string;
    goToNextPage: string;
  };
  notFound: {
    title: string;
    message: string;
    goHome: string;
  };
}
