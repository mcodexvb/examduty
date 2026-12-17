// Smart fill / reshuffle for a day's duty chart.
//
// Rules, in order of strength:
//   hard   – only faculty available on the date (FID, unavailable dates, retired already
//            filtered by the caller); one duty per shift; one per day unless repeat is allowed
//   hard   – special arrangements: 'never' people are skipped; 'groupOnly' people only go
//            into rooms with enough invigilators and are never made supervisor
//   strong – never two people from the Don't-pair list in one room (used only as an
//            emergency when nobody else is left, and then reported)
//   strong – at least one female invigilator per room when possible
//   strong – at least one non-SACT teacher per room when possible (no all-SACT rooms)
//   medium – Morning-shift faculty are kept out of Shift 2
//   medium – senior teachers are kept on the ground / first floor (see floorPenalty)
//   main   – fairness: people with fewer past duties go first
//   medium – rest: people on duty on the previous exam day go after those who were not
//   mild   – people who have often shared a room before are slightly preferred
//   random – a little shuffling among people with similar load (more on Reshuffle)

import type { Faculty, Room } from './types';

export type SmartFillMode = 'fill' | 'reshuffle';

export interface SmartFillInput {
  mode: SmartFillMode;
  shiftMode: 'both' | 'forenoon' | 'afternoon';
  allowRepeatDuty: boolean;
  rooms1: Room[];
  rooms2: Room[];
  super1: string;
  super2: string;
  candidates: Faculty[];
  pastLoad: Map<string, number>;          // name -> duties on other dates
  pastSupervisorLoad: Map<string, number>; // name -> supervisor duties on other dates
  affinity: Map<string, number>;          // pairKey(a,b) -> times in same room before
  previousDay?: Set<string>;              // names on duty on the previous exam day
  isAvoidPair: (a: string, b: string) => boolean;
  /** Floor of a room (0 = ground), if known. */
  floorOf?: (roomNo: string) => number | undefined;
  /** Age of a teacher on the exam date, if known. */
  ageOf?: (name: string) => number | undefined;
  rules?: SmartFillRules;
  random?: () => number;
}

export interface SmartFillReport {
  filled: number;
  unfilled: number;
  supervisorsFilled: number;
  emergencyPairs: { shift: 1 | 2; roomNo: string; a: string; b: string }[];
  roomsWithoutFemale: { shift: 1 | 2; roomNo: string }[];
  roomsAllSact: { shift: 1 | 2; roomNo: string }[];
  morningInShift2: string[];
  seniorsUpstairs: { name: string; age: number; roomNo: string; floor: number }[];
  backToBack: string[];                   // also on duty on the previous exam day (no one else was free)
}

export interface SmartFillResult {
  rooms1: Room[];
  rooms2: Room[];
  super1: string;
  super2: string;
  report: SmartFillReport;
}

/**
 * Extra cost of putting a teacher of this age in a room on this floor.
 * One "duty" of fairness is worth 10 points.
 *   58+   : ground / first floor only, unless no one else is free
 *   55–57 : ground / first floor unless it would mean a very uneven load
 *   50–54 : mild preference for lower floors
 */
export interface SmartFillRules {
  femalePerRoom: boolean;
  regularPerRoom?: boolean;
  morningOutOfShift2: boolean;
  seniorFloors: { enabled: boolean; mildAge: number; seniorAge: number; strictAge: number };
}

export const DEFAULT_RULES: SmartFillRules = {
  femalePerRoom: true,
  regularPerRoom: true,
  morningOutOfShift2: true,
  seniorFloors: { enabled: true, mildAge: 50, seniorAge: 55, strictAge: 58 }
};

/** SACT-I / SACT-II (State Aided College Teachers), however the designation is spelt. */
export const isSact = (f: { designation?: string }) => /^\s*sact\b/i.test(f.designation || '');

export const floorPenalty = (
  age: number | undefined,
  floor: number | undefined,
  rules: SmartFillRules['seniorFloors'] = DEFAULT_RULES.seniorFloors
): number => {
  if (!rules.enabled || age === undefined || floor === undefined || floor <= 1) return 0;
  const above = floor - 1; // floors above the first
  if (age >= rules.strictAge) return above * 300;  // practically never, unless no one else is free
  if (age >= rules.seniorAge) return above * 120;  // only to avoid a big imbalance (~12 duties)
  if (age >= rules.mildAge) return above * 4;
  return 0;
};

