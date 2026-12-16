// Standard "room plan" from the exam office: one row per room per shift.
//
//   Date        Shift  Time              Room  Students  Invigilators  Details
//   18.12.2026  1      10 am - 12 noon   2     18                      IDC-1 History (Regular)
//   18.12.2026  2      1 pm onwards      27+28 53                      MHIS
//
// Accepted as CSV, or as cells copied from Excel/Google Sheets (tab-separated).
// - Date: DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY or YYYY-MM-DD. Leave blank to repeat the row above.
// - Shift: 1 or 2, or the shift's name (e.g. Forenoon/Afternoon, FN/AN). Blank = row above, else 1.
// - Time: optional; the first one given for a shift is used.
// - Invigilators: optional; when blank the college's rule (students per invigilator) decides.
// - The same room twice in one shift (two subjects) is merged and the students added up.

export const ROOM_PLAN_HEADER = ['Date', 'Shift', 'Time', 'Room', 'Students', 'Invigilators', 'Details'];

export interface InvigilationRule {
  studentsPerInvigilator: number; // e.g. 20 -> 45 students need 3
  minInvigilators: number;        // per room, e.g. 2
  smallRoomMax: number;           // rooms with at most this many students need just 1 (0 = off)
}

export const DEFAULT_INVIGILATION_RULE: InvigilationRule = { studentsPerInvigilator: 20, minInvigilators: 2, smallRoomMax: 10 };

export const suggestInvigilators = (students: number, rule: InvigilationRule = DEFAULT_INVIGILATION_RULE) => {
  if (!students || students <= 0) return rule.minInvigilators || 1;
  if (rule.smallRoomMax > 0 && students <= rule.smallRoomMax) return 1;
  return Math.max(rule.minInvigilators || 1, Math.ceil(students / Math.max(1, rule.studentsPerInvigilator)));
};

export interface PlannedRoom {
  roomNo: string;
  students: number;
  invigilators?: number; // given by the office
  details: string;
}
export interface ShiftPlan {
  date: string; // YYYY-MM-DD
  shift: 1 | 2;
  time: string;
  durationHours?: number;
  rooms: PlannedRoom[];
}
export interface RoomPlanResult {
  plans: ShiftPlan[];
  errors: string[];
  warnings: string[];
}

// ---------- parsing helpers ----------

const splitLine = (line: string, delim: string): string[] => {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur.trim() === '') {
      quoted = true;
      cur = '';
    } else if (ch === delim) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
};

export const parseDate = (raw: string, monthFirst = false): string | null => {
  const v = raw.trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
    if (!m) return null;
    d = monthFirst ? +m[2] : +m[1];
    mo = monthFirst ? +m[1] : +m[2];
    y = +m[3];
    if (y < 100) y += 2000;
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const parseShift = (raw: string, names: [string, string]): 1 | 2 | null => {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (/^(1|i|first|shift ?1|fn|forenoon|morning|am)$/.test(v) || v === names[0].toLowerCase()) return 1;
  if (/^(2|ii|second|shift ?2|an|afternoon|pm)$/.test(v) || v === names[1].toLowerCase()) return 2;
  return null;
};

const toMinutes = (h: number, min: number, ap: string) => {
  let hh = h % 12;
  if (/p|noon/.test(ap)) hh += 12;
  if (/noon/.test(ap) && h === 12) hh = 12;
  return hh * 60 + min;
};

/** "10 am - 12 noon" -> 2, "1:30 pm to 4:30 pm" -> 3. Undefined when it can't tell. */
export const durationFromTime = (time: string): number | undefined => {
  const t = time.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|noon)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|noon)/);
  if (!m) return undefined;
  const endAp = m[6];
  const startAp = m[3] || (endAp === 'noon' ? 'am' : endAp);
  const a = toMinutes(+m[1], +(m[2] || 0), startAp);
  const b = toMinutes(+m[4], +(m[5] || 0), endAp);
  const hours = (b - a) / 60;
  return hours > 0 && hours <= 8 ? Number(hours.toFixed(2)) : undefined;
};

const COLUMN_ALIASES: Record<string, string[]> = {
  date: ['date', 'exam date', 'date of exam'],
  shift: ['shift', 'session', 'half'],
  time: ['time', 'timing', 'time slot'],
  room: ['room', 'room no', 'room no.', 'room number', 'hall', 'room/hall'],
  students: ['students', 'no of students', 'no. of students', 'total', 'candidates', 'strength'],
  invigilators: ['invigilators', 'no of invigilators', 'no. of invigilators', 'invigilator'],
  details: ['details', 'subject', 'subjects', 'paper', 'remarks', 'roll no', 'roll no.', 'notes']
};

