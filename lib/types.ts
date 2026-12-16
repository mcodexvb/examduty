// Type definitions for VIC Duty Roster

export interface Faculty {
  id: string;
  name: string;
  department: string;
  designation: string;
  fid: string;
  dutyCount: number;
  shortName?: string;
  unavailable?: string;
  gender?: 'Male' | 'Female';
  facultyShift?: 'Morning' | 'Day';
  /** Retired / left the college. Kept so past rosters and history still resolve. */
  retired?: boolean;
  /** YYYY-MM-DD. Not offered for duty on or after this date. Empty = from the day it was marked. */
  retiredOn?: string;
  /** Not given exam duty by auto-fill (e.g. Bursar, IQAC). Can still be placed by hand. */
  dutyExempt?: boolean;
  /** Approximate year of birth (from the college's NIRF data). Used to keep senior teachers on lower floors. */
  birthYear?: number;
  /**
   * Special duty arrangement, set by the Admin. 'never' = never put on exam duty;
   * 'groupOnly' = only in rooms with at least `minGroupSize` invigilators (default 4), never as supervisor.
   * The reason is kept in `dutyNote`, which only the Admin can see.
   */
  dutyRule?: 'never' | 'groupOnly';
  minGroupSize?: number;
  dutyNote?: string;
  /** YYYY-MM-DD, exact date of birth if known (age is then exact); otherwise birthYear is used. */
  birthDate?: string;
  /** YYYY-MM-DD, date of joining the college (from the college's NIRF data). */
  joiningDate?: string;
  /** Google account email. Lets this teacher sign in and see their own duties. */
  email?: string;
}

/** Two faculty (by id) who should not be put in the same exam room in the same shift. */
export interface AvoidPair {
  a: string;
  b: string;
  addedAt?: string;
}

export interface DutyHistory {
  id: string;
  facultyId: string;
  date: string;
  shift: number;
  role: 'supervisor' | 'invigilator';
  roomNo?: string;
  hours?: number;
}

export interface InvigilatorSlot {
  id: string;
  facultyName: string | null;
  order: number;
}

export interface Room {
  id: number;
  roomNo: string;
  students: string;
  invigilators: string;
  dutyHours?: number;
  slots: InvigilatorSlot[];
}

export interface DutyAssignment {
  id: string;
  date: string;
  course: string;
  semester: string;
  year: string;
  curriculum: string;
  shiftMode: 'both' | 'forenoon' | 'afternoon';
  shift1?: ShiftData;
  shift2?: ShiftData;
  createdAt: string;
  updatedAt: string;
}

export interface ShiftData {
  time: string;
  durationHours: number;
  roomwiseHoursEnabled?: boolean;
  supervisor: string;
  rooms: Room[];
}

export type DragItem = {
  type: 'faculty';
  facultyName: string;
  sourceShift?: number;
  sourceRoomId?: number;
  sourceSlotId?: string;
};
