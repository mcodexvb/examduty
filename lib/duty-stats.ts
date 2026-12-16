// Pure helpers shared by the browser and the server for "my duties" and remuneration.
import type { DutyAssignment, Room, ShiftData } from './types';

export const DEFAULT_SHIFT_DURATION_HOURS = 3;

const normHours = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : DEFAULT_SHIFT_DURATION_HOURS;
};
export const shiftHours = (shift?: ShiftData) => normHours(shift?.durationHours);
export const roomHours = (room: Room, shiftDuration: number) => normHours(room.dutyHours ?? shiftDuration);

export interface DutyLine {
  date: string;
  shift: 1 | 2;
  time: string;
  role: 'supervisor' | 'invigilator';
  roomNo?: string;
  hours: number;
}

/** Every duty of one person (by name, as stored in rosters), oldest first. */
export const dutiesForName = (assignments: DutyAssignment[], name: string): DutyLine[] => {
  const out: DutyLine[] = [];
  const target = name.trim();
  if (!target) return out;
  [...assignments].sort((a, b) => a.date.localeCompare(b.date)).forEach(a => {
    ([1, 2] as const).forEach(n => {
      if (n === 1 && a.shiftMode === 'afternoon') return;
      if (n === 2 && a.shiftMode === 'forenoon') return;
      const shift = n === 1 ? a.shift1 : a.shift2;
      if (!shift) return;
      const sh = shiftHours(shift);
      if ((shift.supervisor || '').trim() === target) {
        out.push({ date: a.date, shift: n, time: shift.time, role: 'supervisor', hours: sh });
      }
      shift.rooms.forEach(room => {
        if (room.slots.some(s => (s.facultyName || '').trim() === target)) {
          out.push({
            date: a.date, shift: n, time: shift.time, role: 'invigilator', roomNo: room.roomNo,
            hours: shift.roomwiseHoursEnabled ? roomHours(room, sh) : sh
          });
        }
      });
    });
  });
  return out;
};
