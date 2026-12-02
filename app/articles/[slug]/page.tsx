import type { Metadata } from "next";
import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getArticleCategory } from "@/lib/article-categories";
import {
  affiliateDisclosureText,
  injectAffiliateLinksIntoLine,
  isAffiliateEligibleUrl,
} from "@/lib/article-affiliate-links";
import {
  getPublishedArticleBySlug,
  getPublishedArticles,
} from "@/lib/articles";
import rawArticleImageFallbacks from "@/data/article-image-fallbacks.json";

export const revalidate = 3600;

type ArticlePageProps = {
  params: Promise<{
    slug: string;
  }>;
};

type ArticleBlock = {
  headingLevel?: number;
  alt?: string;
  className?: string;
  href?: string;
  key: string;
  rows?: string[][];
  sourceTitle?: string;
  src?: string;
  text: string;
  type: "heading" | "image" | "list" | "paragraph" | "table";
};

type SharePlatform = "email" | "facebook" | "threads" | "x";

const targetVideoStillCount = 4;

const articleImageFallbacks = rawArticleImageFallbacks as {
  articles: Record<string, string>;
  videos: Record<string, string>;
};

function containsUrl(line: string) {
  return /https?:\/\//.test(line);
}

const imageUrlReplacements = new Map([
  [
    "https://magicianebikes.com/cdn/shop/files/295f76d0-2bd0-4eff-93de-70ba6fb24942.png?v=1746688187&width=250",
    "https://magicianebikes.com/cdn/shop/files/B69069.png?v=1756883312&width=1090",
  ],
  [
    "https://www.mooncool.com/cdn/shop/files/TK1_7_9ad0f524-e2a4-49c9-8958-ca5a7c857970.png?v=1724665432&width=100",
    "https://www.mooncool.com/cdn/shop/files/20260311.61.png?v=1776239251&width=2048",
  ],
]);

const videoThumbnailImageReplacements = new Map(
  Object.entries(articleImageFallbacks.videos),
);
const articleImageReplacements = new Map(
  Object.entries(articleImageFallbacks.articles),
);

const knownLowQualityInlineImageUrls = new Set([
  "https://www.qronge.com/cdn/shop/files/3x_25.png?v=1775123287",
  "https://cdn.shopify.com/s/files/1/0583/5810/4213/files/Rectangle_9.jpg?v=1771140830",
  "https://www.sasikeibike.com/cdn/shop/files/1733390593915_160x.jpg?v=1733390617",
  "https://beyondriders.com/cdn/shop/files/Beyond_Riders_R_White__3.png?v=1755951808&width=600",
]);

function shouldUseFallbackInlineImage(src: string, alt = "") {
  if (knownLowQualityInlineImageUrls.has(src)) {
    return true;
  }

  if (alt.toLowerCase().includes("runplayback merch")) {
    return true;
  }

  try {
    const parsed = new URL(src);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const path = parsed.pathname.toLowerCase();
    const requestedWidth = Number(parsed.searchParams.get("width") || 0);

    return (
      (requestedWidth > 0 && requestedWidth < 600) ||
      host.endsWith("facebook.com") ||
      path.includes("pixel") ||
      path.includes("noscript") ||
      /_\d+x\./.test(path) ||
      path.includes("beyond_riders_r_white") ||
      path.endsWith(".gif")
    );
  } catch {
    return false;
  }
}

function getDisplayImageUrl(src: string, fallbackImageUrl = "", alt = "") {
  const replacement = imageUrlReplacements.get(src);

  if (replacement) {
    return replacement;
  }

  const thumbnailReplacement = videoThumbnailImageReplacements.get(
    getYouTubeThumbnailVideoId(src),
  );

  if (thumbnailReplacement) {
    return thumbnailReplacement;
  }

  if (fallbackImageUrl && shouldUseFallbackInlineImage(src, alt)) {
    return fallbackImageUrl;
  }

  return src;
}

