import type { LeaveEntry, LeaveType, OvertimeEntry, YearConfig, YearLimits } from "./types";
import {
  fmtDays,
  fmtDaysLeft,
  getSaturdayHolidays,
  isoDate,
  MONTH_SHORT,
  nowInPoland,
} from "./dates";

const DEFAULT_LIMITS: YearLimits = {
  vacation_limit: 26,
  ho_limit: 24,
  vacation_carried_over: 0,
};
const MAX_CARRIED_OVER = 50;

/**
 * Limity roku. Rok bez zapisanych ustawień dziedziczy je z ostatniego zapisanego, a urlop
 * przeniesiony liczy na bieżąco z niewykorzystanych dni — dopóki ktoś nie zapisze ustawień.
 */
export async function getYearLimits(db: D1Database, year: number): Promise<YearLimits> {
  const base = await db
    .prepare("SELECT * FROM year_config WHERE year <= ? ORDER BY year DESC LIMIT 1")
    .bind(year)
    .first<YearConfig>();
  if (!base) return DEFAULT_LIMITS;
  if (base.year === year) return base;

  const rows = await db
    .prepare(
      `SELECT CAST(substr(date, 1, 4) AS INTEGER) AS year, COUNT(*) AS days
       FROM leave_entries
       WHERE type = 'vacation' AND date >= ? AND date < ?
       GROUP BY 1`,
    )
    .bind(`${base.year}-01-01`, `${year}-01-01`)
    .all<{ year: number; days: number }>();
  const used = new Map((rows.results || []).map((row) => [Number(row.year), Number(row.days)]));

  let carried = Number(base.vacation_carried_over);
  for (let y = base.year; y < year; y++) {
    const left = Number(base.vacation_limit) + carried - (used.get(y) ?? 0);
    carried = Math.min(MAX_CARRIED_OVER, Math.max(0, left));
  }
  return {
    vacation_limit: base.vacation_limit,
    ho_limit: base.ho_limit,
    vacation_carried_over: carried,
  };
}

export async function getBalance(db: D1Database, year: number) {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;

  const [cfg, leaveRows, otRows] = await Promise.all([
    getYearLimits(db, year),
    db
      .prepare(
        "SELECT type, COUNT(*) AS days FROM leave_entries WHERE date >= ? AND date <= ? GROUP BY type",
      )
      .bind(start, end)
      .all<{ type: string; days: number }>(),
    // Nadgodziny przechodzą z roku na rok, więc saldo liczy się od początku ewidencji.
    db
      .prepare("SELECT type, SUM(hours) AS hours FROM overtime_log WHERE date <= ? GROUP BY type")
      .bind(end)
      .all<{ type: string; hours: number }>(),
  ]);

  const counts: Record<string, number> = {};
  for (const row of leaveRows.results || []) counts[row.type] = Number(row.days);
  const overtime: Record<string, number> = {};
  for (const row of otRows.results || []) overtime[row.type] = Number(row.hours);

  const vacUsed = counts.vacation || 0;
  const hoUsed = counts.home_office || 0;
  const zaUsed = counts.za_swieto || 0;
  const saturdayHolidays = getSaturdayHolidays(year);

  const vacTotal =
    Math.round((Number(cfg.vacation_limit) + Number(cfg.vacation_carried_over)) * 100) / 100;
  const hoLimit = Number(cfg.ho_limit);

  return {
    vacation: {
      carried_over: Number(cfg.vacation_carried_over),
      total: vacTotal,
      used: vacUsed,
      remaining: Math.round((vacTotal - vacUsed) * 100) / 100,
      pct: vacTotal ? Math.min(100, Math.round((vacUsed / vacTotal) * 100)) : 0,
    },
    home_office: {
      limit: hoLimit,
      used: hoUsed,
      remaining: hoLimit - hoUsed,
      pct: hoLimit ? Math.min(100, Math.round((hoUsed / hoLimit) * 100)) : 0,
    },
    okolicznosciowy: { used: counts.okolicznosciowy || 0 },
    bezplatny: { used: counts.bezplatny || 0 },
    l4: { used: counts.l4 || 0 },
    za_swieto: {
      holidays: saturdayHolidays,
      used: zaUsed,
      remaining: Math.max(0, saturdayHolidays.length - zaUsed),
      pct: saturdayHolidays.length
        ? Math.min(100, Math.round((zaUsed / saturdayHolidays.length) * 100))
        : 0,
    },
    overtime_balance: (overtime.earned || 0) - (overtime.taken || 0),
  };
}

