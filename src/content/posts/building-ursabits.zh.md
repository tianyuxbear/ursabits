---
title: "UrsaBits 建站与写作 SOP"
pubDatetime: 2026-12-09T09:30:00Z
featured: false
draft: false
lang: "zh"
category: "Tech/Blog"
tags:
  - astro
  - blog
  - cloudflare
  - i18n
description: "UrsaBits（ursabits.dev）的建站笔记与日常维护手册：域名与 Cloudflare Pages 部署、技术栈、六大内容视图、中英双语组织规范、目录与 URL 映射及本地发布 SOP。"
---

从 Hexo 迁到 **Astro + AstroPaper** 后，本地构建和首屏加载都快了一个量级。这篇笔记记录 **UrsaBits**（`ursabits.dev`）的搭建方案，同时作为后续写文与维护的自包含速查手册。

## 1. 域名与零服务器部署

纯静态博客不需要买 VPS，直接走「**GitHub 存源码 + 托管平台自动构建**」链路，省去服务器续费、Nginx 和证书运维。

### 域名选择与注册

- **域名含义**：**`ursabits.dev`** 中，`Ursa` 取自大熊/小熊座，呼应中文名「熊 · 天宇」；`Bits` 兼指底层比特与生活碎片；`.dev` 原生强制 HTTPS。
- **注册商**：选 **Cloudflare Registrar**，按成本价透明续费、自带免费 WHOIS 隐私保护，且与 Cloudflare Pages 同后台无缝打通。

### GitHub Pages vs. Cloudflare Pages

| 维度       | GitHub Pages          | Cloudflare Pages（采用）     |
| ---------- | --------------------- | ---------------------------- |
| 仓库权限   | 免费版仅公开库        | 公开 / 私有库均免费          |
| 构建方式   | 需手写 GitHub Actions | 关联 GitHub 仓库开箱自动构建 |
| 访问速度   | 偶发跨区抖动          | 全球边缘 CDN，更稳更快       |
| 自定义域名 | 手动配 DNS 与 `CNAME` | 同后台一键自动配 DNS + HTTPS |

**Cloudflare Pages 关键配置：**

- **Build command**：`pnpm build`（仓库提交 `pnpm-lock.yaml` 后会自动识别 `pnpm`）
- **Build output directory**：`dist`
- **Environment variable**：`NODE_VERSION = 24`（Astro 7 要求 Node `>= 22.23.4`）
- 首次部署完成后，在 **Custom domains** 添加 `ursabits.dev` 即可自动签发证书并生效，静态托管在海外节点无需国内 ICP 备案。

## 2. 技术栈与内置特性

底层采用 **Astro 7 + AstroPaper 7 + Tailwind CSS v4 + pnpm**，全站静态构建、资源完全自包含（无外部字体或图床 CDN 依赖），默认只加载主题切换、灯箱等极少量前端脚本：

- **默认暗色**：首次访问进入深青灰 + 暖橙暗色模式，右上角保留明暗切换。
- **自托管字体**：英文与代码用 **`Google Sans Code`**；中文用 **`LXGW WenKai Screen`**（霞鹜文楷国标简体屏幕阅读版），按 `unicode-range` 拆分为 95 个 `.woff2` 分片按需拉取，纯英文页零中文字体开销。
- **公式与代码**：自托管 **KaTeX**（行内 `$...$`、块级 `$$...$$`），Shiki 双主题高亮与一键复制。
- **排版与目录**：支持 Obsidian 风格提示块（`> [!info]` / `> [!tip]` / `> [!success]` / `> [!warning]`），自动基于 `h2` / `h3` 生成侧边栏 TOC。
- **图片与检索**：图片存放在本地，构建时自动转 WebP 并支持点击灯箱缩放；Pagefind 自动生成中英双语离线搜索索引，同时提供 `/rss.xml` 与 `/zh/rss.xml`。

## 3. 内容视图关系

全站所有列表都读取同一份文章集合，区别仅在于筛选条件、排序基准和分组维度：