function getYouTubeThumbnailVideoId(src: string) {
  try {
    const parsed = new URL(src);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();

    if (!["img.youtube.com", "i.ytimg.com"].includes(host)) {
      return "";
    }

    return parsed.pathname.match(/\/vi\/([A-Za-z0-9_-]{11})\//)?.[1] || "";
  } catch {
    return "";
  }
}

function normalizeImageUrl(src: string) {
  try {
    const parsed = new URL(src);

    return `${parsed.hostname.replace(/^www\./, "").toLowerCase()}${parsed.pathname}`;
  } catch {
    return src;
  }
}

function isDuplicateArticleImage(
  src: string,
  featuredImageUrl = "",
  youtubeVideoId = "",
) {
  if (!src) {
    return true;
  }

  const srcVideoId = getYouTubeThumbnailVideoId(src);

  if (srcVideoId && (srcVideoId === youtubeVideoId || srcVideoId === getYouTubeThumbnailVideoId(featuredImageUrl))) {
    return true;
  }

  return Boolean(
    featuredImageUrl &&
      normalizeImageUrl(src) === normalizeImageUrl(featuredImageUrl),
  );
}

function parseGeneratedLinkLine(text: string) {
  const trimmed = text.replace(/^[-*]\s+/, "").trim();
  const labeledUrlMatch = trimmed.match(/^(.+?)\s*[:;|–—-]\s*(https?:\/\/\S+)$/);

  if (!labeledUrlMatch) {
    return {
      label: trimmed,
      url: "",
    };
  }

  const [, label, url] = labeledUrlMatch;
  const cleanLabel = label
    .replace(/^["“]|["”]$/g, "")
    .replaceAll("**", "")
    .trim();
  const cleanUrl = url.replace(/[.,;!?]+$/, "");

  if (!cleanLabel) {
    return {
      label: cleanUrl,
      url: "",
    };
  }

  return {
    label: cleanLabel,
    url: cleanUrl,
  };
}

function humanizeUrlLabel(url: string) {
  try {
    const parsed = new URL(url);
    const productPath = parsed.pathname
      .split("/")
      .filter(Boolean)
      .filter((part) => !["dp", "products", "shop", "list"].includes(part.toLowerCase()))
      .at(-1);

    if (productPath) {
      const label = productPath
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase())
        .trim();

      if (label && !/^[A-Z0-9]{8,}$/.test(label.replace(/\s/g, ""))) {
        return label;
      }
    }

    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function getArticleLinkLabel(label: string, url: string) {
  const cleanLabel = label
    .replace(/[-–—:;|]+$/g, "")
    .replaceAll("**", "")
    .trim();
  const normalizedUrl = url.trim().toLowerCase();

  if (normalizedUrl.includes("amazon.com/shop/runplayback")) {
    return "ALL of My Camera Gear and Movies";
  }

  if (!cleanLabel || /^https?:\/\//i.test(cleanLabel)) {
    return humanizeUrlLabel(url);
  }

  return cleanLabel;
}

function isDisplayArticleLinkNoise(link: { label: string; url: string }) {
  const normalizedLabel = link.label.trim().toLowerCase();
  const normalizedUrl = link.url.trim().toLowerCase();

  const isRunPlayBackArticleLink =
    normalizedUrl.includes("runplayback.com/articles") ||
    normalizedUrl.includes("/articles/");
  const isRunPlayBackContactLink =
    normalizedUrl.includes("runplayback.com/contact") ||
    normalizedLabel === "contact" ||
    normalizedLabel === "email me" ||
    normalizedLabel === "articles";
  const isSocialOrChannelLink =
    normalizedLabel === "instagram" ||
    normalizedLabel === "facebook" ||
    normalizedLabel === "twitter" ||
    normalizedLabel === "x" ||
    normalizedLabel === "threads" ||
    normalizedLabel === "youtube" ||
    normalizedUrl.includes("instagram.com/runplayback") ||
    normalizedUrl.includes("facebook.com/runplayback") ||
    normalizedUrl.includes("twitter.com/runplayback") ||
    normalizedUrl.includes("x.com/runplayback") ||
    normalizedUrl.includes("youtube.com/@") ||
    normalizedUrl.includes("youtube.com/channel/") ||
    normalizedUrl.includes("youtu.be/");
  const isVideoPartLink =
    /^part\s+\d+\b/.test(normalizedLabel) ||
    normalizedLabel.startsWith("full review") ||
    normalizedLabel.startsWith("watch on youtube");

  return (
    normalizedLabel.startsWith("video still from ") ||
    normalizedUrl.includes("/article-stills/") ||
    isRunPlayBackArticleLink ||
    isRunPlayBackContactLink ||
    isSocialOrChannelLink ||
    isVideoPartLink
  );
}

function mergeDisplayArticleLinks(
  ...linkGroups: Array<Array<{ id?: string; label: string; url: string }> | null | undefined>
) {
  const seen = new Set<string>();
  const merged: Array<{ id: string; label: string; url: string }> = [];

  for (const group of linkGroups) {
    for (const link of group || []) {
      const url = link.url.trim();
      const key = url.toLowerCase();

      if (!url || seen.has(key) || isDisplayArticleLinkNoise(link)) {
        continue;
      }

      seen.add(key);
      merged.push({
        id: link.id || key,
        label: link.label,
        url,
      });
    }
  }

  return merged;
}

function sanitizePublicDisplayLinks(
  links: Array<{ id?: string; label: string; url: string }> | null | undefined,
) {
  return filterRenderableArticleLinks(
    (links || []).filter(
      (link) => isStrictPublicDescriptionLink(link) && !isDisplayArticleLinkNoise(link),
    ),
  );
}

const ARTICLE_LINK_ORDER_OVERRIDES: Record<string, string[]> = {
  "eunorau-s1-mini-electric-dirt-bike-review-QgCWyoIx4qA": [
    "https://eunorau-ebike.com/products/s1-dirt-bike?ref=gowithrunplayback&utm_medium=affiliate&utm_source=goaffpro",
  ],
  "freego-flektrike-pro-review-tilting-electric-trike-pDRe_P_Yr8I": [
    "https://flektrike.com/products/flektrike-pro?ref=runplayback",
  ],
  "freego-x3-pro-review-72v-electric-dirt-bike-9xTSyZL_agY": [
    "https://freegobikes.com/products/freego-x3-all-terrain-electric-dirt-bike-with-pedals",
  ],
};

function normalizeDisplayLinkOrderUrl(url: string) {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

function normalizeProductLinkText(value: string) {
  return value
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (word) =>
        word.length > 1 &&
        ![
          "and",
          "bike",
          "code",
          "electric",
          "for",
          "promo",
          "review",
          "the",
          "trike",
          "use",
          "with",
        ].includes(word),
    );
}

function getPrimaryProductLinkPriority(articleTitle: string, link: { label: string; url: string }) {
  const titleTokens = new Set(normalizeProductLinkText(articleTitle));
  const linkTokens = normalizeProductLinkText(`${link.label} ${link.url}`);
  const matchingTokens = linkTokens.filter((token) => titleTokens.has(token));

  return matchingTokens.length >= 2 ? 0 : 1;
}

function orderDisplayLinksForArticle<T extends { label: string; url: string }>(
  slug: string,
  articleTitle: string,
  links: T[],
) {
  const priorityUrls = ARTICLE_LINK_ORDER_OVERRIDES[slug]?.map(normalizeDisplayLinkOrderUrl);

  const priorities = new Map(
    (priorityUrls || []).map((url, index) => [url, index]),
  );

  return links
    .map((link, index) => ({ link, index }))
    .sort((a, b) => {
      const aPriority =
        priorities.get(normalizeDisplayLinkOrderUrl(a.link.url)) ??
        getPrimaryProductLinkPriority(articleTitle, a.link);
      const bPriority =
        priorities.get(normalizeDisplayLinkOrderUrl(b.link.url)) ??
        getPrimaryProductLinkPriority(articleTitle, b.link);

      if (aPriority !== bPriority) {
        return aPriority - bPriority;
      }

      return a.index - b.index;
    })
    .map(({ link }) => link);
}

function filterRenderableArticleLinks(
  links: Array<{ id?: string; label: string; url: string }> | null | undefined,
) {
  return (links || []).filter((link) => {
    const label = link.label.trim().toLowerCase();
    const url = link.url.trim().toLowerCase();

    if (!url) {
      return false;
    }

    if (
      url.includes("runplayback.com/articles") ||
      url.includes("runplayback.com/contact") ||
      url === "http://runplayback.com" ||
      url === "https://runplayback.com" ||
      url.includes("/article-stills/")
    ) {
      return false;
    }

    if (
      label === "instagram" ||
      label === "facebook" ||
      label === "twitter" ||
      label === "x" ||
      label === "threads" ||
      label === "youtube" ||
      label === "contact" ||
      label === "email me" ||
      label === "articles" ||
      /^part\s+\d+\b/.test(label) ||
      label.startsWith("full review") ||
      label.startsWith("watch on youtube") ||
      label.startsWith("video still from ")
    ) {
      return false;
    }

    if (
      url.includes("instagram.com/runplayback") ||
      url.includes("facebook.com/runplayback") ||
      url.includes("twitter.com/runplayback") ||
      url.includes("x.com/runplayback") ||
      url.includes("youtube.com/@") ||
      url.includes("youtube.com/channel/") ||
      url.includes("youtu.be/")
    ) {
      return false;
    }

    return true;
  });
}

function isStrictPublicDescriptionLink(link: {
  id?: string;
  label: string;
  url: string;
}) {
  const label = link.label.trim().toLowerCase();
  const url = link.url.trim().toLowerCase();
  const isVideoStillLink =
    label.includes("video still") ||
    url.includes("/article-stills/") ||
    url.includes("/storage/v1/object/public/article-stills/");

  if (!url || !isAffiliateEligibleUrl(url)) {
    return false;
  }

  if (
    isVideoStillLink ||
    /^part\s+\d+\b/.test(label) ||
    label === "instagram" ||
    label === "facebook" ||
    label === "twitter" ||
    label === "x" ||
    label === "threads" ||
    label === "youtube" ||
    label === "contact" ||
    label === "email me" ||
    label === "articles" ||
    label.startsWith("full review") ||
    label.startsWith("watch on youtube")
  ) {
    return false;
  }

  return true;
}

function buildStrictPublicDescriptionLinks(
  ...linkGroups: Array<Array<{ id?: string; label: string; url: string }> | null | undefined>
) {
  return filterRenderableArticleLinks(
    mergeDisplayArticleLinks(...linkGroups).filter(isStrictPublicDescriptionLink),
  );
}

function getArticleLinkRel(url: string) {
  return isAffiliateEligibleUrl(url)
    ? "sponsored nofollow noopener noreferrer"
    : "noopener noreferrer";
}

function getArticleAnchorProps(url: string) {
  return {
    rel: getArticleLinkRel(url),
    target: "_blank" as const,
  };
}

function renderLinkedText(text: string, keyPrefix: string): ReactNode[] {
  const markdownLinkPattern = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
  const rawUrlPattern = /(https?:\/\/[^\s<]+)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let markdownMatch: RegExpExecArray | null;

  while ((markdownMatch = markdownLinkPattern.exec(text)) !== null) {
    const [fullMatch, label, url] = markdownMatch;

    if (markdownMatch.index > lastIndex) {
      nodes.push(
        ...renderRawUrls(
          text.slice(lastIndex, markdownMatch.index),
          `${keyPrefix}-text-${lastIndex}`,
        ),
      );
    }

    nodes.push(
      <a
        className="inline-link"
        href={url}
        key={`${keyPrefix}-markdown-${markdownMatch.index}`}
        {...getArticleAnchorProps(url)}
      >
        {label}
      </a>,
    );
    lastIndex = markdownMatch.index + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      ...renderRawUrls(text.slice(lastIndex), `${keyPrefix}-text-${lastIndex}`),
    );
  }

  function renderRawUrls(value: string, prefix: string): ReactNode[] {
    return value.split(rawUrlPattern).flatMap((part, index) => {
      if (!part.match(rawUrlPattern)) {
        return part;
      }

      const [, cleanUrl, trailing = ""] = part.match(/^(.+?)([.,;:!?)]*)$/) ?? [
        "",
        part,
        "",
      ];

      return [
        <a
          className="inline-link"
          href={cleanUrl}
          key={`${prefix}-url-${index}`}
          {...getArticleAnchorProps(cleanUrl)}
        >
          {cleanUrl}
        </a>,
        trailing,
      ];
    });
  }

  return nodes;
}

