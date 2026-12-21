import {defineQuery} from "next-sanity";

export const menuContentQuery = defineQuery(`{
  "categories": *[_type == "menuCategory" && published != false] | order(orderRank asc) {
    "slug": slug.current,
    title,
    "note": coalesce(shortTitle, title),
    "description": coalesce(description, ""),
    orderRank
  },
  "items": *[_type == "menuItem" && published != false && category->published != false && defined(category->slug.current)] | order(category->orderRank asc, displayOrder asc, name asc) {
    "id": coalesce(sourceKey, _id),
    "category": category->slug.current,
    name,
    "description": coalesce(description, ""),
    subheading,
    pricePence,
    priceLabel,
    hidePrice,
    isAlcoholic,
    isVegetarian,
    isVegan,
    dietaryReviewStatus,
    "allergens": coalesce(allergens, []),
    "allergenReviewStatus": coalesce(allergenReviewStatus, "needs-review"),
    allergenNotes,
    spiceLevel,
    available,
    onlineOrdering,
    featured,
    displayOrder,
    image {
      alt,
      caption,
      "url": asset->url,
      "dimensions": asset->metadata.dimensions
    }
  },
  "page": *[_id == "menuPage"][0] {
    eyebrow,
    headingLineOne,
    headingLineTwo,
    introduction,
    journeyLinkLabel,
    manifestEyebrow,
    manifestHeading,
    manifestIntroduction,
    dietaryNotice,
    alcoholNotice,
    menuInterludes[] {
      _key,
      "afterCategory": afterCategory->slug.current,
      eyebrow,
      title,
      image {
        alt,
        caption,
        "url": asset->url,
        "dimensions": asset->metadata.dimensions
      }
    },
    voyageStops[] {
      _key,
      "itemId": coalesce(dish->sourceKey, dish->_id),
      "area": coalesce(area, port),
      region,
      coordinates,
      "year": yearLabel,
      "course": courseLabel,
      description,
      image {
        alt,
        "url": asset->url,
        "dimensions": asset->metadata.dimensions
      }
    },
    seo {
      title,
      description,
      noIndex,
      image {alt, "url": asset->url}
    }
  }
}`);

export const checkoutMenuItemQuery = defineQuery(`*[_type == "menuItem" && published != false && category->published != false && defined(category->slug.current) && (sourceKey == $id || _id == $id)][0] {
  "id": coalesce(sourceKey, _id),
  "category": category->slug.current,
  name,
  pricePence,
  available,
  onlineOrdering,
  isAlcoholic
}`);

export const siteSettingsQuery = defineQuery(`*[_id == "siteSettings"][0] {
  restaurantName,
  legalName,
  shortDescription,
  description,
  establishedDate,
  siteUrl,
  phone,
  email,
  reservationEmail,
  address,
  coordinates,
  mapUrl,
  mapEmbedUrl,
  socialLinks,
  primaryNavigation,
  footerNavigation,
  announcement,
  footerEyebrow,
  footerHeading,
  footerText,
  footerCreditLabel,
  footerCreditUrl,
  copyrightText,
  defaultSeo {
    title,
    description,
    noIndex,
    image {alt, "url": asset->url}
  },
  logo {alt, "url": asset->url},
  lightLogo {alt, "url": asset->url},
  favicon {alt, "url": asset->url}
}`);

export const marketingPageQuery = defineQuery(`*[_type == "marketingPage" && pageKey == $pageKey][0] {
  pageKey,
  title,
  eyebrow,
  heroHeading,
  heroText,
  heroImage {alt, caption, "url": asset->url, "dimensions": asset->metadata.dimensions},
  heroPrimaryLink,
  heroSecondaryLink,
  heroTertiaryLink,
  sections[] {
    _key,
    _type,
    internalName,
    eyebrow,
    heading,
    body,
    text,
    image {alt, caption, "url": asset->url, "dimensions": asset->metadata.dimensions},
    secondaryImage {alt, caption, "url": asset->url, "dimensions": asset->metadata.dimensions},
    gallery[] {alt, caption, "url": asset->url, "dimensions": asset->metadata.dimensions},
    links,
    items[] {_key, title, text, shortLabel},
    featuredDishes[] {
      _key,
      "itemId": coalesce(dish->sourceKey, dish->_id),
      note,
      image {alt, caption, "url": asset->url, "dimensions": asset->metadata.dimensions}
    },
    primaryLink,
    secondaryLink,
    shortLabel,
    note,
    theme
  },
  seo {
    title,
    description,
    noIndex,
    image {alt, "url": asset->url, "dimensions": asset->metadata.dimensions}
  }
}`);

// Fetch only indexing fields and the latest published menu change for the sitemap.
export const publicPageIndexQuery = defineQuery(`{
  "marketing": *[_type == "marketingPage"] {pageKey, _updatedAt, "noIndex": seo.noIndex == true},
  "legal": *[_type == "legalPage" && count(sections) > 0] {pageKey, _updatedAt, "noIndex": seo.noIndex == true},
  "menu": *[_id == "menuPage"][0] {_updatedAt, "noIndex": seo.noIndex == true},
  "menuChangedAt": *[_type in ["menuCategory", "menuItem"]] | order(_updatedAt desc)[0]._updatedAt
}`);

export const legalPageQuery = defineQuery(`*[_type == "legalPage" && pageKey == $pageKey][0] {
  pageKey,
  title,
  eyebrow,
  summary,
  lastUpdated,
  sections[] {
    _key,
    "id": sectionId.current,
    title,
    body[] {
      ...,
      children[] {...},
      markDefs[] {...}
    }
  },
  seo {
    title,
    description,
    noIndex,
    image {alt, "url": asset->url}
  }
}`);

