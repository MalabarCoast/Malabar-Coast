import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {NextRequest} from "next/server";
import proxy from "../proxy";
import robots from "../app/robots";
import {isPublicCareer, type CareerOpportunity} from "../app/lib/careers";
import {sanitisePublicLink} from "../sanity/lib/links";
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

  for (const response of [wordpress, wooCommerce]) {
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
