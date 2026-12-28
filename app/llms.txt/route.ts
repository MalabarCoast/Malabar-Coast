import { llmsText } from "../lib/agent-content";
import {getRestaurantSchedule} from "../lib/schedule-store";
import {getFaqItems} from "@/sanity/lib/faq";
import {getSiteSettings} from "@/sanity/lib/site";

export const dynamic = "force-dynamic";

export async function GET() {
  const [settings, schedule, faqItems] = await Promise.all([getSiteSettings(), getRestaurantSchedule().catch(() => null), getFaqItems()]);
  return new Response(llmsText({settings, schedule, faqItems}), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
