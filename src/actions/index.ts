import { ActionError, defineAction } from "astro:actions";
import { z } from "astro/zod";
import { env } from "cloudflare:workers";
import { isDayOff } from "@/lib/dates";
import { joinNotes } from "@/lib/entryNotes";
import { LEAVE_TYPE_KEYS } from "@/lib/leaveTypes";

// z.iso.date odrzuca też daty spoza kalendarza, np. 2026-02-31.
const dateField = z.iso.date("Podaj prawidłową datę.");
const idField = z.number("Nieprawidłowy wpis.");
const limitField = (label: string, max: number) => {
  const message = `${label}: podaj liczbę od 0 do ${max}.`;
  return z.number(message).min(0, message).max(max, message);
};

export const server = {
  saveEntry: defineAction({
    accept: "form",
    input: z.object({
      id: z.string().optional(),
      date: dateField,
      type: z.enum(LEAVE_TYPE_KEYS, "Wybierz rodzaj wpisu."),
      okol_reason: z.string().optional(),
      l4_number: z.string().optional(),
      za_swieto_day: z.string().optional(),
      notes: z.string().optional(),
    }),
    handler: async (input) => {
      const details: Partial<Record<typeof input.type, string>> = {
        okolicznosciowy: input.okol_reason,
        l4: input.l4_number,
        za_swieto: input.za_swieto_day,
      };
      const notes = joinNotes(input.type, details[input.type] || "", input.notes || "");
      if (notes.length > 500) {
        throw new ActionError({ code: "BAD_REQUEST", message: "Notatka jest za długa" });
      }
      const id = Number.parseInt(input.id || "", 10);
      const isEdit = Number.isFinite(id);
      const current = isEdit
        ? await env.DB.prepare("SELECT date FROM leave_entries WHERE id = ?")
            .bind(id)
            .first<{ date: string }>()
        : null;
      if (isEdit && !current) {
        throw new ActionError({ code: "NOT_FOUND", message: "Ten wpis już nie istnieje" });
      }
      // Wpis, który już leży w dniu wolnym (np. Wigilia), można edytować bez zmiany daty.
      if (current?.date.substring(0, 10) !== input.date && isDayOff(input.date)) {
        throw new ActionError({
          code: "BAD_REQUEST",
          message: "Ten dzień jest wolny od pracy (weekend lub święto)",
        });
      }
      const noteValue = notes || null;

      try {
        if (isEdit) {
          await env.DB.prepare(
            "UPDATE leave_entries SET date = ?, type = ?, notes = ? WHERE id = ?",
          )
            .bind(input.date, input.type, noteValue, id)
            .run();
        } else {
          await env.DB.prepare("INSERT INTO leave_entries (date, type, notes) VALUES (?, ?, ?)")
            .bind(input.date, input.type, noteValue)
            .run();
        }
      } catch (err) {
        if (String(err).includes("UNIQUE constraint failed")) {
          throw new ActionError({ code: "CONFLICT", message: "Wpis dla tej daty już istnieje" });
        }
        console.error("saveEntry", err);
        throw new ActionError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Nie udało się zapisać wpisu. Spróbuj ponownie.",
        });
      }
    },
  }),

  deleteEntry: defineAction({
    accept: "form",
    input: z.object({ id: idField }),
    handler: async ({ id }) => {
      await env.DB.prepare("DELETE FROM leave_entries WHERE id = ?").bind(id).run();
    },
  }),

  saveOvertime: defineAction({
    accept: "form",
    input: z.object({
      date: dateField,
      type: z.enum(["earned", "taken"], "Wybierz: zarobione albo odebrane."),
      hours: z.number("Podaj liczbę godzin.").positive("Liczba godzin musi być większa od 0."),
      notes: z.string().optional(),
    }),
    handler: async (input) => {
      await env.DB.prepare(
        "INSERT INTO overtime_log (date, hours, type, notes) VALUES (?, ?, ?, ?)",
      )
        .bind(input.date, input.hours, input.type, input.notes?.trim() || null)
        .run();
    },
  }),

  deleteOvertime: defineAction({
    accept: "form",
    input: z.object({ id: idField }),
    handler: async ({ id }) => {
      await env.DB.prepare("DELETE FROM overtime_log WHERE id = ?").bind(id).run();
    },
  }),

  saveSettings: defineAction({
    accept: "form",
    input: z.object({
      year: z.number("Nieprawidłowy rok.").int("Nieprawidłowy rok."),
      vacation_limit: limitField("Limit urlopu", 100),
      ho_limit: limitField("Limit Home Office", 260),
      vacation_carried_over: limitField("Dni przeniesione", 50),
    }),
    handler: async (input) => {
      await env.DB.prepare(
        `INSERT INTO year_config (year, vacation_limit, ho_limit, vacation_carried_over)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(year) DO UPDATE SET
           vacation_limit = excluded.vacation_limit,
           ho_limit = excluded.ho_limit,
           vacation_carried_over = excluded.vacation_carried_over`,
      )
        .bind(
          input.year,
          Math.round(input.vacation_limit),
          Math.round(input.ho_limit),
          Math.round(input.vacation_carried_over),
        )
        .run();
      return { year: input.year };
    },
  }),
};
