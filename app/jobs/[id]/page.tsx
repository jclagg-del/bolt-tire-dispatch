"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import AppHeader from "@/components/AppHeader";
import AdditionalItemsEditor from "@/components/AdditionalItemsEditor";
import { AdditionalItem, additionalItemsError, additionalItemsTotals } from "@/lib/additional-items";
import JobJhaButton from "@/components/JobJhaButton";
import CompletionTextButton, { type CompletionTextJob } from "@/components/CompletionTextButton";
import { requireCompletedJha } from "@/lib/job-jha-client";
import JobTireOrdering from "@/components/JobTireOrdering";
import VehicleSelect from "@/components/VehicleSelect";
import CompletionModal from "@/components/CompletionModal";
import { isDeliveryService, isPickupService, isJhaExemptService, jobCompletionError, completionMileageUpdate, completionTorqueUpdate } from "@/lib/job-completion";
import { type TireLabelJob } from "@/components/TireLabelPrint";
import PrintLabelsButton from "@/components/PrintLabelsButton";
import JobInvoiceButton from "@/components/JobInvoiceButton";
import { normalizeVin, vinError } from "@/lib/vehicle-vin";

type JobForm = {
  additional_items?: AdditionalItem[];
  customer: string;
  contact_name: string;
  phone: string;
  email: string;
  vehicle: string;
  submitted_by: string;
  tire_position: string;
  license_plate: string;
  vin: string;
  vehicle_mileage: string;
  tires: string;
  size: string;
  qty: string;
  price_tires: string;
  tire_product_number: string;
  tire_manufacturer_part_number: string;
  tires_ordered: boolean;
  tire_supplier: string;
  ordered_by: string;
  estimated_delivery_date: string;
  tires_received: boolean;
  installation_cost: string;
  tire_disposal_fee: string;
  ny_state_tire_fee: string;
  address: string;
  notes: string;
  scheduled: string;
  vehicle_id: string;
  service_type: string;
  po_number: string;
  mo_number: string;
  job_total: string;
  payment_status: string;
  invoice_number: string;
  job_status: string;
  submitted_by_customer: boolean;
  customer_order_status: string;
  sales_tax_rate: string;
  tax_exempt: boolean;
  complete?: boolean;
};

function formatForDateTimeLocal(value?: string | null) {
  if (!value) return "";

  const clean = value.replace(" ", "T");
  return clean.substring(0, 16);
}

function formatLocalDateTimeForDb(value: string) {
  if (!value) return null;
  return `${value}:00`;
}

function formatCreatedAt(value: string | null) {
  if (!value) return "Not recorded for this older job";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}


