import type {Metadata} from "next";
import Link from "next/link";
import {getMenuContent} from "@/sanity/lib/menu";
import {getSiteSettings} from "@/sanity/lib/site";
import {AddToOrder} from "../components/add-to-order";
import {JsonLd} from "../components/json-ld";
import {formatPrice} from "../lib/menu";
import {absoluteUrl} from "../lib/site";
import {getRestaurantSchedule} from "../lib/schedule-store";
import {getServiceAvailability} from "../lib/service-availability-store";
import {publicServiceAvailability, serviceUnavailableMessage} from "../lib/service-availability";
import {OpeningHours} from "../components/opening-hours";
import "./takeaway.css";

const title = "Indian Takeaway & Delivery in Holytown, Motherwell";
const description = "Order Indian takeaway from Malabar Coast in Holytown. Browse curries, tandoori dishes, Kerala specialities and biriyani for collection or local delivery.";

const fallbackMetadata: Metadata = {
  title,
  description,
  alternates: {canonical: "/takeaway"},
  openGraph: {type: "website", url: "/takeaway", title, description, images: ["/og/menu.png"]},
  twitter: {card: "summary_large_image", title, description, images: ["/og/menu.png"]},
};

export async function generateMetadata(): Promise<Metadata> {
  const [{page}, settings] = await Promise.all([getMenuContent(), getSiteSettings()]);
  return {...fallbackMetadata, robots: page.seo?.noIndex || settings.defaultSeo?.noIndex ? {index: false, follow: false} : undefined};
}

export const dynamic = "force-dynamic";

export default async function TakeawayPage() {
  const [{categories, items, source}, settings, schedule, controls] = await Promise.all([
    getMenuContent(), getSiteSettings(), getRestaurantSchedule().catch(() => null), getServiceAvailability().catch(() => null),
  ]);
  const orderable = items.filter((item) => item.available && item.onlineOrdering && !item.hidePrice && item.pricePence !== null);
  const availableCategories = categories.filter((category) => orderable.some((item) => item.category === category.slug));
  const featured = availableCategories.flatMap((category) => {
    const choices = orderable.filter((item) => item.category === category.slug);
    return choices.find((item) => item.featured) || choices[0];
  }).slice(0, 6);
  const availability = controls ? publicServiceAvailability(controls) : null;
  const canOrder = availability && (availability.collection.enabled || availability.delivery.enabled);
  const showAddButtons = Boolean(canOrder && (source === "sanity" || process.env.NODE_ENV !== "production"));

  return <main className="takeawayPage">
    <JsonLd data={{"@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      {"@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/")},
      {"@type": "ListItem", position: 2, name: "Indian takeaway", item: absoluteUrl("/takeaway")},
    ]}} />
    <section className="takeawayHero" aria-labelledby="takeaway-title">
      <div>
        <p className="takeawayEyebrow">Malabar Coast · Holytown, Motherwell</p>
        <h1 id="takeaway-title">Indian takeaway &amp; delivery in Holytown.</h1>
        <p>Bring our Indian kitchen home. Choose from tandoori dishes, curries, biriyani, vegetarian plates and Kerala coastal specialities, prepared at our restaurant on Main Street.</p>
        <div className="takeawayActions"><Link href="/menu#manifest-title">Browse menu &amp; order <span aria-hidden="true">→</span></Link><Link href="/offers">See current offers <span aria-hidden="true">↗</span></Link></div>
      </div>
      <div className="takeawayVisit">
        <h2>Collection or local delivery</h2>
        <p>Collect from {settings.address.streetAddress}, {settings.address.locality}, {settings.address.postalCode}, or select delivery at checkout. Choose a requested date and time from the available options.</p>
        <p>The checkout shows order details, delivery charges and available times before payment.</p>
        {availability ? <ul className="takeawayAvailability">{(["collection", "delivery"] as const).map((channel) => <li key={channel}><strong>{channel === "collection" ? "Collection" : "Delivery"}</strong><span>{availability[channel].enabled ? "Taking online orders" : serviceUnavailableMessage(availability[channel])}</span></li>)}</ul> : <p>Check current order availability when you open checkout.</p>}
        <a href={settings.mapUrl} target="_blank" rel="noreferrer">Get collection directions <span aria-hidden="true">↗</span></a>
      </div>
    </section>
    {availableCategories.length > 0 && <section className="takeawayCatalogue" aria-labelledby="takeaway-menu-title">
      <div className="takeawaySectionHeading"><div><p className="takeawayEyebrow">From our current menu</p><h2 id="takeaway-menu-title">Choose your dishes.</h2></div><Link href="/menu#manifest-title">See the full menu →</Link></div>
      <nav className="takeawayCategories" aria-label="Browse takeaway dishes">{availableCategories.map((category) => <Link key={category.slug} href={`/menu#${category.slug}`}>{category.title} <span aria-hidden="true">↗</span></Link>)}</nav>
      <div className="takeawayDishes">{featured.map((dish) => <article key={dish.id}><h3>{dish.name}</h3><p>{dish.description}</p><div><strong>{formatPrice(dish.pricePence, dish.priceLabel)}</strong>{showAddButtons ? <AddToOrder id={dish.id} compact/> : <Link href={`/menu#${dish.category}`}>View menu →</Link>}</div></article>)}</div>
      <p className="takeawayNote">For allergies and dietary requirements, check the <Link href="/menu#manifest-title">menu information</Link> and contact the restaurant before placing your order.</p>
    </section>}
    <section className="takeawayHow" aria-labelledby="takeaway-how-title"><h2 id="takeaway-how-title">How to order</h2><ol><li>Choose available dishes and add them to your basket.</li><li>Review quantities and select collection or delivery at checkout.</li><li>Choose an available date and time, then complete your payment.</li></ol><div className="takeawayActions"><Link href="/menu#manifest-title">Start your order →</Link><Link href="/book-a-table">Prefer to dine in? Book a table →</Link></div></section>
    {schedule && <OpeningHours schedule={schedule}/>}
  </main>;
}
