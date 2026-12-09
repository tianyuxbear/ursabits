# UrsaBits

Personal technical blog of Lucas (Tianyu Xiong) — hosted at [ursabits.dev](https://ursabits.dev).

Notes on MLSys (LLM inference, kernels, post-training, and large-scale AI systems), plus occasional thoughts on life.

## Features

- **Bilingual (EN / ZH)**: English default at `/`, Chinese mirror at `/zh/`, with single-language fallback and `hreflang` links
- **Nested Categories**: Multi-level `category` paths (e.g. `Tech/HPC/CPU`) alongside `Tags`, `Archives`, and `Featured` / `Recent Posts`
- **Self-Hosted Fonts & Math**: `Google Sans Code` + self-hosted `LXGW WenKai Screen`, plus local KaTeX rendering
- **Static Search**: Bilingual Pagefind index generated at build time
- **Dark-First Theme**: Slate-navy (`#212737`) + amber (`#ff6b01`) default dark mode with light toggle
- **Dynamic OG Images**: Auto-generated site `/og.png` and per-post social cards

## Structure

```text
├── astro-paper.config.ts   # Site metadata, socials, pagination, feature flags
├── astro.config.ts         # Astro, i18n, fonts, KaTeX, Shiki, sitemap
├── public/
│   └── favicon.svg         # Ursa Major constellation favicon
└── src/
    ├── assets/images/      # Local post images (no remote hotlinks)
    ├── content/
    │   ├── pages/          # about.md & about.zh.md
    │   └── posts/          # Posts (<slug>.md for EN, <slug>.zh.md for ZH)
    ├── i18n/               # UI strings (en.ts, zh.ts)
    ├── pages/              # Thin route wrappers (/ and /zh/)
    └── views/              # Shared locale-aware page views
```

## Commands

| Command        | Action                                                                |
| -------------- | --------------------------------------------------------------------- |
| `pnpm install` | Install dependencies                                                  |
| `pnpm dev`     | Start local dev server (`http://localhost:4321`)                      |
| `pnpm format`  | Format code and markdown with Prettier                                |
| `pnpm lint`    | Run ESLint                                                            |
| `pnpm build`   | Run `astro check`, build static output to `dist/`, and index Pagefind |
| `pnpm preview` | Preview the production build locally                                  |

## Credits

Built with [Astro](https://astro.build/) and customized from [AstroPaper](https://github.com/satnaing/astro-paper) (MIT License).