export const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** Times each pair of names shared an exam room, from saved rosters. */
export const buildAffinity = (
  duties: { date: string; shiftMode: string; shift1?: { rooms: Room[] }; shift2?: { rooms: Room[] } }[],
  excludeDate?: string
): Map<string, number> => {
  const map = new Map<string, number>();
  duties.forEach(d => {
    if (d.date === excludeDate) return;
    const shifts = [
      d.shiftMode !== 'afternoon' ? d.shift1 : undefined,
      d.shiftMode !== 'forenoon' ? d.shift2 : undefined
    ];
    shifts.forEach(shift => {
      shift?.rooms.forEach(room => {
        const names = room.slots.map(s => s.facultyName).filter((n): n is string => Boolean(n));
        for (let i = 0; i < names.length; i += 1) {
          for (let j = i + 1; j < names.length; j += 1) {
            const k = pairKey(names[i], names[j]);
            map.set(k, (map.get(k) || 0) + 1);
          }
        }
      });
    });
  });
  return map;
};

const cloneRooms = (rooms: Room[]): Room[] =>
  rooms.map(r => ({ ...r, slots: r.slots.map(s => ({ ...s })) }));

export const runSmartFill = (input: SmartFillInput): SmartFillResult => {
  const rand = input.random || Math.random;
  const rules = input.rules || DEFAULT_RULES;
  const jitterSpan = input.mode === 'reshuffle' ? 8 : 1.5;
  const byName = new Map(input.candidates.map(f => [f.name, f]));
  const report: SmartFillReport = {
    filled: 0, unfilled: 0, supervisorsFilled: 0,
    emergencyPairs: [], roomsWithoutFemale: [], roomsAllSact: [], morningInShift2: [], seniorsUpstairs: [], backToBack: []
  };
  // Worth about one and a half duties: the rested go first unless the load gap is bigger.
  const REST_PENALTY = 15;
  const restPenalty = (name: string) => (input.previousDay?.has(name) ? REST_PENALTY : 0);
  const noteBackToBack = (name: string) => {
    if (input.previousDay?.has(name) && !report.backToBack.includes(name)) report.backToBack.push(name);
  };

  const active: (1 | 2)[] = [];
  if (input.shiftMode !== 'afternoon') active.push(1);
  if (input.shiftMode !== 'forenoon') active.push(2);

  const rooms: Record<1 | 2, Room[]> = { 1: cloneRooms(input.rooms1), 2: cloneRooms(input.rooms2) };
  const supers: Record<1 | 2, string> = { 1: input.super1, 2: input.super2 };

  if (input.mode === 'reshuffle') {
    active.forEach(s => rooms[s].forEach(r => r.slots.forEach(sl => { sl.facultyName = null; })));
  }

  // Who is already on duty, per shift and for the day.
  const usedInShift: Record<1 | 2, Set<string>> = { 1: new Set(), 2: new Set() };
  const todayCount = new Map<string, number>();
  const markUsed = (shift: 1 | 2, name: string) => {
    usedInShift[shift].add(name);
    todayCount.set(name, (todayCount.get(name) || 0) + 1);
  };
  active.forEach(s => {
    if (supers[s]) markUsed(s, supers[s]);
    rooms[s].forEach(r => r.slots.forEach(sl => { if (sl.facultyName) markUsed(s, sl.facultyName); }));
  });
  const isFree = (shift: 1 | 2, name: string) => {
    if (usedInShift[shift].has(name)) return false;
    if (!input.allowRepeatDuty) {
      const other: 1 | 2 = shift === 1 ? 2 : 1;
      if (active.includes(other) && usedInShift[other].has(name)) return false;
    }
    return true;
  };
  const load = (name: string) => (input.pastLoad.get(name) || 0) + (todayCount.get(name) || 0);

  // 1) Supervisors (only where empty). Prefer people who have supervised before.
  active.forEach(s => {
    if (supers[s]) return;
    const pool = input.candidates.filter(f => isFree(s, f.name) && !f.dutyRule);
    const experienced = pool.filter(f => (input.pastSupervisorLoad.get(f.name) || 0) > 0);
    const from = experienced.length ? experienced : pool;
    let best: Faculty | null = null;
    let bestScore = Infinity;
    from.forEach(f => {
      // Total load first (fairness), then spread supervisor turns among the experienced.
      const score = load(f.name) * 10 + (input.pastSupervisorLoad.get(f.name) || 0) * 4
        + (rules.morningOutOfShift2 && s === 2 && f.facultyShift === 'Morning' ? 40 : 0) + restPenalty(f.name) + rand() * jitterSpan;
      if (score < bestScore) { bestScore = score; best = f; }
    });
    if (best) {
      supers[s] = (best as Faculty).name;
      markUsed(s, (best as Faculty).name);
      noteBackToBack((best as Faculty).name);
      report.supervisorsFilled += 1;
    }
  });

  // 2) Invigilator slots. Rooms with the fewest filled slots go first so that the
  //    female-teacher rule can still be met; then slot by slot.
  active.forEach(s => {
    // Upper floors first (so they get younger staff while choice is widest), then
    // rooms with fewer filled slots.
    const floorOfIdx = (i: number) => (input.floorOf ? input.floorOf(rooms[s][i].roomNo) : undefined) ?? 1;
    const order = rooms[s].map((r, i) => i).sort((a, b) => {
      const fl = floorOfIdx(b) - floorOfIdx(a);
      if (fl !== 0) return fl;
      const fa = rooms[s][a].slots.filter(x => x.facultyName).length;
      const fb = rooms[s][b].slots.filter(x => x.facultyName).length;
      return fa - fb;
    });
    order.forEach(ri => {
      const room = rooms[s][ri];
      const roomFloor = input.floorOf ? input.floorOf(room.roomNo) : undefined;
      room.slots.forEach((slot, si) => {
        if (slot.facultyName) return;
        const occupants = room.slots.map(x => x.facultyName).filter((n): n is string => Boolean(n));
        const lastFreeSlot = room.slots.slice(si + 1).every(x => x.facultyName);
        const needFemale = rules.femalePerRoom && lastFreeSlot
          && !occupants.some(n => byName.get(n)?.gender === 'Female');
        const needRegular = rules.regularPerRoom !== false && lastFreeSlot
          && !occupants.some(n => { const o = byName.get(n); return o && !isSact(o); });
        let best: Faculty | null = null;
        let bestScore = Infinity;
        input.candidates.forEach(f => {
          if (!isFree(s, f.name)) return;
          if (f.dutyRule === 'never') return;
          if (f.dutyRule === 'groupOnly' && room.slots.length < (f.minGroupSize || 4)) return;
          let score = load(f.name) * 10 + restPenalty(f.name) + rand() * jitterSpan;
          if (occupants.some(o => input.isAvoidPair(o, f.name))) score += 100000;
          if (needFemale && f.gender !== 'Female') score += 1000;
          if (needRegular && isSact(f)) score += 1000;
          if (rules.morningOutOfShift2 && s === 2 && f.facultyShift === 'Morning') score += 40;
          score += floorPenalty(input.ageOf ? input.ageOf(f.name) : undefined, roomFloor, rules.seniorFloors);
          const aff = occupants.reduce((sum, o) => sum + (input.affinity.get(pairKey(o, f.name)) || 0), 0);
          score -= Math.min(aff, 4) * 1.5;
          if (score < bestScore) { bestScore = score; best = f; }
        });
        if (!best) { report.unfilled += 1; return; }
        const chosen = best as Faculty;
        occupants.filter(o => input.isAvoidPair(o, chosen.name)).forEach(o => {
          report.emergencyPairs.push({ shift: s, roomNo: room.roomNo, a: o, b: chosen.name });
        });
        if (rules.morningOutOfShift2 && s === 2 && chosen.facultyShift === 'Morning') report.morningInShift2.push(chosen.name);
        const chosenAge = input.ageOf ? input.ageOf(chosen.name) : undefined;
        if (rules.seniorFloors.enabled && chosenAge !== undefined && chosenAge >= rules.seniorFloors.seniorAge && roomFloor !== undefined && roomFloor >= 2) {
          report.seniorsUpstairs.push({ name: chosen.name, age: chosenAge, roomNo: room.roomNo, floor: roomFloor });
        }
        slot.facultyName = chosen.name;
        markUsed(s, chosen.name);
        noteBackToBack(chosen.name);
        report.filled += 1;
      });
      const names = room.slots.map(x => x.facultyName).filter((n): n is string => Boolean(n));
      if (rules.femalePerRoom && names.length > 0 && byName.size > 0 && !names.some(n => byName.get(n)?.gender === 'Female')) {
        report.roomsWithoutFemale.push({ shift: s, roomNo: room.roomNo });
      }
      if (rules.regularPerRoom !== false && names.length > 0 && names.every(n => { const o = byName.get(n); return o && isSact(o); })) {
        report.roomsAllSact.push({ shift: s, roomNo: room.roomNo });
      }
    });
  });

  return { rooms1: rooms[1], rooms2: rooms[2], super1: supers[1], super2: supers[2], report };
};
