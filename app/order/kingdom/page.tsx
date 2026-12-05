"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import KingdomPortalGate from "@/components/KingdomPortalGate";
import { vinError } from "@/lib/vehicle-vin";
import { FLEET_APPOINTMENT_TIMES as APPOINTMENT_TIMES, fleetOrderRequirementsError } from "@/lib/fleet-order-requirements";

type OrderForm = {
  customer: "" | "Kingdom Support Services" | "HPR";
  goodyear_order: boolean;
  service_method: "" | "installed" | "delivery" | "pickup" | "delivery_pickup";
  submitted_by: string;
  contact_name: string;
  contact_number: string;
  facility_id: string;
  facility_name: string;
  address: string;
  vehicle_year: string;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_color: string;
  license_plate: string;
  vin: string;
  requested_date: string;
  requested_time: string;
  request_earlier_service: boolean;
  job_number: string;
  mo_number: string;
  tire_position: string;
  qty: string;
  tire_size: string;
  tire_model: string;
  tire_product_number: string;
  notes: string;
};

type Facility = { id: number; name: string; address: string; contact_name: string | null; contact_number: string | null };

type ScheduledJob = {
  id: string | number;
  scheduled: string | null;
  vehicle_id: string | null;
  complete: boolean | null;
  archived?: boolean | null;
  service_type?: string | null;
};

type AppointmentTime = {
  value: string;
  label: string;
};

const NY_TIMEZONE = "America/New_York";
const APPOINTMENT_LENGTH_MINUTES = 90;
const TRAVEL_BUFFER_MINUTES = 30;
const ELIGIBLE_VEHICLES = ["stepvan", "sprinter"];

const initialForm: OrderForm = {
  customer: "",
  goodyear_order: false,
  service_method: "",
  submitted_by: "",
  contact_name: "",
  contact_number: "",
  facility_id: "",
  facility_name: "",
  address: "",
  vehicle_year: "",
  vehicle_make: "",
  vehicle_model: "",
  vehicle_color: "",
  license_plate: "",
  vin: "",
  requested_date: "",
  requested_time: "",
  request_earlier_service: false,
  job_number: "",
  mo_number: "",
  tire_position: "",
  qty: "",
  tire_size: "",
  tire_model: "",
  tire_product_number: "",
  notes: "",
};

function getTodayDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const getPart = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";

  return `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
}

function addDaysToDateKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);

  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function isWeekday(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday >= 1 && weekday <= 5;
}

function parseJobDate(value?: string | null) {
  if (!value) return null;
  const cleanValue = value.trim();
  if (!cleanValue) return null;

  const hasTimezone =
    cleanValue.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(cleanValue);

  const date = hasTimezone
    ? new Date(cleanValue)
    : new Date(cleanValue.replace(" ", "T"));

  return Number.isNaN(date.getTime()) ? null : date;
}

function getNYDateAndMinutes(value: string) {
  const date = parseJobDate(value);
  if (!date) return null;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const getPart = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";

  const hourValue = Number(getPart("hour"));
  const minuteValue = Number(getPart("minute"));

  return {
    dateKey: `${getPart("year")}-${getPart("month")}-${getPart("day")}`,
    minutes: (hourValue === 24 ? 0 : hourValue) * 60 + minuteValue,
  };
}

function timeValueToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function rangesOverlap(
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number
) {
  return firstStart < secondEnd && secondStart < firstEnd;
}

function isDeliveryService(value?: string | null) {
  return /delivery|pickup/i.test(String(value || ""));
}

export default function KingdomOrderPage() {
  const [form, setForm] = useState<OrderForm>(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availableTimes, setAvailableTimes] = useState<AppointmentTime[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [addingFacility, setAddingFacility] = useState(false);
  const [newFacilityName, setNewFacilityName] = useState("");
  const [newFacilityAddress, setNewFacilityAddress] = useState("");
  const [newFacilityContactName, setNewFacilityContactName] = useState("");
  const [newFacilityContactNumber, setNewFacilityContactNumber] = useState("");
  const [facilityMessage, setFacilityMessage] = useState("");

  const today = useMemo(() => getTodayDate(), []);

  useEffect(() => {
    fetch("/api/public/kingdom/facilities", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Facilities could not be loaded.");
        setFacilities(result);
      })
      .catch((error) => setFacilityMessage(error.message));
  }, []);

  useEffect(() => {
    const loadAvailability = async () => {
      if (!form.requested_date) {
        setAvailableTimes([]);
        setAvailabilityError("");
        return;
      }

      if (!isWeekday(form.requested_date)) {
        setAvailableTimes([]);
        setAvailabilityError("");
        setForm((current) => ({ ...current, requested_time: "" }));
        return;
      }

      if (isDeliveryService(form.service_method)) {
        setAvailabilityLoading(false);
        setAvailabilityError("");
        setAvailableTimes(APPOINTMENT_TIMES);
        return;
      }

      setAvailabilityLoading(true);
      setAvailabilityError("");

      const dayBefore = addDaysToDateKey(form.requested_date, -1);
      const dayAfter = addDaysToDateKey(form.requested_date, 2);

      const { data, error } = await supabase
        .from("jobs")
        .select("id, scheduled, vehicle_id, complete, archived, service_type")
        .in("vehicle_id", ELIGIBLE_VEHICLES)
        .eq("complete", false)
        .gte("scheduled", `${dayBefore}T00:00:00`)
        .lt("scheduled", `${dayAfter}T00:00:00`);

      setAvailabilityLoading(false);

      if (error) {
        setAvailableTimes([]);
        setAvailabilityError(
          `Available times could not be loaded. ${error.message}`
        );
        return;
      }

      const scheduledJobs = ((data || []) as ScheduledJob[]).filter(
        (job) =>
          !!job.scheduled &&
          !job.complete &&
          !job.archived &&
          !isDeliveryService(job.service_type) &&
          ELIGIBLE_VEHICLES.includes(job.vehicle_id || "")
      );

      const openTimes = APPOINTMENT_TIMES.filter((appointment) => {
        const slotStart = timeValueToMinutes(appointment.value);
        const slotEnd = slotStart + APPOINTMENT_LENGTH_MINUTES;
        const busyVehicles = new Set<string>();

        scheduledJobs.forEach((job) => {
          if (!job.scheduled || !job.vehicle_id) return;

          const jobTime = getNYDateAndMinutes(job.scheduled);
          if (!jobTime || jobTime.dateKey !== form.requested_date) return;

          const jobStart = jobTime.minutes;
          const jobEnd = jobStart + APPOINTMENT_LENGTH_MINUTES;

          if (rangesOverlap(slotStart, slotEnd, jobStart - TRAVEL_BUFFER_MINUTES, jobEnd + TRAVEL_BUFFER_MINUTES)) {
            busyVehicles.add(job.vehicle_id);
          }
        });

        return busyVehicles.size < ELIGIBLE_VEHICLES.length;
      });

      setAvailableTimes(openTimes);

      setForm((current) => {
        if (
          current.requested_time &&
          !openTimes.some((time) => time.value === current.requested_time)
        ) {
          return { ...current, requested_time: "" };
        }

        return current;
      });
    };

    loadAvailability();
  }, [form.requested_date, form.service_method]);

  const handleChange = (
    event: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => {
    const { name, value } = event.target;
    const nextValue = event.target instanceof HTMLInputElement && event.target.type === "checkbox"
      ? event.target.checked
      : value;

    setForm((current) => ({
      ...current,
      [name]: nextValue,
      ...(name === "requested_date" || name === "service_method" ? { requested_time: "" } : {}),
    }));

    setErrorMessage("");
  };

  const selectFacility = (facilityId: string) => {
    const facility = facilities.find((item) => String(item.id) === facilityId);
    setForm((current) => ({
      ...current,
      facility_id: facilityId,
      facility_name: facility?.name || "",
      address: facility?.address || "",
      contact_name: facility?.contact_name || "",
      contact_number: facility?.contact_number || "",
    }));
    setErrorMessage("");
  };

  const saveFacility = async () => {
    setFacilityMessage("");
    const response = await fetch("/api/public/kingdom/facilities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newFacilityName, address: newFacilityAddress, contact_name: newFacilityContactName, contact_number: newFacilityContactNumber }),
    });
    const result = await response.json();
    if (!response.ok) return setFacilityMessage(result.error || "Facility could not be saved.");
    setFacilities((current) => [...current, result].sort((a, b) => a.name.localeCompare(b.name)));
    setForm((current) => ({ ...current, facility_id: String(result.id), facility_name: result.name, address: result.address, contact_name: result.contact_name || "", contact_number: result.contact_number || "" }));
    setNewFacilityName("");
    setNewFacilityAddress("");
    setNewFacilityContactName("");
    setNewFacilityContactNumber("");
    setAddingFacility(false);
  };

  const saveFacilityContact = async () => {
    if (!form.facility_id) return;

    const contactName = form.contact_name.trim();
    const contactNumber = form.contact_number.trim();
    if (!contactName || !contactNumber) {
      setFacilityMessage("Enter both the contact person and phone number to save this facility contact.");
      return;
    }

    const savedFacility = facilities.find((item) => String(item.id) === form.facility_id);
    if (
      savedFacility?.contact_name === contactName &&
      savedFacility?.contact_number === contactNumber
    ) return;

    setFacilityMessage("Saving facility contact...");
    const response = await fetch("/api/public/kingdom/facilities", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: Number(form.facility_id),
        contact_name: contactName,
        contact_number: contactNumber,
      }),
    });
    const result = await response.json();

    if (!response.ok) {
      setFacilityMessage(result.error || "The facility contact could not be saved.");
      return;
    }

    setFacilities((current) => current.map((facility) =>
      facility.id === result.id ? result : facility
    ));
    setFacilityMessage(`Contact saved for ${result.name}.`);
  };

  const validateForm = () => {
    if (!form.customer) return "Please choose Kingdom Support Services or HPR.";
    if (!form.service_method) return "Please choose Installed, Delivery, or Pickup.";
    if (!form.submitted_by.trim()) return "Please enter who submitted this request.";
    if (!form.contact_name.trim()) return "Please enter the contact person.";
    if (!form.contact_number.trim()) return "Please enter a contact number.";
    if (!form.facility_id || !form.facility_name.trim()) return "Please choose a facility.";
    if (!form.address.trim()) return "Please enter the service address.";
    if (!form.vehicle_year.trim()) return "Please enter the vehicle year.";
    if (!form.vehicle_make.trim()) return "Please enter the vehicle make.";
    if (!form.vehicle_model.trim()) return "Please enter the vehicle model.";
    const vehicleError = vinError(form.vin, form.customer === "Kingdom Support Services");
    if (vehicleError) return vehicleError;
    if (!form.requested_date) return "Please select a requested service date.";
    if (!isWeekday(form.requested_date)) return "Online appointments are available Monday through Friday.";
    if (!form.requested_time) return "Please select an available service time.";
    const requirementsError = fleetOrderRequirementsError(form);
    if (requirementsError) return requirementsError;

    if (!availableTimes.some((time) => time.value === form.requested_time)) {
      return "That appointment time is no longer available. Please choose another time.";
    }

    if (!form.tire_position.trim()) return "Please enter the tire position.";
    if (!form.qty || Number(form.qty) < 1) return "Please enter the tire quantity.";
    if (!form.tire_size.trim()) return "Please enter the tire size.";

    return "";
  };

  const verifySelectedTimeIsStillAvailable = async () => {
    if (isDeliveryService(form.service_method)) {
      return { available: true, error: "" };
    }

    const dayBefore = addDaysToDateKey(form.requested_date, -1);
    const dayAfter = addDaysToDateKey(form.requested_date, 2);

    const { data, error } = await supabase
      .from("jobs")
      .select("id, scheduled, vehicle_id, complete, archived, service_type")
      .in("vehicle_id", ELIGIBLE_VEHICLES)
      .eq("complete", false)
      .gte("scheduled", `${dayBefore}T00:00:00`)
      .lt("scheduled", `${dayAfter}T00:00:00`);

    if (error) {
      return { available: false, error: error.message };
    }

    const selectedStart = timeValueToMinutes(form.requested_time);
    const selectedEnd = selectedStart + APPOINTMENT_LENGTH_MINUTES;
    const busyVehicles = new Set<string>();

    ((data || []) as ScheduledJob[]).forEach((job) => {
      if (
        !job.scheduled ||
        !job.vehicle_id ||
        job.complete ||
        job.archived ||
        isDeliveryService(job.service_type) ||
        !ELIGIBLE_VEHICLES.includes(job.vehicle_id)
      ) {
        return;
      }

      const jobTime = getNYDateAndMinutes(job.scheduled);
      if (!jobTime || jobTime.dateKey !== form.requested_date) return;

      const jobStart = jobTime.minutes;
      const jobEnd = jobStart + APPOINTMENT_LENGTH_MINUTES;

      if (rangesOverlap(selectedStart, selectedEnd, jobStart - TRAVEL_BUFFER_MINUTES, jobEnd + TRAVEL_BUFFER_MINUTES)) {
        busyVehicles.add(job.vehicle_id);
      }
    });

    return {
      available: busyVehicles.size < ELIGIBLE_VEHICLES.length,
      error: "",
    };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const validationError = validateForm();

    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setSubmitting(true);
    setErrorMessage("");

    const availabilityCheck = await verifySelectedTimeIsStillAvailable();

    if (!availabilityCheck.available) {
      setSubmitting(false);
      setForm((current) => ({ ...current, requested_time: "" }));
      setErrorMessage(
        availabilityCheck.error
          ? `We could not verify availability. ${availabilityCheck.error}`
          : "That appointment time was just filled. Please select another available time."
      );
      return;
    }

    const facilityResponse = await fetch("/api/public/kingdom/facilities", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: Number(form.facility_id), contact_name: form.contact_name, contact_number: form.contact_number }),
    });
    if (!facilityResponse.ok) {
      const result = await facilityResponse.json();
      setSubmitting(false);
      setErrorMessage(result.error || "The facility contact could not be saved.");
      return;
    }

    const orderResponse = await fetch("/api/public/kingdom/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
      customer: form.customer,
      goodyear_order: form.goodyear_order,
      service_method: form.service_method,
      submitted_by: form.submitted_by.trim(),
      contact_name: form.contact_name.trim(),
      contact_number: form.contact_number.trim(),
      facility_id: Number(form.facility_id),
      facility_name: form.facility_name.trim(),
      address: form.address.trim(),
      vehicle_year: form.vehicle_year.trim(),
      vehicle_make: form.vehicle_make.trim(),
      vehicle_model: form.vehicle_model.trim(),
      vehicle_color: form.vehicle_color.trim() || null,
      license_plate: form.license_plate.trim() || null,
      vin: form.vin.trim().toUpperCase() || null,
      requested_date: form.requested_date,
      requested_time: form.requested_time,
      job_number: form.job_number.trim(),
      mo_number: form.mo_number.trim(),
      tire_position: form.tire_position.trim(),
      qty: Number(form.qty),
      tire_size: form.tire_size.trim(),
      tire_model: form.tire_model.trim() || null,
      tire_product_number: form.tire_product_number.trim() || null,
      notes: [form.request_earlier_service ? "EARLIER SERVICE REQUESTED — contact customer if an earlier opening becomes available." : "", form.notes.trim()].filter(Boolean).join("\n\n") || null,
      }),
    });

    setSubmitting(false);

    if (!orderResponse.ok) {
      const result = await orderResponse.json().catch(() => ({}));
      setErrorMessage(`We could not submit the request. ${result.error || "Please try again."}`);
      return;
    }

    setSubmitted(true);
    setForm(initialForm);
    setAvailableTimes([]);
  };

  const startAnotherRequest = () => {
    setSubmitted(false);
    setErrorMessage("");
    setAvailabilityError("");
    setAvailableTimes([]);
    setForm(initialForm);
  };

  return (
    <KingdomPortalGate><main style={pageShell}>
      <header style={header}>
        <div style={headerInner}>
          <img src="/bolt-logo.png" alt="Bolt Tire" style={logo} />
          <div style={headerText}>
            <strong style={brandName}>Bolt Tire</strong>
            <span style={brandSubtitle}>Mobile Tire Service</span>
          </div>
        </div>
      </header>

      <div style={pageContent}>
        {submitted ? (
          <section style={successCard}>
            <div style={successIcon}>✓</div>
            <div style={eyebrow}>Watchtower</div>
            <h1 style={successTitle}>Request Received</h1>
            <p style={successText}>
              Your tire service request has been sent to Bolt Tire.
            </p>
            <p style={successText}>
              We will review the requested date, time, vehicle, and tire
              information before confirming the appointment.
            </p>
            <button
              type="button"
              onClick={startAnotherRequest}
              style={secondaryButton}
            >
              Submit Another Request
            </button>
          </section>
        ) : (
          <>
            <section style={heroCard}>
              <div style={eyebrow}>Customer Service Portal</div>
              <h1 style={title}>Watchtower</h1>
              <h2 style={portalTitle}>Request Tire Service</h2>
              <p style={subtitle}>
                Enter the service, vehicle, and tire information below. Bolt
                Tire will review your request and confirm the appointment.
              </p>

              <Link href="/kingdom-schedule" style={scheduleLinkButton}>
                View Scheduled Work
              </Link>
              <Link href="/kingdom-orders" style={{ ...scheduleLinkButton, marginLeft: 10 }}>
                Search All Orders
              </Link>
            </section>

            <form onSubmit={handleSubmit} style={formCard}>
              <section style={serviceChoiceSection}>
                <div style={sectionHeading}>Which organization is this request for?</div>
                <select name="customer" value={form.customer} onChange={handleChange} style={{ ...input, fontSize: 18, fontWeight: 800 }} required>
                  <option value="">Select an organization</option>
                  <option value="Kingdom Support Services">Kingdom Support Services</option>
                  <option value="HPR">HPR</option>
                </select>
              </section>

              <section style={serviceChoiceSection}>
                <div style={sectionHeading}>How should this order be handled?</div>
                <div style={serviceChoiceGrid}>
                  <label style={{ ...serviceChoice, ...(form.service_method === "installed" ? serviceChoiceSelected : {}) }}>
                    <input type="radio" name="service_method" value="installed" checked={form.service_method === "installed"} onChange={handleChange} style={choiceInput} />
                    <span><strong style={choiceTitle}>Installed</strong><small style={choiceHelp}>Bolt Tire installs the tires at the scheduled appointment.</small></span>
                  </label>
                  <label style={{ ...serviceChoice, ...(form.service_method === "delivery" ? serviceChoiceSelected : {}) }}>
                    <input type="radio" name="service_method" value="delivery" checked={form.service_method === "delivery"} onChange={handleChange} style={choiceInput} />
                    <span><strong style={choiceTitle}>Delivery</strong><small style={choiceHelp}>Bolt Tire delivers the tires without installation.</small></span>
                  </label>
                  <label style={{ ...serviceChoice, ...(form.service_method === "pickup" ? serviceChoiceSelected : {}) }}>
                    <input type="radio" name="service_method" value="pickup" checked={form.service_method === "pickup"} onChange={handleChange} style={choiceInput} />
                    <span><strong style={choiceTitle}>Pickup</strong><small style={choiceHelp}>The tires will be prepared for pickup without installation.</small></span>
                  </label>
                </div>
              </section>

              <label style={{ ...goodyearChoice, ...(form.goodyear_order ? goodyearChoiceSelected : {}) }}>
                <input type="checkbox" name="goodyear_order" checked={form.goodyear_order} onChange={handleChange} style={choiceInput} />
                <span><strong style={choiceTitle}>Goodyear order?</strong><small style={choiceHelp}>Check this box when the request is for Goodyear tires.</small></span>
              </label>

              <section style={formSection}>
                <div style={sectionHeading}>Contact Information</div>

                <FieldLabel text="Facility" required />
                <select value={form.facility_id} onChange={(event) => selectFacility(event.target.value)} style={input}>
                  <option value="">Choose a facility first</option>
                  {facilities.map((facility) => <option key={facility.id} value={facility.id}>{facility.name}</option>)}
                </select>
                <button type="button" onClick={() => setAddingFacility((value) => !value)} style={addFacilityButton}>
                  {addingFacility ? "Cancel adding facility" : "+ Add a facility"}
                </button>
                {addingFacility ? <div style={addFacilityBox}>
                  <FieldLabel text="Facility Name" required />
                  <input value={newFacilityName} onChange={(event) => setNewFacilityName(event.target.value)} style={input} placeholder="Facility name" />
                  <FieldLabel text="Facility Address" required />
                  <input value={newFacilityAddress} onChange={(event) => setNewFacilityAddress(event.target.value)} style={input} placeholder="Street, city, state, and ZIP" />
                  <FieldLabel text="Contact Person" required />
                  <input value={newFacilityContactName} onChange={(event) => setNewFacilityContactName(event.target.value)} style={input} placeholder="On-site contact person" />
                  <FieldLabel text="Contact Number" required />
                  <input type="tel" value={newFacilityContactNumber} onChange={(event) => setNewFacilityContactNumber(event.target.value)} style={input} placeholder="Phone number" />
                  <button type="button" onClick={saveFacility} disabled={!newFacilityName.trim() || !newFacilityAddress.trim() || !newFacilityContactName.trim() || !newFacilityContactNumber.trim()} style={saveFacilityButton}>Save Facility</button>
                </div> : null}
                {facilityMessage ? <div style={errorBox}>{facilityMessage}</div> : null}

                <FieldLabel text="Address" required />
                <input
                  type="text"
                  name="address"
                  value={form.address}
                  onChange={handleChange}
                  style={input}
                  placeholder="Select a facility to fill its address"
                  autoComplete="street-address"
                  readOnly={Boolean(form.facility_id)}
                />

                <FieldLabel text="Submitted By" required />
                <input
                  type="text"
                  name="submitted_by"
                  value={form.submitted_by}
                  onChange={handleChange}
                  style={input}
                  placeholder="Name of person submitting request"
                  autoComplete="name"
                />

                <FieldLabel text="Contact Person" required />
                <input
                  type="text"
                  name="contact_name"
                  value={form.contact_name}
                  onChange={handleChange}
                  onBlur={saveFacilityContact}
                  style={input}
                  placeholder="On-site contact person"
                  autoComplete="name"
                />

                <FieldLabel text="Contact Number" required />
                <input
                  type="tel"
                  name="contact_number"
                  value={form.contact_number}
                  onChange={handleChange}
                  onBlur={saveFacilityContact}
                  style={input}
                  placeholder="Phone number"
                  inputMode="tel"
                  autoComplete="tel"
                />
                {form.facility_id ? <small style={autoSaveHelp}>Contact changes save automatically for this facility.</small> : null}

              </section>

              <section style={formSection}>
                <div style={sectionHeading}>Vehicle Information</div>

                <div style={threeColumnGrid}>
                  <div>
                    <FieldLabel text="Year" required />
                    <input
                      type="text"
                      name="vehicle_year"
                      value={form.vehicle_year}
                      onChange={handleChange}
                      style={input}
                      placeholder="2022"
                      inputMode="numeric"
                      maxLength={4}
                    />
                  </div>

                  <div>
                    <FieldLabel text="Make" required />
                    <input
                      type="text"
                      name="vehicle_make"
                      value={form.vehicle_make}
                      onChange={handleChange}
                      style={input}
                      placeholder="Ford"
                    />
                  </div>

                  <div>
                    <FieldLabel text="Model" required />
                    <input
                      type="text"
                      name="vehicle_model"
                      value={form.vehicle_model}
                      onChange={handleChange}
                      style={input}
                      placeholder="Transit"
                    />
                  </div>
                </div>

                <div style={twoColumnGrid}>
                  <div>
                    <FieldLabel text="Color" />
                    <input
                      type="text"
                      name="vehicle_color"
                      value={form.vehicle_color}
                      onChange={handleChange}
                      style={input}
                      placeholder="White"
                    />
                  </div>

                  <div>
                    <FieldLabel text="License Plate" />
                    <input
                      type="text"
                      name="license_plate"
                      value={form.license_plate}
                      onChange={handleChange}
                      style={input}
                      placeholder="Plate number"
                      autoCapitalize="characters"
                    />
                  </div>
                </div>
                <div>
                  <FieldLabel text="VIN" required={form.customer === "Kingdom Support Services"} />
                  <input type="text" name="vin" value={form.vin} onChange={handleChange}
                    required={form.customer === "Kingdom Support Services"}
                    style={input} placeholder={form.customer === "Kingdom Support Services" ? "Vehicle identification number" : "Vehicle identification number (optional)"}
                    maxLength={50} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
                </div>
              </section>

              <section style={formSection}>
                <div style={sectionHeading}>Requested Appointment</div>
                <p style={sectionHelp}>
                  Choose a preferred date. Only appointment times that are
                  currently available will appear. No appointment starts between
                  12:00 PM and 1:00 PM (Eastern time).
                </p>

                <FieldLabel text="Requested Date" required />
                <input
                  type="date"
                  name="requested_date"
                  value={form.requested_date}
                  onChange={handleChange}
                  min={today}
                  style={input}
                />

                <FieldLabel text="Requested Time" required />
                <select
                  name="requested_time"
                  value={form.requested_time}
                  onChange={handleChange}
                  style={input}
                  disabled={
                    !form.requested_date ||
                    availabilityLoading ||
                    availableTimes.length === 0
                  }
                >
                  <option value="">
                    {!form.requested_date
                      ? "Select a date first"
                      : availabilityLoading
                        ? "Checking available times..."
                        : availableTimes.length === 0
                          ? "No times available"
                          : "Choose an available time"}
                  </option>

                  {availableTimes.map((time) => (
                    <option key={time.value} value={time.value}>
                      {time.label}
                    </option>
                  ))}
                </select>

                <label style={earlierServiceOption}>
                  <input
                    type="checkbox"
                    name="request_earlier_service"
                    checked={form.request_earlier_service}
                    onChange={handleChange}
                  />
                  <span>
                    <strong>Request earlier service</strong>
                    <small>If an earlier opening becomes available, Bolt Tire may contact you to move this appointment.</small>
                  </span>
                </label>

                {availabilityLoading && (
                  <div style={availabilityMessage}>
                    Checking the Bolt Tire schedule...
                  </div>
                )}

                {!availabilityLoading &&
                  form.requested_date &&
                  availableTimes.length === 0 &&
                  !availabilityError && (
                    <div style={noAvailabilityBox}>
                      No appointment times are currently available on this
                      date. Please choose another date.
                    </div>
                  )}

                {availabilityError && (
                  <div style={errorBox}>{availabilityError}</div>
                )}
              </section>

              <section style={formSection}>
                <div style={sectionHeading}>Work Order Information</div>

                <FieldLabel text="Job / PO Number" required />
                <input
                  type="text"
                  name="job_number"
                  required
                  value={form.job_number}
                  onChange={handleChange}
                  style={input}
                  placeholder="Job or work-order number"
                />

                <FieldLabel text="MO Number / Description" required />
                <input
                  type="text"
                  name="mo_number"
                  required
                  value={form.mo_number}
                  onChange={handleChange}
                  style={input}
                  placeholder="MO number or description"
                />
              </section>

              <section style={formSection}>
                <div style={sectionHeading}>Tire Information</div>

                <FieldLabel text="Tire Position" required />
                <input
                  type="text"
                  name="tire_position"
                  value={form.tire_position}
                  onChange={handleChange}
                  style={input}
                  placeholder="Example: Left front, rear axle, all positions"
                />

                <FieldLabel text="Quantity" required />
                <input
                  type="number"
                  name="qty"
                  value={form.qty}
                  onChange={handleChange}
                  style={input}
                  placeholder="Quantity"
                  inputMode="numeric"
                  min={1}
                  max={100}
                />

                <FieldLabel text="Tire Size" required />
                <input
                  type="text"
                  name="tire_size"
                  value={form.tire_size}
                  onChange={handleChange}
                  style={input}
                  placeholder="Example: 205/55R16 (size only)"
                  autoCapitalize="characters"
                />

                <FieldLabel text="Tire model" />
                <input type="text" name="tire_model" value={form.tire_model} onChange={handleChange} style={input} placeholder="Example: Assurance All-Season" maxLength={1000} />

                <FieldLabel text="Part number" />
                <input
                  type="text"
                  name="tire_product_number"
                  value={form.tire_product_number}
                  onChange={handleChange}
                  style={input}
                  placeholder="Example: 407781374 (part number only)"
                />
              </section>

              <section style={formSection}>
                <div style={sectionHeading}>Additional Information</div>

                <FieldLabel text="Notes" />
                <textarea
                  name="notes"
                  value={form.notes}
                  onChange={handleChange}
                  style={textarea}
                  placeholder="Special instructions or other details"
                />
              </section>

              {errorMessage && <div style={errorBox}>{errorMessage}</div>}

              <button
                type="submit"
                disabled={
                  submitting ||
                  availabilityLoading ||
                  !form.requested_time
                }
                style={{
                  ...submitButton,
                  ...(submitting ||
                  availabilityLoading ||
                  !form.requested_time
                    ? disabledButton
                    : {}),
                }}
              >
                {submitting
                  ? "Submitting Request..."
                  : "Submit Service Request"}
              </button>

              <p style={footerNote}>
                Submitting this form sends a service request. Your appointment
                is not confirmed until Bolt Tire approves it.
              </p>
            </form>
          </>
        )}
      </div>
    </main></KingdomPortalGate>
  );
}

function FieldLabel({
  text,
  required: isRequired = false,
}: {
  text: string;
  required?: boolean;
}) {
  return (
    <label style={label}>
      {text}
      {isRequired && <span style={required}> *</span>}
    </label>
  );
}

const pageShell: React.CSSProperties = {
  minHeight: "100vh",
  background: "#f8fafc",
  color: "#111827",
};

const header: React.CSSProperties = {
  background: "#ffffff",
  borderBottom: "1px solid #e5e7eb",
};

const headerInner: React.CSSProperties = {
  width: "100%",
  maxWidth: 820,
  margin: "0 auto",
  padding: "12px 18px",
  boxSizing: "border-box",
  display: "flex",
  alignItems: "center",
  gap: 12,
};

const logo: React.CSSProperties = {
  height: 44,
  width: "auto",
  objectFit: "contain",
};

const headerText: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  lineHeight: 1.2,
};

const brandName: React.CSSProperties = {
  fontSize: 17,
  color: "#111827",
};

const brandSubtitle: React.CSSProperties = {
  marginTop: 2,
  fontSize: 12,
  color: "#6b7280",
};

const pageContent: React.CSSProperties = {
  width: "100%",
  maxWidth: 820,
  margin: "0 auto",
  padding: "22px 16px 48px",
  boxSizing: "border-box",
};

const heroCard: React.CSSProperties = {
  padding: "22px 20px",
  marginBottom: 16,
  borderRadius: 18,
  border: "1px solid #e5e7eb",
  background: "#ffffff",
  boxShadow: "0 3px 12px rgba(15, 23, 42, 0.06)",
};

const eyebrow: React.CSSProperties = {
  marginBottom: 7,
  fontSize: 12,
  fontWeight: 800,
  letterSpacing: 0.6,
  textTransform: "uppercase",
  color: "#2563eb",
};

const title: React.CSSProperties = {
  margin: 0,
  fontSize: 30,
  lineHeight: 1.15,
  color: "#111827",
};

const portalTitle: React.CSSProperties = {
  margin: "8px 0 0",
  fontSize: 20,
  color: "#374151",
};

const subtitle: React.CSSProperties = {
  maxWidth: 650,
  margin: "12px 0 0",
  fontSize: 15,
  lineHeight: 1.6,
  color: "#4b5563",
};

const scheduleLinkButton: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  marginTop: 16,
  padding: "11px 15px",
  borderRadius: 10,
  border: "1px solid #2563eb",
  background: "#eff6ff",
  color: "#1d4ed8",
  textDecoration: "none",
  fontSize: 14,
  fontWeight: 800,
};

const formCard: React.CSSProperties = {
  padding: "4px 20px 22px",
  borderRadius: 18,
  border: "1px solid #e5e7eb",
  background: "#ffffff",
  boxShadow: "0 3px 12px rgba(15, 23, 42, 0.06)",
};

const goodyearChoice: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 12,
  margin: "20px 0 0",
  padding: 16,
  borderRadius: 12,
  border: "1px solid #cbd5e1",
  background: "#f8fafc",
  cursor: "pointer",
};

const goodyearChoiceSelected: React.CSSProperties = {
  borderColor: "#2563eb",
  background: "#eff6ff",
  boxShadow: "0 0 0 1px #2563eb",
};

const serviceChoiceSection: React.CSSProperties = {
  padding: "20px 0",
  borderBottom: "1px solid #e5e7eb",
};

const serviceChoiceGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
  gap: 12,
  marginTop: 12,
};

const serviceChoice: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 12,
  padding: 16,
  borderRadius: 12,
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  cursor: "pointer",
};

const serviceChoiceSelected: React.CSSProperties = {
  borderColor: "#2563eb",
  background: "#eff6ff",
  boxShadow: "0 0 0 1px #2563eb",
};

const choiceInput: React.CSSProperties = {
  width: 20,
  height: 20,
  margin: 0,
  accentColor: "#2563eb",
  flexShrink: 0,
};

const choiceTitle: React.CSSProperties = {
  display: "block",
  color: "#111827",
  fontSize: 15,
};

const choiceHelp: React.CSSProperties = {
  display: "block",
  marginTop: 4,
  color: "#64748b",
  fontSize: 12,
  lineHeight: 1.45,
};

const formSection: React.CSSProperties = {
  padding: "20px 0",
  borderBottom: "1px solid #e5e7eb",
};

const sectionHeading: React.CSSProperties = {
  marginBottom: 7,
  fontSize: 16,
  fontWeight: 800,
  color: "#111827",
};

const sectionHelp: React.CSSProperties = {
  margin: "0 0 14px",
  fontSize: 13,
  lineHeight: 1.5,
  color: "#6b7280",
};

const autoSaveHelp: React.CSSProperties = {
  display: "block",
  marginTop: 8,
  color: "#64748b",
  fontSize: 12,
  lineHeight: 1.4,
};

const label: React.CSSProperties = {
  display: "block",
  marginTop: 14,
  marginBottom: 6,
  fontSize: 13,
  fontWeight: 700,
  color: "#374151",
};

const required: React.CSSProperties = {
  color: "#dc2626",
};

const input: React.CSSProperties = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  padding: "12px 13px",
  borderRadius: 10,
  border: "1px solid #d1d5db",
  background: "#ffffff",
  color: "#111827",
  fontSize: 16,
  outline: "none",
};

const textarea: React.CSSProperties = {
  ...input,
  minHeight: 120,
  resize: "vertical",
  fontFamily: "inherit",
};

const twoColumnGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: 12,
};

const threeColumnGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
  gap: 12,
};

const earlierServiceOption: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 10,
  marginTop: 14,
  padding: 13,
  border: "1px solid #bfdbfe",
  borderRadius: 10,
  background: "#eff6ff",
  color: "#1e3a8a",
  cursor: "pointer",
};

const availabilityMessage: React.CSSProperties = {
  marginTop: 9,
  color: "#2563eb",
  fontSize: 13,
  fontWeight: 600,
};

const noAvailabilityBox: React.CSSProperties = {
  marginTop: 10,
  padding: 12,
  borderRadius: 10,
  border: "1px solid #fde68a",
  background: "#fffbeb",
  color: "#92400e",
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.5,
};

const errorBox: React.CSSProperties = {
  marginTop: 20,
  padding: 13,
  borderRadius: 10,
  border: "1px solid #fecaca",
  background: "#fef2f2",
  color: "#991b1b",
  fontSize: 14,
  fontWeight: 600,
};

const addFacilityButton: React.CSSProperties = {
  marginTop: 10,
  padding: 0,
  border: 0,
  background: "transparent",
  color: "#2563eb",
  cursor: "pointer",
  fontSize: 14,
  fontWeight: 800,
};

const addFacilityBox: React.CSSProperties = {
  marginTop: 12,
  padding: 14,
  border: "1px solid #bfdbfe",
  borderRadius: 12,
  background: "#eff6ff",
};

const saveFacilityButton: React.CSSProperties = {
  marginTop: 12,
  padding: "10px 14px",
  border: 0,
  borderRadius: 9,
  background: "#2563eb",
  color: "#fff",
  cursor: "pointer",
  fontWeight: 800,
};

const submitButton: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginTop: 22,
  padding: "14px 16px",
  border: "none",
  borderRadius: 11,
  background: "#2563eb",
  color: "#ffffff",
  cursor: "pointer",
  fontSize: 16,
  fontWeight: 800,
  boxShadow: "0 4px 10px rgba(37, 99, 235, 0.22)",
};

const disabledButton: React.CSSProperties = {
  opacity: 0.65,
  cursor: "not-allowed",
};

const footerNote: React.CSSProperties = {
  margin: "13px 0 0",
  textAlign: "center",
  fontSize: 12,
  lineHeight: 1.5,
  color: "#6b7280",
};

const successCard: React.CSSProperties = {
  padding: "42px 24px",
  borderRadius: 18,
  border: "1px solid #bbf7d0",
  background: "#ffffff",
  textAlign: "center",
  boxShadow: "0 3px 12px rgba(15, 23, 42, 0.06)",
};

const successIcon: React.CSSProperties = {
  width: 64,
  height: 64,
  margin: "0 auto 18px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#16a34a",
  color: "#ffffff",
  fontSize: 34,
  fontWeight: 900,
};

const successTitle: React.CSSProperties = {
  margin: "4px 0 14px",
  fontSize: 30,
  color: "#111827",
};

const successText: React.CSSProperties = {
  maxWidth: 540,
  margin: "8px auto",
  fontSize: 15,
  lineHeight: 1.6,
  color: "#4b5563",
};

const secondaryButton: React.CSSProperties = {
  marginTop: 22,
  padding: "12px 16px",
  borderRadius: 10,
  border: "1px solid #2563eb",
  background: "#ffffff",
  color: "#2563eb",
  cursor: "pointer",
  fontSize: 15,
  fontWeight: 800,
};
