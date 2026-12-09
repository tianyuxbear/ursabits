---
title: "UrsaBits: Stack, Deployment & Writing SOP"
pubDatetime: 2026-12-09T09:30:00Z
featured: false
draft: false
lang: "en"
category: "Tech/Blog"
tags:
  - astro
  - blog
  - cloudflare
  - i18n
description: "A self-contained engineering note and publishing handbook for UrsaBits (ursabits.dev): domain & Cloudflare Pages setup, site architecture, EN/ZH bilingual conventions, URL mapping, and local writing SOP."
---

Migrating from Hexo to **Astro + AstroPaper** cut both local build times and page load latency by an order of magnitude. This post documents how **UrsaBits** (`ursabits.dev`) is built and serves as a self-contained handbook for writing and maintaining the site.

## 1. Domain & Zero-Server Deployment

A static blog does not need a VPS. Storing source on GitHub and delegating builds to a static host eliminates server renewals, Nginx setup, and TLS maintenance.

### Domain Choice & Registration

- **Name**: **`ursabits.dev`** — `Ursa` references Ursa Major/Minor (echoing my Chinese name, 熊 · 天宇), `Bits` bridges low-level binary bits and bits of life, and `.dev` enforces HTTPS natively.
- **Registrar**: **Cloudflare Registrar** offers at-cost transparent renewals, free WHOIS privacy, and native integration with Cloudflare Pages in a single dashboard.

### GitHub Pages vs. Cloudflare Pages

| Dimension       | GitHub Pages               | Cloudflare Pages (Used)               |
| --------------- | -------------------------- | ------------------------------------- |
| Repo visibility | Public only (free tier)    | Public & private free                 |
| Build pipeline  | Custom GitHub Actions YAML | Built-in Git integration              |
| Delivery        | Regional variance          | Global edge CDN                       |
| Custom domain   | Manual DNS + `CNAME`       | One-click DNS + TLS in same dashboard |

**Cloudflare Pages Settings:**

- **Build command**: `pnpm build` (committing `pnpm-lock.yaml` lets Cloudflare Pages auto-detect `pnpm`)
- **Build output directory**: `dist`
- **Environment variable**: `NODE_VERSION = 24` (Astro 7 requires Node `>= 22.23.4`)
- After the first deploy, bind `ursabits.dev` under **Custom domains** to provision DNS and HTTPS automatically.

## 2. Stack & Built-In Features

Built on **Astro 7 + AstroPaper 7 + Tailwind CSS v4 + pnpm**, fully static and self-contained (zero external font or image CDNs), shipping only minimal client scripts for theme toggling and the image lightbox:

- **Dark by default**: Opens in deep slate-navy + warm amber, with a light/dark toggle in the header.
- **Self-hosted fonts**: Latin & code render in **`Google Sans Code`**; Chinese renders in **`LXGW WenKai Screen`** (GB screen edition split into 95 `unicode-range` `.woff2` subsets loaded on demand — 0 KB Chinese font overhead on pure English pages).
- **Math & code**: Self-hosted **KaTeX** (`$...$` inline, `$$...$$` block) and dual-theme Shiki highlighting with copy buttons.
- **Writing ergonomics**: Obsidian-style callouts (`> [!info]`, `> [!tip]`, `> [!success]`, `> [!warning]`) and automatic `h2` / `h3` sidebar TOC.
- **Local media & discovery**: Images live in the repo, auto-optimize to hashed WebP with click-to-zoom lightbox; Pagefind builds offline `en` and `zh` search indexes; RSS feeds live at `/rss.xml` and `/zh/rss.xml`.

## 3. Content Views & How They Relate

Every view reads from the same post collection and differs only by filtering, sort key, and grouping:

| View             | Route          | Scope                    | Sort / Grouping                                                 | Limit / Pagination   |
| ---------------- | -------------- | ------------------------ | --------------------------------------------------------------- | -------------------- |
| **Featured**     | Home (top)     | `featured: true` only    | `modDatetime ?? pubDatetime` desc                               | All shown            |
| **Recent Posts** | Home (bottom)  | `featured !== true` only | `modDatetime ?? pubDatetime` desc                               | Top `perIndex` (5)   |
| **Posts**        | `/posts/`      | All published posts      | `modDatetime ?? pubDatetime` desc                               | `perPage` (6) / page |
| **Archives**     | `/archives/`   | All published posts      | Strictly **Year → Month** via `pubDatetime`                     | None (full list)     |
| **Categories**   | `/categories/` | All published posts      | **Multi-level tree** via `category`; parents aggregate children | 6 / page             |
| **Tags**         | `/tags/`       | All published posts      | Flat cross-cutting index via `tags`                             | 6 / page             |

Three core rules:

1. **Mutual exclusion on Home**: `Featured` and `Recent Posts` never duplicate a post; `/posts/` and `/archives/` always include every published post.
2. **Updating older posts**: Setting `modDatetime` floats a post upward in `Posts` and Home, while `Archives` keeps it anchored to its original `pubDatetime`.
3. **Categories vs. Tags**: `Categories` form a single hierarchical path per post (e.g. `/categories/tech/` aggregates both `Tech/Blog` and `Tech/HPC/CPU`, with clickable segments in cards and breadcrumbs); `Tags` link cross-cutting topics (`CUDA`, `SIMD`, `Astro`).

## 4. Bilingual & Single-Language Conventions

The site mirrors **default unprefixed English (`/`)** and **Chinese (`/zh/`)**, with an in-place **`中 / EN`** switcher in the header.

### Three Authoring Modes

| Mode                 | File Layout                             | English Side (`/`)               | Chinese Side (`/zh/`)            |
| -------------------- | --------------------------------------- | -------------------------------- | -------------------------------- |
| **Paired bilingual** | `slug.md` + `slug.zh.md` in same folder | EN post + `阅读中文版` link      | ZH post + `Read in English` link |
| **Chinese-only**     | Single `slug.md` (`lang: "zh"`)         | Fallback + `中文` badge & notice | Native                           |
| **English-only**     | Single `slug.md` (`lang: "en"`)         | Native                           | Fallback + `EN` badge & notice   |

### Language Detection & Upgrading Single-Language Posts

- **Resolution priority**: Frontmatter `lang` (recommended) → filename suffix (`*.zh.md` / `*.en.md`) → CJK characters in title → default `en`.
- **Zero-breakage upgrade**: Start a Chinese-only post as `slug.md` with `lang: "zh"`. If you add an English translation later, rename the Chinese file to `slug.zh.md` and create `slug.md` — public URLs stay identical.

> [!info]
> For paired bilingual posts, keep `pubDatetime`, `category`, and `tags` aligned across both files so the category tree, archive counts, and pagination stay symmetric across locales.

## 5. Directory Nesting, `_` Prefixes & URL Mapping

Posts live under `src/content/posts/` with arbitrary folder nesting:

| Source Path (under `src/content/posts/`) | English URL              | Chinese URL                 | Rule                                                               |
| ---------------------------------------- | ------------------------ | --------------------------- | ------------------------------------------------------------------ |
| `my-post.md` + `my-post.zh.md`           | `/posts/my-post/`        | `/zh/posts/my-post/`        | Paired canonical slug; `.zh` stripped                              |
| `hpc/cpu/matmul.md`                      | `/posts/hpc/cpu/matmul/` | `/zh/posts/hpc/cpu/matmul/` | Regular folders become URL segments                                |
| `_hpc/_cpu/matmul.md`                    | `/posts/matmul/`         | `/zh/posts/matmul/`         | **`_`-prefixed folder**: local grouping only, **omitted from URL** |
| `_scratch.md`                            | Not built                | Not built                   | **`_`-prefixed file**: ignored completely                          |

