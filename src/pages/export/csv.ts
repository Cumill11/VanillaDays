import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getHistoryEntries, getHistoryOvertime } from "@/lib/db";
import { fmtHours, parseOptionalMonth, parseYear } from "@/lib/dates";
import { getLeaveTypeMeta } from "@/lib/leaveTypes";

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export const GET: APIRoute = async ({ url }) => {
  const year = parseYear(url.searchParams.get("year"));
  const typeFilter = url.searchParams.get("type") || "";
  const month = parseOptionalMonth(url.searchParams.get("month"));
  // Filtr typu dotyczy nieobecności, więc przefiltrowany plik nie zawiera nadgodzin.
  const [entries, overtime] = await Promise.all([
    getHistoryEntries(env.DB, year, typeFilter, month),
    typeFilter ? [] : getHistoryOvertime(env.DB, year, month),
  ]);
  const rows = [
    ...entries.map((entry) => ({
      date: entry.date.substring(0, 10),
      type: getLeaveTypeMeta(entry.type).fullLabel,
      hours: "",
      notes: entry.notes || "",
    })),
    ...overtime.map((entry) => ({
      date: entry.date.substring(0, 10),
      type: entry.type === "taken" ? "Nadgodziny odebrane" : "Nadgodziny zarobione",
      hours: fmtHours(entry.type === "taken" ? -entry.hours : entry.hours).replace(".", ","),
      notes: entry.notes || "",
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  // Polski Excel oczekuje średnika, a bez BOM (\uFEFF) psuje polskie znaki.
  const lines = [
    ["Data", "Typ", "Godziny", "Notatka"],
    ...rows.map((row) => [row.date, row.type, row.hours, row.notes]),
  ].map((cells) => cells.map(csvCell).join(";"));

  return new Response("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename=urlopy_${year}${month ? `_${String(month).padStart(2, "0")}` : ""}.csv`,
    },
  });
};
