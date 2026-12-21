import type {MetadataRoute} from "next";
import {listCareers} from "./lib/career-store";
import {careerSlug, isPublicCareer} from "./lib/careers";
import {absoluteUrl, pageLastUpdated} from "./lib/site";
import {getLiveSpecialDayCampaigns, getActiveBookingCampaign} from "@/sanity/lib/special-days";

const updated = (path: keyof typeof pageLastUpdated) => new Date(`${pageLastUpdated[path]}T00:00:00.000Z`);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [
    {url: absoluteUrl("/"), lastModified: updated("/"), changeFrequency: "weekly", priority: 1},
    {url: absoluteUrl("/menu"), lastModified: updated("/menu"), changeFrequency: "weekly", priority: .95},
    {url: absoluteUrl("/offers"), lastModified: updated("/offers"), changeFrequency: "daily", priority: .9},
    {url: absoluteUrl("/book-a-table"), lastModified: updated("/book-a-table"), changeFrequency: "weekly", priority: .95},
    {url: absoluteUrl("/restaurant"), lastModified: updated("/restaurant"), changeFrequency: "monthly", priority: .9},
    {url: absoluteUrl("/hall"), lastModified: updated("/hall"), changeFrequency: "monthly", priority: .9},
    {url: absoluteUrl("/careers"), lastModified: updated("/careers"), changeFrequency: "weekly", priority: .7},
    {url: absoluteUrl("/story"), lastModified: updated("/story"), changeFrequency: "monthly", priority: .75},
    {url: absoluteUrl("/story/calicut"), lastModified: updated("/story/calicut"), changeFrequency: "yearly", priority: .6},
    {url: absoluteUrl("/faq"), lastModified: updated("/faq"), changeFrequency: "monthly", priority: .8},
    {url: absoluteUrl("/payments"), lastModified: updated("/payments"), changeFrequency: "yearly", priority: .35},
    {url: absoluteUrl("/returns"), lastModified: updated("/returns"), changeFrequency: "yearly", priority: .35},
    {url: absoluteUrl("/cookie"), lastModified: updated("/cookie"), changeFrequency: "yearly", priority: .3},
    {url: absoluteUrl("/privacy"), lastModified: updated("/privacy"), changeFrequency: "yearly", priority: .3},
  ];

  const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/London"}).format(new Date());
  const [careerRecords, specialDayCampaigns, activeCampaign] = await Promise.all([
    listCareers().catch(() => {console.warn("Career sitemap entries unavailable."); return []; }),
    getLiveSpecialDayCampaigns(),
    getActiveBookingCampaign(),
  ]);
  const careers: MetadataRoute.Sitemap = careerRecords
    .filter((job) => isPublicCareer(job, today))
    .map((job) => ({url: absoluteUrl(`/careers/${careerSlug(job)}`), lastModified: Number.isFinite(Date.parse(job.updatedAt)) ? new Date(job.updatedAt) : undefined}));
  const specialDays: MetadataRoute.Sitemap = specialDayCampaigns.filter((campaign) => campaign.slug !== activeCampaign?.slug).map((campaign) => ({url: absoluteUrl(`/special-days/${campaign.slug}`), lastModified: new Date(campaign.updatedAt)}));
  const booking = pages.find((page) => page.url === absoluteUrl("/book-a-table"));
  if (booking && activeCampaign && Number.isFinite(Date.parse(activeCampaign._updatedAt))) booking.lastModified = new Date(activeCampaign._updatedAt);
  const publicPages = activeCampaign?.seo?.noIndex ? pages.filter((page) => page.url !== absoluteUrl("/book-a-table")) : pages;
  return [...publicPages, ...specialDays, ...careers].filter((page, index, all) => all.findIndex((other) => other.url === page.url) === index);
}
