import { defineAstroPaperConfig } from "./src/types/config";

export default defineAstroPaperConfig({
  site: {
    url: "https://ursabits.dev/",
    title: "UrsaBits",
    description: "Notes on MLSys, LLM inference, kernels, and AI systems.",
    author: "Lucas",
    profile: "https://github.com/tianyuxbear",
    lang: "en",
    timezone: "Asia/Shanghai",
    dir: "ltr",
  },
  posts: {
    perPage: 6,
    perIndex: 5,
  },
  features: {
    lightAndDarkMode: true,
    dynamicOgImage: true,
    showArchives: true,
    showBackButton: true,
    editPost: {
      enabled: true,
      url: "https://github.com/tianyuxbear/ursabits/edit/main/",
    },
    search: "pagefind",
    toc: true,
  },
  socials: [
    { name: "github", url: "https://github.com/tianyuxbear" },
    { name: "x", url: "https://x.com/tianyuxbear" },
    { name: "linkedin", url: "https://www.linkedin.com/in/tianyuxbear/" },
    { name: "mail", url: "mailto:tianyuxbear@gmail.com" },
  ],
  shareLinks: [
    { name: "x", url: "https://x.com/intent/post?url=" },
    { name: "telegram", url: "https://t.me/share/url?url=" },
    { name: "mail", url: "mailto:?subject=See%20this%20post&body=" },
  ],
});
