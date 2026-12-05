// Optional unless requested by the entry point. Older vehicles/equipment can
// have shorter identifiers than modern VINs; requiring a value does not change that.
export function vinError(value: unknown, required = false): string | null {
  if (required && (value == null || (typeof value === "string" && !value.trim()))) return "Please enter the VIN for this Kingdom order.";
  return value != null && (typeof value !== "string" || value.trim().length > 50)
    ? "Enter a VIN of no more than 50 characters." : null;
}

export function normalizeVin(value?: string | null): string | null {
  return value?.trim().toUpperCase() || null;
}
