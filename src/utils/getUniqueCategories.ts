import type { CollectionEntry } from "astro:content";
import { postFilter } from "./postFilter";
import { slugifyStr } from "./slugify";

export type CategoryInput = string | string[] | undefined;

export type CategorySegment = {
  /** Display label for this segment, e.g. "AI-Infra" */
  name: string;
  /** URL slug for this segment, e.g. "ai-infra" */
  slug: string;
  /** Cumulative URL path from root, e.g. "tech/ai-infra" */
  path: string;
};

export type CategoryNode = {
  name: string;
  slug: string;
  path: string;
  fullPathNames: string[];
  /** Total published posts in this category and all descendant categories */
  count: number;
  /** Published posts placed directly at this category level */
  directCount: number;
  children: CategoryNode[];
};

/**
 * Parses a post's `category` field into ordered display names.
 * Supports both slash-delimited strings ("Tech/AI-Infra") and arrays (["Tech", "AI-Infra"]).
 */
export function parseCategoryNames(raw: CategoryInput): string[] {
  const parts = Array.isArray(raw)
    ? raw.flatMap(item => item.split("/"))
    : (raw ?? "").split("/");

  const cleaned = parts.map(part => part.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : ["Uncategorized"];
}

/**
 * Converts a post's `category` field into clickable ancestor-to-leaf segments.
 */
export function getPostCategorySegments(raw: CategoryInput): CategorySegment[] {
  const names = parseCategoryNames(raw);
  const segments: CategorySegment[] = [];
  const slugAcc: string[] = [];

  for (const name of names) {
    const slug = slugifyStr(name);
    slugAcc.push(slug);
    segments.push({
      name,
      slug,
      path: slugAcc.join("/"),
    });
  }

  return segments;
}

/**
 * Returns the full normalized category slug path for a post, e.g. "tech/ai-infra".
 */
export function getPostCategoryPath(raw: CategoryInput): string {
  const segments = getPostCategorySegments(raw);
  return segments[segments.length - 1].path;
}

/**
 * Checks whether a post belongs to `targetPath` or any nested subcategory beneath it.
 */
export function postMatchesCategoryPath(
  post: CollectionEntry<"posts">,
  targetPath: string
): boolean {
  const postPath = getPostCategoryPath(post.data.category);
  return postPath === targetPath || postPath.startsWith(`${targetPath}/`);
}

type MutableCategoryNode = Omit<CategoryNode, "children"> & {
  childrenMap: Map<string, MutableCategoryNode>;
};

function finalizeNodes(map: Map<string, MutableCategoryNode>): CategoryNode[] {
  return Array.from(map.values())
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map(({ childrenMap, ...node }) => ({
      ...node,
      children: finalizeNodes(childrenMap),
    }));
}

/**
 * Builds a recursive category tree from published posts with aggregated counts.
 */
export function getCategoryTree(
  posts: CollectionEntry<"posts">[]
): CategoryNode[] {
  const rootMap = new Map<string, MutableCategoryNode>();

  for (const post of posts.filter(postFilter)) {
    const segments = getPostCategorySegments(post.data.category);
    let currentMap = rootMap;
    const namesAcc: string[] = [];

    segments.forEach((seg, index) => {
      namesAcc.push(seg.name);
      let node = currentMap.get(seg.slug);
      if (!node) {
        node = {
          name: seg.name,
          slug: seg.slug,
          path: seg.path,
          fullPathNames: [...namesAcc],
          count: 0,
          directCount: 0,
          childrenMap: new Map(),
        };
        currentMap.set(seg.slug, node);
      }

      node.count += 1;
      if (index === segments.length - 1) {
        node.directCount += 1;
      }

      currentMap = node.childrenMap;
    });
  }

  return finalizeNodes(rootMap);
}

/**
 * Flattens the category tree into all valid category nodes (parents + leaves)
 * for static route generation.
 */
export function getAllCategoryNodes(
  posts: CollectionEntry<"posts">[]
): CategoryNode[] {
  const result: CategoryNode[] = [];

  function walk(nodes: CategoryNode[]) {
    for (const node of nodes) {
      result.push(node);
      if (node.children.length > 0) {
        walk(node.children);
      }
    }
  }

  walk(getCategoryTree(posts));
  return result;
}