export const faqItemsQuery = defineQuery(`*[_type == "faqItem" && published != false] | order(displayOrder asc) {
  question,
  answer,
  category,
  displayOrder
}`);

export const testimonialsQuery = defineQuery(`*[_type == "testimonial" && published != false] | order(displayOrder asc) {
  quote,
  name,
  source,
  rating,
  displayOrder
}`);

export const activePromotionsQuery = defineQuery(`
  *[
    _type == "promotion" &&
    status == "active" &&
    (!defined(startsAt) || startsAt <= now()) &&
    (!defined(endsAt) || endsAt >= now())
  ] | order(displayOrder asc, startsAt desc, _createdAt desc) {
    _id,
    _updatedAt,
    title,
    badge,
    summary,
    offerCode,
    validityLabel,
    startsAt,
    endsAt,
    showOnHomepage,
    "displayDurationSeconds": coalesce(displayDurationSeconds, 7),
    terms,
    callToAction,
    poster {
      asset,
      alt,
      caption,
      hotspot,
      crop,
      "url": asset->url,
      "dimensions": asset->metadata.dimensions,
      "lqip": asset->metadata.lqip
    },
    popupDesktopPoster {
      asset,
      alt,
      caption,
      hotspot,
      crop,
      "url": asset->url,
      "dimensions": asset->metadata.dimensions,
      "lqip": asset->metadata.lqip
    },
    popupMobilePoster {
      asset,
      alt,
      caption,
      hotspot,
      crop,
      "url": asset->url,
      "dimensions": asset->metadata.dimensions,
      "lqip": asset->metadata.lqip
    }
  }
`);

export const bookingExperienceSettingsQuery = defineQuery(`*[_id == "bookingExperienceSettings"][0] {
  "bookingMode": coalesce(bookingMode, "regular"),
  activeCampaign->{
    _id,
    "slug": slug.current,
    "status": coalesce(status, "paused"),
    startsAt,
    endsAt
  }
}`);

const specialDayCampaignProjection = /* groq */ `{
  _id,
  _updatedAt,
  title,
  "slug": slug.current,
  "status": coalesce(status, "paused"),
  startsAt,
  endsAt,
  bookingStartsOn,
  bookingEndsOn,
  logoRibbon,
  greeting,
  heroHeading,
  heroAccent,
  heroText,
  primaryActionLabel,
  soundActionLabel,
  scrollLabel,
  storyEyebrow,
  storyHeading,
  storyItems[] {_key, symbol, title, copy},
  bookingEyebrow,
  bookingHeading,
  bookingText,
  occasionLabel,
  confirmationEyebrow,
  formHeading,
  confirmationHeading,
  promiseTitle,
  promiseText,
  submitLabel,
  closingEyebrow,
  closingHeading,
  closingLink,
  palette,
  emblemStyle,
  ambientEffect,
  enableSound,
  desktopHero {
    alt,
    caption,
    hotspot,
    crop,
    "url": asset->url,
    "dimensions": asset->metadata.dimensions,
    "lqip": asset->metadata.lqip
  },
  mobileHero {
    alt,
    caption,
    hotspot,
    crop,
    "url": asset->url,
    "dimensions": asset->metadata.dimensions,
    "lqip": asset->metadata.lqip
  },
  campaignLogo {
    alt,
    caption,
    hotspot,
    crop,
    "url": asset->url,
    "dimensions": asset->metadata.dimensions,
    "lqip": asset->metadata.lqip
  },
  "jingleUrl": jingle.asset->url,
  seo {
    title,
    description,
    noIndex,
    image {alt, "url": asset->url, "dimensions": asset->metadata.dimensions}
  }
}`;

export const specialDayCampaignQuery = defineQuery(`*[
  _type == "specialDayCampaign" && slug.current == $slug
][0] ${specialDayCampaignProjection}`);

export const liveSpecialDayCampaignsQuery = defineQuery(`*[
  _type == "specialDayCampaign" &&
  status == "active" &&
  seo.noIndex != true &&
  (!defined(startsAt) || startsAt <= now()) &&
  (!defined(endsAt) || endsAt >= now())
] | order(_updatedAt desc) ${specialDayCampaignProjection}`);

export const activeDailySpecialsQuery = defineQuery(`
  *[
    _type == "dailySpecial" &&
    status in ["active", "soldOut"] &&
    (!defined(startsAt) || startsAt <= now()) &&
    (!defined(endsAt) || endsAt >= now())
  ] | order(displayOrder asc, _updatedAt desc) {
    _id,
    status,
    badge,
    titleOverride,
    descriptionOverride,
    priceOverridePence,
    priceNote,
    dietaryNote,
    activeDays,
    startsAt,
    endsAt,
    callToAction,
    imageOverride {
      asset,
      alt,
      caption,
      hotspot,
      crop,
      "url": asset->url,
      "lqip": asset->metadata.lqip,
      "dimensions": asset->metadata.dimensions
    },
    "legacyTitle": title,
    "legacyDescription": description,
    "legacyPricePence": pricePence,
    "legacyImage": image {
      asset,
      alt,
      caption,
      hotspot,
      crop,
      "url": asset->url,
      "lqip": asset->metadata.lqip,
      "dimensions": asset->metadata.dimensions
    },
    menuItem->{
      "id": coalesce(sourceKey, _id),
      name,
      description,
      pricePence,
      dietaryNotes,
      allergens,
      "available": coalesce(available, true),
      "onlineOrdering": coalesce(onlineOrdering, true),
      "isAlcoholic": coalesce(isAlcoholic, false),
      image {
        asset,
        alt,
        caption,
        hotspot,
        crop,
        "url": asset->url,
        "lqip": asset->metadata.lqip,
        "dimensions": asset->metadata.dimensions
      }
    }
  }
`);
