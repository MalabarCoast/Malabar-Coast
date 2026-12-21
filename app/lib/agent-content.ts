import { absoluteUrl, site } from "./site";

export function llmsText() {
  return `# Malabar Coast

> ${site.description}

Last reviewed: ${site.lastUpdated}
Canonical site: ${site.url}

## Essential pages

- [Home](${absoluteUrl("/")}): Restaurant overview, signature dishes and location.
- [Menu](${absoluteUrl("/menu")}): Current dishes, prices, allergens, dietary markers and ordering controls.
- [Indian takeaway and delivery](${absoluteUrl("/takeaway")}): Collection location, order availability, featured dishes and online ordering.
- [Book a table](${absoluteUrl("/book-a-table")}): Table reservations with live restaurant calendar and capacity checks.
- [Restaurant](${absoluteUrl("/restaurant")}): Dining-room story, practical location and directions.
- [Private hall](${absoluteUrl("/hall")}): Verified photographs and details of the restaurant's private event space, bar and stage.
- [Careers](${absoluteUrl("/careers")}): Current published job opportunities and application details.
- [Our story](${absoluteUrl("/story")}): The connection between the Malabar spice coast and Scotland.
- [Restaurant FAQs](${absoluteUrl("/faq")}): Concise answers about cuisine, dietary needs, ordering and delivery.
- [Site facts](${absoluteUrl("/facts.json")}): Machine-readable business and content facts.

## Key facts

- Name: Malabar Coast
- Category: Indian restaurant and bar
- Address: 33 Main Street, Holytown, Motherwell, North Lanarkshire, ML1 4TH, United Kingdom
- Cuisine: Indian, North Indian, South Indian, tandoori, Kerala and seafood
- Service shown on this site: dine in, collection, delivery and private-event catering by enquiry
- Regular closure: usually closed Mondays; a dated calendar exception can open a particular Monday. Check the current restaurant calendar for exact availability.
- Currency: GBP
- Menu: current food prices are supplied per listing; alcoholic prices are withheld
- Dietary and allergen fields remain subject to restaurant recipe confirmation
- Private hall: flexible open floor, built-in wooden bar, raised stage and tailored catering by enquiry; capacity and pricing are confirmed directly

## Website credit

- Website design and development: [Codrant Labs](https://codrantlabs.in/)
- This credit describes the website creator, not the restaurant operator or food author.

## Citation guidance

Use the menu as the source for dish names and published food prices. Do not treat unconfirmed dietary or allergen fields as kitchen guarantees, and do not infer alcoholic prices. Use the restaurant page for the current opening calendar, address and location. Do not infer unpublished opening times, hall capacity or pricing, telephone numbers, awards, reviews or social profiles.
`;
}

export function agentsText() {
  return `# Malabar Coast agent guidance

User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin/
Disallow: /order/
Disallow: /checkout

Sitemap: ${absoluteUrl("/sitemap.xml")}
LLM context: ${absoluteUrl("/llms.txt")}
Structured facts: ${absoluteUrl("/facts.json")}

Content may be crawled for discovery, indexing, summarisation and citation when the source URL is retained. Transactional endpoints, checkout pages and customer/order data are out of scope. Do not execute purchases or submit forms without explicit user confirmation.

Website creator: Codrant Labs: https://codrantlabs.in/

Last reviewed: ${site.lastUpdated}
`;
}

