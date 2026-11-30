export type JobBillingRecord = {
  complete?: boolean | null;
  archived?: boolean | null;
  payment_status?: string | null;
  job_status?: string | null;
  quickbooks_invoice_id?: string | null;
  invoice_number?: string | null;
};

export function isJobPaid(job: JobBillingRecord) {
  // Completion, an invoice number, and a missing/zero cached balance do NOT
  // establish payment. Only the recorded payment status does.
  return job.payment_status?.trim().toLowerCase() === "paid";
}

export function jobBillingSection(job: JobBillingRecord): "paid" | "billed" | "ready" | null {
  if (job.archived) return null;
  if (isJobPaid(job)) return "paid";
  if (job.quickbooks_invoice_id || job.invoice_number?.trim() || job.job_status === "billed") return "billed";
  return job.complete ? "ready" : null;
}

export function invoiceActionBlockReason(job: JobBillingRecord) {
  if (job.quickbooks_invoice_id) return null; // Viewing is always read-only.
  if (job.archived) return "Archived job";
  if (isJobPaid(job)) return "Paid — use Billing to send a receipt";
  if (job.invoice_number?.trim()) return "Invoice recorded — manage it in Billing";
  if (!job.complete) return "Complete the job before creating an invoice";
  return null;
}
