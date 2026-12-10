import type { BreakNeed, PlaceBreakNeed } from "@/types/planner";

export const NEED_CATEGORY_MAP: Record<PlaceBreakNeed, readonly string[]> = {
  coffee: [
    "coffee_shop",
    "cafe",
    "coffee_roastery",
    "donut_shop",
    "bagel_shop",
  ],
  quick_food: [
    "fast_food_restaurant",
    "sandwich_shop",
    "bakery",
    "delicatessen",
    "diner",
  ],
  grocery_restroom: [
    "supermarket",
    "grocery_store",
    "convenience_store",
    "gas_station",
  ],
};

export const NEED_LABELS: Record<BreakNeed, string> = {
  all: "All",
  coffee: "Coffee",
  quick_food: "Quick Food",
  grocery_restroom: "Grocery / Likely Restroom",
};

export const NEED_SHORT_LABELS: Record<BreakNeed, string> = {
  all: "All",
  coffee: "Coffee",
  quick_food: "Quick Food",
  grocery_restroom: "Grocery / Fuel (Restroom?)",
};

const PRIMARY_CATEGORY_LABELS: Record<string, string> = {
  coffee_shop: "Coffee Shop",
  cafe: "Cafe",
  coffee_roastery: "Coffee Roastery",
  donut_shop: "Donut Shop",
  bagel_shop: "Bagel Shop",
  fast_food_restaurant: "Fast Food",
  sandwich_shop: "Sandwich Shop",
  bakery: "Bakery",
  delicatessen: "Delicatessen",
  diner: "Diner",
  supermarket: "Supermarket",
  grocery_store: "Grocery Store",
  convenience_store: "Convenience Store",
  gas_station: "Gas Station",
};

export function classifyPrimaryCategory(
  primaryCategory: string
): PlaceBreakNeed | null {
  for (const [need, categories] of Object.entries(NEED_CATEGORY_MAP) as Array<
    [PlaceBreakNeed, readonly string[]]
  >) {
    if (categories.includes(primaryCategory)) {
      return need;
    }
  }
  return null;
}

export function formatPrimaryCategory(primaryCategory: string): string {
  if (PRIMARY_CATEGORY_LABELS[primaryCategory]) {
    return PRIMARY_CATEGORY_LABELS[primaryCategory];
  }
  return primaryCategory
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}
