import type {MenuItem} from "./menu";

export type CartItem = {id: string; quantity: number; note?: string};
export function normaliseCart(value: unknown, catalogue: ReadonlyMap<string, MenuItem>): CartItem[] {
  if (!Array.isArray(value)) return [];
  const combined = new Map<string, CartItem>();
  let units = 0;
  for (const raw of value.slice(0, 120)) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Partial<CartItem>;
    const dish = typeof candidate.id === "string" ? catalogue.get(candidate.id) : undefined;
    if (!dish?.available || !dish.onlineOrdering || !Number.isSafeInteger(dish.pricePence) || Number(dish.pricePence) <= 0 || typeof candidate.quantity !== "number" || !Number.isInteger(candidate.quantity) || candidate.quantity < 1) continue;
    const existing = combined.get(dish.id);
    if (!existing && combined.size >= 60) continue;
    const added = Math.min(candidate.quantity, 20 - (existing?.quantity ?? 0), 100 - units);
    if (added <= 0) continue;
    combined.set(dish.id, {id: dish.id, quantity: (existing?.quantity ?? 0) + added, note: typeof candidate.note === "string" ? candidate.note.slice(0, 240) : existing?.note || ""});
    units += added;
  }
  return [...combined.values()];
}
