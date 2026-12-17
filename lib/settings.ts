// College-specific settings. Every college that deploys its own copy edits these
// from the Settings page (Admin only). Defaults are Victoria Institution (College),
// so an existing deployment keeps working unchanged.

import type { RoomInfo } from './rooms';
import { DEFAULT_ROOMS } from './rooms';

export interface CollegeSettings {
  college: {
    name: string;        // full name, printed under signatures and on reports
    shortName: string;   // used in titles, e.g. "VIC Duty Roster"
  };
  rooms: RoomInfo[];
  shifts: {
    shift1: { name: string; defaultTime: string };
    shift2: { name: string; defaultTime: string };
  };
  rules: {
    femalePerRoom: boolean;
    /** At least one teacher who is not SACT (e.g. Assistant/Associate Professor) in every room. */
    regularPerRoom: boolean;
    morningOutOfShift2: boolean;
    seniorFloors: {
      enabled: boolean;
      mildAge: number;    // gentle preference for lower floors from this age
      seniorAge: number;  // ground/first floor unless load would be very uneven
      strictAge: number;  // ground/first floor unless no one else is free
    };
    invigilation: {
      studentsPerInvigilator: number;
      minInvigilators: number;
      smallRoomMax: number;
    };
  };
  remuneration: {
    currency: string;
    invigilatorRatePerHour: number;
    supervisorRatePerHour: number;
  };
  /** Exam committees shown on the About page. Absent = the built-in list. */
  committees?: {
    university: { convenor: string; members: string[] };
    college: { convenor: string; members: string[] };
    ntsNote: string;
  };
}

export const DEFAULT_SETTINGS: CollegeSettings = {
  college: { name: 'Victoria Institution (College)', shortName: 'VIC' },
  rooms: DEFAULT_ROOMS,
  shifts: {
    shift1: { name: 'Forenoon', defaultTime: 'Morning (10 AM Onwards)' },
    shift2: { name: 'Afternoon', defaultTime: 'Afternoon (2 PM Onwards)' }
  },
  rules: {
    femalePerRoom: true,
    regularPerRoom: true,
    morningOutOfShift2: true,
    seniorFloors: { enabled: true, mildAge: 50, seniorAge: 55, strictAge: 58 },
    // From VIC's saved rosters: about 1 invigilator per 20 students, at least 2 per room.
    invigilation: { studentsPerInvigilator: 20, minInvigilators: 2, smallRoomMax: 10 }
  },
  remuneration: { currency: '₹', invigilatorRatePerHour: 0, supervisorRatePerHour: 0 }
};

const num = (v: unknown, fallback: number, min = 0, max = 1e6) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const str = (v: unknown, fallback: string, maxLen = 200) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, maxLen) : fallback;

// Names are stored without titles (Dr., Sri, Smt., Prof. …).
const noTitle = (name: string) => name.trim().replace(/\s+/g, ' ').replace(/^(?:(?:dr|prof|professor|mr|mrs|ms|miss|smt|sri|shri|shrimati)\.?\s+)+/i, '');
const normalizeCommittee = (c: any) => ({
  convenor: typeof c?.convenor === 'string' ? noTitle(c.convenor).slice(0, 200) : '',
  members: Array.isArray(c?.members)
    ? Array.from(new Set(c.members.filter((m: unknown) => typeof m === 'string' && m.trim()).map((m: string) => noTitle(m).slice(0, 120)))).slice(0, 100) as string[]
    : []
});
export const normalizeCommittees = (raw: any) => ({
  university: normalizeCommittee(raw?.university),
  college: normalizeCommittee(raw?.college),
  ntsNote: typeof raw?.ntsNote === 'string' ? raw.ntsNote.trim().slice(0, 300) : ''
});

/** Fill gaps from defaults and clamp values, so bad input can't break the app. */
export const normalizeSettings = (raw: unknown): CollegeSettings => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as any;
  const d = DEFAULT_SETTINGS;
  const rooms: RoomInfo[] = Array.isArray(r.rooms)
    ? r.rooms
        .map((x: any) => ({
          roomNo: str(x?.roomNo, '', 20),
          capacity: num(x?.capacity, 0, 0, 10000),
          floor: x?.floor === '' || x?.floor === undefined || x?.floor === null ? undefined : num(x.floor, 0, -5, 200)
        }))
        .filter((x: RoomInfo) => x.roomNo)
    : d.rooms;
  return {
    college: {
      name: str(r.college?.name, d.college.name),
      shortName: str(r.college?.shortName, d.college.shortName, 30)
    },
    rooms,
    shifts: {
      shift1: { name: str(r.shifts?.shift1?.name, d.shifts.shift1.name, 30), defaultTime: str(r.shifts?.shift1?.defaultTime, d.shifts.shift1.defaultTime, 80) },
      shift2: { name: str(r.shifts?.shift2?.name, d.shifts.shift2.name, 30), defaultTime: str(r.shifts?.shift2?.defaultTime, d.shifts.shift2.defaultTime, 80) }
    },
    rules: {
      femalePerRoom: typeof r.rules?.femalePerRoom === 'boolean' ? r.rules.femalePerRoom : d.rules.femalePerRoom,
      regularPerRoom: typeof r.rules?.regularPerRoom === 'boolean' ? r.rules.regularPerRoom : d.rules.regularPerRoom,
      morningOutOfShift2: typeof r.rules?.morningOutOfShift2 === 'boolean' ? r.rules.morningOutOfShift2 : d.rules.morningOutOfShift2,
      seniorFloors: {
        enabled: typeof r.rules?.seniorFloors?.enabled === 'boolean' ? r.rules.seniorFloors.enabled : d.rules.seniorFloors.enabled,
        mildAge: num(r.rules?.seniorFloors?.mildAge, d.rules.seniorFloors.mildAge, 18, 100),
        seniorAge: num(r.rules?.seniorFloors?.seniorAge, d.rules.seniorFloors.seniorAge, 18, 100),
        strictAge: num(r.rules?.seniorFloors?.strictAge, d.rules.seniorFloors.strictAge, 18, 100)
      },
      invigilation: {
        studentsPerInvigilator: num(r.rules?.invigilation?.studentsPerInvigilator, d.rules.invigilation.studentsPerInvigilator, 1, 500),
        minInvigilators: num(r.rules?.invigilation?.minInvigilators, d.rules.invigilation.minInvigilators, 1, 20),
        smallRoomMax: num(r.rules?.invigilation?.smallRoomMax, d.rules.invigilation.smallRoomMax, 0, 500)
      }
    },
    remuneration: {
      currency: str(r.remuneration?.currency, d.remuneration.currency, 5),
      invigilatorRatePerHour: num(r.remuneration?.invigilatorRatePerHour, d.remuneration.invigilatorRatePerHour),
      supervisorRatePerHour: num(r.remuneration?.supervisorRatePerHour, d.remuneration.supervisorRatePerHour)
    },
    ...(r.committees && typeof r.committees === 'object' ? { committees: normalizeCommittees(r.committees) } : {})
  };
};