> [!tip]
> Prefix local organization folders with `_` (e.g. `_hpc/`, `_life/`) to keep the repo tidy while keeping public URLs short, flat, and immune to future folder moves.

**Local images**: Place post images in `src/assets/images/<slug>/`. Prefer relative paths in Markdown and `ogImage` (`../../assets/images/<slug>/fig.png` from `posts/` root, adding `../` per extra subfolder) so local editors like VS Code and Typora preview them natively; `@/assets/images/<slug>/fig.png` also works regardless of nesting depth.

## 6. Frontmatter Reference

Ready-to-paste template (optional fields commented out so builds never fail on placeholder paths):

```yaml
---
title: "Post Title"
pubDatetime: 2026-12-09T09:30:00Z
# modDatetime: 2026-12-10T08:00:00Z
featured: false
draft: false
lang: "en"
category: "Tech/Blog"
tags:
  - astro
  - blog
# ogImage: "../../assets/images/<slug>/cover.jpg"
description: "1–2 sentence summary for cards, RSS, and SEO."
---
```

| Field                      | Required | Default           | Notes                                                                                                                  |
| -------------------------- | -------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `title` / `description`    | Yes      | —                 | Title and summary                                                                                                      |
| `pubDatetime`              | Yes      | —                 | Initial publish date (UTC ISO 8601, displayed in `Asia/Shanghai`; future dates auto-hide in production until that day) |
| `modDatetime`              | No       | —                 | Update timestamp; sorts earlier in `Posts` and displays `Updated`                                                      |
| `featured` / `draft`       | No       | `false`           | Pin to `Featured` / hide in production (visible in `pnpm dev`)                                                         |
| `lang`                     | No       | Auto-inferred     | `"en"` or `"zh"`                                                                                                       |
| `category`                 | No       | `"Uncategorized"` | Single `"Life"`, nested `"Tech/HPC/CPU"`, or `["Tech", "Blog"]`                                                        |
| `tags`                     | No       | `["others"]`      | Tag list                                                                                                               |
| `ogImage`                  | No       | Auto-generated    | Local social share cover; EN titles auto-generate cards, CJK falls back to `/og.png`                                   |
| `hideToc` / `hideEditPost` | No       | `false`           | Per-post TOC / Edit link toggles                                                                                       |

## 7. Local Writing & Publishing SOP

Prerequisites: **Node.js `>= 22.23.4`**, **`pnpm`**, and **Git**. Daily publishing takes 5 steps:

1. **Create post file(s) & image folder**: Add `<slug>.md` (plus `<slug>.zh.md` if bilingual) under `src/content/posts/` (or an `_xxx/` subfolder); put images in `src/assets/images/<slug>/`.
2. **Fill frontmatter & draft content**: Start body headings at `##` (reserving `#` for the post title so TOC stays aligned); keep `draft: true` while writing.
3. **Preview locally**:

   ```bash
   pnpm dev
   ```

   Inspect `http://localhost:4321` (EN) and `http://localhost:4321/zh/` (ZH) for typography, math, images, and category paths. Note: Pagefind search indexes refresh only during `pnpm build`, so new posts won't appear in local `/search/` until you run a build.

4. **Verify before pushing (recommended for long posts or config changes)**:

   ```bash
   pnpm format && pnpm lint && pnpm build
   ```

   Runs Prettier, ESLint, `astro check`, static build, WebP optimization, and bilingual Pagefind indexing.

5. **Push to deploy**: Set `draft: false`, commit, and push — Cloudflare Pages rebuilds and publishes to `https://ursabits.dev` in ~30–60s:

   ```bash
   git add .
   git commit -m "docs(posts): add <slug>"
   git push
   ```

**Maintenance shortcuts**: Edit `astro-paper.config.ts` at the repo root for site metadata, pagination limits, and social links; edit `src/content/pages/about.md` and `about.zh.md` for the bilingual About pages.
