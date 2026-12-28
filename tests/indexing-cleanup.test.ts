import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {NextRequest} from "next/server";
import proxy from "../proxy";
import robots from "../app/robots";
import {isPublicCareer, type CareerOpportunity} from "../app/lib/careers";
import {backgroundImageUrl, sanitisePublicLink, sharingImageUrl} from "../sanity/lib/links";
import {withoutSeededCopy, type MarketingPage} from "../sanity/lib/pages";
import {fallbackSiteSettings} from "../sanity/lib/site";
import {breadcrumbSchema, metaDescription, site} from "../app/lib/site";
import {llmsText} from "../app/lib/agent-content";
import {cartCatalogue} from "../app/lib/cart-state";
import {menuItems} from "../app/lib/menu";
import {supabaseServerRequest} from "../app/lib/supabase/server";
import {getActiveDailySpecials} from "../sanity/lib/daily-specials";
import {evaluate, parse} from "groq-js";
import {publicPageIndexQuery} from "../sanity/lib/queries";
import {continuousServicePeriods, defaultRestaurantSchedule} from "../app/lib/restaurant-schedule";

test("public pages own their canonicals and the sitemap excludes redirect-only routes", async () => {
  const [layout, home, menu, faq, booking, calicut, sitemap, site, queries] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/menu/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/faq/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/book-a-table/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/story/calicut/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/sitemap.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/site.ts", import.meta.url), "utf8"),
    readFile(new URL("../sanity/lib/queries.ts", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(layout, /alternates:\s*\{\s*canonical:/);
  assert.match(site, /https:\/\/www\.malabarcoast\.co\.uk/);
  assert.match(home, /canonical:\s*"\/"/);
  assert.match(menu, /canonical:\s*"\/menu"/);
  assert.match(faq, /canonical:\s*"\/faq"/);
  assert.match(booking, /canonical:\s*"\/book-a-table"/);
  assert.match(calicut, /canonical:\s*"\/story\/calicut"/);
  assert.doesNotMatch(sitemap, /absoluteUrl\("\/special-days"\)/);
  assert.match(sitemap, /getLiveSpecialDayCampaigns/);
  assert.match(queries, /seo\.noIndex != true/);
});

test("obsolete WordPress and WooCommerce requests return 410 Gone", () => {
  const wordpress = proxy(new NextRequest("https://www.malabarcoast.co.uk/wp-includes/js/wp-emoji-release.min.js?ver=7.1"));
  const wooCommerce = proxy(new NextRequest("https://www.malabarcoast.co.uk/?wc-ajax=%25%25endpoint%25%25"));

  const others = ["/wp-json", "/wp-json/wp/v2/posts", "/xmlrpc.php", "/feed", "/comments/feed"]
    .map((path) => proxy(new NextRequest(`https://www.malabarcoast.co.uk${path}`)));

  for (const response of [wordpress, wooCommerce, ...others]) {
    assert.equal(response.status, 410);
    assert.match(response.headers.get("x-robots-tag") || "", /noindex/);
  }
});

test("reported malformed legacy URLs resolve to the correct payment page or Gone", () => {
  const payment = proxy(new NextRequest("https://www.malabarcoast.co.uk/payments-Payments"));
  assert.equal(payment.status, 308);
  assert.equal(payment.headers.get("location"), "https://www.malabarcoast.co.uk/payments");
  for (const path of ["/$", "/%24"]) {
    const response = proxy(new NextRequest(`https://www.malabarcoast.co.uk${path}`));
    assert.equal(response.status, 410);
    assert.match(response.headers.get("x-robots-tag") || "", /noindex/);
  }
});

test("CMS internal links are canonicalised and malformed legacy links are removed", () => {
  assert.equal(sanitisePublicLink({label: "Payments", href: "https://malabarcoast.co.uk/payments-Payments/"})?.href, "/payments");
  assert.equal(sanitisePublicLink({label: "Menu", href: "/menu/?x=1#starters"})?.href, "/menu?x=1#starters");
  assert.equal(sanitisePublicLink({label: "Broken", href: "/$"}), undefined);
  assert.equal(sanitisePublicLink({label: "Broken", href: "/\\evil.example"}), undefined);
  assert.equal(sanitisePublicLink({label: "External", href: "https://example.com/menu/"})?.href, "https://example.com/menu/");
});

test("private routes stay excluded and expired or malformed jobs never enter the public listings", () => {
  const rules = robots().rules;
  for (const rule of Array.isArray(rules) ? rules : [rules]) {
    assert.ok(Array.isArray(rule.disallow) && rule.disallow.includes("/checkout"));
    assert.ok(Array.isArray(rule.disallow) && rule.disallow.includes("/admin"));
  }
  const job = {status:"published", closingDate:"2026-12-25"} as CareerOpportunity;
  assert.equal(isPublicCareer(job, "2026-12-25"), true);
  assert.equal(isPublicCareer(job, "2026-12-26"), false);
  assert.equal(isPublicCareer({...job, closingDate:"2027-02-30"}, "2026-12-25"), false);
  assert.equal(isPublicCareer({...job, status:"draft"}, "2026-12-25"), false);
});

test("public structured hours merge adjoining services without merging a real break", () => {
  assert.deepEqual(continuousServicePeriods(defaultRestaurantSchedule.weekly[0]), [{opens: "12:30", closes: "23:30"}]);
  assert.deepEqual(continuousServicePeriods({...defaultRestaurantSchedule.weekly[0], closes: "20:30"}), [{opens: "12:30", closes: "20:30"}, {opens: "21:00", closes: "23:30"}]);
});

test("CMS indexing projection carries editor noindex choices and latest catalogue modification", async () => {
  const dataset = [
    {_id: "home", _type: "marketingPage", pageKey: "home", _updatedAt: "2026-12-19T12:00:00Z", seo: {noIndex: true}},
    {_id: "menuPage", _type: "menuPage", _updatedAt: "2026-12-18T12:00:00Z", seo: {noIndex: true}},
    {_id: "menu-item", _type: "menuItem", _updatedAt: "2026-12-20T12:00:00Z"},
  ];
  const result = await (await evaluate(parse(publicPageIndexQuery), {dataset})).get();
  assert.equal(result.marketing[0].noIndex, true);
  assert.equal(result.menu.noIndex, true);
  assert.equal(result.menuChangedAt, "2026-12-20T12:00:00Z");
});

test("seeded CMS copy gives way to the page's own search copy but an editor's wording never does", () => {
  const page = (seo: MarketingPage["seo"], eyebrow: string) => ({pageKey: "restaurant", title: "Restaurant", eyebrow, seo}) as MarketingPage;
  const seeded = withoutSeededCopy(page({title: "Restaurant in Holytown", description: "Coastal South Indian cooking and warm hospitality at Malabar Coast in Holytown."}, "Our restaurant · Holytown"));
  assert.equal(seeded.eyebrow, undefined);
  assert.equal(seeded.seo?.title, undefined);
  assert.equal(seeded.seo?.description, undefined);

  const edited = withoutSeededCopy(page({title: "Our own title", description: "Our own description", noIndex: true}, "Our own line"));
  assert.equal(edited.eyebrow, "Our own line");
  assert.deepEqual(edited.seo, {title: "Our own title", description: "Our own description", noIndex: true});
});

test("share images are requested at card size without cropping square artwork", () => {
  const logo = new URL(sharingImageUrl("https://cdn.sanity.io/images/p/production/abc-2384x2403.png"));
  assert.deepEqual([logo.searchParams.get("w"), logo.searchParams.get("h"), logo.searchParams.get("fit")], ["1200", "630", "fill"]);
  const photo = new URL(sharingImageUrl("https://cdn.sanity.io/images/p/production/abc-1672x941.jpg"));
  assert.equal(photo.searchParams.get("fit"), "crop");
  assert.equal(sharingImageUrl("/og/home.jpg"), "/og/home.jpg");
  assert.equal(sharingImageUrl("https://example.com/a-10x10.png"), "https://example.com/a-10x10.png");
  assert.equal(backgroundImageUrl("https://cdn.sanity.io/images/p/production/abc-1672x941.png", 1920), "https://cdn.sanity.io/images/p/production/abc-1672x941.png?w=1920&fit=max&auto=format&q=78");
  assert.equal(backgroundImageUrl("/christmas/hero.png", 1920), "/christmas/hero.png");
});

test("descriptions stop at a whole word and breadcrumbs use absolute addresses", () => {
  const long = metaDescription("Prepare South Indian dishes for lunch and dinner service. ".repeat(6));
  assert.ok(long.length <= 155);
  assert.match(long, /[a-z]…$/);
  assert.equal(metaDescription("Short  copy."), "Short copy.");
  const trail = breadcrumbSchema(["Careers", "/careers"], ["Chef", "/careers/chef"]);
  assert.deepEqual(trail.itemListElement.map((item) => [item.position, item.name, item.item]), [
    [1, "Home", `${site.url}/`], [2, "Careers", `${site.url}/careers`], [3, "Chef", `${site.url}/careers/chef`],
  ]);
});

test("the assistant text states the telephone, hours and answers held in the CMS", () => {
  const faqItems = [{id: "hours", category: "Visit", question: "Are you open on Monday?", answer: "Usually closed."}];
  const text = llmsText({settings: {...fallbackSiteSettings, phone: "01234 567890"}, schedule: defaultRestaurantSchedule, faqItems});
  assert.match(text, /Telephone: 01234 567890/);
  assert.match(text, /## Opening hours[\s\S]*- Monday: /);
  assert.match(text, /### Are you open on Monday\?\n\nUsually closed\./);
  assert.match(llmsText({settings: fallbackSiteSettings, schedule: null, faqItems}), /Telephone: not published on this site/);
});

test("the browser basket catalogue carries orderable dishes only", () => {
  const catalogue = cartCatalogue(menuItems);
  assert.ok(catalogue.length > 0 && catalogue.length < menuItems.length);
  assert.ok(catalogue.every((item) => item.available && item.onlineOrdering && item.pricePence !== null));
  assert.deepEqual(Object.keys(catalogue[0]).sort(), ["available", "description", "id", "name", "onlineOrdering", "pricePence"]);
});

test("a brief database failure is retried once for reads and never for writes", async () => {
  const original = {fetch: globalThis.fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY};
  process.env.SUPABASE_URL = "https://database.test";
  process.env.SUPABASE_SECRET_KEY = "test-only";
  let calls = 0;
  const failFirst = (failure: () => Response) => {
    calls = 0;
    globalThis.fetch = async () => (++calls === 1 ? failure() : Response.json([]));
  };
  try {
    failFirst(() => new Response("", {status: 503}));
    await supabaseServerRequest("careers");
    assert.equal(calls, 2);

    failFirst(() => { throw new TypeError("fetch failed"); });
    await supabaseServerRequest("careers");
    assert.equal(calls, 2);

    const timeout = () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); };
    failFirst(timeout);
    await supabaseServerRequest("careers");
    assert.equal(calls, 2);

    for (const failure of [() => new Response("{}", {status: 503}), () => { throw new TypeError("fetch failed"); }, timeout]) {
      failFirst(failure);
      await assert.rejects(supabaseServerRequest("rpc/create_booking", {method: "POST", body: "{}"}));
      assert.equal(calls, 1);
    }

    calls = 0;
    globalThis.fetch = async () => { calls += 1; return new Response("{}", {status: 503}); };
    await assert.rejects(supabaseServerRequest("careers"));
    assert.equal(calls, 2);

    // The home and offers pages use this, so an unavailable calendar must not reach them.
    globalThis.fetch = async () => timeout();
    assert.deepEqual(await getActiveDailySpecials(), []);
  } finally {
    globalThis.fetch = original.fetch;
    for (const [name, value] of [["SUPABASE_URL", original.url], ["SUPABASE_SECRET_KEY", original.key]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});
