import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import { getPostUrl } from "@/utils/getPostPaths";
import { resolvePostsForLocale } from "@/utils/i18nPosts";
import { useTranslations } from "@/i18n";
import config from "@/config";

export async function GET() {
  const posts = await getCollection("posts");
  const sortedPosts = resolvePostsForLocale(posts, "zh").map(item => item.post);
  const t = useTranslations("zh");

  return rss({
    title: t.site.rssTitle,
    description: t.site.description,
    site: config.site.url,
    items: sortedPosts.map(({ data, id, filePath }) => ({
      link: getPostUrl(id, filePath, "zh"),
      title: data.title,
      description: data.description,
      pubDate: new Date(data.modDatetime ?? data.pubDatetime),
    })),
  });
}
