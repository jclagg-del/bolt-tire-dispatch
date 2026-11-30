import { hasSupplierCost } from "./tire-shop-pricing";

type Offer = {
  id: string;
  supplier?: string;
  cost?: number;
  qaOnly?: boolean;
  availability: { local: number; localPlus: number; nationwide: number };
};

// Receives offers for one exact tire variant, never different sizes/OE versions.
// Local means the supplier's reported local stock, not transfer/nearby stock.
export function defaultTireSupplier<T extends Offer>(offers: T[], quantity: number): T | undefined {
  if (!Number.isSafeInteger(quantity) || quantity < 1) return undefined;
  const stock = (value: number) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const tier = (offer: T) => {
    const local = stock(offer.availability.local);
    const available = Math.max(local, stock(offer.availability.localPlus), stock(offer.availability.nationwide));
    if (local >= quantity) return 0;
    if (available >= quantity) return 1;
    return available > 0 ? 2 : 3;
  };
  // cost already includes reported FET; do not add it a second time.
  // Final price/stock/freight are still verified in the purchase confirmation.
  return offers.filter(offer => hasSupplierCost(offer) && !offer.qaOnly && ["ATD", "USAF"].includes(offer.supplier || "ATD"))
    .sort((a,b) => tier(a) - tier(b) || a.cost! - b.cost! || a.id.localeCompare(b.id))[0];
}
