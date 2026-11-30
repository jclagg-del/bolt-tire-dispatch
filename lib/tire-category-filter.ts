// Supplier spelling differences are not distinct tire categories. Normalize
// only known aliases; do not infer season, terrain, LT construction or 3PMSF.
const aliases: Record<string, string> = {
  allseason: "All-Season",
  allseasons: "All-Season",
  allweather: "All-Weather",
  winter: "Winter",
  wintertires: "Winter",
  summer: "Summer",
  summertires: "Summer",
  allterrain: "All-Terrain (A/T)",
  allterrainat: "All-Terrain (A/T)",
  at: "All-Terrain (A/T)",
  mudterrain: "Mud-Terrain (M/T)",
  mudterrainmt: "Mud-Terrain (M/T)",
  mt: "Mud-Terrain (M/T)",
  highway: "Highway Terrain (H/T)",
  highwayterrain: "Highway Terrain (H/T)",
  highwayterrainht: "Highway Terrain (H/T)",
  ht: "Highway Terrain (H/T)",
  passenger: "Passenger / CUV / SUV",
  passengertire: "Passenger / CUV / SUV",
  passengertires: "Passenger / CUV / SUV",
  passengercuvsuv: "Passenger / CUV / SUV",
};

export function tireCategoryLabel(value?: string | null): string {
  const text = typeof value === "string" ? value.trim().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ") : "";
  if (/^(?:all|unknown|undefined|n\/a|none|null|-)?$/i.test(text)) return "";
  return aliases[text.toLowerCase().replace(/[^a-z0-9]/g, "")] || text;
}

const categoryKey = (value?: string | null) => tireCategoryLabel(value).toLowerCase();

export function tireCategories(products: { category?: string | null }[]): string[] {
  const labels = new Map<string, string>();
  for (const product of products) {
    const label = tireCategoryLabel(product.category);
    if (label && !labels.has(categoryKey(label))) labels.set(categoryKey(label), label);
  }
  return ["All", ...[...labels.values()].sort((a,b) => a.localeCompare(b))];
}

export function matchesTireCategory(value: string | null | undefined, selected: string): boolean {
  return selected.trim().toLowerCase() === "all" || categoryKey(value) === categoryKey(selected);
}
