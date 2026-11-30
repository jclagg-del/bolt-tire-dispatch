"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { hasSupplierCost, installedTotal, supplierCostLabel, tireGrossProfit, withQuotePrice } from "@/lib/tire-shop-pricing";
import StaffTireCard from "@/components/StaffTireCard";
import { tireDisplaySize, tireIsLightTruck } from "@/lib/tire-designation";
import { sameTireVariant, supplierOffers, uniqueTireCards } from "@/lib/tire-supplier-offers";
import { defaultTireSupplier } from "@/lib/tire-supplier-default";
import { matchesBrands, tireBrands } from "@/lib/tire-brand-filter";
import { matchesTireCategory, tireCategories, tireCategoryLabel } from "@/lib/tire-category-filter";
import { hasTireStock, matchesTireStock } from "@/lib/tire-stock-filter";
import SelectedQuoteTires from "@/components/SelectedQuoteTires";
import TireResultControls from "@/components/TireResultControls";
import CustomerTirePricing from "@/components/CustomerTirePricing";
import { paymentMethodPricingEnabled } from "@/lib/quote-payment-pricing";
import UsafPurchase from "@/components/UsafPurchase";
import { readShoppingSession, saveShoppingSession, shopSessionKey, quoteDraftKey } from "@/lib/tire-shopping-session";
import { quoteShopKey, applyQuoteShopSelection, matchesQuoteSnapshot, singleSizeQuoteDraft, type QuoteShopDraft } from "@/lib/quote-shop-edit";
import { tireShopSizeEntry, tireShopSource, type TireShopSource } from "@/lib/tire-shop-entry";
import CustomerOrderPurchase, { purchaseApi, type PurchaseOrder, type ShopSelection } from "@/components/CustomerOrderPurchase";

type Product = {
  quoteOptionKey?: string;
  quoteSnapshot?: boolean;
  id: string;
  supplier?: "ATD" | "USAF" | "NTW";
  brand: string;
  model: string;
  description: string;
  size: string;
  category: string;
  loadSpeed: string;
  warranty: string;
  cost?: number;
  baseCost?: number;
  fet?: number | null;
  map?: number;
  suggestedPrice?: number | null;
  pricingMarkupPercent?: number;
  pricingMinimumProfit?: number;
  pricingCategory?: "passenger" | "truck";
  quotePrice: number;
  installedPrice: number;
  estimatedTotals: Record<string, number>;
  imageUrl: string | null;
  snowRated: boolean;
  loadRange: string;
  treadDepth: string;
  utqg: string;
  sidewall: string;
  maxLoad: string;
  rimRange: string;
  oeMarking: string;
  manufacturerProductNumber: string;
  discontinued: boolean;
  runFlat: boolean;
  hasRebate: boolean;
  rebates?: Array<{ code: string; description: string; url: string }>;
  serviceCategory: "passenger" | "truck";
  fitmentPosition: "front" | "rear" | "both";
  atdProductNumber: string;
  availability: { local: number; localPlus: number; nationwide: number };
  warehouseInventory?: Array<{ warehouse: string; quantity: number; name?: string; address?: string; local?: boolean; estimatedDelivery?: string; estimatedDeliveryDate?: string; shipMethod?: string }>;
  qaOnly?: boolean;
  tireLibraryId?: number;
  tireLibraryMatched?: boolean;
  tireLibraryDetailsLoaded?: boolean;
  libraryDescription?: string;
  features?: string;
  benefits?: string;
  maxLoadDual?: string;
  maxPressure?: string;
  revolutionsPerMile?: string;
  diameter?: string;
  sectionWidth?: string;
  weight?: string;
  image360Url?: string;
  videoUrl?: string;
  manufacturerUrl?: string;
};
type FitmentOption = {
  trim: string;
  trimoption: string;
  vehicleid: string;
  staggeredfitment: string;
  position: Array<{
    front?: { trimspecs?: { Size?: string } };
    rear?: { trimspecs?: { Size?: string } };
    both?: { trimspecs?: { Size?: string } };
  }>;
  fitments?: Array<{
    position: "front" | "rear" | "both";
    width: string;
    aspect_ratio: string;
    rim_size: string;
    load_rating?: string;
    speed_rating?: string;
  }>;
};
type OrderFulfillment = {
  status?: string;
  quantity?: number;
  freight?: number;
  sourcedcname?: string;
  estimateddelivery?: string;
  shipmethod?: string;
};
type OrderLine = { fulfillments?: OrderFulfillment[] };
type OrderResult = {
  order?: {
    ordertotal?: number;
    thresholdmessage?: string;
    confirmationnumber?: string;
    orderlines?: OrderLine[];
  };
};
type WarehouseDetail = {
  name: string;
  address?: string;
  quantity: number;
  estimatedDelivery: string;
  shipMethod: string;
  local?: boolean;
};

function tireImageUrl(value: string | null | undefined) {
  return value ? `/api/tire-image?url=${encodeURIComponent(value)}` : "";
}

function supplierName(supplier: Product["supplier"]) {
  if (supplier === "USAF") return "U.S. AutoForce";
  return supplier || "ATD";
}

function localWarehouseName(supplier: Product["supplier"]) {
  if (supplier === "USAF") return "Croton";
  if (supplier === "NTW") return "Albany";
  return "Totowa";
}

