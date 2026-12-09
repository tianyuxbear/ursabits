import { getCollection, type CollectionEntry } from "astro:content";
import { getRelativeLocaleUrl } from "astro:i18n";
import type { GetStaticPathsOptions, Page } from "astro";
import { getPostSlug } from "./getPostPaths";
import {
  getAllCategoryNodes,
  postMatchesCategoryPath,
  type CategoryNode,
} from "./getUniqueCategories";
import { getUniqueTags } from "./getUniqueTags";
import { resolvePostsForLocale, type SiteLocale } from "./i18nPosts";
import { slugifyAll } from "./slugify";
import config from "@/config";

export async function buildPostsPaginatedPaths(
  paginate: GetStaticPathsOptions["paginate"],
  locale: SiteLocale
) {
  const posts = await getCollection("posts", ({ data }) => !data.draft);
  const resolved = resolvePostsForLocale(posts, locale).map(item => item.post);
  return paginate(resolved, { pageSize: config.posts.perPage });
}

export async function buildPostDetailPaths(locale: SiteLocale) {
  const posts = await getCollection("posts");
  const resolved = resolvePostsForLocale(posts, locale);

  return resolved.map((item, index) => ({
    params: { slug: getPostSlug(item.post.id, item.post.filePath) },
    props: {
      post: item.post,
      actualLang: item.actualLang,
      isFallback: item.isFallback,
      hasTranslation: item.hasTranslation,
      prevPost:
        index < resolved.length - 1
          ? {
              id: resolved[index + 1].post.id,
              title: resolved[index + 1].post.data.title,
              filePath: resolved[index + 1].post.filePath,
            }
          : null,
      nextPost:
        index > 0
          ? {
              id: resolved[index - 1].post.id,
              title: resolved[index - 1].post.data.title,
              filePath: resolved[index - 1].post.filePath,
            }
          : null,
    },
  }));
}

export async function buildTagPaths(
  paginate: GetStaticPathsOptions["paginate"],
  locale: SiteLocale
) {
  const posts = await getCollection("posts", ({ data }) => !data.draft);
  const resolvedPosts = resolvePostsForLocale(posts, locale).map(
    item => item.post
  );
  const tags = getUniqueTags(resolvedPosts);

  return tags.flatMap(({ tag, tagName }) => {
    const tagPosts = resolvedPosts.filter(({ data }) =>
      slugifyAll(data.tags).includes(tag)
    );

    return paginate(tagPosts, {
      params: { tag },
      props: { tagName },
      pageSize: config.posts.perPage,
    });
  });
}

export async function buildCategoryPaths(locale: SiteLocale) {
  const posts = await getCollection("posts", ({ data }) => !data.draft);
  const resolvedPosts = resolvePostsForLocale(posts, locale).map(
    item => item.post
  );
  const categoryNodes = getAllCategoryNodes(resolvedPosts);
  const pageSize = config.posts.perPage;

  const paths: Array<{
    params: { slug: string };
    props: { page: Page<CollectionEntry<"posts">>; node: CategoryNode };
  }> = [];

  for (const node of categoryNodes) {
    const categoryPosts = resolvedPosts.filter(post =>
      postMatchesCategoryPath(post, node.path)
    );
    const total = categoryPosts.length;
    const lastPage = Math.max(1, Math.ceil(total / pageSize));

    const pageHref = (pageNum: number) =>
      getRelativeLocaleUrl(
        locale,
        pageNum === 1
          ? `categories/${node.path}/`
          : `categories/${node.path}/page/${pageNum}/`
      );

    for (let currentPage = 1; currentPage <= lastPage; currentPage++) {
      const start = (currentPage - 1) * pageSize;
      const end = Math.min(start + pageSize - 1, total - 1);
      const data = categoryPosts.slice(start, start + pageSize);

      const page: Page<CollectionEntry<"posts">> = {
        data,
        start,
        end,
        size: pageSize,
        total,
        currentPage,
        lastPage,
        url: {
          current: pageHref(currentPage),
          prev: currentPage > 1 ? pageHref(currentPage - 1) : undefined,
          next: currentPage < lastPage ? pageHref(currentPage + 1) : undefined,
          first: pageHref(1),
          last: pageHref(lastPage),
        },
      };

      paths.push({
        params: {
          slug:
            currentPage === 1 ? node.path : `${node.path}/page/${currentPage}`,
        },
        props: {
          page,
          node,
        },
      });
    }
  }

  return paths;
}
