import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AddToOrder } from "../components/add-to-order";
import { JsonLd } from "../components/json-ld";
import { Reveal } from "../components/reveal";
import {OpeningHours} from "../components/opening-hours";
import {getRestaurantSchedule} from "../lib/schedule-store";
import { formatPrice } from "../lib/menu";
import { breadcrumbSchema, site } from "../lib/site";
import {getMarketingPage, getMarketingPageMetadata, getPageSection, portableTextToPlainText} from "@/sanity/lib/pages";
import {getMenuContent} from "@/sanity/lib/menu";
import {foodOfMalabarContent, ourRestaurantsContent} from "../lib/brand-content";

const fallbackMetadata: Metadata = {
  title: "Indian Restaurant in Holytown: Hours & Location",
  description:
    "Visit Malabar Coast at 33 Main Street, Holytown, near Motherwell. See opening hours, directions and our dining room, then book a table online.",
  alternates: { canonical: "/restaurant" },
  openGraph: {
    type: "website",
    url: "/restaurant",
    title: "Malabar Coast Restaurant in Holytown, Scotland",
    description: "A warm neighbourhood dining room for tandoor dishes, curries, biriyani and Malabar coastal cooking at 33 Main Street, Holytown.",
    images: ["/Store/6.jpeg"],
  },
};

const fallbackRestaurantGallery = [
  {url: "/Store/1.jpeg", alt: "The timber bar at Malabar Coast with pendant lights and a fully stocked back bar", caption: "The bar · Detail"},
  {url: "/Store/2.jpeg", alt: "A wide view of the timber bar and draught taps at Malabar Coast", caption: "The bar · Welcome"},
  {url: "/Store/3.jpeg", alt: "Dining tables and bench seating beside the timber screen at Malabar Coast", caption: "The dining room · Intimate tables"},
  {url: "/Store/4.jpeg", alt: "A wide view across Malabar Coast dining booths and freestanding tables", caption: "The dining room · Room to gather"},
  {url: "/Store/5.jpeg", alt: "The Malabar Coast bar viewed across a long timber sharing table", caption: "The room · From the long table"},
  {url: "/Store/6.jpeg", alt: "The Malabar Coast dining room with warm timber booths, tables and pendant lighting", caption: "The dining room · Warm light"},
  {url: "/Store/7.jpeg", alt: "A communal timber table beside the bar inside Malabar Coast", caption: "The room · Made for sharing"},
  {url: "/Store/8.jpeg", alt: "Booth seating and dining tables beneath warm wall lights at Malabar Coast", caption: "The dining room · Booths"},
  {url: "/Store/9.jpeg", alt: "Rows of dining tables and a long banquette inside Malabar Coast", caption: "The dining room · Across the floor"},
  {url: "/Store/10.jpeg", alt: "A broad view of Malabar Coast dining tables, booths and timber wall panelling", caption: "The dining room · Set for service"},
] as const;

export const dynamic = "force-dynamic";

export function generateMetadata() {
  return getMarketingPageMetadata("restaurant", "/restaurant", fallbackMetadata);
}

const signatures = [
  {
    id: "malabar-coast-signature-konju-coconut-fry",
    image: "/menu/calicut-pepper-prawns.png",
    alt: "Black pepper tiger prawns with curry leaf and charred lime",
    eyebrow: "From the coast",
    title: "Pepper, coconut, sea.",
    copy: "Seafood cooked with curry leaf, kokum and the deep warmth of Malabar black pepper.",
  },
  {
    id: "malabar-coast-signature-aattirachi-kurumulak",
    image: "/menu/cape-malay-lamb.png",
    alt: "Pepper-spiced lamb with flaky porotta",
    eyebrow: "From the fire",
    title: "Spice with patience.",
    copy: "Slow braises, toasted masala and smoke, layered for depth, never heat for its own sake.",
  },
  {
    id: "desserts-gulab-jamun",
    image: "/menu/gulab-jamun.png",
    alt: "Gulab jamun in cardamom and saffron syrup",
    eyebrow: "To finish",
    title: "A sweet crossing.",
    copy: "Soft gulab jamun in fragrant cardamom and saffron syrup for a warm finish.",
  },
];