export const parseRoomPlan = (
  text: string,
  shiftNames: [string, string] = ['Forenoon', 'Afternoon'],
  defaultDate?: string // used when the plan has no Date column (e.g. cells pasted for one day)
): RoomPlanResult => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim() !== '');
  if (lines.length === 0) return { plans: [], errors: ['The file is empty.'], warnings };
  const delim = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';

  const header = splitLine(lines[0], delim).map(h => h.toLowerCase().replace(/\s+/g, ' ').trim());
  const col: Record<string, number> = {};
  Object.entries(COLUMN_ALIASES).forEach(([key, names]) => {
    const idx = header.findIndex(h => names.includes(h));
    if (idx >= 0) col[key] = idx;
  });
  if (col.room === undefined || col.students === undefined) {
    return { plans: [], errors: ['The first row must be the header, with at least "Room" and "Students" columns. Download the template to see the format.'], warnings };
  }

  // Spreadsheets saved as CSV write dates in the computer's own style, e.g. US 12/18/2026.
  // Day-first unless some date in the file only makes sense month-first.
  const dateCells = col.date === undefined ? [] : lines.slice(1).map(l => (splitLine(l, delim)[col.date] || '').trim()).filter(Boolean);
  const monthFirst = dateCells.some(v => !parseDate(v) && parseDate(v, true)) && dateCells.every(v => parseDate(v, true));

  const byKey = new Map<string, ShiftPlan>();
  let dateFailed = false;
  let lastDate: string | null = col.date === undefined && defaultDate ? defaultDate : null;
  let lastShift: 1 | 2 = 1;

  lines.slice(1).forEach((line, i) => {
    const rowNo = i + 2;
    const cells = splitLine(line, delim);
    const get = (k: string) => (col[k] !== undefined ? (cells[col[k]] || '').trim() : '');
    if (cells.every(c => !c.trim())) return;
    const roomNo = get('room').replace(/\s*\+\s*/g, '+');
    const studentsRaw = get('students');
    if (!roomNo && /total/i.test(line)) return; // "Total" row
    if (!roomNo && !studentsRaw) return;          // nothing in the plan columns (e.g. notes beside the table)
    if (!roomNo) { errors.push(`Row ${rowNo}: room number is missing.`); return; }

    let date = lastDate;
    if (col.date !== undefined && get('date')) {
      date = parseDate(get('date'), monthFirst);
      if (!date) { errors.push(`Row ${rowNo}: can't read the date "${get('date')}". Use DD.MM.YYYY.`); dateFailed = true; lastDate = null; return; }
      dateFailed = false;
    }
    if (!date) { if (!dateFailed) errors.push(`Row ${rowNo}: no date given.`); return; }
    lastDate = date;

    let shift = lastShift;
    if (get('shift')) {
      const s = parseShift(get('shift'), shiftNames);
      if (!s) { errors.push(`Row ${rowNo}: shift "${get('shift')}" should be 1 or 2.`); return; }
      shift = s;
    }
    lastShift = shift;

    // Note the shift's time even if this row has a problem.
    const key = `${date}|${shift}`;
    if (!byKey.has(key)) byKey.set(key, { date, shift, time: '', rooms: [] });
    const plan = byKey.get(key)!;
    if (!plan.time && get('time')) {
      plan.time = get('time');
      plan.durationHours = durationFromTime(plan.time);
    }

    const students = parseInt(studentsRaw.replace(/[^\d]/g, ''), 10);
    if (!studentsRaw) { errors.push(`Row ${rowNo}: Room ${roomNo} has no student count.`); return; }
    if (!Number.isFinite(students) || students <= 0) { errors.push(`Row ${rowNo}: student count "${studentsRaw}" for Room ${roomNo} is not a number.`); return; }
    const invRaw = get('invigilators');
    const invigilators = invRaw ? parseInt(invRaw, 10) : undefined;
    if (invRaw && (!Number.isFinite(invigilators) || (invigilators as number) < 1 || (invigilators as number) > 20)) {
      errors.push(`Row ${rowNo}: invigilators "${invRaw}" should be a number from 1 to 20.`);
      return;
    }

    const existing = plan.rooms.find(r => r.roomNo.toLowerCase() === roomNo.toLowerCase());
    if (existing) {
      existing.students += students;
      if (invigilators) existing.invigilators = (existing.invigilators || 0) + invigilators;
      existing.details = [existing.details, get('details')].filter(Boolean).join('; ');
      warnings.push(`Room ${roomNo} appears twice on ${date} shift ${shift}; students added up (${existing.students}).`);
    } else {
      plan.rooms.push({ roomNo, students, invigilators, details: get('details') });
    }
  });

  const plans = Array.from(byKey.values()).filter(p => p.rooms.length > 0).sort((a, b) => a.date.localeCompare(b.date) || a.shift - b.shift);
  return { plans, errors, warnings };
};

