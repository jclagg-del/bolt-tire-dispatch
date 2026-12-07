"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchPaidTireQuotes, type PaidTireQuote } from "@/lib/paid-tire-quotes";

export default function PaidTireQuotes({ search = "" }: { search?: string }) {
  const [quotes, setQuotes] = useState<PaidTireQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try { const rows = await fetchPaidTireQuotes(); if (active) { setQuotes(rows); setError(""); } }
      catch (e) { if (active) setError(e instanceof Error ? e.message : "Could not load paid quotes."); }
      finally { if (active) setLoading(false); }
    };
    refresh(); window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, []);
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = quotes.filter(quote => terms.every(term => [quote.quote_number, quote.customer, quote.vehicle, quote.tire_size, quote.requested_date].join(" ").toLowerCase().includes(term)));
  return <section aria-label="Paid quotes awaiting tires" style={{ marginBottom: 20 }}>
    <h2 style={{ fontSize: 18 }}>Paid quotes awaiting tires{!loading && !error ? ` (${matches.length})` : ""}</h2>
    <p style={{ color: "#64748b", fontSize: 13 }}>Not yet converted to jobs. Search applies here; the other filters apply only to jobs.</p>
    {loading && <p role="status">Loading paid quotes…</p>}
    {error && <p role="alert">Paid quotes could not be refreshed: {error}. Refresh the page to retry.</p>}
    {!loading && !error && !matches.length && <p>No matching paid quotes awaiting tires.</p>}
    {matches.map(quote => <article key={quote.id} style={{ background: "white", border: "1px solid #bfdbfe", borderRadius: 14, padding: 16, marginBottom: 10 }}>
      <strong>Quote #{quote.quote_number} — {quote.customer || "Customer"}</strong>
      <div style={{ marginTop: 8 }}>Paid{quote.amount_paid != null ? ` — $${Number(quote.amount_paid).toFixed(2)}` : ""} · Tires need ordering</div>
      <div style={{ marginTop: 6 }}>{[quote.vehicle, quote.tire_size, quote.quantity ? `Qty ${quote.quantity}` : null].filter(Boolean).join(" · ")}</div>
      <p>Requested: {quote.requested_date || "No date selected"}{quote.requested_time ? ` at ${quote.requested_time.slice(0, 5)}` : " · Time not selected"}</p>
      <Link href={quote.orderId ? "/orders" : `/quotes/${quote.id}`} style={{ display: "inline-block", padding: "10px 14px", background: "#2563eb", color: "white", borderRadius: 8, textDecoration: "none" }}>{quote.orderId ? `Open Orders · #${quote.orderId}` : `Open quote #${quote.quote_number}`}</Link>
    </article>)}
  </section>;
}
