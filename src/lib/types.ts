import type { LeaveType } from "./leaveTypes";

export type { LeaveType };
type OvertimeType = "earned" | "taken";

export interface YearLimits {
  vacation_limit: number;
  ho_limit: number;
  vacation_carried_over: number;
}

export interface YearConfig extends YearLimits {
  id: number;
  year: number;
  created_at: string;
}

export interface LeaveEntry {
  id: number;
  date: string;
  type: LeaveType;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface OvertimeEntry {
  id: number;
  date: string;
  hours: number;
  type: OvertimeType;
  notes: string | null;
  created_at: string;
}
