import type { LeaveType } from "./leaveTypes";

export const OKOL_REASONS = [
  "Ślub własny (2 dni)",
  "Ślub dziecka (1 dzień)",
  "Urodzenie dziecka (2 dni)",
  "Zgon i pogrzeb małżonka/dziecka/rodzica (2 dni)",
  "Zgon i pogrzeb brata/siostry/teścia (1 dzień)",
  "Zgon i pogrzeb babci/dziadka (1 dzień)",
  "Inne",
];

/**
 * Dodatkowe pole (powód, numer ZUS, święto) nie ma własnej kolumny — siedzi na początku
 * notatki: „ZUS: 123 | reszta”. Te dwie funkcje są swoimi odwrotnościami.
 */
const SEPARATOR = " | ";
const PREFIXES: Partial<Record<LeaveType, string>> = { l4: "ZUS: ", za_swieto: "Za: " };

export function joinNotes(type: LeaveType, detail: string, notes: string): string {
  // Separator w samym polu rozjechałby późniejszy podział.
  const value = detail.trim().replace(/\s*\|\s*/g, " / ");
  const rest = notes.trim();
  if (!value || (type !== "okolicznosciowy" && !PREFIXES[type])) return rest;
  return (PREFIXES[type] ?? "") + value + (rest ? SEPARATOR + rest : "");
}

export function splitNotes(type: LeaveType, notes: string): { detail: string; notes: string } {
  const cut = notes.indexOf(SEPARATOR);
  const head = cut === -1 ? notes : notes.slice(0, cut);
  const rest = cut === -1 ? "" : notes.slice(cut + SEPARATOR.length);

  if (type === "okolicznosciowy" && OKOL_REASONS.includes(head)) {
    return { detail: head, notes: rest };
  }
  const prefix = PREFIXES[type];
  if (prefix && head.startsWith(prefix)) {
    return { detail: head.slice(prefix.length), notes: rest };
  }
  return { detail: "", notes };
}