function renderInlineText(text: string, keyPrefix: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).flatMap((part, index) => {
    const boldMatch = part.match(/^\*\*([^*]+)\*\*$/);

    if (boldMatch) {
      return renderLinkedText(boldMatch[1], `${keyPrefix}-bold-${index}`);
    }

    return renderLinkedText(part.replaceAll("**", ""), `${keyPrefix}-${index}`);
  });
}

function ShareIcon({ platform }: { platform: SharePlatform }) {
  if (platform === "email") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M4 6h16v12H4z" fill="none" stroke="currentColor" strokeWidth="2" />
        <path
          d="m4 7 8 6 8-6"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
      </svg>
    );
  }

  if (platform === "facebook") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path
          d="M14.2 8.1V6.7c0-.7.5-1.1 1.2-1.1h1.5V3h-2.2c-2.6 0-4.1 1.5-4.1 4v1.1H8v3h2.6V21h3.6v-9.9h2.5l.5-3h-3z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (platform === "threads") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path
          d="M12.2 22c-5 0-8.5-3.3-8.5-9.9C3.7 5.4 7.2 2 12 2c3.7 0 6.5 1.9 7.7 5.2l-3.1 1.3c-.8-2.2-2.3-3.3-4.5-3.3-2.9 0-4.7 2.3-4.7 6.8 0 4.4 1.8 6.7 4.8 6.7 2.5 0 4.1-1.2 4.1-3 0-1-.5-1.7-1.4-2.1-.7 2-2.3 3.2-4.6 3.2-2.5 0-4.2-1.4-4.2-3.5 0-2.3 1.9-3.7 5-3.7.7 0 1.4.1 2 .2-.2-1.6-1.2-2.5-2.8-2.5-1.3 0-2.4.5-3.5 1.4l-1.8-2.3c1.5-1.3 3.3-1.9 5.4-1.9 3.5 0 5.6 2.1 5.8 5.8 2.1.7 3.3 2.4 3.3 4.6 0 3.8-3.2 6.1-7.4 6.1Zm-1.7-8.1c1.2 0 2-.7 2.3-1.9-.6-.1-1.2-.2-1.8-.2-1.2 0-1.9.5-1.9 1.1 0 .6.5 1 1.4 1Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path
        d="M4 4h4.4l3.9 5.2L16.8 4H20l-6.1 7.1L20.5 20h-4.4l-4.3-5.8L6.8 20H3.5l6.7-7.8L4 4Zm3.1 2 10 12h1.3L8.4 6H7.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

function stripMarkdownHeading(line: string) {
  return line.replace(/^#{1,6}\s+/, "").trim();
}

function normalizeHeading(line: string) {
  return stripMarkdownHeading(line).replaceAll("**", "").trim().toLowerCase();
}

function removeSourceReviewParentheticals(text: string) {
  return text
    .replace(
      /\s*\(Full review:\s*\[[^\]]+]\([^)]+\)\s*;\s*video:\s*\[[^\]]+]\([^)]+\)\)/gi,
      "",
    )
    .replace(
      /\s*\(Full review:[^\n]*?;\s*video:[^\n]*?\)/gi,
      "",
    )
    .replace(
      /\s*\(Full review:\s*[^;()]+;\s*video:\s*https?:\/\/[^)]+\)/gi,
      "",
    )
    .trim();
}

function isInlineReviewVideoReference(line: string) {
  const strippedLine = stripMarkdownHeading(line)
    .replace(/^[-*•]\s+/, "")
    .replace(/\[[^\]]+]\([^)]+\)/g, (match) => {
      const labelMatch = match.match(/^\[([^\]]+)]/);
      return labelMatch?.[1] || match;
    })
    .trim();

  return (
    /\bfull review\b/i.test(strippedLine) &&
    /(?:\bvideo\s*:|\byoutube\b|youtu\.be|youtube\.com)/i.test(strippedLine)
  );
}

function shouldSkipArticleSection(heading: string) {
  return (
    heading === "links" ||
    heading === "related reviews" ||
    heading === "video" ||
    heading === "chapters" ||
    heading.startsWith("video chapters")
  );
}

function normalizeFirstPersonVoice(text: string) {
  return naturalizeReviewVoice(text
    .replace(/\bThis video is all about\b/gi, "My first impressions come down to")
    .replace(/\bThis video is a great reminder\b/gi, "This ride test is a great reminder")
    .replace(/\bThis episode is all about\b/gi, "My first impressions come down to")
    .replace(/\bIn this video, we take\b/gi, "For this review, I take")
    .replace(/\bIn this video, we did\b/gi, "For this review, I did")
    .replace(/\bIn this video, we install\b/gi, "For this review, I installed")
    .replace(/\bin this video\b/gi, "during my test")
    .replace(/\bfrom the video\b/gi, "from my test")
    .replace(/\bmentioned in the video\b/gi, "mentioned during my test")
    .replace(/\bas mentioned in the video\b/gi, "as I mentioned during testing")
    .replace(/\bas noted in the video\b/gi, "as I noted during testing")
    .replace(/\bper the video\b/gi, "based on my test")
    .replace(/\bthe video's vibe\b/gi, "my takeaway")
    .replace(/\bthe video calls out\b/gi, "I call out")
    .replace(/\bthe video notes\b/gi, "I note")
    .replace(/\bthe video suggests\b/gi, "my test suggests")
    .replace(/\bthe video features\b/gi, "this review features")
    .replace(/\bthe video mentions\b/gi, "I mention")
    .replace(/\bthe video points out\b/gi, "I point out")
    .replace(/\bthe video walks\b/gi, "I walk")
    .replace(/\bthe video\b/gi, "my test")
    .replace(/\bthe rider in my test\b/gi, "I")
    .replace(/\brider in my test\b/gi, "I")
    .replace(/\bfor the rider during my test\b/gi, "for me")
    .replace(/\bthe reviewer\b/gi, "I")
    .replace(/\bthe host\b/gi, "I")
    .replace(/\bI doesn’t\b/g, "I don’t")
    .replace(/\bI don't\b/g, "I don’t")
    .replace(/\bI strongly suggests\b/g, "I strongly suggest")
    .replace(/\bI also mentions\b/g, "I also mention")
    .replace(/\bI mentions\b/g, "I mention")
    .replace(/\bI suggests\b/g, "I suggest")
    .replace(/\bI reports\b/g, "I report")
    .replace(/\bI report ~(\d+)/g, "I saw around $1")
    .replace(/\bI report about (\d+)/g, "I saw about $1")
    .replace(/\bMy first impressions come down to first impressions[—-]/g, "My first impressions came down to ")
    .replace(/\bI shares\b/g, "I share")
    .replace(/\bI compares\b/g, "I compare")
    .replace(/\bI calls\b/g, "I call")
    .replace(/\bI notes\b/g, "I note")
    .replace(/\bI describes\b/g, "I describe"));
}

function naturalizeReviewVoice(text: string) {
  return text
    .replace(/\bI call out that\b/gi, "I noticed that")
    .replace(/\bI point out that\b/gi, "I noticed that")
    .replace(/\bI note that\b/gi, "I noticed that")
    .replace(/\bI mention that\b/gi, "I noticed that")
    .replace(/\bWith ([^,.]+), I noticed that it feels like\b/gi, "With $1, it feels like")
    .replace(/\bI share that\b/gi, "I found that")
    .replace(/\bI say that\b/gi, "I found that")
    .replace(/\band I say ([^.]+)/gi, "and $1")
    .replace(/\bthe ([a-z][a-z\s-]*?result) I share is\b/gi, "the $1 was")
    .replace(/\bthe ([a-z][a-z\s-]*?number) I share is\b/gi, "the $1 was")
    .replace(/\bthe ([a-z][a-z\s-]*?speed) I share is\b/gi, "the $1 was")
    .replace(/\bI share is\b/gi, "was")
    .replace(/\bI compare that to ([^.]+)\./gi, "For comparison, the stock setup hit $1.")
    .replace(
      /\bFor comparison, the stock setup hit ([^.]+) on the stock setup\./gi,
      "For comparison, the stock setup hit $1.",
    )
    .replace(/\bI walk step-by-step through\b/gi, "The install goes step-by-step through")
    .replace(/\bI walk through\b/gi, "The process covers")
    .replace(/\bI strongly suggest playing with\b/gi, "I’d start by playing with")
    .replace(/\bI suggest playing with\b/gi, "I’d start by playing with")
    .replace(/\bI strongly suggest\b/gi, "I’d recommend")
    .replace(/\bI suggest you’ll likely want\b/gi, "you’ll likely want")
    .replace(/\bI suggest you'll likely want\b/gi, "you’ll likely want")
    .replace(/\bI suggest you will likely want\b/gi, "you’ll likely want")
    .replace(/\(I bring up a ([^)]+) fitting easily\)/gi, "(a $1 fits easily)")
    .replace(/\bI bring up preferring\b/gi, "I prefer")
    .replace(/\bas I noted during testing\b/gi, "based on my testing")
    .replace(/\bI mention being about ([^)\\.]+)\b/gi, "I’m about $1")
    .replace(/\bI also mention comments from\b/gi, "I’ve also seen comments from")
    .replace(/\bI mention comments from\b/gi, "I’ve seen comments from")
    .replace(/\bI mention being\b/gi, "I’m")
    .replace(/\bI mention\b/gi, "I bring up")
    .replace(/\bI share\b/gi, "I found")
    .replace(/\bI call out\b/gi, "I noticed")
    .replace(/\bI point out\b/gi, "I noticed")
    .replace(/\bI note\b/gi, "I noticed")
    .replace(/\(I bring up a ([^)]+) fitting easily\)/gi, "(a $1 fits easily)")
    .replace(/\bI bring up preferring\b/gi, "I prefer");
}