export const roomPlanTemplateCsv = () =>
  [
    ROOM_PLAN_HEADER.join(','),
    '18.12.2026,1,10 am - 12 noon,2,18,,IDC-1 History (Regular)',
    '18.12.2026,1,10 am - 12 noon,23,8,,IDC-1 Physics',
    '18.12.2026,1,10 am - 12 noon,23,29,,IDC-1 English (4 yr B.Sc.)',
    '18.12.2026,2,1 pm onwards,27+28,53,,MHIS',
    '18.12.2026,2,1 pm onwards,10,60,4,All 4 year B.Com'
  ].join('\n') + '\n';

// ---------- Simple room list (one shift at a time) ----------
//
//   Room No.   Number of Students   Invigilators Required (optional)
//   10         80
//   27+28      53                   3
//
// The date and shift are chosen in the app. Cells pasted from Excel/Sheets, CSV, or plain
// "10 80" lines all work. A header row is optional. If the text has Date/Shift columns, use
// parseRoomPlan instead (detected by `hasDateOrShift`).

export const SIMPLE_ROOMS_HEADER = ['Room No.', 'Number of Students', 'Invigilators Required'];

export interface SimpleRoomsResult {
  rooms: PlannedRoom[];
  errors: string[];
  warnings: string[];
  hasDateOrShift: boolean;
}

export const parseSimpleRooms = (text: string): SimpleRoomsResult => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const rooms: PlannedRoom[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim() !== '');
  if (!lines.length) return { rooms, errors, warnings, hasDateOrShift: false };

  const first = lines[0];
  const delim = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : first.includes(',') ? ',' : '';
  const split = (line: string) => (delim
    ? splitLine(line, delim)
    : line.trim().replace(/^room\s*(no\.?)?\s*/i, '').replace(/\s*\+\s*/g, '+').split(/\s+/));

  const head = (delim ? splitLine(first, delim) : first.trim().split(/\s+/)).map(h => h.toLowerCase().replace(/\s+/g, ' ').trim());
  // A header names the columns; a data row starts with a room number (optionally "Room 12").
  const isHeader = /room|student|invig|candidate|strength|hall/i.test(first) && !/^\s*(room\s*(no\.?)?\s*)?\d/i.test(first);
  const hasDateOrShift = isHeader && head.some(h => /^(date|exam date|shift|session)$/.test(h));
  if (hasDateOrShift) return { rooms, errors, warnings, hasDateOrShift };

  let cRoom = 0, cStudents = 1, cInv = 2;
  if (isHeader && delim) {
    const find = (re: RegExp) => head.findIndex(h => re.test(h));
    const r = find(/room|hall/), st = find(/student|candidate|strength|total/), iv = find(/invig/);
    if (r < 0 || st < 0) {
      errors.push('The header needs a "Room No." and a "Number of Students" column.');
      return { rooms, errors, warnings, hasDateOrShift };
    }
    cRoom = r; cStudents = st; cInv = iv;
  }

  lines.slice(isHeader ? 1 : 0).forEach((line, i) => {
    const rowNo = i + (isHeader ? 2 : 1);
    const cells = split(line);
    const roomNo = (cells[cRoom] || '').trim().replace(/^room\s*/i, '').replace(/\s*\+\s*/g, '+');
    const studentsRaw = (cells[cStudents] || '').trim();
    if (!roomNo && !studentsRaw) return;
    if (/total/i.test(roomNo)) return;
    if (!roomNo) { errors.push(`Row ${rowNo}: room number is missing.`); return; }
    const students = parseInt(studentsRaw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(students) || students <= 0) { errors.push(`Row ${rowNo}: Room ${roomNo} needs a number of students.`); return; }
    const invRaw = cInv >= 0 ? (cells[cInv] || '').trim() : '';
    const invigilators = invRaw ? parseInt(invRaw, 10) : undefined;
    if (invRaw && (!Number.isFinite(invigilators) || (invigilators as number) < 1 || (invigilators as number) > 20)) {
      errors.push(`Row ${rowNo}: invigilators "${invRaw}" for Room ${roomNo} should be 1–20, or left blank.`);
      return;
    }
    const same = rooms.find(r => r.roomNo.toLowerCase() === roomNo.toLowerCase());
    if (same) {
      same.students += students;
      if (invigilators) same.invigilators = (same.invigilators || 0) + invigilators;
      warnings.push(`Room ${roomNo} is listed twice; students added up (${same.students}).`);
    } else {
      rooms.push({ roomNo, students, invigilators, details: '' });
    }
  });
  return { rooms, errors, warnings, hasDateOrShift };
};

export const simpleRoomsTemplateCsv = () =>
  [SIMPLE_ROOMS_HEADER.join(','), '2,18,', '10,80,', '23,37,', '27+28,53,3'].join('\n') + '\n';