export default function EditJobPage() {
  const params = useParams();
  const router = useRouter();

  const rawId = params?.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;

  const [form, setForm] = useState<JobForm | null>(null);
  const [savedForm, setSavedForm] = useState<JobForm | null>(null);
  const [quickbooksInvoiceId, setQuickbooksInvoiceId] = useState<string | null>(null);
  const [invoicing, setInvoicing] = useState(false);
  const [completionTextJob, setCompletionTextJob] = useState<CompletionTextJob | null>(null);
  const [facilityName, setFacilityName] = useState<string | null>(null);
  const [savedServiceType, setSavedServiceType] = useState("");
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [disposalFeeOverridden, setDisposalFeeOverridden] = useState(false);
  const [stateFeeOverridden, setStateFeeOverridden] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [mileageConfirmed, setMileageConfirmed] = useState(false);
  const [torqueConfirmed, setTorqueConfirmed] = useState(false);
  const [torqueFtLb, setTorqueFtLb] = useState("");
  const [savedTorqueFtLb, setSavedTorqueFtLb] = useState<number | null>(null);

  const fetchJob = async () => {
    if (!id) return;

    const { data, error } = await supabase
      .from("jobs")
      .select(`
        id,
        customer,
        facility_name,
        contact_name,
        phone,
        review_request_sent_at,
        email,
        vehicle,
        submitted_by,
        tire_position,
        license_plate,
        vin,
        vehicle_mileage,
        wheel_torque_ft_lb,
        tires,
        size,
        qty,
        price_tires,
        additional_items,
        tire_product_number,
        tire_manufacturer_part_number,
        tires_ordered,
        tire_supplier,
        ordered_by,
        estimated_delivery_date,
        tires_received,
        installation_cost,
        tire_disposal_fee,
        ny_state_tire_fee,
        address,
        notes,
        scheduled,
        vehicle_id,
        service_type,
        po_number,
        mo_number,
        job_total,
        payment_status,
        invoice_number,
        quickbooks_invoice_id,
        job_status,
        submitted_by_customer,
        customer_order_status,
        complete,
        sales_tax_rate,
        tax_exempt
      `)
      .eq("id", id)
      .single();

    if (error) {
      alert(`Error loading job: ${error.message}`);
      return;
    }

    if (!data) return;
    setCompletionTextJob(data);

    const { data: creationData } = await supabase
      .from("jobs")
      .select("created_at")
      .eq("id", id)
      .maybeSingle();
    setCreatedAt(creationData?.created_at || null);

    const defaultDisposalFee = (Number(data.qty) || 0) * 4;
    const savedDisposalFee = data.tire_disposal_fee;
    const defaultStateFee = (Number(data.qty) || 0) * 2.5;
    const savedStateFee = data.ny_state_tire_fee;
    setDisposalFeeOverridden(
      savedDisposalFee !== null &&
      savedDisposalFee !== undefined &&
      Number(savedDisposalFee) !== defaultDisposalFee
    );
    setStateFeeOverridden(
      savedStateFee !== null &&
      savedStateFee !== undefined &&
      Number(savedStateFee) !== defaultStateFee
    );

    setSavedServiceType(data.service_type || "");
    setFacilityName(data.facility_name || null);
    setSavedTorqueFtLb(data.wheel_torque_ft_lb == null ? null : Number(data.wheel_torque_ft_lb));
    setQuickbooksInvoiceId(data.quickbooks_invoice_id || null);
    const loadedForm: JobForm = {
      customer: data.customer || "",
      contact_name: data.contact_name || "",
      phone: data.phone || "",
      email: data.email || "",
      vehicle: data.vehicle || "",
      submitted_by: data.submitted_by || "",
      tire_position: data.tire_position || "",
      license_plate: data.license_plate || "",
      vin: data.vin || "",
      vehicle_mileage: data.vehicle_mileage || "",
      tires: data.tires || "",
      size: data.size || "",
      qty:
        data.qty !== null && data.qty !== undefined
          ? String(data.qty)
          : "",
      additional_items: data.additional_items || [],
      price_tires:
        data.price_tires !== null && data.price_tires !== undefined
          ? String(data.price_tires)
          : "",
      tire_product_number: data.tire_product_number || "",
      tire_manufacturer_part_number: data.tire_manufacturer_part_number || "",
      tires_ordered: Boolean(data.tires_ordered),
      tire_supplier: data.tire_supplier || "",
      ordered_by: data.ordered_by || "",
      estimated_delivery_date: data.estimated_delivery_date || "",
      tires_received: Boolean(data.tires_received),
      installation_cost:
        data.installation_cost !== null &&
        data.installation_cost !== undefined
          ? String(data.installation_cost)
          : "",
      tire_disposal_fee:
        savedDisposalFee !== null && savedDisposalFee !== undefined
          ? Number(savedDisposalFee).toFixed(2)
          : defaultDisposalFee.toFixed(2),
      ny_state_tire_fee:
        savedStateFee !== null && savedStateFee !== undefined
          ? Number(savedStateFee).toFixed(2)
          : defaultStateFee.toFixed(2),
      address: data.address || "",
      notes: data.notes || "",
      scheduled: formatForDateTimeLocal(data.scheduled),
      vehicle_id: data.vehicle_id || "stepvan",
      service_type: data.service_type || "",
      po_number: data.po_number || "",
      mo_number: data.mo_number || "",
      job_total:
        data.job_total !== null && data.job_total !== undefined
          ? String(data.job_total)
          : "",
      payment_status: data.payment_status || "unpaid",
      invoice_number: data.invoice_number || "",
      job_status: data.job_status || "scheduled",
      submitted_by_customer: Boolean(data.submitted_by_customer),
      customer_order_status: data.customer_order_status || "new",
      complete: Boolean(data.complete),
      sales_tax_rate: data.sales_tax_rate != null ? String(data.sales_tax_rate) : "",
      tax_exempt: Boolean(data.tax_exempt),
    };
    setForm(loadedForm);
    setSavedForm(loadedForm);
  };

  useEffect(() => {
    if (id) {
      fetchJob();
    }
  }, [id]);

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => {
    if (!form) return;

    const { name, value } = e.target;
    if (name === "tire_disposal_fee") {
      setDisposalFeeOverridden(true);
    }
    if (name === "ny_state_tire_fee") {
      setStateFeeOverridden(true);
    }

    setForm((current) => {
      if (!current) return current;

      return {
        ...current,
        [name]: value,
        ...(name === "qty" && !disposalFeeOverridden ? {
          tire_disposal_fee: ((Number(value) || 0) * 4).toFixed(2),
          ...(!stateFeeOverridden ? { ny_state_tire_fee: ((Number(value) || 0) * 2.5).toFixed(2) } : {}),
        } : name === "qty" ? {
          ...(!stateFeeOverridden ? { ny_state_tire_fee: ((Number(value) || 0) * 2.5).toFixed(2) } : {}),
        } : {}),
      };
    });
  };

  const setVehicleId = (value: string) => {
    setForm((current) => {
      if (!current) return current;

      return {
        ...current,
        vehicle_id: value,
      };
    });
  };

  const handleTiresOrderedChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const checked = e.target.checked;

    setForm((current) => {
      if (!current) return current;

      return {
        ...current,
        tires_ordered: checked,
      };
    });
  };

  const handleTaxExemptChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((current) => current ? { ...current, tax_exempt: e.target.checked } : current);
  };

  const handleTiresReceivedChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((current) => current ? { ...current, tires_received: e.target.checked } : current);
  };

  const handleSave = async (stayForPurchase = false) => {
    if (!form || !id || saving) return;
    const vehicleError = vinError(form.vin);
    if (vehicleError) { alert(vehicleError); return; }

    setSaving(true);

    const quantity = form.qty.trim() ? Number(form.qty) : 0;
    const tirePrice = form.price_tires.trim()
      ? Number(form.price_tires)
      : 0;
    const installationCost = form.installation_cost.trim()
      ? Number(form.installation_cost)
      : 0;
    const tireDisposalFee = Number(form.tire_disposal_fee) || 0;
    const nyStateTireFee = Number(form.ny_state_tire_fee) || 0;

    const itemsError = additionalItemsError(form.additional_items || []);
    if (itemsError) { setSaving(false); alert(itemsError); return; }
    const extra = additionalItemsTotals(form.additional_items);
    const taxableSubtotal = quantity * tirePrice + installationCost + tireDisposalFee + extra.taxable;
    const subtotal = taxableSubtotal + extra.nonTaxable + nyStateTireFee;
    const salesTaxRate = form.tax_exempt ? 0 : Number(form.sales_tax_rate) || 0;
    const salesTaxAmount = taxableSubtotal * (salesTaxRate / 100);
    const calculatedJobTotal = subtotal + salesTaxAmount;

    const { error } = await supabase
      .from("jobs")
      .update({
        additional_items: form.additional_items || [],
        customer: form.customer.trim(),
        contact_name: form.contact_name.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        vehicle: form.vehicle.trim() || null,
        submitted_by: form.submitted_by.trim() || null,
        tire_position: form.tire_position.trim() || null,
        license_plate: form.license_plate.trim() || null,
        vin: normalizeVin(form.vin),
        vehicle_mileage: form.vehicle_mileage.trim() || null,
        tires: form.tires.trim() || null,
        size: form.size.trim() || null,
        qty: form.qty.trim() ? Number(form.qty) : null,
        price_tires: form.price_tires.trim()
          ? Number(form.price_tires)
          : null,
        tire_product_number:
          form.tire_product_number.trim() || null,
        tire_manufacturer_part_number: form.tire_manufacturer_part_number.trim() || null,
        // Preparing an order must not clear a purchase another staff member
        // recorded since this form was opened. The purchase route checks it.
        ...(!stayForPurchase ? {
          tires_ordered: form.tires_ordered,
          tire_supplier: form.tire_supplier.trim() || null,
          estimated_delivery_date: form.estimated_delivery_date || null,
        } : {}),
        tires_received: form.tires_received,
        installation_cost: form.installation_cost.trim()
          ? Number(form.installation_cost)
          : null,
        tire_disposal_fee: tireDisposalFee,
        ny_state_tire_fee: nyStateTireFee,
        address: form.address.trim() || null,
        notes: form.notes.trim() || null,
        scheduled: formatLocalDateTimeForDb(form.scheduled),
        vehicle_id: form.vehicle_id || "stepvan",
        service_type: form.service_type.trim() || null,
        po_number: form.po_number.trim() || null,
        mo_number: form.mo_number.trim() || null,
        job_total: calculatedJobTotal,
        subtotal,
        sales_tax_rate: salesTaxRate,
        sales_tax_amount: salesTaxAmount,
        tax_exempt: form.tax_exempt,
        payment_status: form.payment_status || "unpaid",
        invoice_number: form.invoice_number.trim() || null,
        job_status: form.job_status || "scheduled",
        submitted_by_customer: form.submitted_by_customer,
        customer_order_status:
          form.customer_order_status || "new",
      })
      .eq("id", id);

    setSaving(false);

    if (error) {
      alert(`Error saving job: ${error.message}`);
      return;
    }

    if (stayForPurchase) return id;
    router.push("/jobs");
    router.refresh();
  };

  const handleArchive = async () => {
    if (!id || !form || archiving) return;

    const confirmed = window.confirm(
      "Archive this job? It will be hidden from active job lists but not permanently deleted."
    );

    if (!confirmed) return;

    setArchiving(true);

    const { data: archivedJob, error } = await supabase
      .from("jobs")
      .update({
        archived: true,
        job_status: "archived",
      })
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (error || !archivedJob) {
      setArchiving(false);
      alert(`Error archiving job: ${error?.message || "The job was not updated."}`);
      return;
    }

    const { data: linkedOrder, error: linkedOrderError } = await supabase
      .from("customer_orders")
      .select("id")
      .eq("approved_job_id", id)
      .maybeSingle();

    if (linkedOrderError) {
      setArchiving(false);
      alert(`The job was archived, but its customer order could not be checked: ${linkedOrderError.message}`);
      return;
    }

    if (linkedOrder) {
      let replacementJob: { id: number } | null = null;
      if (form.po_number.trim()) {
        const { data, error: replacementError } = await supabase
          .from("jobs")
          .select("id")
          .eq("customer", form.customer.trim())
          .eq("po_number", form.po_number.trim())
          .eq("archived", false)
          .neq("id", id)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (replacementError) {
          setArchiving(false);
          alert(`The job was archived, but a duplicate job could not be checked: ${replacementError.message}`);
          return;
        }
        replacementJob = data;
      }

      const { error: orderUpdateError } = await supabase
        .from("customer_orders")
        .update({
          approved_job_id: replacementJob?.id || null,
          order_status: replacementJob ? "approved" : "new",
          reviewed_at: replacementJob ? new Date().toISOString() : null,
          approved_at: replacementJob ? new Date().toISOString() : null,
        })
        .eq("id", linkedOrder.id);

      if (orderUpdateError) {
        setArchiving(false);
        alert(`The job was archived, but its customer order could not be updated: ${orderUpdateError.message}`);
        return;
      }
    }

    setArchiving(false);

    router.push("/jobs");
    router.refresh();
  };

  const labelJob: TireLabelJob | null = id && form ? {
      id: String(id),
      customer: form.customer,
      facilityName,
      contactName: form.contact_name,
      phone: form.phone,
      email: form.email,
      address: form.address,
      jobNumber: form.po_number,
      moNumber: form.mo_number,
      serviceType: form.service_type,
      tires: form.tires,
      size: form.size,
      productNumber: form.tire_product_number,
      quantity: Number(form.qty) || 1,
      vehicle: form.vehicle,
      scheduled: form.scheduled,
  } : null;

  const openCompleteModal = async () => {
    if (!form || completing) return;
    if (!id || !(await requireCompletedJha(id))) return;

    setMileageConfirmed(Boolean(form.vehicle_mileage.trim()));
    setTorqueConfirmed(false);
    setTorqueFtLb("");
    setShowCompleteModal(true);
  };

  const closeCompleteModal = () => {
    if (completing) return;

    setShowCompleteModal(false);
    setMileageConfirmed(false);
    setTorqueConfirmed(false);
    setTorqueFtLb("");
  };

  const handleComplete = async () => {
    if (!id || !form || completing) return;

    const completionError = jobCompletionError(savedServiceType, form.vehicle_mileage, mileageConfirmed, torqueConfirmed, torqueFtLb);
    if (completionError) {
      alert(completionError);
      return;
    }

    setCompleting(true);
    if (!(await requireCompletedJha(id))) { setCompleting(false); return; }

    const { error } = await supabase
      .from("jobs")
      .update({
        ...completionMileageUpdate(savedServiceType, form.vehicle_mileage),
        ...completionTorqueUpdate(savedServiceType, torqueFtLb),
        complete: true,
        job_status: "completed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", id);

    setCompleting(false);

    if (error) {
      alert(`Error completing job: ${error.message}`);
      return;
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const notification = await fetch("/api/notifications/job-completed", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionData.session?.access_token || ""}` },
      body: JSON.stringify({ jobId: id, mode: "automatic_completion" }),
    });
    if (!notification.ok) {
      const result = await notification.json().catch(() => ({}));
      alert(`Job completed, but the follow-up notification could not be sent: ${result.error || "Unknown error"}`);
    }

    setShowCompleteModal(false);
    router.push("/completed");
    router.refresh();
  };

  const handleReopen = async () => {
    if (!id || completing) return;

    setCompleting(true);

    const { error } = await supabase
      .from("jobs")
      .update({
        complete: false,
        job_status: "scheduled",
        completed_at: null,
      })
      .eq("id", id);

    setCompleting(false);

    if (error) {
      alert(`Error reopening job: ${error.message}`);
      return;
    }

    await fetchJob();
  };

  if (!form) {
    return (
      <div style={shell}>
        <AppHeader />
        <p style={{ padding: 20 }}>Loading...</p>
      </div>
    );
  }

  const mileageMissing = !form.vehicle_mileage.trim();

  return (
    <div style={shell}>
      <AppHeader />

      <fieldset disabled={invoicing} style={{ ...page, border: 0, minWidth: 0 }}>
        <div style={heroCard}>
          <div style={heroTop}>
            <div>
              <div style={eyebrow}>Jobs</div>

              <h1 style={title}>Edit Job</h1>

              <p style={subtitle}>
                Update job details, tire ordering, costs, billing,
                and completion status.
              </p>

              {form.submitted_by_customer && (
                <div style={customerOrderBadge}>
                  Kingdom Support Services order
                </div>
              )}
            </div>

            <div style={heroActions}>
              <div style={actionRow}>
              <button
                type="button"
                onClick={() => handleSave()}
                style={saveButton}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
              {id && <JobInvoiceButton job={{ ...savedForm, id, quickbooks_invoice_id: quickbooksInvoiceId }}
                disabledReason={JSON.stringify(form) !== JSON.stringify(savedForm) ? "Save changes first" : saving || completing || archiving ? "Job update in progress" : undefined}
                onBusyChange={setInvoicing} onCreated={fetchJob} />}

              {!form.complete ? (
                <button
                  type="button"
                  onClick={openCompleteModal}
                  style={completeButton}
                  disabled={completing}
                >
                  {completing
                    ? "Completing..."
                    : "Complete Job"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleReopen}
                  style={reopenButton}
                  disabled={completing}
                >
                  {completing
                    ? "Updating..."
                    : "Reopen Job"}
                </button>
              )}
              </div>
              <div style={{ ...actionRow, borderTop: "1px solid #e5e7eb", paddingTop: 12 }}>
              {labelJob && <PrintLabelsButton style={labelButton} job={labelJob} />}
              {completionTextJob && <CompletionTextButton key={String(completionTextJob.id)} job={completionTextJob} />}
              {id && !isJhaExemptService(savedServiceType) && <JobJhaButton jobId={id} />}
              <button
                type="button"
                onClick={handleArchive}
                style={archiveButton}
                disabled={archiving}
              >
                {archiving
                  ? "Archiving..."
                  : "Archive Job"}
              </button>

              </div>
            </div>
          </div>
        </div>

        <div style={card}>
          <div style={sectionTitle}>Customer Information</div>

          <div style={createdOn}>
            <span style={createdOnLabel}>Created On</span>
            <strong>{formatCreatedAt(createdAt)}</strong>
          </div>

          <div style={twoColumnGrid}>
            <Field>
              <label style={fieldLabel}>Customer</label>
              <input name="customer" value={form.customer} onChange={handleChange} style={input} placeholder="Customer" />
            </Field>

            <Field>
              <label style={fieldLabel}>Submitted By</label>
              <input name="submitted_by" value={form.submitted_by} onChange={handleChange} style={input} placeholder="Submitted By" />
            </Field>

            <Field>
              <label style={fieldLabel}>Contact Name</label>
              <input name="contact_name" value={form.contact_name} onChange={handleChange} style={input} placeholder="Contact Name" />
            </Field>

            <Field>
              <label style={fieldLabel}>Contact Number</label>
              <input name="phone" value={form.phone} onChange={handleChange} style={input} placeholder="Phone" inputMode="tel" />
            </Field>

            <Field fullWidth>
              <label style={fieldLabel}>Email</label>
              <input name="email" value={form.email} onChange={handleChange} style={input} placeholder="Email" inputMode="email" />
            </Field>
          </div>

          <div style={sectionTitle}>Vehicle</div>

          <div style={twoColumnGrid}>
            <Field fullWidth>
              <label style={fieldLabel}>Vehicle Details</label>
              <input name="vehicle" value={form.vehicle} onChange={handleChange} style={input} placeholder="Year Make Model • Color" />
            </Field>

            <Field>
              <label style={fieldLabel}>License Plate</label>
              <input name="license_plate" value={form.license_plate} onChange={handleChange} style={input} placeholder="License Plate" autoCapitalize="characters" />
            </Field>

            <Field>
              <label style={fieldLabel}>Vehicle Mileage</label>
              <input name="vehicle_mileage" value={form.vehicle_mileage} onChange={handleChange} style={input} placeholder="Vehicle Mileage" inputMode="numeric" />
            </Field>

            <Field fullWidth>
              <label style={fieldLabel}>VIN</label>
              <input name="vin" value={form.vin} onChange={handleChange} style={input} placeholder="Vehicle identification number" maxLength={50} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
            </Field>

            <Field>
              <label style={fieldLabel}>Recorded wheel torque</label>
              <div style={{ ...input, background: "#f8fafc" }}>{savedTorqueFtLb == null ? "Not recorded" : `${savedTorqueFtLb} ft-lb`}</div>
            </Field>

            <Field fullWidth>
              <label style={fieldLabel}>Assigned Service Vehicle</label>
              <VehicleSelect value={form.vehicle_id} onChange={setVehicleId} style={input} />
            </Field>
          </div>

          <div style={sectionTitle}>Scheduling and Work Order</div>

          <div style={twoColumnGrid}>
            <Field fullWidth>
              <label style={fieldLabel}>Service Address</label>
              <input name="address" value={form.address} onChange={handleChange} style={input} placeholder="Address" />
            </Field>

            <Field>
              <label style={fieldLabel}>Scheduled Date and Time</label>
              <input type="datetime-local" name="scheduled" value={form.scheduled} onChange={handleChange} style={input} />
            </Field>

            <Field>
              <label style={fieldLabel}>Service Type</label>
              <select name="service_type" value={form.service_type} onChange={handleChange} style={input}>
                <option value="">Service Type</option>
                <option value="new tires">New Tires</option>
                <option value="repair">Repair</option>
                <option value="swap">Swap</option>
                <option value="roadside">Roadside</option>
                <option value="Installation">Installation</option>
                <option value="Delivery">Delivery</option>
                <option value="Pickup">Pickup</option>
                <option value="inspection">Inspection</option>
                <option value="Brake Service">Brake Service</option>
                <option value="Oil Change">Oil Change</option>
                <option value="Air Filter Service">Air Filter Service</option>
                <option value="Parts Replacement">Parts Replacement</option>
                <option value="Axle / Driveline">Axle / Driveline</option>
                <option value="Diagnostics">Diagnostics</option>
                <option value="General Service">General Service</option>
              </select>
            </Field>

            <Field>
              <label style={fieldLabel}>Job Number / PO Number</label>
              <input name="po_number" value={form.po_number} onChange={handleChange} style={input} placeholder="Job Number or PO Number" />
            </Field>

            <Field>
              <label style={fieldLabel}>MO Number</label>
              <input name="mo_number" value={form.mo_number} onChange={handleChange} style={input} placeholder="MO Number" />
            </Field>

            {form.submitted_by_customer && (
              <Field fullWidth>
                <label style={fieldLabel}>Customer Order Status</label>
                <select name="customer_order_status" value={form.customer_order_status} onChange={handleChange} style={input}>
                  <option value="new">New Request</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </Field>
            )}
          </div>

          <div style={sectionTitle}>Service and Tire Information</div>

          <div style={twoColumnGrid}>
            <Field>
              <label style={fieldLabel}>Tire Position</label>
              <input name="tire_position" value={form.tire_position} onChange={handleChange} style={input} placeholder="Example: Left Front or Rear Axle" />
            </Field>

            <Field>
              <label style={fieldLabel}>Tire Brand or Product</label>
              <input name="tires" value={form.tires} onChange={handleChange} style={input} placeholder="Tires" />
            </Field>

            <Field>
              <label style={fieldLabel}>Tire Size</label>
              <input name="size" value={form.size} onChange={handleChange} style={input} placeholder="Tire Size" />
            </Field>

            <Field>
              <label style={fieldLabel}>Quantity</label>
              <input name="qty" value={form.qty} onChange={handleChange} style={input} placeholder="Quantity" inputMode="numeric" />
            </Field>

            <Field fullWidth>
              <label style={fieldLabel}>Tire Product Number</label>
              <input name="tire_product_number" value={form.tire_product_number} onChange={handleChange} style={input} placeholder="Supplier ordering part number" />
              <label style={fieldLabel}>Manufacturer Part Number</label>
              <input name="tire_manufacturer_part_number" value={form.tire_manufacturer_part_number} onChange={handleChange} style={input} placeholder="Manufacturer number, not UPC" />
            </Field>
          </div>

          <div style={sectionTitle}>Tire Ordering</div>

          <JobTireOrdering form={form} disabled={saving || Boolean(form.complete)} onPrepare={async () => (await handleSave(true)) ?? null}
            onManualChange={ordered => setForm(current => current ? { ...current, tires_ordered: ordered } : current)}
            onComplete={details => { if (details.syncApplied !== false) setForm(current => current ? { ...current, ...(details.partNumber ? { tire_product_number: details.partNumber, tire_manufacturer_part_number: details.manufacturerPartNumber || "", tires: details.tireName || current.tires } : {}), tires_ordered: true, tire_supplier: details.supplier, estimated_delivery_date: details.deliveryDate || "" } : current); }} />

          <div style={twoColumnGrid}>
            <Field>
              <label style={fieldLabel}>Tire Supplier</label>
              <input name="tire_supplier" value={form.tire_supplier} onChange={handleChange} style={input} placeholder="Supplier" />
            </Field>

            <Field>
              <label style={fieldLabel}>Estimated Delivery Date</label>
              <input type="date" name="estimated_delivery_date" value={form.estimated_delivery_date} onChange={handleChange} style={input} />
            </Field>
          </div>

          <div style={form.tires_received ? receivedStatusCard : awaitingStatusCard}>
            <label style={checkboxLabel}>
              <input type="checkbox" checked={form.tires_received} onChange={handleTiresReceivedChange} style={checkbox} />
              <span>
                <strong>{form.tires_received ? "Tires Received" : "Awaiting Tire Delivery"}</strong>
                <span style={checkboxHelp}>Check this box when all tires for the job have arrived.</span>
              </span>
            </label>
          </div>

          <div style={sectionTitle}>Costs</div>

          <div style={twoColumnGrid}>
            <Field>
              <label style={fieldLabel}>Tire Price Each</label>
              <input name="price_tires" value={form.price_tires} onChange={handleChange} style={input} placeholder="Tire Price (each)" inputMode="decimal" />
            </Field>

            <Field>
              <label style={fieldLabel}>Installation Cost</label>
              <input name="installation_cost" value={form.installation_cost} onChange={handleChange} style={input} placeholder="Total Installation Cost" inputMode="decimal" />
            </Field>

            <Field fullWidth>
              <label style={fieldLabel}>Waste Tire Fee (editable total)</label>
              <input name="tire_disposal_fee" value={form.tire_disposal_fee} onChange={handleChange} style={input} placeholder="Waste Tire Fee" inputMode="decimal" />
            </Field>
            <Field fullWidth>
              <label style={fieldLabel}>NY State Tire Fee (editable total)</label>
              <input name="ny_state_tire_fee" value={form.ny_state_tire_fee} onChange={handleChange} style={input} inputMode="decimal" />
            </Field>
          </div>

          <AdditionalItemsEditor context="job" items={form.additional_items || []} onChange={items => setForm({ ...form, additional_items: items })} disabled={saving} />
          <div style={form.tax_exempt ? taxExemptCard : taxCard}>
            <label style={checkboxLabel}>
              <input type="checkbox" checked={form.tax_exempt} onChange={handleTaxExemptChange} style={checkbox} />
              <span><strong>Tax-exempt client</strong><span style={checkboxHelp}>No sales tax will be added to this job.</span></span>
            </label>
          </div>

          <div style={twoColumnGrid}>
            <Field fullWidth>
              <label style={fieldLabel}>Service-address sales tax rate (%)</label>
              <input name="sales_tax_rate" value={form.sales_tax_rate} onChange={handleChange} style={{ ...input, background: form.tax_exempt ? "#f3f4f6" : "#fff" }} placeholder="Example: 8.125" inputMode="decimal" disabled={form.tax_exempt} />
            </Field>
          </div>

          <div style={costBreakdown}>
            <div style={costRow}><span>Additional items &amp; services</span><strong>${additionalItemsTotals(form.additional_items).total.toFixed(2)}</strong></div>
            <div style={costRow}>
              <span>Tires</span>
              <strong>${(((Number(form.qty) || 0) * (Number(form.price_tires) || 0))).toFixed(2)}</strong>
            </div>
            <div style={costRow}>
              <span>Installation</span>
              <strong>${(Number(form.installation_cost) || 0).toFixed(2)}</strong>
            </div>
            <div style={costRow}>
              <span>Waste tire fee</span>
              <strong>${(Number(form.tire_disposal_fee) || 0).toFixed(2)}</strong>
            </div>
            <div style={costRow}>
              <span>NY State tire tax (non-taxable)</span>
              <strong>${(Number(form.ny_state_tire_fee) || 0).toFixed(2)}</strong>
            </div>
            <div style={costRow}>
              <span>Sales tax</span>
              <strong>${(form.tax_exempt ? 0 : (((Number(form.qty) || 0) * (Number(form.price_tires) || 0) + (Number(form.installation_cost) || 0) + (Number(form.tire_disposal_fee) || 0) + additionalItemsTotals(form.additional_items).taxable) * ((Number(form.sales_tax_rate) || 0) / 100))).toFixed(2)}</strong>
            </div>
            <div style={costTotalRow}>
              <span>Job Total</span>
              <strong>${((Number(form.ny_state_tire_fee) || 0) + additionalItemsTotals(form.additional_items).nonTaxable + (((Number(form.qty) || 0) * (Number(form.price_tires) || 0) + (Number(form.installation_cost) || 0) + (Number(form.tire_disposal_fee) || 0) + additionalItemsTotals(form.additional_items).taxable) * (1 + (form.tax_exempt ? 0 : (Number(form.sales_tax_rate) || 0) / 100)))).toFixed(2)}</strong>
            </div>
          </div>

          <div style={sectionTitle}>Billing</div>

          <div style={twoColumnGrid}>
            <Field>
              <label style={fieldLabel}>Job Total</label>
              <input
                name="job_total"
                value={((Number(form.ny_state_tire_fee) || 0) + additionalItemsTotals(form.additional_items).nonTaxable + (((Number(form.qty) || 0) * (Number(form.price_tires) || 0) + (Number(form.installation_cost) || 0) + (Number(form.tire_disposal_fee) || 0) + additionalItemsTotals(form.additional_items).taxable) * (1 + (form.tax_exempt ? 0 : (Number(form.sales_tax_rate) || 0) / 100)))).toFixed(2)}
                readOnly
                style={{ ...input, background: "#f3f4f6" }}
                placeholder="Job Total"
                inputMode="decimal"
              />
            </Field>

            <Field>
              <label style={fieldLabel}>Payment Status</label>
              <select name="payment_status" value={form.payment_status} onChange={handleChange} style={input}>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partial</option>
                <option value="paid">Paid</option>
              </select>
            </Field>

            <Field>
              <label style={fieldLabel}>Invoice Number</label>
              <input name="invoice_number" value={form.invoice_number} onChange={handleChange} style={input} placeholder="Invoice Number" />
            </Field>

            <Field>
              <label style={fieldLabel}>Job Status</label>
              <select name="job_status" value={form.job_status} onChange={handleChange} style={input}>
                <option value="scheduled">Scheduled</option>
                <option value="en_route">En Route</option>
                <option value="on_site">On Site</option>
                <option value="completed">Completed</option>
                <option value="billed">Billed</option>
                <option value="paid">Paid</option>
              </select>
            </Field>
          </div>

          <div style={sectionTitle}>Notes</div>

          <textarea name="notes" value={form.notes} onChange={handleChange} style={textarea} placeholder="Notes" />
        </div>
      </fieldset>

      <CompletionModal
        show={showCompleteModal}
        deliveryOnly={isDeliveryService(savedServiceType)}
        pickupOnly={isPickupService(savedServiceType)}
        completing={completing}
        mileageMissing={mileageMissing}
        mileageConfirmed={mileageConfirmed}
        torqueConfirmed={torqueConfirmed}
        torqueFtLb={torqueFtLb}
        onTorqueValueChange={setTorqueFtLb}
        onMileageChange={setMileageConfirmed}
        onTorqueChange={setTorqueConfirmed}
        onCancel={closeCompleteModal}
        onConfirm={handleComplete}
      />
    </div>
  );
}


function Field({
  children,
  fullWidth = false,
}: {
  children: React.ReactNode;
  fullWidth?: boolean;
}) {
  return (
    <div style={fullWidth ? fullWidthField : undefined}>
      {children}
    </div>
  );
}

const shell: React.CSSProperties = {
  background: "#f8fafc",
  minHeight: "100vh",
};

const page: React.CSSProperties = {
  padding: 20,
  maxWidth: 900,
  margin: "0 auto",
};

const heroCard: React.CSSProperties = {
  background: "white",
  border: "1px solid #e5e7eb",
  borderRadius: 18,
  padding: 18,
  marginBottom: 16,
  boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
};

const heroTop: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 16,
  flexWrap: "wrap",
};

const eyebrow: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  textTransform: "uppercase",
  color: "#6b7280",
  marginBottom: 6,
};

const title: React.CSSProperties = {
  margin: 0,
  fontSize: 30,
  color: "#111827",
};

const subtitle: React.CSSProperties = {
  marginTop: 8,
  marginBottom: 0,
  color: "#4b5563",
  fontSize: 15,
};

const customerOrderBadge: React.CSSProperties = {
  display: "inline-block",
  marginTop: 12,
  padding: "7px 10px",
  borderRadius: 999,
  background: "#fef3c7",
  color: "#92400e",
  fontSize: 13,
  fontWeight: 800,
};

const heroActions: React.CSSProperties = {
  display: "grid",
  gap: 12,
  width: "100%",
};

const actionRow: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "flex-start",
  flexWrap: "wrap",
};

const twoColumnGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
  gap: "0 14px",
};

const fullWidthField: React.CSSProperties = {
  gridColumn: "1 / -1",
};

const card: React.CSSProperties = {
  border: "1px solid #e5e7eb",
  padding: 18,
  borderRadius: 16,
  background: "white",
  boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
};

const sectionTitle: React.CSSProperties = {
  marginTop: 28,
  marginBottom: 6,
  paddingBottom: 8,
  borderBottom: "1px solid #e5e7eb",
  fontSize: 13,
  fontWeight: 800,
  color: "#6b7280",
  textTransform: "uppercase",
  letterSpacing: 0.4,
};

const fieldLabel: React.CSSProperties = {
  display: "block",
  marginTop: 14,
  marginBottom: -5,
  fontSize: 13,
  fontWeight: 700,
  color: "#374151",
};

const input: React.CSSProperties = {
  display: "block",
  width: "100%",
  padding: 12,
  marginTop: 10,
  borderRadius: 10,
  border: "1px solid #d1d5db",
  boxSizing: "border-box",
  fontSize: 16,
  background: "#fff",
};

const textarea: React.CSSProperties = {
  display: "block",
  width: "100%",
  padding: 12,
  marginTop: 10,
  borderRadius: 10,
  border: "1px solid #d1d5db",
  boxSizing: "border-box",
  fontSize: 16,
  minHeight: 110,
  background: "#fff",
  resize: "vertical",
};

const orderedStatusCard: React.CSSProperties = {
  marginTop: 12,
  padding: 14,
  borderRadius: 12,
  border: "1px solid #86efac",
  background: "#f0fdf4",
};

const notOrderedStatusCard: React.CSSProperties = {
  marginTop: 12,
  padding: 14,
  borderRadius: 12,
  border: "1px solid #fcd34d",
  background: "#fffbeb",
};

const taxCard: React.CSSProperties = { marginTop: 18, padding: 14, borderRadius: 12, border: "1px solid #bfdbfe", background: "#eff6ff" };
const taxExemptCard: React.CSSProperties = { ...taxCard, border: "1px solid #86efac", background: "#f0fdf4" };
const receivedStatusCard: React.CSSProperties = { ...taxCard, border: "1px solid #86efac", background: "#f0fdf4" };
const awaitingStatusCard: React.CSSProperties = { ...taxCard, border: "1px solid #fcd34d", background: "#fffbeb" };

const checkboxLabel: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 12,
  cursor: "pointer",
  color: "#111827",
};

const checkbox: React.CSSProperties = {
  width: 22,
  height: 22,
  marginTop: 1,
  cursor: "pointer",
};

const checkboxHelp: React.CSSProperties = {
  display: "block",
  marginTop: 3,
  color: "#6b7280",
  fontSize: 13,
  fontWeight: 400,
};

const costBreakdown: React.CSSProperties = {
  marginTop: 18,
  padding: 14,
  borderRadius: 12,
  border: "1px solid #dbeafe",
  background: "#f8fafc",
};

const createdOn: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  flexWrap: "wrap",
  marginBottom: 18,
  padding: "10px 12px",
  borderRadius: 10,
  background: "#f8fafc",
  color: "#374151",
  fontSize: 14,
};

const createdOnLabel: React.CSSProperties = {
  color: "#6b7280",
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: 0.6,
  textTransform: "uppercase",
};

const costRow: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 16,
  padding: "6px 0",
  color: "#374151",
  fontSize: 14,
};

const costTotalRow: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 16,
  marginTop: 8,
  paddingTop: 12,
  borderTop: "1px solid #cbd5e1",
  color: "#111827",
  fontSize: 16,
  fontWeight: 800,
};

const saveButton: React.CSSProperties = {
  minHeight: 44,
  fontSize: 13,
  padding: "12px 14px",
  background: "#2563eb",
  color: "white",
  border: "none",
  borderRadius: 10,
  cursor: "pointer",
  fontWeight: 700,
};

const completeButton: React.CSSProperties = {
  minHeight: 44,
  fontSize: 13,
  padding: "12px 14px",
  background: "#16a34a",
  color: "white",
  border: "none",
  borderRadius: 10,
  cursor: "pointer",
  fontWeight: 700,
};

const reopenButton: React.CSSProperties = {
  minHeight: 44,
  fontSize: 13,
  padding: "12px 14px",
  background: "#f59e0b",
  color: "white",
  border: "none",
  borderRadius: 10,
  cursor: "pointer",
  fontWeight: 700,
};

const archiveButton: React.CSSProperties = {
  minHeight: 44,
  fontSize: 13,
  padding: "12px 14px",
  background: "white",
  color: "#64748b",
  border: "1px solid #e2e8f0",
  borderRadius: 10,
  cursor: "pointer",
  fontWeight: 700,
};

const labelButton: React.CSSProperties = {
  ...archiveButton,
  background: "#f8fafc",
  color: "#334155",
};