function startsLikeSentence(line: string) {
  return /^(a|an|this|that|these|those|it|it's|its|there|there's|here|here's|if|when|while|with|without|for|in|on|across|coming|up front|downhill|uphill|one caveat)\b/i.test(
    stripMarkdownHeading(line),
  );
}

function shouldDemoteMarkdownHeading(line: string) {
  const strippedLine = stripMarkdownHeading(line);

  return startsLikeSentence(strippedLine) && !strippedLine.includes(":");
}

function isImplicitHeading(line: string) {
  const strippedLine = stripMarkdownHeading(line);
  const isUrlLine = containsUrl(strippedLine);
  const isDividerLine = /^[-*_]{3,}$/.test(strippedLine);
  const isListLine = /^[-*]\s+/.test(strippedLine) || /^\d+\.\s+/.test(strippedLine);

  return (
    strippedLine.length < 80 &&
    !isUrlLine &&
    !isDividerLine &&
    !isListLine &&
    !startsLikeSentence(strippedLine) &&
    !strippedLine.endsWith(".") &&
    !strippedLine.endsWith("?") &&
    !strippedLine.endsWith("!")
  );
}

function isYouTubeUrlLine(line: string) {
  const strippedLine = stripMarkdownHeading(line);

  return /^https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//.test(strippedLine);
}

function containsYouTubeUrl(line: string) {
  return /https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//i.test(line);
}

function isGeneratedThumbnailLine(line: string) {
  return /^thumbnail\s*:?\s+https?:\/\/\S+/i.test(stripMarkdownHeading(line));
}

function isVideoChapterTimestampLine(line: string) {
  return /^\d{1,2}:\d{2}(?::\d{2})?\s+\S+/.test(stripMarkdownHeading(line));
}

function isVideoStillImage(alt = "", src = "") {
  return (
    alt.toLowerCase().startsWith("video still") ||
    src.includes("/article-stills/")
  );
}

function isYouTubeLink(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();

    return host === "youtube.com" || host === "youtu.be";
  } catch {
    return false;
  }
}

