import type { MetadataRoute } from "next";
import { absoluteUrl } from "./lib/site";

const disallow = ["/api/", "/admin", "/admin/", "/order", "/order/", "/checkout", "/checkout/"];

// Assistants that answer questions about places to eat are named so that their access is
// deliberate. A named crawler ignores the "*" group, so it needs the same exclusions.
const assistantCrawlers = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "Applebot", "Applebot-Extended",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {userAgent: "*", allow: "/", disallow},
      {userAgent: assistantCrawlers, allow: "/", disallow},
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
