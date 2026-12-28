import {getMarketingPage, getMarketingPageMetadata, getPageSection, portableTextToPlainText} from "@/sanity/lib/pages";
import {HomeExperience, type HomeCmsContent} from "./home-experience";
import {getMenuContent} from "@/sanity/lib/menu";
import {getTestimonials} from "@/sanity/lib/testimonials";
import {getActiveDailySpecials} from "@/sanity/lib/daily-specials";
import {getBookingSettings} from "./lib/booking-store";
import type {Metadata} from "next";
import {getSiteSettings} from "@/sanity/lib/site";
import {getRestaurantSchedule} from "./lib/schedule-store";
import {getServiceAvailability} from "./lib/service-availability-store";
import {publicServiceAvailability} from "./lib/service-availability";
import {getActivePromotions} from "@/sanity/lib/promotions";
import {site} from "./lib/site";
import {fallbackFeaturedDishes} from "./lib/brand-content";
import {getActiveBookingCampaign} from "@/sanity/lib/special-days";

const homeTitle = "Malabar Coast | Indian Restaurant in Holytown, Motherwell";
const fallbackMetadata: Metadata = {
  title: {absolute: homeTitle},
  description: site.description,
  alternates: {canonical: "/"},
};

export async function generateMetadata() {
  const metadata = await getMarketingPageMetadata("home", "/", fallbackMetadata);
  return {
    ...metadata,
    title: fallbackMetadata.title,
    description: fallbackMetadata.description,
    openGraph: {
      ...metadata.openGraph,
      title: homeTitle,
      description: fallbackMetadata.description,
    },
    twitter: {...metadata.twitter, card: "summary_large_image", title: homeTitle, description: site.description},
  };
}

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [page, {items: menuItems}, testimonials, dailySpecials, promotions, bookingSettings, siteSettings, schedule, serviceAvailability, activeCampaign] = await Promise.all([getMarketingPage("home"), getMenuContent(), getTestimonials(), getActiveDailySpecials(), getActivePromotions(), getBookingSettings().catch(() => null), getSiteSettings(), getRestaurantSchedule().catch(() => null), getServiceAvailability().catch(() => null), getActiveBookingCampaign()]);
  const overview = getPageSection(page, "home-overview");
  const menu = getPageSection(page, "home-menu");
  const reservations = getPageSection(page, "home-reservations");
  const content: HomeCmsContent = page ? {
    heroEyebrow: page.eyebrow,
    heroHeading: page.heroHeading,
    heroText: page.heroText,
    heroImage: page.heroImage,
    heroPrimaryLink: page.heroPrimaryLink,
    heroSecondaryLink: page.heroSecondaryLink,
    heroTertiaryLink: page.heroTertiaryLink,
    overviewEyebrow: overview?.eyebrow,
    overviewHeading: overview?.heading,
    overviewText: portableTextToPlainText(overview?.body),
    menuEyebrow: menu?.eyebrow,
    menuHeading: menu?.heading,
    menuText: portableTextToPlainText(menu?.body),
    featuredDishes: menu?.featuredDishes,
    reservationEyebrow: reservations?.eyebrow,
    reservationHeading: reservations?.heading,
    reservationText: reservations?.text,
    reservationPrimaryLink: reservations?.primaryLink,
    reservationSecondaryLink: reservations?.secondaryLink,
    mapUrl: siteSettings.mapUrl,
    mapEmbedUrl: siteSettings.mapEmbedUrl,
    coordinates: siteSettings.coordinates,
    establishedDate: siteSettings.establishedDate,
    testimonials,
  } : {};
  const featuredIds = new Set<string>([...(menu?.featuredDishes ?? []).map((dish) => dish.itemId), ...fallbackFeaturedDishes.map((dish) => dish.id)]);
  return <HomeExperience content={content} menuItems={menuItems.filter((item) => featuredIds.has(item.id))} dailySpecials={dailySpecials} promotions={promotions} bookingSettings={bookingSettings} schedule={schedule} tableAvailability={serviceAvailability ? publicServiceAvailability(serviceAvailability).table : null} activeCampaignTitle={activeCampaign?.title} />;
}