function getPlainArticleText(content: string) {
  return content
    .replace(/!\[[^\]]*\]\(https?:\/\/[^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getArticleKeywords(article: {
  categorySlug?: string | null;
  title: string;
  video: { title: string } | null;
}) {
  if (article.categorySlug === "news" && /lyric vinyl/i.test(article.title)) {
    return [
      "Lyric Cycles",
      "Lyric Vinyl",
      "Lyric Voodoo",
      "Electric Motorcycle",
      "Electric Café Racer",
      "Electric Mobility",
      "Product Announcement",
      "E-Moto",
      "Motorcycle News",
    ];
  }

  const source = `${article.title} ${article.video?.title || ""}`.toLowerCase();
  const keywords = [
    "RunPlayBack",
    "EV lifestyle",
    "electric bike review",
    "electric scooter review",
    "electric mini bike",
    "e-bike review",
  ];

  if (source.includes("trike")) {
    keywords.push("electric trike review");
  }

  if (source.includes("battery")) {
    keywords.push("battery safety");
  }

  if (source.includes("tire") || source.includes("tires")) {
    keywords.push("electric bike tires");
  }

  return keywords;
}

const relatedArticleStopWords = new Set([
  "about",
  "after",
  "again",
  "also",
  "and",
  "back",
  "bike",
  "bikes",
  "can",
  "electric",
  "first",
  "for",
  "from",
  "full",
  "good",
  "has",
  "how",
  "into",
  "mini",
  "more",
  "new",
  "one",
  "over",
  "real",
  "review",
  "ride",
  "runplayback",
  "test",
  "testing",
  "the",
  "this",
  "top",
  "video",
  "what",
  "with",
  "world",
  "worth",
  "you",
]);

function getRelatedArticleTerms(article: {
  title: string;
  seoDescription: string;
  video: { title: string } | null;
}) {
  return `${article.title} ${article.video?.title || ""}`
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((term) => term.replace(/^-+|-+$/g, ""))
    .filter(
      (term) =>
        term.length > 2 &&
        !relatedArticleStopWords.has(term) &&
        !/^\d+$/.test(term),
    );
}

function getSharedTitleTermScore(
  currentArticle: {
    title: string;
    seoDescription: string;
    video: { title: string } | null;
  },
  article: {
    title: string;
    seoDescription: string;
    video: { title: string } | null;
  },
) {
  const currentTerms = new Set(getRelatedArticleTerms(currentArticle));
  const articleTerms = new Set(getRelatedArticleTerms(article));
  let score = 0;

  for (const term of articleTerms) {
    if (currentTerms.has(term)) {
      score += term.length > 5 ? 4 : 2;
    }
  }

  return score;
}

function getRelatedArticles(
  currentArticle: NonNullable<Awaited<ReturnType<typeof getPublishedArticleBySlug>>>,
  articles: Awaited<ReturnType<typeof getPublishedArticles>>,
) {
  const currentCategory = getArticleCategory(currentArticle);
  const currentSource = `${currentArticle.title} ${currentArticle.video?.title || ""}`.toLowerCase();

  return articles
    .filter((article) => article.slug !== currentArticle.slug)
    .map((article) => {
      const articleCategory = getArticleCategory(article);
      const relatedSource = `${article.title} ${article.video?.title || ""}`.toLowerCase();
      const isSameCategory = articleCategory.slug === currentCategory.slug;
      const titleTermScore = getSharedTitleTermScore(currentArticle, article);
      const sharedPhrases = [
        "surron",
        "sur ron",
        "onewheel",
        "trike",
        "folding",
        "fat tire",
        "battery",
        "brake",
        "helmet",
        "tire",
        "scooter",
        "mini bike",
        "dirt bike",
        "moped",
        "cargo",
        "drone",
      ];
      let sharedPhraseScore = 0;

      for (const phrase of sharedPhrases) {
        if (currentSource.includes(phrase) && relatedSource.includes(phrase)) {
          sharedPhraseScore += 8;
        }
      }

      if (!isSameCategory && titleTermScore + sharedPhraseScore < 12) {
        return {
          article,
          score: 0,
        };
      }

      return {
        article,
        score: (isSameCategory ? 50 : 0) + titleTermScore + sharedPhraseScore,
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      return (
        new Date(b.article.displayPublishedAt || 0).getTime() -
        new Date(a.article.displayPublishedAt || 0).getTime()
      );
    })
    .slice(0, 5)
    .map((item) => item.article);
}

function isCurrentVideoLinkLine(line: string, youtubeVideoId = "") {
  if (!youtubeVideoId) {
    return false;
  }

  const strippedLine = stripMarkdownHeading(line);

  return (
    strippedLine.includes(`youtu.be/${youtubeVideoId}`) ||
    strippedLine.includes(`youtube.com/watch?v=${youtubeVideoId}`) ||
    strippedLine.includes(`youtube.com/embed/${youtubeVideoId}`)
  );
}

function isBrokenMarkdownImageStart(line: string) {
  return /^!\[[^\]]*(?:\]|\]\(.*)?$/i.test(line);
}

function buildArticleBlocks(
  content: string,
  fallbackImageUrl = "",
  youtubeVideoId = "",
  inlineLinks: Array<{ label: string; url: string }> = [],
  explicitHeadingsOnly = false,
  allowMultipleProductImages = false,
): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  const consumedTableLines = new Set<number>();
  let activeHeading = "";
  let hasSeenMerchLink = false;
  let shouldSkipSection = false;
  let shouldSkipRemainingLinks = false;
  let shouldSkipNextYouTubeUrl = false;
  let shouldSkipBrokenImageRemainder = false;
  let inlineProductImageCount = 0;
  const lines = content.split("\n");

  lines.forEach((line, index) => {
    const trimmed = removeSourceReviewParentheticals(line.trim());

    if (!trimmed || consumedTableLines.has(index)) {
      return;
    }

    if (shouldSkipBrokenImageRemainder) {
      if (trimmed.endsWith(")")) {
        shouldSkipBrokenImageRemainder = false;
      }

      return;
    }

    if (
      isGeneratedThumbnailLine(trimmed) ||
      isInlineReviewVideoReference(trimmed) ||
      isVideoChapterTimestampLine(trimmed) ||
      isCurrentVideoLinkLine(trimmed, youtubeVideoId) ||
      /^(watch|video)\s*:?\s+https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//i.test(
        stripMarkdownHeading(trimmed),
      )
    ) {
      return;
    }

    if (shouldSkipNextYouTubeUrl && isYouTubeUrlLine(trimmed)) {
      shouldSkipNextYouTubeUrl = false;
      return;
    }

    shouldSkipNextYouTubeUrl = false;

    if (/^[-*_]{3,}$/.test(trimmed)) {
      return;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    const imageMatch = trimmed.match(/^!\[([^\]]*)\]\((https?:\/\/[^)]+)\)$/);
    const listMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (trimmed.startsWith("|") && lines[index + 1]?.trim().startsWith("|")) {
      const rawRows: string[] = [];
      let tableEnd = index;

      while (tableEnd < lines.length && lines[tableEnd].trim().startsWith("|")) {
        rawRows.push(lines[tableEnd].trim());
        if (tableEnd > index) consumedTableLines.add(tableEnd);
        tableEnd += 1;
      }

      const rows = rawRows
        .filter((row) => !/^\|?\s*:?-{3,}/.test(row.replace(/\|/g, "")))
        .map((row) =>
          row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()),
        );

      if (rows.length > 1 && !shouldSkipSection) {
        blocks.push({
          key: `article-table-${index}`,
          rows,
          text: "",
          type: "table",
        });
      }
      return;
    }
    const displayLine = headingMatch ? stripMarkdownHeading(trimmed) : trimmed;
    const isGeneratedLinksLine = activeHeading === "links";
    const isHeading =
      (Boolean(headingMatch) &&
        !containsUrl(displayLine) &&
        !shouldDemoteMarkdownHeading(trimmed)) ||
      (!explicitHeadingsOnly && !isGeneratedLinksLine && isImplicitHeading(trimmed));
    const heading = stripMarkdownHeading(trimmed);

    if (isBrokenMarkdownImageStart(trimmed) && !imageMatch) {
      shouldSkipBrokenImageRemainder = !trimmed.endsWith(")");
      return;
    }

    if (isHeading) {
      activeHeading = normalizeHeading(trimmed);
      shouldSkipSection = shouldSkipArticleSection(activeHeading);
      shouldSkipNextYouTubeUrl =
        !shouldSkipSection &&
        isYouTubeUrlLine(lines.slice(index + 1).find((nextLine) => nextLine.trim()) || "");

      if (shouldSkipSection || shouldSkipNextYouTubeUrl) {
        return;
      }

      blocks.push({
        key: `${heading}-${index}`,
        text: normalizeFirstPersonVoice(heading),
        type: "heading",
        headingLevel: trimmed.startsWith("### ") ? 3 : 2,
      });
      return;
    }

    if (imageMatch && !shouldSkipSection) {
      const displayImageUrl = getDisplayImageUrl(
        imageMatch[2],
        fallbackImageUrl,
        imageMatch[1],
      );
      const isVideoStill = isVideoStillImage(imageMatch[1], displayImageUrl);

      if (!isVideoStill && inlineProductImageCount > 0 && !allowMultipleProductImages) {
        return;
      }

      if (
        !isVideoStill &&
        isDuplicateArticleImage(displayImageUrl, fallbackImageUrl, youtubeVideoId)
      ) {
        return;
      }

      if (!isVideoStill) {
        inlineProductImageCount += 1;
      }

      blocks.push({
        alt: imageMatch[1] || "Review image",
        key: `article-image-${index}`,
        src: displayImageUrl,
        text: imageMatch[1] || "",
        type: "image",
      });
      return;
    }

    if (shouldSkipSection) {
      return;
    }

    const generatedLink = isGeneratedLinksLine
      ? parseGeneratedLinkLine(displayLine)
      : null;

    if (isGeneratedLinksLine && generatedLink && isDisplayArticleLinkNoise(generatedLink)) {
      return;
    }

    const linkText = generatedLink
      ? generatedLink.label
      : listMatch
        ? listMatch[1]
        : displayLine;
    const isHyperlinkLine = Boolean(generatedLink?.url) || /https?:\/\//.test(linkText);
    const isMerchLine = linkText
      .toLowerCase()
      .includes("runplayback merch");

    if (
      (isGeneratedLinksLine && shouldSkipRemainingLinks) ||
      (isGeneratedLinksLine && containsYouTubeUrl(linkText)) ||
      (hasSeenMerchLink && isHyperlinkLine && !isMerchLine)
    ) {
      return;
    }

    const isUrlLine = /^https?:\/\//.test(stripMarkdownHeading(trimmed));
    const className =
      isGeneratedLinksLine || isUrlLine
        ? isGeneratedLinksLine
          ? "article-compact-links article-generated-link"
          : "article-compact-links"
        : undefined;

    const normalizedText = normalizeFirstPersonVoice(linkText);
    const linkedText =
      !className && inlineLinks.length
        ? injectAffiliateLinksIntoLine(normalizedText, inlineLinks)
        : normalizedText;
    blocks.push({
      className: listMatch && !isGeneratedLinksLine
        ? `article-list-line ${className || ""}`.trim()
        : className,
      href: generatedLink?.url || undefined,
      key: `${linkText}-${index}`,
      text: linkedText,
      type: listMatch && !isGeneratedLinksLine ? "list" : "paragraph",
    });

    if (
      isGeneratedLinksLine &&
      isMerchLine
    ) {
      shouldSkipRemainingLinks = true;
    }

    if (isMerchLine) {
      hasSeenMerchLink = true;
    }
  });

  return blocks;
}

