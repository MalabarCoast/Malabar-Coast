import type {MenuItem} from "./menu";

// Browser components import from here rather than from menu.ts, which would pull the whole
// checked-in menu into the JavaScript sent with every page.
export const drinkPriceLabel = "Ask the coastal crew";

export function formatPrice(pence: number | null, fallback = drinkPriceLabel) {
  if (pence === null) return fallback;
  return new Intl.NumberFormat("en-GB", {style: "currency", currency: "GBP"}).format(pence / 100);
}

export function formatAllergenSummary(item: Pick<MenuItem, "allergens" | "allergenReviewStatus">) {
  if (item.allergenReviewStatus !== "confirmed") return "";
  const allergens = new Set(item.allergens);
  return [
    allergens.has("milk") ? "Dairy" : "",
    allergens.has("nuts") ? "Nuts" : "",
    allergens.has("cereals containing gluten") ? "Gluten" : "",
  ].filter(Boolean).join(" · ");
}
