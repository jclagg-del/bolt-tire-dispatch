"use client";

import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { invoiceActionBlockReason, type JobBillingRecord } from "@/lib/job-billing";
import QuickBooksInvoicePreview, { type QuickBooksInvoice } from "@/components/QuickBooksInvoicePreview";

export default function JobInvoiceButton({ job, disabledReason, onCreated, onBusyChange }: {
  job: JobBillingRecord & { id: string | number };
  disabledReason?: string;
  onCreated?: () => void | Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<QuickBooksInvoice | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [items, setItems] = useState<{ id: string; name: string }[]>([]);
  const [itemId, setItemId] = useState("");
  const linked = Boolean(job.quickbooks_invoice_id || createdId);
  const blocked = linked ? undefined : disabledReason || invoiceActionBlockReason(job);

  const run = async (create: boolean) => {
    if (lock.current || (create && (blocked || uncertain))) return;
    lock.current = true; setBusy(true); onBusyChange?.(true); setError("");
    let submitted = false;
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session?.access_token) throw new Error("Please sign in again before accessing QuickBooks.");
      submitted = create;
      const response = await fetch(create ? "/api/quickbooks/invoices" : `/api/quickbooks/invoices?jobId=${encodeURIComponent(job.id)}`, {
        method: create ? "POST" : "GET",
        headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" },
        ...(create ? { body: JSON.stringify({ jobId: job.id, ...(itemId ? { installationItemId: itemId } : {}) }) } : {}),
      });
      const result = await response.json();
      if (create && result.code === "INSTALLATION_ITEM_REQUIRED") {
        setItems(result.installationItems || []); setItemId(""); return;
      }
      if (!response.ok) {
        if (create && response.status >= 500) setUncertain(true);
        throw new Error(result.error || "Could not access the QuickBooks invoice.");
      }
      if (!result.invoice?.Id) throw new Error("QuickBooks did not return an invoice confirmation.");
      if (create) setCreatedId(result.invoice.Id);
      setPreview(result.invoice); setConfirming(false); setItems([]);
      if (create) {
        try { await onCreated?.(); }
        catch { setError("Invoice created. Refresh the job to see its updated billing details."); }
      }
    } catch (cause) {
      if (submitted) setUncertain(true);
      setError(cause instanceof Error ? cause.message : "Could not access QuickBooks.");
    } finally { lock.current = false; setBusy(false); onBusyChange?.(false); }
  };

  return <div onClick={event => event.stopPropagation()}>
    <button type="button" disabled={busy || Boolean(blocked) || (!linked && uncertain)} title={blocked || undefined}
      style={{ minHeight: 44, padding: "10px 14px", fontSize: 13, fontWeight: 700, border: "1px solid #bfdbfe", borderRadius: 10, background: "#eff6ff", color: "#1d4ed8", opacity: blocked ? 0.55 : 1, cursor: blocked ? "not-allowed" : "pointer" }}
      onClick={() => linked ? run(false) : setConfirming(true)}>
      {busy ? "Working…" : linked ? "View invoice" : "Create invoice"}
    </button>
    {blocked && <div style={{ fontSize: 12, maxWidth: 260, color: "#64748b", marginTop: 4 }}>{blocked}</div>}
    {error && <p role="alert" style={{ color: "#991b1b", maxWidth: 360 }}>{error}</p>}
    {uncertain && !linked && <p role="alert" style={{ maxWidth: 360 }}>Check Billing and QuickBooks before retrying. An invoice may already have been created.</p>}
    {confirming && <div role="dialog" aria-modal="true" aria-label="Create QuickBooks invoice" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#0f172a88", display: "grid", placeItems: "center", padding: 20 }}>
      <section style={{ background: "white", color: "#0f172a", padding: 24, borderRadius: 16, maxWidth: 500 }}>
        <h2>Create invoice</h2>
        <p>Create a QuickBooks invoice using this job’s saved prices and details? This does not email the invoice or charge the customer.</p>
        {items.length > 0 && <label>Installation service
          <select value={itemId} onChange={event => setItemId(event.target.value)} disabled={busy} style={{ display: "block", width: "100%", minHeight: 44, margin: "12px 0" }}>
            <option value="">Choose a QuickBooks service</option>
            {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {error && <p role="alert">{error}</p>}
        {uncertain && <p>Check Billing and QuickBooks before retrying to avoid a duplicate invoice.</p>}
        <button type="button" disabled={busy} onClick={() => { setConfirming(false); setItems([]); setItemId(""); }}>Cancel</button>{" "}
        <button type="button" disabled={busy || uncertain || Boolean(blocked) || (items.length > 0 && !itemId)} onClick={() => run(true)}>{busy ? "Creating…" : "Create invoice in QuickBooks"}</button>
      </section>
    </div>}
    {preview && <QuickBooksInvoicePreview invoice={preview} onClose={() => setPreview(null)} />}
  </div>;
}