function addFallbackArticleImage(
  blocks: ArticleBlock[],
  slug = "",
  youtubeVideoId = "",
  title = "Review image",
) {
  const fallbackImageUrl =
    articleImageReplacements.get(slug) ||
    videoThumbnailImageReplacements.get(youtubeVideoId);

  if (
    !fallbackImageUrl ||
    blocks.some(
      (block) =>
        block.type === "image" && !isVideoStillImage(block.alt, block.src),
    )
  ) {
    return blocks;
  }

  const firstParagraphIndex = blocks.findIndex(
    (block) =>
      block.type === "paragraph" &&
      !block.className?.includes("article-compact-links"),
  );

  if (firstParagraphIndex === -1) {
    return blocks;
  }

  return [
    ...blocks.slice(0, firstParagraphIndex + 1),
    {
      alt: title,
      key: `fallback-article-image-${slug || youtubeVideoId}`,
      src: fallbackImageUrl,
      text: title,
      type: "image" as const,
    },
    ...blocks.slice(firstParagraphIndex + 1),
  ];
}

function shouldStopVideoStillReflowAtHeading(heading: string) {
  return (
    heading === "links" ||
    heading === "related reviews" ||
    heading === "watch the video" ||
    heading === "video" ||
    heading.startsWith("video chapters")
  );
}

function shouldSkipVideoStillHeading(heading: string) {
  return (
    !heading ||
    heading === "intro" ||
    heading === "introduction" ||
    heading === "final thoughts" ||
    heading === "final verdict" ||
    heading === "conclusion"
  );
}

function reflowVideoStillBlocks(
  blocks: ArticleBlock[],
  maxVideoStills = targetVideoStillCount,
) {
  const seenStillUrls = new Set<string>();
  const videoStillBlocks = blocks.filter(
    (block) => block.type === "image" && isVideoStillImage(block.alt, block.src),
  ).filter((block) => {
    if (!block.src || seenStillUrls.has(block.src)) {
      return false;
    }

    seenStillUrls.add(block.src);
    return true;
  });

  if (!videoStillBlocks.length) {
    return blocks;
  }

  const baseBlocks = blocks.filter(
    (block) => !(block.type === "image" && isVideoStillImage(block.alt, block.src)),
  );
  const stopIndex = baseBlocks.findIndex(
    (block) =>
      block.type === "heading" &&
      shouldStopVideoStillReflowAtHeading(normalizeHeading(block.text)),
  );
  const bodyEndIndex = stopIndex === -1 ? baseBlocks.length : stopIndex;
  const headingIndexes: number[] = [];
  let hasSeenBodyText = false;

  baseBlocks.slice(0, bodyEndIndex).forEach((block, index) => {
    if (block.type === "heading") {
      const heading = normalizeHeading(block.text);

      if (hasSeenBodyText && !shouldSkipVideoStillHeading(heading)) {
        headingIndexes.push(index);
      }

      return;
    }

    if (
      (block.type === "paragraph" || block.type === "list") &&
      !block.className?.includes("article-compact-links") &&
      block.text.trim().length > 80
    ) {
      hasSeenBodyText = true;
    }
  });

  if (!headingIndexes.length) {
    return blocks;
  }

  const stillsToPlace = videoStillBlocks.slice(
    0,
    Math.min(videoStillBlocks.length, headingIndexes.length, maxVideoStills),
  );
  const insertions = new Map<number, ArticleBlock[]>();

  stillsToPlace.forEach((still, index) => {
    const targetPosition = Math.floor(
      ((index + 1) * headingIndexes.length) / (stillsToPlace.length + 1),
    );
    const targetIndex =
      headingIndexes[Math.min(headingIndexes.length - 1, targetPosition)];
    const existing = insertions.get(targetIndex) || [];

    existing.push(still);
    insertions.set(targetIndex, existing);
  });

  return baseBlocks.flatMap((block, index) => {
    const insertedBlocks = insertions.get(index) || [];

    return insertedBlocks.length ? [...insertedBlocks, block] : [block];
  });
}

function getSearchTokens(value: string) {
  const ignoredWords = new Set([
    "a",
    "and",
    "bike",
    "ebike",
    "electric",
    "fat",
    "full",
    "review",
    "style",
    "the",
    "tire",
    "with",
  ]);

  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 2 && !ignoredWords.has(token));
}

function getProductMatchScore(heading: string, sourceTitle = "") {
  if (!sourceTitle) {
    return 0;
  }

  const normalizedHeading = heading.toLowerCase();

  return getSearchTokens(sourceTitle).filter((token) =>
    normalizedHeading.includes(token),
  ).length;
}

function getIntentionalInsertionIndexes(
  headingIndexes: number[],
  scoredHeadingIndexes: number[],
  stillCount: number,
) {
  const targetIndexes =
    scoredHeadingIndexes.length >= Math.min(2, stillCount)
      ? scoredHeadingIndexes
      : headingIndexes;

  if (!targetIndexes.length) {
    return [];
  }

  return Array.from({ length: stillCount }, (_, index) => {
    const targetPosition = Math.floor(
      ((index + 1) * targetIndexes.length) / (stillCount + 1),
    );

    return targetIndexes[Math.min(targetIndexes.length - 1, targetPosition)];
  });
}

function reflowVersusVideoStillBlocks(blocks: ArticleBlock[]) {
  const baseBlocks = blocks.filter(
    (block) => !(block.type === "image" && isVideoStillImage(block.alt, block.src)),
  );
  const stillsBySourceTitle = new Map<string, ArticleBlock[]>();
  const seenStillUrls = new Set<string>();

  blocks
    .filter((block) => block.type === "image" && isVideoStillImage(block.alt, block.src))
    .forEach((block) => {
      if (!block.src || seenStillUrls.has(block.src)) {
        return;
      }

      seenStillUrls.add(block.src);
      const sourceTitle = block.sourceTitle || "Review stills";
      const sourceStills = stillsBySourceTitle.get(sourceTitle) || [];

      if (sourceStills.length < targetVideoStillCount) {
        sourceStills.push(block);
        stillsBySourceTitle.set(sourceTitle, sourceStills);
      }
    });

  if (!stillsBySourceTitle.size) {
    return baseBlocks;
  }

  const stopIndex = baseBlocks.findIndex(
    (block) =>
      block.type === "heading" &&
      shouldStopVideoStillReflowAtHeading(normalizeHeading(block.text)),
  );
  const bodyEndIndex = stopIndex === -1 ? baseBlocks.length : stopIndex;
  const headingIndexes: number[] = [];
  let hasSeenBodyText = false;

  baseBlocks.slice(0, bodyEndIndex).forEach((block, index) => {
    if (block.type === "heading") {
      const heading = normalizeHeading(block.text);

      if (hasSeenBodyText && !shouldSkipVideoStillHeading(heading)) {
        headingIndexes.push(index);
      }

      return;
    }

    if (
      (block.type === "paragraph" || block.type === "list") &&
      !block.className?.includes("article-compact-links") &&
      block.text.trim().length > 80
    ) {
      hasSeenBodyText = true;
    }
  });

  if (!headingIndexes.length) {
    return baseBlocks;
  }

  const insertions = new Map<number, ArticleBlock[]>();

  stillsBySourceTitle.forEach((sourceStills, sourceTitle) => {
    const scoredHeadingIndexes = headingIndexes.filter((headingIndex) => {
      const block = baseBlocks[headingIndex];

      return getProductMatchScore(block?.text || "", sourceTitle) > 0;
    });
    const insertionIndexes = getIntentionalInsertionIndexes(
      headingIndexes,
      scoredHeadingIndexes,
      sourceStills.length,
    );

    sourceStills.forEach((still, index) => {
      const targetIndex = insertionIndexes[index];

      if (targetIndex === undefined) {
        return;
      }

      const existing = insertions.get(targetIndex) || [];

      existing.push(still);
      insertions.set(targetIndex, existing);
    });
  });

  return baseBlocks.flatMap((block, index) => {
    const insertedBlocks = insertions.get(index) || [];

    return insertedBlocks.length ? [...insertedBlocks, block] : [block];
  });
}