export default async function RestaurantPage() {
  const [cmsPage, {items: currentMenuItems}, schedule] = await Promise.all([getMarketingPage("restaurant"), getMenuContent(), getRestaurantSchedule().catch(() => null)]);
  const foodSection = getPageSection(cmsPage, "restaurant-food");
  const restaurantsSection = getPageSection(cmsPage, "restaurant-restaurants");
  const restaurantsParagraphs = portableTextToPlainText(restaurantsSection?.body).split(/\n\s*\n/).filter(Boolean);
  const foodParagraphs = portableTextToPlainText(foodSection?.body).split(/\n\s*\n/).filter(Boolean);
  const roomSection = getPageSection(cmsPage, "restaurant-room");
  const hallSection = getPageSection(cmsPage, "restaurant-hall");
  const gallerySection = getPageSection(cmsPage, "restaurant-gallery");
  const restaurantGallery = gallerySection?.gallery && gallerySection.gallery.length >= 4 ? gallerySection.gallery : fallbackRestaurantGallery;
  return (
    <main className="editorialPage restaurantPage">
      <JsonLd data={breadcrumbSchema(["Restaurant", "/restaurant"])} />
      <section className="restaurantHero" aria-labelledby="restaurant-title">
        <Image
          src={cmsPage?.heroImage?.url || "/Store/6.jpeg"}
          alt={cmsPage?.heroImage?.alt || "The warmly lit Malabar Coast dining room with teak, cane and brass details"}
          fill
          sizes="100vw"
          priority
        />
        <div className="editorialHeroShade" />
        <div className="restaurantHeroCopy">
          <h1 id="restaurant-title"><span className="heroTopic">{cmsPage?.eyebrow || "Indian restaurant & bar · Holytown, near Motherwell"}</span>{cmsPage?.heroHeading ? <span>{cmsPage.heroHeading}</span> : <><span>Let us take you</span><span>to the coast.</span></>}</h1>
        </div>
        <div className="heroChapterMark"><span>33 Main Street</span><i /><span>Holytown · ML1 4TH</span></div>
      </section>

      <section className="restaurantWelcome">
        <Reveal className="welcomeLabel">{restaurantsSection?.eyebrow || ourRestaurantsContent.title}</Reveal>
        <Reveal as="h2" delay={70}>{restaurantsSection?.heading || ourRestaurantsContent.subtitle}</Reveal>
        <div className="welcomeCopy">
          {(restaurantsParagraphs.length ? restaurantsParagraphs : ourRestaurantsContent.paragraphs).map((paragraph,index)=><Reveal as="p" delay={index*70} key={paragraph}>{paragraph}</Reveal>)}
          {!restaurantsParagraphs.length&&<Reveal as="p" delay={210}><strong>{ourRestaurantsContent.locationTitle}</strong><br/>{ourRestaurantsContent.address}</Reveal>}
        </div>
      </section>

      <section className="restaurantWelcome">
        <Reveal className="welcomeLabel">{foodSection?.eyebrow || foodOfMalabarContent.title}</Reveal>
        <Reveal as="h2" delay={70}>{foodSection?.heading || foodOfMalabarContent.subtitle}</Reveal>
        <div className="welcomeCopy">
          {(foodParagraphs.length ? foodParagraphs : foodOfMalabarContent.paragraphs).map((paragraph,index)=><Reveal as="p" delay={index*60} key={paragraph}>{paragraph}</Reveal>)}
        </div>
      </section>

      <section className="serviceNotes" aria-label="Restaurant service details">
        <Reveal><span>Cooking</span><strong>Indian coast &amp; tandoor</strong></Reveal>
        <Reveal delay={60}><span>At the table</span><strong>Sharing encouraged</strong></Reveal>
        <Reveal delay={120}><span>Service</span><strong>Lunch &amp; dinner</strong></Reveal>
        <Reveal delay={180}><span>Events</span><strong>Private hall &amp; catering</strong></Reveal>
      </section>
      {schedule && <OpeningHours schedule={schedule}/>}

      <section className="restaurantGallery" aria-labelledby="restaurant-gallery-title">
        <div className="restaurantGalleryHeading">
          <Reveal className="chapterIndex">{gallerySection?.eyebrow || "Inside Malabar Coast · Holytown"}</Reveal>
          <Reveal as="h2" id="restaurant-gallery-title" delay={70}>{gallerySection?.heading || "Come into the room."}</Reveal>
          <Reveal as="p" delay={120}>{gallerySection?.text || "Warm timber, generous tables and a full bar set the scene for an easy lunch, dinner with friends or a longer evening together."}</Reveal>
        </div>
        <div className="restaurantGalleryGrid">
          {restaurantGallery.map((image, index) => (
            <Reveal as="figure" className="restaurantGalleryTile" delay={Math.min(index * 40, 200)} key={`${image.url}-${index}`}>
              <Image src={image.url} alt={image.alt} fill sizes="(max-width: 600px) 100vw, (max-width: 900px) 50vw, 60vw" />
              <figcaption>{image.caption || `Restaurant view ${String(index + 1).padStart(2, "0")}`}</figcaption>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="restaurantHallTeaser" aria-labelledby="restaurant-hall-title">
        <Image
          src="/hall/room-layout.png"
          alt="The private event hall at Malabar Coast with a raised stage and flexible seating"
          fill
          sizes="100vw"
        />
        <div className="restaurantHallShade" />
        <div className="restaurantHallCopy">
          <Reveal className="chapterIndex">{hallSection?.eyebrow || "Private gatherings · Within Malabar Coast"}</Reveal>
          <Reveal as="h2" id="restaurant-hall-title" delay={70}>{hallSection?.heading || <>A room<br />of your own.</>}</Reveal>
          <Reveal as="p" delay={130}>
            {hallSection?.text || "The restaurant includes a flexible private hall with a built-in bar, raised stage and open floor for celebrations, family gatherings and community occasions."}
          </Reveal>
          <Reveal delay={180}><Link href="/hall">Explore the private hall <span aria-hidden="true">↗</span></Link></Reveal>
        </div>
      </section>

      <section className="roomPortrait">
        <Reveal className="roomPortraitImage">
          <Image
            src={roomSection?.image?.url || "/Store/9.jpeg"}
            alt={roomSection?.image?.alt || "An intimate table for two with brass cups, warm linen and handcrafted plates"}
            fill
            sizes="(max-width: 820px) 100vw, 62vw"
          />
        </Reveal>
        <div className="roomPortraitText">
          <Reveal className="chapterIndex">{roomSection?.eyebrow || <>The room · Material &amp; memory</>}</Reveal>
          <Reveal as="h2" delay={70}>{roomSection?.heading || <>Grounded in<br />the coast.</>}</Reveal>
          <Reveal as="p" delay={130}>
            {portableTextToPlainText(roomSection?.body) || "Dark teak recalls the old trading vessels. Aged brass holds the warmth of the lamp. Cane, lime plaster, linen and laterite tones bring Kerala's textures into a contemporary Scottish dining room."}
          </Reveal>
          <Reveal className="materialList" delay={170}>
            <span><i>01</i>Teak</span><span><i>02</i>Brass</span><span><i>03</i>Cane</span><span><i>04</i>Laterite</span>
          </Reveal>
        </div>
      </section>

      <section className="kitchenSignatures" aria-labelledby="kitchen-title">
        <Reveal className="chapterIndex">Inside the kitchen · 03</Reveal>
        <Reveal as="h2" id="kitchen-title" delay={60}>The flavours<br />that lead us.</Reveal>
        <div className="signatureGrid">
          {signatures.map((signature, index) => (
            <Reveal className="signatureCard" delay={index * 70} key={signature.id}>
              <div className="signatureImage">
                <Image src={signature.image} alt={signature.alt} fill sizes="(max-width: 760px) 100vw, 33vw" />
              </div>
              <span>{signature.eyebrow}</span>
              <h3>{signature.title}</h3>
              <p>{signature.copy}</p>
              {(() => {
                const dish = currentMenuItems.find((menuItem) => menuItem.id === signature.id);
                return dish ? (
                  <div className="signatureOrder">
                    <span>{dish.name}</span>
                    <strong>{formatPrice(dish.pricePence)}</strong>
                    {dish.onlineOrdering && <AddToOrder id={dish.id} compact />}
                  </div>
                ) : null;
              })()}
            </Reveal>
          ))}
        </div>
        <Reveal className="signatureCta"><Link href="/menu">Explore the full menu <span>↗</span></Link></Reveal>
      </section>

      <section className="hospitalityInterlude">
        <Image
          src="/restaurant/arched-passage.png"
          alt="A lime plaster arch and teak screen leading into the restaurant dining room"
          fill
          sizes="100vw"
        />
        <div className="hospitalityShade" />
        <Reveal className="hospitalityQuote">
          <p>At the heart of Malabar</p>
          <blockquote>Hospitality is not a gesture.<br />It is a way of life.</blockquote>
        </Reveal>
      </section>

      <section className="restaurantStoryBridge">
        <Reveal className="bridgeNumber">From one coast to another</Reveal>
        <Reveal as="h2" delay={70}>The past,<br />served today.</Reveal>
        <div>
          <Reveal as="p">
            Coastal Kerala has always looked outward. Traders, travellers and cooks left traces
            that still live in its food, in the pepper, the bread and the gentle acidity of a curry.
          </Reveal>
          <Reveal as="p" delay={80}>
            We honour that history without turning it into a museum: the cooking is rooted in
            tradition, made fresh for the table in front of us.
          </Reveal>
          <Reveal as="strong" delay={140}>This is more than dining. This is Malabar Coast.</Reveal>
          <Reveal className="bridgeLinks" delay={180}>
            <Link href="/story">Read our story <span>→</span></Link>
            <Link href="/story/calicut">Calicut, the first spice port <span>→</span></Link>
            <Link href="/menu">View the menu <span>↗</span></Link>
          </Reveal>
        </div>
      </section>

      <section className="locationSection" id="location" aria-labelledby="location-title">
        <div className="locationGrid" aria-hidden="true" />
        <Reveal className="locationLabel">Our restaurant · 01</Reveal>
        <Reveal as="h2" delay={70} id="location-title">Holytown.</Reveal>
        <Reveal className="locationDetails" delay={130}>
          <address>
            <span>33 Main Street</span>
            <span>Holytown, Scotland</span>
            <span>ML1 4TH</span>
          </address>
          <p className="locationNote">Holytown is just north of Motherwell and east of Bellshill in North Lanarkshire. Find us on Main Street for lunch or dinner, to collect a takeaway, or for a private event in our hall.</p>
          <div className="locationCoordinates"><span>{site.geo.latitude.toFixed(4)}° N</span><i /><span>{Math.abs(site.geo.longitude).toFixed(4)}° W</span></div>
          <div className="locationActions">
            <a href={site.maps.directionsUrl} target="_blank" rel="noreferrer">Get directions <span>↗</span></a>
            <Link href="/book-a-table">Book a table <span>→</span></Link>
            <Link href="/takeaway">Order for collection or delivery <span>→</span></Link>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
