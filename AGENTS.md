# Repository Guidelines for Agents

## Overview

`ursabits` (`https://ursabits.dev`) is a bilingual (EN default `/`, ZH `/zh/`) static blog built on Astro 7, Tailwind CSS v4, Pagefind, and a customized AstroPaper layout.

## Commands & Verification

- Package manager: `pnpm` (`packageManager` pinned in `package.json`).
- Dev server: `pnpm dev` (do not leave background preview/dev servers running after verification).
- Before finishing code or content changes, run:

```bash
pnpm format && pnpm lint && pnpm build
```

- `pnpm build` runs `astro check`, builds static HTML/assets to `dist/`, and rebuilds the bilingual Pagefind index.

## Content & Architecture Conventions

- **Bilingual posts** live in `src/content/posts/`:
  - English (default): `<slug>.md` with `lang: "en"`
  - Chinese pair: `<slug>.zh.md` with `lang: "zh"` (matching `<slug>` links the two locales via the header switcher and `hreflang`)
  - Single-language posts are supported and automatically surface in both locales with a fallback notice.
  - Subdirectories map into URLs unless prefixed with `_` (ignored in slugs).
- **Categories** support arbitrary nesting via `"Parent/Child/Leaf"` or string arrays in frontmatter (`category`).
- **Local assets only**: store post images under `src/assets/images/<topic>/` and reference them via relative paths. Never hotlink external image, font, or CSS CDNs.
- **Fonts & OG images**:
  - `site.description` and `site.author` in `astro-paper.config.ts` must remain Latin-only because Satori renders `/og.png` with `Google Sans Code`.
  - Per-post dynamic OG PNG generation skips non-ASCII titles (falling back to `/og.png`) to prevent missing-glyph boxes.
- **LaTeX math**: KaTeX is self-hosted (`remark-math` + `rehype-katex`). Avoid wrapping inline math with subscripts (`_`) inside Markdown bold (`**...**`), as Prettier may escape `_` into `\_`.
- **Copy style**: Keep prose concise, understated, and natural in both languages — write Chinese natively rather than translating English literally.

## Git Commit Conventions

- Follow **Conventional Commits**: `<type>(<optional-scope>): <short description>` (e.g. `feat(i18n): add zh locale switcher`, `docs(posts): add cpu gemm write-up`, `chore: clean up template files`).
- Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `chore`, `ci`.
- **Single-line subject only**: concise, lowercase imperative, no trailing period.
- **No commit body**: never add multi-line descriptions, explanations, or bullet lists below the subject line.
- **No trailers**: never include `Co-Authored-By`, `Signed-off-by`, or any AI/tool attribution trailers.
