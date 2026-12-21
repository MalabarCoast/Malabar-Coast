import {getSanityClient} from "./client";
import type {CmsImage} from "./menu";
import {marketingPageQuery, publicPageIndexQuery} from "./queries";
import type {SiteLink} from "./site";
import {sanitisePublicLink} from "./links";
import type {Metadata} from "next";

type PortableTextSpan = {_type?: string; text?: string};
type PortableTextBlock = {_type?: string; children?: PortableTextSpan[]};

export type MarketingSection = {
  _key: string;
  _type: "contentSection" | "callToAction";
  internalName?: string;
  eyebrow?: string;
  heading?: string;
  body?: PortableTextBlock[];
  text?: string;
  image?: CmsImage;
  secondaryImage?: CmsImage;
  gallery?: CmsImage[];
  links?: SiteLink[];
  items?: Array<{_key: string; title: string; text?: string; shortLabel?: string}>;
  featuredDishes?: Array<{_key?: string; itemId: string; image: CmsImage; note?: string}>;
  primaryLink?: SiteLink;
  secondaryLink?: SiteLink;
  shortLabel?: string;
  note?: string;
  theme?: string;
};

export type MarketingPage = {
  pageKey: string;
  title: string;
  eyebrow?: string;
  heroHeading?: string;
  heroText?: string;
  heroImage?: CmsImage;
  heroPrimaryLink?: SiteLink;
  heroSecondaryLink?: SiteLink;
  heroTertiaryLink?: SiteLink;
  sections?: MarketingSection[];
  seo?: {
    title?: string;
    description?: string;
    noIndex?: boolean;
    image?: CmsImage;
  };
};

export async function getMarketingPage(pageKey: string): Promise<MarketingPage | null> {
  const client = getSanityClient();
  if (!client) return null;
  try {
    const page = await client.fetch(marketingPageQuery, {pageKey}, {next: {revalidate: 60, tags: [`sanity-page-${pageKey}`]}}) as MarketingPage | null;
    if (!page) return null;
    return {
      ...page,
      heroPrimaryLink: sanitisePublicLink(page.heroPrimaryLink),
      heroSecondaryLink: sanitisePublicLink(page.heroSecondaryLink),
      heroTertiaryLink: sanitisePublicLink(page.heroTertiaryLink),
      sections: page.sections?.map((section) => ({
        ...section,
        primaryLink: sanitisePublicLink(section.primaryLink),
        secondaryLink: sanitisePublicLink(section.secondaryLink),
        links: section.links?.map(sanitisePublicLink).filter((link): link is SiteLink => Boolean(link)),
      })),
    };
  } catch (error) {
    console.error(`Sanity ${pageKey} page fetch failed; using checked-in page copy.`, error instanceof Error ? error.name : "UnknownError");
    return null;
  }
}

export function getPageSection(page: MarketingPage | null, key: string) {
  return page?.sections?.find((section) => section._key === key);
}

export function portableTextToPlainText(blocks?: PortableTextBlock[]) {
  return blocks?.map((block) => block.children?.map((child) => child.text || "").join("") || "").filter(Boolean).join("\n\n") || "";
}

export async function getMarketingPageMetadata(pageKey: string, canonical: string, fallback: Metadata): Promise<Metadata> {
  const page = await getMarketingPage(pageKey);
  const seo = page?.seo;
  const title = seo?.title || fallback.title;
  const description = seo?.description || fallback.description;
  const image = seo?.image?.url;
  return {
    ...fallback,
    title,
    description,
    alternates: {canonical},
    robots: seo?.noIndex ? {index: false, follow: false} : fallback.robots,
    openGraph: {
      ...fallback.openGraph,
      title: typeof title === "string" ? title : undefined,
      description: typeof description === "string" ? description : undefined,
      url: canonical,
      images: image ? [{url: image, alt: seo?.image?.alt || page?.title || ""}] : fallback.openGraph?.images,
    },
    twitter: {
      card: "summary_large_image",
      title: typeof title === "string" ? title : undefined,
      description: description || undefined,
      images: image ? [image] : undefined,
    },
  };
}

type PageIndexEntry = {pageKey?: string; _updatedAt?: string; noIndex?: boolean};
type PublicPageIndex = {marketing: PageIndexEntry[]; legal: PageIndexEntry[]; menu: PageIndexEntry | null; menuChangedAt?: string};

export async function getPublicPageIndex(): Promise<PublicPageIndex> {
  const empty: PublicPageIndex = {marketing: [], legal: [], menu: null};
  try {
    const client = getSanityClient();
    return client ? await client.fetch<PublicPageIndex>(publicPageIndexQuery, {}, {next: {revalidate: 60, tags: ["sanity-public-index"]}}) : empty;
  } catch {
    return empty;
  }
}
