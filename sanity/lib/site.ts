import {site} from "@/app/lib/site";
import {getSanityClient} from "./client";
import {siteSettingsQuery} from "./queries";
import {sanitisePublicLink, type PublicContentLink} from "./links";

export type SiteLink = PublicContentLink;
export type SiteSettings = {
  restaurantName: string;
  legalName: string;
  shortDescription: string;
  description: string;
  establishedDate: string;
  siteUrl: string;
  phone: string;
  email: string;
  reservationEmail: string;
  address: {streetAddress: string; locality: string; region: string; postalCode: string; country: string};
  coordinates: {latitude: number; longitude: number};
  mapUrl: string;
  mapEmbedUrl: string;
  socialLinks: Array<{platform: string; url: string}>;
  primaryNavigation: SiteLink[];
  footerNavigation: SiteLink[];
  announcement: string;
  footerEyebrow: string;
  footerHeading: string;
  footerText: string;
  footerCreditLabel: string;
  footerCreditUrl: string;
  copyrightText: string;
  logo: {url: string; alt: string};
  lightLogo: {url: string; alt: string};
  defaultSeo?: {title?: string; description?: string; noIndex?: boolean; image?: {url: string; alt?: string}};
};

export const fallbackSiteSettings: SiteSettings = {
  restaurantName: site.name,
  legalName: site.legalName,
  shortDescription: site.shortDescription,
  description: site.description,
  establishedDate: "2026-06-01",
  siteUrl: site.url,
  phone: "",
  email: "reservations@malabarcoast.co.uk",
  reservationEmail: "reservations@malabarcoast.co.uk",
  address: {
    streetAddress: site.address.streetAddress,
    locality: site.address.addressLocality,
    region: site.address.addressRegion,
    postalCode: site.address.postalCode,
    country: site.address.addressCountry,
  },
  coordinates: site.geo,
  mapUrl: site.maps.directionsUrl,
  mapEmbedUrl: site.maps.embedUrl,
  socialLinks: [
    {platform: "Instagram", url: "https://www.instagram.com/malabarcoastuk"},
    {platform: "Facebook", url: "https://www.facebook.com/p/Malabar-Coast-61589380673072/"},
    {platform: "TikTok", url: "https://www.tiktok.com/@malabar.coast"},
  ],
  primaryNavigation: [
    {label: "Our story", href: "/story"},
    {label: "The menu", href: "/menu"},
    {label: "Takeaway & delivery", href: "/takeaway"},
    {label: "Offers", href: "/offers"},
    {label: "Book a table", href: "/book-a-table"},
    {label: "Our restaurant", href: "/restaurant"},
    {label: "Special events", href: "/hall", eyebrow: "Events & private dining", description: "Celebrate, gather and enquire about the private event space"},
    {label: "Good to know", href: "/faq"},
    {label: "Your order", href: "/checkout"},
  ],
  footerNavigation: [
    {label: "Payments", href: "/payments"},
    {label: "Returns", href: "/returns"},
    {label: "Cookie", href: "/cookie"},
    {label: "Privacy", href: "/privacy"},
  ],
  announcement: "",
  footerEyebrow: "Stay close to the coast",
  footerHeading: "Our socials",
  footerText: "Follow the kitchen, new dishes and moments from Malabar Coast.",
  footerCreditLabel: "Made by Codrantlabs.in",
  footerCreditUrl: "https://codrantlabs.in/",
  copyrightText: "© 2026 Malabar Coast™. All rights reserved.",
  logo: {url: "/malabar.png", alt: "Malabar Coast"},
  lightLogo: {url: "/malabar.png", alt: "Malabar Coast"},
  defaultSeo: {
    title: "Malabar Coast UK | Indian Restaurant & Bar in Holytown",
    description: site.description,
    image: {url: "/og/home.jpg", alt: "An Indian restaurant table with tandoor and coastal dishes"},
  },
};

export async function getSiteSettings(): Promise<SiteSettings> {
  const client = getSanityClient();
  if (!client) return fallbackSiteSettings;
  try {
    const settings = await client.fetch(siteSettingsQuery, {}, {next: {revalidate: 60, tags: ["sanity-site-settings"]}}) as Partial<SiteSettings> | null;
    if (!settings?.restaurantName) return fallbackSiteSettings;
    const safePrimaryNavigation = settings.primaryNavigation
      ?.map(sanitisePublicLink)
      .filter((link): link is SiteLink => Boolean(link))
      .map((link) => link.href === "/#reservations"
        ? {...link, label: "Book your table", href: "/book-a-table"}
        : link)
      .filter((link, index, links) => links.findIndex((candidate) => candidate.href === link.href) === index) ?? [];
    const safeFooterNavigation = settings.footerNavigation?.map(sanitisePublicLink).filter((link): link is SiteLink => Boolean(link)) ?? [];
    const primaryNavigation = safePrimaryNavigation.length ? safePrimaryNavigation : fallbackSiteSettings.primaryNavigation;
    const offersLink = {label: "Offers", href: "/offers"};
    const navigationWithOffers = primaryNavigation.some((link) => link.href === offersLink.href)
      ? primaryNavigation
      : [...primaryNavigation.slice(0, 2), offersLink, ...primaryNavigation.slice(2)];
    const bookingLink = {label: "Book a table", href: "/book-a-table"};
    const navigationWithBooking = navigationWithOffers.some((link) => link.href === bookingLink.href)
      ? navigationWithOffers
      : [...navigationWithOffers.slice(0, 3), bookingLink, ...navigationWithOffers.slice(3)];
    return {
      ...fallbackSiteSettings,
      ...settings,
      address: {...fallbackSiteSettings.address, ...(settings.address ?? {})},
      coordinates: {...fallbackSiteSettings.coordinates, ...(settings.coordinates ?? {})},
      mapEmbedUrl: sanitiseGoogleMapsEmbedUrl(settings.mapEmbedUrl),
      logo: fallbackSiteSettings.logo,
      lightLogo: fallbackSiteSettings.lightLogo,
      primaryNavigation: navigationWithBooking.some((link) => link.href === "/takeaway") ? navigationWithBooking : [...navigationWithBooking.slice(0, 3), {label: "Takeaway & delivery", href: "/takeaway"}, ...navigationWithBooking.slice(3)],
      footerNavigation: safeFooterNavigation.length ? safeFooterNavigation : fallbackSiteSettings.footerNavigation,
      socialLinks: settings.socialLinks?.length ? settings.socialLinks : fallbackSiteSettings.socialLinks,
    };
  } catch (error) {
    console.error("Sanity site settings fetch failed; using the checked-in site fallback.", error instanceof Error ? error.name : "UnknownError");
    return fallbackSiteSettings;
  }
}

function sanitiseGoogleMapsEmbedUrl(value: string | undefined) {
  if (!value) return fallbackSiteSettings.mapEmbedUrl;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "www.google.com" && url.pathname === "/maps/embed") {
      return url.toString();
    }
  } catch {}
  return fallbackSiteSettings.mapEmbedUrl;
}
