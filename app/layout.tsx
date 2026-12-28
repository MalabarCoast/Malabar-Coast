import type { Metadata, Viewport } from "next";
import "lenis/dist/lenis.css";
import "./globals.css";
import "./editorial.css";
import "./order.css";
import "./legal.css";
import { SiteHeader } from "./components/site-header";
import { SiteFooter } from "./components/site-footer";
import { SmoothScroll } from "./components/smooth-scroll";
import { CartProvider } from "./components/cart-provider";
import {PwaRegistration} from "./components/pwa-registration";
import {StylesheetRecovery} from "./components/stylesheet-recovery";
import { JsonLd } from "./components/json-ld";
import { absoluteUrl, site } from "./lib/site";
import { getMenuContent } from "@/sanity/lib/menu";
import { getSiteSettings } from "@/sanity/lib/site";
import {getRestaurantSchedule} from "./lib/schedule-store";
import {cartCatalogue} from "./lib/cart-state";
import {sharingImageUrl} from "@/sanity/lib/links";
import {dayNames, continuousServicePeriods, type RestaurantSchedule} from "./lib/restaurant-schedule";

const fallbackMetadata: Metadata = {
  manifest: "/manifest.webmanifest",
  metadataBase: new URL(site.url),
  title: {
    default: "Malabar Coast | Indian Restaurant in Holytown, Motherwell",
    template: "%s | Malabar Coast",
  },
  description: site.description,
  applicationName: site.name,
  generator: "Codrant Labs",
  category: "restaurant",
  creator: site.name,
  publisher: site.name,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_GB",
    url: "/",
    siteName: site.name,
    title: "Malabar Coast | Indian Restaurant in Holytown, Motherwell",
    description: site.description,
    images: [
      {
        url: "/og/home.jpg",
        width: 1672,
        height: 941,
        alt: "An Indian Cuisine & Bar table with tandoor and coastal dishes in a warm dining room",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Malabar Coast | Indian Restaurant in Holytown, Motherwell",
    description: site.shortDescription,
    images: ["/og/home.jpg"],
  },
  icons: {
    icon: [
      {url: "/favicon.ico", sizes: "48x48"},
      {url: "/icon-192.png", type: "image/png", sizes: "192x192"},
      {url: "/icon-512.png", type: "image/png", sizes: "512x512"},
    ],
    shortcut: "/icon-192.png",
    apple: [{url: "/icon-192.png", type: "image/png", sizes: "192x192"}],
  },
  formatDetection: { address: false, email: false, telephone: false },
};

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings();
  const seo = settings.defaultSeo;
  const title = "Malabar Coast | Indian Restaurant in Holytown, Motherwell";
  const description = seo?.description || settings.description || site.description;
  const image = seo?.image?.url ? sharingImageUrl(seo.image.url) : "/og/home.jpg";
  return {
    ...fallbackMetadata,
    metadataBase: new URL(site.url),
    title: {default: title, template: "%s | Malabar Coast"},
    description,
    applicationName: settings.restaurantName,
    creator: settings.restaurantName,
    publisher: settings.restaurantName,
    robots: seo?.noIndex ? {index: false, follow: false} : fallbackMetadata.robots,
    openGraph: {
      ...fallbackMetadata.openGraph,
      siteName: settings.restaurantName,
      title,
      description,
      images: [{url: image, alt: seo?.image?.alt || settings.restaurantName}],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#071310",
  colorScheme: "dark",
};

function globalSchema(settings: Awaited<ReturnType<typeof getSiteSettings>>, schedule: RestaurantSchedule | null) {
  const address = {
    streetAddress: settings.address.streetAddress,
    addressLocality: settings.address.locality,
    addressRegion: settings.address.region,
    postalCode: settings.address.postalCode,
    addressCountry: settings.address.country,
  };
  const openingHoursSpecification = (schedule?.weekly ?? []).flatMap((hours, index) => (hours.closed ? [{opens: "00:00", closes: "00:00"}] : continuousServicePeriods(hours)).map((period) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: `https://schema.org/${dayNames[index]}`,
    opens: period.opens,
    closes: period.closes,
  })));
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/London"}).format(new Date());
  const specialOpeningHoursSpecification = (schedule?.exceptions ?? []).filter((exception) => exception.date >= today).flatMap((exception) => exception.mode === "closed" ? [{
    "@type": "OpeningHoursSpecification",
    validFrom: exception.date,
    validThrough: exception.date,
    opens: "00:00",
    closes: "00:00",
  }] : continuousServicePeriods(exception).map((period) => ({
    "@type": "OpeningHoursSpecification",
    validFrom: exception.date,
    validThrough: exception.date,
    opens: period.opens,
    closes: period.closes,
  })));
  return {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Restaurant",
      "@id": `${site.url}/#restaurant`,
      name: settings.restaurantName,
      alternateName: ["Malabar Coast UK", "Malabar Coast Holytown"],
      legalName: settings.legalName,
      url: site.url,
      logo: absoluteUrl("/malabar.png"),
      image: [
        absoluteUrl("/Store/6.jpeg"),
        absoluteUrl("/Store/3.jpeg"),
        absoluteUrl("/menu/calicut-pepper-prawns.png"),
        absoluteUrl("/restaurant/table-for-two.png"),
      ],
      description: settings.description,
      slogan: "Indian Cuisine & Bar, from tandoor fire to the Malabar coast.",
      priceRange: site.priceRange,
      servesCuisine: site.cuisine,
      acceptsReservations: absoluteUrl("/book-a-table"),
      email: settings.email || settings.reservationEmail || undefined,
      telephone: settings.phone || undefined,
      sameAs: settings.socialLinks.map((profile) => profile.url),
      openingHoursSpecification: openingHoursSpecification.length ? openingHoursSpecification : undefined,
      specialOpeningHoursSpecification: specialOpeningHoursSpecification.length ? specialOpeningHoursSpecification : undefined,
      menu: absoluteUrl("/menu"),
      hasMenu: {"@id": `${absoluteUrl("/menu")}#menu`},
      potentialAction: [
        {"@type": "ReserveAction", target: {"@type": "EntryPoint", urlTemplate: absoluteUrl("/book-a-table")}},
        {"@type": "OrderAction", target: {"@type": "EntryPoint", urlTemplate: absoluteUrl("/takeaway")}},
      ],
      hasMap: site.maps.placeUrl,
      foundingDate: settings.establishedDate || undefined,
      currenciesAccepted: "GBP",
      address: {
        "@type": "PostalAddress",
        ...address,
      },
      geo: {
        "@type": "GeoCoordinates",
        latitude: settings.coordinates.latitude,
        longitude: settings.coordinates.longitude,
      },
      containsPlace: {
        "@type": "EventVenue",
        "@id": `${absoluteUrl("/hall")}#venue`,
        name: "Private Event Hall at Malabar Coast",
        url: absoluteUrl("/hall"),
      },
    },
    {
      "@type": "WebSite",
      "@id": `${site.url}/#website`,
      url: site.url,
      name: settings.restaurantName,
      alternateName: ["Malabar Coast UK", "Malabar Coast Holytown"],
      description: settings.shortDescription,
      inLanguage: "en-GB",
      publisher: { "@id": `${site.url}/#restaurant` },
      creator: { "@id": "https://codrantlabs.in/#organization" },
    },
    {
      "@type": "Organization",
      "@id": "https://codrantlabs.in/#organization",
      name: "Codrant Labs",
      url: "https://codrantlabs.in/",
      description: "Website design and development studio credited with creating the Malabar Coast website.",
    },
  ],
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [{items: currentMenuItems}, siteSettings, schedule] = await Promise.all([getMenuContent(), getSiteSettings(), getRestaurantSchedule().catch(() => {
    console.warn("Opening calendar unavailable for site-wide structured data.");
    return null;
  })]);
  return (
    <html lang="en-GB">
      <body>
        <StylesheetRecovery />
        <JsonLd data={globalSchema(siteSettings, schedule)} />
        <PwaRegistration />
        <SmoothScroll />
        <CartProvider catalogue={cartCatalogue(currentMenuItems)}>
          <SiteHeader settings={siteSettings} />
          {children}
          <SiteFooter settings={siteSettings} />
        </CartProvider>
      </body>
    </html>
  );
}