function formatArticleDate(value: string | null) {
  if (!value) {
    return "";
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

function isVersusArticle(article: { articleType: string | null; title: string }) {
  return article.articleType === "versus" || /\b(?:vs\.?|versus)\b/i.test(article.title);
}

function getVideoStillBlocksFromContent(
  content: string,
  keyPrefix: string,
  sourceTitle = "",
): ArticleBlock[] {
  const stills: ArticleBlock[] = [];
  const seenUrls = new Set<string>();
  const imageMatches = content.matchAll(/!\[([^\]]*)]\((https?:\/\/[^)]+)\)/g);

  for (const [index, match] of Array.from(imageMatches).entries()) {
    const alt = match[1] || "Video still";
    const src = match[2] || "";

    if (!src || seenUrls.has(src) || !isVideoStillImage(alt, src)) {
      continue;
    }

    seenUrls.add(src);
    stills.push({
      alt,
      key: `${keyPrefix}-video-still-${index}`,
      sourceTitle,
      src,
      text: alt,
      type: "image",
    });
  }

  return stills;
}

function getVersusSourceVideoStillBlocks(article: {
  articleType: string | null;
  sourceArticles: Array<{ content: string; id: string; title: string }>;
  title: string;
}) {
  if (!isVersusArticle(article)) {
    return [];
  }

  const seenUrls = new Set<string>();

  return article.sourceArticles.flatMap((sourceArticle, sourceIndex) =>
    getVideoStillBlocksFromContent(
      sourceArticle.content,
      `source-${sourceArticle.id || sourceIndex}`,
      sourceArticle.title,
    )
      .filter((block) => {
        if (!block.src || seenUrls.has(block.src)) {
          return false;
        }

        seenUrls.add(block.src);
        return true;
      })
      .slice(0, targetVideoStillCount),
  );
}

