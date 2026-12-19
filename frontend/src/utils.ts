export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const r = await fetch(`/api${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!r.ok) {
    let message = `Request failed (${r.status})`;
    try {
      const data = await r.json();
      message =
        typeof data.detail === "string"
          ? data.detail
          : Array.isArray(data.detail)
            ? data.detail.map((v: { msg: string }) => v.msg).join("; ")
            : message;
    } catch {
      /* Preserve HTTP status when the response has no JSON body. */
    }
    throw new Error(message);
  }
  if (r.status === 204) return undefined as T;
  return r.json();
}
export const present = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
export const fmt = (v: unknown, digits = 0) =>
  present(v)
    ? v.toLocaleString("en-GB", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      })
    : "—";
export const distance = (v: unknown, imperial = false) =>
  present(v) ? fmt(v / (imperial ? 1609.344 : 1000), 1) : "—";
export function pace(v: unknown, imperial = false) {
  if (!present(v) || v <= 0) return "—";
  const seconds = Math.round(v * (imperial ? 1.609344 : 1));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
export function duration(v: unknown) {
  if (!present(v)) return "—";
  const minutes = Math.round(v / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
    : `${minutes}m`;
}
export function dateLabel(v: string, full = false) {
  return new Date(v.slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: full ? "long" : "short",
    ...(full ? { year: "numeric" } : {}),
  });
}
export function label(v: string) {
  return v
    .replace(/^get_/, "")
    .replace(/_/g, " ")
    .replace(/\bhrv\b/gi, "HRV")
    .replace(/\bvo2\b/gi, "VO₂")
    .replace(/\bbpm\b/gi, "bpm");
}
export function average(values: (number | undefined)[]) {
  const valid = values.filter(present);
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

export function clockDuration(v: unknown) {
  if (!present(v)) return "—";
  const seconds = Math.round(v);
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`
    : `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[\t\r\n]/.test(text) || /^[\s]*[=+@-]/.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

export function downloadCsv(filename: string, rows: unknown[][]) {
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
