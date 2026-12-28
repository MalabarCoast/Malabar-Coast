import {getSanityClient} from "./client";
import type {CmsImage} from "./menu";
import {marketingPageQuery, publicPageIndexQuery} from "./queries";
import type {SiteLink} from "./site";
import {sanitisePublicLink, sharingImageUrl} from "./links";
import {site} from "@/app/lib/site";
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

// Copy written by the original seed script, before the pages had proper search copy.
// A field that still holds its seeded value falls back to the improved copy checked in
// with each page. Anything an editor has since typed in Sanity is always kept.
const seededCopy: Record<string, {eyebrow?: string; title?: string; description?: string}> = {
  home: {eyebrow: "Indian Cuisine & Bar · Holytown"},
  restaurant: {
    eyebrow: "Our restaurant · Holytown",
    title: "Restaurant in Holytown",
    description: "Coastal South Indian cooking and warm hospitality at Malabar Coast in Holytown.",
  },
  hall: {
    eyebrow: "Private gatherings · Holytown",
    title: "Private Event Hall in Holytown",
    description: "A private event hall at Malabar Coast with a bar, stage and flexible floor.",
  },
  offers: {
    title: "Offers & Promotions",
    description: "Current dining, collection and seasonal offers from Malabar Coast in Holytown.",
  },
  "book-a-table": {
    eyebrow: "Book your table · Holytown",
    title: "Book a Table",
    description: "Reserve a table at Malabar Coast in Holytown.",
  },
  faq: {
    eyebrow: "Good to know · Clear answers",
    title: "Restaurant FAQs",
    description: "Answers about dining, the private hall, ordering and Southern Indian coastal food at Malabar Coast.",
  },
  story: {description: "Follow the food story from Calicut's spice ports to the Malabar Coast table in Holytown."},
  "story-calicut": {description: "How pepper, monsoon winds and cultural exchange shaped the food of the Malabar Coast."},
};

export function withoutSeededCopy(page: MarketingPage): MarketingPage {
  const seeded = seededCopy[page.pageKey];
  if (!seeded) return page;
  const edited = (value: string | undefined, original: string | undefined) => value?.trim() === original ? undefined : value;
  return {
    ...page,
    eyebrow: edited(page.eyebrow, seeded.eyebrow),
    seo: page.seo && {
      ...page.seo,
      title: edited(page.seo.title, seeded.title),
      description: edited(page.seo.description, seeded.description),
    },
  };
}

export async function getMarketingPage(pageKey: string): Promise<MarketingPage | null> {
  const client = getSanityClient();
  if (!client) return null;
  try {
    const page = await client.fetch(marketingPageQuery, {pageKey}, {next: {revalidate: 60, tags: [`sanity-page-${pageKey}`]}}) as MarketingPage | null;
    if (!page) return null;
    return {
      ...withoutSeededCopy({...page, pageKey}),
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
  const image = seo?.image?.url && sharingImageUrl(seo.image.url);
  return {
    ...fallback,
    title,
    description,
    alternates: {canonical},
    robots: seo?.noIndex ? {index: false, follow: false} : fallback.robots,
    openGraph: {
      type: "website",
      siteName: site.name,
      locale: "en_GB",
      images: ["/og/home.jpg"],
      ...fallback.openGraph,
      title: typeof title === "string" ? title : undefined,
      description: typeof description === "string" ? description : undefined,
      url: canonical,
      ...(image ? {images: [{url: image, alt: seo?.image?.alt || page?.title || ""}]} : {}),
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