export async function getStats(db: D1Database, year: number) {
  const rows = await db
    .prepare(
      `SELECT CAST(strftime('%m', date) AS INTEGER) AS month, type, COUNT(*) AS days
       FROM leave_entries
       WHERE date >= ? AND date <= ?
       GROUP BY month, type
       ORDER BY month`,
    )
    .bind(`${year}-01-01`, `${year}-12-31`)
    .all<{ month: number; type: LeaveType; days: number }>();

  const monthly = MONTH_SHORT.map((label) => ({
    label,
    vacation: 0,
    home_office: 0,
  }));
  for (const row of rows.results || []) {
    if (row.type === "vacation" || row.type === "home_office") {
      monthly[Number(row.month) - 1][row.type] = Number(row.days);
    }
  }
  return monthly;
}

export async function getRecentEntries(db: D1Database, year: number): Promise<LeaveEntry[]> {
  const rows = await db
    .prepare(
      "SELECT * FROM leave_entries WHERE date >= ? AND date <= ? ORDER BY date DESC LIMIT 10",
    )
    .bind(`${year}-01-01`, `${year}-12-31`)
    .all<LeaveEntry>();
  return rows.results || [];
}

export async function getEntriesBetween(
  db: D1Database,
  start: string,
  end: string,
): Promise<LeaveEntry[]> {
  const rows = await db
    .prepare("SELECT * FROM leave_entries WHERE date >= ? AND date <= ? ORDER BY date")
    .bind(start, end)
    .all<LeaveEntry>();
  return rows.results || [];
}

export async function getOvertimeBetween(
  db: D1Database,
  start: string,
  end: string,
): Promise<OvertimeEntry[]> {
  const rows = await db
    .prepare("SELECT * FROM overtime_log WHERE date >= ? AND date <= ? ORDER BY date")
    .bind(start, end)
    .all<OvertimeEntry>();
  return rows.results || [];
}

export async function getHistoryEntries(
  db: D1Database,
  year: number,
  typeFilter: string,
  month: number | null,
): Promise<LeaveEntry[]> {
  const start = month ? `${year}-${String(month).padStart(2, "0")}-01` : `${year}-01-01`;
  const end = month ? isoDate(new Date(year, month, 0)) : `${year}-12-31`;
  const params: (string | number)[] = [start, end];
  let sql = "SELECT * FROM leave_entries WHERE date >= ? AND date <= ?";
  if (typeFilter) {
    sql += " AND type = ?";
    params.push(typeFilter);
  }
  sql += " ORDER BY date DESC";
  const rows = await db
    .prepare(sql)
    .bind(...params)
    .all<LeaveEntry>();
  return rows.results || [];
}

export async function getHistoryOvertime(
  db: D1Database,
  year: number,
  month: number | null,
): Promise<OvertimeEntry[]> {
  const start = month ? `${year}-${String(month).padStart(2, "0")}-01` : `${year}-01-01`;
  const end = month ? isoDate(new Date(year, month, 0)) : `${year}-12-31`;
  const rows = await db
    .prepare("SELECT * FROM overtime_log WHERE date >= ? AND date <= ? ORDER BY date DESC")
    .bind(start, end)
    .all<OvertimeEntry>();
  return rows.results || [];
}

export function getWarnings(year: number, balance: Awaited<ReturnType<typeof getBalance>>) {
  const today = nowInPoland();
  const warns: [string, string, string][] = [];
  const vacRem = balance.vacation.remaining;
  const hoRem = balance.home_office.remaining;

  if (vacRem <= 0) {
    warns.push(["error", "Urlop wyczerpany", "Nie masz już dni urlopu na ten rok."]);
  } else if (vacRem <= 3) {
    warns.push(["warning", `${fmtDaysLeft(vacRem)} urlopu`, "Zaplanuj ostatnie dni urlopowe."]);
  }

  if (today.getFullYear() === year) {
    // Od północy do północy; round, bo zmiana czasu daje dobę 23- lub 25-godzinną.
    const midnight = new Date(year, today.getMonth(), today.getDate());
    const daysLeft = Math.round((new Date(year, 11, 31).getTime() - midnight.getTime()) / 86400000);
    if (daysLeft > 0 && daysLeft <= 60 && vacRem >= 3) {
      warns.push([
        "info",
        `Koniec roku za ${fmtDays(daysLeft)}`,
        `Masz jeszcze ${fmtDays(vacRem)} urlopu do wykorzystania lub przeniesienia.`,
      ]);
    }
  }

  if (hoRem <= 0) {
    warns.push([
      "warning",
      "Limit HO wyczerpany",
      "Nie masz już dni Home Office — HO nie przechodzi na kolejny rok.",
    ]);
  } else if (hoRem <= 2) {
    warns.push([
      "warning",
      `${fmtDaysLeft(hoRem)} HO`,
      "Pamiętaj, że HO nie przechodzi na kolejny rok.",
    ]);
  }

  return warns;
}
