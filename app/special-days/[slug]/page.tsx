import type {Metadata} from 'next'
import {notFound, redirect} from 'next/navigation'
import {sharingImageUrl} from '@/sanity/lib/links'
import {getBookingSettings} from '../../lib/booking-store'
import {getRestaurantSchedule} from '../../lib/schedule-store'
import {isCampaignLive, getSpecialDayCampaign, getActiveBookingCampaign} from '@/sanity/lib/special-days'
import {SpecialDayBookingExperience} from '../../christmas-booking/christmas-booking-experience'
import {getServiceAvailability} from '../../lib/service-availability-store'
import {defaultServiceAvailability, publicServiceAvailability} from '../../lib/service-availability'
import {defaultRestaurantSchedule} from '../../lib/restaurant-schedule'
import {JsonLd} from '../../components/json-ld'
import {breadcrumbSchema} from '../../lib/site'

export const dynamic = 'force-dynamic'

export async function generateMetadata({params}: {params: Promise<{slug: string}>}): Promise<Metadata> {
  const {slug} = await params
  const [campaign, activeCampaign] = await Promise.all([getSpecialDayCampaign(slug), getActiveBookingCampaign()])
  if (!campaign || !isCampaignLive(campaign)) return {title: 'Special booking page', robots: {index: false, follow: false}}
  const sharingImage = campaign.seo?.image || campaign.desktopHero
  const canonical = campaign.slug === activeCampaign?.slug ? '/book-a-table' : `/special-days/${campaign.slug}`
  return {
    title: campaign.seo?.title || campaign.title,
    description: campaign.seo?.description || campaign.heroText,
    alternates: {canonical},
    robots: campaign.seo?.noIndex ? {index: false, follow: true} : undefined,
    openGraph: {url: canonical, title: campaign.seo?.title || campaign.title, description: campaign.seo?.description || campaign.heroText, images: [{url: sharingImageUrl(sharingImage.url), alt: sharingImage.alt}]},
  }
}

export default async function SpecialDayPage({params}: {params: Promise<{slug: string}>}) {
  const {slug} = await params
  const [campaign, settings, schedule, serviceAvailability] = await Promise.all([getSpecialDayCampaign(slug), getBookingSettings(), getRestaurantSchedule().catch(() => defaultRestaurantSchedule), getServiceAvailability().catch(() => defaultServiceAvailability)])
  if (!campaign) notFound()
  // Links shared for an event keep circulating after it ends. Temporary, because the same
  // address is used again the following year.
  if (!isCampaignLive(campaign)) redirect('/book-a-table')
  return <>
    <JsonLd data={breadcrumbSchema([campaign.title, `/special-days/${campaign.slug}`])}/>
    <SpecialDayBookingExperience campaign={campaign} settings={settings} schedule={schedule} availability={publicServiceAvailability(serviceAvailability).table}/>
  </>
}
