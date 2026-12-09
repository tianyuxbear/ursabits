import type { CollectionEntry } from "astro:content";
import { getRelativeLocaleUrl } from "astro:i18n";
import { getPostSlugPath } from "./getPostPaths";
import { postFilter } from "./postFilter";
import { stripBase, stripLocale } from "./withBase";

export type SiteLocale = "en" | "zh";

export const SUPPORTED_LOCALES: readonly SiteLocale[] = ["en", "zh"] as const;

export type LocalizedPost = {
  post: CollectionEntry<"posts">;
  canonicalSlug: string;
  actualLang: SiteLocale;
  isFallback: boolean;
  hasTranslation: boolean;
};

const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const FILE_LANG_RE = /\.(en|zh)\.(md|mdx)$/i;

export function normalizeLocale(locale: string | undefined): SiteLocale {
  return locale === "zh" ? "zh" : "en";
}

/**
 * Determines the written language of a post:
 * 1. Explicit frontmatter `lang: "en" | "zh"`
 * 2. Filename suffix `*.zh.md` / `*.en.md`
 * 3. Presence of CJK characters in title
 * 4. Defaults to `"en"`
 */
export function getPostLang(post: CollectionEntry<"posts">): SiteLocale {
  if (post.data.lang === "zh" || post.data.lang === "en") {
    return post.data.lang;
  }

  const fileMatch = post.filePath?.match(FILE_LANG_RE);
  if (fileMatch) {
    return fileMatch[1].toLowerCase() === "zh" ? "zh" : "en";
  }

  if (CJK_RE.test(post.data.title)) {
    return "zh";
  }

  return "en";
}

/**
 * Groups posts by canonical slug and selects the best version for `locale`.
 *
 * - Prefers the version written in `locale` when available.
 * - Falls back to the alternate language when only a single-language version
 *   exists (setting `isFallback: true` so the UI can display a subtle badge).
 * - Filters out drafts/scheduled posts via `postFilter()` and sorts by
 *   `modDatetime ?? pubDatetime` descending.
 */
export function resolvePostsForLocale(
  posts: CollectionEntry<"posts">[],
  locale: SiteLocale
): LocalizedPost[] {
  const grouped = new Map<
    string,
    Partial<Record<SiteLocale, CollectionEntry<"posts">>>
  >();

  for (const post of posts.filter(postFilter)) {
    const slug = getPostSlugPath(post.id, post.filePath);
    const lang = getPostLang(post);
    const entry = grouped.get(slug) ?? {};
    if (!entry[lang]) {
      entry[lang] = post;
    }
    grouped.set(slug, entry);
  }

  const resolved: LocalizedPost[] = [];
  const otherLocale: SiteLocale = locale === "en" ? "zh" : "en";

  for (const [canonicalSlug, variants] of grouped.entries()) {
    const preferred = variants[locale];
    const fallback = variants[otherLocale];
    const selected = preferred ?? fallback;
    if (!selected) continue;

    const actualLang: SiteLocale = preferred ? locale : otherLocale;
    resolved.push({
      post: selected,
      canonicalSlug,
      actualLang,
      isFallback: actualLang !== locale,
      hasTranslation: Boolean(variants.en && variants.zh),
    });
  }

  return resolved.sort(
    (a, b) =>
      Math.floor(
        new Date(b.post.data.modDatetime ?? b.post.data.pubDatetime).getTime() /
          1000
      ) -
      Math.floor(
        new Date(a.post.data.modDatetime ?? a.post.data.pubDatetime).getTime() /
          1000
      )
  );
}

/**
 * Maps any current pathname to its counterpart URL in `targetLocale`.
 * e.g. `/categories/tech/` ↔ `/zh/categories/tech/`
 */
export function getLocaleSwitchUrl(
  pathname: string,
  currentLocale: SiteLocale,
  targetLocale: SiteLocale
): string {
  const relative = stripBase(pathname);
  const logical = stripLocale(relative, currentLocale);
  const cleanPath = logical.replace(/^\/+/, "");
  return getRelativeLocaleUrl(targetLocale, cleanPath);
}