export default function TireShoppingBeta({
  internal = false,
}: {
  internal?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("All");
  const [availableOnly, setAvailableOnly] = useState(true);
  const [snowOnly, setSnowOnly] = useState(false);
  const [sort, setSort] = useState(internal ? "margin" : "price");
  const [quantity, setQuantity] = useState(4);
  const [selected, setSelected] = useState<Product[]>([]);
  const [resumingQuote, setResumingQuote] = useState(false);
  const [mode, setMode] = useState<"size" | "vehicle" | "part">(
    internal ? "size" : "vehicle",
  );
  const [partNumber, setPartNumber] = useState("");
  const [vehicle, setVehicle] = useState({
    year: "",
    make: "",
    model: "",
    trim: "",
    trimoption: "",
    vehicleid: "",
  });
  const [years, setYears] = useState<string[]>([]),
    [makes, setMakes] = useState<string[]>([]),
    [models, setModels] = useState<string[]>([]),
    [trims, setTrims] = useState<string[]>([]),
    [fitmentOptions, setFitmentOptions] = useState<FitmentOption[]>([]);
  const [fitmentLoading, setFitmentLoading] = useState("");
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [minPrice, setMinPrice] = useState(""),
    [maxPrice, setMaxPrice] = useState(""),
    [minWarranty, setMinWarranty] = useState("0"),
    [loadRange, setLoadRange] = useState("All"),
    [speedRating, setSpeedRating] = useState("All");
  const [runFlatOnly, setRunFlatOnly] = useState(false),
    [rebateOnly, setRebateOnly] = useState(false);
  const [orderProduct, setOrderProduct] = useState<Product | null>(null),
    [orderQuantity, setOrderQuantity] = useState(4),
    [orderPo, setOrderPo] = useState(""),
    [orderComment, setOrderComment] = useState("");
  const [orderPreview, setOrderPreview] = useState<OrderResult | null>(null),
    [orderBusy, setOrderBusy] = useState(false),
    [orderError, setOrderError] = useState(""),
    [orderConfirmation, setOrderConfirmation] = useState("");
  const [orderRequestId, setOrderRequestId] = useState("");
  const [orderChoosingSupplier, setOrderChoosingSupplier] = useState(false);
  const [usafOrderProduct, setUsafOrderProduct] = useState<Product | null>(null);
  const [imagePreview, setImagePreview] = useState<Product | null>(null);
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const [warehouseProductId, setWarehouseProductId] = useState("");
  const [warehouseLoading, setWarehouseLoading] = useState(false);
  const [warehouseError, setWarehouseError] = useState("");
  const [warehouseDetails, setWarehouseDetails] = useState<WarehouseDetail[]>([]);
  const [detailLoading, setDetailLoading] = useState("");
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [staffDrafts, setStaffDrafts] = useState<Record<string, { offerId: string; price: string }>>({});
  const [editingQuote, setEditingQuote] = useState<QuoteShopDraft<{ customer: string; tire_size: string; rear_tire_size: string; quantity: string; rear_quantity: string }> | null>(null);
  const [quoteEditError, setQuoteEditError] = useState("");
  const [quoteEditAxle, setQuoteEditAxle] = useState<"front" | "rear">("front");
  const [fromOrder, setFromOrder] = useState(false);
  const [linkedSource, setLinkedSource] = useState<TireShopSource | null>(null);
  const [linkedRequested, setLinkedRequested] = useState(false);
  const [linkedBusy, setLinkedBusy] = useState(false);
  const [linkedMessage, setLinkedMessage] = useState("");
  const [linkedPurchase, setLinkedPurchase] = useState<{ order: PurchaseOrder; selection: ShopSelection; supplier: "ATD" | "USAF" } | null>(null);
  useEffect(() => {
    if (!internal) return;
    const quoteId = new URLSearchParams(window.location.search).get("quote");
    if (quoteId) {
      const draft = readShoppingSession<NonNullable<typeof editingQuote>>(sessionStorage, quoteShopKey(quoteId));
      if (!draft || draft.quoteId !== quoteId || !Array.isArray(draft.products)) {
        setQuoteEditError("This quote shopping session expired. Reopen the quote and choose Add tires again."); return;
      }
      setEditingQuote(draft); setQuery(draft.form.tire_size); setQuantity(Number(draft.form.quantity) || 4);
      setSelected((draft.result || draft.products) as Product[]); setSearched(true); setResumingQuote(true);
      return;
    }
    const entry = tireShopSizeEntry(window.location.search);
    if (entry) {
      const params = new URLSearchParams(window.location.search);
      setLinkedRequested(params.has("jobId") || params.has("orderId"));
      setLinkedSource(tireShopSource(window.location.search));
      setQuery(entry.size); setQuantity(entry.quantity); setMode("size"); setFromOrder(entry.fromOrder);
      setLoading(true); setSearched(true); setError("");
      let active = true;
      atdApi({ action: "size", query: entry.size }).then(payload => {
        if (active) { setProducts(payload.products || []); setFailedImages(new Set()); }
      }).catch(reason => {
        if (active) { setProducts([]); setError(reason instanceof Error ? reason.message : "Supplier search failed"); }
      }).finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }
    const saved = readShoppingSession<{
      query: string; products: Product[]; selected: Product[]; quantity: number;
      category: string; selectedBrands: string[]; minPrice: string; maxPrice: string;
      minWarranty: string; loadRange: string; speedRating: string; availableOnly: boolean;
      snowOnly: boolean; runFlatOnly: boolean; rebateOnly: boolean; sort: string;
      showOutOfStock?: boolean;
      staffDrafts?: Record<string, { offerId: string; price: string }>;
      mode: "size" | "vehicle" | "part"; partNumber: string; vehicle: typeof vehicle;
      years: string[]; makes: string[]; models: string[]; trims: string[]; fitmentOptions: FitmentOption[];
    }>(sessionStorage, shopSessionKey);
    if (!saved || !Array.isArray(saved.products) || !Array.isArray(saved.selected)) return;
    setQuery(saved.query); setProducts(saved.products); setSelected(saved.selected); setQuantity(saved.quantity);
    setStaffDrafts(saved.staffDrafts || {});
    setCategory(tireCategoryLabel(saved.category) || "All"); setSelectedBrands(saved.selectedBrands); setMinPrice(saved.minPrice); setMaxPrice(saved.maxPrice);
    setMinWarranty(saved.minWarranty); setLoadRange(saved.loadRange); setSpeedRating(saved.speedRating);
    setAvailableOnly(saved.availableOnly); setSnowOnly(saved.snowOnly); setRunFlatOnly(saved.runFlatOnly); setRebateOnly(saved.rebateOnly);
    setShowOutOfStock(saved.showOutOfStock === true);
    setSort(saved.sort); setMode(saved.mode); setPartNumber(saved.partNumber); setVehicle(saved.vehicle);
    setYears(saved.years); setMakes(saved.makes); setModels(saved.models); setTrims(saved.trims); setFitmentOptions(saved.fitmentOptions);
    setSearched(true); setResumingQuote(!!readShoppingSession(sessionStorage, quoteDraftKey));
  }, [internal]);
  useEffect(() => {
    if (!internal && !years.length) loadFitment("years");
  }, [internal]);
  useEffect(() => {
    if (!imagePreview) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImagePreview(null);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [imagePreview]);

  async function atdApi(body: Record<string, unknown>) {
    const requestWithSession = async (accessToken?: string) => {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      return fetch("/api/atd", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...body, internal }),
      });
    };

    let sessionData = internal ? (await supabase.auth.getSession()).data : { session: null };
    let response = await requestWithSession(sessionData.session?.access_token);

    // A browser can retain an expired access token while the refresh token is
    // still valid. Refresh only after the API rejects the session, then retry
    // once so normal searches do not add an extra auth round trip.
    if (internal && response.status === 401) {
      const refreshed = await supabase.auth.refreshSession();
      sessionData = refreshed.data;
      response = await requestWithSession(sessionData.session?.access_token);
    }

    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Supplier search failed");
    return payload;
  }
  async function loadFitment(
    action: string,
    selection: Record<string, string> = {},
  ) {
    setFitmentLoading(action);
    setError("");
    try {
      const payload = await atdApi({ action, selection });
      if (action === "years") setYears(payload.years || []);
      if (action === "makes") setMakes(payload.makes || []);
      if (action === "models") setModels(payload.models || []);
      if (action === "trims") setTrims(payload.trims || []);
      if (action === "options") setFitmentOptions(payload.trimoptions || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Supplier fitment failed");
    } finally {
      setFitmentLoading("");
    }
  }

  async function search() {
    setStaffDrafts({});
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      const payload = await atdApi({ action: "size", query });
      setProducts(payload.products || []);
      setFailedImages(new Set());
      if (!editingQuote) setSelected([]);
    } catch (reason) {
      setProducts([]);
      setError(reason instanceof Error ? reason.message : "Supplier search failed");
    } finally {
      setLoading(false);
    }
  }
  async function orderSelectedTire(tire: Product, count: number) {
    if (!linkedRequested) {
      if (tire.supplier === "USAF") { setOrderQuantity(count); setUsafOrderProduct(tire); }
      else beginOrder(tire, count);
      return;
    }
    if (linkedBusy) return;
    if (!linkedSource) { setLinkedMessage("This job/order link is invalid. Return to its card and reopen Tire Shop."); return; }
    setLinkedBusy(true); setLinkedMessage("");
    try {
      const result = await purchaseApi({ action: "context", ...linkedSource });
      if (result.completed) { setLinkedMessage(`Already purchased: ${result.completed.confirmation}. Do not order again.${result.warning ? " " + result.warning : ""}`); return; }
      const order: PurchaseOrder = result.order;
      if (order.tire_product_number?.trim() || order.tire_size !== query || order.qty !== count) throw new Error("The original size, quantity or part has changed. Return to the original card and reopen Tire Shop.");
      if (!order.job_number?.trim()) throw new Error("Enter and save the job / PO number on the original card before purchasing, then try again.");
      if (!["USAF", "ATD"].includes(tire.supplier || "")) throw new Error("Choose a connected ordering supplier.");
      setLinkedPurchase({ order, selection: { part: tire.atdProductNumber, expectedSize: order.tire_size, expectedQuantity: order.qty }, supplier: tire.supplier as "ATD" | "USAF" });
    } catch (reason) { setLinkedMessage(reason instanceof Error ? reason.message : "Could not open this linked purchase."); }
    finally { setLinkedBusy(false); }
  }
  async function searchPartNumber() {
    setStaffDrafts({});
    setLoading(true); setError(""); setSearched(true);
    try {
      const payload = await atdApi({ action: "part-number", query: partNumber });
      setProducts(payload.products || []); setFailedImages(new Set()); if (!editingQuote) setSelected([]);
    } catch (reason) {
      setProducts([]); setError(reason instanceof Error ? reason.message : "Part-number search failed");
    } finally { setLoading(false); }
  }
  async function searchVehicle() {
    setStaffDrafts({});
    const option = fitmentOptions.find(
      (item) => item.vehicleid === vehicle.vehicleid,
    );
    if (!option) return;
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      const payload = await atdApi({
        action: "fitment-products",
        vehicle: {
          year: vehicle.year,
          make: vehicle.make,
          model: vehicle.model,
          trim: vehicle.trim,
          trimoption: option.trimoption,
          fitments: option.fitments || [],
        },
      });
      setProducts(payload.products || []);
      setFailedImages(new Set());
      if (!editingQuote) setSelected([]);
      const position = option.position?.[0];
      setQuery(
        (
          position?.both?.trimspecs?.Size ||
          position?.front?.trimspecs?.Size ||
          ""
        ).replace(/[^0-9]/g, ""),
      );
    } catch (reason) {
      setProducts([]);
      setError(
        reason instanceof Error ? reason.message : "Supplier fitment search failed",
      );
    } finally {
      setLoading(false);
    }
  }

  const categories = useMemo(() => tireCategories(products), [products]);
  const brands = useMemo(() => tireBrands(products), [products]);
  useEffect(() => {
    if (!products.length) return;
    setSelectedBrands((current) => current.filter((brand) => brands.includes(brand)));
  }, [brands]);
  const loadRanges = useMemo(
    () => [
      "All",
      ...Array.from(
        new Set(products.map((item) => item.loadRange).filter(Boolean)),
      ).sort(),
    ],
    [products],
  );
  const speedRatings = useMemo(
    () => [
      "All",
      ...Array.from(
        new Set(
          products
            .map((item) => item.loadSpeed.split(/\s+/).pop() || "")
            .filter(Boolean),
        ),
      ).sort(),
    ],
    [products],
  );
  const results = useMemo(
    () =>
      uniqueTireCards(products
        .filter(
          (tire) =>
            matchesTireCategory(tire.category, category) &&
            (internal ? matchesTireStock(tire, availableOnly, showOutOfStock) :
              !availableOnly || tire.availability.local + tire.availability.localPlus > 0) &&
            (!snowOnly || tire.snowRated) &&
            matchesBrands(tire.brand, selectedBrands) &&
            (!minPrice || installedTotal(tire, quantity) >= Number(minPrice)) &&
            (!maxPrice || installedTotal(tire, quantity) <= Number(maxPrice)) &&
            Number(
              (tire.warranty.match(/[\d,]+/)?.[0] || "0").replace(/,/g, ""),
            ) >= Number(minWarranty) &&
            (loadRange === "All" || tire.loadRange === loadRange) &&
            (speedRating === "All" ||
              tire.loadSpeed.split(/\s+/).pop() === speedRating) &&
            (!runFlatOnly || tire.runFlat) &&
            (!rebateOnly || tire.hasRebate),
        )
        .sort((a, b) => {
          // Never let a cheaper unavailable offer hide the stocked supplier.
          if (internal && hasTireStock(a) !== hasTireStock(b)) return hasTireStock(a) ? -1 : 1;
          if (sort === "availability")
            return (
              b.availability.local +
              b.availability.localPlus -
              (a.availability.local + a.availability.localPlus)
            );
          if (sort === "margin")
            return tireGrossProfit(b) - tireGrossProfit(a);
          return installedTotal(a, quantity) - installedTotal(b, quantity);
        })),
    [
      availableOnly,
      internal,
      showOutOfStock,
      selectedBrands,
      category,
      loadRange,
      maxPrice,
      minPrice,
      minWarranty,
      products,
      quantity,
      rebateOnly,
      runFlatOnly,
      snowOnly,
      sort,
      speedRating,
    ],
  );

  function matchesSelection(item: Product, tire: Product) {
    if (editingQuote?.splitFitment && item.fitmentPosition !== quoteEditAxle) return false;
    const candidate = editingQuote?.splitFitment ? { ...tire, fitmentPosition: item.fitmentPosition } : tire;
    return sameTireVariant(item, candidate) || (!!editingQuote && matchesQuoteSnapshot(item, candidate));
  }

  function changeQuoteQuantity(value: number) {
    setQuantity(value);
    setEditingQuote(current => current ? { ...current, form: { ...current.form,
      [current.splitFitment && quoteEditAxle === "rear" ? "rear_quantity" : "quantity"]: String(value),
    } } : current);
  }

  function useOneTireSize() {
    if (!editingQuote?.splitFitment || selected.length !== 1) return;
    try {
      const next = singleSizeQuoteDraft(editingQuote, selected[0]);
      if (!confirm(`Use ${selected[0].brand} ${selected[0].model} (${selected[0].size}) for all ${next.form.quantity} tires? This removes the separate front/rear setup. Existing fees stay unchanged; review quantity and fees before saving.`)) return;
      saveShoppingSession(sessionStorage, quoteShopKey(next.quoteId), next);
      setEditingQuote(next); setSelected(next.products as Product[]); setQuantity(Number(next.form.quantity)); setQuery(next.form.tire_size); setStaffDrafts({});
    } catch (error) { alert(error instanceof Error ? error.message : "Could not change the quote setup."); }
  }

  function toggleSelected(tire: Product) {
    if (editingQuote?.splitFitment) {
      setSelected(items => items.some(item => matchesSelection(item, tire))
        ? items.filter(item => !matchesSelection(item, tire))
        : [...items.filter(item => item.fitmentPosition !== quoteEditAxle), { ...tire, id: `${tire.id}:quote-${quoteEditAxle}`, fitmentPosition: quoteEditAxle }]);
      return;
    }
    setSelected((items) => {
      if (items.some((item) => matchesSelection(item, tire)))
        return items.filter((item) => !matchesSelection(item, tire));
      if (items.length >= 3) return items;
      return [...items, tire];
    });
  }

  function updateStaffDraft(card: Product, offer: Product, price: string) {
    setStaffDrafts(drafts => ({ ...Object.fromEntries(Object.entries(drafts).filter(([id]) => {
      const previous = products.find(product => product.id === id);
      return !previous || !sameTireVariant(previous, card);
    })), [card.id]: { offerId: offer.id, price } }));
    if (price.trim() !== "" && Number.isFinite(Number(price)) && Number(price) >= 0) {
      setSelected(items => items.map(item => matchesSelection(item, card) ? { ...withQuotePrice(offer, Number(price)), id: editingQuote?.splitFitment ? `${offer.id}:quote-${item.fitmentPosition}` : offer.id, quoteOptionKey: item.quoteOptionKey, fitmentPosition: item.fitmentPosition } : item));
    }
  }

  function buildQuote() {
    if (quoteEditError) return;
    if (!selected.length) return;
    if (Object.entries(staffDrafts).some(([id, draft]) =>
      (draft.price.trim() === "" || !Number.isFinite(Number(draft.price)) || Number(draft.price) < 0) &&
      selected.some(item => { const card = products.find(product => product.id === id); return card && matchesSelection(item, card); })
    )) { alert("Enter a valid price for each selected tire before generating the quote."); return; }
    if (editingQuote) {
      try {
        applyQuoteShopSelection(editingQuote, selected);
        saveShoppingSession(sessionStorage, quoteShopKey(editingQuote.quoteId), { ...editingQuote, result: selected });
        router.push(`/quotes/new?edit=${encodeURIComponent(editingQuote.quoteId)}&from=tire-shop`);
      } catch (error) { alert(error instanceof Error ? error.message : "Could not preserve your tire changes."); }
      return;
    }
    try {
      saveShoppingSession(sessionStorage, shopSessionKey, {
        query, products, selected, quantity, category, selectedBrands, minPrice, maxPrice,
        minWarranty, loadRange, speedRating, availableOnly, snowOnly, runFlatOnly, rebateOnly,
        showOutOfStock, staffDrafts,
        sort, mode, partNumber, vehicle, years, makes, models, trims, fitmentOptions,
      });
    sessionStorage.setItem(
      "bolt-tire-quote-selection",
      JSON.stringify({ tireSize: query, products: selected, quantity }),
    );
    } catch { alert("Your browser could not keep this shopping session. Please free some browser storage and try again so your selections are not lost."); return; }
    router.push("/quotes/new?from=tire-shop");
  }
  function beginOrder(tire: Product, requestedQuantity = quantity) {
    setOrderProduct(tire);
    setOrderChoosingSupplier(false);
    setOrderQuantity(requestedQuantity);
    setOrderPo("");
    setOrderComment("");
    setOrderPreview(null);
    setOrderError("");
    setOrderConfirmation("");
    setOrderRequestId(crypto.randomUUID());
  }
  function chooseSupplier(tire: Product) {
    setOrderProduct(tire);
    setOrderChoosingSupplier(true);
    setOrderQuantity(quantity);
    setOrderPo("");
    setOrderComment("");
    setOrderPreview(null);
    setOrderError("");
    setOrderConfirmation("");
  }
  function supplierMatches(tire: Product) {
    return supplierOffers(tire, products);
  }
  function closeOrder() {
    if (orderBusy) return;
    setOrderProduct(null);
    setOrderPreview(null);
    setOrderError("");
    setOrderConfirmation("");
  }
  async function previewOrder() {
    if (!orderProduct) return;
    setOrderBusy(true);
    setOrderError("");
    setOrderPreview(null);
    try {
      const result = await atdApi({
        action: "preview-order",
        atdProductNumber: orderProduct.atdProductNumber,
        quantity: orderQuantity,
        customerPoNumber: orderPo,
        customerComment: orderComment,
      });
      setOrderPreview(result.preview || null);
    } catch (reason) {
      setOrderError(
        reason instanceof Error ? reason.message : "Supplier order preview failed",
      );
    } finally {
      setOrderBusy(false);
    }
  }
  async function toggleWarehouseDetails(tire: Product) {
    if (warehouseProductId === tire.id) {
      setWarehouseProductId("");
      return;
    }
    setWarehouseProductId(tire.id);
    setWarehouseLoading(true);
    setWarehouseError("");
    setWarehouseDetails([]);
    if (tire.supplier === "USAF" || tire.supplier === "NTW") {
      setWarehouseDetails((tire.warehouseInventory || []).filter((item) => item.quantity > 0).map((item) => ({
        name: item.name || `${supplierName(tire.supplier)} warehouse ${item.warehouse}`,
        address: item.address,
        quantity: item.quantity,
        estimatedDelivery: item.estimatedDeliveryDate || item.estimatedDelivery || "",
        shipMethod: item.shipMethod || (tire.supplier === "USAF" ? "U.S. AutoForce truck" : "NTW delivery"),
        local: item.local,
      })));
      setWarehouseLoading(false);
      return;
    }
    try {
      const result = await atdApi({
        action: "preview-order",
        atdProductNumber: tire.atdProductNumber,
        quantity,
      });
      const details: WarehouseDetail[] = (result.preview?.order?.orderlines || [])
        .flatMap((line: OrderLine) => line.fulfillments || [])
        .map((fulfillment: OrderFulfillment) => {
          const name = fulfillment.sourcedcname || "Nearby supplier warehouse";
          return {
            name,
            quantity: Number(fulfillment.quantity || 0),
            estimatedDelivery: fulfillment.estimateddelivery || "",
            shipMethod: fulfillment.shipmethod || "",
            local: /totowa/i.test(name),
          };
        })
        .sort((a: WarehouseDetail, b: WarehouseDetail) => Number(Boolean(b.local)) - Number(Boolean(a.local)));
      setWarehouseDetails(details);
      if (!details.length) setWarehouseError("The supplier did not provide a warehouse breakdown for this tire.");
    } catch (reason) {
      setWarehouseError(reason instanceof Error ? reason.message : "Warehouse details could not be loaded.");
    } finally {
      setWarehouseLoading(false);
    }
  }
  async function loadTireDetails(tire: Product) {
    if (!tire.tireLibraryId || tire.tireLibraryDetailsLoaded || detailLoading === tire.id) return;
    setDetailLoading(tire.id);
    try {
      const result = await atdApi({ action: "tire-details", tireLibraryId: tire.tireLibraryId });
      const details = result.details || {};
      setProducts((items) => items.map((item) => item.id === tire.id ? {
        ...item,
        // Keep the verified search photo; detail data must not replace it with an untested link.
        imageUrl: item.imageUrl || details.imageUrl,
        libraryDescription: details.description || "",
        features: details.features || "",
        benefits: details.benefits || "",
        maxLoad: details.maxLoad || item.maxLoad,
        maxLoadDual: details.maxLoadDual || "",
        maxPressure: details.maxPressure || "",
        revolutionsPerMile: details.revolutionsPerMile || "",
        diameter: details.diameter || "",
        sectionWidth: details.sectionWidth || "",
        weight: details.weight || "",
        sidewall: details.sidewall || item.sidewall,
        image360Url: details.image360Url || "",
        videoUrl: details.videoUrl || "",
        manufacturerUrl: details.manufacturerUrl || "",
        tireLibraryDetailsLoaded: true,
      } : item));
    } catch {
      setProducts((items) => items.map((item) => item.id === tire.id ? { ...item, tireLibraryDetailsLoaded: true } : item));
    } finally {
      setDetailLoading("");
    }
  }
  async function placeOrder() {
    if (
      !orderProduct ||
      !orderPreview ||
      !orderRequestId ||
      !window.confirm(
        `Place this supplier order for ${orderQuantity} ${orderProduct.brand} ${orderProduct.model} tires now?`,
      )
    )
      return;
    setOrderBusy(true);
    setOrderError("");
    try {
      const result = await atdApi({
        action: "place-order",
        requestId: orderRequestId,
        atdProductNumber: orderProduct.atdProductNumber,
        quantity: orderQuantity,
        customerPoNumber: orderPo,
        customerComment: orderComment,
      });
      const confirmation = String(
        result.order?.order?.confirmationnumber ||
          result.order?.confirmationnumber ||
          "",
      );
      setOrderConfirmation(confirmation || "Order accepted by supplier");
      setOrderPreview(result.order || orderPreview);
      if (result.warning) setOrderError(result.warning);
    } catch (reason) {
      setOrderError(
        reason instanceof Error
          ? reason.message
          : "Supplier order could not be placed",
      );
    } finally {
      setOrderBusy(false);
    }
  }
  const staggered =
    results.some((item) => item.fitmentPosition === "front") &&
    results.some((item) => item.fitmentPosition === "rear");
  function openPurchaseBuilder(items: Product[]) {
    sessionStorage.setItem(
      "bolt-tire-purchase",
      JSON.stringify({
        query,
        products: items,
        quantity: items.length === 2 ? 4 : quantity,
      }),
    );
    router.push("/shop/configure");
  }

  return (
    <main className={`tire-beta-page ${internal ? "internal" : "public"}`}>
      <header className="tire-beta-hero">
        <div>
          <span className="tire-beta-kicker">
            {internal ? "Bolt Tire staff" : "Tires brought to you"}
          </span>
          <h1>
            {internal
              ? "Tire Search & Quoting"
              : "The right tires. Installed where you are."}
          </h1>
          <p>
            {internal
              ? "Live supplier products, pricing, images, and inventory."
              : "Shop by vehicle or tire size, compare transparent pricing, and request mobile installation from Bolt Tire."}
          </p>
          {!internal && (
            <div className="tire-beta-benefits">
              <span>✓ Mobile installation</span>
              <span>✓ Upfront estimates</span>
              <span>✓ Local availability</span>
            </div>
          )}
        </div>
        {internal ? (
          <span className="tire-beta-badge">Live inventory</span>
        ) : (
          <img
            className="tire-beta-hero-logo"
            src="/bolt-logo-white.png"
            alt="Bolt Tire"
          />
        )}
      </header>
      {internal && fromOrder && <p role="status" className="atd-order-policy">{linkedRequested ? "Linked purchase: after supplier confirmation, the selected part, supplier and estimated delivery will save to the original job or order automatically. Review the tire, quantity and supplier before purchasing." : "Unlinked search. Reopen Tire Shop from the saved job or order to save purchase details automatically."} Opening this search does not mark tires ordered.</p>}
      {linkedBusy && <p role="status">Checking the original job or order…</p>}
      {linkedMessage && <p role="alert" className="atd-order-policy">{linkedMessage}</p>}
      <section className="tire-beta-search-card">
        <div className="tire-beta-tabs">
          {!internal && (
            <button
              className={mode === "vehicle" ? "active" : ""}
              type="button"
              onClick={() => {
                setMode("vehicle");
                if (!years.length) loadFitment("years");
              }}
            >
              Shop by vehicle
            </button>
          )}
          <button
            className={mode === "size" ? "active" : ""}
            type="button"
            onClick={() => setMode("size")}
          >
            Shop by tire size
          </button>
          {internal && (
            <button
              className={mode === "vehicle" ? "active" : ""}
              type="button"
              onClick={() => {
                setMode("vehicle");
                if (!years.length) loadFitment("years");
              }}
            >
              Vehicle fitment
            </button>
          )}
          {internal && (
            <button className={mode === "part" ? "active" : ""} type="button" onClick={() => setMode("part")}>
              Part number
            </button>
          )}
          {internal && (
            <button type="button" disabled>
              VIN / plate · coming next
            </button>
          )}
        </div>
        {mode === "part" ? (
          <label className="tire-beta-search">
            <span>Enter supplier part number, manufacturer part number, or UPC</span>
            <div><input value={partNumber} onChange={(event) => setPartNumber(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") searchPartNumber(); }} placeholder="04493730000" /><button type="button" onClick={searchPartNumber} disabled={loading || !partNumber.trim()}>{loading ? "Searching…" : "Search part number"}</button></div>
            <small>Matches connected ATD and U.S. AutoForce inventory.</small>
          </label>
        ) : mode === "size" ? (
          <label className="tire-beta-search">
            <span>{internal ? "Enter tire size" : "Enter tire size using digits only"}</span>
            <div>
              <input
                value={query}
                inputMode={internal ? "text" : "numeric"}
                pattern={internal ? undefined : "[0-9]*"}
                onChange={(event) =>
                  setQuery(internal ? event.target.value : event.target.value.replace(/[^0-9]/g, ""))
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") search();
                }}
                placeholder="Enter tire size"
              />
              <button
                type="button"
                onClick={search}
                disabled={loading || !query.trim()}
              >
                {loading ? "Searching tires…" : "Search tires"}
              </button>
            </div>
            <small>{internal ? "Example: 205/75R15 or 2057515. Confirm the tire's size and load rating before ordering." : "Example: enter 2756518 for 275/65R18."}</small>
          </label>
        ) : (
          <div className="tire-beta-fitment">
            <div className="tire-beta-fitment-grid">
              <label>
                <span>Year</span>
                <select
                  value={vehicle.year}
                  onChange={async (e) => {
                    const year = e.target.value;
                    setVehicle({
                      year,
                      make: "",
                      model: "",
                      trim: "",
                      trimoption: "",
                      vehicleid: "",
                    });
                    setMakes([]);
                    setModels([]);
                    setTrims([]);
                    setFitmentOptions([]);
                    if (year) await loadFitment("makes", { year });
                  }}
                >
                  <option value="">
                    {fitmentLoading === "years"
                      ? "Loading years…"
                      : "Select year"}
                  </option>
                  {years.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Make</span>
                <select
                  disabled={!vehicle.year}
                  value={vehicle.make}
                  onChange={async (e) => {
                    const make = e.target.value;
                    setVehicle((v) => ({
                      ...v,
                      make,
                      model: "",
                      trim: "",
                      trimoption: "",
                      vehicleid: "",
                    }));
                    setModels([]);
                    setTrims([]);
                    setFitmentOptions([]);
                    if (make)
                      await loadFitment("models", { year: vehicle.year, make });
                  }}
                >
                  <option value="">
                    {fitmentLoading === "makes"
                      ? "Loading makes…"
                      : "Select make"}
                  </option>
                  {makes.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Model</span>
                <select
                  disabled={!vehicle.make}
                  value={vehicle.model}
                  onChange={async (e) => {
                    const model = e.target.value;
                    setVehicle((v) => ({
                      ...v,
                      model,
                      trim: "",
                      trimoption: "",
                      vehicleid: "",
                    }));
                    setTrims([]);
                    setFitmentOptions([]);
                    if (model)
                      await loadFitment("trims", {
                        year: vehicle.year,
                        make: vehicle.make,
                        model,
                      });
                  }}
                >
                  <option value="">
                    {fitmentLoading === "models"
                      ? "Loading models…"
                      : "Select model"}
                  </option>
                  {models.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Trim</span>
                <select
                  disabled={!vehicle.model}
                  value={vehicle.trim}
                  onChange={async (e) => {
                    const trim = e.target.value;
                    setVehicle((v) => ({
                      ...v,
                      trim,
                      trimoption: "",
                      vehicleid: "",
                    }));
                    setFitmentOptions([]);
                    if (trim)
                      await loadFitment("options", {
                        year: vehicle.year,
                        make: vehicle.make,
                        model: vehicle.model,
                        trim,
                      });
                  }}
                >
                  <option value="">
                    {fitmentLoading === "trims"
                      ? "Loading trims…"
                      : "Select trim"}
                  </option>
                  {trims.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label className="tire-beta-fitment-option">
                <span>Factory tire option</span>
                <select
                  disabled={!vehicle.trim}
                  value={vehicle.vehicleid}
                  onChange={(e) => {
                    const option = fitmentOptions.find(
                      (item) => item.vehicleid === e.target.value,
                    );
                    setVehicle((v) => ({
                      ...v,
                      vehicleid: e.target.value,
                      trimoption: option?.trimoption || "",
                    }));
                  }}
                >
                  <option value="">
                    {fitmentLoading === "options"
                      ? "Loading tire options…"
                      : "Select tire option"}
                  </option>
                  {fitmentOptions.map((item) => (
                    <option value={item.vehicleid} key={item.vehicleid}>
                      {item.trimoption}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              className="tire-beta-fitment-search"
              disabled={!vehicle.vehicleid || loading}
              onClick={searchVehicle}
            >
              {loading ? "Searching tires…" : "Find tires for this vehicle"}
            </button>
          </div>
        )}
      </section>
      {error && (
        <div className="tire-beta-error">
          <strong>
            {internal
              ? "Supplier connection error"
              : "Tire search is temporarily unavailable"}
          </strong>
          <span>
            {internal
              ? error
              : "Please try again in a moment. If this continues, call or text Bolt Tire for help."}
          </span>
        </div>
      )}
      <div className="tire-beta-layout">
        <aside className="tire-beta-filters">
          <div className="tire-beta-filter-head">
            <strong>Filters</strong>
            <button
              type="button"
              onClick={() => {
                setCategory("All");
                setSelectedBrands([]);
                setMinPrice("");
                setMaxPrice("");
                setMinWarranty("0");
                setLoadRange("All");
                setSpeedRating("All");
                setAvailableOnly(true);
                setShowOutOfStock(false);
                setSnowOnly(false);
                setRunFlatOnly(false);
                setRebateOnly(false);
              }}
            >
              Reset
            </button>
          </div>
          <div className="tire-beta-brand-filter">
            <span>Brands</span>
            <details>
              <summary aria-label="Choose brands">{selectedBrands.length === 0 ? "All brands" : selectedBrands.length === 1 ? selectedBrands[0] : `${selectedBrands.length} brands selected`}</summary>
              <div className="tire-beta-brand-options" role="group" aria-label="Filter by brands">
                <button type="button" onClick={() => setSelectedBrands([])}>Show all brands</button>
                {brands.map((item) => <label key={item}>
                  <input type="checkbox" checked={selectedBrands.includes(item)} onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedBrands((current) => checked ? [...current, item] : current.filter((brand) => brand !== item));
                  }} />
                  <span>{item}</span>
                </label>)}
                {!brands.length ? <small>Search for tires to see available brands.</small> : null}
              </div>
            </details>
            {selectedBrands.length > 1 ? <small>{selectedBrands.join(", ")}</small> : null}
          </div>
          <label>
            Category
            <select
              value={categories.find(item => matchesTireCategory(item, category)) || category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {categories.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <div className="tire-beta-price-range">
            <label>
              Min installed total
              <input
                type="number"
                min="0"
                inputMode="numeric"
                placeholder="$0"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
              />
            </label>
            <label>
              Max installed total
              <input
                type="number"
                min="0"
                inputMode="numeric"
                placeholder="Any"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </label>
          </div>
          <label>
            Minimum warranty
            <select
              value={minWarranty}
              onChange={(e) => setMinWarranty(e.target.value)}
            >
              <option value="0">Any warranty</option>
              <option value="40000">40,000+ miles</option>
              <option value="50000">50,000+ miles</option>
              <option value="60000">60,000+ miles</option>
              <option value="70000">70,000+ miles</option>
            </select>
          </label>
          <label>
            Load range
            <select
              value={loadRange}
              onChange={(e) => setLoadRange(e.target.value)}
            >
              {loadRanges.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Speed rating
            <select
              value={speedRating}
              onChange={(e) => setSpeedRating(e.target.value)}
            >
              {speedRatings.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="tire-beta-check">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={(event) => {
                setAvailableOnly(event.target.checked);
                if (event.target.checked) setShowOutOfStock(false);
              }}
            />{" "}
            Available nearby
          </label>
          {internal && <label className="tire-beta-check">
            <input type="checkbox" checked={showOutOfStock} onChange={(event) => {
              setShowOutOfStock(event.target.checked);
              if (event.target.checked) setAvailableOnly(false);
            }} />{" "}
            Show out-of-stock tires
          </label>}
          <label className="tire-beta-check">
            <input
              type="checkbox"
              checked={snowOnly}
              onChange={(event) => setSnowOnly(event.target.checked)}
            />{" "}
            Severe-snow rated
          </label>
          <label className="tire-beta-check">
            <input
              type="checkbox"
              checked={runFlatOnly}
              onChange={(e) => setRunFlatOnly(e.target.checked)}
            />{" "}
            Run-flat only
          </label>
          <label className="tire-beta-check">
            <input
              type="checkbox"
              checked={rebateOnly}
              onChange={(e) => setRebateOnly(e.target.checked)}
            />{" "}
            Rebate available
          </label>
        </aside>
        <section className="tire-beta-results">
          {quoteEditError && <p role="alert">{quoteEditError} <button type="button" onClick={() => router.push("/quotes")}>Back to quotes</button></p>}
          {editingQuote && <section className="tire-beta-quote-selection">
            <strong>Editing tires for {editingQuote.form.customer}&apos;s existing quote</strong>
            <p>Current quote choices are listed below. Search to add or replace tires. Saved choices retain their quoted price; search results show current supplier pricing. Changes are not saved until you review and save the quote.</p>
            {editingQuote.splitFitment && <div role="group" aria-label="Choose axle to replace">{(["front", "rear"] as const).map(axle => <button key={axle} type="button" aria-pressed={quoteEditAxle === axle} onClick={() => { setQuoteEditAxle(axle); setQuery(axle === "front" ? editingQuote.form.tire_size : editingQuote.form.rear_tire_size); setQuantity(Number(axle === "front" ? editingQuote.form.quantity : editingQuote.form.rear_quantity) || 2); }}>{axle === "front" ? "Replace front tires" : "Replace rear tires"}</button>)}</div>}
            <button type="button" onClick={() => router.push(`/quotes/${editingQuote.quoteId}`)}>Cancel — keep saved quote</button>
          </section>}
          <div className="tire-beta-result-head">
            <div>
              <strong>{results.length} tires</strong>
              <span>
                {searched ? internal && showOutOfStock ? " from supplier catalog (including out of stock)" : " from live inventory" : " — enter a size above"}
              </span>
            </div>
            <TireResultControls internal={internal} quantity={quantity} sort={sort} onQuantityChange={changeQuoteQuantity} onSortChange={setSort} />
          </div>
          {internal && searched && (
            <section className="tire-beta-quote-selection">
            <div className="tire-beta-quote-tray">
              <div>
                <strong>{selected.length} of {editingQuote?.splitFitment ? 2 : 3} selected</strong>
                <span>{editingQuote?.splitFitment ? "Choose one tire for each axle. Use Replace front / rear above to choose which axle you are editing." : "Choose up to three tires to compare on the quote."}</span>
                {resumingQuote && !editingQuote ? <span>Restored your previous search. Search again to refresh prices and availability.</span> : null}
              </div>
              <button
                type="button"
                disabled={!selected.length || !!quoteEditError || !!(editingQuote?.splitFitment && (!selected.some(p => p.fitmentPosition === "front") || !selected.some(p => p.fitmentPosition === "rear")))}
                onClick={buildQuote}
              >
                {editingQuote ? "Review quote changes" : resumingQuote ? "Return to Quote" : "Generate Quote"}
              </button>
            </div>
            {editingQuote?.splitFitment && selected.length < 2 && <div role="status" style={{ padding: "12px 0" }}>
              <p>This quote is set up for separate front and rear tires. {selected.some(p => p.fitmentPosition === "front") ? "Choose a rear tire to finish the pair." : "Choose a front tire to finish the pair."}</p>
              <button type="button" onClick={() => { const axle = selected.some(p => p.fitmentPosition === "front") ? "rear" : "front"; setQuoteEditAxle(axle); setQuery(axle === "front" ? editingQuote.form.tire_size : editingQuote.form.rear_tire_size); setQuantity(Number(axle === "front" ? editingQuote.form.quantity : editingQuote.form.rear_quantity) || 2); }}>Choose {selected.some(p => p.fitmentPosition === "front") ? "rear" : "front"} tires</button>
              {selected.length === 1 && <button type="button" onClick={useOneTireSize}>Use one tire size</button>}
              <p>Use one tire size if you want the selected tire for the whole quote. You can then add comparison options.</p>
            </div>}
            <SelectedQuoteTires tires={selected} onRemove={(id) => setSelected((items) => items.filter((item) => item.id !== id))} />
            </section>
          )}
          {staggered && (
            <div className="tire-beta-staggered-note">
              <strong>Staggered fitment</strong>
              <span>
                Choose one front tire and one rear tire. Your quote will include
                two of each.
              </span>
            </div>
          )}
          {!searched || loading || results.length === 0 ? (
            <div className="tire-beta-empty">
              <strong>
                {loading
                  ? "Searching tires…"
                  : searched
                    ? "No available products matched."
                    : "Search live inventory by raw tire size."}
              </strong>
              <span>
                {searched && !loading
                  ? "Try turning off Available nearby or changing the size."
                  : "Live inventory results will appear here."}
              </span>
            </div>
          ) : (
            results.map((tire) => {
              const isSelected = selected.some((item) => matchesSelection(item, tire));
              const supplierAvailability = supplierMatches(tire);
              if (internal) {
                const draft = staffDrafts[tire.id] || Object.entries(staffDrafts).find(([id]) => {
                  const previous = products.find(product => product.id === id);
                  return previous && sameTireVariant(previous, tire);
                })?.[1];
                const priced = supplierAvailability.filter(hasSupplierCost);
                const quoted = editingQuote ? selected.find(item => matchesSelection(item, tire)) : undefined;
                const offer = priced.find(item => item.id === draft?.offerId) || priced.find(item => quoted && item.supplier === quoted.supplier && item.atdProductNumber === quoted.atdProductNumber) || defaultTireSupplier(priced, staggered ? 2 : quantity) || priced.find(item => item.id === tire.id) || priced[0] || tire;
                const price = draft?.price ?? (quoted?.quotePrice ?? tire.quotePrice).toFixed(2);
                const display = withQuotePrice({ ...offer, imageUrl: offer.imageUrl || tire.imageUrl }, price.trim() === "" ? NaN : Number(price));
                return <StaffTireCard key={tire.id} tire={display} offers={priced} price={price}
                  quantity={quantity} staggered={staggered} selected={isSelected} quoteFull={selected.length >= 3}
                  imageFailed={failedImages.has(display.id)} onImageFailed={() => setFailedImages(current => new Set([...current, display.id]))}
                  onImage={() => setImagePreview(display)} onSupplier={next => updateStaffDraft(tire, next, price)}
                  onPrice={value => updateStaffDraft(tire, offer, value)} onQuantity={changeQuoteQuantity}
                  onQuote={() => toggleSelected(display)}
                  onOrder={() => { void orderSelectedTire(display, staggered ? 2 : quantity); }}
                  onDetails={() => loadTireDetails(offer)}
                  onWarehouses={() => { if (warehouseProductId !== display.id) toggleWarehouseDetails(display); }}
                  warehouses={warehouseProductId === display.id ? warehouseDetails : []}
                  warehouseLoading={warehouseProductId === display.id && warehouseLoading}
                  warehouseError={warehouseProductId === display.id ? warehouseError : ""}
                />;
              }
              return (
                <article
                  className={`tire-beta-product ${isSelected ? "selected" : ""}`}
                  key={tire.id}
                >
                  {tire.imageUrl && !failedImages.has(tire.id) ? (
                    <button
                      type="button"
                      className="tire-beta-image tire-beta-image-button"
                      onClick={() => setImagePreview(tire)}
                      aria-label={`Enlarge ${tire.brand} ${tire.model} image`}
                    >
                      <img
                        src={tireImageUrl(tire.imageUrl)}
                        alt={`${tire.brand} ${tire.model}`}
                        loading="lazy"
                        onError={(event) => {
                          if (event.currentTarget.dataset.directFallback !== "1") {
                            event.currentTarget.dataset.directFallback = "1";
                            event.currentTarget.src = tire.imageUrl || "";
                            return;
                          }
                          setFailedImages((current) => {
                            const next = new Set(current);
                            next.add(tire.id);
                            return next;
                          });
                        }}
                      />
                      <small>Click to enlarge</small>
                    </button>
                  ) : (
                    <div className="tire-beta-image">
                      TIRE
                      <br />
                      <small>No image available</small>
                    </div>
                  )}
                  <div className="tire-beta-product-main">
                    <div className="tire-beta-brand-row">
                      <span className="tire-beta-brand">{tire.brand}</span>
                      {tire.fitmentPosition !== "both" && (
                        <span
                          className={`tire-beta-position ${tire.fitmentPosition}`}
                        >
                          {tire.fitmentPosition} fitment
                        </span>
                      )}
                    </div>
                    <h2>{tire.model}</h2>
                    <strong>
                      {tireDisplaySize(tire) || tire.description}
                      {tire.loadSpeed ? ` · ${tire.loadSpeed}` : ""}
                    </strong>
                    <div className="tire-beta-tags">
                      {tireIsLightTruck(tire) && <span>Light truck (LT)</span>}
                      <span>{tire.category}</span>
                      {tire.warranty && <span>{tire.warranty} warranty</span>}
                      {tire.loadRange && <span>Load {tire.loadRange}</span>}
                      {tire.snowRated && <span>3PMSF</span>}
                      {tire.runFlat && <span>Run-flat</span>}
                      {tire.hasRebate && (
                        <span className="rebate-tag">Rebate available</span>
                      )}
                      {tire.discontinued && <span>Discontinued</span>}
                    </div>
                    {tire.rebates?.length ? (
                      <div className="tire-beta-rebates">
                        {tire.rebates.map((rebate, index) => (
                          <div key={`${rebate.code}-${index}`}>
                            <strong>{rebate.description}</strong>
                            {rebate.url ? (
                              <a
                                href={rebate.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                View rebate details
                              </a>
                            ) : (
                              <small>Manufacturer terms apply</small>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <details className="tire-beta-details" onToggle={(event) => {
                      if (event.currentTarget.open) loadTireDetails(tire);
                    }}>
                      <summary>{detailLoading === tire.id ? "Loading tire details…" : "Tire details"}</summary>
                      <div>
                        {tire.manufacturerProductNumber && (
                          <span>
                            <small>Manufacturer part #</small>
                            <strong>{tire.manufacturerProductNumber}</strong>
                          </span>
                        )}
                        {tire.loadSpeed && (
                          <span>
                            <small>Load / speed</small>
                            <strong>{tire.loadSpeed}</strong>
                          </span>
                        )}
                        {tire.loadRange && (
                          <span>
                            <small>Load range</small>
                            <strong>{tire.loadRange}</strong>
                          </span>
                        )}
                        {tire.warranty && (
                          <span>
                            <small>Mileage warranty</small>
                            <strong>{tire.warranty}</strong>
                          </span>
                        )}
                        {tire.utqg && (
                          <span>
                            <small>UTQG</small>
                            <strong>{tire.utqg}</strong>
                          </span>
                        )}
                        {tire.treadDepth && (
                          <span>
                            <small>Tread depth</small>
                            <strong>{tire.treadDepth}</strong>
                          </span>
                        )}
                        {tire.sidewall && (
                          <span>
                            <small>Sidewall</small>
                            <strong>{tire.sidewall}</strong>
                          </span>
                        )}
                        {tire.maxLoad && (
                          <span>
                            <small>Maximum load</small>
                            <strong>{tire.maxLoad}</strong>
                          </span>
                        )}
                        {tire.maxLoadDual && (
                          <span>
                            <small>Maximum dual load</small>
                            <strong>{tire.maxLoadDual} lbs</strong>
                          </span>
                        )}
                        {tire.maxPressure && (
                          <span>
                            <small>Maximum pressure</small>
                            <strong>{tire.maxPressure} PSI</strong>
                          </span>
                        )}
                        {tire.diameter && (
                          <span>
                            <small>Overall diameter</small>
                            <strong>{tire.diameter} in</strong>
                          </span>
                        )}
                        {tire.sectionWidth && (
                          <span>
                            <small>Section width</small>
                            <strong>{tire.sectionWidth} in</strong>
                          </span>
                        )}
                        {tire.revolutionsPerMile && (
                          <span>
                            <small>Revolutions per mile</small>
                            <strong>{tire.revolutionsPerMile}</strong>
                          </span>
                        )}
                        {tire.weight && (
                          <span>
                            <small>Tire weight</small>
                            <strong>{tire.weight} lbs</strong>
                          </span>
                        )}
                        {tire.rimRange && (
                          <span>
                            <small>Approved rim range</small>
                            <strong>{tire.rimRange}</strong>
                          </span>
                        )}
                        {tire.oeMarking && (
                          <span>
                            <small>OE marking</small>
                            <strong>{tire.oeMarking}</strong>
                          </span>
                        )}
                      </div>
                      {tire.libraryDescription ? <p>{tire.libraryDescription}</p> : null}
                      {tire.features ? <p><strong>Features:</strong> {tire.features}</p> : null}
                      {tire.benefits ? <p><strong>Benefits:</strong> {tire.benefits}</p> : null}
                      {tire.image360Url || tire.videoUrl || tire.manufacturerUrl ? (
                        <nav aria-label="Additional tire information">
                          {tire.image360Url ? <a href={tire.image360Url} target="_blank" rel="noreferrer">360° tire view</a> : null}
                          {tire.videoUrl ? <a href={tire.videoUrl} target="_blank" rel="noreferrer">Product video</a> : null}
                          {tire.manufacturerUrl ? <a href={tire.manufacturerUrl} target="_blank" rel="noreferrer">Manufacturer details</a> : null}
                        </nav>
                      ) : null}
                    </details>
                    <p className={internal && !hasTireStock(tire) ? "tire-beta-out-of-stock" : undefined}>
                      {internal && !hasTireStock(tire) ? "Out of stock — availability not confirmed" : tire.availability.local
                        ? "Available locally"
                        : tire.availability.localPlus
                          ? internal
                            ? "Available from a nearby warehouse"
                            : "Available nearby — typically 1–2 days"
                          : internal
                            ? "Special order"
                            : "Available to order"}
                    </p>
                    {internal && (
                      <div className="tire-beta-stock">
                        {supplierAvailability.map((match) => (
                          <span key={match.supplier || "ATD"}>
                            <strong>{supplierName(match.supplier)}{match.qaOnly ? " QA" : ""}</strong>
                            {` · `}<strong>{supplierCostLabel(match.cost)}</strong>
                            {` · ${localWarehouseName(match.supplier)} `}
                            <strong>{match.availability.local}</strong>
                            {` · nearby `}
                            <strong>{match.availability.localPlus}</strong>
                          </span>
                        ))}
                        {supplierAvailability.some((match) => match.availability.local > 0) ? (
                          <span>
                            Same-day cutoff <strong>11:00 AM ET</strong>
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="tire-beta-warehouse-button"
                          aria-expanded={warehouseProductId === tire.id}
                          onClick={() => toggleWarehouseDetails(tire)}
                        >
                          {tire.supplier === "USAF" ? "All warehouses" : tire.supplier === "ATD" ? "Nearby warehouse" : "Nearby warehouses"} <strong>{tire.supplier === "USAF" ? tire.availability.nationwide : tire.availability.localPlus}</strong>
                          <b>{warehouseProductId === tire.id ? "▲" : "▼"}</b>
                        </button>
                        {tire.supplier === "ATD" ? <span>
                          Nationwide{" "}
                          <strong>{tire.availability.nationwide}</strong>
                        </span> : null}
                      </div>
                    )}
                    {internal && warehouseProductId === tire.id && (
                      <div className="tire-beta-warehouse-details">
                        {warehouseLoading ? (
                          <span>Checking warehouse and delivery details…</span>
                        ) : warehouseError ? (
                          <span>{warehouseError}</span>
                        ) : (
                          warehouseDetails.map((detail, index) => (
                            <div key={`${detail.name}-${index}`}>
                              <strong>{detail.name}{detail.local ? " · Local warehouse" : ""}</strong>
                              {detail.address ? <span>{detail.address}</span> : null}
                              <span>
                                {detail.quantity || tire.availability.localPlus} tires
                                {detail.local
                                  ? " · Same-day cutoff 11:00 AM ET"
                                  : detail.estimatedDelivery
                                  ? ` · Expected ${new Date(detail.estimatedDelivery).toLocaleDateString()}`
                                  : ""}
                                {detail.shipMethod ? ` · ${detail.shipMethod}` : ""}
                              </span>
                              {(tire.supplier !== "USAF" || detail.address) && <a
                                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(detail.address || detail.name)}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                View distance and directions
                              </a>}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className="tire-beta-price">
                    {internal && (
                      <>
                        <span>
                          Supplier cost{" "}
                          <strong>${(tire.cost || 0).toFixed(2)}</strong>
                        </span>
                        <span>
                          Gross profit{" "}
                          <strong>
                            ${tireGrossProfit(tire).toFixed(2)}
                          </strong>
                        </span>
                        <small>{supplierName(tire.supplier)}{tire.qaOnly ? " QA test" : ""} · {tire.atdProductNumber}</small>
                      </>
                    )}
                    {!internal && paymentMethodPricingEnabled() ? <CustomerTirePricing price={tire.quotePrice} quantity={quantity} category={tire.serviceCategory} split={staggered} /> : <div className="tire-beta-customer-price">
                      <span>{internal ? "Current tire price" : "Tire price"}</span>
                      <strong>
                        ${tire.quotePrice.toFixed(2)} <small>each</small>
                      </strong>
                    </div>}
                    {internal && <div className="tire-beta-pricing-basis">
                      <span>Suggested price (markup) <strong>{tire.suggestedPrice != null ? `$${tire.suggestedPrice.toFixed(2)} / tire` : "Unavailable"}</strong></span>
                      <span>Supplier-reported MAP <strong>{tire.map != null && tire.map > 0 ? `$${tire.map.toFixed(2)} / tire` : "Not provided"}</strong></span>
                      <details><summary>Price calculation</summary>
                        <p>{tire.pricingMarkupPercent}% markup or ${tire.pricingMinimumProfit?.toFixed(2)} minimum profit, whichever is higher; rounded up to the next dollar. Uses your {tire.pricingCategory === "truck" ? "light-truck" : "passenger"} pricing settings.</p>
                        <p>MAP is reported by {supplierName(tire.supplier)}{tire.supplier === "USAF" ? "’s inventory feed (Map column)" : ""}; not independently verified. It is separate from your markup suggestion.</p>
                        <p>The current tire price above is still used for quotes and customer totals. This comparison does not change it.</p>
                      </details>
                    </div>}
                    {!staggered && (internal || !paymentMethodPricingEnabled()) && (
                      <div className="tire-beta-total-price">
                        <span>Estimated total for {quantity}</span>
                        <strong>
                          $
                          {installedTotal(tire, quantity).toFixed(2)}
                        </strong>
                        <small>tires, installation & standard fees</small>
                      </div>
                    )}
                    <button
                      className={isSelected ? "selected" : ""}
                      type="button"
                      disabled={internal && !isSelected && selected.length >= 3}
                      onClick={() => {
                        if (internal) return toggleSelected(tire);
                        if (!staggered) return openPurchaseBuilder([tire]);
                        const next = isSelected
                          ? selected.filter(
                              (item) =>
                                item.id !== tire.id ||
                                item.fitmentPosition !== tire.fitmentPosition,
                            )
                          : [
                              ...selected.filter(
                                (item) =>
                                  item.fitmentPosition !== tire.fitmentPosition,
                              ),
                              tire,
                            ];
                        setSelected(next);
                        if (
                          next.some(
                            (item) => item.fitmentPosition === "front",
                          ) &&
                          next.some((item) => item.fitmentPosition === "rear")
                        )
                          openPurchaseBuilder(next);
                      }}
                    >
                      {internal
                        ? isSelected
                          ? "✓ Selected"
                          : selected.length >= 3
                            ? "3 selected"
                            : "Select for quote"
                        : staggered
                          ? `Choose ${tire.fitmentPosition}`
                          : "Customize & buy"}
                    </button>
                    {internal ? (
                      <button
                        className="tire-beta-direct-order"
                        type="button"
                        disabled={!supplierAvailability.some(hasTireStock)}
                        onClick={() => chooseSupplier(tire)}
                      >
                        {supplierAvailability.some(hasTireStock) ? "Choose supplier" : "Out of stock"}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })
          )}
        </section>
      </div>
      {imagePreview?.imageUrl ? (
        <div
          className="tire-image-lightbox"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setImagePreview(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`${imagePreview.brand} ${imagePreview.model} enlarged image`}
          >
            <button
              type="button"
              className="tire-image-lightbox-close"
              onClick={() => setImagePreview(null)}
              aria-label="Close enlarged image"
            >
              ×
            </button>
            <img
              src={tireImageUrl(imagePreview.imageUrl)}
              alt={`${imagePreview.brand} ${imagePreview.model}`}
              onError={(event) => {
                if (event.currentTarget.dataset.directFallback !== "1") {
                  event.currentTarget.dataset.directFallback = "1";
                  event.currentTarget.src = imagePreview.imageUrl || "";
                  return;
                }
                setImagePreview(null);
              }}
            />
            <div>
              <strong>
                {imagePreview.brand} {imagePreview.model}
              </strong>
              <span>{imagePreview.size || imagePreview.description}</span>
            </div>
          </section>
        </div>
      ) : null}
      {internal && linkedPurchase && linkedSource && <CustomerOrderPurchase
        order={linkedPurchase.order} shopSelection={linkedPurchase.selection} initialSupplier={linkedPurchase.supplier}
        jobContext={linkedSource.jobId != null} onClose={() => setLinkedPurchase(null)}
        onComplete={details => {
          setLinkedMessage(details.syncApplied === false ? `Supplier confirmed ${details.confirmation}, but the original card needs review. Do not reorder.` : `Purchased — ${details.confirmation}. Part, supplier and delivery details saved to the original card.`);
          try { localStorage.setItem("bolt-tire-purchase-updated", JSON.stringify({ ...linkedSource, at: Date.now() })); } catch { /* The original card also refreshes on focus. */ }
        }} />}
      {internal && usafOrderProduct && <UsafPurchase
        initialPart={usafOrderProduct.atdProductNumber}
        initialQuantity={orderQuantity}
        onClose={() => setUsafOrderProduct(null)}
        onComplete={() => { /* The dialog shows the receipt; the shop keeps its search. */ }}
      />}
      {internal && orderProduct ? (
        <div
          className="atd-order-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeOrder();
          }}
        >
          <section
            className="atd-order-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="atd-order-title"
          >
            <div className="atd-order-head">
              <div>
                <span>{orderChoosingSupplier ? "CHOOSE A SUPPLIER" : "DIRECT SUPPLIER ORDER"}</span>
                <h2 id="atd-order-title">
                  {orderProduct.brand} {orderProduct.model}
                </h2>
                <p>
                  {orderProduct.size || orderProduct.description} · Supplier #
                  {orderProduct.atdProductNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={closeOrder}
                aria-label="Close order dialog"
              >
                ×
              </button>
            </div>
            {orderChoosingSupplier ? (
              <div className="supplier-choice-list">
                <p>Select where you want to order this exact tire. Connected suppliers with a matching product are available below.</p>
                {(["ATD", "USAF", "K&M", "NTW"] as const).map((supplier) => {
                  const match = supplierMatches(orderProduct).find((item) => item.supplier === supplier);
                  const connected = (supplier === "ATD" || supplier === "USAF") && Boolean(match && hasTireStock(match));
                  return <button type="button" key={supplier} disabled={!connected} onClick={() => {
                    if (!match) return;
                    if (supplier === "USAF") { setUsafOrderProduct(match); setOrderProduct(null); setOrderChoosingSupplier(false); }
                    else beginOrder(match);
                  }}>
                    <span><strong>{supplier === "USAF" ? "U.S. AutoForce" : supplier}</strong><small>{match ? `${match.atdProductNumber} · $${Number(match.cost || 0).toFixed(2)} each` : "No matching product in this search"}</small></span>
                    <b>{connected ? "Select" : match && !hasTireStock(match) ? "Out of stock" : match && supplier === "NTW" && match.qaOnly ? "QA inventory only" : "Not connected"}</b>
                  </button>;
                })}
              </div>
            ) : orderConfirmation ? (
              <div className="atd-order-success">
                <strong>Supplier order placed</strong>
                <span>Confirmation: {orderConfirmation}</span>
                <button type="button" onClick={closeOrder}>
                  Done
                </button>
              </div>
            ) : (
              <>
                <div className="atd-order-fields">
                  <label>
                    Quantity
                    <select
                      value={orderQuantity}
                      onChange={(event) => {
                        setOrderQuantity(Number(event.target.value));
                        setOrderPreview(null);
                      }}
                    >
                      {Array.from({ length: 24 }, (_, index) => index + 1).map(
                        (item) => (
                          <option key={item}>{item}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Job / PO reference
                    <input
                      value={orderPo}
                      maxLength={50}
                      onChange={(event) => {
                        setOrderPo(event.target.value);
                        setOrderPreview(null);
                      }}
                      placeholder="Optional internal reference"
                    />
                  </label>
                  <label className="full">
                    Supplier comment
                    <input
                      value={orderComment}
                      maxLength={255}
                      onChange={(event) => {
                        setOrderComment(event.target.value);
                        setOrderPreview(null);
                      }}
                      placeholder="Optional delivery instructions"
                    />
                  </label>
                </div>
                <div className="atd-order-policy">
                  <strong>Ordering controls</strong>
                  <span>
                    Full quantity or cancel · Local and nearby inventory ·
                    Nationwide quick-ship disabled
                  </span>
                </div>
                {orderError ? (
                  <div className="atd-order-error">{orderError}</div>
                ) : null}
                {orderPreview?.order ? (
                  <div className="atd-order-preview">
                    <div>
                      <span>Supplier preview total</span>
                      <strong>
                        ${Number(orderPreview.order.ordertotal || 0).toFixed(2)}
                      </strong>
                    </div>
                    {orderPreview.order.thresholdmessage ? (
                      <p>{orderPreview.order.thresholdmessage}</p>
                    ) : null}
                    {(orderPreview.order.orderlines || [])
                      .flatMap((line) => line.fulfillments || [])
                      .map((fulfillment, index) => (
                        <div className="atd-order-fulfillment" key={index}>
                          <strong>
                            {fulfillment.status || "Pending"} ·{" "}
                            {fulfillment.quantity || 0} tires
                          </strong>
                          <span>
                            {[
                              fulfillment.sourcedcname,
                              fulfillment.shipmethod,
                              fulfillment.estimateddelivery
                                ? `Expected ${new Date(fulfillment.estimateddelivery).toLocaleDateString()}`
                                : "",
                              Number(fulfillment.freight || 0) > 0
                                ? `Freight $${Number(fulfillment.freight).toFixed(2)}`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                      ))}
                  </div>
                ) : null}
                <div className="atd-order-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={closeOrder}
                  >
                    Cancel
                  </button>
                  {orderPreview ? (
                    <button
                      type="button"
                      className="place"
                      disabled={orderBusy}
                      onClick={placeOrder}
                    >
                      {orderBusy ? "Placing order…" : "Place supplier order"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={orderBusy}
                      onClick={previewOrder}
                    >
                      {orderBusy ? "Checking supplier…" : "Preview supplier order"}
                    </button>
                  )}
                </div>
                {orderPreview ? (
                  <small className="atd-order-warning">
                    “Place supplier order” immediately submits this purchase to the supplier.
                  </small>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