export async function generateMetadata({
  params,
}: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = await getPublishedArticleBySlug(slug);

  if (!article) {
    return {
      title: "Review not found",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const comparisonSourceImages =
    isVersusArticle(article) && !article.featuredImageUrl
      ? article.sourceArticles
          .filter((sourceArticle) => sourceArticle.featuredImageUrl)
          .slice(0, 2)
      : [];
  const metadataImages =
    article.featuredImageUrl
        ? [
            {
              url: article.featuredImageUrl,
              alt: article.title,
            },
          ]
        : comparisonSourceImages.length >= 2
          ? comparisonSourceImages.map((sourceArticle) => ({
              url: sourceArticle.featuredImageUrl,
              alt: sourceArticle.title,
            }))
          : undefined;

  return {
    title: article.seoTitle,
    description: article.seoDescription,
    alternates: {
      canonical: `/articles/${article.slug}`,
      types: {
        "application/rss+xml": "/rss.xml",
      },
    },
    openGraph: {
      type: "article",
      title: article.seoTitle,
      description: article.seoDescription,
      url: `/articles/${article.slug}`,
      images: metadataImages,
    },
    twitter: {
      card: "summary_large_image",
      title: article.seoTitle,
      description: article.seoDescription,
      images: metadataImages?.map((image) => image.url),
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function ArticleDetailPage({ params }: ArticlePageProps) {
  const { slug } = await params;
  const article = await getPublishedArticleBySlug(slug);

  if (!article) {
    notFound();
  }

  const articles = await getPublishedArticles();
  const currentArticleIndex = articles.findIndex((item) => item.slug === article.slug);
  const nextArticle =
    currentArticleIndex >= 0 ? articles[currentArticleIndex + 1] : null;
  const relatedArticles = getRelatedArticles(article, articles);
  const articleCategory = getArticleCategory(article);
  const isNewsArticle = /lyric vinyl/i.test(article.title);
  const articleUrl = `https://runplayback.com/articles/${article.slug}`;
  const plainArticleText = getPlainArticleText(article.content);
  const articleVideos = article.videos.length
    ? article.videos
    : article.video
      ? [article.video]
      : [];
  const comparisonSourceImages =
    isVersusArticle(article) && !article.featuredImageUrl
      ? article.sourceArticles
          .filter((sourceArticle) => sourceArticle.featuredImageUrl)
          .slice(0, 2)
      : [];
  const articleImageUrls = article.featuredImageUrl
      ? [article.featuredImageUrl]
      : comparisonSourceImages.length >= 2
        ? comparisonSourceImages.map((sourceArticle) => sourceArticle.featuredImageUrl)
        : [];
  const shareLinks = [
    {
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(articleUrl)}`,
      label: "Facebook",
      platform: "facebook" as const,
    },
    {
      href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(articleUrl)}&text=${encodeURIComponent(article.title)}`,
      label: "X",
      platform: "x" as const,
    },
    {
      href: `https://www.threads.net/intent/post?url=${encodeURIComponent(articleUrl)}&text=${encodeURIComponent(article.title)}`,
      label: "Threads",
      platform: "threads" as const,
    },
    {
      href: `mailto:?subject=${encodeURIComponent(article.title)}&body=${encodeURIComponent(articleUrl)}`,
      label: "Email",
      platform: "email" as const,
    },
  ];
  const isComparisonArticle = isVersusArticle(article);
  const orderedVideoDescriptionLinks = buildStrictPublicDescriptionLinks(
    ...articleVideos.map((video) => video.affiliateLinks || []),
  );
  const fallbackArticleLinks = isComparisonArticle
    ? []
    : buildStrictPublicDescriptionLinks(article.links);
  const displayArticleLinks = orderDisplayLinksForArticle(
    article.slug,
    article.title,
    sanitizePublicDisplayLinks(
      orderedVideoDescriptionLinks.length ? orderedVideoDescriptionLinks : fallbackArticleLinks,
    ),
  );
  const rawArticleBlocks = buildArticleBlocks(
    article.content,
    article.featuredImageUrl,
    article.video?.youtubeVideoId,
    displayArticleLinks,
    isComparisonArticle,
    isNewsArticle,
  );
  const articleBlocksWithFallback = isComparisonArticle
    ? rawArticleBlocks
    : addFallbackArticleImage(rawArticleBlocks, article.slug, article.video?.youtubeVideoId, article.title);
  // Comparison images belong to the authored product sections, never global spacing.
  const articleBlocks = articleBlocksWithFallback;
  const hasAffiliateLinks = displayArticleLinks.some((link) =>
    isAffiliateEligibleUrl(link.url),
  );
  const relatedReviewsSection = relatedArticles.length ? (
    <section className="article-related-section" aria-label="Related reviews">
      <h2>Related Reviews</h2>
      <div className="article-related-links">
        {relatedArticles.map((relatedArticle) => (
          <Link href={`/articles/${relatedArticle.slug}`} key={relatedArticle.id}>
            {relatedArticle.title}
          </Link>
        ))}
      </div>
    </section>
  ) : null;
  const articleLinksSection = displayArticleLinks.length ? (
    <section
      className="article-related-section article-links-section"
      aria-label="Review links"
    >
      <h2>Links</h2>
      <div className="article-related-links article-links-list">
        {displayArticleLinks.map((link) => (
          <a
            href={link.url}
            key={link.id}
            rel={getArticleLinkRel(link.url)}
            target="_blank"
          >
            {getArticleLinkLabel(link.label, link.url)}
          </a>
        ))}
      </div>
    </section>
  ) : null;
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${articleUrl}#article`,
        headline: article.title,
        datePublished: article.displayPublishedAt,
        dateModified: article.publishedAt || article.displayPublishedAt,
        description: article.seoDescription,
        image: articleImageUrls.length ? articleImageUrls : undefined,
        keywords: getArticleKeywords(article),
        wordCount: plainArticleText ? plainArticleText.split(/\s+/).length : undefined,
        author: {
          "@type": "Person",
          name: article.authorName,
        },
        publisher: {
          "@id": "https://runplayback.com/#organization",
        },
        mainEntityOfPage: {
          "@id": `${articleUrl}#webpage`,
        },
        ...(articleVideos.length
          ? {
              video: articleVideos.map((video) => ({
                "@id": `${articleUrl}#video-${video.youtubeVideoId}`,
              })),
            }
          : {}),
      },
      {
        "@type": "WebPage",
        "@id": `${articleUrl}#webpage`,
        url: articleUrl,
        name: article.seoTitle,
        description: article.seoDescription,
        isPartOf: {
          "@id": "https://runplayback.com/#website",
        },
        breadcrumb: {
          "@id": `${articleUrl}#breadcrumb`,
        },
        primaryImageOfPage: articleImageUrls[0]
          ? {
              "@type": "ImageObject",
              url: articleImageUrls[0],
            }
          : undefined,
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${articleUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: "https://runplayback.com/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Reviews",
            item: "https://runplayback.com/articles",
          },
          {
            "@type": "ListItem",
            position: 3,
            name: article.title,
            item: articleUrl,
          },
        ],
      },
      ...articleVideos.map((video) => ({
        "@type": "VideoObject",
        "@id": `${articleUrl}#video-${video.youtubeVideoId}`,
        name: video.title,
        description: article.seoDescription,
        thumbnailUrl: [
          `https://img.youtube.com/vi/${video.youtubeVideoId}/hqdefault.jpg`,
        ],
        embedUrl: `https://www.youtube.com/embed/${video.youtubeVideoId}`,
        url: video.videoUrl,
        uploadDate: video.publishedAt || article.displayPublishedAt,
        publisher: {
          "@id": "https://runplayback.com/#organization",
        },
      })),
    ],
  };

  return (
    <main className="page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
      />
      <article className={`legacy-page${article.slug === "lyric-vinyl-electric-cafe-racer" ? " article-lyric-vinyl-page" : ""}`}>
        <div className="page-kicker article-kicker">
          <span>{isVersusArticle(article) ? "Versus" : isComparisonArticle ? "Buying Guide" : isNewsArticle ? "Product Announcement" : "Review"}</span>
        </div>
        {!isNewsArticle && (
          <Link
            className="article-kicker-category"
            href={`/articles/categories/${articleCategory.slug}`}
          >
            {articleCategory.label}
          </Link>
        )}
        {comparisonSourceImages.length >= 2 ? (
          <div className="versus-hero-images" aria-label="Compared product images">
            {comparisonSourceImages.map((sourceArticle) => (
              <figure key={sourceArticle.id}>
                <img src={sourceArticle.featuredImageUrl} alt="" />
              </figure>
            ))}
          </div>
        ) : article.featuredImageUrl ? (
          <img className="hero-image" src={article.featuredImageUrl} alt={article.title} />
        ) : null}
        <div className={`copy article-content${isNewsArticle ? " article-news-content" : ""}${article.slug === "lyric-vinyl-electric-cafe-racer" ? " article-lyric-vinyl-content" : ""}`}>
          <h1>{article.title}</h1>
          <p className="article-author">
            Written by <strong>{article.authorName}</strong>
          </p>
          {article.displayPublishedAt ? (
            <p className="article-date">
              {formatArticleDate(article.displayPublishedAt)}
            </p>
          ) : null}
          {hasAffiliateLinks ? (
            <p className="affiliate-disclosure">{affiliateDisclosureText}</p>
          ) : null}
          {articleBlocks.map((block, index) => {
            let renderedBlock: ReactNode;

            if (block.type === "heading") {
              renderedBlock = (
                block.headingLevel === 3 ? <h3 key={block.key}>
                  {renderInlineText(block.text, `heading-${index}`)}
                </h3> : <h2 key={block.key}>
                  {renderInlineText(block.text, `heading-${index}`)}
                </h2>
              );
            } else if (block.type === "list") {
              renderedBlock = (
                <p className={block.className} key={block.key}>
                  {block.className?.includes("article-generated-link") ? null : (
                    <span aria-hidden="true">• </span>
                  )}
                  {block.href ? (
                    <a
                      className="inline-link"
                      href={block.href}
                      {...getArticleAnchorProps(block.href)}
                    >
                      {block.text}
                    </a>
                  ) : (
                    renderInlineText(block.text, `list-${index}`)
                  )}
                </p>
              );
            } else if (block.type === "table" && block.rows?.length) {
              renderedBlock = (
                <div className="article-table-scroll" key={block.key}>
                  <table className="article-spec-table">
                    <thead>
                      <tr>
                        {block.rows[0].map((cell, cellIndex) => (
                          <th key={`${block.key}-head-${cellIndex}`} scope="col">{cell}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.rows.slice(1).map((row, rowIndex) => (
                        <tr key={`${block.key}-row-${rowIndex}`}>
                          {row.map((cell, cellIndex) => (
                            <td key={`${block.key}-${rowIndex}-${cellIndex}`}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            } else if (block.type === "image" && block.src) {
              const imageHasAdjacentImage =
                isNewsArticle &&
                (articleBlocks[index - 1]?.type === "image" || articleBlocks[index + 1]?.type === "image");
              renderedBlock = (
                <figure className={`article-inline-image${imageHasAdjacentImage ? " article-inline-image-paired" : ""}`} key={block.key}>
                  <img src={block.src} alt={block.alt || ""} />
                  {isComparisonArticle && block.alt && article.slug !== "future-motion-antic-vs-jasion-poki-wheelie-assist-mini-bike-ew0ofdk1-we" ? (
                    <figcaption>{block.alt}</figcaption>
                  ) : null}
                </figure>
              );
            } else {
              renderedBlock = (
                <p className={block.className} key={block.key}>
                  {block.href ? (
                    <a
                      className="inline-link"
                      href={block.href}
                      {...getArticleAnchorProps(block.href)}
                    >
                      {block.text}
                    </a>
                  ) : (
                    renderInlineText(block.text, `paragraph-${index}`)
                  )}
                </p>
              );
            }

            return (
              <Fragment key={block.key}>
                {renderedBlock}
              </Fragment>
            );
          })}
        </div>
        {relatedReviewsSection}
        {articleLinksSection}
        {articleVideos.length ? (
          <section className="article-video-section" aria-label="Review videos">
            <h2 className="section-title">
              {articleVideos.length > 1 ? "Watch The Videos" : "Watch The Video"}
            </h2>
            <div className="article-video-list">
              {articleVideos.map((video) => (
                <div className="article-video-item" key={video.youtubeVideoId}>
                  <iframe
                    className="video-embed"
                    src={`https://www.youtube.com/embed/${video.youtubeVideoId}`}
                    title={video.title || `${article.title} video`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
              ))}
            </div>
          </section>
        ) : null}
        <section className="article-share-section" aria-label="Share this review">
          <h2 className="section-title">Share This {isNewsArticle ? "Article" : "Review"}</h2>
          <div className="article-share-links">
            {shareLinks.map((link) => (
              <a
                aria-label={`Share on ${link.label}`}
                href={link.href}
                key={link.label}
                rel="noopener noreferrer"
                target="_blank"
              >
                <ShareIcon platform={link.platform} />
              </a>
            ))}
          </div>
        </section>
        <nav className="article-navigation" aria-label={`${isNewsArticle ? "Article" : "Review"} navigation`}>
          <Link
            className="button secondary-button"
            href="/articles"
          >
            {isNewsArticle ? "All Articles" : "All Reviews"}
          </Link>
          {nextArticle ? (
            <Link
              className="button"
              href={`/articles/${nextArticle.slug}`}
            >
              {isNewsArticle ? "Next Article" : "Next Review"}
            </Link>
          ) : null}
        </nav>
      </article>
    </main>
  );
}