| 视图             | 路由           | 收录范围               | 排序 / 分组规则                          | 数量 / 分页                  |
| ---------------- | -------------- | ---------------------- | ---------------------------------------- | ---------------------------- |
| **Featured**     | 首页顶部       | 仅 `featured: true`    | `modDatetime ?? pubDatetime` 倒序        | 全量展示                     |
| **Recent Posts** | 首页下部       | 仅 `featured !== true` | `modDatetime ?? pubDatetime` 倒序        | 最新 `perIndex` 篇（当前 5） |
| **Posts**        | `/posts/`      | 全部已发布文章         | `modDatetime ?? pubDatetime` 倒序        | 每页 `perPage` 篇（当前 6）  |
| **Archives**     | `/archives/`   | 全部已发布文章         | 严格按 `pubDatetime` 分 **年 → 月**      | 不分页（全量）               |
| **Categories**   | `/categories/` | 全部已发布文章         | 按 `category` 建**多级树**，父级聚合子级 | 每页 6 篇                    |
| **Tags**         | `/tags/`       | 全部已发布文章         | 按 `tags` 扁平交叉索引                   | 每页 6 篇                    |

三条核心规则：

1. **首页互斥**：`Featured` 与 `Recent Posts` 不会重复展示同一篇文章；`/posts/` 和 `/archives/` 则始终包含全量文章。
2. **更新旧文**：填写 `modDatetime` 会让文章在 `Posts` 和首页上浮，但 `Archives` 仍忠实留在首次发布的年月下。
3. **分类与标签分工**：`Categories` 表示唯一树形归属（如访问 `/categories/tech/` 会聚合 `Tech/Blog` 与 `Tech/HPC/CPU` 的全部文章，卡片和面包屑逐级可点）；`Tags` 负责跨分类的横向主题检索（如 `CUDA`、`SIMD`、`Astro`）。

## 4. 中英文双语与单语组织规则

全站采用 **默认无前缀英文（`/`）+ 中文镜像（`/zh/`）** 的双路由结构，点击右上角 **`中 / EN`** 可在任意页面一对一原地切换。

### 三种文章模式

| 模式         | 文件组织方式                      | 英文站（`/`）表现                      | 中文站（`/zh/`）表现                 |
| ------------ | --------------------------------- | -------------------------------------- | ------------------------------------ |
| **双语对照** | 同目录建 `slug.md` + `slug.zh.md` | 展示英文版，页头附 `阅读中文版`        | 展示中文版，页头附 `Read in English` |
| **仅中文**   | 单文件 `slug.md`（`lang: "zh"`）  | 兜底展示原文，卡片标 `中文` 且文首提示 | 原生展示                             |
| **仅英文**   | 单文件 `slug.md`（`lang: "en"`）  | 原生展示                               | 兜底展示原文，卡片标 `EN` 且文首提示 |

### 语言判定顺序与演进技巧

- **判定优先级**：Frontmatter `lang`（推荐显式填写） → 文件名后缀 `*.zh.md` / `*.en.md` → 标题含汉字判为 `zh` → 默认 `en`。
- **单语升级双语零断链**：单语中文推荐先写 `slug.md` + `lang: "zh"`；日后想补英文版时，只需把中文改名为 `slug.zh.md` 并新建英文 `slug.md`，线上 URL 全程不变。

> [!info]
> 写双语对照文章时，两份文件保持一致的 `pubDatetime`、`category` 和 `tags`，即可保证中英文两侧的分类树、归档计数和分页完全对称。

## 5. 目录层级、`_` 前缀与 URL 映射

文章统一放在 `src/content/posts/` 下，支持任意深度的本地子目录：

| 源文件路径（相对 `src/content/posts/`） | 英文 URL                 | 中文 URL                    | 规则说明                                   |
| --------------------------------------- | ------------------------ | --------------------------- | ------------------------------------------ |
| `my-post.md` + `my-post.zh.md`          | `/posts/my-post/`        | `/zh/posts/my-post/`        | 同名配对，`.zh` 后缀自动剥离               |
| `hpc/cpu/matmul.md`                     | `/posts/hpc/cpu/matmul/` | `/zh/posts/hpc/cpu/matmul/` | 普通目录进入 URL 路径段                    |
| `_hpc/_cpu/matmul.md`                   | `/posts/matmul/`         | `/zh/posts/matmul/`         | **`_` 开头目录**：仅本地归档，**不进 URL** |
| `_scratch.md`                           | 不生成                   | 不生成                      | **`_` 开头文件**：构建时完全忽略           |

