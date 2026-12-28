import type { Metadata } from "next";
import { TableBookingForm } from "../components/table-booking-form";
import { getBookingSettings } from "../lib/booking-store";
import {getRestaurantSchedule} from "../lib/schedule-store";
import Link from "next/link";
import {JsonLd} from "../components/json-ld";
import {breadcrumbSchema} from "../lib/site";
import {sharingImageUrl} from "@/sanity/lib/links";
import {getMarketingPage, getMarketingPageMetadata, getPageSection, portableTextToPlainText} from "@/sanity/lib/pages";
import {getActiveBookingCampaign} from "@/sanity/lib/special-days";
import {SpecialDayBookingExperience} from "../christmas-booking/christmas-booking-experience";
import {getServiceAvailability} from "../lib/service-availability-store";
import {defaultServiceAvailability, publicServiceAvailability} from "../lib/service-availability";
import {defaultRestaurantSchedule} from "../lib/restaurant-schedule";

export const dynamic = "force-dynamic";
const fallbackMetadata: Metadata = {
  title: "Book a Table in Holytown, Motherwell",
  description: "Book a table online at Malabar Coast, an Indian restaurant and bar at 33 Main Street, Holytown, near Motherwell. Choose your date, time and party size.",
  alternates: { canonical: "/book-a-table" },
};

export async function generateMetadata(): Promise<Metadata> {
  const campaign = await getActiveBookingCampaign();
  if (!campaign) return getMarketingPageMetadata("book-a-table", "/book-a-table", fallbackMetadata);
  const sharingImage = campaign.seo?.image || campaign.desktopHero;
  return {
    title: `Book a Table in Holytown – ${campaign.seo?.title || campaign.title}`,
    description: campaign.seo?.description || campaign.heroText,
    alternates: {canonical: "/book-a-table"},
    robots: campaign.seo?.noIndex ? {index: false, follow: true} : undefined,
    openGraph: {url: "/book-a-table", title: campaign.seo?.title || campaign.title, description: campaign.seo?.description || campaign.heroText, images: [{url: sharingImageUrl(sharingImage.url), alt: sharingImage.alt}]},
  };
}

export default async function BookATablePage() {
  // The form refreshes hours and availability as soon as it loads, and the booking API checks
  // both again, so a failed read here should not take the page down.
  const [settings, schedule, page, activeCampaign, serviceAvailability] = await Promise.all([getBookingSettings(), getRestaurantSchedule().catch(() => defaultRestaurantSchedule), getMarketingPage("book-a-table"), getActiveBookingCampaign(), getServiceAvailability().catch(() => defaultServiceAvailability)]);
  const tableAvailability = publicServiceAvailability(serviceAvailability).table;
  const breadcrumbs = <JsonLd data={breadcrumbSchema(["Book a table", "/book-a-table"])} />;
  if (activeCampaign) return <>{breadcrumbs}<SpecialDayBookingExperience campaign={activeCampaign} settings={settings} schedule={schedule} availability={tableAvailability} /></>;
  const details = getPageSection(page, "booking-details");
  return <main className="bookingPage">
    {breadcrumbs}
    <section className="bookingIntro"><h1><span className="heroTopic">{page?.eyebrow || "Book a table · Holytown, Motherwell"}</span><span>{page?.heroHeading || <>Come sit<br />by the coast.</>}</span></h1><span>{page?.heroText || `Choose a date, arrival time and party size. We check the restaurant's live ${settings.capacity}-seat capacity before confirming your table.`}<span className="bookingIntroLinks"><Link href={page?.heroPrimaryLink?.href || "/menu"}>{page?.heroPrimaryLink?.label || "See what's cooking"} <b aria-hidden="true">↗</b></Link><Link href={page?.heroSecondaryLink?.href || "/hall"}>{page?.heroSecondaryLink?.label || "Planning something bigger?"} <b aria-hidden="true">↗</b></Link></span></span></section>
    <section className="bookingWorkspace"><div><p>{details?.eyebrow || "Before you book"}</p><h2>{details?.heading || <>A table prepared<br />for your people.</>}</h2>{portableTextToPlainText(details?.body) && <span>{portableTextToPlainText(details?.body)}</span>}<ul><li><b>{settings.sittingMinutes} minutes</b><span>Reserved for each table</span></li><li><b>Up to {settings.maximumPartySize}</b><span>Guests per online booking</span></li><li><b>{Math.ceil(settings.minimumLeadMinutes/60)} hours</b><span>Minimum booking notice</span></li></ul><nav className="bookingSideLinks"><Link href="/offers">Today&apos;s offers <span>→</span></Link><Link href="/faq">Questions before you book <span>→</span></Link></nav></div><div className="bookingFormCard"><TableBookingForm settings={settings} schedule={schedule} availability={tableAvailability} /></div></section>
  </main>;
}
