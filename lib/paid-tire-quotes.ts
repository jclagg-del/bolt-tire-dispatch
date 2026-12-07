import { supabase } from "@/lib/supabase";

export type PaidTireQuote = {
  id: string;
  quote_number: number;
  customer: string | null;
  vehicle: string | null;
  tire_size: string | null;
  quantity: number | null;
  amount_paid: number | string | null;
  requested_date: string | null;
  requested_time: string | null;
  payment_status: string;
  converted_job_id: string | number | null;
  orderId?: string | number;
};

// Shared by the dashboard and its destination. Read-only and uses the signed-in
// client's existing RLS. No job conversion, supplier order, or payment writes.
export async function fetchPaidTireQuotes(): Promise<PaidTireQuote[]> {
  const pending: PaidTireQuote[] = [];
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await supabase.from("quotes")
      .select("id,quote_number,customer,vehicle,tire_size,quantity,amount_paid,requested_date,requested_time,payment_status,converted_job_id")
      .eq("payment_status", "paid").is("converted_job_id", null)
      .order("id").range(offset, offset + 199);
    if (error) throw new Error(error.message);
    const quotes = (data || []) as PaidTireQuote[];
    if (quotes.length) {
      const ids = quotes.map(quote => quote.id);
      // A webhook may have created a job before linking it back to the quote.
      // Check all linked jobs, including ordered/archived ones, to avoid reviving
      // an already-fulfilled purchase as an unconverted quote.
      const [jobs, orders] = await Promise.all([
        supabase.from("jobs").select("source_quote_id").in("source_quote_id", ids),
        supabase.from("customer_orders").select("id,source_quote_id,tires_ordered,approved_job_id,order_status").in("source_quote_id", ids),
      ]);
      if (jobs.error || orders.error) throw new Error(jobs.error?.message || orders.error?.message);
      const linked = new Set((jobs.data || []).map(job => job.source_quote_id));
      const byQuote = new Map((orders.data || []).map(order => [order.source_quote_id, order]));
      for (const quote of quotes) {
        const order = byQuote.get(quote.id);
        if (linked.has(quote.id) || order?.tires_ordered || order?.approved_job_id || ["cancelled", "canceled", "rejected"].includes(order?.order_status || "")) continue;
        pending.push({ ...quote, ...(order ? { orderId: order.id } : {}) });
      }
    }
    if (quotes.length < 200) break;
  }
  return pending.sort((a, b) => b.quote_number - a.quote_number);
}