> [!tip]
> 推荐用 `_` 前缀目录（如 `_hpc/`、`_life/`）整理本地文章：仓库目录清晰，线上 URL 又始终保持扁平短小，日后调整文件夹也不会破坏外链。

**本地图片规范**：配图统一存放在 `src/assets/images/<slug>/`。正文与 `ogImage` 优先用相对路径引用（文章在 `posts/` 根目录时写 `../../assets/images/<slug>/fig.png`，每多一层子目录补一个 `../`），方便在 VS Code / Typora 中直接预览；也可以用 `@/assets/images/<slug>/fig.png` 别名免算层级。

## 6. Frontmatter 模板与字段速查

下方模板可直接复制使用（可选字段默认注释，按需取消注释即可）：

```yaml
---
title: "文章标题"
pubDatetime: 2026-12-09T09:30:00Z
# modDatetime: 2026-12-10T08:00:00Z
featured: false
draft: false
lang: "zh"
category: "Tech/Blog"
tags:
  - astro
  - blog
# ogImage: "../../assets/images/<slug>/cover.jpg"
description: "一两句话摘要，用于文章卡片、RSS 与 SEO。"
---
```

| 字段                       | 必填 | 默认值            | 说明                                                                                                        |
| -------------------------- | ---- | ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `title` / `description`    | 是   | —                 | 标题与摘要                                                                                                  |
| `pubDatetime`              | 是   | —                 | 首次发布时间（UTC ISO 8601，页面按站点时区 `Asia/Shanghai` 显示；未来日期在生产构建中会自动隐藏至当天发布） |
| `modDatetime`              | 否   | —                 | 更新时间，填写后在 `Posts` 上浮并展示「更新于」                                                             |
| `featured` / `draft`       | 否   | `false`           | 置顶至首页 `Featured` / 草稿隐藏（仅本地 `pnpm dev` 可见）                                                  |
| `lang`                     | 否   | 自动推断          | `"en"` 或 `"zh"`                                                                                            |
| `category`                 | 否   | `"Uncategorized"` | 支持单层 `"Life"`、斜杠多层 `"Tech/HPC/CPU"` 或数组 `["Tech", "Blog"]`                                      |
| `tags`                     | 否   | `["others"]`      | 标签列表                                                                                                    |
| `ogImage`                  | 否   | 自动生成          | 本地分享封面图；不填时英文标题自动生成动态卡片，中文回退 `/og.png`                                          |
| `hideToc` / `hideEditPost` | 否   | `false`           | 单篇关闭侧边目录 / 隐藏“编辑此页”链接                                                                       |

## 7. 本地写作与发布 SOP

本地环境只需 **Node.js `>= 22.23.4` + `pnpm` + Git**，日常发文固定 5 步：

1. **新建文件与图片目录**：在 `src/content/posts/`（或 `_xxx/` 归档目录）新建 `<slug>.md`（双语则同建 `<slug>.zh.md`）；有配图则放入 `src/assets/images/<slug>/`。
2. **填写 Frontmatter 并写正文**：正文标题从 `##` 开始（`#` 留给主标题以保证 TOC 层级整齐）；未完稿先设 `draft: true`。
3. **本地实时预览**：

   ```bash
   pnpm dev
   ```

   分别查看 `http://localhost:4321`（英）与 `http://localhost:4321/zh/`（中）的排版、公式、图片与分类树。注意：Pagefind 搜索索引是在 `pnpm build` 时生成的，本地新增文章需构建一次后才会在 `/search/` 中命中。

4. **发前校验（长文或改配置建议执行）**：

   ```bash
   pnpm format && pnpm lint && pnpm build
   ```

   一次完成格式化、ESLint、类型检查、图片转 WebP 与双语搜索索引构建。

5. **推送自动上线**：确认 `draft: false` 后提交推送，Cloudflare Pages 约 30–60 秒自动构建并刷新 `https://ursabits.dev`：

   ```bash
   git add .
   git commit -m "docs(posts): add <slug>"
   git push
   ```

**日常维护入口**：站点元信息、每页篇数与社交链接统一在根目录 `astro-paper.config.ts` 修改；中英文关于页分别编辑 `src/content/pages/about.md` 与 `about.zh.md`。
