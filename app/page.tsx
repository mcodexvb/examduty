"use client";
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Calendar, Users, Printer, Trash2, Plus, Search, Filter, X, ChevronDown, Clock, Building2, UserCircle2, User, AlertCircle, ClipboardList, DoorOpen, UserCheck, GripVertical, History, LayoutDashboard, TrendingUp, Share2, Copy, Check, Info, Shield, ArrowLeftRight, Upload, Download, FileUp, Repeat, CalendarOff, ArrowUpNarrowWide, ArrowDownWideNarrow } from 'lucide-react';
import { getRoomInfo, formatFloor, setActiveRooms } from '@/lib/rooms';
import { CollegeSettings, DEFAULT_SETTINGS, normalizeSettings } from '@/lib/settings';
import { getLocalSettings, saveLocalSettings } from '@/lib/settings-local';
import { can, Role, ROLES, ROLE_LABELS, AppUser } from '@/lib/roles';
import { runSmartFill, buildAffinity, SmartFillReport } from '@/lib/smart-fill';
import { parseRoomPlan, suggestInvigilators, roomPlanTemplateCsv, PlannedRoom, ShiftPlan } from '@/lib/room-plan';
import { Faculty, Room, InvigilatorSlot, DragItem, DutyAssignment, ShiftData, AvoidPair } from '@/lib/types';
import { saveDutyAssignment, getDutyAssignmentByDate, updateDutyCounts, initializeFacultyData, getAllFaculty, getDutyHistoryByFaculty, getAllDutyAssignments, getAllDutyHistory, resetDutyCountsForDate, resetAllDutyCounts, exportBackupData, importBackupData, deleteDutyAssignment, clearAllDutyAssignments, replaceFacultyData, updateFacultyRecord, syncFacultyMetadataFromSeed, isFacultyRetiredOn, getAvoidPairs, saveAvoidPairs, isAvoidPair } from '@/lib/db-utils';

type ViewMode = 'roster' | 'directory' | 'dashboard' | 'about';
type FacultySortBy = 'name' | 'department' | 'designation' | 'dutyCount' | 'fid' | 'shift';
type SortOrder = 'asc' | 'desc';
type BlobSyncStatus = {
  state: 'idle' | 'syncing' | 'synced' | 'error' | 'disabled';
  message: string;
  at?: string;
};
type CommitteeKey = 'university' | 'college';
type ExamCommitteesState = {
  university: { convenor: string; members: string[] };
  college: { convenor: string; members: string[] };
  ntsNote: string;
};
type BackupMeta = Partial<Record<BackupSection, string>>;
const DRAFT_KEY_PREFIX = 'vic_duty_draft_';
// Version of the shared data this browser last loaded; sent with each save so the
// server can refuse a save that would overwrite someone else's newer changes.
const CLOUD_VERSION_KEY = 'vic_cloud_version';
const getCloudVersion = (): number | undefined => {
  if (typeof window === 'undefined') return undefined;
  const v = Number(localStorage.getItem(CLOUD_VERSION_KEY));
  return Number.isFinite(v) && localStorage.getItem(CLOUD_VERSION_KEY) !== null ? v : undefined;
};
const setCloudVersion = (v: unknown) => {
  if (typeof v === 'number' && Number.isFinite(v)) localStorage.setItem(CLOUD_VERSION_KEY, String(v));
};
const BLOB_BACKUP_API = '/api/blob-backup';
type BackupSection = 'duties' | 'history' | 'faculty';
const BACKUP_META_KEY = 'vic_blob_backup_meta';
const EXAM_COMMITTEES_KEY = 'vic_exam_committees';
// The faculty list is never bundled into the page (the built files are public);
// it comes from the server after sign-in, or from a restored backup.
// Other colleges set NEXT_PUBLIC_START_EMPTY=1 so they don't start with
// Victoria Institution's sample exam committees on the About page.
const START_EMPTY = process.env.NEXT_PUBLIC_START_EMPTY === '1';
const SEED_FACULTY: Faculty[] = [];
const DEFAULT_SHIFT_DURATION_HOURS = 3;
const NTS_STAFF_OPTIONS = [
  { name: 'Sri. Amit Basak', designation: 'Clerk' },
  { name: 'Smt. Sayani Barua', designation: 'Clerk' },
  { name: 'Sri. Asit Mondal', designation: 'Bearer' },
  { name: 'Sri Shyamal Kumar Rai', designation: 'Guard' },
  { name: 'Sri Iqbal Khan', designation: 'Guard' },
  { name: 'Sri Naresh Das', designation: 'Laboratory Attendant' },
  { name: 'Sri Sanjoy Seal', designation: 'Laboratory Attendant' },
  { name: 'Sri Dipak Das', designation: 'Peon / Bearer' },
  { name: 'Sri Arup Home Roy', designation: 'Clerk' },
  { name: 'Smt Chhanda Das', designation: 'Peon / Bearer' },
  { name: 'Sri Shib Shankar Oraon', designation: 'Guard' },
  { name: 'Sri Surajit Mandal', designation: 'Guard' },
  { name: 'Sri Keshab Das', designation: 'Sweeper' },
  { name: 'Smt Subarna Baidya (Saha)', designation: 'Laboratory Attendant' },
  { name: 'Sri Hrishikesh Chowdhuri', designation: 'Laboratory Attendant' },
  { name: 'Sri Sibam Pal', designation: 'Laboratory Attendant' },
  { name: 'Sri Nishikanta Mondal', designation: 'Laboratory Attendant' },
  { name: 'Sri Tapan Podder', designation: 'Laboratory Attendant' },
  { name: 'Sri Sudha Sindhu Mondal', designation: 'Library Clerk' },
  { name: 'Sri Partha Giri', designation: 'Library Bearer' },
  { name: 'Sri Mahadeb Pandit', designation: 'Laboratory Attendant' },
  { name: 'Smt. Mina Sur', designation: 'Library Attendant' },
  { name: 'Smt Jhuma Banerjee', designation: 'NCC Clerk' },
  { name: "Smt. Shreya Sengupta", designation: "Typist at Teacher in Charge's Office" },
  { name: 'Saiful Islam', designation: 'Clerk' },
  { name: 'Smt Sohita Roy', designation: 'Library Clerk' },
  { name: 'Sri Subhendra Kr Pandit', designation: 'Library Assistant' }
] as const;
const WEEKDAY_OPTIONS = [
  { label: 'Monday', value: 'monday', short: 'Mon' },
  { label: 'Tuesday', value: 'tuesday', short: 'Tue' },
  { label: 'Wednesday', value: 'wednesday', short: 'Wed' },
  { label: 'Thursday', value: 'thursday', short: 'Thu' },
  { label: 'Friday', value: 'friday', short: 'Fri' },
  { label: 'Saturday', value: 'saturday', short: 'Sat' },
  { label: 'Sunday', value: 'sunday', short: 'Sun' }
] as const;
const WEEKDAY_ALIASES: Record<string, string> = {
  mon: 'monday',
  monday: 'monday',
  tue: 'tuesday',
  tues: 'tuesday',
  tuesday: 'tuesday',
  wed: 'wednesday',
  wednesday: 'wednesday',
  thu: 'thursday',
  thur: 'thursday',
  thurs: 'thursday',
  thursday: 'thursday',
  fri: 'friday',
  friday: 'friday',
  sat: 'saturday',
  saturday: 'saturday',
  sun: 'sunday',
  sunday: 'sunday'
};

const parseFidDays = (value: string): string[] => {
  if (!value) return [];
  const parts = value
    .split(',')
    .map(p => p.trim().toLowerCase())
    .filter(Boolean)
    .map(p => WEEKDAY_ALIASES[p] || p)
    .filter(p => WEEKDAY_OPTIONS.some(option => option.value === p));
  return Array.from(new Set(parts));
};

const formatFidDays = (days: string[]) =>
  days
    .map(day => WEEKDAY_OPTIONS.find(option => option.value === day)?.label || day)
    .join(', ');

const parseUnavailableDates = (value: string): string[] => {
  if (!value) return [];
  const parts = value
    .split(',')
    .map(p => p.trim())
    .filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p));
  return Array.from(new Set(parts)).sort();
};

const formatUnavailableDates = (dates: string[]) => Array.from(new Set(dates)).sort().join(', ');
const normalizeShiftDurationHours = (value: unknown): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_SHIFT_DURATION_HOURS;
  return Number(parsed.toFixed(2));
};

const getShiftDurationHours = (shift?: ShiftData): number =>
  normalizeShiftDurationHours(shift?.durationHours);

const getRoomDutyHours = (room: Room, shiftDurationHours: number): number =>
  normalizeShiftDurationHours(room.dutyHours ?? shiftDurationHours);

const normalizeRoomsForHours = (
  rooms: Room[],
  roomwiseHoursEnabled: boolean,
  shiftDurationHours: number
): Room[] => rooms.map(room => ({
  ...room,
  dutyHours: roomwiseHoursEnabled
    ? getRoomDutyHours(room, shiftDurationHours)
    : undefined
}));

const parseISODateLocal = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return null;
  // Noon avoids DST edge-case shifts around midnight.
  return new Date(year, month - 1, day, 12, 0, 0, 0);
};

const formatISODateLocal = (
  value: string,
  locale: string,
  options?: Intl.DateTimeFormatOptions
): string => {
  const date = parseISODateLocal(value);
  if (!date) return value;
  return date.toLocaleDateString(locale, options);
};

const formatRosterHeadingDate = (value: string): string => {
  const date = parseISODateLocal(value);
  if (!date) return value;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  return `${dd}.${mm}.${yyyy} (${weekday})`;
};

const normalizeCurriculum = (value: string | undefined): 'CCF' | 'CBCS' => {
  const raw = (value || '').trim().toUpperCase();
  if (raw === 'CBCS' || raw === 'UNDER CBCS') return 'CBCS';
  return 'CCF';
};

const normalizeFacultyShift = (value: unknown): '' | 'Morning' | 'Day' => {
  if (typeof value !== 'string') return '';
  const raw = value.trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'morning' || raw === 'forenoon' || raw === 'am') return 'Morning';
  if (raw === 'day' || raw === 'afternoon' || raw === 'pm') return 'Day';
  return '';
};

const normalizeNameKey = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');

const buildNameBigrams = (value: string): Set<string> => {
  const text = normalizeNameKey(value).replace(/\s+/g, '');
  const out = new Set<string>();
  for (let i = 0; i < text.length - 1; i += 1) {
    out.add(text.slice(i, i + 2));
  }
  return out;
};

const getNameSimilarity = (a: string, b: string): number => {
  const left = normalizeNameKey(a);
  const right = normalizeNameKey(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.startsWith(right) || right.startsWith(left)) return 0.9;

  const leftBigrams = buildNameBigrams(left);
  const rightBigrams = buildNameBigrams(right);
  if (!leftBigrams.size || !rightBigrams.size) return 0;

  let overlap = 0;
  leftBigrams.forEach(bg => {
    if (rightBigrams.has(bg)) overlap += 1;
  });
  return (2 * overlap) / (leftBigrams.size + rightBigrams.size);
};

const suggestClosestFacultyName = (name: string, options: string[]): string => {
  if (!options.length) return '';
  let bestName = '';
  let bestScore = 0;
  options.forEach(option => {
    const score = getNameSimilarity(name, option);
    if (score > bestScore) {
      bestScore = score;
      bestName = option;
    }
  });
  return bestScore >= 0.42 ? bestName : '';
};

const collectUnmatchedDutyNames = (duties: DutyAssignment[], facultyNames: string[]): string[] => {
  const nameLookup = new Map(facultyNames.map(name => [normalizeNameKey(name), name]));
  const unknown = new Set<string>();
  const collectName = (rawValue?: string | null) => {
    const value = (rawValue || '').trim();
    if (!value) return;
    if (nameLookup.has(normalizeNameKey(value))) return;
    unknown.add(value);
  };

  duties.forEach(assignment => {
    if (assignment.shiftMode !== 'afternoon' && assignment.shift1) {
      collectName(assignment.shift1.supervisor);
      assignment.shift1.rooms.forEach(room => room.slots.forEach(slot => collectName(slot.facultyName)));
    }
    if (assignment.shiftMode !== 'forenoon' && assignment.shift2) {
      collectName(assignment.shift2.supervisor);
      assignment.shift2.rooms.forEach(room => room.slots.forEach(slot => collectName(slot.facultyName)));
    }
  });
  return Array.from(unknown);
};

type DutyNameOccurrence = {
  date: string;
  shift: 1 | 2;
  role: 'supervisor' | 'invigilator';
  roomNo?: string;
};

const collectDutyNameOccurrences = (
  duties: DutyAssignment[],
  unmatchedNames: string[]
): Record<string, DutyNameOccurrence[]> => {
  const unmatchedByKey = new Map<string, string>();
  unmatchedNames.forEach(name => unmatchedByKey.set(normalizeNameKey(name), name));
  const result: Record<string, DutyNameOccurrence[]> = {};

  const pushOccurrence = (
    rawName: string | null | undefined,
    occurrence: DutyNameOccurrence
  ) => {
    const key = normalizeNameKey(rawName || '');
    const canonical = unmatchedByKey.get(key);
    if (!canonical) return;
    if (!result[canonical]) result[canonical] = [];
    result[canonical].push(occurrence);
  };

  duties.forEach(assignment => {
    if (assignment.shiftMode !== 'afternoon' && assignment.shift1) {
      pushOccurrence(assignment.shift1.supervisor, {
        date: assignment.date,
        shift: 1,
        role: 'supervisor'
      });
      assignment.shift1.rooms.forEach(room => {
        room.slots.forEach(slot => {
          pushOccurrence(slot.facultyName, {
            date: assignment.date,
            shift: 1,
            role: 'invigilator',
            roomNo: room.roomNo || undefined
          });
        });
      });
    }
    if (assignment.shiftMode !== 'forenoon' && assignment.shift2) {
      pushOccurrence(assignment.shift2.supervisor, {
        date: assignment.date,
        shift: 2,
        role: 'supervisor'
      });
      assignment.shift2.rooms.forEach(room => {
        room.slots.forEach(slot => {
          pushOccurrence(slot.facultyName, {
            date: assignment.date,
            shift: 2,
            role: 'invigilator',
            roomNo: room.roomNo || undefined
          });
        });
      });
    }
  });

  return result;
};

const applyDutyNameMappings = (
  duties: DutyAssignment[],
  facultyNames: string[],
  mapping: Record<string, string>
): DutyAssignment[] => {
  const lookupByNormalized = new Map(facultyNames.map(name => [normalizeNameKey(name), name]));
  const mappingByNormalized = new Map(
    Object.entries(mapping)
      .filter(([, to]) => Boolean((to || '').trim()))
      .map(([from, to]) => [normalizeNameKey(from), (to || '').trim()])
  );
  const resolveName = (value?: string | null): string | null => {
    const raw = (value || '').trim();
    if (!raw) return null;
    const normalized = normalizeNameKey(raw);
    return mappingByNormalized.get(normalized) || lookupByNormalized.get(normalized) || raw;
  };

  return duties.map(assignment => ({
    ...assignment,
    shift1: assignment.shift1
      ? {
          ...assignment.shift1,
          supervisor: resolveName(assignment.shift1.supervisor) || '',
          rooms: assignment.shift1.rooms.map(room => ({
            ...room,
            slots: room.slots.map(slot => ({
              ...slot,
              facultyName: resolveName(slot.facultyName)
            }))
          }))
        }
      : assignment.shift1,
    shift2: assignment.shift2
      ? {
          ...assignment.shift2,
          supervisor: resolveName(assignment.shift2.supervisor) || '',
          rooms: assignment.shift2.rooms.map(room => ({
            ...room,
            slots: room.slots.map(slot => ({
              ...slot,
              facultyName: resolveName(slot.facultyName)
            }))
          }))
        }
      : assignment.shift2
  }));
};

const getFacultyShiftLabel = (faculty?: Faculty | null): '' | 'Morning' | 'Day' =>
  normalizeFacultyShift(faculty?.facultyShift);

const isMorningFaculty = (faculty?: Faculty | null): boolean =>
  getFacultyShiftLabel(faculty) === 'Morning';

const ABOUT_SECTIONS = {
  quickStart: [
    {
      step: 1,
      title: 'Choose Your Date & Exam Details',
      what: 'Select the examination date and configure exam context (Course, Semester, Year, Curriculum)',
      how: 'Navigate to Duty Roster → Pick date from calendar → Fill in course (e.g., B.A./B.Sc.), semester (e.g., SEM V), year, and curriculum type',
      why: 'This information appears on the printed roster header and helps organize your duty records chronologically'
    },
    {
      step: 2,
      title: 'Configure Shift Mode',
      what: 'Decide if you need Forenoon only, Afternoon only, or Both shifts',
      how: 'Click the shift mode dropdown → Select "Both", "Forenoon", or "Afternoon" based on exam schedule',
      why: 'This controls which supervisor fields and room sections appear, preventing confusion about which shifts need coverage'
    },
    {
      step: 3,
      title: 'Assign Shift Supervisors',
      what: 'Designate the overall supervisor for each active shift',
      how: 'Use the Supervisor dropdown for each active shift → Select from available faculty → The system auto-filters faculty based on their FID days and unavailable dates',
      why: 'Supervisors are accountable for the entire shift, so they should be assigned before distributing room-level responsibilities'
    },
    {
      step: 4,
      title: 'Create Room Blocks',
      what: 'Define examination rooms with student count and required invigilators',
      how: 'Click "+ Add Room" → Enter room number → Input student count → Specify how many invigilators needed (typically 1-2 per room) → Repeat for each room',
      why: 'This creates the structure before you fill slots, making it clear how many faculty members you need to assign'
    },
    {
      step: 5,
      title: 'Assign Invigilators to Rooms',
      what: 'Fill each invigilator slot with available faculty members',
      how: 'Desktop: Drag faculty names from the Available Faculty panel and drop into room slots. Mobile/Tablet: Click a slot → Select from dropdown → The system shows only available faculty (filtering out those on FID leave or marked unavailable for that date)',
      why: 'This is the core duty allocation step where you distribute examination responsibilities fairly across available staff'
    },
    {
      step: 6,
      title: 'Validate Completion',
      what: 'Verify all required slots are filled before saving',
      how: 'Check the Roster Summary panel → It shows Filled/Total counts for each shift → Look for any red/unfilled indicators → Review the Duty Count Preview to ensure fair distribution',
      why: 'Catching missing assignments now prevents printing incomplete rosters or having to reassign at the last minute'
    },
    {
      step: 7,
      title: 'Save and Generate Output',
      what: 'Persist your roster and create printable/shareable versions',
      how: 'Click "Save & Print" button → This saves to local storage and opens preview mode → From preview: Print directly (Ctrl+P), Download as PDF, Download as Word (.docx), or Share via system share sheet',
      why: 'Saving locks the duty assignment in the system, updates duty counts for fairness tracking, and enables professional output formats'
    },
  ],
  
  dutyRosterModule: {
    overview: 'The Duty Roster is your primary workspace for creating examination duty assignments. It handles date-specific rosters with intelligent faculty filtering and real-time validation.',
    
    features: [
      {
        name: 'Smart Date Selection',
        description: 'Choose any examination date from an integrated calendar picker. The system automatically loads any previously saved roster for that date, or starts fresh if it\'s a new assignment.',
        usage: 'Click the date field → Calendar opens → Select date → Previously saved data loads automatically (if exists)'
      },
      {
        name: 'Exam Context Configuration',
        description: 'Course, Semester, Year, and Curriculum fields provide essential context that appears on the printed roster header.',
        usage: 'Fill in text fields or use dropdowns (if pre-configured). Example: Course = "B.A. / B.Sc. / B.Com.", Semester = "SEM V", Year = "2025", Curriculum = "Under CCF"'
      },
      {
        name: 'Flexible Shift Management',
        description: 'Handle single-shift or dual-shift examination schedules. Each shift has its own supervisor and room set.',
        usage: 'Shift Mode dropdown offers: "Both" (default, shows forenoon + afternoon), "Forenoon" (morning only), "Afternoon" (afternoon only). Each shift allows custom time labels (e.g., "Morning 10 AM Onwards")'
      },
      {
        name: 'Availability-Aware Faculty Filtering',
        description: 'Faculty members appear in the Available Faculty list only if they meet two criteria: (1) The exam date matches one of their FID working days, AND (2) The date is not in their unavailable dates list.',
        usage: 'The Available Faculty panel automatically updates when you change dates. Faculty in red or grayed out are unavailable for the selected date. Check Faculty Directory to modify FID days or unavailable dates if needed.'
      },
      {
        name: 'Drag-and-Drop Assignment (Desktop)',
        description: 'On larger screens, you can drag faculty names directly from the Available Faculty panel into room invigilator slots.',
        usage: 'Click and hold a faculty name → Drag to a room slot → Release to assign. Slots show faculty short names. You can drag from Available Faculty or reorder between slots.'
      },
      {
        name: 'Dropdown Assignment (Mobile/Compact)',
        description: 'On smaller screens or when drag-drop is impractical, each slot becomes a dropdown selector.',
        usage: 'Tap an empty slot → Dropdown shows available faculty → Select name → It fills the slot. To remove, select the empty option in dropdown or click the X button.'
      },
      {
        name: 'Repeat Duty Control',
        description: 'By default, the system prevents assigning the same faculty to multiple slots on the same date. You can override this if needed.',
        usage: 'Toggle "Allow Repeat Duty" checkbox if you need to assign someone multiple times (e.g., in understaffed scenarios). When disabled, selecting a faculty member in one slot removes them from other dropdowns.'
      },
      {
        name: 'Real-Time Roster Summary',
        description: 'The Roster Summary panel shows completion status for each shift and warns about unfilled slots.',
        usage: 'View at any time during assignment. Shows: Supervisor status (assigned/missing), Room count, Filled slots / Total slots. Red indicators highlight problems.'
      },
      {
        name: 'Duty Count Preview Integration',
        description: 'While assigning, you can see how many duties each faculty member has accumulated across all saved rosters.',
        usage: 'Check the "Duty Count Preview" panel in the sidebar. Faculty with higher duty counts appear at the top. Use this to distribute fairly and avoid overloading certain individuals.'
      },
      {
        name: 'Draft Auto-Save',
        description: 'Your work is continuously saved as a draft in browser local storage, even before you click "Save & Print".',
        usage: 'Just fill in fields and assign faculty. If you navigate away or close the tab, your progress is preserved. Return to the same date to continue where you left off.'
      },
      {
        name: 'Save & Print Workflow',
        description: 'When you click "Save & Print", the system permanently saves the roster, updates duty counts, syncs to cloud (if configured), and opens print preview.',
        usage: 'Click "Save & Print" → Roster saved → Preview opens with multiple export options (Print, PDF, Word, Share, Copy Image) → Close preview returns to editing mode'
      },
    ],
    
    tips: [
      'Fill supervisors first — it sets the accountability structure before distributing room duties',
      'Use Duty Count Preview to identify faculty who need more assignments and achieve fair distribution',
      'If a faculty member should be available but isn\'t showing, check Faculty Directory → their FID days may not include the exam date, or they may be marked unavailable',
      'On mobile, landscape orientation provides more room for comfortable editing',
      'Save frequently if working on complex rosters with many rooms — though drafts auto-save, explicit saves create permanent records',
    ]
  },
  
  facultyDirectoryModule: {
    overview: 'The Faculty Directory is your master database of all staff members. It stores personal details, availability patterns, and is the source of truth for the entire duty roster system.',
    
    features: [
      {
        name: 'Faculty Profile Management',
        description: 'Each faculty record contains: ID (unique identifier), Full Name, Short Name (for compact display on rosters), Designation (e.g., Professor, SACT-I), Department (e.g., Bengali, English), Gender (Male/Female), FID Days (working days), Unavailable Dates (specific days off), and Duty Count (auto-tracked).',
        usage: 'Click any faculty row → Side panel opens with all fields editable → Make changes → Click "Update Faculty" to save'
      },
      {
        name: 'Search and Filter',
        description: 'Quickly locate faculty using text search or department filter.',
        usage: 'Search box: Type any part of name, ID, or designation → Results filter in real-time. Department dropdown: Select "All" or specific department → List narrows to that department only.'
      },
      {
        name: 'Sorting Options',
        description: 'Sort faculty list by Name, Department, Designation, Duty Count, or Faculty ID in ascending/descending order.',
        usage: 'Click column headers or use "Sort by" dropdown → Choose field → Click again to reverse order. Use "Duty Count" sorting to identify who has the most/least duties.'
      },
      {
        name: 'FID (Fixed Institutional Days) Configuration',
        description: 'FID defines which weekdays a faculty member is normally available for work. This is the primary availability filter used throughout the system.',
        usage: 'In edit panel → FID field shows multi-select dropdown → Check all applicable days (Monday, Tuesday, etc.) → System interprets commas or multi-selection → Invalid entries are ignored. Example: "Monday, Wednesday, Friday" means faculty is only available on those days.'
      },
      {
        name: 'Unavailable Dates Management',
        description: 'Mark specific dates when a faculty member cannot be assigned duties (leave, medical, personal commitments).',
        usage: 'Edit panel → Unavailable Dates field → Click to open date picker → Select date(s) → Dates appear as removable chips → Click X on chip to remove a date. Dates must be in YYYY-MM-DD format. Use calendar picker to avoid typing errors.'
      },
      {
        name: 'Short Name Display',
        description: 'Short names (e.g., "Tapasi B" instead of "Tapasi Bandyopadhyay") keep printed rosters clean and readable.',
        usage: 'Edit a faculty → Short Name field → Enter abbreviated version → This appears on all printed rosters and room assignments'
      },
      {
        name: 'Duty Count Tracking',
        description: 'The system automatically increments each faculty\'s duty count when you save a roster. This powers fairness analysis.',
        usage: 'Read-only field visible in faculty details. Updated automatically when rosters are saved. Reset via Dashboard → Reset Operations if you need to clear counts (e.g., start of new semester).'
      },
      {
        name: 'Bulk Faculty Import',
        description: 'Replace entire faculty list by uploading a JSON file with validated structure.',
        usage: 'Dashboard → Operations → Upload Faculty JSON → Select .json file → System validates structure → Imports if valid, rejects if malformed. Download current faculty JSON first as template.'
      },
      {
        name: 'Faculty JSON Download',
        description: 'Export current faculty data as JSON for backup, editing externally, or sharing.',
        usage: 'Dashboard → Operations → Download Faculty JSON → File downloads with all current faculty records in JSON array format'
      },
    ],
    
    tips: [
      'Set FID days accurately for each faculty — this is critical for correct availability filtering in Duty Roster',
      'Use Short Names consistently (e.g., "FirstName L" format) for professional-looking rosters',
      'Update Unavailable Dates proactively when faculty inform you of planned leaves',
      'Keep a backup of Faculty JSON before doing bulk operations or major edits',
      'Gender field is tracked but currently not used in assignment logic — it may support gender-balanced duty allocation in future versions',
    ]
  },
  
  dashboardModule: {
    overview: 'The Dashboard provides oversight, analytics, and administrative operations. Use it to monitor duty distribution fairness, access saved rosters, and perform system maintenance.',
    
    features: [
      {
        name: 'Key Metrics Cards',
        description: 'Four summary cards show: (1) Saved Duty Dates (count of rosters), (2) Total Duty Entries (count of filled duties, including supervisors and invigilators), (3) Faculty Assigned (unique faculty who have at least one saved duty), (4) Duty Fairness Score (0-100%, higher is more equitable distribution).',
        usage: 'View at a glance when you open Dashboard. Click through to details if needed. Fairness Score requires minimum 20 duty entries to calculate reliably.'
      },
      {
        name: 'Saved Dates List',
        description: 'See all saved duty rosters chronologically with completion status, shift info, and quick actions.',
        usage: 'Each card shows: Date, Shift Mode, Filled/Total duty count, Progress bar. Filled Duties includes both supervisors and invigilators. Click card to load that roster in Duty Roster view. Use Share button to open preview for that date. Use Delete button to remove a saved roster (prompts confirmation).'
      },
      {
        name: 'Duty Count Preview',
        description: 'Bar chart visualization showing how many duties each faculty member has been assigned, sorted by count (highest to lowest by default).',
        usage: 'Scroll through list to see full distribution. Longer bars = more duties. Use this to identify overloaded faculty or those who need more assignments. Click a name (if implemented) to see duty history for that person.'
      },
      {
        name: 'Date vs Duty Entries',
        description: 'Shows duty volume by exam date for recent saved rosters.',
        usage: 'Timeline bar chart by date and filled duty count. Use it to spot high-load dates and compare assignment intensity across the exam period.'
      },
      {
        name: 'Highest Duty Holders',
        description: 'Top 10 faculty ranked by duty count with detailed breakdown.',
        usage: 'Table shows Name, Department, Duty Count. Quickly spot who carries the heaviest load. Consider rotating duties if certain individuals dominate the list.'
      },
      {
        name: 'Reset Operations',
        description: 'Clear duty counts or entire rosters. Two scopes: (1) Reset one specific date, (2) Reset all duty counts globally.',
        usage: 'Reset Duty Counts for a Date: Enter date → Click "Reset Counts for Date" → Only that date\'s duty tallies are recalculated. Reset All Duty Counts: Click "Reset All Duty Counts" → All faculty duty counts set to zero (prompts confirmation). Use these when starting a new academic term or correcting errors.'
      },
      {
        name: 'Backup and Restore',
        description: 'Full system backup includes duties, history, and faculty data in a single JSON file.',
        usage: 'Download Backup: Click "Download Backup" → JSON file downloads with timestamp. Restore Backup: Click file input → Select backup JSON → Confirm replacement. If duty names do not match faculty names (e.g., OCR issues), the app opens a mapping step so unmatched names can be resolved by date, shift, role, and room before final restore.'
      },
      {
        name: 'Cloud Sync Status (Vercel Blob)',
        description: 'If configured, the app syncs data to Vercel Blob storage for cloud backup and cross-device access.',
        usage: 'Status indicator shows: Idle (waiting), Syncing (in progress), Synced (success), Error (failed), Disabled (not configured). Automatic sync happens after saves. Check settings if sync repeatedly fails.'
      },
    ],
    
    tips: [
      'Review Fairness Score regularly — if it\'s low (<70%), actively assign duties to under-utilized faculty in upcoming rosters',
      'Use "Share" button from saved dates to quickly generate and distribute rosters without opening Duty Roster view',
      'Take a backup before running any reset operation or importing data — this is your safety net',
      'If Duty Count Preview shows imbalance, prioritize lower-count faculty when creating new rosters',
      'Use Date vs Duty Entries to identify high-load dates and proactively rebalance upcoming rosters',
    ]
  },
  
  advancedFeatures: [
    {
      name: 'Theme Customization',
      description: 'Choose from seven visual themes: Light, Dark, Nord, Forest, Solar, Cool, and Latte.',
      usage: 'Theme dropdown in top-right corner of any view → Select theme → Applies instantly across entire app → Preference is saved in browser'
    },
    {
      name: 'Print Preview Features',
      description: 'Preview mode offers multiple export formats beyond basic printing.',
      usage: 'After clicking "Save & Print": (1) Print - browser print dialog, (2) Download PDF - generates PDF file, (3) Download Word - creates .docx file, (4) Share - uses device share sheet to send via email/messaging, (5) Copy Image - copies roster as image to clipboard'
    },
    {
      name: 'Multi-Date Export',
      description: 'Export rosters for multiple dates at once (for reporting or archival).',
      usage: 'Dashboard → Export options (if visible) → Choose date range or select "All Dates" → Download combined report'
    },
    {
      name: 'Responsive Design',
      description: 'Interface adapts to screen size: Desktop uses drag-drop, tablets use hybrid, mobile uses dropdowns.',
      usage: 'No configuration needed — system detects screen width and enables appropriate interaction mode. Portrait vs landscape affects available space.'
    },
    {
      name: 'Keyboard Shortcuts',
      description: 'Navigate faster using keyboard (desktop only).',
      usage: 'Press Ctrl+P (or Cmd+P) in preview to print directly. Use Tab to move between form fields. Press Enter to confirm modals.'
    },
  ],
  
  bestPractices: [
    'Update FID and Unavailable Dates Weekly: Establish a routine (e.g., every Monday) to review and update faculty availability. This prevents last-minute surprises when creating rosters.',
    
    'Assign Duties Two Weeks in Advance: Give faculty adequate notice. Create rosters at least 14 days before examination dates whenever possible.',
    
    'Use Short Names Consistently: Adopt a standard format (e.g., "FirstName L" where L is last initial) for all faculty. This keeps printed rosters clean and professional.',
    
    'Monitor Fairness Score Monthly: Set a target fairness score (e.g., >80%) and review it monthly. If it drops, actively rebalance by assigning duties to under-utilized faculty.',
    
    'Backup Before Major Operations: Before importing faculty JSON, resetting counts, or clearing data, always download a backup. Store backups in a secure location.',
    
    'Fill Supervisors Before Invigilators: This workflow ensures accountability is set early and helps you think through shift logistics before distributing room-level duties.',
    
    'Check Duty Count Before Assigning: Before creating a new roster, glance at Duty Count Preview to identify who needs more assignments. Prioritize those with lower counts.',
    
    'Validate Before Printing: Use Roster Summary to confirm all supervisors and slots are filled. Never print incomplete rosters — it creates confusion and extra work.',
    
    'Communicate Changes Promptly: If you modify a saved roster, inform affected faculty immediately. Use the Share feature to distribute updated rosters quickly.',
    
    'Leverage Cloud Sync: If Vercel Blob is configured, ensure it syncs successfully after major saves. This provides disaster recovery and cross-device access.',
  ],
  
  troubleshooting: [
    {
      problem: 'Faculty member not appearing in Available Faculty',
      solution: 'Check: (1) Is the exam date one of their FID days? (2) Is the date in their Unavailable Dates list? (3) Go to Faculty Directory → Edit the person → Verify FID includes the needed day → Remove date from unavailable if it was added by mistake'
    },
    {
      problem: 'Drag-and-drop not working',
      solution: 'This is a desktop-only feature. On mobile/tablet, use dropdown selectors instead. If on desktop and still not working, try: (1) Refresh page, (2) Check browser compatibility (modern Chrome/Firefox/Safari/Edge work best), (3) Switch to dropdown mode if issue persists'
    },
    {
      problem: 'Duty counts not updating',
      solution: 'Duty counts only update when you click "Save & Print", not on draft saves. If you saved but counts didn\'t change: (1) Refresh page and check again, (2) Verify the roster was actually saved (check Dashboard Saved Dates), (3) Try re-saving the roster'
    },
    {
      problem: 'Cloud sync failing',
      solution: 'Check sync status indicator. If "Disabled" — Vercel Blob is not configured for this deployment. If "Error" — check browser console for details, verify network connection, contact system administrator if it persists. Local storage still works even if cloud sync fails.'
    },
    {
      problem: 'Cannot delete a saved roster',
      solution: 'From Dashboard Saved Dates → Click the roster card → Click Delete button (trash icon) → Confirm deletion. If delete button is missing, you may need administrator privileges (check with system maintainer).'
    },
    {
      problem: 'PDF/Word download not working',
      solution: 'Ensure you\'re in Print Preview mode (click "Save & Print" first). Check browser popup blocker settings — downloads may be blocked. Try using a different browser. If still failing, use the Print option and save as PDF from print dialog.'
    },
    {
      problem: 'Faculty import JSON rejected',
      solution: 'The JSON must be a valid array of faculty objects. Download current Faculty JSON as a template. Ensure: (1) Valid JSON syntax (use a JSON validator), (2) Each faculty has required fields (id, name, department, designation), (3) FID days use correct weekday names, (4) Dates are YYYY-MM-DD format'
    },
    {
      problem: 'Fairness Score shows "--"',
      solution: 'Fairness Score requires at least 20 total duty entries to calculate. Create more rosters until you reach this threshold. The score becomes reliable once you have enough data points for statistical analysis.'
    },
    {
      problem: 'Lost data after browser crash',
      solution: 'Data is stored in browser local storage. If browser crashed: (1) Reopen app — drafts should auto-restore, (2) Check Dashboard to see last saved rosters, (3) If data is truly lost, restore from last backup JSON (if you have one), (4) Going forward, enable cloud sync and/or backup more frequently'
    },
    {
      problem: 'Cannot assign same faculty to multiple rooms',
      solution: 'By default, the system prevents repeat assignments for fairness. If you intentionally need to assign someone multiple times (e.g., emergency coverage), toggle "Allow Repeat Duty" checkbox in Duty Roster view.'
    },
  ],

  examCommittees: {
    university: {
      convenor: 'Sri. Arijit Baidya',
      members: [
        'Dr. Suchismita Khanra',
        'Md. Jiaul Anam Molla',
        'Smt. Madhulina Das',
        'Smt. Dipanjana Sinha',
        'Dr. Indrani Mukherjee',
        'Sri. Basudev Siddhya',
        'Sri Pramod Lama',
        'Sri Krishna Sarkar',
        'Dr. Basari Halder',
        'Sri Saroj Das',
        'Sri Nandan Saha',
        'Sri Asish Moktan',
        'Dr. Rajkumar Bhattacharya',
        'Sri Amit Basak (NTS)'
      ]
    },
    college: {
      convenor: 'Dr. Mousumi Dasgupta and Aditya Sarkar (Joint convenor)',
      members: [
        'Dr. Arpita Mukherjee',
        'Dr. Paramita Ray Biswas',
        'Dr. Rajendra Yonzone',
        'Dr. Anuva Samanta',
        'Dr. Devleena Majumder',
        'Dr. Mainul Hossain',
        'Md. Saiful Islam (NTS)'
      ]
    },
    ntsNote: 'NTS stands for Non Teaching Staff.'
  },
  
  technicalDetails: {
    storage: 'All data is stored in browser local storage (IndexedDB or localStorage depending on browser). Optional cloud sync to Vercel Blob if configured by administrator.',
    dataStructure: 'Three main data stores: (1) Duties (saved rosters), (2) History (individual faculty assignments), (3) Faculty (master profile list). Each is backed up independently.',
    compatibility: 'Works in modern browsers: Chrome 90+, Firefox 88+, Safari 14+, Edge 90+. Requires JavaScript enabled. No server required for core functionality (works offline).',
    performance: 'Optimized for up to 500 faculty members and 1000 saved duty rosters. Large datasets may experience slower load times on older devices.',
    security: 'Data is stored locally on your device. Cloud sync (if enabled) uses HTTPS. No passwords or sensitive data is transmitted. Use browser incognito mode for privacy on shared computers.',
  },
  
  glossary: [
    { term: 'FID (Fixed Institutional Days)', definition: 'The weekdays a faculty member is officially scheduled to work at the institution. Used as the primary availability filter.' },
    { term: 'Unavailable Dates', definition: 'Specific calendar dates when a faculty member cannot be assigned duties (leave, appointments, conflicts).' },
    { term: 'Shift Mode', definition: 'Examination timing configuration: Forenoon (morning only), Afternoon (afternoon only), or Both (two shifts in one day).' },
    { term: 'Supervisor', definition: 'Faculty member responsible for overseeing an entire examination shift across all rooms.' },
    { term: 'Invigilator', definition: 'Faculty member assigned to monitor students in a specific examination room during a shift.' },
    { term: 'Duty Count', definition: 'Total number of times a faculty member has been assigned as supervisor or invigilator across all saved rosters.' },
    { term: 'Fairness Score', definition: 'Statistical measure (0-100%) of how evenly duties are distributed. Higher scores indicate more balanced workload distribution.' },
    { term: 'Draft', definition: 'Unsaved roster data temporarily stored in browser. Preserved across page refreshes but not counted in duty analytics until saved.' },
    { term: 'Roster Summary', definition: 'Real-time status panel showing completion of supervisor and invigilator assignments for the current roster.' },
    { term: 'Cloud Sync', definition: 'Optional feature that backs up data to Vercel Blob storage for cross-device access and disaster recovery.' },
  ],
};

const getLocalBackupMeta = (): BackupMeta => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(BACKUP_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as BackupMeta;
  } catch {
    return {};
  }
};

const getDefaultExamCommittees = (): ExamCommitteesState => START_EMPTY ? ({
  university: { convenor: '', members: [] },
  college: { convenor: '', members: [] },
  ntsNote: ''
}) : ({
  university: {
    convenor: ABOUT_SECTIONS.examCommittees.university.convenor,
    members: [...ABOUT_SECTIONS.examCommittees.university.members]
  },
  college: {
    convenor: ABOUT_SECTIONS.examCommittees.college.convenor,
    members: [...ABOUT_SECTIONS.examCommittees.college.members]
  },
  ntsNote: ABOUT_SECTIONS.examCommittees.ntsNote
});

const setLocalBackupMeta = (meta: BackupMeta) => {
  if (typeof window === 'undefined') return;
  localStorage.setItem(BACKUP_META_KEY, JSON.stringify(meta));
};

const isCloudTimestampNewer = (cloudTs?: string, localTs?: string) => {
  if (!cloudTs) return false;
  if (!localTs) return true;
  const cloud = Date.parse(cloudTs);
  const local = Date.parse(localTs);
  if (Number.isNaN(cloud) || Number.isNaN(local)) return cloudTs > localTs;
  return cloud > local;
};

export default function DutyRoster() {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<ViewMode>('roster');
  
  // Faculty Directory states
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('all');
  const [selectedFaculty, setSelectedFaculty] = useState<Faculty | null>(null);
  const [isEditingFaculty, setIsEditingFaculty] = useState(false);
  const [isAddFacultyOpen, setIsAddFacultyOpen] = useState(false);
  const [facultyEdit, setFacultyEdit] = useState({
    designation: '',
    department: '',
    fid: '',
    shortName: '',
    unavailable: '',
    gender: '' as '' | 'Male' | 'Female',
    facultyShift: '' as '' | 'Morning' | 'Day',
    birthYear: '',
    email: ''
  });
  const [newFacultyForm, setNewFacultyForm] = useState({
    id: '',
    name: '',
    designation: '',
    department: '',
    fid: '',
    shortName: '',
    unavailable: '',
    gender: '' as '' | 'Male' | 'Female',
    facultyShift: '' as '' | 'Morning' | 'Day'
  });
  const [unavailableDateInput, setUnavailableDateInput] = useState('');
  const [avoidPairs, setAvoidPairs] = useState<AvoidPair[]>([]);
  const [avoidPairAddId, setAvoidPairAddId] = useState('');
  const [retireDateInput, setRetireDateInput] = useState('');
  const [newUnavailableDateInput, setNewUnavailableDateInput] = useState('');
  const [directorySortBy, setDirectorySortBy] = useState<FacultySortBy>('name');
  const [directorySortOrder, setDirectorySortOrder] = useState<SortOrder>('asc');
  
  // Roster states
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  // Always-current date for async work (e.g. cloud restore finishing after the user changed date).
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  // availableFaculty is derived (see useMemo after getAvailableFacultyByDate) so it can
  // never go stale. Old call sites just ask for a fresh read of faculty data.
  const setAvailableFaculty = (_ignored?: Faculty[]) => setDataVersion(v => v + 1);
  const [isPrintMode, setIsPrintMode] = useState(false);
  const [allowRepeatDuty, setAllowRepeatDuty] = useState(false);
  const [exportAllDates, setExportAllDates] = useState(true);
  const [exportFrom, setExportFrom] = useState(new Date().toISOString().split('T')[0]);
  const [exportTo, setExportTo] = useState(new Date().toISOString().split('T')[0]);
  const [remunerationMode, setRemunerationMode] = useState<'all' | 'range' | 'selected'>('range');
  const [remunerationFrom, setRemunerationFrom] = useState(new Date().toISOString().split('T')[0]);
  const [remunerationTo, setRemunerationTo] = useState(new Date().toISOString().split('T')[0]);
  const [remunerationRatePerHour, setRemunerationRatePerHour] = useState(0);
  const [supervisorRatePerHour, setSupervisorRatePerHour] = useState(0);
  const [remunerationSelectedDates, setRemunerationSelectedDates] = useState<string[]>([]);
  const [dataVersion, setDataVersion] = useState(0);
  const [theme, setTheme] = useState('dark');
  const [availableSortBy, setAvailableSortBy] = useState<FacultySortBy>('name');
  const [availableSortOrder, setAvailableSortOrder] = useState<SortOrder>('asc');
  const [availableSearchOpen, setAvailableSearchOpen] = useState(false);
  const [availableSearchTerm, setAvailableSearchTerm] = useState('');
  const [isCompactScreen, setIsCompactScreen] = useState(false);
  const [showAllFaculty, setShowAllFaculty] = useState(false);
  const [showFacultyListMobile, setShowFacultyListMobile] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => { setHasMounted(true); }, []);
  const [assignmentMode, setAssignmentMode] = useState<'dragdrop' | 'dropdown'>('dragdrop');
  // Mobile/touch screens always use the dropdown selector (native HTML5 drag & drop doesn't
  // work reliably on touch devices). On desktop, the assignmentMode toggle decides.
  const useDropdownMode = isCompactScreen || assignmentMode === 'dropdown';
  const [blobSyncStatus, setBlobSyncStatus] = useState<BlobSyncStatus>({
    state: 'idle',
    message: 'Waiting for cloud sync'
  });
  const [session, setSession] = useState<{ email: string; name?: string; role: Role; roleLabel: string; facultyId?: string } | null>(null);
  const userRole: Role | null = session?.role ?? null;
  const [settings, setSettings] = useState<CollegeSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<CollegeSettings>(DEFAULT_SETTINGS);
  const [settingsTab, setSettingsTab] = useState<'college' | 'rooms' | 'shifts' | 'rules' | 'pay' | 'users'>('college');
  const [settingsMessage, setSettingsMessage] = useState('');
  const [usersState, setUsersState] = useState<{ users: AppUser[]; adminEmails: string[]; storageReady: boolean } | null>(null);
  const [newUser, setNewUser] = useState<{ email: string; role: Exclude<Role, 'teacher'>; name: string }>({ email: '', role: 'committee', name: '' });
  const [toolNotice, setToolNotice] = useState<{
    tone: 'success' | 'error' | 'warning' | 'info';
    message: string;
  } | null>(null);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [isImportingFaculty, setIsImportingFaculty] = useState(false);
  const [pendingBackupImportData, setPendingBackupImportData] = useState<any | null>(null);
  const [backupNameCandidates, setBackupNameCandidates] = useState<string[]>([]);
  const [unmatchedBackupNames, setUnmatchedBackupNames] = useState<string[]>([]);
  const [backupNameMappings, setBackupNameMappings] = useState<Record<string, string>>({});
  const [examCommittees, setExamCommittees] = useState<ExamCommitteesState>(() => {
    if (typeof window === 'undefined') return getDefaultExamCommittees();
    try {
      const raw = localStorage.getItem(EXAM_COMMITTEES_KEY);
      if (!raw) return getDefaultExamCommittees();
      const parsed = JSON.parse(raw) as Partial<ExamCommitteesState>;
      return {
        university: {
          convenor: parsed?.university?.convenor || getDefaultExamCommittees().university.convenor,
          members: Array.isArray(parsed?.university?.members)
            ? parsed!.university!.members
            : [...getDefaultExamCommittees().university.members]
        },
        college: {
          convenor: parsed?.college?.convenor || getDefaultExamCommittees().college.convenor,
          members: Array.isArray(parsed?.college?.members)
            ? parsed!.college!.members
            : [...getDefaultExamCommittees().college.members]
        },
        ntsNote: parsed?.ntsNote || getDefaultExamCommittees().ntsNote
      };
    } catch {
      return getDefaultExamCommittees();
    }
  });
  const [committeeAddSelection, setCommitteeAddSelection] = useState<Record<CommitteeKey, string>>({
    university: '',
    college: ''
  });
  const [committeeAddOpen, setCommitteeAddOpen] = useState<Record<CommitteeKey, boolean>>({
    university: false,
    college: false
  });
  const [committeeEditMode, setCommitteeEditMode] = useState<Record<CommitteeKey, boolean>>({
    university: false,
    college: false
  });
  const [committeeAddSearch, setCommitteeAddSearch] = useState<Record<CommitteeKey, string>>({
    university: '',
    college: ''
  });
  const [draggedCommitteeMember, setDraggedCommitteeMember] = useState<{
    committee: CommitteeKey;
    index: number;
  } | null>(null);
  const [aboutSectionsOpen, setAboutSectionsOpen] = useState({
    moduleOverview: false,
    bestPractices: false,
    troubleshooting: false,
    technical: false,
    glossary: false,
    advanced: false
  });
  const unavailableDateInputRef = useRef<HTMLInputElement | null>(null);
  const newUnavailableDateInputRef = useRef<HTMLInputElement | null>(null);
  const allFaculty = useMemo(() => getAllFaculty(), [dataVersion]);
  const facultyByName = useMemo(() => {
    const map = new Map<string, Faculty>();
    allFaculty.forEach(f => map.set(f.name, f));
    return map;
  }, [allFaculty]);
  const printRef = useRef<HTMLDivElement | null>(null);
  // isAdminMode = may edit duty charts (Admin, Exam in-charge). isFullAdmin = Admin only.
  const isAdminMode = can(userRole, 'editRoster');
  const isFullAdmin = can(userRole, 'manageFaculty');

  useEffect(() => {
    setAvoidPairs(getAvoidPairs());
  }, [dataVersion]);

  // College settings: local copy first, then the server's copy if there is one.
  useEffect(() => {
    const local = getLocalSettings();
    setSettings(local);
    fetch('/api/settings', { cache: 'no-store', credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(body => {
        if (body?.settings) {
          const s = normalizeSettings(body.settings);
          saveLocalSettings(s);
          setSettings(s);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setActiveRooms(settings.rooms);
  }, [settings.rooms]);

  // Don't-pair list: shared (encrypted) between Admin and Exam in-charge via the server.
  useEffect(() => {
    if (!can(userRole, 'dontPairs')) return;
    fetch('/api/dont-pairs', { cache: 'no-store', credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(body => {
        if (!body) return;
        if (Array.isArray(body.pairs)) {
          saveAvoidPairs(body.pairs);
          setAvoidPairs(getAvoidPairs());
        } else if (body.storageReady && getAvoidPairs().length > 0) {
          // First run: move this browser's list to the server.
          void fetch('/api/dont-pairs', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
            body: JSON.stringify({ pairs: getAvoidPairs() })
          });
        }
      })
      .catch(() => undefined);
  }, [userRole]);

  const facultyById = useMemo(() => {
    const map = new Map<string, Faculty>();
    allFaculty.forEach(f => map.set(f.id, f));
    return map;
  }, [allFaculty]);

  // Names of colleagues this person should not share a room with.
  const getAvoidNamesFor = (facultyName: string): string[] => {
    const self = facultyByName.get(facultyName);
    if (!self) return [];
    const names: string[] = [];
    avoidPairs.forEach(p => {
      const otherId = p.a === self.id ? p.b : p.b === self.id ? p.a : '';
      const other = otherId ? facultyById.get(otherId) : undefined;
      if (other) names.push(other.name);
    });
    return names;
  };

  const findRoomClashes = (rooms: Room[]) => {
    const clashes: { roomNo: string; a: string; b: string }[] = [];
    rooms.forEach(room => {
      const people = room.slots
        .map(slot => slot.facultyName)
        .filter((n): n is string => Boolean(n))
        .map(n => ({ name: n, faculty: facultyByName.get(n) }))
        .filter((x): x is { name: string; faculty: Faculty } => Boolean(x.faculty));
      for (let i = 0; i < people.length; i += 1) {
        for (let j = i + 1; j < people.length; j += 1) {
          if (isAvoidPair(avoidPairs, people[i].faculty.id, people[j].faculty.id)) {
            clashes.push({ roomNo: room.roomNo || '(no room no.)', a: people[i].name, b: people[j].name });
          }
        }
      }
    });
    return clashes;
  };

  const updateAvoidPairs = (next: AvoidPair[]) => {
    saveAvoidPairs(next);
    setAvoidPairs(getAvoidPairs());
    void fetch('/api/dont-pairs', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ pairs: getAvoidPairs() })
    }).catch(() => undefined);
  };

  const addAvoidPair = (idA: string, idB: string) => {
    if (!requireAdminMode('Editing the Don\'t-pair list')) return;
    if (!idA || !idB || idA === idB || isAvoidPair(avoidPairs, idA, idB)) return;
    updateAvoidPairs([...avoidPairs, { a: idA, b: idB, addedAt: new Date().toISOString() }]);
  };

  const removeAvoidPair = (idA: string, idB: string) => {
    if (!requireAdminMode('Editing the Don\'t-pair list')) return;
    updateAvoidPairs(avoidPairs.filter(p => !((p.a === idA && p.b === idB) || (p.a === idB && p.b === idA))));
  };

  const setFacultyExempt = (faculty: Faculty, exempt: boolean) => {
    if (!requireAdminMode('Changing duty exemption')) return;
    const updated = updateFacultyRecord(faculty.id, { dutyExempt: exempt || undefined });
    if (!updated) return;
    setSelectedFaculty(updated);
    setDataVersion(v => v + 1);
    void syncBackupToBlob(['faculty']);
  };

  const setFacultyRetirement = (faculty: Faculty, retired: boolean, retiredOn: string) => {
    if (!requireAdminMode('Changing retirement status')) return;
    const updated = updateFacultyRecord(faculty.id, retired
      ? { retired: true, retiredOn: retiredOn || new Date().toISOString().slice(0, 10) }
      : { retired: undefined, retiredOn: undefined });
    if (!updated) return;
    setSelectedFaculty(updated);
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
    setDataVersion(v => v + 1);
    void syncBackupToBlob(['faculty']);
  };

  const FULL_ADMIN_ACTIONS = ['Adding faculty', 'Changing duty exemption', 'Changing retirement status', 'Downloading backup',
    'Editing faculty', 'Import backup', 'Import faculty JSON', 'Reset All Data', 'Restoring backup', 'Saving faculty changes', 'Updating exam committee'];
  const requireAdminMode = (actionLabel = 'This action') => {
    const adminOnly = FULL_ADMIN_ACTIONS.some(l => actionLabel.startsWith(l));
    if (adminOnly ? isFullAdmin : isAdminMode) return true;
    const message = `${actionLabel} needs the ${adminOnly ? 'Admin' : 'Exam in-charge or Admin'} role.`;
    setToolNotice({ tone: 'warning', message });
    alert(message);
    return false;
  };

  const syncBackupToBlob = async (sections: BackupSection[] = ['duties', 'history', 'faculty']) => {
    if (!isAdminMode) {
      setBlobSyncStatus({ state: 'idle', message: 'Viewer mode: cloud sync is read-only' });
      return;
    }
    try {
      setBlobSyncStatus({ state: 'syncing', message: 'Syncing changes to Blob...' });
      const now = new Date().toISOString();
      const localMeta = getLocalBackupMeta();
      if (sections.includes('duties')) localMeta.duties = now;
      if (sections.includes('history')) localMeta.history = now;
      if (sections.includes('faculty')) localMeta.faculty = now;
      const payload: {
        duties: ReturnType<typeof getAllDutyAssignments>;
        history: ReturnType<typeof getAllDutyHistory>;
        faculty: ReturnType<typeof getAllFaculty>;
        _meta: BackupMeta;
        _baseVersion?: number;
      } = {
        duties: getAllDutyAssignments(),
        history: getAllDutyHistory(),
        faculty: getAllFaculty(),
        _meta: localMeta,
        _baseVersion: getCloudVersion()
      };
      const response = await fetch(BLOB_BACKUP_API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      if (response.status === 409) {
        // Someone else saved since this browser last loaded the data.
        const message = 'Someone else saved changes a moment ago, so this save was not applied. The latest data has been loaded — please check and redo your last change.';
        setBlobSyncStatus({ state: 'error', message: 'Not saved: newer changes on the server' });
        setToolNotice({ tone: 'warning', message });
        alert(message);
        setLocalBackupMeta({});
        await hydrateFromBlob();
        return;
      }
      if (!response.ok) {
        setBlobSyncStatus({ state: 'error', message: `Sync failed (${response.status})` });
        console.error('Blob sync failed with status:', response.status);
        return;
      }
      const result = await response.json().catch(() => null);
      setCloudVersion(result?.version);
      if (result?.skipped === 'blob_not_configured') {
        setLocalBackupMeta(localMeta);
        setBlobSyncStatus({ state: 'disabled', message: 'Blob not configured in this environment' });
        return;
      }
      setLocalBackupMeta(localMeta);
      setBlobSyncStatus({
        state: 'synced',
        message: 'Cloud backup synced',
        at: now
      });
    } catch (error) {
      setBlobSyncStatus({ state: 'error', message: 'Sync failed. Using local data only.' });
      console.error('Blob sync failed:', error);
    }
  };

  const hydrateFromBlob = async () => {
    try {
      setBlobSyncStatus({ state: 'syncing', message: 'Checking cloud backup...' });
      const response = await fetch(BLOB_BACKUP_API, { cache: 'no-store', credentials: 'include' });
      if (response.status === 404) {
        const body = await response.json().catch(() => null);
        setCloudVersion(body?._version ?? 0);
        setBlobSyncStatus({ state: 'disabled', message: 'No shared data on the server yet' });
        return;
      }
      if (!response.ok) {
        setBlobSyncStatus({ state: 'error', message: `Restore failed (${response.status})` });
        console.error('Blob restore failed with status:', response.status);
        return;
      }
      const data = await response.json() as {
        duties?: ReturnType<typeof getAllDutyAssignments>;
        history?: ReturnType<typeof getAllDutyHistory>;
        faculty?: ReturnType<typeof getAllFaculty>;
        _meta?: BackupMeta;
        _version?: number;
      };
      setCloudVersion(data?._version);
      if (!data || typeof data !== 'object' || !('faculty' in data)) {
        setBlobSyncStatus({ state: 'disabled', message: 'No valid cloud backup found' });
        return;
      }
      const localData = exportBackupData();
      const localMeta = getLocalBackupMeta();
      const cloudMeta = data._meta || {};
      const merged = { ...localData };
      const applied: BackupSection[] = [];

      (['duties', 'history', 'faculty'] as BackupSection[]).forEach(section => {
        if (!(section in data)) return;
        const cloudTs = cloudMeta[section];
        const localTs = localMeta[section];
        // A browser that has never synced this section always takes the server's copy.
        if (!localTs || isCloudTimestampNewer(cloudTs, localTs)) {
          (merged as any)[section] = (data as any)[section];
          if (cloudTs) localMeta[section] = cloudTs;
          applied.push(section);
        }
      });

      if (applied.length === 0) {
        setBlobSyncStatus({
          state: 'synced',
          message: 'Local data is newer than cloud backup',
          at: new Date().toISOString()
        });
        return;
      }

      importBackupData(merged);
      setLocalBackupMeta(localMeta);
      setDataVersion(v => v + 1);
      loadDutyAssignment(selectedDateRef.current);
      setBlobSyncStatus({
        state: 'synced',
        message: `Cloud backup restored (${applied.join(', ')})`,
        at: new Date().toISOString()
      });
    } catch (error) {
      setBlobSyncStatus({ state: 'error', message: 'Restore failed. Using local data.' });
      console.error('Blob restore failed:', error);
    }
  };
  
  // Form fields
  const [course, setCourse] = useState('B.A. / B.Sc. / B.Com.');
  const [semester, setSemester] = useState('SEM V');
  const [year, setYear] = useState('2025');
  const [curriculum, setCurriculum] = useState<'CCF' | 'CBCS'>('CCF');
  const [shiftMode, setShiftMode] = useState<'both' | 'forenoon' | 'afternoon'>('both');
  
  // Shift 1
  const [time1, setTime1] = useState(DEFAULT_SETTINGS.shifts.shift1.defaultTime);
  const [duration1, setDuration1] = useState(DEFAULT_SHIFT_DURATION_HOURS);
  const [roomwiseHours1, setRoomwiseHours1] = useState(false);
  const [super1, setSuper1] = useState('');
  const [rooms1, setRooms1] = useState<Room[]>([
    { id: 1, roomNo: '02', students: '24', invigilators: '2', slots: [] },
    { id: 2, roomNo: '06', students: '30', invigilators: '2', slots: [] }
  ]);
  
  // Shift 2
  const [time2, setTime2] = useState(DEFAULT_SETTINGS.shifts.shift2.defaultTime);
  const [duration2, setDuration2] = useState(DEFAULT_SHIFT_DURATION_HOURS);
  const [roomwiseHours2, setRoomwiseHours2] = useState(false);
  const [super2, setSuper2] = useState('');
  const [rooms2, setRooms2] = useState<Room[]>([
    { id: 3, roomNo: '18', students: '23', invigilators: '2', slots: [] }
  ]);

  // Drag and drop state
  const [draggedItem, setDraggedItem] = useState<DragItem | null>(null);
  const [smartReport, setSmartReport] = useState<(SmartFillReport & { mode: 'fill' | 'reshuffle'; learnedFrom: number }) | null>(null);
  const [smartUndo, setSmartUndo] = useState<{ rooms1: Room[]; rooms2: Room[]; super1: string; super2: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importAutoFill, setImportAutoFill] = useState(true);
  const [importMessage, setImportMessage] = useState('');
  const [dontPairA, setDontPairA] = useState('');
  const [dontPairB, setDontPairB] = useState('');
  // Tap-based move/swap (works on phones where drag & drop does not).
  const [moveSource, setMoveSource] = useState<{ shift: 1 | 2; roomId: number; slotId: string; name: string } | null>(null);

  // Initialize faculty data and load saved assignment
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab === 'dashboard' || tab === 'roster' || tab === 'directory' || tab === 'about') {
      setViewMode(tab);
    }
  }, []);

  useEffect(() => {
    const loadSessionRole = async () => {
      try {
        const res = await fetch('/api/session', { cache: 'no-store', credentials: 'include' });
        if (!res.ok) {
          setSession(null);
          if (res.status === 401) window.location.href = '/login';
          return;
        }
        const payload = await res.json();
        if (payload.role === 'teacher') {
          window.location.href = '/my-duties';
          return;
        }
        setSession(payload);
      } catch {
        setSession(null);
      }
    };
    void loadSessionRole();
  }, []);

  useEffect(() => {
    initializeFacultyData(SEED_FACULTY);
    // Refresh memoized faculty reads after localStorage bootstrap.
    setDataVersion(v => v + 1);
    const filtered = getAvailableFacultyByDate(selectedDate, getAllFaculty());
    setAvailableFaculty(filtered);
    
    // Load saved duty for this date
    loadDutyAssignment(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    void hydrateFromBlob();
  }, []);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('vic_theme') : null;
    if (saved) setTheme(saved);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('vic_theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(EXAM_COMMITTEES_KEY, JSON.stringify(examCommittees));
  }, [examCommittees]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(max-width: 1023px), (pointer: coarse)');
    const apply = () => setIsCompactScreen(media.matches);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  // Recompute the available-faculty list whenever the "Show all faculty" toggle changes,
  // since it affects the FID-day filtering logic.
  useEffect(() => {
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
  }, [showAllFaculty]);

  const normalizeRooms = (rooms: Room[]) => {
    let changed = false;
    const normalized = rooms.map(room => {
      const count = Number.isNaN(parseInt(room.invigilators || '0'))
        ? 0
        : parseInt(room.invigilators || '0');
      if (room.slots.length !== count) {
        changed = true;
        return {
          ...room,
          slots: createSlots(count, room.slots)
        };
      }
      return room;
    });
    return { normalized, changed };
  };

  // Ensure slots are present for rooms after loading or edits
  useEffect(() => {
    const { normalized, changed } = normalizeRooms(rooms1);
    if (changed) setRooms1(normalized);
  }, [rooms1]);

  useEffect(() => {
    const { normalized, changed } = normalizeRooms(rooms2);
    if (changed) setRooms2(normalized);
  }, [rooms2]);

  const loadDutyAssignment = (date: string) => {
    setMoveSource(null);
    setSmartUndo(null);
    setSmartReport(null);
    const saved = getDutyAssignmentByDate(date);
    let draft: DutyAssignment | null = null;
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(`${DRAFT_KEY_PREFIX}${date}`);
      if (raw) {
        try {
          draft = JSON.parse(raw);
        } catch {
          draft = null;
        }
      }
    }

    // Always prioritize explicitly saved roster for that date.
    // Draft is only a fallback when no saved roster exists yet.
    const source = saved || draft;

    if (source) {
      setCourse(source.course);
      setSemester(source.semester);
      setYear(source.year);
      setCurriculum(normalizeCurriculum(source.curriculum));
      setShiftMode(source.shiftMode);
      
      if (source.shift1) {
        setTime1(source.shift1.time);
        setDuration1(getShiftDurationHours(source.shift1));
        setRoomwiseHours1(Boolean(source.shift1.roomwiseHoursEnabled));
        setSuper1(source.shift1.supervisor);
        setRooms1(
          normalizeRoomsForHours(
            source.shift1.rooms,
            Boolean(source.shift1.roomwiseHoursEnabled),
            getShiftDurationHours(source.shift1)
          )
        );
      } else {
        setDuration1(DEFAULT_SHIFT_DURATION_HOURS);
        setRoomwiseHours1(false);
      }
      
      if (source.shift2) {
        setTime2(source.shift2.time);
        setDuration2(getShiftDurationHours(source.shift2));
        setRoomwiseHours2(Boolean(source.shift2.roomwiseHoursEnabled));
        setSuper2(source.shift2.supervisor);
        setRooms2(
          normalizeRoomsForHours(
            source.shift2.rooms,
            Boolean(source.shift2.roomwiseHoursEnabled),
            getShiftDurationHours(source.shift2)
          )
        );
      } else {
        setDuration2(DEFAULT_SHIFT_DURATION_HOURS);
        setRoomwiseHours2(false);
      }
    } else {
      // Reset to defaults
      setDuration1(DEFAULT_SHIFT_DURATION_HOURS);
      setDuration2(DEFAULT_SHIFT_DURATION_HOURS);
      setRoomwiseHours1(false);
      setRoomwiseHours2(false);
      setSuper1('');
      setSuper2('');
      setRooms1([
        { id: Date.now(), roomNo: '02', students: '24', invigilators: '2', slots: createSlots(2, []) },
        { id: Date.now() + 1, roomNo: '06', students: '30', invigilators: '2', slots: createSlots(2, []) }
      ]);
      setRooms2([
        { id: Date.now() + 2, roomNo: '18', students: '23', invigilators: '2', slots: createSlots(2, []) }
      ]);
    }
  };

  const createSlots = (count: number, existingSlots: InvigilatorSlot[]): InvigilatorSlot[] => {
    const slots: InvigilatorSlot[] = [];
    for (let i = 0; i < count; i++) {
      slots.push(existingSlots[i] || {
        id: `slot-${Date.now()}-${i}`,
        facultyName: null,
        order: i
      });
    }
    return slots;
  };

  const getAvailableFacultyByDate = (dateValue: string, source: Faculty[]) => {
    const date = parseISODateLocal(dateValue);
    if (!date) return source;
    const dayName = date.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
    // On Sundays, or whenever "Show all faculty" is toggled on (e.g. summer recess /
    // vacation periods when FID does not apply), skip the FID-day restriction entirely.
    // Faculty explicitly marked unavailable for the date are still excluded either way.
    const ignoreFid = showAllFaculty || dayName === 'sunday';
    return source.filter(f => {
      // Retired faculty are never offered for dates on/after their retirement,
      // even when "Show all faculty" is on.
      if (isFacultyRetiredOn(f, dateValue)) return false;
      const unavailableDates = parseUnavailableDates(f.unavailable || '');
      if (unavailableDates.includes(dateValue)) return false;
      if (ignoreFid) return true;
      const fidDays = parseFidDays(f.fid || '');
      return !fidDays.includes(dayName);
    });
  };

  const availableFaculty = useMemo(
    // Empty until mounted so the server-rendered HTML matches the first client render.
    () => (hasMounted ? getAvailableFacultyByDate(selectedDate, allFaculty) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedDate, showAllFaculty, allFaculty, hasMounted]
  );

  const departments = ['all', ...Array.from(new Set(allFaculty.map(f => f.department).filter(Boolean)))];

  const filteredFaculty = allFaculty.filter(faculty => {
    const matchesSearch = faculty.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         faculty.department.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         faculty.designation.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesDepartment = selectedDepartment === 'all' || faculty.department === selectedDepartment;
    return matchesSearch && matchesDepartment;
  });

  const sortFacultyList = (
    list: Faculty[],
    sortBy: FacultySortBy,
    sortOrder: SortOrder
  ): Faculty[] => {
    const direction = sortOrder === 'asc' ? 1 : -1;
    const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
    const byNumber = (a: number, b: number) => a - b;

    return [...list].sort((a, b) => {
      let result = 0;
      if (sortBy === 'name') result = byText(a.name, b.name);
      if (sortBy === 'department') result = byText(a.department || '', b.department || '');
      if (sortBy === 'designation') result = byText(a.designation || '', b.designation || '');
      if (sortBy === 'fid') result = byText(a.fid || '', b.fid || '');
      if (sortBy === 'shift') result = byText(getFacultyShiftLabel(a) || '', getFacultyShiftLabel(b) || '');
      if (sortBy === 'dutyCount') result = byNumber(a.dutyCount || 0, b.dutyCount || 0);
      if (result === 0) result = byText(a.name, b.name);
      return result * direction;
    });
  };

  const sortedDirectoryFaculty = sortFacultyList(filteredFaculty, directorySortBy, directorySortOrder);

  // Get all assigned faculty names
  const getAllAssignedFaculty = (shift: 1 | 2): Set<string> => {
    const rooms = shift === 1 ? rooms1 : rooms2;
    const supervisor = shift === 1 ? super1 : super2;
    const assigned = new Set<string>();
    
    if (supervisor) assigned.add(supervisor);
    rooms.forEach(room => {
      room.slots.forEach(slot => {
        if (slot.facultyName) assigned.add(slot.facultyName);
      });
    });
    
    return assigned;
  };

  const takenByShift1 = getAllAssignedFaculty(1);
  const takenByShift2 = getAllAssignedFaculty(2);
  
  const assignedToday = new Set<string>([...takenByShift1, ...takenByShift2]);
  const dutyCountById = new Map(allFaculty.map(f => [f.id, f.dutyCount || 0]));
  const availableFacultyWithCounts = availableFaculty.map(f => ({
    ...f,
    dutyCount: dutyCountById.get(f.id) ?? f.dutyCount ?? 0
  }));
  const eligibleFaculty = allowRepeatDuty
    ? availableFacultyWithCounts
    : availableFacultyWithCounts.filter(f => !assignedToday.has(f.name));
  const sortedEligibleFaculty = sortFacultyList(eligibleFaculty, availableSortBy, availableSortOrder);
  const visibleAvailableFaculty = sortedEligibleFaculty.filter(faculty => {
    const q = availableSearchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      faculty.name.toLowerCase().includes(q) ||
      faculty.department.toLowerCase().includes(q) ||
      faculty.designation.toLowerCase().includes(q) ||
      (faculty.shortName || '').toLowerCase().includes(q) ||
      faculty.id.toLowerCase().includes(q)
    );
  });

  const availForSuper1 = super1
    ? [
        ...sortedEligibleFaculty,
        ...availableFacultyWithCounts.filter(f => f.name === super1)
      ].filter((f, i, arr) => arr.findIndex(x => x.id === f.id) === i)
    : sortedEligibleFaculty;
  const availForSuper2 = super2
    ? [
        ...sortedEligibleFaculty,
        ...availableFacultyWithCounts.filter(f => f.name === super2)
      ].filter((f, i, arr) => arr.findIndex(x => x.id === f.id) === i)
    : sortedEligibleFaculty;

  const buildSlotFacultyOptions = (shift: 1 | 2) => {
    const rooms = shift === 1 ? rooms1 : rooms2;
    const assignedInShift = new Set<string>();
    rooms.forEach(room => room.slots.forEach(slot => {
      if (slot.facultyName) assignedInShift.add(slot.facultyName);
    }));

    return [
      ...sortedEligibleFaculty,
      ...availableFacultyWithCounts.filter(f => assignedInShift.has(f.name))
    ].filter((f, i, arr) => arr.findIndex(x => x.id === f.id) === i);
  };

  const slotOptions1 = buildSlotFacultyOptions(1);
  const slotOptions2 = buildSlotFacultyOptions(2);

  const canGenerate = 
    (shiftMode !== 'afternoon' ? super1 && rooms1.every(r => r.slots.every(s => s.facultyName)) : true) &&
    (shiftMode !== 'forenoon' ? super2 && rooms2.every(r => r.slots.every(s => s.facultyName)) : true);

  const summarizeShift = (rooms: Room[], supervisor: string) => {
    const roomCount = rooms.length;
    const students = rooms.reduce((sum, r) => sum + (parseInt(r.students || '0') || 0), 0);
    const slots = rooms.reduce((sum, r) => sum + r.slots.length, 0);
    const filledSlots = rooms.reduce((sum, r) => sum + r.slots.filter(s => s.facultyName).length, 0);
    return {
      roomCount,
      students,
      slots,
      filledSlots,
      supervisorAssigned: Boolean(supervisor)
    };
  };

  const summary1 = summarizeShift(rooms1, super1);
  const summary2 = summarizeShift(rooms2, super2);

  const committeeFacultyOptions = useMemo(
    () => [...new Set(allFaculty.map(f => f.name))].sort((a, b) => a.localeCompare(b)),
    [allFaculty]
  );
  const committeeAddOptionsByCommittee = useMemo(() => {
    const buildOptions = (committee: CommitteeKey) => {
      const existing = new Set(examCommittees[committee].members.map(name => name.toLowerCase()));
      const teaching = committeeFacultyOptions
        .filter(name => !existing.has(name.toLowerCase()))
        .map(name => ({
          value: `faculty::${name}`,
          label: `${name} (Teaching)`
        }));
      const nts = NTS_STAFF_OPTIONS
        .map(person => ({
          nameWithTag: `${person.name} (NTS)`,
          label: `${person.name} - ${person.designation} (Non-Teaching)`
        }))
        .filter(item => !existing.has(item.nameWithTag.toLowerCase()))
        .map(item => ({
          value: `nts::${item.nameWithTag}`,
          label: item.label
        }));
      return [...teaching, ...nts];
    };
    return {
      university: buildOptions('university'),
      college: buildOptions('college')
    };
  }, [committeeFacultyOptions, examCommittees]);

  const addCommitteeMember = (committee: CommitteeKey) => {
    if (!requireAdminMode('Updating exam committee')) return;
    const selected = (committeeAddSelection[committee] || '').trim();
    if (!selected) return;
    const [type, raw] = selected.split('::');
    const selectedName = (raw || '').trim();
    if (!selectedName) return;
    const normalized = type === 'nts'
      ? (selectedName.endsWith('(NTS)') ? selectedName : `${selectedName} (NTS)`)
      : selectedName;
    setExamCommittees(prev => {
      const members = prev[committee].members;
      if (members.some(name => name.toLowerCase() === normalized.toLowerCase())) return prev;
      return {
        ...prev,
        [committee]: {
          ...prev[committee],
          members: [...members, normalized]
        }
      };
    });
    setCommitteeAddSelection(prev => ({ ...prev, [committee]: '' }));
    setCommitteeAddOpen(prev => ({ ...prev, [committee]: false }));
    setToolNotice({ tone: 'success', message: `Added ${normalized} to ${committee} exam committee.` });
  };

  const removeCommitteeMember = (committee: CommitteeKey, memberName: string) => {
    if (!requireAdminMode('Updating exam committee')) return;
    setExamCommittees(prev => ({
      ...prev,
      [committee]: {
        ...prev[committee],
        members: prev[committee].members.filter(name => name !== memberName)
      }
    }));
    setToolNotice({ tone: 'info', message: `Removed ${memberName} from ${committee} exam committee.` });
  };
  const updateCommitteeConvenor = (committee: CommitteeKey, convenor: string) => {
    if (!requireAdminMode('Updating exam committee')) return;
    setExamCommittees(prev => ({
      ...prev,
      [committee]: {
        ...prev[committee],
        convenor
      }
    }));
  };
  const onCommitteeMemberDragStart = (committee: CommitteeKey, index: number) => {
    if (!isAdminMode) return;
    setDraggedCommitteeMember({ committee, index });
  };
  const onCommitteeMemberDrop = (committee: CommitteeKey, targetIndex: number) => {
    if (!isAdminMode) return;
    if (!draggedCommitteeMember) return;
    if (draggedCommitteeMember.committee !== committee) {
      setDraggedCommitteeMember(null);
      return;
    }
    const sourceIndex = draggedCommitteeMember.index;
    if (sourceIndex === targetIndex) {
      setDraggedCommitteeMember(null);
      return;
    }
    setExamCommittees(prev => {
      const members = [...prev[committee].members];
      const [item] = members.splice(sourceIndex, 1);
      members.splice(targetIndex, 0, item);
      return {
        ...prev,
        [committee]: {
          ...prev[committee],
          members
        }
      };
    });
    setDraggedCommitteeMember(null);
  };


  const allAssignments = useMemo(() => getAllDutyAssignments(), [dataVersion]);
  const allHistory = useMemo(() => getAllDutyHistory(), [dataVersion]);
  const pairAffinityAll = useMemo(() => buildAffinity(allAssignments), [allAssignments]);

  const countAssignmentSlots = (assignment: DutyAssignment) => {
    const countShift = (shift?: ShiftData) => {
      if (!shift) return { total: 0, filled: 0 };
      const invigilatorTotal = shift.rooms.reduce((sum, r) => sum + r.slots.length, 0);
      const invigilatorFilled = shift.rooms.reduce((sum, r) => sum + r.slots.filter(s => s.facultyName).length, 0);
      const supervisorTotal = 1;
      const supervisorFilled = shift.supervisor && shift.supervisor.trim() ? 1 : 0;
      const total = invigilatorTotal + supervisorTotal;
      const filled = invigilatorFilled + supervisorFilled;
      return { total, filled };
    };

    const s1 = assignment.shiftMode !== 'afternoon' ? countShift(assignment.shift1) : { total: 0, filled: 0 };
    const s2 = assignment.shiftMode !== 'forenoon' ? countShift(assignment.shift2) : { total: 0, filled: 0 };
    return { total: s1.total + s2.total, filled: s1.filled + s2.filled };
  };

  const savedAssignments = [...allAssignments].sort((a, b) => b.date.localeCompare(a.date));
  const savedAssignmentDatesKey = savedAssignments.map(a => a.date).sort().join(',');
  // Memoised so the effect below doesn't re-run (and re-render) on every render.
  const savedAssignmentDatesAsc = useMemo(
    () => (savedAssignmentDatesKey ? savedAssignmentDatesKey.split(',') : []),
    [savedAssignmentDatesKey]
  );
  const totalFilledDuties = savedAssignments.reduce((sum, assignment) => {
    return sum + countAssignmentSlots(assignment).filled;
  }, 0);
  const assignedFacultyNames = (() => {
    const names = new Set<string>();
    const addName = (value?: string | null) => {
      const name = (value || '').trim();
      if (name) names.add(name);
    };
    savedAssignments.forEach(assignment => {
      if (assignment.shiftMode !== 'afternoon' && assignment.shift1) {
        addName(assignment.shift1.supervisor);
        assignment.shift1.rooms.forEach(room => {
          room.slots.forEach(slot => addName(slot.facultyName));
        });
      }
      if (assignment.shiftMode !== 'forenoon' && assignment.shift2) {
        addName(assignment.shift2.supervisor);
        assignment.shift2.rooms.forEach(room => {
          room.slots.forEach(slot => addName(slot.facultyName));
        });
      }
    });
    return names;
  })();
  const activeFaculty = allFaculty.filter(f => !f.retired && !f.dutyExempt);
  const facultyByLoad = [...activeFaculty].sort((a, b) => (b.dutyCount || 0) - (a.dutyCount || 0));
  const maxDutyCount = facultyByLoad[0]?.dutyCount || 1;
  const dutyCounts = activeFaculty.map(f => f.dutyCount || 0);
  const meanDuty = dutyCounts.length
    ? dutyCounts.reduce((sum, count) => sum + count, 0) / dutyCounts.length
    : 0;
  const varianceDuty = meanDuty === 0
    ? 0
    : dutyCounts.reduce((sum, count) => sum + Math.pow(count - meanDuty, 2), 0) / dutyCounts.length;
  const stdDuty = Math.sqrt(varianceDuty);
  const cvRatio = meanDuty === 0 ? 0 : (stdDuty / meanDuty);
  const dutyFairnessScore = Math.max(0, Math.min(100, Math.round(100 / (1 + cvRatio))));
  const MIN_DUTIES_FOR_FAIRNESS = 20;
  const isFairnessReliable = totalFilledDuties >= MIN_DUTIES_FOR_FAIRNESS;
  const cloudStatusTone =
    blobSyncStatus.state === 'synced'
      ? 'success'
      : blobSyncStatus.state === 'syncing'
        ? 'info'
        : blobSyncStatus.state === 'error'
          ? 'error'
          : blobSyncStatus.state === 'disabled'
            ? 'warning'
            : 'info';
  const cloudStatusClasses =
    cloudStatusTone === 'success'
      ? 'border-emerald-400/70 bg-emerald-900/40 text-emerald-100'
      : cloudStatusTone === 'error'
        ? 'border-red-400/70 bg-red-900/40 text-red-100'
        : cloudStatusTone === 'warning'
          ? 'border-amber-400/80 bg-amber-900/35 text-amber-100'
          : 'border-blue-400/70 bg-blue-900/40 text-blue-100';
  const cloudStatusLabel =
    blobSyncStatus.state === 'synced'
      ? 'Cloud Synced'
      : blobSyncStatus.state === 'syncing'
        ? 'Sync In Progress'
        : blobSyncStatus.state === 'error'
          ? 'Cloud Sync Error'
          : blobSyncStatus.state === 'disabled'
            ? 'Cloud Sync Disabled'
            : 'Cloud Sync';

  const dateDutySeries = [...savedAssignments]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(assignment => ({
      date: assignment.date,
      count: countAssignmentSlots(assignment).filled,
      label: formatISODateLocal(assignment.date, 'en-GB', { day: '2-digit', month: 'short' })
    }));
  const trendWindow = 14;
  const dateDutyTrend = dateDutySeries.slice(-trendWindow);
  const maxDateDutyCount = Math.max(...dateDutyTrend.map(item => item.count), 1);
  const backupNameOccurrenceMap = useMemo(() => {
    if (!pendingBackupImportData || unmatchedBackupNames.length === 0) return {};
    const duties = Array.isArray(pendingBackupImportData.duties)
      ? pendingBackupImportData.duties as DutyAssignment[]
      : [];
    return collectDutyNameOccurrences(duties, unmatchedBackupNames);
  }, [pendingBackupImportData, unmatchedBackupNames]);

  const remunerationAssignments = savedAssignments.filter(assignment => {
    if (remunerationMode === 'all') return true;
    if (remunerationMode === 'range') return assignment.date >= remunerationFrom && assignment.date <= remunerationTo;
    return remunerationSelectedDates.includes(assignment.date);
  });

  const remunerationStatsByFacultyId = useMemo(() => {
    const map = new Map<string, { dutyCount: number; hours: number; supervisorHours: number }>();
    const addRecord = (name: string | null | undefined, hours: number, asSupervisor = false) => {
      const value = (name || '').trim();
      if (!value) return;
      const faculty = facultyByName.get(value);
      if (!faculty) return;
      const existing = map.get(faculty.id) || { dutyCount: 0, hours: 0, supervisorHours: 0 };
      map.set(faculty.id, {
        dutyCount: existing.dutyCount + 1,
        hours: Number((existing.hours + hours).toFixed(2)),
        supervisorHours: Number((existing.supervisorHours + (asSupervisor ? hours : 0)).toFixed(2))
      });
    };

    remunerationAssignments.forEach(assignment => {
      if (assignment.shiftMode !== 'afternoon' && assignment.shift1) {
        const shiftHours = getShiftDurationHours(assignment.shift1);
        addRecord(assignment.shift1.supervisor, shiftHours, true);
        assignment.shift1.rooms.forEach(room => {
          const invigilatorHours = assignment.shift1?.roomwiseHoursEnabled
            ? getRoomDutyHours(room, shiftHours)
            : shiftHours;
          room.slots.forEach(slot => addRecord(slot.facultyName, invigilatorHours));
        });
      }
      if (assignment.shiftMode !== 'forenoon' && assignment.shift2) {
        const shiftHours = getShiftDurationHours(assignment.shift2);
        addRecord(assignment.shift2.supervisor, shiftHours, true);
        assignment.shift2.rooms.forEach(room => {
          const invigilatorHours = assignment.shift2?.roomwiseHoursEnabled
            ? getRoomDutyHours(room, shiftHours)
            : shiftHours;
          room.slots.forEach(slot => addRecord(slot.facultyName, invigilatorHours));
        });
      }
    });

    return map;
  }, [facultyByName, remunerationAssignments]);

  const remunerationRows = useMemo(() => {
    const rate = Number.isFinite(remunerationRatePerHour) ? remunerationRatePerHour : 0;
    const supRate = Number.isFinite(supervisorRatePerHour) ? supervisorRatePerHour : rate;
    return allFaculty
      .map(faculty => {
        const stats = remunerationStatsByFacultyId.get(faculty.id) || { dutyCount: 0, hours: 0, supervisorHours: 0 };
        const amount = Number(((stats.hours - stats.supervisorHours) * rate + stats.supervisorHours * supRate).toFixed(2));
        return {
          facultyId: faculty.id,
          name: faculty.name,
          department: faculty.department,
          designation: faculty.designation,
          dutyCount: stats.dutyCount,
          hours: stats.hours,
          amount
        };
      })
      .sort((a, b) => b.amount - a.amount || b.hours - a.hours || a.name.localeCompare(b.name));
  }, [allFaculty, remunerationRatePerHour, supervisorRatePerHour, remunerationStatsByFacultyId]);

  const rateCellText = remunerationRatePerHour === supervisorRatePerHour
    ? Number(remunerationRatePerHour || 0).toFixed(2)
    : `${Number(remunerationRatePerHour || 0).toFixed(2)} / ${Number(supervisorRatePerHour || 0).toFixed(2)}`;
  const rateSummaryText = remunerationRatePerHour === supervisorRatePerHour
    ? `${settings.remuneration.currency}${Number(remunerationRatePerHour || 0).toFixed(2)}`
    : `Invigilator ${settings.remuneration.currency}${Number(remunerationRatePerHour || 0).toFixed(2)}, Supervisor ${settings.remuneration.currency}${Number(supervisorRatePerHour || 0).toFixed(2)}`;

  // Default rates come from Settings; they can still be changed for one report.
  useEffect(() => {
    setRemunerationRatePerHour(settings.remuneration.invigilatorRatePerHour);
    setSupervisorRatePerHour(settings.remuneration.supervisorRatePerHour || settings.remuneration.invigilatorRatePerHour);
  }, [settings.remuneration.invigilatorRatePerHour, settings.remuneration.supervisorRatePerHour]);

  const remunerationTotals = useMemo(() => {
    return remunerationRows.reduce((acc, row) => {
      acc.duties += row.dutyCount;
      acc.hours = Number((acc.hours + row.hours).toFixed(2));
      acc.amount = Number((acc.amount + row.amount).toFixed(2));
      return acc;
    }, { duties: 0, hours: 0, amount: 0 });
  }, [remunerationRows]);

  useEffect(() => {
    setRemunerationSelectedDates(prev => {
      const next = prev.filter(date => savedAssignmentDatesAsc.includes(date));
      return next.length === prev.length ? prev : next;
    });
    if (savedAssignmentDatesAsc.length === 0) return;
    setRemunerationFrom(prev => prev || savedAssignmentDatesAsc[0]);
    setRemunerationTo(prev => prev || savedAssignmentDatesAsc[savedAssignmentDatesAsc.length - 1]);
  }, [savedAssignmentDatesAsc]);

  const openSavedDate = (date: string) => {
    // Always force-load the selected date, even if it's already selected.
    loadDutyAssignment(date);
    setAvailableFaculty(getAvailableFacultyByDate(date, getAllFaculty()));
    setSelectedDate(date);
    setViewMode('roster');
  };

  const resetSavedDate = (date: string) => {
    if (!requireAdminMode('Deleting saved rosters')) return;
    const ok = window.confirm(`Delete saved duty and duty counts for ${date}? This cannot be undone.`);
    if (!ok) return;
    resetDutyCountsForDate(date);
    deleteDutyAssignment(date);
    clearDraftForDate(date);
    if (selectedDate === date) {
      loadDutyAssignment(date);
      setAvailableFaculty(getAvailableFacultyByDate(date, getAllFaculty()));
    }
    setDataVersion(v => v + 1);
    void syncBackupToBlob(['duties', 'history', 'faculty']);
  };

  const addRoom = (shift: 1 | 2) => {
    const shiftDuration = shift === 1 ? duration1 : duration2;
    const roomwiseEnabled = shift === 1 ? roomwiseHours1 : roomwiseHours2;
    const newRoom: Room = { 
      id: Date.now(), 
      roomNo: '', 
      students: '', 
      invigilators: '1',
      dutyHours: roomwiseEnabled ? normalizeShiftDurationHours(shiftDuration) : undefined,
      slots: createSlots(1, [])
    };
    if (shift === 1) setRooms1([...rooms1, newRoom]);
    else setRooms2([...rooms2, newRoom]);
  };

  const removeRoom = (shift: 1 | 2, roomId: number) => {
    if (shift === 1) {
      const room = rooms1.find(r => r.id === roomId);
      if (room) {
        // Faculty in deleted room become available again (automatically handled by filtering)
        setRooms1(rooms1.filter(r => r.id !== roomId));
      }
    } else {
      const room = rooms2.find(r => r.id === roomId);
      if (room) {
        setRooms2(rooms2.filter(r => r.id !== roomId));
      }
    }
  };

  const updateRoom = (shift: 1 | 2, id: number, field: 'roomNo' | 'students' | 'invigilators' | 'dutyHours', value: string) => {
    if (shift === 1) {
      setRooms1(rooms1.map(r => {
        if (r.id === id) {
          const updated = {
            ...r,
            [field]: field === 'dutyHours' ? normalizeShiftDurationHours(value) : value
          };
          // If invigilators count changes, update slots
          if (field === 'invigilators') {
            updated.slots = createSlots(parseInt(value || '0'), r.slots);
          }
          return updated;
        }
        return r;
      }));
    } else {
      setRooms2(rooms2.map(r => {
        if (r.id === id) {
          const updated = {
            ...r,
            [field]: field === 'dutyHours' ? normalizeShiftDurationHours(value) : value
          };
          if (field === 'invigilators') {
            updated.slots = createSlots(parseInt(value || '0'), r.slots);
          }
          return updated;
        }
        return r;
      }));
    }
  };

  const toggleRoomwiseHours = (shift: 1 | 2, enabled: boolean) => {
    if (shift === 1) {
      setRoomwiseHours1(enabled);
      setRooms1(prev => normalizeRoomsForHours(prev, enabled, duration1));
      return;
    }
    setRoomwiseHours2(enabled);
    setRooms2(prev => normalizeRoomsForHours(prev, enabled, duration2));
  };

  // Drag and Drop Handlers
  const handleDragStart = (e: React.DragEvent, item: DragItem) => {
    setDraggedItem(item);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const removeFacultyFromRooms = (rooms: Room[], facultyName: string): Room[] => {
    return rooms.map(room => ({
      ...room,
      slots: room.slots.map(slot =>
        slot.facultyName === facultyName ? { ...slot, facultyName: null } : slot
      )
    }));
  };

  const clearFacultyFromShift = (rooms: Room[], supervisor: string, facultyName: string) => {
    return {
      rooms: removeFacultyFromRooms(rooms, facultyName),
      supervisor: supervisor === facultyName ? '' : supervisor
    };
  };

  const clearSlotById = (rooms: Room[], roomId?: number, slotId?: string): Room[] => {
    if (!roomId || !slotId) return rooms;
    return rooms.map(room => {
      if (room.id !== roomId) return room;
      return {
        ...room,
        slots: room.slots.map(slot =>
          slot.id === slotId ? { ...slot, facultyName: null } : slot
        )
      };
    });
  };

  useEffect(() => {
    const enforceWithinShift = (rooms: Room[], supervisor: string, blocked?: Set<string>) => {
      const seen = new Set<string>(blocked || []);
      let nextSupervisor = supervisor;
      if (nextSupervisor && seen.has(nextSupervisor)) {
        nextSupervisor = '';
      }
      if (nextSupervisor) seen.add(nextSupervisor);

      const nextRooms = rooms.map(room => ({
        ...room,
        slots: room.slots.map(slot => {
          if (!slot.facultyName) return slot;
          if (seen.has(slot.facultyName)) return { ...slot, facultyName: null };
          seen.add(slot.facultyName);
          return slot;
        })
      }));

      return { rooms: nextRooms, supervisor: nextSupervisor, seen };
    };

    const shift1 = enforceWithinShift(rooms1, super1);
    let nextRooms1 = shift1.rooms;
    let nextSuper1 = shift1.supervisor;
    let nextRooms2 = rooms2;
    let nextSuper2 = super2;

    if (allowRepeatDuty) {
      const shift2 = enforceWithinShift(rooms2, super2);
      nextRooms2 = shift2.rooms;
      nextSuper2 = shift2.supervisor;
    } else {
      const shift2 = enforceWithinShift(rooms2, super2, shift1.seen);
      nextRooms2 = shift2.rooms;
      nextSuper2 = shift2.supervisor;
    }

    setRooms1(nextRooms1);
    setSuper1(nextSuper1);
    setRooms2(nextRooms2);
    setSuper2(nextSuper2);
  }, [allowRepeatDuty]);

  const applyFacultyToSlot = (
    shift: 1 | 2,
    roomId: number,
    slotId: string,
    item: DragItem
  ) => {
    if (!item.facultyName) return;

    const facultyName = item.facultyName;
    let nextRooms1 = rooms1;
    let nextRooms2 = rooms2;
    let nextSuper1 = super1;
    let nextSuper2 = super2;

    // Whoever is in the target slot now. If we are moving someone out of another
    // slot, they swap places instead of the occupant being dropped.
    const findSlotName = (rooms: Room[], rId?: number, sId?: string) =>
      rooms.find(r => r.id === rId)?.slots.find(sl => sl.id === sId)?.facultyName || null;
    const targetOccupant = findSlotName(shift === 1 ? rooms1 : rooms2, roomId, slotId);
    const hasSource = (item.sourceShift === 1 || item.sourceShift === 2) && item.sourceRoomId !== undefined && Boolean(item.sourceSlotId);
    if (hasSource && item.sourceShift === shift && item.sourceRoomId === roomId && item.sourceSlotId === slotId) return;
    const swapName = hasSource && targetOccupant && targetOccupant !== facultyName ? targetOccupant : null;

    // Remove from source slot if moving an already assigned faculty.
    if (item.sourceShift === 1) {
      nextRooms1 = clearSlotById(nextRooms1, item.sourceRoomId, item.sourceSlotId);
    } else if (item.sourceShift === 2) {
      nextRooms2 = clearSlotById(nextRooms2, item.sourceRoomId, item.sourceSlotId);
    }

    // Enforce single assignment per shift (also prevent supervisor+slot duplicates)
    if (shift === 1) {
      const cleared = clearFacultyFromShift(nextRooms1, nextSuper1, facultyName);
      nextRooms1 = cleared.rooms;
      nextSuper1 = cleared.supervisor;
    } else {
      const cleared = clearFacultyFromShift(nextRooms2, nextSuper2, facultyName);
      nextRooms2 = cleared.rooms;
      nextSuper2 = cleared.supervisor;
    }

    // If repeat duty is disabled, remove from the other shift too
    if (!allowRepeatDuty) {
      if (shift === 1) {
        const clearedOther = clearFacultyFromShift(nextRooms2, nextSuper2, facultyName);
        nextRooms2 = clearedOther.rooms;
        nextSuper2 = clearedOther.supervisor;
      } else {
        const clearedOther = clearFacultyFromShift(nextRooms1, nextSuper1, facultyName);
        nextRooms1 = clearedOther.rooms;
        nextSuper1 = clearedOther.supervisor;
      }
    }

    const applyToRooms = (rooms: Room[]) =>
      rooms.map(room => {
        if (room.id !== roomId) return room;
        return {
          ...room,
          slots: room.slots.map(slot =>
            slot.id === slotId ? { ...slot, facultyName } : slot
          )
        };
      });

    // "Do not pair" check for each person who ends up in a new room.
    if (isAdminMode) {
      const clashesFor = (person: string, rooms: Room[], rId: number, sId: string) => {
        const avoidNames = new Set(getAvoidNamesFor(person));
        if (avoidNames.size === 0) return [] as string[];
        const room = rooms.find(r => r.id === rId);
        return (room?.slots || [])
          .filter(sl => sl.id !== sId && sl.facultyName && sl.facultyName !== swapName && avoidNames.has(sl.facultyName))
          .map(sl => sl.facultyName as string);
      };
      const messages: string[] = [];
      const c1 = clashesFor(facultyName, shift === 1 ? nextRooms1 : nextRooms2, roomId, slotId);
      if (c1.length) messages.push(`${facultyName} and ${c1.join(', ')}`);
      if (swapName && item.sourceRoomId !== undefined && item.sourceSlotId) {
        const c2 = clashesFor(swapName, item.sourceShift === 1 ? nextRooms1 : nextRooms2, item.sourceRoomId, item.sourceSlotId)
          .filter(n => n !== facultyName);
        if (c2.length) messages.push(`${swapName} and ${c2.join(', ')}`);
      }
      if (messages.length > 0) {
        const ok = window.confirm(
          `${messages.join('; ')} ${messages.length > 1 ? 'are pairs' : 'are'} on the Don't-pair list.\n\n` +
          'Only in an emergency: put them in the same room anyway?'
        );
        if (!ok) return;
      }
    }

    if (shift === 1) {
      nextRooms1 = applyToRooms(nextRooms1);
    } else {
      nextRooms2 = applyToRooms(nextRooms2);
    }

    if (swapName && item.sourceRoomId !== undefined && item.sourceSlotId) {
      const putBack = (rooms: Room[]) => rooms.map(room => room.id !== item.sourceRoomId ? room : {
        ...room,
        slots: room.slots.map(sl => sl.id === item.sourceSlotId ? { ...sl, facultyName: swapName } : sl)
      });
      if (item.sourceShift === 1) nextRooms1 = putBack(nextRooms1);
      else nextRooms2 = putBack(nextRooms2);
    }

    setRooms1(nextRooms1);
    setSuper1(nextSuper1);
    setRooms2(nextRooms2);
    setSuper2(nextSuper2);
  };

  const handleTapTargetSlot = (shift: 1 | 2, roomId: number, slotId: string) => {
    if (!moveSource) return;
    applyFacultyToSlot(shift, roomId, slotId, {
      type: 'faculty',
      facultyName: moveSource.name,
      sourceShift: moveSource.shift,
      sourceRoomId: moveSource.roomId,
      sourceSlotId: moveSource.slotId
    });
    setMoveSource(null);
  };

  // ---------- Smart fill / reshuffle ----------
  const roomsState1 = rooms1;
  const roomsState2 = rooms2;
  const shiftModeState = shiftMode;
  const runSmart = (
    mode: 'fill' | 'reshuffle',
    override?: { rooms1: Room[]; rooms2: Room[]; shiftMode: 'both' | 'forenoon' | 'afternoon' }
  ) => {
    if (!requireAdminMode('Smart Fill')) return;
    const rooms1 = override?.rooms1 ?? roomsState1;
    const rooms2 = override?.rooms2 ?? roomsState2;
    const shiftMode = override?.shiftMode ?? shiftModeState;
    const hasAny = [...(shiftMode !== 'afternoon' ? rooms1 : []), ...(shiftMode !== 'forenoon' ? rooms2 : [])]
      .some(r => r.slots.some(sl => sl.facultyName));
    if (mode === 'reshuffle' && hasAny) {
      const ok = window.confirm('Reshuffle replaces all invigilators on this date (supervisors are kept). You can Undo afterwards. Continue?');
      if (!ok) return;
    }
    const idToName = new Map(allFaculty.map(f => [f.id, f.name]));
    const pastLoad = new Map<string, number>();
    const pastSupervisorLoad = new Map<string, number>();
    allHistory.forEach(h => {
      if (h.date === selectedDate) return;
      const name = idToName.get(h.facultyId);
      if (!name) return;
      pastLoad.set(name, (pastLoad.get(name) || 0) + 1);
      if (h.role === 'supervisor') pastSupervisorLoad.set(name, (pastSupervisorLoad.get(name) || 0) + 1);
    });
    const result = runSmartFill({
      mode,
      shiftMode,
      allowRepeatDuty,
      rooms1,
      rooms2,
      super1,
      super2,
      candidates: availableFaculty.filter(f => !f.dutyExempt),
      pastLoad,
      pastSupervisorLoad,
      affinity: buildAffinity(allAssignments, selectedDate),
      isAvoidPair: (a, b) => {
        const fa = facultyByName.get(a);
        const fb = facultyByName.get(b);
        return Boolean(fa && fb && isAvoidPair(avoidPairs, fa.id, fb.id));
      },
      rules: settings.rules,
      floorOf: (roomNo) => getRoomInfo(roomNo)?.floor,
      ageOf: (name) => {
        const by = facultyByName.get(name)?.birthYear;
        const year = parseInt(selectedDate.slice(0, 4), 10);
        return by && year ? year - by : undefined;
      }
    });
    setSmartUndo({ rooms1: roomsState1, rooms2: roomsState2, super1, super2 });
    setRooms1(result.rooms1);
    setRooms2(result.rooms2);
    setSuper1(result.super1);
    setSuper2(result.super2);
    setMoveSource(null);
    setSmartReport({ ...result.report, mode, learnedFrom: allAssignments.filter(a => a.date !== selectedDate).length });
  };

  const undoSmart = () => {
    if (!smartUndo) return;
    setRooms1(smartUndo.rooms1);
    setRooms2(smartUndo.rooms2);
    setSuper1(smartUndo.super1);
    setSuper2(smartUndo.super2);
    setSmartUndo(null);
    setSmartReport(null);
  };

  const handleDropOnSlot = (shift: 1 | 2, roomId: number, slotId: string) => {
    if (!draggedItem || !draggedItem.facultyName) return;
    applyFacultyToSlot(shift, roomId, slotId, draggedItem);
    setDraggedItem(null);
  };

  const handleSelectSlotFaculty = (shift: 1 | 2, roomId: number, slotId: string, facultyName: string) => {
    if (!facultyName) {
      removeFromSlot(shift, roomId, slotId);
      return;
    }
    applyFacultyToSlot(shift, roomId, slotId, { type: 'faculty', facultyName });
  };

  const handleSupervisorChange = (shift: 1 | 2, value: string) => {
    if (shift === 1) {
      if (!value) {
        setSuper1('');
        return;
      }
      let nextRooms1 = removeFacultyFromRooms(rooms1, value);
      let nextSuper1 = value;
      let nextRooms2 = rooms2;
      let nextSuper2 = super2;

      if (!allowRepeatDuty) {
        const clearedOther = clearFacultyFromShift(rooms2, super2, value);
        nextRooms2 = clearedOther.rooms;
        nextSuper2 = clearedOther.supervisor;
      }

      setRooms1(nextRooms1);
      setSuper1(nextSuper1);
      setRooms2(nextRooms2);
      setSuper2(nextSuper2);
      return;
    }

    if (!value) {
      setSuper2('');
      return;
    }
    let nextRooms2 = removeFacultyFromRooms(rooms2, value);
    let nextSuper2 = value;
    let nextRooms1 = rooms1;
    let nextSuper1 = super1;

    if (!allowRepeatDuty) {
      const clearedOther = clearFacultyFromShift(rooms1, super1, value);
      nextRooms1 = clearedOther.rooms;
      nextSuper1 = clearedOther.supervisor;
    }

    setRooms1(nextRooms1);
    setSuper1(nextSuper1);
    setRooms2(nextRooms2);
    setSuper2(nextSuper2);
  };

  const removeFromSlot = (shift: 1 | 2, roomId: number, slotId: string) => {
    const rooms = shift === 1 ? rooms1 : rooms2;
    const setRooms = shift === 1 ? setRooms1 : setRooms2;

    const updatedRooms = rooms.map(room => {
      if (room.id === roomId) {
        return {
          ...room,
          slots: room.slots.map(slot =>
            slot.id === slotId ? { ...slot, facultyName: null } : slot
          )
        };
      }
      return room;
    });

    setRooms(updatedRooms);
  };

  const buildAssignment = (): DutyAssignment => {
    const existing = getDutyAssignmentByDate(selectedDate);
    const now = new Date().toISOString();
    const assignment: DutyAssignment = {
      id: existing?.id || `duty-${selectedDate}`,
      date: selectedDate,
      course,
      semester,
      year,
      curriculum,
      shiftMode,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    if (shiftMode !== 'afternoon') {
      const shift1Duration = normalizeShiftDurationHours(duration1);
      assignment.shift1 = {
        time: time1,
        durationHours: shift1Duration,
        roomwiseHoursEnabled: roomwiseHours1,
        supervisor: super1,
        rooms: normalizeRoomsForHours(rooms1, roomwiseHours1, shift1Duration)
      };
    }

    if (shiftMode !== 'forenoon') {
      const shift2Duration = normalizeShiftDurationHours(duration2);
      assignment.shift2 = {
        time: time2,
        durationHours: shift2Duration,
        roomwiseHoursEnabled: roomwiseHours2,
        supervisor: super2,
        rooms: normalizeRoomsForHours(rooms2, roomwiseHours2, shift2Duration)
      };
    }

    return assignment;
  };

  const clearDraftForDate = (date: string) => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(`${DRAFT_KEY_PREFIX}${date}`);
  };

  const clearAllDrafts = () => {
    if (typeof window === 'undefined') return;
    Object.keys(localStorage)
      .filter(key => key.startsWith(DRAFT_KEY_PREFIX))
      .forEach(key => localStorage.removeItem(key));
  };

  const saveCurrentAssignment = () => {
    if (!requireAdminMode('Saving roster')) return;
    const assignment = buildAssignment();
    saveDutyAssignment(assignment);
    updateDutyCounts(assignment);
    clearDraftForDate(selectedDate);
    setDataVersion(v => v + 1);
    void syncBackupToBlob(['duties', 'history', 'faculty']);
  };

  const handlePreviewAndPrint = () => {
    setIsPrintMode(true);
  };

  const handleSaveAndPrint = () => {
    if (!requireAdminMode('Save & Print')) return;
    saveCurrentAssignment();
    setIsPrintMode(true);
  };

  const allocateInvigilators = (rooms: Room[]) => {
    return rooms.map(room => ({
      ...room,
      assignedInvigilators: room.slots
        .filter(s => s.facultyName)
        .map(s => s.facultyName as string)
    }));
  };

  const facultyShortNameMap = new Map(
    allFaculty.map(f => [f.name, f.shortName || f.name])
  );
  const toShortName = (name: string) => facultyShortNameMap.get(name) || name;

  const csvEscape = (value: string) => `"${value.replace(/"/g, '""')}"`;

  const buildRosterCsv = () => {
    const allAssignments = getAllDutyAssignments();
    const allDates = Array.from(new Set(allAssignments.map(a => a.date))).sort();

    const dates = exportAllDates
      ? allDates
      : allDates.filter(d => d >= exportFrom && d <= exportTo);

    const history = getAllDutyHistory();
    const assignedByDate = new Map<string, Map<string, string[]>>();
    const labelFor = (shift: number, role: string) =>
      `S${shift}-${role === 'supervisor' ? 'Supervisor' : 'Invigilator'}`;
    const orderFor = (label: string) => {
      if (label === 'S1-Supervisor') return 1;
      if (label === 'S1-Invigilator') return 2;
      if (label === 'S2-Supervisor') return 3;
      if (label === 'S2-Invigilator') return 4;
      return 9;
    };

    history.forEach(h => {
      if (!assignedByDate.has(h.date)) assignedByDate.set(h.date, new Map());
      const byFaculty = assignedByDate.get(h.date)!;
      if (!byFaculty.has(h.facultyId)) byFaculty.set(h.facultyId, []);
      const list = byFaculty.get(h.facultyId)!;
      const label = labelFor(h.shift, h.role);
      if (!list.includes(label)) list.push(label);
    });

    const faculty = allFaculty;
    const header = ['Faculty', ...dates].map(csvEscape).join(',');
    const rows = faculty.map(f => {
      const cells = dates.map(d => {
        const labels = assignedByDate.get(d)?.get(f.id) || [];
        return labels.sort((a, b) => orderFor(a) - orderFor(b)).join(' | ');
      });
      return [f.name, ...cells].map(csvEscape).join(',');
    });

    return [header, ...rows].join('\n');
  };

  const downloadRosterCsv = () => {
    const assignments = getAllDutyAssignments();
    if (!assignments.length) {
      const message = 'No saved rosters found. Save at least one roster before exporting CSV.';
      setToolNotice({ tone: 'warning', message });
      alert(message);
      return;
    }
    if (!exportAllDates && exportFrom > exportTo) {
      const message = 'Export range is invalid. "From" date must be before or equal to "To" date.';
      setToolNotice({ tone: 'warning', message });
      alert(message);
      return;
    }
    const csv = buildRosterCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duty-roster-${exportAllDates ? 'all' : `${exportFrom}_to_${exportTo}`}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setToolNotice({
      tone: 'success',
      message: `CSV export created (${exportAllDates ? 'all dates' : `${exportFrom} to ${exportTo}`}).`
    });
  };

  const toggleRemunerationDate = (date: string) => {
    setRemunerationSelectedDates(prev =>
      prev.includes(date) ? prev.filter(item => item !== date) : [...prev, date]
    );
  };

  const validateRemunerationReportRequest = (): boolean => {
    if (savedAssignments.length === 0) {
      const message = 'No saved duties found for remuneration report.';
      setToolNotice({ tone: 'warning', message });
      alert(message);
      return false;
    }
    if (remunerationMode === 'range' && remunerationFrom > remunerationTo) {
      const message = 'Remuneration range is invalid. "From" date must be before or equal to "To" date.';
      setToolNotice({ tone: 'warning', message });
      alert(message);
      return false;
    }
    if (remunerationMode === 'selected' && remunerationSelectedDates.length === 0) {
      const message = 'Select at least one saved date for remuneration report.';
      setToolNotice({ tone: 'warning', message });
      alert(message);
      return false;
    }
    return true;
  };

  const getRemunerationScopeLabel = () => {
    if (remunerationMode === 'all') return 'All saved dates';
    if (remunerationMode === 'range') return `${remunerationFrom} to ${remunerationTo}`;
    const labels = [...remunerationSelectedDates]
      .sort((a, b) => a.localeCompare(b))
      .map(date => formatISODateLocal(date, 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' }));
    return labels.join(', ');
  };

  const downloadRemunerationCsv = () => {
    if (!validateRemunerationReportRequest()) return;

    const header = ['Faculty Name', 'Department', 'Designation', 'Duty Count', 'Duty Hours', 'Rate/Hour', 'Amount'];
    const rows = remunerationRows.map(row => [
      row.name,
      row.department,
      row.designation,
      String(row.dutyCount),
      row.hours.toFixed(2),
      rateCellText,
      row.amount.toFixed(2)
    ]);
    const totals = ['TOTAL', '', '', String(remunerationTotals.duties), remunerationTotals.hours.toFixed(2), '', remunerationTotals.amount.toFixed(2)];
    const csv = [header, ...rows, totals]
      .map(line => line.map(cell => csvEscape(String(cell))).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duty-remuneration-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setToolNotice({
      tone: 'success',
      message: `Remuneration report generated for ${remunerationAssignments.length} date(s).`
    });
  };

  const downloadRemunerationWord = () => {
    if (!validateRemunerationReportRequest()) return;

    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const scopeLabel = getRemunerationScopeLabel();
    const generatedAt = new Date().toLocaleString('en-GB');
    const rows = remunerationRows
      .map(row => `<tr>
  <td>${escapeHtml(row.name)}</td>
  <td>${escapeHtml(row.department)}</td>
  <td>${escapeHtml(row.designation)}</td>
  <td>${row.dutyCount}</td>
  <td>${row.hours.toFixed(2)}</td>
  <td>${escapeHtml(rateCellText)}</td>
  <td>${row.amount.toFixed(2)}</td>
</tr>`)
      .join('\n');

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Arial, sans-serif; color: #000; font-size: 11pt; margin: 0; }
  h1 { font-size: 14pt; margin: 0 0 6px 0; }
  p { margin: 0 0 6px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 10.5pt; }
  th, td { border: 1px solid #000; padding: 5px; text-align: left; vertical-align: top; }
  th { background: #efefef; font-weight: 700; }
  .totals td { font-weight: 700; }
</style>
</head>
<body>
  <h1>${escapeHtml(settings.college.shortName)} Duty Remuneration Report</h1>
  <p><strong>Scope:</strong> ${escapeHtml(scopeLabel)}</p>
  <p><strong>Generated:</strong> ${escapeHtml(generatedAt)}</p>
  <p><strong>Rate per hour:</strong> ${escapeHtml(rateSummaryText)}</p>
  <table>
    <thead>
      <tr>
        <th>Faculty Name</th>
        <th>Department</th>
        <th>Designation</th>
        <th>Duty Count</th>
        <th>Hours</th>
        <th>Rate/Hour</th>
        <th>Amount (Rs.)</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
      <tr class="totals">
        <td>TOTAL</td>
        <td></td>
        <td></td>
        <td>${remunerationTotals.duties}</td>
        <td>${remunerationTotals.hours.toFixed(2)}</td>
        <td></td>
        <td>${remunerationTotals.amount.toFixed(2)}</td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

    const blob = new Blob([html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duty-remuneration-${new Date().toISOString().slice(0, 10)}.doc`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setToolNotice({
      tone: 'success',
      message: `Remuneration Word report generated for ${remunerationAssignments.length} date(s).`
    });
  };

  const downloadRemunerationPdf = async () => {
    if (!validateRemunerationReportRequest()) return;
    const { jsPDF } = await import('jspdf');

    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 10;
    const tableWidth = pageWidth - margin * 2;
    const columns = [
      { key: 'name', title: 'Faculty', width: 44 },
      { key: 'department', title: 'Department', width: 27 },
      { key: 'designation', title: 'Designation', width: 36 },
      { key: 'dutyCount', title: 'Duties', width: 14 },
      { key: 'hours', title: 'Hours', width: 14 },
      { key: 'rate', title: 'Rate', width: 14 },
      { key: 'amount', title: 'Amount', width: 24 }
    ];
    const effectiveWidth = columns.reduce((sum, col) => sum + col.width, 0);
    const scale = tableWidth / effectiveWidth;
    columns.forEach(col => { col.width = Number((col.width * scale).toFixed(2)); });

    let y = 12;
    const lineHeight = 4.8;
    const minRowHeight = 7.2;

    const addPageIfNeeded = (requiredHeight: number) => {
      if (y + requiredHeight <= pageHeight - 10) return;
      pdf.addPage();
      y = 12;
      drawHeader(true);
      drawTableHeader();
    };

    const drawHeader = (continuation = false) => {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.text(`${settings.college.shortName} Duty Remuneration Report`, margin, y);
      y += 5;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      const title = continuation ? `Scope (continued): ${getRemunerationScopeLabel()}` : `Scope: ${getRemunerationScopeLabel()}`;
      pdf.text(title, margin, y);
      y += 4;
      pdf.text(`Rate/hour: ${rateSummaryText.replace('₹', 'Rs. ')}`, margin, y);
      y += 6;
    };

    const drawTableHeader = () => {
      let x = margin;
      pdf.setLineWidth(0.2);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      columns.forEach(col => {
        pdf.rect(x, y, col.width, minRowHeight);
        pdf.text(col.title, x + 1.5, y + 4.8);
        x += col.width;
      });
      y += minRowHeight;
    };

    const drawRow = (cells: string[], bold = false) => {
      const wrapped = cells.map((cell, index) => pdf.splitTextToSize(cell, columns[index].width - 2.5) as string[]);
      const rowHeight = Math.max(minRowHeight, Math.max(...wrapped.map(lines => Math.max(1, lines.length))) * lineHeight);
      addPageIfNeeded(rowHeight);
      let x = margin;
      pdf.setLineWidth(0.2);
      pdf.setFont('helvetica', bold ? 'bold' : 'normal');
      pdf.setFontSize(8.5);
      wrapped.forEach((lines, index) => {
        pdf.rect(x, y, columns[index].width, rowHeight);
        pdf.text(lines, x + 1.2, y + 4.5);
        x += columns[index].width;
      });
      y += rowHeight;
    };

    drawHeader();
    drawTableHeader();
    remunerationRows.forEach(row => {
      drawRow([
        row.name,
        row.department,
        row.designation,
        String(row.dutyCount),
        row.hours.toFixed(2),
        rateCellText,
        row.amount.toFixed(2)
      ]);
    });
    drawRow(
      [
        'TOTAL',
        '',
        '',
        String(remunerationTotals.duties),
        remunerationTotals.hours.toFixed(2),
        '',
        remunerationTotals.amount.toFixed(2)
      ],
      true
    );

    const blob = pdf.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duty-remuneration-${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setToolNotice({
      tone: 'success',
      message: `Remuneration PDF report generated for ${remunerationAssignments.length} date(s).`
    });
  };

  const handleResetDate = () => {
    if (!requireAdminMode('Reset Selected Date')) return;
    const ok = window.confirm(`Reset saved duty and duty counts for ${selectedDate}? This cannot be undone.`);
    if (!ok) return;
    resetDutyCountsForDate(selectedDate);
    deleteDutyAssignment(selectedDate);
    clearDraftForDate(selectedDate);
    loadDutyAssignment(selectedDate);
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
    setDataVersion(v => v + 1);
    setToolNotice({ tone: 'success', message: `Reset completed for ${selectedDate}.` });
    void syncBackupToBlob(['duties', 'history', 'faculty']);
  };

  const handleResetAll = () => {
    if (!requireAdminMode('Reset All Data')) return;
    const ok = window.confirm('Reset ALL saved duty rosters and duty counts? This cannot be undone.');
    if (!ok) return;
    resetAllDutyCounts();
    clearAllDutyAssignments();
    clearAllDrafts();
    loadDutyAssignment(selectedDate);
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
    setDataVersion(v => v + 1);
    setToolNotice({ tone: 'success', message: 'All roster and duty-count data has been reset.' });
    void syncBackupToBlob(['duties', 'history', 'faculty']);
  };

  const startEditFaculty = () => {
    if (!requireAdminMode('Editing faculty')) return;
    if (!selectedFaculty) return;
    const fidDays = parseFidDays(selectedFaculty.fid || '');
    const unavailableDates = parseUnavailableDates(selectedFaculty.unavailable || '');
    setFacultyEdit({
      designation: selectedFaculty.designation || '',
      department: selectedFaculty.department || '',
      fid: formatFidDays(fidDays),
      shortName: selectedFaculty.shortName || '',
      unavailable: formatUnavailableDates(unavailableDates),
      gender: selectedFaculty.gender || '',
      facultyShift: getFacultyShiftLabel(selectedFaculty),
      birthYear: selectedFaculty.birthYear ? String(selectedFaculty.birthYear) : '',
      email: selectedFaculty.email || ''
    });
    setUnavailableDateInput('');
    setIsEditingFaculty(true);
  };

  const cancelEditFaculty = () => {
    setIsEditingFaculty(false);
    setUnavailableDateInput('');
  };

  const saveEditedFaculty = () => {
    if (!requireAdminMode('Saving faculty changes')) return;
    if (!selectedFaculty) return;
    if (!facultyEdit.department.trim() || !facultyEdit.designation.trim()) {
      alert('Department and Designation are required.');
      return;
    }
    const updated = updateFacultyRecord(selectedFaculty.id, {
      department: facultyEdit.department.trim(),
      designation: facultyEdit.designation.trim(),
      fid: formatFidDays(parseFidDays(facultyEdit.fid)),
      shortName: facultyEdit.shortName.trim() || undefined,
      unavailable: formatUnavailableDates(parseUnavailableDates(facultyEdit.unavailable)) || undefined,
      gender: facultyEdit.gender || undefined,
      facultyShift: facultyEdit.facultyShift || undefined,
      birthYear: /^(19|20)\d{2}$/.test(facultyEdit.birthYear.trim()) ? parseInt(facultyEdit.birthYear.trim(), 10) : undefined,
      email: facultyEdit.email.trim().toLowerCase() || undefined
    });
    if (!updated) {
      alert('Failed to update faculty record.');
      return;
    }
    setSelectedFaculty(updated);
    setIsEditingFaculty(false);
    setUnavailableDateInput('');
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
    setDataVersion(v => v + 1);
    void syncBackupToBlob(['faculty']);
  };

  const toggleFidDay = (day: string) => {
    setFacultyEdit(prev => {
      const selected = parseFidDays(prev.fid);
      const next = selected.includes(day)
        ? selected.filter(d => d !== day)
        : [...selected, day];
      return { ...prev, fid: formatFidDays(next) };
    });
  };

  const addUnavailableDate = () => {
    if (!unavailableDateInput) return;
    setFacultyEdit(prev => {
      const existing = parseUnavailableDates(prev.unavailable);
      return {
        ...prev,
        unavailable: formatUnavailableDates([...existing, unavailableDateInput])
      };
    });
    setUnavailableDateInput('');
  };

  const removeUnavailableDate = (date: string) => {
    setFacultyEdit(prev => {
      const next = parseUnavailableDates(prev.unavailable).filter(d => d !== date);
      return { ...prev, unavailable: formatUnavailableDates(next) };
    });
  };

  const resetNewFacultyForm = () => {
    setNewFacultyForm({
      id: '',
      name: '',
      designation: '',
      department: '',
      fid: '',
      shortName: '',
      unavailable: '',
      gender: '',
      facultyShift: ''
    });
    setNewUnavailableDateInput('');
  };

  const openAddFacultyModal = () => {
    if (!requireAdminMode('Adding faculty')) return;
    resetNewFacultyForm();
    setIsAddFacultyOpen(true);
  };

  const closeAddFacultyModal = () => {
    setIsAddFacultyOpen(false);
    resetNewFacultyForm();
  };

  const toggleNewFacultyFidDay = (day: string) => {
    setNewFacultyForm(prev => {
      const selected = parseFidDays(prev.fid);
      const next = selected.includes(day)
        ? selected.filter(d => d !== day)
        : [...selected, day];
      return { ...prev, fid: formatFidDays(next) };
    });
  };

  const addNewFacultyUnavailableDate = () => {
    if (!newUnavailableDateInput) return;
    setNewFacultyForm(prev => {
      const existing = parseUnavailableDates(prev.unavailable);
      return {
        ...prev,
        unavailable: formatUnavailableDates([...existing, newUnavailableDateInput])
      };
    });
    setNewUnavailableDateInput('');
  };

  const removeNewFacultyUnavailableDate = (date: string) => {
    setNewFacultyForm(prev => {
      const next = parseUnavailableDates(prev.unavailable).filter(d => d !== date);
      return { ...prev, unavailable: formatUnavailableDates(next) };
    });
  };

  const saveNewFaculty = () => {
    if (!requireAdminMode('Adding faculty')) return;
    const id = newFacultyForm.id.trim();
    const name = newFacultyForm.name.trim();
    const designation = newFacultyForm.designation.trim();
    const department = newFacultyForm.department.trim();

    if (!id || !name || !designation || !department) {
      alert('Faculty ID, Name, Department, and Designation are required.');
      return;
    }

    const byId = allFaculty.some(f => f.id.trim().toLowerCase() === id.toLowerCase());
    if (byId) {
      alert('Faculty ID already exists. Please use a unique ID.');
      return;
    }
    const byName = allFaculty.some(f => f.name.trim().toLowerCase() === name.toLowerCase());
    if (byName) {
      alert('Faculty name already exists. Please use a unique name.');
      return;
    }

    const newRecord: Faculty = {
      id,
      name,
      designation,
      department,
      fid: formatFidDays(parseFidDays(newFacultyForm.fid)),
      dutyCount: 0,
      shortName: newFacultyForm.shortName.trim() || undefined,
      unavailable: formatUnavailableDates(parseUnavailableDates(newFacultyForm.unavailable)) || undefined,
      gender: newFacultyForm.gender || undefined,
      facultyShift: newFacultyForm.facultyShift || undefined
    };

    const latest = getAllFaculty();
    replaceFacultyData([...latest, newRecord]);
    setDataVersion(v => v + 1);
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
    setSelectedFaculty(newRecord);
    setIsEditingFaculty(false);
    closeAddFacultyModal();
    void syncBackupToBlob(['faculty']);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST', cache: 'no-store', credentials: 'include' });
    } finally {
      setSession(null);
      router.replace('/login');
      router.refresh();
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    }
  };

  useEffect(() => {
    setTime1(prev => (prev === DEFAULT_SETTINGS.shifts.shift1.defaultTime ? settings.shifts.shift1.defaultTime : prev));
    setTime2(prev => (prev === DEFAULT_SETTINGS.shifts.shift2.defaultTime ? settings.shifts.shift2.defaultTime : prev));
  }, [settings.shifts.shift1.defaultTime, settings.shifts.shift2.defaultTime]);

  const loadUsersList = async () => {
    try {
      const res = await fetch('/api/users', { cache: 'no-store', credentials: 'include' });
      if (!res.ok) throw new Error();
      setUsersState(await res.json());
    } catch {
      setSettingsMessage('Could not load users.');
    }
  };

  const saveSettingsDraft = async () => {
    const next = normalizeSettings(settingsDraft);
    saveLocalSettings(next);
    setSettings(next);
    setSettingsDraft(next);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(next)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
      setSettingsMessage(body.skipped ? 'Saved in this browser (cloud storage is not configured on the server).' : 'Settings saved for everyone.');
    } catch (e: any) {
      setSettingsMessage(`Saved in this browser only: ${e.message || 'server error'}`);
    }
  };

  const saveUsersList = async (users: AppUser[]) => {
    try {
      const res = await fetch('/api/users', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ users })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
      setUsersState(prev => (prev ? { ...prev, users: body.users } : prev));
      setSettingsMessage('Users saved. Changes apply at once.');
    } catch (e: any) {
      setSettingsMessage(e.message || 'Could not save users.');
    }
  };

  const renderSettingsPanel = () => {
    if (!settingsOpen) return null;
    const d = settingsDraft;
    const setD = (fn: (prev: CollegeSettings) => CollegeSettings) => setSettingsDraft(prev => fn(prev));
    const input = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm';
    const label = 'block text-xs font-medium text-slate-600 mb-1';
    const tabs: { id: typeof settingsTab; label: string }[] = [
      { id: 'college', label: 'College' }, { id: 'rooms', label: 'Rooms' }, { id: 'shifts', label: 'Shifts' },
      { id: 'rules', label: 'Rules' }, { id: 'pay', label: 'Remuneration' }, { id: 'users', label: 'Users & roles' }
    ];
    return (
      <div className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4">
        <div className="w-full sm:max-w-3xl theme-card sm:rounded-xl border border-slate-200 shadow-2xl flex flex-col max-h-screen sm:max-h-[90vh]">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><Shield size={18} />College settings</h3>
            <button type="button" onClick={() => setSettingsOpen(false)} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Close"><X size={18} /></button>
          </div>
          <div className="px-3 sm:px-5 pt-3 flex gap-1 overflow-x-auto border-b border-slate-200">
            {tabs.map(t => (
              <button key={t.id} type="button"
                onClick={() => { setSettingsTab(t.id); setSettingsMessage(''); if (t.id === 'users' && !usersState) void loadUsersList(); }}
                className={`px-3 py-2 text-sm rounded-t-lg whitespace-nowrap ${settingsTab === t.id ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
            {settingsTab === 'college' && (
              <>
                <div><label className={label}>College name (printed under signatures and on reports)</label>
                  <input className={input} value={d.college.name} onChange={e => setD(p => ({ ...p, college: { ...p.college, name: e.target.value } }))} /></div>
                <div><label className={label}>Short name (used in titles, e.g. &quot;{d.college.shortName} Duty Roster&quot;)</label>
                  <input className={input} value={d.college.shortName} onChange={e => setD(p => ({ ...p, college: { ...p.college, shortName: e.target.value } }))} /></div>
              </>
            )}

            {settingsTab === 'rooms' && (
              <>
                <p className="text-xs text-slate-600">Capacity is used only for a warning. Floor: 0 = ground floor; leave blank if unknown. Combined rooms like &quot;27+28&quot; can be listed too.</p>
                <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 text-xs font-medium text-slate-600 px-1">
                  <span>Room no.</span><span>Capacity</span><span>Floor</span><span />
                </div>
                <div className="space-y-2">
                  {d.rooms.map((r, i) => (
                    <div key={`room-set-${i}`} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                      <input className={input} value={r.roomNo} onChange={e => setD(p => ({ ...p, rooms: p.rooms.map((x, j) => j === i ? { ...x, roomNo: e.target.value } : x) }))} />
                      <input className={input} type="number" min={0} value={r.capacity} onChange={e => setD(p => ({ ...p, rooms: p.rooms.map((x, j) => j === i ? { ...x, capacity: Number(e.target.value) || 0 } : x) }))} />
                      <input className={input} type="number" value={r.floor ?? ''} onChange={e => setD(p => ({ ...p, rooms: p.rooms.map((x, j) => j === i ? { ...x, floor: e.target.value === '' ? undefined : Number(e.target.value) } : x) }))} />
                      <button type="button" onClick={() => setD(p => ({ ...p, rooms: p.rooms.filter((_, j) => j !== i) }))} className="p-2 rounded text-rose-600 hover:bg-rose-50" aria-label="Remove room"><Trash2 size={15} /></button>
                    </div>
                  ))}
                </div>
                <button type="button" onClick={() => setD(p => ({ ...p, rooms: [...p.rooms, { roomNo: '', capacity: 0 }] }))}
                  className="px-3 py-2 rounded-lg border border-blue-300 text-blue-700 hover:bg-blue-50 text-sm font-medium flex items-center gap-1"><Plus size={15} />Add room</button>
              </>
            )}

            {settingsTab === 'shifts' && (
              <div className="grid sm:grid-cols-2 gap-4">
                {(['shift1', 'shift2'] as const).map((k, i) => (
                  <div key={k} className="space-y-2 theme-panel border border-slate-200 rounded-lg p-3">
                    <div className="text-sm font-semibold text-slate-800">Shift {i + 1}</div>
                    <div><label className={label}>Name</label>
                      <input className={input} value={d.shifts[k].name} onChange={e => setD(p => ({ ...p, shifts: { ...p.shifts, [k]: { ...p.shifts[k], name: e.target.value } } }))} /></div>
                    <div><label className={label}>Default time label</label>
                      <input className={input} value={d.shifts[k].defaultTime} onChange={e => setD(p => ({ ...p, shifts: { ...p.shifts, [k]: { ...p.shifts[k], defaultTime: e.target.value } } }))} /></div>
                  </div>
                ))}
              </div>
            )}

            {settingsTab === 'rules' && (
              <div className="space-y-4 text-sm text-slate-800">
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-blue-600" checked={d.rules.femalePerRoom}
                  onChange={e => setD(p => ({ ...p, rules: { ...p.rules, femalePerRoom: e.target.checked } }))} />
                  <span>At least one female invigilator in every room <span className="block text-xs text-slate-500">Smart Fill follows it; a warning shows when a room has only male invigilators.</span></span></label>
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-blue-600" checked={d.rules.morningOutOfShift2}
                  onChange={e => setD(p => ({ ...p, rules: { ...p.rules, morningOutOfShift2: e.target.checked } }))} />
                  <span>Keep Morning-section teachers out of Shift 2</span></label>
                <div className="theme-panel border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="font-medium">Invigilators per room (used when importing a room plan)</div>
                  <div className="grid grid-cols-3 gap-2">
                    {([['studentsPerInvigilator', 'One invigilator per … students'], ['minInvigilators', 'At least … per room'], ['smallRoomMax', 'Only 1 if students ≤ (0 = off)']] as const).map(([k, l]) => (
                      <div key={k}><label className={label}>{l}</label>
                        <input className={input} type="number" min={0} value={d.rules.invigilation[k]}
                          onChange={e => setD(p => ({ ...p, rules: { ...p.rules, invigilation: { ...p.rules.invigilation, [k]: Number(e.target.value) || 0 } } }))} /></div>
                    ))}
                  </div>
                  <div className="text-xs text-slate-500">e.g. 45 students → {Math.max(d.rules.invigilation.minInvigilators || 1, Math.ceil(45 / Math.max(1, d.rules.invigilation.studentsPerInvigilator)))} invigilators. The office can also give a number per room.</div>
                </div>
                <div className="theme-panel border border-slate-200 rounded-lg p-3 space-y-3">
                  <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-blue-600" checked={d.rules.seniorFloors.enabled}
                    onChange={e => setD(p => ({ ...p, rules: { ...p.rules, seniorFloors: { ...p.rules.seniorFloors, enabled: e.target.checked } } }))} />
                    <span>Keep senior teachers on lower floors <span className="block text-xs text-slate-500">Uses each teacher&apos;s birth year and each room&apos;s floor.</span></span></label>
                  {d.rules.seniorFloors.enabled && (
                    <div className="grid grid-cols-3 gap-2">
                      {([['mildAge', 'Slight preference from age'], ['seniorAge', 'Ground/1st floor from age'], ['strictAge', 'Almost never upstairs from age']] as const).map(([k, l]) => (
                        <div key={k}><label className={label}>{l}</label>
                          <input className={input} type="number" min={18} max={100} value={d.rules.seniorFloors[k]}
                            onChange={e => setD(p => ({ ...p, rules: { ...p.rules, seniorFloors: { ...p.rules.seniorFloors, [k]: Number(e.target.value) || 0 } } }))} /></div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {settingsTab === 'pay' && (
              <div className="grid sm:grid-cols-3 gap-3">
                <div><label className={label}>Currency symbol</label>
                  <input className={input} value={d.remuneration.currency} onChange={e => setD(p => ({ ...p, remuneration: { ...p.remuneration, currency: e.target.value } }))} /></div>
                <div><label className={label}>Invigilator rate per hour</label>
                  <input className={input} type="number" min={0} step={0.01} value={d.remuneration.invigilatorRatePerHour} onChange={e => setD(p => ({ ...p, remuneration: { ...p.remuneration, invigilatorRatePerHour: Number(e.target.value) || 0 } }))} /></div>
                <div><label className={label}>Supervisor rate per hour</label>
                  <input className={input} type="number" min={0} step={0.01} value={d.remuneration.supervisorRatePerHour} onChange={e => setD(p => ({ ...p, remuneration: { ...p.remuneration, supervisorRatePerHour: Number(e.target.value) || 0 } }))} /></div>
                <p className="sm:col-span-3 text-xs text-slate-500">These are the defaults for remuneration reports and for teachers&apos; own pages. Set 0 if your college does not pay for exam duty.</p>
              </div>
            )}

            {settingsTab === 'users' && (
              <div className="space-y-4 text-sm">
                <div className="text-xs text-slate-600 space-y-1">
                  {Object.entries(ROLE_LABELS).map(([r, l]) => (
                    <div key={r}><b>{l}:</b> {r === 'admin' ? 'everything, including settings, users and faculty records.'
                      : r === 'exam-incharge' ? 'makes and saves duty charts, Smart Fill, the Don’t list.'
                      : r === 'committee' ? 'sees and prints all charts and reports; cannot edit.'
                      : 'sees only their own duties. Add their Google email to their faculty record — no entry needed here.'}</div>
                  ))}
                </div>
                {!usersState ? <p className="text-slate-500">Loading…</p> : (
                  <>
                    {!usersState.storageReady && (
                      <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs">
                        The server needs BLOB_READ_WRITE_TOKEN and BACKUP_ENCRYPTION_KEY before users can be saved (see SETUP.md).
                      </div>
                    )}
                    {usersState.adminEmails.length > 0 && (
                      <div className="text-xs text-slate-600">Always Admin (set on the server in ADMIN_EMAILS): {usersState.adminEmails.join(', ')}</div>
                    )}
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                      {usersState.users.length === 0 && <div className="px-3 py-2 text-slate-500">No users added yet.</div>}
                      {usersState.users.map(u => (
                        <div key={u.email} className="flex flex-wrap items-center gap-2 px-3 py-2">
                          <span className="flex-1 min-w-[180px] text-slate-800">{u.email}{u.name ? <span className="text-slate-500"> · {u.name}</span> : null}</span>
                          <select value={u.role} className="px-2 py-1.5 border border-slate-300 rounded-lg text-sm"
                            onChange={e => void saveUsersList(usersState.users.map(x => x.email === u.email ? { ...x, role: e.target.value as AppUser['role'] } : x))}>
                            {ROLES.filter(r => r !== 'teacher').map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                          </select>
                          <button type="button" className="p-1.5 rounded text-rose-600 hover:bg-rose-50" aria-label="Remove user"
                            onClick={() => { if (window.confirm(`Remove ${u.email}?`)) void saveUsersList(usersState.users.filter(x => x.email !== u.email)); }}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="grid sm:grid-cols-[2fr_1fr_1fr_auto] gap-2">
                      <input className={input} type="email" placeholder="Google email" value={newUser.email} onChange={e => setNewUser(v => ({ ...v, email: e.target.value }))} />
                      <input className={input} placeholder="Name (optional)" value={newUser.name} onChange={e => setNewUser(v => ({ ...v, name: e.target.value }))} />
                      <select className={input} value={newUser.role} onChange={e => setNewUser(v => ({ ...v, role: e.target.value as AppUser['role'] }))}>
                        {ROLES.filter(r => r !== 'teacher').map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                      <button type="button" disabled={!newUser.email.includes('@')}
                        onClick={() => { void saveUsersList([...usersState.users, { email: newUser.email.trim().toLowerCase(), role: newUser.role, name: newUser.name.trim() || undefined }]); setNewUser({ email: '', role: 'committee', name: '' }); }}
                        className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-medium">Add</button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600">{settingsMessage}</span>
            {settingsTab !== 'users' && (
              <div className="flex gap-2">
                <button type="button" onClick={() => setSettingsDraft(normalizeSettings(settings))} className="px-3 py-2 rounded-lg border border-slate-300 text-sm">Discard changes</button>
                <button type="button" onClick={() => void saveSettingsDraft()} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">Save settings</button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ---------- Import room plan (from the exam office) ----------
  const importParsed = useMemo(
    () => (importText.trim()
      ? parseRoomPlan(importText, [settings.shifts.shift1.name, settings.shifts.shift2.name], selectedDate)
      : null),
    [importText, settings.shifts.shift1.name, settings.shifts.shift2.name, selectedDate]
  );

  const invigilatorsFor = (r: PlannedRoom) => r.invigilators || suggestInvigilators(r.students, settings.rules.invigilation);

  const buildRoomsFromPlan = (plan: ShiftPlan, existing: Room[]): Room[] =>
    plan.rooms.map((pr, i) => {
      const count = invigilatorsFor(pr);
      const same = existing.find(r => r.roomNo.trim().toLowerCase() === pr.roomNo.toLowerCase());
      return {
        id: Date.now() + i * 7 + plan.shift * 1000,
        roomNo: pr.roomNo,
        students: String(pr.students),
        invigilators: String(count),
        slots: createSlots(count, same ? same.slots : []).map((sl, j) => ({
          ...sl,
          id: same?.slots[j]?.id || `slot-${plan.date}-${plan.shift}-${i}-${j}`
        }))
      };
    });

  const applyRoomPlan = () => {
    if (!importParsed || importParsed.errors.length || importParsed.plans.length === 0) return;
    if (!requireAdminMode('Importing a room plan')) return;
    const dates = Array.from(new Set(importParsed.plans.map(p => p.date))).sort();
    const skipped: string[] = [];
    const drafted: string[] = [];
    let currentDone = false;
    let current: { rooms1: Room[]; rooms2: Room[]; shiftMode: 'both' | 'forenoon' | 'afternoon' } | null = null;

    dates.forEach(date => {
      const p1 = importParsed.plans.find(p => p.date === date && p.shift === 1);
      const p2 = importParsed.plans.find(p => p.date === date && p.shift === 2);
      const mode: 'both' | 'forenoon' | 'afternoon' = p1 && p2 ? 'both' : p1 ? 'forenoon' : 'afternoon';
      if (date === selectedDate) {
        if (getDutyAssignmentByDate(date) && !window.confirm(`A roster is already saved for ${date}. Replace its rooms with the imported plan? Teachers already placed in a room with the same number stay.`)) {
          skipped.push(`${date} (kept saved roster)`);
          return;
        }
        const r1 = p1 ? buildRoomsFromPlan(p1, rooms1) : rooms1;
        const r2 = p2 ? buildRoomsFromPlan(p2, rooms2) : rooms2;
        setShiftMode(mode);
        if (p1) { setRooms1(r1); if (p1.time) setTime1(p1.time); if (p1.durationHours) setDuration1(p1.durationHours); }
        if (p2) { setRooms2(r2); if (p2.time) setTime2(p2.time); if (p2.durationHours) setDuration2(p2.durationHours); }
        current = { rooms1: r1, rooms2: r2, shiftMode: mode };
        currentDone = true;
        return;
      }
      if (getDutyAssignmentByDate(date)) {
        skipped.push(`${date} (already saved — open it and import again to replace)`);
        return;
      }
      const now = new Date().toISOString();
      const shiftData = (p?: ShiftPlan, fallbackTime?: string) => p ? {
        time: p.time || fallbackTime || '',
        durationHours: normalizeShiftDurationHours(p.durationHours || DEFAULT_SHIFT_DURATION_HOURS),
        roomwiseHoursEnabled: false,
        supervisor: '',
        rooms: buildRoomsFromPlan(p, [])
      } : undefined;
      const draft: DutyAssignment = {
        id: `duty-${date}`,
        date,
        course,
        semester,
        year,
        curriculum,
        shiftMode: mode,
        createdAt: now,
        updatedAt: now,
        ...(p1 ? { shift1: shiftData(p1, settings.shifts.shift1.defaultTime) } : {}),
        ...(p2 ? { shift2: shiftData(p2, settings.shifts.shift2.defaultTime) } : {})
      } as DutyAssignment;
      localStorage.setItem(`${DRAFT_KEY_PREFIX}${date}`, JSON.stringify(draft));
      drafted.push(date);
    });

    const parts: string[] = [];
    if (currentDone) parts.push(`Rooms set up for ${selectedDate}.`);
    if (drafted.length) parts.push(`Ready as drafts (open the date to continue): ${drafted.join(', ')}.`);
    if (skipped.length) parts.push(`Not changed: ${skipped.join('; ')}.`);
    setImportMessage(parts.join(' '));
    if (current && importAutoFill) {
      const c = current as { rooms1: Room[]; rooms2: Room[]; shiftMode: 'both' | 'forenoon' | 'afternoon' };
      runSmart('fill', c);
    }
    if (currentDone || drafted.length) {
      setImportOpen(false);
      setImportText('');
    }
  };

  const downloadRoomPlanTemplate = () => {
    const blob = new Blob([roomPlanTemplateCsv()], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'room-plan-template.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const renderRoomPlanImport = () => {
    if (!importOpen) return null;
    const res = importParsed;
    const shiftName = (n: 1 | 2) => (n === 1 ? settings.shifts.shift1.name : settings.shifts.shift2.name);
    return (
      <div className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4">
        <div className="w-full sm:max-w-4xl theme-card sm:rounded-xl border border-slate-200 shadow-2xl flex flex-col max-h-screen sm:max-h-[92vh]">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><Upload size={18} />Import room plan</h3>
            <button type="button" onClick={() => setImportOpen(false)} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Close"><X size={18} /></button>
          </div>
          <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-sm">
            <p className="text-slate-700">
              Ask the office for the seat allotment in this format, one row per room per shift:
              <b> Date, Shift, Time, Room, Students, Invigilators, Details</b>. Invigilators may be left blank
              (1 per {settings.rules.invigilation.studentsPerInvigilator} students, at least {settings.rules.invigilation.minInvigilators}).
              Paste the cells from Excel or Google Sheets below, or choose a CSV file. Without a Date column, the date open now ({selectedDate}) is used.
            </p>
            <div className="flex flex-wrap gap-2">
              <a href="/room-plan-template.xlsx" download="Exam room plan template.xlsx" className="px-3 py-2 rounded-lg border border-blue-300 text-blue-700 hover:bg-blue-50 font-medium flex items-center gap-1"><Download size={15} />Excel template</a>
              <button type="button" onClick={downloadRoomPlanTemplate} className="px-3 py-2 rounded-lg border border-blue-300 text-blue-700 hover:bg-blue-50 font-medium flex items-center gap-1"><Download size={15} />CSV template</button>
              <label className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium cursor-pointer flex items-center gap-1">
                <FileUp size={15} />Choose CSV file
                <input type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden"
                  onChange={async e => { const f = e.target.files?.[0]; if (f) setImportText(await f.text()); e.target.value = ''; }} />
              </label>
            </div>
            <textarea
              value={importText}
              onChange={e => setImportText(e.target.value)}
              placeholder={'Date\tShift\tTime\tRoom\tStudents\tInvigilators\tDetails\n18.12.2026\t1\t10 am - 12 noon\t2\t18\t\tHistory'}
              className="w-full h-36 px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs"
            />
            {res && res.errors.length > 0 && (
              <div className="text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-3 space-y-0.5">
                <div className="font-semibold">Please fix before importing:</div>
                {res.errors.map((e, i) => <div key={`err-${i}`}>{e}</div>)}
              </div>
            )}
            {res && res.warnings.length > 0 && (
              <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">{res.warnings.map((w, i) => <div key={`w-${i}`}>{w}</div>)}</div>
            )}
            {res && res.plans.map(p => {
              const total = p.rooms.reduce((s, r) => s + r.students, 0);
              const inv = p.rooms.reduce((s, r) => s + invigilatorsFor(r), 0);
              return (
                <div key={`${p.date}-${p.shift}`} className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="theme-panel px-3 py-2 border-b border-slate-200 font-semibold text-slate-800 flex flex-wrap gap-x-3">
                    <span>{formatISODateLocal(p.date, 'en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</span>
                    <span>Shift {p.shift} – {shiftName(p.shift)}</span>
                    {p.time && <span className="font-normal text-slate-600">{p.time}{p.durationHours ? ` (${p.durationHours} h)` : ''}</span>}
                    <span className="font-normal text-slate-600">{p.rooms.length} rooms · {total} students · {inv} invigilators</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="text-left text-slate-500"><th className="px-3 py-1">Room</th><th className="px-3 py-1">Floor</th><th className="px-3 py-1">Students</th><th className="px-3 py-1">Invigilators</th><th className="px-3 py-1">Details</th></tr></thead>
                      <tbody>
                        {p.rooms.map(r => {
                          const info = getRoomInfo(r.roomNo);
                          const over = info && r.students > info.capacity;
                          return (
                            <tr key={r.roomNo} className="border-t border-slate-200">
                              <td className="px-3 py-1 font-medium">{r.roomNo}{!info && <span className="ml-1 text-amber-700" title="Not in Settings → Rooms">(new)</span>}</td>
                              <td className="px-3 py-1">{info?.floor !== undefined ? formatFloor(info.floor) : '—'}</td>
                              <td className={`px-3 py-1 ${over ? 'text-amber-700 font-semibold' : ''}`}>{r.students}{over ? ` (usual max ${info!.capacity})` : ''}</td>
                              <td className="px-3 py-1">{invigilatorsFor(r)}{r.invigilators ? '' : <span className="text-slate-400"> (rule)</span>}</td>
                              <td className="px-3 py-1 text-slate-600">{r.details}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={importAutoFill} onChange={e => setImportAutoFill(e.target.checked)} />
              Run Smart Fill afterwards (for the date open now)
            </label>
            <button type="button"
              disabled={!res || res.errors.length > 0 || res.plans.length === 0}
              onClick={applyRoomPlan}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-medium">
              Import {res && res.plans.length ? `${res.plans.reduce((s, p) => s + p.rooms.length, 0)} rooms` : ''}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const openSettings = () => {
    setSettingsDraft(normalizeSettings(settings));
    setSettingsMessage('');
    setSettingsTab('college');
    setSettingsOpen(true);
  };

  const downloadFacultyJson = () => {
    const data = getAllFaculty();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vic-faculty-data-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const sanitizeCurrentFormByFaculty = (facultyList: Faculty[]) => {
    const allowed = new Set(facultyList.map(f => f.name));
    if (super1 && !allowed.has(super1)) setSuper1('');
    if (super2 && !allowed.has(super2)) setSuper2('');
    setRooms1(prev => prev.map(room => ({
      ...room,
      slots: room.slots.map(slot =>
        slot.facultyName && !allowed.has(slot.facultyName)
          ? { ...slot, facultyName: null }
          : slot
      )
    })));
    setRooms2(prev => prev.map(room => ({
      ...room,
      slots: room.slots.map(slot =>
        slot.facultyName && !allowed.has(slot.facultyName)
          ? { ...slot, facultyName: null }
          : slot
      )
    })));
  };

  const handleImportFacultyJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!requireAdminMode('Import faculty JSON')) {
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      const message = 'Invalid faculty file. Please select a .json file.';
      setToolNotice({ tone: 'error', message });
      alert(message);
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      const message = 'Faculty file is too large. Maximum supported size is 10 MB.';
      setToolNotice({ tone: 'error', message });
      alert(message);
      e.target.value = '';
      return;
    }
    setIsImportingFaculty(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        const message = 'Invalid faculty file. Expected a JSON array.';
        setToolNotice({ tone: 'error', message });
        alert(message);
        return;
      }

      const normalized: Faculty[] = parsed.map((item: any, idx: number) => {
        const name = String(item?.name || '').trim();
        const department = String(item?.department || '').trim();
        const designation = String(item?.designation || '').trim();
        if (!name || !department || !designation) {
          throw new Error(`Row ${idx + 1}: name, department and designation are required.`);
        }
        const id = String(item?.id || `${department.toUpperCase().slice(0, 4)}-${idx + 1}`);
        const dutyCount = Number.isFinite(Number(item?.dutyCount)) ? Number(item?.dutyCount) : 0;
        const facultyShift = normalizeFacultyShift(
          item?.facultyShift ?? item?.shift ?? item?.teacherShift ?? item?.dutyShift ?? item?.session
        );
        return {
          id,
          name,
          department,
          designation,
          fid: String(item?.fid || '').trim(),
          unavailable: String(item?.unavailable || '').trim(),
          shortName: String(item?.shortName || '').trim() || undefined,
          dutyCount,
          gender: item?.gender === 'Male' || item?.gender === 'Female' ? item.gender : undefined,
          facultyShift: facultyShift || undefined
        };
      });

      const uniqueById = new Set<string>();
      const uniqueByName = new Set<string>();
      normalized.forEach((f, idx) => {
        if (uniqueById.has(f.id)) throw new Error(`Duplicate id at row ${idx + 1}: ${f.id}`);
        if (uniqueByName.has(f.name.toLowerCase())) throw new Error(`Duplicate name at row ${idx + 1}: ${f.name}`);
        uniqueById.add(f.id);
        uniqueByName.add(f.name.toLowerCase());
      });

      const ok = window.confirm(
        `Replace faculty master with ${normalized.length} records?\n\nThis updates faculty directory and roster assignment options.`
      );
      if (!ok) return;

      replaceFacultyData(normalized);
      sanitizeCurrentFormByFaculty(normalized);
      setSelectedFaculty(null);
      setAvailableFaculty(getAvailableFacultyByDate(selectedDate, normalized));
      setDataVersion(v => v + 1);
      void syncBackupToBlob(['faculty']);
      setToolNotice({ tone: 'success', message: `Faculty data imported (${normalized.length} records).` });
      alert('Faculty data updated successfully.');
    } catch (error: any) {
      const message = error?.message || 'Failed to import faculty data.';
      setToolNotice({ tone: 'error', message });
      alert(message);
    } finally {
      setIsImportingFaculty(false);
      e.target.value = '';
    }
  };

  const downloadWord = () => {
    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const formattedDate = formatRosterHeadingDate(selectedDate);
    const title = `${course} ${semester} Exam ${year} (Under ${curriculum})`;
    const shift1Rows = allocateInvigilators(rooms1);
    const shift2Rows = allocateInvigilators(rooms2);

    const renderShift = (
      timeLabel: string,
      supervisorName: string,
      rows: Array<{ roomNo?: string; students?: string; assignedInvigilators: string[] }>
    ) => {
      const rowHtml = rows
        .map((room) => {
          const roomText = `${room.roomNo || ''}${room.students ? ` (${room.students})` : ''}` || '—';
          const invigilators = Array.isArray(room.assignedInvigilators)
            ? room.assignedInvigilators.map(toShortName).join(', ') || '—'
            : '—';
          return `<tr>
  <td>${escapeHtml(roomText)}</td>
  <td>${escapeHtml(invigilators)}</td>
</tr>`;
        })
        .join('');

      return `<div class="print-shift">
  <div class="print-header">
    <p class="print-title">${escapeHtml(title)}</p>
    <p class="print-meta">Date: ${escapeHtml(formattedDate)}</p>
    <p class="print-meta">Time: ${escapeHtml(timeLabel)}</p>
    <p class="print-meta">Super: ${escapeHtml(supervisorName ? toShortName(supervisorName) : '—')}</p>
  </div>
  <table class="print-table">
    <colgroup>
      <col style="width:45mm" />
      <col style="width:auto" />
    </colgroup>
    <thead>
      <tr>
        <th>Room No</th>
        <th>Invigilators</th>
      </tr>
    </thead>
    <tbody>${rowHtml}</tbody>
  </table>
</div>`;
    };

    const sections: string[] = [];
    if (shiftMode !== 'afternoon') {
      sections.push(renderShift(time1, super1, shift1Rows));
    }
    if (shiftMode !== 'forenoon') {
      sections.push(renderShift(time2, super2, shift2Rows));
    }

    const content = `${sections.join('\n')}
<div class="print-signature-row">
  <table class="print-signature-table" role="presentation">
    <tr>
      <td class="print-signature-spacer"></td>
      <td class="print-signature-cell">
        <div class="print-signature-line"></div>
        <p class="print-signature-primary">Principal</p>
        <p class="print-signature-secondary">${settings.college.name}</p>
      </td>
    </tr>
  </table>
</div>`;

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 20mm; }
  body { font-family: "Times New Roman", Times, serif; color: #000; margin: 0; }
  .print-shift { margin: 0 0 36px 0; }
  .print-header { text-align: center; margin: 0 0 12px 0; }
  .print-title { font-size: 12pt; font-weight: 700; margin: 0 0 6px 0; }
  .print-meta { font-size: 12pt; font-weight: 700; margin: 0 0 5px 0; }
  .print-table { width: 170mm; margin: 0 auto 0 auto; border-collapse: collapse; table-layout: fixed; border: 1px solid #000; font-size: 11pt; }
  .print-table th, .print-table td { border: 1px solid #000; padding: 6px; text-align: left; vertical-align: top; }
  .print-table th { font-size: 12pt; font-weight: 700; }
  .print-signature-row { width: 170mm; margin: 72px auto 0 auto; }
  .print-signature-table { width: 170mm; border-collapse: collapse; table-layout: fixed; border: 0; }
  .print-signature-table td { border: 0; padding: 0; }
  .print-signature-spacer { width: 114mm; }
  .print-signature-cell { width: 56mm; text-align: center; vertical-align: top; }
  .print-signature-line { width: 56mm; border-top: 1px solid #000; margin: 96px 0 0 0; height: 0; }
  .print-signature-primary { font-size: 12pt; font-weight: 700; margin: 8px 0 10px 0; }
  .print-signature-secondary { font-size: 12pt; font-weight: 700; margin: 0; }
</style>
</head>
<body>${content}</body>
</html>`;
    const blob = new Blob([html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duty-chart-${selectedDate}.doc`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const getPreviewCanvas = async () => {
    if (!printRef.current) return;
    const { default: html2canvas } = await import('html2canvas');
    const element = printRef.current;
    return html2canvas(element, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      windowWidth: element.scrollWidth
    });
  };

  const getPdfBlob = async (): Promise<Blob | null> => {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const marginRight = 20;
    const marginTop = 16;
    const marginBottom = 18;
    const tableWidth = 170;
    const tableX = (pageWidth - tableWidth) / 2;
    const roomColWidth = 45;
    const invigilatorColWidth = tableWidth - roomColWidth;
    let y = marginTop;

    const examTitle = `${course} ${semester} Exam ${year} (Under ${curriculum})`;
    const formattedDate = formatRosterHeadingDate(selectedDate);
    const shift1Rows = allocateInvigilators(rooms1);
    const shift2Rows = allocateInvigilators(rooms2);

      const ensureSpace = (requiredHeight: number) => {
        if (y + requiredHeight <= pageHeight - marginBottom) return;
        pdf.addPage();
        y = marginTop;
      };

    const drawCenteredLine = (text: string, fontSize = 12) => {
        pdf.setFont('times', 'bold');
        pdf.setFontSize(fontSize);
        pdf.text(text, pageWidth / 2, y, { align: 'center' });
        y += fontSize <= 11 ? 5 : 6;
      };

      const drawTableHeader = () => {
        const rowHeight = 8;
        pdf.setLineWidth(0.2);
        pdf.rect(tableX, y, tableWidth, rowHeight);
        pdf.line(tableX + roomColWidth, y, tableX + roomColWidth, y + rowHeight);
        pdf.setFont('times', 'bold');
        pdf.setFontSize(11);
        pdf.text('Room No', tableX + 2, y + 5.5);
        pdf.text('Invigilators', tableX + roomColWidth + 2, y + 5.5);
        y += rowHeight;
      };

      const drawTableRows = (rows: Array<{ roomNo?: string; students?: string; assignedInvigilators: string[] }>) => {
        drawTableHeader();
        pdf.setFontSize(11);
        rows.forEach((room) => {
          const roomText = `${room.roomNo || ''}${room.students ? ` (${room.students})` : ''}` || '—';
          const invigilatorsText = Array.isArray(room.assignedInvigilators)
            ? room.assignedInvigilators.map(toShortName).join(', ') || '—'
            : '—';
          const invigilatorLines = pdf.splitTextToSize(invigilatorsText, invigilatorColWidth - 4) as string[];
          const lineCount = Math.max(1, invigilatorLines.length);
          const rowHeight = Math.max(8, lineCount * 5 + 2);

          ensureSpace(rowHeight + 1);
          if (y === marginTop) {
            drawTableHeader();
          }

          pdf.rect(tableX, y, tableWidth, rowHeight);
          pdf.line(tableX + roomColWidth, y, tableX + roomColWidth, y + rowHeight);
          pdf.setFont('times', 'normal');
          pdf.text(roomText, tableX + 2, y + 5.5);
          pdf.text(invigilatorLines, tableX + roomColWidth + 2, y + 5.5);
          y += rowHeight;
        });
      };

      const drawShiftSection = (
        timeLabel: string,
        supervisorName: string,
        rows: Array<{ roomNo?: string; students?: string; assignedInvigilators: string[] }>
      ) => {
        ensureSpace(44);
        drawCenteredLine(examTitle, 12);
        drawCenteredLine(`Date: ${formattedDate}`, 11);
        drawCenteredLine(`Time: ${timeLabel}`, 11);
        drawCenteredLine(`Super: ${supervisorName ? toShortName(supervisorName) : '—'}`, 11);
        y += 2;
        drawTableRows(rows);
        y += 10;
      };

      if (shiftMode !== 'afternoon') {
        drawShiftSection(time1, super1, shift1Rows || []);
      }
      if (shiftMode !== 'forenoon') {
        drawShiftSection(time2, super2, shift2Rows || []);
      }

      ensureSpace(34);
      y += 14; // Signature writing space
      const lineWidth = 56;
      const lineX = pageWidth - marginRight - lineWidth;
      pdf.setLineWidth(0.2);
      pdf.line(lineX, y, lineX + lineWidth, y);
      y += 6;
      pdf.setFont('times', 'bold');
      pdf.setFontSize(12);
      pdf.text('Principal', lineX + lineWidth / 2, y, { align: 'center' });
      y += 6;
      pdf.text(settings.college.name, lineX + lineWidth / 2, y, { align: 'center' });

    return pdf.output('blob');
  };

  const getPreviewImageBlob = async (): Promise<Blob | null> => {
    const canvas = await getPreviewCanvas();
    if (!canvas) return null;
    return await new Promise(resolve => canvas.toBlob(blob => resolve(blob), 'image/png'));
  };

  const downloadPdf = async () => {
    let blob: Blob | null = null;
    try {
      blob = await getPdfBlob();
    } catch (error) {
      console.error('Vector PDF generation failed:', error);
      alert('Failed to generate vector PDF. Please try again.');
      return;
    }
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duty-chart-${selectedDate}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const shareMessage = `${settings.college.shortName} Duty Roster - ${formatISODateLocal(selectedDate, 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    weekday: 'short'
  })}`;

  const buildShareMessageForDate = (date: string) => {
    const assignment = getDutyAssignmentByDate(date);
    if (!assignment) return `${settings.college.shortName} Duty Roster - ${date}`;
    const shiftLabel =
      assignment.shiftMode === 'both'
        ? 'Both shifts'
        : assignment.shiftMode === 'forenoon'
          ? 'Forenoon'
          : 'Afternoon';
    return `${settings.college.shortName} Duty Roster - ${formatISODateLocal(date, 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      weekday: 'short'
    })}\n${assignment.course} ${assignment.semester}\nShift: ${shiftLabel}`;
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      alert('Native share is not supported in this browser.');
      return;
    }
    try {
      const imageBlob = await getPreviewImageBlob();
      if (imageBlob) {
        const imageFile = new File([imageBlob], `duty-chart-${selectedDate}.png`, { type: 'image/png' });
        const canShareFiles = (navigator as any).canShare?.({ files: [imageFile] });
        if (canShareFiles) {
          await navigator.share({ title: `${settings.college.shortName} Duty Roster`, text: shareMessage, files: [imageFile] });
          return;
        }
      }
      await navigator.share({ title: `${settings.college.shortName} Duty Roster`, text: shareMessage });
    } catch {
      // user-cancel and share errors are ignored intentionally
    }
  };


  const copyPreviewImage = async () => {
    try {
      if (!navigator.clipboard || !('write' in navigator.clipboard)) {
        alert('Image clipboard is not supported in this browser.');
        return;
      }
      const imageBlob = await getPreviewImageBlob();
      if (!imageBlob) return;
      await (navigator.clipboard as any).write([new ClipboardItem({ 'image/png': imageBlob })]);
      alert('Image copied to clipboard.');
    } catch {
      alert('Failed to copy image to clipboard.');
    }
  };


  const shareSavedDateFromDashboard = async (date: string) => {
    const text = buildShareMessageForDate(date);
    if (navigator.share) {
      try {
        await navigator.share({ title: `Duty Roster - ${date}`, text });
        return;
      } catch {
        // ignore cancellation and continue fallback
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      alert('Share text copied to clipboard.');
    } catch {
      alert('Share is not supported on this browser.');
    }
  };

  const downloadBackup = () => {
    if (!requireAdminMode('Downloading backup')) return;
    const data = exportBackupData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vic-duty-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const resetBackupNameResolver = () => {
    setPendingBackupImportData(null);
    setBackupNameCandidates([]);
    setUnmatchedBackupNames([]);
    setBackupNameMappings({});
  };

  const finalizeBackupRestore = (rawData: any, resolvedNamesCount = 0) => {
    if (!requireAdminMode('Restoring backup')) return;
    importBackupData(rawData);
    clearAllDrafts();
    setSelectedFaculty(null);
    setIsEditingFaculty(false);
    setDataVersion(v => v + 1);
    loadDutyAssignment(selectedDate);
    setAvailableFaculty(getAvailableFacultyByDate(selectedDate, getAllFaculty()));
    const dutiesCount = Array.isArray(rawData?.duties) ? rawData.duties.length : 0;
    const facultyCount = Array.isArray(rawData?.faculty) ? rawData.faculty.length : 0;
    setToolNotice({
      tone: 'success',
      message:
        resolvedNamesCount > 0
          ? `Backup restored (${dutiesCount} duties, ${facultyCount} faculty). Resolved ${resolvedNamesCount} name mismatches.`
          : `Backup restored (${dutiesCount} duties, ${facultyCount} faculty).`
    });
    void syncBackupToBlob(['duties', 'history', 'faculty']);
  };

  const applyResolvedBackupNameMappings = () => {
    if (!requireAdminMode('Restoring backup')) return;
    if (!pendingBackupImportData) return;
    const unresolved = unmatchedBackupNames.filter(name => !(backupNameMappings[name] || '').trim());
    if (unresolved.length > 0) {
      const message = `Please map all unmatched names before restoring (${unresolved.length} remaining).`;
      setToolNotice({ tone: 'warning', message });
      alert(message);
      return;
    }
    setIsImportingBackup(true);
    try {
      const duties = Array.isArray(pendingBackupImportData.duties) ? pendingBackupImportData.duties : [];
      const patched = {
        ...pendingBackupImportData,
        duties: applyDutyNameMappings(duties, backupNameCandidates, backupNameMappings)
      };
      finalizeBackupRestore(patched, unmatchedBackupNames.length);
      resetBackupNameResolver();
    } finally {
      setIsImportingBackup(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!requireAdminMode('Import backup')) {
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      const message = 'Invalid backup file. Please select a .json file.';
      setToolNotice({ tone: 'error', message });
      alert(message);
      e.target.value = '';
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      const message = 'Backup file is too large. Maximum supported size is 20 MB.';
      setToolNotice({ tone: 'error', message });
      alert(message);
      e.target.value = '';
      return;
    }
    const ok = window.confirm('Import backup and replace current data? This cannot be undone.');
    if (!ok) {
      e.target.value = '';
      return;
    }
    setIsImportingBackup(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (
        !data ||
        typeof data !== 'object' ||
        !('faculty' in data) ||
        !Array.isArray((data as any).faculty)
      ) {
        const message = 'Invalid backup file. Required field "faculty" was not found.';
        setToolNotice({ tone: 'error', message });
        alert(message);
        return;
      }
      const importedFaculty = (data as any).faculty as Faculty[];
      const facultyNames = Array.from(
        new Set(
          importedFaculty
            .map(f => String(f?.name || '').trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b));

      const importedDuties = Array.isArray((data as any).duties) ? (data as any).duties as DutyAssignment[] : [];
      const unmatched = collectUnmatchedDutyNames(importedDuties, facultyNames);

      if (unmatched.length > 0 && facultyNames.length > 0) {
        const initialMapping = Object.fromEntries(
          unmatched.map(name => [name, suggestClosestFacultyName(name, facultyNames)])
        ) as Record<string, string>;
        setPendingBackupImportData(data);
        setBackupNameCandidates(facultyNames);
        setUnmatchedBackupNames(unmatched);
        setBackupNameMappings(initialMapping);
        setToolNotice({
          tone: 'warning',
          message: `Found ${unmatched.length} unmatched duty names. Review and map them before restore.`
        });
        return;
      }

      finalizeBackupRestore(data);
    } catch {
      const message = 'Failed to import backup. Please verify JSON format and structure.';
      setToolNotice({ tone: 'error', message });
      alert(message);
    } finally {
      setIsImportingBackup(false);
      e.target.value = '';
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const existing = getDutyAssignmentByDate(selectedDate);
    const now = new Date().toISOString();
    const draft: DutyAssignment = {
      id: existing?.id || `duty-${selectedDate}`,
      date: selectedDate,
      course,
      semester,
      year,
      curriculum,
      shiftMode,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      ...(shiftMode !== 'afternoon'
        ? {
            shift1: {
              time: time1,
              durationHours: normalizeShiftDurationHours(duration1),
              roomwiseHoursEnabled: roomwiseHours1,
              supervisor: super1,
              rooms: normalizeRoomsForHours(rooms1, roomwiseHours1, normalizeShiftDurationHours(duration1))
            }
          }
        : {}),
      ...(shiftMode !== 'forenoon'
        ? {
            shift2: {
              time: time2,
              durationHours: normalizeShiftDurationHours(duration2),
              roomwiseHoursEnabled: roomwiseHours2,
              supervisor: super2,
              rooms: normalizeRoomsForHours(rooms2, roomwiseHours2, normalizeShiftDurationHours(duration2))
            }
          }
        : {})
    };
    localStorage.setItem(`${DRAFT_KEY_PREFIX}${selectedDate}`, JSON.stringify(draft));
  }, [
    course,
    semester,
    year,
    curriculum,
    shiftMode,
    time1,
    duration1,
    roomwiseHours1,
    super1,
    rooms1,
    time2,
    duration2,
    roomwiseHours2,
    super2,
    rooms2
  ]);

  // Print Mode
  if (isPrintMode) {
    const allocation1 = allocateInvigilators(rooms1);
    const allocation2 = allocateInvigilators(rooms2);
    
    return (
      <div className="min-h-screen bg-white p-3 sm:p-6 md:p-8">
        <div className="print:hidden mb-6 flex flex-wrap gap-3 items-center">
          <button 
            onClick={() => setIsPrintMode(false)} 
            className="flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors"
          >
            <X size={18} /> Close Preview
          </button>
          <button 
            onClick={() => window.print()} 
            className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors shadow-lg shadow-blue-600/30"
          >
            <Printer size={18} /> Print
          </button>
          <button
            onClick={downloadPdf}
            className="flex items-center gap-2 px-6 py-2 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-600/30"
          >
            <Printer size={18} /> Download PDF
          </button>
          <button
            onClick={downloadWord}
            className="flex items-center gap-2 px-6 py-2 bg-slate-900 text-white rounded-lg font-medium hover:bg-slate-800 transition-colors shadow-lg shadow-slate-900/30"
          >
            <Printer size={18} /> Download Word
          </button>
          <button
            onClick={handleNativeShare}
            className="flex items-center gap-2 px-4 py-2 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition-colors"
          >
            <Share2 size={16} /> Share
          </button>
          <button
            onClick={copyPreviewImage}
            className="flex items-center gap-2 px-4 py-2 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 transition-colors"
          >
            <Copy size={16} /> Copy Image
          </button>
        </div>

        <div
          ref={printRef}
          className="max-w-[760px] mx-auto p-4 sm:p-6 bg-white"
          style={{ fontFamily: '"Times New Roman", Times, serif' }}
        >

          {shiftMode !== 'afternoon' && (
            <div className="print-shift mb-10">
              <div className="print-header text-center mb-4 space-y-1">
                <p className="print-title text-lg font-semibold">
                  {course} {semester} Exam {year} (Under {curriculum})
                </p>
                <p className="print-meta text-base font-semibold">
                  Date: {formatRosterHeadingDate(selectedDate)}
                </p>
                <p className="print-meta text-base font-semibold">Time: {time1} ({normalizeShiftDurationHours(duration1)} hrs)</p>
                <p className="print-meta text-base font-semibold">Super: {super1 ? toShortName(super1) : '—'}</p>
              </div>
              
              <table className="print-table w-[88%] mx-auto border-collapse border border-black table-fixed text-[15px]">
                <thead>
                  <tr>
                    <th className="border border-black p-2 font-semibold text-left w-32">Room No</th>
                    <th className="border border-black p-2 font-semibold text-left">Invigilators</th>
                  </tr>
                </thead>
                <tbody>
                  {allocation1.map((room: any) => (
                    <tr key={room.id}>
                      <td className="border border-black p-2">
                        {room.roomNo}{room.students ? ` (${room.students})` : ''}
                      </td>
                      <td className="border border-black p-2 break-words whitespace-normal">
                        {room.assignedInvigilators.map(toShortName).join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {shiftMode !== 'forenoon' && (
            <div className="print-shift mb-10">
              <div className="print-header text-center mb-4 space-y-1">
                <p className="print-title text-lg font-semibold">
                  {course} {semester} Exam {year} (Under {curriculum})
                </p>
                <p className="print-meta text-base font-semibold">
                  Date: {formatRosterHeadingDate(selectedDate)}
                </p>
                <p className="print-meta text-base font-semibold">Time: {time2} ({normalizeShiftDurationHours(duration2)} hrs)</p>
                <p className="print-meta text-base font-semibold">Super: {super2 ? toShortName(super2) : '—'}</p>
              </div>
              
              <table className="print-table w-[88%] mx-auto border-collapse border border-black table-fixed text-[15px]">
                <thead>
                  <tr>
                    <th className="border border-black p-2 font-semibold text-left w-32">Room No</th>
                    <th className="border border-black p-2 font-semibold text-left">Invigilators</th>
                  </tr>
                </thead>
                <tbody>
                  {allocation2.map((room: any) => (
                    <tr key={room.id}>
                      <td className="border border-black p-2">
                        {room.roomNo}{room.students ? ` (${room.students})` : ''}
                      </td>
                      <td className="border border-black p-2 break-words whitespace-normal">
                        {room.assignedInvigilators.map(toShortName).join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="print-signature-row mt-16 flex justify-end" style={{ width: '100%', textAlign: 'left' }}>
            <div className="print-signature-block w-56 text-center" style={{ width: '14rem', marginLeft: 'auto', marginRight: 0, textAlign: 'center' }}>
              <div className="print-signature-space" aria-hidden="true" style={{ height: '64px' }}></div>
              <div className="print-signature-line border-t border-black pt-1" style={{ width: '100%', borderTop: '1px solid #000' }}></div>
              <p className="print-signature-text font-semibold mt-2">Principal</p>
              <p className="print-signature-text font-semibold">{settings.college.name}</p>
            </div>
          </div>
        </div>

      </div>
    );
  }

  // Dashboard View
  if (viewMode === 'dashboard') {
    return (
      <div className="min-h-screen theme-root" data-theme={theme}>
        <header className="theme-header border-b sticky top-0 z-50 shadow-sm">
          <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-8 w-full md:w-auto">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{settings.college.shortName} Duty Roster</h1>
                <nav className="flex flex-wrap gap-1">
                  <button
                    onClick={() => setViewMode('dashboard')}
                    className="px-4 py-2 rounded-lg bg-blue-100 text-blue-700 font-medium flex items-center gap-2"
                  >
                    <LayoutDashboard size={18} />
                    Dashboard
                  </button>
                  <button
                    onClick={() => setViewMode('roster')}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                  >
                    <ClipboardList size={18} />
                    Duty Roster
                  </button>
                  <button
                    onClick={() => setViewMode('directory')}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                  >
                    <Users size={18} />
                    Faculty Directory
                  </button>
                  <button
                    onClick={() => setViewMode('about')}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                  >
                    <Info size={18} />
                    About
                  </button>
                </nav>
              </div>
              <div className="flex items-center gap-2 w-full md:w-auto">
                <span
                  title={session?.email || ''}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-blue-100 text-blue-800 border-blue-200 whitespace-nowrap"
                >
                  {session?.roleLabel || '…'}
                </span>
                {session?.facultyId && (
                  <a
                    href="/my-duties"
                    className="px-3 py-2 rounded-lg text-slate-700 border border-slate-300 hover:bg-slate-100 transition-colors text-sm font-medium whitespace-nowrap"
                  >
                    My duties
                  </a>
                )}
                {can(userRole, 'manageSettings') && (
                  <button
                    onClick={openSettings}
                    className="px-3 py-2 rounded-lg text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors text-sm font-medium"
                  >
                    Settings
                  </button>
                )}
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="nord">Nord</option>
                  <option value="forest">Forest</option>
                  <option value="solar">Solar</option>
                  <option value="cool">Cool</option>
                  <option value="latte">Latte</option>
                </select>
                <button
                  onClick={handleLogout}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors text-sm font-medium"
                >
                  Logout
                </button>
              </div>
            </div>
          </div>
        </header>

          <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="theme-card rounded-xl p-5">
              <div className="text-sm text-slate-600">Saved Duty Dates</div>
              <div className="text-3xl font-bold text-slate-900 mt-1">{savedAssignments.length}</div>
            </div>
            <div className="theme-card rounded-xl p-5">
              <div className="text-sm text-slate-600">Total Duty Entries</div>
              <div className="text-3xl font-bold text-slate-900 mt-1">{totalFilledDuties}</div>
            </div>
            <div className="theme-card rounded-xl p-5">
              <div className="text-sm text-slate-600">Faculty Assigned</div>
              <div className="text-3xl font-bold text-slate-900 mt-1">{assignedFacultyNames.size}</div>
            </div>
            <div className="theme-card rounded-xl p-5">
              <div className="text-sm text-slate-600">Duty Fairness Score</div>
              <div className="text-3xl font-bold text-slate-900 mt-1">
                {isFairnessReliable ? `${dutyFairnessScore}%` : '--'}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {isFairnessReliable
                  ? 'Higher means better distribution'
                  : `Need at least ${MIN_DUTIES_FOR_FAIRNESS} duty entries (now ${totalFilledDuties})`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <div className="xl:col-span-2 space-y-6">
              <div className="theme-card rounded-xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-slate-900">Saved Dates</h2>
                  <span className="text-xs text-slate-500">Click a date to load in Duty Roster</span>
                </div>
                <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                  {savedAssignments.length === 0 ? (
                    <div className="theme-panel rounded-lg p-4 text-sm text-slate-600">
                      No saved duty roster yet.
                    </div>
                  ) : (
                    savedAssignments.map(item => {
                      const slot = countAssignmentSlots(item);
                      const completion = slot.total ? Math.round((slot.filled / slot.total) * 100) : 0;
                      return (
                        <div
                          key={item.id}
                          onClick={() => openSavedDate(item.date)}
                          className="saved-date-item w-full text-left theme-panel rounded-lg p-4 border border-slate-200 transition-colors cursor-pointer"
                        >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                              <div className="font-semibold text-slate-900">
                                {formatISODateLocal(item.date, 'en-GB', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'short' })}
                              </div>
                              <div className="text-xs text-slate-600 mt-1">
                                Shift: {item.shiftMode === 'both' ? 'Both' : item.shiftMode === 'forenoon' ? settings.shifts.shift1.name : settings.shifts.shift2.name}
                              </div>
                            </div>
                            <div className="flex items-center justify-between sm:justify-start gap-3 w-full sm:w-auto">
                              <div className="text-right">
                                <div className="text-xs text-slate-500">Filled Duties</div>
                                <div className="font-semibold text-slate-900">{slot.filled}/{slot.total}</div>
                              </div>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  shareSavedDateFromDashboard(item.date);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 text-xs font-semibold hover:bg-violet-100 transition-colors"
                                title="Open preview and share this date"
                              >
                                <Share2 size={13} />
                                Share
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  resetSavedDate(item.date);
                                }}
                                disabled={!isAdminMode}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Delete this saved date"
                              >
                                <Trash2 size={13} />
                                Delete
                              </button>
                            </div>
                          </div>
                          <div className="mt-3 h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div className="h-full bg-blue-600" style={{ width: `${completion}%` }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="theme-card rounded-xl p-6">
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Roster Tools</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Export, reset, and data-restore operations with built-in validation.
                    </p>
                  </div>
                  <div
                    className={`w-full lg:w-auto max-w-full lg:max-w-[320px] rounded-lg border px-3 py-2 ${cloudStatusClasses}`}
                    title={blobSyncStatus.at ? `Last update: ${new Date(blobSyncStatus.at).toLocaleString('en-GB')}` : undefined}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wide">{cloudStatusLabel}</div>
                    <div className="text-xs font-semibold leading-5 break-words">{blobSyncStatus.message}</div>
                    {blobSyncStatus.at && (
                      <div className="text-[11px] mt-1 opacity-80">
                        Last update: {new Date(blobSyncStatus.at).toLocaleString('en-GB')}
                      </div>
                    )}
                  </div>
                </div>

                {toolNotice && (
                  <div
                    className={`mb-4 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      toolNotice.tone === 'success'
                        ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                        : toolNotice.tone === 'error'
                          ? 'border-red-300 bg-red-100 text-red-900'
                          : toolNotice.tone === 'warning'
                            ? 'border-amber-300 bg-amber-100 text-amber-900'
                            : 'border-blue-300 bg-blue-100 text-blue-900'
                    }`}
                  >
                    {toolNotice.message}
                  </div>
                )}

                {!isAdminMode && (
                  <div className="mb-4 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900">
                    Viewer mode: dashboard tools are disabled. Enter Admin mode to use backup, restore, reset, and export tools.
                  </div>
                )}

                <fieldset
                  disabled={!isAdminMode}
                  className={`grid grid-cols-1 xl:grid-cols-2 gap-4 ${!isAdminMode ? 'opacity-60' : ''}`}
                >
                  <section className="theme-panel rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">Roster Export</h3>
                      <span className="text-[11px] font-semibold text-slate-500">CSV</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Download roster assignments for all dates or a custom date range.
                    </p>
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-700/60 bg-slate-900/40 p-1">
                      <button
                        onClick={() => setExportAllDates(true)}
                        className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                          exportAllDates
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        All Dates
                      </button>
                      <button
                        onClick={() => setExportAllDates(false)}
                        className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                          !exportAllDates
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        Custom Range
                      </button>
                    </div>
                    {!exportAllDates && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-600 mb-1">From</label>
                          <input
                            type="date"
                            value={exportFrom}
                            onChange={(e) => setExportFrom(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 mb-1">To</label>
                          <input
                            type="date"
                            value={exportTo}
                            onChange={(e) => setExportTo(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                          />
                        </div>
                      </div>
                    )}
                    <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
                      {exportAllDates ? 'Scope: all saved duty dates' : `Scope: ${exportFrom} to ${exportTo}`}
                    </div>
                    <button
                      onClick={downloadRosterCsv}
                      className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 transition-colors shadow-sm"
                    >
                      Download CSV
                    </button>
                  </section>

                  <section className="theme-panel rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">Reset Operations</h3>
                      <span className="text-[11px] font-semibold text-red-600">Irreversible</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Remove one date or wipe all saved duties and recompute duty counts.
                    </p>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Target date</label>
                      <input
                        type="date"
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                      />
                    </div>
                    <button
                      onClick={handleResetDate}
                      className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 transition-colors shadow-sm"
                    >
                      Reset Selected Date
                    </button>
                    <button
                      onClick={handleResetAll}
                      className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-red-700 to-rose-700 hover:from-red-600 hover:to-rose-600 transition-colors shadow-sm"
                    >
                      Reset All Data
                    </button>
                  </section>

                  <section className="theme-panel rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">Backup & Restore</h3>
                      <span className="text-[11px] font-semibold text-slate-500">.json</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Full backup includes duties, history, and faculty records.
                    </p>
                    <button
                      onClick={downloadBackup}
                      className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-slate-600 to-slate-700 hover:from-slate-500 hover:to-slate-600 transition-colors shadow-sm"
                    >
                      Download Backup
                    </button>
                    <label className="block text-xs text-slate-600">
                      Restore from backup
                      <input
                        type="file"
                        accept="application/json"
                        onChange={handleImportBackup}
                        disabled={isImportingBackup}
                        className="mt-2 block w-full rounded-md border border-slate-500/60 bg-slate-900/50 px-2 py-1.5 text-xs text-slate-200 file:mr-3 file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-white file:font-semibold hover:file:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </label>
                    {isImportingBackup && (
                      <div className="text-xs text-blue-700 font-semibold">Importing backup...</div>
                    )}
                  </section>

                  <section className="theme-panel rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">Faculty Data</h3>
                      <span className="text-[11px] font-semibold text-slate-500">Master</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Export faculty master or replace it using a validated JSON array.
                    </p>
                    <button
                      onClick={downloadFacultyJson}
                      className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 transition-colors shadow-sm"
                    >
                      Download Faculty JSON
                    </button>
                    <label className="block text-xs text-slate-600">
                      Upload faculty JSON
                      <input
                        type="file"
                        accept="application/json"
                        onChange={handleImportFacultyJson}
                        disabled={isImportingFaculty}
                        className="mt-2 block w-full rounded-md border border-slate-500/60 bg-slate-900/50 px-2 py-1.5 text-xs text-slate-200 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-600 file:px-3 file:py-1.5 file:text-white file:font-semibold hover:file:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </label>
                    {isImportingFaculty && (
                      <div className="text-xs text-indigo-700 font-semibold">Importing faculty JSON...</div>
                    )}
                  </section>

                  <section className="theme-panel rounded-lg border border-slate-200 p-4 space-y-4 xl:col-span-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">Duty Hours & Remuneration</h3>
                      <span className="text-[11px] font-semibold text-slate-500">Dedicated Report</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Full faculty-wise duty count, duty hours, and remuneration based on per-hour rate.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Report mode</label>
                        <select
                          value={remunerationMode}
                          onChange={(e) => setRemunerationMode(e.target.value as 'all' | 'range' | 'selected')}
                          className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                        >
                          <option value="all">All saved dates</option>
                          <option value="range">Date range</option>
                          <option value="selected">Selected dates</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Invigilator rate / hour ({settings.remuneration.currency})</label>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={remunerationRatePerHour}
                          onChange={(e) => setRemunerationRatePerHour(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Supervisor rate / hour ({settings.remuneration.currency})</label>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={supervisorRatePerHour}
                          onChange={(e) => setSupervisorRatePerHour(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                        />
                      </div>
                      {remunerationMode === 'range' && (
                        <>
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">From</label>
                            <input
                              type="date"
                              value={remunerationFrom}
                              onChange={(e) => setRemunerationFrom(e.target.value)}
                              className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">To</label>
                            <input
                              type="date"
                              value={remunerationTo}
                              onChange={(e) => setRemunerationTo(e.target.value)}
                              className="w-full px-3 py-2 border border-slate-500/60 rounded-lg text-sm bg-slate-900/50 text-slate-100"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    {remunerationMode === 'selected' && (
                      <div className="rounded-lg border border-slate-700/60 bg-slate-900/35 p-3">
                        <div className="text-xs text-slate-300 mb-2">Select saved dates</div>
                        <div className="max-h-32 overflow-y-auto grid grid-cols-2 md:grid-cols-3 gap-2">
                          {savedAssignments.length === 0 ? (
                            <div className="text-xs text-slate-500">No saved dates available.</div>
                          ) : (
                            savedAssignments.map(item => (
                              <label
                                key={`rem-date-${item.date}`}
                                className="inline-flex items-center gap-2 text-xs text-slate-100"
                              >
                                <input
                                  type="checkbox"
                                  checked={remunerationSelectedDates.includes(item.date)}
                                  onChange={() => toggleRemunerationDate(item.date)}
                                />
                                {formatISODateLocal(item.date, 'en-GB', { day: '2-digit', month: 'short', year: '2-digit' })}
                              </label>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-100">
                        Dates covered: <span className="font-semibold">{remunerationAssignments.length}</span>
                      </div>
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                        Total hours: <span className="font-semibold">{remunerationTotals.hours.toFixed(2)}</span>
                      </div>
                      <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
                        Total amount: <span className="font-semibold">Rs. {remunerationTotals.amount.toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      <button
                        onClick={downloadRemunerationCsv}
                        className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 transition-colors shadow-sm"
                      >
                        Download CSV
                      </button>
                      <button
                        onClick={downloadRemunerationPdf}
                        className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 transition-colors shadow-sm"
                      >
                        Download PDF
                      </button>
                      <button
                        onClick={downloadRemunerationWord}
                        className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 transition-colors shadow-sm"
                      >
                        Download Word
                      </button>
                    </div>

                    <div className="rounded-lg border border-slate-700/60 bg-slate-950/45 overflow-auto">
                      <table className="min-w-full text-xs">
                        <thead className="bg-slate-900/80 text-slate-200">
                          <tr>
                            <th className="px-3 py-2 text-left">Faculty</th>
                            <th className="px-3 py-2 text-left">Duty Count</th>
                            <th className="px-3 py-2 text-left">Hours</th>
                            <th className="px-3 py-2 text-left">Amount (Rs.)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {remunerationRows.map(row => (
                            <tr key={`rem-row-${row.facultyId}`} className="border-t border-slate-800/80 text-slate-100">
                              <td className="px-3 py-2">{row.name}</td>
                              <td className="px-3 py-2">{row.dutyCount}</td>
                              <td className="px-3 py-2">{row.hours.toFixed(2)}</td>
                              <td className="px-3 py-2">{row.amount.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </fieldset>
              </div>
            </div>

            <div className="space-y-6">
              <div className="theme-card rounded-xl p-6">
                <h2 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                  <TrendingUp size={18} />
                  Duty Count Preview
                </h2>
                <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                  {facultyByLoad.length === 0 ? (
                    <div className="text-sm text-slate-600">No duty data yet.</div>
                  ) : (
                    facultyByLoad.map(faculty => {
                      const count = faculty.dutyCount || 0;
                      const width = Math.max(6, Math.round((count / maxDutyCount) * 100));
                      return (
                        <div key={faculty.id}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-slate-700 truncate pr-2">{faculty.name}</span>
                            <span className="text-slate-500">{count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div className="h-full bg-emerald-500" style={{ width: `${width}%` }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="theme-card rounded-xl p-6">
                <h2 className="text-lg font-bold text-slate-900 mb-1">Date vs Duty Entries</h2>
                <p className="text-xs text-slate-500 mb-4">Latest {trendWindow} exam dates by assignment volume</p>
                <div className="space-y-2">
                  {dateDutyTrend.length === 0 ? (
                    <div className="text-sm text-slate-600">No duty data yet.</div>
                  ) : (
                    dateDutyTrend.map(item => {
                      const width = item.count === 0
                        ? 0
                        : Math.max(8, Math.round((item.count / maxDateDutyCount) * 100));
                      return (
                        <div key={item.date} className="grid grid-cols-[60px_1fr_36px] items-center gap-2">
                          <span className="text-xs text-slate-600">{item.label}</span>
                          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div className="h-full bg-cyan-500" style={{ width: `${width}%` }} />
                          </div>
                          <span className="text-xs text-slate-600 text-right">{item.count}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

            </div>
          </div>
        </div>

        {pendingBackupImportData && (
          <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-3xl theme-card rounded-xl border border-slate-200 p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Resolve Name Mismatches</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    OCR names in duty assignments do not match faculty records. Map each name before restore.
                  </p>
                </div>
                <button
                  onClick={resetBackupNameResolver}
                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Close
                </button>
              </div>

              <div className="mt-4 max-h-[52vh] overflow-y-auto pr-1 space-y-3">
                {unmatchedBackupNames.map((name) => (
                  <div key={name} className="theme-panel rounded-lg border border-slate-200 p-3 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr] gap-3 items-center">
                      <div>
                        <div className="text-xs text-slate-500">Unmatched duty name</div>
                        <div className="text-sm font-semibold text-slate-900">{name}</div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Map to faculty</label>
                        <select
                          value={backupNameMappings[name] || ''}
                          onChange={(e) => setBackupNameMappings(prev => ({ ...prev, [name]: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white/90"
                        >
                          <option value="">Select faculty</option>
                          {backupNameCandidates.map(option => (
                            <option key={`${name}-${option}`} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-600 mb-2">Found In</div>
                      <div className="flex flex-wrap gap-1.5">
                        {(backupNameOccurrenceMap[name] || []).map((occ, idx) => (
                          <span
                            key={`${name}-${occ.date}-${occ.shift}-${occ.role}-${occ.roomNo || 'na'}-${idx}`}
                            className="text-[11px] px-2 py-1 rounded-md border border-slate-300 bg-slate-100 text-slate-700"
                          >
                            {formatISODateLocal(occ.date, 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} | S{occ.shift} | {occ.role === 'supervisor' ? 'Supervisor' : `Invigilator${occ.roomNo ? ` (Room ${occ.roomNo})` : ''}`}
                          </span>
                        ))}
                        {(backupNameOccurrenceMap[name] || []).length === 0 && (
                          <span className="text-[11px] px-2 py-1 rounded-md border border-slate-300 bg-slate-100 text-slate-600">
                            No location details found
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-xs text-slate-500">
                  {unmatchedBackupNames.filter(name => !(backupNameMappings[name] || '').trim()).length} names remaining
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={resetBackupNameResolver}
                    className="px-4 py-2 rounded-lg text-sm font-semibold border border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    Cancel Restore
                  </button>
                  <button
                    onClick={applyResolvedBackupNameMappings}
                    disabled={isImportingBackup}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    Apply Mapping & Restore
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {renderSettingsPanel()}{renderRoomPlanImport()}
      </div>
    );
  }

  // Faculty Directory View
  if (viewMode === 'directory') {
    return (
      <div className="min-h-screen theme-root" data-theme={theme}>
        <header className="theme-header border-b sticky top-0 z-50 shadow-sm">
          <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-8 w-full md:w-auto">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{settings.college.shortName} Duty Roster</h1>
                <nav className="flex flex-wrap gap-1">
                  <button
                    onClick={() => setViewMode('dashboard')}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                  >
                    <LayoutDashboard size={18} />
                    Dashboard
                  </button>
                  <button
                    onClick={() => setViewMode('roster')}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                  >
                    <ClipboardList size={18} />
                    Duty Roster
                  </button>
                  <button
                    onClick={() => setViewMode('directory')}
                    className="px-4 py-2 rounded-lg bg-blue-100 text-blue-700 font-medium flex items-center gap-2"
                  >
                    <Users size={18} />
                    Faculty Directory
                  </button>
                  <button
                    onClick={() => setViewMode('about')}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                  >
                    <Info size={18} />
                    About
                  </button>
                </nav>
              </div>
              <div className="flex items-center gap-2 w-full md:w-auto">
                <span
                  title={session?.email || ''}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-blue-100 text-blue-800 border-blue-200 whitespace-nowrap"
                >
                  {session?.roleLabel || '…'}
                </span>
                {session?.facultyId && (
                  <a
                    href="/my-duties"
                    className="px-3 py-2 rounded-lg text-slate-700 border border-slate-300 hover:bg-slate-100 transition-colors text-sm font-medium whitespace-nowrap"
                  >
                    My duties
                  </a>
                )}
                {can(userRole, 'manageSettings') && (
                  <button
                    onClick={openSettings}
                    className="px-3 py-2 rounded-lg text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors text-sm font-medium"
                  >
                    Settings
                  </button>
                )}
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="nord">Nord</option>
                  <option value="forest">Forest</option>
                  <option value="solar">Solar</option>
                  <option value="cool">Cool</option>
                  <option value="latte">Latte</option>
                </select>
                <button
                  onClick={handleLogout}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors text-sm font-medium"
                >
                  Logout
                </button>
              </div>
            </div>
          </div>
        </header>

        <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-8">
          <div className="theme-card rounded-xl shadow-sm p-6 mb-6">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                <input
                  type="text"
                  placeholder="Search by name, department, or designation..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
              </div>
              <div className="relative">
                <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                <select
                  value={selectedDepartment}
                  onChange={(e) => setSelectedDepartment(e.target.value)}
                  className="pl-10 pr-10 py-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none appearance-none cursor-pointer min-w-[200px]"
                >
                  {departments.map(dept => (
                    <option key={dept} value={dept}>
                      {dept === 'all' ? 'All Departments' : dept}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={20} />
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Sort by</label>
                <select
                  value={directorySortBy}
                  onChange={(e) => setDirectorySortBy(e.target.value as FacultySortBy)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                >
                  <option value="name">Name</option>
                  <option value="department">Department</option>
                  <option value="designation">Designation</option>
                  <option value="dutyCount">Duty Count</option>
                  <option value="fid">FID</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Order</label>
                <select
                  value={directorySortOrder}
                  onChange={(e) => setDirectorySortOrder(e.target.value as SortOrder)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                >
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-4 text-sm text-slate-600">
              <span className="font-medium">
                Showing {filteredFaculty.length} of {allFaculty.length} faculty members
              </span>
              <button
                onClick={openAddFacultyModal}
                disabled={!isFullAdmin}
                className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors font-medium text-sm"
              >
                <Plus size={16} />
                {isFullAdmin ? 'Add Faculty' : 'Add Faculty (Admin only)'}
              </button>
            </div>
          </div>

          {isAdminMode && (
            <details className="theme-card rounded-xl shadow-sm p-4 sm:p-6 mb-6">
              <summary className="cursor-pointer list-none flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 flex items-center gap-2">
                  <Shield size={18} />
                  Don&apos;t pair ({avoidPairs.length})
                </span>
                <ChevronDown size={16} className="text-slate-500" />
              </summary>
              <p className="text-xs text-slate-500 mt-2 mb-3">
                Admin and Exam in-charge only. These two are not put in the same room, except in an emergency (the app asks first, and Smart Fill reports it).
                Stored encrypted on the server for Admin and Exam in-charge only; never shown to other roles and never printed.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 mb-3">
                {[{ v: dontPairA, set: setDontPairA, other: dontPairB }, { v: dontPairB, set: setDontPairB, other: dontPairA }].map((sel, i) => (
                  <select
                    key={`dont-sel-${i}`}
                    value={sel.v}
                    onChange={(e) => sel.set(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="">{i === 0 ? 'First teacher…' : 'Second teacher…'}</option>
                    {[...allFaculty]
                      .filter(f => !f.retired && f.id !== sel.other)
                      .sort((x, y) => x.name.localeCompare(y.name))
                      .map(f => <option key={`dont-${i}-${f.id}`} value={f.id}>{f.name} ({f.department})</option>)}
                  </select>
                ))}
                <button
                  type="button"
                  disabled={!dontPairA || !dontPairB || dontPairA === dontPairB || isAvoidPair(avoidPairs, dontPairA, dontPairB)}
                  onClick={() => { addAvoidPair(dontPairA, dontPairB); setDontPairA(''); setDontPairB(''); }}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-medium"
                >
                  Add
                </button>
              </div>
              {avoidPairs.length === 0 ? (
                <p className="text-sm text-slate-500">No pairs yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {avoidPairs.map(p => (
                    <div key={`dontrow-${p.a}-${p.b}`} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                      <span className="text-slate-800 min-w-0">
                        {facultyById.get(p.a)?.name || p.a} <span className="text-slate-400">✕</span> {facultyById.get(p.b)?.name || p.b}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeAvoidPair(p.a, p.b)}
                        className="p-1.5 rounded text-rose-600 hover:bg-rose-50 shrink-0"
                        aria-label="Remove pair"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </details>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {sortedDirectoryFaculty.map((faculty) => (
              <div
                key={faculty.id}
                onClick={() => setSelectedFaculty(faculty)}
                className="theme-card rounded-xl p-6 hover:shadow-lg hover:border-blue-300 transition-all cursor-pointer group"
              >
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-full flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
                    {faculty.name.split(' ').map(n => n[0]).join('').substring(0, 2)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                      {faculty.name}
                    </h3>
                    {faculty.dutyExempt && !faculty.retired && (
                      <span className="inline-block mt-1 mr-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[11px] font-semibold">
                        Exempt from exam duty
                      </span>
                    )}
                    {faculty.retired && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[11px] font-semibold">
                        Retired{faculty.retiredOn ? ` · ${formatISODateLocal(faculty.retiredOn, 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
                      </span>
                    )}
                    <p className="text-sm text-slate-600 mt-1">{faculty.designation}</p>
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center gap-2 text-sm">
                        <Building2 size={14} className="text-slate-400" />
                        <span className="text-slate-700">{faculty.department}</span>
                      </div>
                      {faculty.fid && (
                        <div className="flex items-center gap-2 text-sm">
                          <Clock size={14} className="text-slate-400" />
                          <span className="text-slate-700">FID: {faculty.fid}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2 text-sm">
                        <ClipboardList size={14} className="text-blue-500" />
                        <span className="text-blue-600 font-semibold">{faculty.dutyCount} duties</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {isAddFacultyOpen && (
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={closeAddFacultyModal}
          >
            <div className="theme-card rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-6 rounded-t-2xl">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-bold">Add New Faculty</h2>
                    <p className="text-blue-100 mt-1">Enter all required profile and availability details</p>
                  </div>
                  <button
                    onClick={closeAddFacultyModal}
                    className="text-white/80 hover:text-white transition-colors"
                  >
                    <X size={24} />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Faculty ID *</label>
                    <input
                      type="text"
                      value={newFacultyForm.id}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, id: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      placeholder="e.g., ENG-104"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Full Name *</label>
                    <input
                      type="text"
                      value={newFacultyForm.name}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, name: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      placeholder="e.g., Ananya Das"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Department *</label>
                    <input
                      type="text"
                      value={newFacultyForm.department}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, department: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      placeholder="e.g., English"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Designation *</label>
                    <input
                      type="text"
                      value={newFacultyForm.designation}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, designation: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      placeholder="e.g., Assistant Professor"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Short Name</label>
                    <input
                      type="text"
                      value={newFacultyForm.shortName}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, shortName: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      placeholder="e.g., Ananya D"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Gender</label>
                    <select
                      value={newFacultyForm.gender}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, gender: e.target.value as '' | 'Male' | 'Female' }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    >
                      <option value="">Unspecified</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-slate-600 mb-1">Faculty Shift</label>
                    <select
                      value={newFacultyForm.facultyShift}
                      onChange={(e) => setNewFacultyForm(v => ({ ...v, facultyShift: e.target.value as '' | 'Morning' | 'Day' }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    >
                      <option value="">Unspecified</option>
                      <option value="Morning">Morning</option>
                      <option value="Day">Day</option>
                    </select>
                  </div>
                </div>

                <div className="theme-panel border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 text-blue-600 font-medium mb-2">
                    <Clock size={18} />
                    Faculty Improvement Day (FID)
                  </div>
                  <details className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <summary className="cursor-pointer list-none text-sm text-slate-800 flex items-center justify-between">
                      <span>
                        {parseFidDays(newFacultyForm.fid).length > 0
                          ? formatFidDays(parseFidDays(newFacultyForm.fid))
                          : 'Select FID weekdays'}
                      </span>
                      <ChevronDown size={16} className="text-slate-500" />
                    </summary>
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {WEEKDAY_OPTIONS.map(option => {
                        const isSelected = parseFidDays(newFacultyForm.fid).includes(option.value);
                        return (
                          <label
                            key={`new-fid-option-${option.value}`}
                            className="flex items-center justify-between px-2.5 py-2 rounded-md border border-slate-200 hover:border-blue-300 cursor-pointer"
                          >
                            <span className="text-sm text-slate-700">{option.label}</span>
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleNewFacultyFidDay(option.value)}
                                className="h-4 w-4 accent-blue-600"
                              />
                              {isSelected && <Check size={14} className="text-blue-600" />}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                </div>

                <div className="theme-panel rounded-lg p-4">
                  <label className="block text-sm font-medium text-slate-700 mb-2">Unavailable Dates</label>
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          ref={newUnavailableDateInputRef}
                          type="date"
                          value={newUnavailableDateInput}
                          onChange={(e) => setNewUnavailableDateInput(e.target.value)}
                          className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm no-native-calendar-icon"
                          style={{ colorScheme: theme === 'dark' || theme === 'nord' || theme === 'forest' ? 'dark' : 'light' }}
                        />
                        <button
                          type="button"
                          onClick={() => newUnavailableDateInputRef.current?.showPicker?.()}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-blue-600"
                          aria-label="Open calendar"
                        >
                          <Calendar size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={addNewFacultyUnavailableDate}
                        className="px-3 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-sm font-medium"
                      >
                        Add
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {parseUnavailableDates(newFacultyForm.unavailable).length === 0 ? (
                        <span className="text-xs text-slate-500">No blocked dates selected</span>
                      ) : (
                        parseUnavailableDates(newFacultyForm.unavailable).map((dateValue) => (
                          <span
                            key={`new-unavailable-${dateValue}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-medium"
                          >
                            {new Date(`${dateValue}T00:00:00`).toLocaleDateString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric'
                            })}
                            <button
                              type="button"
                              onClick={() => removeNewFacultyUnavailableDate(dateValue)}
                              className="text-amber-700 hover:text-amber-900"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    onClick={closeAddFacultyModal}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={saveNewFaculty}
                    disabled={!isAdminMode}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-sm font-semibold"
                  >
                    Save Faculty
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {selectedFaculty && (
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => {
              setSelectedFaculty(null);
              setIsEditingFaculty(false);
            }}
          >
            <div className="theme-card rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-8 rounded-t-2xl">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-4">
                    <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center text-white font-bold text-2xl backdrop-blur-sm">
                      {selectedFaculty.name.split(' ').map(n => n[0]).join('').substring(0, 2)}
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold">{selectedFaculty.name}</h2>
                      <p className="text-blue-100 mt-1">{selectedFaculty.designation}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isAdminMode && isEditingFaculty ? (
                      <>
                        <button
                          onClick={cancelEditFaculty}
                          className="px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-sm font-medium"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={saveEditedFaculty}
                          className="px-3 py-1.5 rounded-lg bg-white text-blue-700 hover:bg-blue-50 text-sm font-semibold"
                        >
                          Save
                        </button>
                      </>
                    ) : isAdminMode ? (
                      <button
                        onClick={startEditFaculty}
                        className="px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-sm font-medium"
                      >
                        Edit
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-md bg-white/20 text-white text-xs font-semibold">
                        Viewer mode
                      </span>
                    )}
                    <button
                      onClick={() => {
                        setSelectedFaculty(null);
                        setIsEditingFaculty(false);
                      }}
                      className="text-white/80 hover:text-white transition-colors"
                    >
                      <X size={24} />
                    </button>
                  </div>
                </div>
              </div>
              
              <div className="p-8 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-slate-600 text-sm font-medium">
                      <Building2 size={16} />
                      Department
                    </div>
                    {isEditingFaculty ? (
                      <input
                        type="text"
                        value={facultyEdit.department}
                        onChange={(e) => setFacultyEdit(v => ({ ...v, department: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    ) : (
                      <p className="text-slate-900 font-semibold">{selectedFaculty.department}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-slate-600 text-sm font-medium">
                      <UserCircle2 size={16} />
                      Faculty ID
                    </div>
                    <p className="text-slate-900 font-semibold">{selectedFaculty.id}</p>
                  </div>
                </div>

                {(selectedFaculty.fid || isEditingFaculty) && (
                  <div className="theme-panel border border-slate-200 rounded-lg p-4">
                    <div className="flex items-center gap-2 text-blue-600 font-medium mb-2">
                      <Clock size={18} />
                      Faculty Improvement Day (FID)
                    </div>
                    {isEditingFaculty ? (
                      <div className="space-y-2">
                        <details className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                          <summary className="cursor-pointer list-none text-sm text-slate-800 flex items-center justify-between">
                            <span>
                              {parseFidDays(facultyEdit.fid).length > 0
                                ? formatFidDays(parseFidDays(facultyEdit.fid))
                                : 'Select FID weekdays'}
                            </span>
                            <ChevronDown size={16} className="text-slate-500" />
                          </summary>
                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {WEEKDAY_OPTIONS.map(option => {
                              const isSelected = parseFidDays(facultyEdit.fid).includes(option.value);
                              return (
                                <label
                                  key={`fid-option-${option.value}`}
                                  className="flex items-center justify-between px-2.5 py-2 rounded-md border border-slate-200 hover:border-blue-300 cursor-pointer"
                                >
                                  <span className="text-sm text-slate-700">{option.label}</span>
                                  <span className="flex items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleFidDay(option.value)}
                                      className="h-4 w-4 accent-blue-600"
                                    />
                                    {isSelected && <Check size={14} className="text-blue-600" />}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </details>
                        <div className="text-xs text-slate-500">
                          Selected days are auto-blocked for roster assignment.
                        </div>
                      </div>
                    ) : (
                      <p className="text-slate-900 font-semibold">{selectedFaculty.fid}</p>
                    )}
                  </div>
                )}

                <div className="theme-panel rounded-lg p-4">
                  <div className="flex items-center gap-2 text-slate-600 font-medium mb-2">
                    <ClipboardList size={18} />
                    {isEditingFaculty ? 'Faculty Details' : 'Duty Statistics'}
                  </div>
                  {isEditingFaculty ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Designation</label>
                        <input
                          type="text"
                          value={facultyEdit.designation}
                          onChange={(e) => setFacultyEdit(v => ({ ...v, designation: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Short Name</label>
                        <input
                          type="text"
                          value={facultyEdit.shortName}
                          onChange={(e) => setFacultyEdit(v => ({ ...v, shortName: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Gender</label>
                        <select
                          value={facultyEdit.gender}
                          onChange={(e) => setFacultyEdit(v => ({ ...v, gender: e.target.value as '' | 'Male' | 'Female' }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        >
                          <option value="">Unspecified</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Google account email</label>
                        <input
                          type="email"
                          placeholder="name@gmail.com"
                          value={facultyEdit.email}
                          onChange={(e) => setFacultyEdit(v => ({ ...v, email: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        />
                        <div className="text-[11px] text-slate-500 mt-1">Lets this teacher sign in and see their own duties.</div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Birth year (approx.)</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="e.g. 1968"
                          value={facultyEdit.birthYear}
                          onChange={(e) => setFacultyEdit(v => ({ ...v, birthYear: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        />
                        <div className="text-[11px] text-slate-500 mt-1">Keeps senior teachers on lower floors in Smart Fill.</div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Faculty Shift</label>
                        <select
                          value={facultyEdit.facultyShift}
                          onChange={(e) => setFacultyEdit(v => ({ ...v, facultyShift: e.target.value as '' | 'Morning' | 'Day' }))}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        >
                          <option value="">Unspecified</option>
                          <option value="Morning">Morning</option>
                          <option value="Day">Day</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Unavailable</label>
                        <div className="space-y-2">
                          <div className="flex gap-2">
                            <div className="relative flex-1">
                              <input
                                ref={unavailableDateInputRef}
                                type="date"
                                value={unavailableDateInput}
                                onChange={(e) => setUnavailableDateInput(e.target.value)}
                                className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm no-native-calendar-icon"
                                style={{ colorScheme: theme === 'dark' || theme === 'nord' || theme === 'forest' ? 'dark' : 'light' }}
                              />
                              <button
                                type="button"
                                onClick={() => unavailableDateInputRef.current?.showPicker?.()}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-blue-600"
                                aria-label="Open calendar"
                              >
                                <Calendar size={14} />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={addUnavailableDate}
                              className="px-3 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-sm font-medium"
                            >
                              Add
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {parseUnavailableDates(facultyEdit.unavailable).length === 0 ? (
                              <span className="text-xs text-slate-500">No blocked dates selected</span>
                            ) : (
                              parseUnavailableDates(facultyEdit.unavailable).map((dateValue) => (
                                <span
                                  key={`unavailable-${dateValue}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-medium"
                                >
                                  {new Date(`${dateValue}T00:00:00`).toLocaleDateString('en-GB', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric'
                                  })}
                                  <button
                                    type="button"
                                    onClick={() => removeUnavailableDate(dateValue)}
                                    className="text-amber-700 hover:text-amber-900"
                                  >
                                    <X size={12} />
                                  </button>
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div>
                          <div className="text-slate-500">Short Name</div>
                          <div className="text-slate-900 font-medium">{selectedFaculty.shortName || '-'}</div>
                        </div>
                        <div>
                          <div className="text-slate-500">Gender</div>
                          <div className="text-slate-900 font-medium">{selectedFaculty.gender || 'Unspecified'}</div>
                        </div>
                        <div>
                          <div className="text-slate-500">Faculty Shift</div>
                          <div className="text-slate-900 font-medium">{getFacultyShiftLabel(selectedFaculty) || 'Unspecified'}</div>
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 text-sm mb-1">Unavailable Dates</div>
                        <div className="flex flex-wrap gap-2">
                          {parseUnavailableDates(selectedFaculty.unavailable || '').length === 0 ? (
                            <span className="text-xs text-slate-500">None</span>
                          ) : (
                            parseUnavailableDates(selectedFaculty.unavailable || '').map(dateValue => (
                              <span
                                key={`view-unavailable-${dateValue}`}
                                className="inline-flex items-center px-2 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-medium"
                              >
                                {new Date(`${dateValue}T00:00:00`).toLocaleDateString('en-GB', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric'
                                })}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                      <p className="text-slate-900">
                        <span className="font-bold text-2xl text-blue-600">{selectedFaculty.dutyCount}</span>
                        <span className="text-slate-600 ml-2">total duties assigned</span>
                      </p>
                    </div>
                  )}
                </div>

                {!isEditingFaculty && (
                  <div className="theme-panel border border-slate-200 rounded-lg p-4">
                    <div className="flex items-center gap-2 text-slate-700 font-medium mb-2">
                      <UserCheck size={18} />
                      Service Status
                    </div>
                    {selectedFaculty.retired ? (
                      <div className="flex flex-wrap items-center gap-3 text-sm">
                        <span className="px-2 py-1 rounded-full bg-slate-200 text-slate-800 font-semibold">
                          Retired{selectedFaculty.retiredOn ? ` from ${formatISODateLocal(selectedFaculty.retiredOn, 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
                        </span>
                        <span className="text-slate-500">Not offered for duty from this date. Past rosters and history are kept.</span>
                        {isFullAdmin && (
                          <button
                            type="button"
                            onClick={() => setFacultyRetirement(selectedFaculty, false, '')}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-medium"
                          >
                            Mark as active again
                          </button>
                        )}
                      </div>
                    ) : isFullAdmin ? (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-slate-600">Active.</span>
                        <label className="text-slate-600">Retired from</label>
                        <input
                          type="date"
                          value={retireDateInput}
                          onChange={(e) => setRetireDateInput(e.target.value)}
                          className="px-2 py-1 border border-slate-300 rounded-lg text-sm"
                          style={{ colorScheme: theme === 'dark' || theme === 'nord' || theme === 'forest' ? 'dark' : 'light' }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const ok = window.confirm(`Mark ${selectedFaculty.name} as retired? They will no longer appear in the available faculty list${retireDateInput ? ` from ${retireDateInput}` : ' from today'}.`);
                            if (ok) setFacultyRetirement(selectedFaculty, true, retireDateInput);
                            setRetireDateInput('');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium"
                        >
                          Mark as retired
                        </button>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-600">Active</p>
                    )}
                    {!selectedFaculty.retired && (
                      <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedFaculty.dutyExempt)}
                          disabled={!isFullAdmin}
                          onChange={(e) => setFacultyExempt(selectedFaculty, e.target.checked)}
                          className="h-4 w-4 accent-blue-600"
                        />
                        Exempt from exam duty
                        <span className="text-xs text-slate-500">(Smart Fill skips; can still be placed by hand)</span>
                      </label>
                    )}
                  </div>
                )}

                {!isEditingFaculty && (() => {
                  const often = Array.from(pairAffinityAll.entries())
                    .map(([k, n]) => {
                      const [a, b] = k.split('\u0000');
                      const other = a === selectedFaculty.name ? b : b === selectedFaculty.name ? a : '';
                      return { other, n };
                    })
                    .filter(x => x.other)
                    .sort((x, y) => y.n - x.n)
                    .slice(0, 6);
                  if (often.length === 0) return null;
                  return (
                    <div className="theme-panel border border-slate-200 rounded-lg p-4">
                      <div className="flex items-center gap-2 text-slate-700 font-medium mb-2">
                        <Users size={18} />
                        Often in the same room with
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {often.map(x => (
                          <span key={`often-${x.other}`} className="px-2 py-1 rounded-full bg-blue-50 text-blue-800 text-xs font-medium border border-blue-200">
                            {x.other} · {x.n}×
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {!isEditingFaculty && isAdminMode && (() => {
                  const partnerIds = avoidPairs
                    .map(p => (p.a === selectedFaculty.id ? p.b : p.b === selectedFaculty.id ? p.a : ''))
                    .filter(Boolean);
                  const candidates = allFaculty
                    .filter(f => f.id !== selectedFaculty.id && !f.retired && !partnerIds.includes(f.id))
                    .sort((x, y) => x.name.localeCompare(y.name));
                  return (
                    <div className="theme-panel border border-slate-200 rounded-lg p-4">
                      <div className="flex items-center gap-2 text-slate-700 font-medium mb-1">
                        <Shield size={18} />
                        Don&apos;t pair (same room) with
                      </div>
                      <div className="text-xs text-slate-500 mb-3">
                        Admin and Exam in-charge only. Stored encrypted on the server; never shown to other roles or printed.
                      </div>
                      <div className="flex flex-wrap gap-2 mb-3">
                        {partnerIds.length === 0 ? (
                          <span className="text-xs text-slate-500">No one listed</span>
                        ) : (
                          partnerIds.map(id => (
                            <span key={`avoid-${id}`} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-medium">
                              {facultyById.get(id)?.name || id}
                              <button
                                type="button"
                                onClick={() => removeAvoidPair(selectedFaculty.id, id)}
                                className="text-rose-700 hover:text-rose-900"
                                aria-label="Remove"
                              >
                                <X size={12} />
                              </button>
                            </span>
                          ))
                        )}
                      </div>
                      <div className="flex gap-2">
                        <select
                          value={avoidPairAddId}
                          onChange={(e) => setAvoidPairAddId(e.target.value)}
                          className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                        >
                          <option value="">Choose a colleague…</option>
                          {candidates.map(f => (
                            <option key={`avoid-opt-${f.id}`} value={f.id}>{f.name} ({f.department})</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!avoidPairAddId}
                          onClick={() => {
                            addAvoidPair(selectedFaculty.id, avoidPairAddId);
                            setAvoidPairAddId('');
                          }}
                          className="px-3 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-700 text-sm font-medium"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {!isEditingFaculty && (
                <div className="theme-panel border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 text-amber-700 font-medium mb-3">
                    <History size={18} />
                    Duty History
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {getDutyHistoryByFaculty(selectedFaculty.id).length === 0 ? (
                      <p className="text-sm text-slate-600">No duty history yet</p>
                    ) : (
                      getDutyHistoryByFaculty(selectedFaculty.id).map(history => (
                        <div key={history.id} className="text-sm theme-card rounded p-2 border border-slate-200">
                          <div className="flex justify-between">
                            <span className="font-semibold text-slate-700">
                              {formatISODateLocal(history.date, 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </span>
                            <span className="text-slate-600">
                              Shift {history.shift} - {history.role === 'supervisor' ? 'Supervisor' : `Room ${history.roomNo}`}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                )}
              </div>
            </div>
          </div>
        )}
        {renderSettingsPanel()}{renderRoomPlanImport()}
      </div>
    );
  }

  if (viewMode === 'about') {
    return (
      <div className="min-h-screen theme-root relative" data-theme={theme}>
        <header className="theme-header border-b sticky top-0 z-50 shadow-sm">
          <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-8 w-full md:w-auto">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{settings.college.shortName} Duty Roster</h1>
                <nav className="flex flex-wrap gap-1">
                  <button onClick={() => setViewMode('dashboard')} className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2">
                    <LayoutDashboard size={18} />Dashboard
                  </button>
                  <button onClick={() => setViewMode('roster')} className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2">
                    <ClipboardList size={18} />Duty Roster
                  </button>
                  <button onClick={() => setViewMode('directory')} className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2">
                    <Users size={18} />Faculty Directory
                  </button>
                  <button onClick={() => setViewMode('about')} className="px-4 py-2 rounded-lg bg-blue-100 text-blue-700 font-medium flex items-center gap-2">
                    <Info size={18} />About
                  </button>
                </nav>
              </div>
              <div className="flex items-center gap-2 w-full md:w-auto">
                <span title={session?.email || ''} className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-blue-100 text-blue-800 border-blue-200 whitespace-nowrap">
                  {session?.roleLabel || '…'}
                </span>
                {session?.facultyId && (
                  <a href="/my-duties" className="px-3 py-2 rounded-lg text-slate-700 border border-slate-300 hover:bg-slate-100 transition-colors text-sm font-medium whitespace-nowrap">
                    My duties
                  </a>
                )}
                {can(userRole, 'manageSettings') && (
                  <button onClick={openSettings} className="px-3 py-2 rounded-lg text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors text-sm font-medium">
                    Settings
                  </button>
                )}
                <select value={theme} onChange={(e) => setTheme(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 text-sm">
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="nord">Nord</option>
                  <option value="forest">Forest</option>
                  <option value="solar">Solar</option>
                  <option value="cool">Cool</option>
                  <option value="latte">Latte</option>
                </select>
                <button onClick={handleLogout} className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors text-sm font-medium">
                  Logout
                </button>
              </div>
            </div>
          </div>
        </header>

        <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-8 space-y-6">

          {/* Header */}
          <section className="theme-card rounded-2xl p-6 border border-blue-200/40">
            <div className="flex items-center gap-4 mb-3">
              <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-bold flex items-center justify-center text-lg shadow-lg">
                VIC
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Duty Roster System</h1>
                <p className="text-slate-500 text-sm mt-0.5">User Guide & Documentation</p>
              </div>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed max-w-3xl">
              The {settings.college.shortName} Duty Roster System streamlines examination duty allocation at {settings.college.name} — replacing manual spreadsheets with intelligent, availability-aware scheduling and fair workload tracking.
            </p>
          </section>

          {/* Quick Start */}
          <section className="theme-card rounded-2xl p-6 border border-blue-200/30">
            <h2 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
              <Calendar size={20} className="text-blue-600" />
              Quick Start — 7 Steps
            </h2>
            <div className="space-y-3">
              {ABOUT_SECTIONS.quickStart.map((item) => (
                <div key={item.step} className="theme-panel rounded-lg p-4 border border-slate-200 flex gap-3">
                  <div className="h-7 w-7 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center flex-shrink-0 text-xs">
                    {item.step}
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{item.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{item.what}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Module Overview */}
          <section className="theme-card rounded-2xl p-6 border border-blue-200/30">
            <button
              onClick={() => setAboutSectionsOpen(prev => ({ ...prev, moduleOverview: !prev.moduleOverview }))}
              className="w-full text-left flex items-center justify-between"
            >
              <span className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <LayoutDashboard size={20} className="text-blue-600" />
                Module Overview
              </span>
              <ChevronDown
                size={18}
                className={`text-slate-500 transition-transform ${aboutSectionsOpen.moduleOverview ? 'rotate-180' : ''}`}
              />
            </button>
            {aboutSectionsOpen.moduleOverview && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                <div className="theme-panel rounded-xl p-4 border border-slate-200">
                  <div className="flex items-center gap-2 mb-2">
                    <ClipboardList size={16} className="text-blue-600" />
                    <h3 className="font-bold text-slate-900 text-sm">Duty Roster</h3>
                  </div>
                  <p className="text-xs text-slate-600 mb-3">{ABOUT_SECTIONS.dutyRosterModule.overview}</p>
                  <ul className="space-y-1">
                    {ABOUT_SECTIONS.dutyRosterModule.features.map(f => (
                      <li key={f.name} className="text-xs text-slate-700 flex gap-1.5">
                        <span className="text-blue-500 font-bold mt-0.5 flex-shrink-0">›</span>
                        <span><span className="font-semibold">{f.name}:</span> {f.description}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="theme-panel rounded-xl p-4 border border-slate-200">
                  <div className="flex items-center gap-2 mb-2">
                    <Users size={16} className="text-emerald-600" />
                    <h3 className="font-bold text-slate-900 text-sm">Faculty Directory</h3>
                  </div>
                  <p className="text-xs text-slate-600 mb-3">{ABOUT_SECTIONS.facultyDirectoryModule.overview}</p>
                  <ul className="space-y-1">
                    {ABOUT_SECTIONS.facultyDirectoryModule.features.map(f => (
                      <li key={f.name} className="text-xs text-slate-700 flex gap-1.5">
                        <span className="text-emerald-500 font-bold mt-0.5 flex-shrink-0">›</span>
                        <span><span className="font-semibold">{f.name}:</span> {f.description}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="theme-panel rounded-xl p-4 border border-slate-200">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp size={16} className="text-violet-600" />
                    <h3 className="font-bold text-slate-900 text-sm">Dashboard</h3>
                  </div>
                  <p className="text-xs text-slate-600 mb-3">{ABOUT_SECTIONS.dashboardModule.overview}</p>
                  <ul className="space-y-1">
                    {ABOUT_SECTIONS.dashboardModule.features.map(f => (
                      <li key={f.name} className="text-xs text-slate-700 flex gap-1.5">
                        <span className="text-violet-500 font-bold mt-0.5 flex-shrink-0">›</span>
                        <span><span className="font-semibold">{f.name}:</span> {f.description}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>

          {/* Best Practices */}
          <section className="theme-card rounded-2xl p-6 border border-amber-300/40">
            <button
              onClick={() => setAboutSectionsOpen(prev => ({ ...prev, bestPractices: !prev.bestPractices }))}
              className="w-full text-left flex items-center justify-between"
            >
              <span className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp size={20} className="text-amber-600" />
                Best Practices
              </span>
              <ChevronDown
                size={18}
                className={`text-slate-500 transition-transform ${aboutSectionsOpen.bestPractices ? 'rotate-180' : ''}`}
              />
            </button>
            {aboutSectionsOpen.bestPractices && (
              <ul className="space-y-2 mt-4">
                {ABOUT_SECTIONS.bestPractices.map((practice, idx) => (
                  <li key={idx} className="flex gap-2 text-xs text-slate-700 leading-relaxed">
                    <span className="text-amber-600 font-bold flex-shrink-0">{idx + 1}.</span>
                    <span>{practice}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="theme-card rounded-2xl p-6 border border-slate-200">
            <h2 className="text-lg font-bold text-slate-900 mb-4">Exam Committees</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="theme-panel rounded-xl p-4 border border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-bold text-slate-900">University Exam Committee</h3>
                  {!committeeEditMode.university ? (
                    <button
                      onClick={() => setCommitteeEditMode(prev => ({ ...prev, university: true }))}
                      disabled={!isAdminMode}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold border border-blue-300 text-blue-700 hover:bg-blue-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Edit
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setCommitteeEditMode(prev => ({ ...prev, university: false }));
                        setCommitteeAddOpen(prev => ({ ...prev, university: false }));
                        setCommitteeAddSearch(prev => ({ ...prev, university: '' }));
                        setCommitteeAddSelection(prev => ({ ...prev, university: '' }));
                      }}
                      disabled={!isAdminMode}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold border border-emerald-300 text-emerald-700 hover:bg-emerald-50 transition-colors"
                    >
                      Done
                    </button>
                  )}
                </div>
                {committeeEditMode.university && isAdminMode ? (
                  <div className="mb-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Convenor</label>
                    <input
                      type="text"
                      value={examCommittees.university.convenor}
                      onChange={(e) => updateCommitteeConvenor('university', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white/90"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-slate-700 mb-2">
                    <span className="font-semibold">Convenor:</span> {examCommittees.university.convenor}
                  </p>
                )}
                <p className="text-xs font-semibold text-slate-700 mb-1">Members:</p>
                <ul className="space-y-1">
                  {examCommittees.university.members.map((member, index) => (
                    <li
                      key={`uni-${member}`}
                      draggable={committeeEditMode.university && isAdminMode}
                      onDragStart={() => committeeEditMode.university && isAdminMode && onCommitteeMemberDragStart('university', index)}
                      onDragOver={(e) => committeeEditMode.university && isAdminMode && e.preventDefault()}
                      onDrop={() => committeeEditMode.university && isAdminMode && onCommitteeMemberDrop('university', index)}
                      onDragEnd={() => setDraggedCommitteeMember(null)}
                      className={`text-xs text-slate-600 flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 transition-colors ${
                        committeeEditMode.university ? 'cursor-move' : ''
                      } ${
                        committeeEditMode.university && draggedCommitteeMember?.committee === 'university' && draggedCommitteeMember.index === index
                          ? 'border-blue-400 bg-blue-100/40'
                          : 'border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {committeeEditMode.university && <GripVertical size={12} className="text-slate-400 flex-shrink-0" />}
                        <span className="text-blue-500 font-bold mt-0.5 flex-shrink-0">•</span>
                        <span className="truncate">{member}</span>
                      </span>
                      {committeeEditMode.university && isAdminMode && (
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => removeCommitteeMember('university', member)}
                            className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-red-300 text-red-700 hover:bg-red-50 transition-colors"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {committeeEditMode.university && isAdminMode && (
                <div className="mt-3 pt-3 border-t border-slate-200">
                  {!committeeAddOpen.university ? (
                    <button
                      onClick={() => setCommitteeAddOpen(prev => ({ ...prev, university: true }))}
                      className="w-full px-3 py-2 rounded-lg text-xs font-semibold border border-blue-300 text-blue-700 hover:bg-blue-50 transition-colors"
                    >
                      + Add Member (Teaching / Non-Teaching)
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={committeeAddSearch.university}
                        onChange={(e) => setCommitteeAddSearch(prev => ({ ...prev, university: e.target.value }))}
                        placeholder="Search teaching/non-teaching member..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white/90"
                      />
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-300 theme-panel">
                        {committeeAddOptionsByCommittee.university
                          .filter(option => option.label.toLowerCase().includes(committeeAddSearch.university.toLowerCase()))
                          .map(option => (
                            <button
                              key={`u-add-${option.value}`}
                              type="button"
                              onClick={() => setCommitteeAddSelection(prev => ({ ...prev, university: option.value }))}
                              className={`committee-add-option w-full text-left px-3 py-2 text-xs border-b border-slate-200 last:border-b-0 transition-colors ${
                                committeeAddSelection.university === option.value
                                  ? 'committee-add-option-selected-blue text-blue-700'
                                  : 'text-slate-700'
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => addCommitteeMember('university')}
                          disabled={!committeeAddSelection.university}
                          className="px-3 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          Add
                        </button>
                        <button
                          onClick={() => {
                            setCommitteeAddOpen(prev => ({ ...prev, university: false }));
                            setCommitteeAddSelection(prev => ({ ...prev, university: '' }));
                            setCommitteeAddSearch(prev => ({ ...prev, university: '' }));
                          }}
                          className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                )}
              </div>

              <div className="theme-panel rounded-xl p-4 border border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-bold text-slate-900">College Exam Committee</h3>
                  {!committeeEditMode.college ? (
                    <button
                      onClick={() => setCommitteeEditMode(prev => ({ ...prev, college: true }))}
                      disabled={!isAdminMode}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold border border-emerald-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Edit
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setCommitteeEditMode(prev => ({ ...prev, college: false }));
                        setCommitteeAddOpen(prev => ({ ...prev, college: false }));
                        setCommitteeAddSearch(prev => ({ ...prev, college: '' }));
                        setCommitteeAddSelection(prev => ({ ...prev, college: '' }));
                      }}
                      disabled={!isAdminMode}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold border border-emerald-300 text-emerald-700 hover:bg-emerald-50 transition-colors"
                    >
                      Done
                    </button>
                  )}
                </div>
                {committeeEditMode.college && isAdminMode ? (
                  <div className="mb-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Convenor</label>
                    <input
                      type="text"
                      value={examCommittees.college.convenor}
                      onChange={(e) => updateCommitteeConvenor('college', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white/90"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-slate-700 mb-2">
                    <span className="font-semibold">Convenor:</span> {examCommittees.college.convenor}
                  </p>
                )}
                <p className="text-xs font-semibold text-slate-700 mb-1">Members:</p>
                <ul className="space-y-1">
                  {examCommittees.college.members.map((member, index) => (
                    <li
                      key={`college-${member}`}
                      draggable={committeeEditMode.college && isAdminMode}
                      onDragStart={() => committeeEditMode.college && isAdminMode && onCommitteeMemberDragStart('college', index)}
                      onDragOver={(e) => committeeEditMode.college && isAdminMode && e.preventDefault()}
                      onDrop={() => committeeEditMode.college && isAdminMode && onCommitteeMemberDrop('college', index)}
                      onDragEnd={() => setDraggedCommitteeMember(null)}
                      className={`text-xs text-slate-600 flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 transition-colors ${
                        committeeEditMode.college ? 'cursor-move' : ''
                      } ${
                        committeeEditMode.college && draggedCommitteeMember?.committee === 'college' && draggedCommitteeMember.index === index
                          ? 'border-emerald-400 bg-emerald-100/40'
                          : 'border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {committeeEditMode.college && <GripVertical size={12} className="text-slate-400 flex-shrink-0" />}
                        <span className="text-emerald-500 font-bold mt-0.5 flex-shrink-0">•</span>
                        <span className="truncate">{member}</span>
                      </span>
                      {committeeEditMode.college && isAdminMode && (
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => removeCommitteeMember('college', member)}
                            className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-red-300 text-red-700 hover:bg-red-50 transition-colors"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {committeeEditMode.college && isAdminMode && (
                <div className="mt-3 pt-3 border-t border-slate-200">
                  {!committeeAddOpen.college ? (
                    <button
                      onClick={() => setCommitteeAddOpen(prev => ({ ...prev, college: true }))}
                      className="w-full px-3 py-2 rounded-lg text-xs font-semibold border border-emerald-300 text-emerald-700 hover:bg-emerald-50 transition-colors"
                    >
                      + Add Member (Teaching / Non-Teaching)
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={committeeAddSearch.college}
                        onChange={(e) => setCommitteeAddSearch(prev => ({ ...prev, college: e.target.value }))}
                        placeholder="Search teaching/non-teaching member..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white/90"
                      />
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-300 theme-panel">
                        {committeeAddOptionsByCommittee.college
                          .filter(option => option.label.toLowerCase().includes(committeeAddSearch.college.toLowerCase()))
                          .map(option => (
                            <button
                              key={`c-add-${option.value}`}
                              type="button"
                              onClick={() => setCommitteeAddSelection(prev => ({ ...prev, college: option.value }))}
                              className={`committee-add-option w-full text-left px-3 py-2 text-xs border-b border-slate-200 last:border-b-0 transition-colors ${
                                committeeAddSelection.college === option.value
                                  ? 'committee-add-option-selected-emerald text-emerald-700'
                                  : 'text-slate-700'
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => addCommitteeMember('college')}
                          disabled={!committeeAddSelection.college}
                          className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          Add
                        </button>
                        <button
                          onClick={() => {
                            setCommitteeAddOpen(prev => ({ ...prev, college: false }));
                            setCommitteeAddSelection(prev => ({ ...prev, college: '' }));
                            setCommitteeAddSearch(prev => ({ ...prev, college: '' }));
                          }}
                          className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                )}
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-3">{examCommittees.ntsNote}</p>
          </section>

          <section className="theme-card rounded-2xl p-6 border border-slate-200">
            <h2 className="text-lg font-bold text-slate-900 mb-4">More Reference</h2>
            <div className="space-y-3">
              <div className="theme-panel rounded-lg border border-red-200/40">
                <button
                  onClick={() => setAboutSectionsOpen(prev => ({ ...prev, troubleshooting: !prev.troubleshooting }))}
                  className="w-full px-4 py-3 text-left flex items-center justify-between"
                >
                  <span className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <AlertCircle size={16} className="text-red-600" />
                    Troubleshooting
                  </span>
                  <ChevronDown
                    size={16}
                    className={`text-slate-500 transition-transform ${aboutSectionsOpen.troubleshooting ? 'rotate-180' : ''}`}
                  />
                </button>
                {aboutSectionsOpen.troubleshooting && (
                  <div className="px-4 pb-4 space-y-3">
                    {ABOUT_SECTIONS.troubleshooting.map((item, idx) => (
                      <div key={idx} className="theme-panel rounded-lg p-3 border border-red-200/40">
                        <p className="text-xs font-semibold text-slate-800 mb-1">{item.problem}</p>
                        <p className="text-xs text-slate-600 leading-relaxed">{item.solution}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="theme-panel rounded-lg border border-slate-200">
                <button
                  onClick={() => setAboutSectionsOpen(prev => ({ ...prev, technical: !prev.technical }))}
                  className="w-full px-4 py-3 text-left flex items-center justify-between"
                >
                  <span className="text-sm font-semibold text-slate-900">Technical Details</span>
                  <ChevronDown
                    size={16}
                    className={`text-slate-500 transition-transform ${aboutSectionsOpen.technical ? 'rotate-180' : ''}`}
                  />
                </button>
                {aboutSectionsOpen.technical && (
                  <div className="px-4 pb-4 space-y-3">
                    <div><p className="text-xs font-semibold text-slate-700 mb-0.5">Data Storage</p><p className="text-xs text-slate-600">{ABOUT_SECTIONS.technicalDetails.storage}</p></div>
                    <div><p className="text-xs font-semibold text-slate-700 mb-0.5">Browser Compatibility</p><p className="text-xs text-slate-600">{ABOUT_SECTIONS.technicalDetails.compatibility}</p></div>
                    <div><p className="text-xs font-semibold text-slate-700 mb-0.5">Performance</p><p className="text-xs text-slate-600">{ABOUT_SECTIONS.technicalDetails.performance}</p></div>
                    <div><p className="text-xs font-semibold text-slate-700 mb-0.5">Security & Privacy</p><p className="text-xs text-slate-600">{ABOUT_SECTIONS.technicalDetails.security}</p></div>
                  </div>
                )}
              </div>

              <div className="theme-panel rounded-lg border border-slate-200">
                <button
                  onClick={() => setAboutSectionsOpen(prev => ({ ...prev, glossary: !prev.glossary }))}
                  className="w-full px-4 py-3 text-left flex items-center justify-between"
                >
                  <span className="text-sm font-semibold text-slate-900">Glossary</span>
                  <ChevronDown
                    size={16}
                    className={`text-slate-500 transition-transform ${aboutSectionsOpen.glossary ? 'rotate-180' : ''}`}
                  />
                </button>
                {aboutSectionsOpen.glossary && (
                  <div className="px-4 pb-4 space-y-2">
                    {ABOUT_SECTIONS.glossary.map((item) => (
                      <div key={item.term} className="theme-panel glossary-item rounded-lg p-3 border">
                        <span className="glossary-term font-bold text-xs">{item.term}: </span>
                        <span className="text-xs text-slate-700">{item.definition}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="theme-panel rounded-lg border border-slate-200">
                <button
                  onClick={() => setAboutSectionsOpen(prev => ({ ...prev, advanced: !prev.advanced }))}
                  className="w-full px-4 py-3 text-left flex items-center justify-between"
                >
                  <span className="text-sm font-semibold text-slate-900">Advanced Features</span>
                  <ChevronDown
                    size={16}
                    className={`text-slate-500 transition-transform ${aboutSectionsOpen.advanced ? 'rotate-180' : ''}`}
                  />
                </button>
                {aboutSectionsOpen.advanced && (
                  <div className="px-4 pb-4 space-y-2">
                    {ABOUT_SECTIONS.advancedFeatures.map((f) => (
                      <div key={f.name} className="theme-panel rounded-lg p-3 border border-slate-200">
                        <p className="text-xs font-semibold text-slate-800 mb-0.5">{f.name}</p>
                        <p className="text-xs text-slate-600">{f.description}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Footer */}
          <section className="theme-card rounded-2xl p-6 border border-slate-200 text-center">
            <p className="text-sm text-slate-600 mb-2">
              Developed by <span className="font-semibold text-slate-900">Dr. Mainul Hossain</span> with assistance from AI technology
            </p>
            <div className="flex flex-wrap gap-2 justify-center text-xs text-slate-500">
              <span>Version 1.0.0</span><span>•</span>
              <span>Released February 2026</span><span>•</span>
              <span>Built with Next.js & React</span>
            </div>
          </section>

        </div>
        {renderSettingsPanel()}{renderRoomPlanImport()}
      </div>
    );
  }

  // Duty Roster View with Drag-Drop
  return (
    <div className="min-h-screen theme-root" data-theme={theme}>
      <header className="theme-header border-b sticky top-0 z-50 shadow-sm">
          <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-8 w-full md:w-auto">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{settings.college.shortName} Duty Roster</h1>
              <nav className="flex flex-wrap gap-1">
                <button
                  onClick={() => setViewMode('dashboard')}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                >
                  <LayoutDashboard size={18} />
                  Dashboard
                </button>
                <button
                  onClick={() => setViewMode('roster')}
                  className="px-4 py-2 rounded-lg bg-blue-100 text-blue-700 font-medium flex items-center gap-2"
                >
                  <ClipboardList size={18} />
                  Duty Roster
                </button>
                <button
                  onClick={() => setViewMode('directory')}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                >
                  <Users size={18} />
                  Faculty Directory
                </button>
                <button
                  onClick={() => setViewMode('about')}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-2"
                >
                  <Info size={18} />
                  About
                </button>
              </nav>
            </div>
            <div className="flex items-center gap-2 w-full md:w-auto">
              <span
                title={session?.email || ''}
                className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-blue-100 text-blue-800 border-blue-200 whitespace-nowrap"
              >
                {session?.roleLabel || '…'}
              </span>
              {session?.facultyId && (
                <a
                  href="/my-duties"
                  className="px-3 py-2 rounded-lg text-slate-700 border border-slate-300 hover:bg-slate-100 transition-colors text-sm font-medium whitespace-nowrap"
                >
                  My duties
                </a>
              )}
              {can(userRole, 'manageSettings') && (
                <button
                  onClick={openSettings}
                  className="px-3 py-2 rounded-lg text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors text-sm font-medium"
                >
                  Settings
                </button>
              )}
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="nord">Nord</option>
                <option value="forest">Forest</option>
                <option value="solar">Solar</option>
                <option value="cool">Cool</option>
                <option value="latte">Latte</option>
              </select>
              <button
                onClick={handleLogout}
                className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors text-sm font-medium"
              >
                Logout
              </button>
            </div>
            </div>
          </div>
        </header>

      <div className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-8">
        <div className="theme-card rounded-xl shadow-sm p-6 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Exam Date</label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Course</label>
              <input
                type="text"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Semester</label>
              <input
                type="text"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Year of Exam</label>
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="e.g., 2025"
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Curriculum</label>
              <select
                value={curriculum}
                onChange={(e) => setCurriculum(e.target.value as 'CCF' | 'CBCS')}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              >
                <option value="CCF">CCF</option>
                <option value="CBCS">CBCS</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Shift Mode</label>
              <select
                value={shiftMode}
                onChange={(e) => setShiftMode(e.target.value as any)}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              >
                <option value="both">Both Shifts</option>
                <option value="forenoon">{settings.shifts.shift1.name} Only</option>
                <option value="afternoon">{settings.shifts.shift2.name} Only</option>
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className={`theme-card rounded-xl shadow-sm p-4 sm:p-6 ${isAdminMode ? '' : 'hidden'}`}>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <TrendingUp size={18} />
                    Smart Fill
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Enter rooms and students first. Suggests teachers with the fewest past duties, respecting FID, leave and the Don&apos;t list,
                    {settings.rules.femalePerRoom ? 'with a female teacher in every room, ' : ''}{settings.rules.morningOutOfShift2 ? 'Morning teachers kept out of Shift 2, ' : ''}{settings.rules.seniorFloors.enabled ? `senior teachers (${settings.rules.seniorFloors.seniorAge}+) kept on the ground or first floor, ` : ''}
                    Colleagues who have often worked together are slightly preferred.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button type="button" onClick={() => { setImportMessage(''); setImportOpen(true); }}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium flex items-center gap-1">
                    <Upload size={15} />Import room plan
                  </button>
                  <button type="button" onClick={() => runSmart('fill')}
                    className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">
                    Fill empty slots
                  </button>
                  <button type="button" onClick={() => runSmart('reshuffle')}
                    className="px-3 py-2 rounded-lg border border-blue-300 text-blue-700 hover:bg-blue-50 text-sm font-medium">
                    Reshuffle
                  </button>
                  {smartUndo && (
                    <button type="button" onClick={undoSmart}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium">
                      Undo
                    </button>
                  )}
                </div>
              </div>
              {importMessage && <div className="mt-3 text-sm text-blue-800">{importMessage}</div>}
              {smartReport && (
                <div className="mt-3 text-sm text-slate-700 space-y-1">
                  <div>
                    {smartReport.mode === 'reshuffle' ? 'Reshuffled' : 'Filled'} {smartReport.filled} slot{smartReport.filled === 1 ? '' : 's'}
                    {smartReport.supervisorsFilled ? ` and ${smartReport.supervisorsFilled} supervisor${smartReport.supervisorsFilled === 1 ? '' : 's'}` : ''}
                    {' '}· based on {smartReport.learnedFrom} saved roster{smartReport.learnedFrom === 1 ? '' : 's'}. Review and adjust, then save.
                  </div>
                  {smartReport.unfilled > 0 && (
                    <div className="text-amber-700">{smartReport.unfilled} slot{smartReport.unfilled === 1 ? '' : 's'} left empty: not enough available faculty.</div>
                  )}
                  {isAdminMode && smartReport.emergencyPairs.length > 0 && (
                    <div className="text-rose-700">
                      Emergency: no one else was free, so a Don&apos;t pair shares a room —{' '}
                      {smartReport.emergencyPairs.map(p => `Shift ${p.shift} Room ${p.roomNo}: ${p.a} & ${p.b}`).join('; ')}
                    </div>
                  )}
                  {smartReport.roomsWithoutFemale.length > 0 && (
                    <div className="text-amber-700">
                      No female teacher free for: {smartReport.roomsWithoutFemale.map(r => `Shift ${r.shift} Room ${r.roomNo}`).join(', ')}
                    </div>
                  )}
                  {smartReport.seniorsUpstairs.length > 0 && (
                    <div className="text-amber-700">
                      Senior teachers above the first floor (no one else suitable was free): {smartReport.seniorsUpstairs.map(x => `${x.name} – Room ${x.roomNo}, ${formatFloor(x.floor)}`).join('; ')}
                    </div>
                  )}
                  {smartReport.morningInShift2.length > 0 && (
                    <div className="text-amber-700">Morning teachers placed in Shift 2 (no one else free): {smartReport.morningInShift2.join(', ')}</div>
                  )}
                </div>
              )}
            </div>

            {shiftMode !== 'afternoon' && (
              <ShiftCard
                shiftNumber={1}
                title={`Shift 1 - ${settings.shifts.shift1.name}`}
                settings={settings}
                time={time1}
                setTime={setTime1}
                durationHours={duration1}
                setDurationHours={setDuration1}
                roomwiseHoursEnabled={roomwiseHours1}
                setRoomwiseHoursEnabled={(enabled) => toggleRoomwiseHours(1, enabled)}
                supervisor={super1}
                setSupervisor={(value) => handleSupervisorChange(1, value)}
                availableSupervisors={availForSuper1}
                rooms={rooms1}
                setRooms={setRooms1}
                addRoom={() => addRoom(1)}
                removeRoom={(id) => removeRoom(1, id)}
                updateRoom={(id, field, value) => updateRoom(1, id, field, value)}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDropOnSlot={(roomId, slotId) => handleDropOnSlot(1, roomId, slotId)}
                onSelectSlotFaculty={(roomId, slotId, facultyName) => handleSelectSlotFaculty(1, roomId, slotId, facultyName)}
                removeFromSlot={(roomId, slotId) => removeFromSlot(1, roomId, slotId)}
                moveSource={moveSource}
                onStartMove={(roomId, slotId, name) => setMoveSource({ shift: 1, roomId, slotId, name })}
                onTapTargetSlot={(roomId, slotId) => handleTapTargetSlot(1, roomId, slotId)}
                assignedFaculty={takenByShift1}
                compactMode={useDropdownMode}
                slotFacultyOptions={slotOptions1}
                facultyByName={facultyByName}
              />
            )}

            {shiftMode !== 'forenoon' && (
              <ShiftCard
                shiftNumber={2}
                title={`Shift 2 - ${settings.shifts.shift2.name}`}
                settings={settings}
                time={time2}
                setTime={setTime2}
                durationHours={duration2}
                setDurationHours={setDuration2}
                roomwiseHoursEnabled={roomwiseHours2}
                setRoomwiseHoursEnabled={(enabled) => toggleRoomwiseHours(2, enabled)}
                supervisor={super2}
                setSupervisor={(value) => handleSupervisorChange(2, value)}
                availableSupervisors={availForSuper2}
                rooms={rooms2}
                setRooms={setRooms2}
                addRoom={() => addRoom(2)}
                removeRoom={(id) => removeRoom(2, id)}
                updateRoom={(id, field, value) => updateRoom(2, id, field, value)}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDropOnSlot={(roomId, slotId) => handleDropOnSlot(2, roomId, slotId)}
                onSelectSlotFaculty={(roomId, slotId, facultyName) => handleSelectSlotFaculty(2, roomId, slotId, facultyName)}
                removeFromSlot={(roomId, slotId) => removeFromSlot(2, roomId, slotId)}
                moveSource={moveSource}
                onStartMove={(roomId, slotId, name) => setMoveSource({ shift: 2, roomId, slotId, name })}
                onTapTargetSlot={(roomId, slotId) => handleTapTargetSlot(2, roomId, slotId)}
                assignedFaculty={takenByShift2}
                compactMode={useDropdownMode}
                slotFacultyOptions={slotOptions2}
                facultyByName={facultyByName}
              />
            )}

            {moveSource && (
              <div className="fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4 pointer-events-none">
                <div
                  className="pointer-events-auto max-w-xl mx-auto flex items-center gap-3 rounded-xl border shadow-lg px-4 py-3 text-sm"
                  style={{ background: '#fef3c7', color: '#78350f', borderColor: '#fcd34d' }}
                >
                  <ArrowLeftRight size={18} className="shrink-0" />
                  <span className="flex-1">
                    Moving <b>{moveSource.name}</b>. Tap an empty slot to move, or a filled slot to swap (either shift).
                  </span>
                  <button
                    type="button"
                    onClick={() => setMoveSource(null)}
                    className="px-3 py-1.5 rounded-lg border font-medium"
                    style={{ background: '#ffffff', color: '#78350f', borderColor: '#f59e0b' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="theme-card rounded-xl shadow-sm p-4 sm:p-6">
              <h2 className="text-lg font-bold text-slate-900 mb-4">Roster Summary</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {shiftMode !== 'afternoon' && (
                  <div className="theme-panel rounded-lg p-4">
                    <div className="text-sm font-semibold text-slate-800 mb-2">Shift 1</div>
                    <div className="text-sm text-slate-600">Rooms: <span className="font-semibold text-slate-900">{summary1.roomCount}</span></div>
                    <div className="text-sm text-slate-600">Students: <span className="font-semibold text-slate-900">{summary1.students}</span></div>
                    <div className="text-sm text-slate-600">Invigilator Slots: <span className="font-semibold text-slate-900">{summary1.filledSlots}/{summary1.slots}</span></div>
                    <div className="text-sm text-slate-600">Supervisor: <span className="font-semibold text-slate-900">{summary1.supervisorAssigned ? 'Assigned' : 'Pending'}</span></div>
                  </div>
                )}
                {shiftMode !== 'forenoon' && (
                  <div className="theme-panel rounded-lg p-4">
                    <div className="text-sm font-semibold text-slate-800 mb-2">Shift 2</div>
                    <div className="text-sm text-slate-600">Rooms: <span className="font-semibold text-slate-900">{summary2.roomCount}</span></div>
                    <div className="text-sm text-slate-600">Students: <span className="font-semibold text-slate-900">{summary2.students}</span></div>
                    <div className="text-sm text-slate-600">Invigilator Slots: <span className="font-semibold text-slate-900">{summary2.filledSlots}/{summary2.slots}</span></div>
                    <div className="text-sm text-slate-600">Supervisor: <span className="font-semibold text-slate-900">{summary2.supervisorAssigned ? 'Assigned' : 'Pending'}</span></div>
                  </div>
                )}
              </div>
              {isAdminMode && (() => {
                const clashes = [
                  ...(shiftMode !== 'afternoon' ? findRoomClashes(rooms1).map(c => ({ ...c, shift: 1 })) : []),
                  ...(shiftMode !== 'forenoon' ? findRoomClashes(rooms2).map(c => ({ ...c, shift: 2 })) : [])
                ];
                if (clashes.length === 0) return null;
                return (
                  <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    <div className="font-semibold flex items-center gap-2 mb-1">
                      <AlertCircle size={16} />
                      Don&apos;t-pair clash{clashes.length > 1 ? 'es' : ''} (admin only)
                    </div>
                    {clashes.map((c, i) => (
                      <div key={`clash-${i}`}>Shift {c.shift}, Room {c.roomNo}: {c.a} &amp; {c.b}</div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>

          <div className="space-y-6">
            <div className="theme-card rounded-xl shadow-sm p-4 sm:p-6 lg:sticky lg:top-24 lg:flex lg:flex-col lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto [&>*]:shrink-0">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                  <Users size={20} />
                  Available Faculty ({visibleAvailableFaculty.length})
                </h2>
                <span className="text-xs text-slate-500 shrink-0">
                  {formatISODateLocal(selectedDate, 'en-GB', { weekday: 'short', month: 'short', day: 'numeric' })}
                </span>
              </div>

              {/* Search + option chips on one line. The search box widens to the full row while focused. */}
              <div className="flex items-center gap-1.5 mb-2">
                <div
                  className={`relative min-w-0 transition-all duration-200 ${
                    availableSearchOpen ? 'flex-1' : 'flex-1 max-w-[9rem]'
                  }`}
                >
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={availableSearchTerm}
                    onFocus={() => setAvailableSearchOpen(true)}
                    onBlur={() => setAvailableSearchOpen(false)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { setAvailableSearchTerm(''); (e.target as HTMLInputElement).blur(); } }}
                    onChange={(e) => setAvailableSearchTerm(e.target.value)}
                    placeholder={availableSearchOpen ? 'Search name, department, ID...' : 'Search'}
                    aria-label="Search available faculty"
                    className={`w-full pl-7 ${availableSearchTerm ? 'pr-7' : 'pr-2'} py-1 border rounded-full text-sm outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                      availableSearchTerm ? 'border-blue-400' : 'border-slate-300'
                    }`}
                  />
                  {availableSearchTerm && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setAvailableSearchTerm('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-slate-700"
                      aria-label="Clear search"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
                {!availableSearchOpen && (
                  <>
                    <button
                      type="button"
                      onClick={() => setAllowRepeatDuty(v => !v)}
                      aria-pressed={allowRepeatDuty}
                      title="Repeat duty: allow the same teacher in more than one slot on this date"
                      className={`inline-flex items-center gap-1 shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
                        allowRepeatDuty
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-transparent text-slate-600 border-slate-300 hover:border-blue-300'
                      }`}
                    >
                      {allowRepeatDuty ? <Check size={12} /> : <Repeat size={12} />}
                      Repeat
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAllFaculty(v => !v)}
                      aria-pressed={showAllFaculty}
                      title="Ignore FID: show all faculty, ignoring FID days (recess / Sunday duty)"
                      className={`inline-flex items-center gap-1 shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
                        showAllFaculty
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-transparent text-slate-600 border-slate-300 hover:border-blue-300'
                      }`}
                    >
                      {showAllFaculty ? <Check size={12} /> : <CalendarOff size={12} />}
                      Ignore FID
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 mb-3">
                <label htmlFor="available-sort" className="text-xs font-medium text-slate-500 shrink-0">Sort</label>
                <select
                  id="available-sort"
                  value={availableSortBy}
                  onChange={(e) => setAvailableSortBy(e.target.value as FacultySortBy)}
                  className="flex-1 min-w-0 px-2 py-1 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                >
                  <option value="name">Name</option>
                  <option value="department">Department</option>
                  <option value="designation">Designation</option>
                  <option value="dutyCount">Duty count</option>
                  <option value="fid">FID</option>
                  <option value="shift">Shift</option>
                </select>
                <button
                  type="button"
                  onClick={() => setAvailableSortOrder(availableSortOrder === 'asc' ? 'desc' : 'asc')}
                  title={availableSortOrder === 'asc' ? 'Ascending (click for descending)' : 'Descending (click for ascending)'}
                  aria-label={availableSortOrder === 'asc' ? 'Sort ascending' : 'Sort descending'}
                  className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:text-blue-700 hover:border-blue-300"
                >
                  {availableSortOrder === 'asc' ? <ArrowUpNarrowWide size={16} /> : <ArrowDownWideNarrow size={16} />}
                </button>
                {!isCompactScreen && (
                  <div className="inline-flex shrink-0 rounded-full border border-slate-300 p-0.5" role="group" aria-label="Assignment mode">
                    <button
                      onClick={() => setAssignmentMode('dragdrop')}
                      title="Drag faculty cards onto slots"
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full transition-colors ${
                        assignmentMode === 'dragdrop' ? 'bg-blue-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      Drag
                    </button>
                    <button
                      onClick={() => setAssignmentMode('dropdown')}
                      title="Pick faculty from a dropdown in each slot"
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full transition-colors ${
                        assignmentMode === 'dropdown' ? 'bg-blue-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      List
                    </button>
                  </div>
                )}
              </div>

              {isCompactScreen && (
                <button
                  type="button"
                  onClick={() => setShowFacultyListMobile(v => !v)}
                  className="w-full mb-3 flex items-center justify-between px-3 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
                >
                  <span>{showFacultyListMobile ? 'Hide' : 'Show'} available faculty list</span>
                  <ChevronDown size={16} className={showFacultyListMobile ? 'rotate-180 transition-transform' : 'transition-transform'} />
                </button>
              )}
              <div className={`space-y-2 max-h-[500px] lg:max-h-none lg:!shrink lg:flex-1 lg:min-h-[180px] overflow-y-auto pr-1 ${isCompactScreen && !showFacultyListMobile ? 'hidden' : ''}`}>
                {useDropdownMode && (
                  <div className="text-xs rounded-lg px-3 py-2 bg-blue-50 text-blue-700 border border-blue-200">
                    Assign invigilators directly from each room slot dropdown.
                  </div>
                )}
                {visibleAvailableFaculty.length === 0 ? (
                  <p className="text-center py-8 text-slate-500">No faculty available for this date</p>
                ) : (
                  <>
                    {visibleAvailableFaculty.map(faculty => (
                      <div
                        key={`avail-${faculty.id}`}
                        draggable={!useDropdownMode}
                        onDragStart={(e) => handleDragStart(e, { type: 'faculty', facultyName: faculty.name })}
                        className={`theme-panel available-faculty-card px-3 py-2 rounded-xl transition-all group border border-slate-200 ${useDropdownMode ? '' : 'cursor-move'}`}
                      >
                        <div className="flex items-start gap-3">
                          <GripVertical size={15} className="mt-0.5 shrink-0 text-slate-400 group-hover:text-blue-500" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-semibold text-slate-900 text-[15px] leading-tight group-hover:text-blue-700">
                                {faculty.name}
                              </div>
                              <div className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-300 whitespace-nowrap">
                                Duties {faculty.dutyCount || 0}
                              </div>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="text-xs text-slate-600 mr-1">{faculty.department}</span>
                              {faculty.gender && (
                                <div className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                  faculty.gender === 'Female'
                                    ? 'text-slate-700 bg-slate-100 border-slate-300'
                                    : 'text-blue-700 bg-blue-100 border-blue-200'
                                }`}>
                                  {faculty.gender === 'Female' ? <UserCircle2 size={11} /> : <User size={11} />}
                                  {faculty.gender}
                                </div>
                              )}
                              {getFacultyShiftLabel(faculty) && (
                                <div className="text-[11px] font-semibold text-blue-700 bg-blue-100 border border-blue-200 px-2 py-0.5 rounded-full">
                                  {getFacultyShiftLabel(faculty)}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>

              <div className="mt-6 pt-6 border-t border-slate-200">
                <button
                  onClick={handlePreviewAndPrint}
                  disabled={!canGenerate}
                  className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-white text-blue-700 border border-blue-300 rounded-lg font-medium hover:bg-blue-50 disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 disabled:cursor-not-allowed transition-colors"
                >
                  <Printer size={18} />
                  Preview & Print
                </button>
                <button
                  onClick={handleSaveAndPrint}
                  disabled={!canGenerate || !isAdminMode}
                  className="w-full mt-3 flex items-center justify-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors shadow-lg shadow-blue-600/30"
                >
                  <Printer size={18} />
                  {isAdminMode ? 'Save & Print' : 'Save & Print (Admin only)'}
                </button>
                {!isAdminMode && (
                  <div className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 p-3 rounded-lg">
                    Viewer mode can preview rosters but cannot save or overwrite saved rosters.
                  </div>
                )}
                
                {!canGenerate && (
                  <div className="mt-3 flex items-start gap-2 text-xs text-amber-600 bg-amber-50 p-3 rounded-lg">
                    <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                    <span>Fill all room slots and select supervisors to generate the duty chart</span>
                  </div>
                )}
              </div>

            </div>
          </div>
        </div>
      </div>
      {renderSettingsPanel()}{renderRoomPlanImport()}
    </div>
  );
}

// Shift Card Component
function ShiftCard({
  shiftNumber,
  title,
  time,
  setTime,
  durationHours,
  setDurationHours,
  roomwiseHoursEnabled,
  setRoomwiseHoursEnabled,
  supervisor,
  setSupervisor,
  availableSupervisors,
  rooms,
  setRooms,
  addRoom,
  removeRoom,
  updateRoom,
  onDragStart,
  onDragOver,
  onDropOnSlot,
  onSelectSlotFaculty,
  removeFromSlot,
  moveSource,
  onStartMove,
  onTapTargetSlot,
  assignedFaculty,
  compactMode,
  slotFacultyOptions,
  facultyByName,
  settings
}: {
  shiftNumber: number;
  title: string;
  time: string;
  setTime: (v: string) => void;
  durationHours: number;
  setDurationHours: (v: number) => void;
  roomwiseHoursEnabled: boolean;
  setRoomwiseHoursEnabled: (enabled: boolean) => void;
  supervisor: string;
  setSupervisor: (v: string) => void;
  availableSupervisors: Faculty[];
  rooms: Room[];
  setRooms: (rooms: Room[]) => void;
  addRoom: () => void;
  removeRoom: (id: number) => void;
  updateRoom: (id: number, field: 'roomNo' | 'students' | 'invigilators' | 'dutyHours', value: string) => void;
  onDragStart: (e: React.DragEvent, item: DragItem) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDropOnSlot: (roomId: number, slotId: string) => void;
  onSelectSlotFaculty: (roomId: number, slotId: string, facultyName: string) => void;
  removeFromSlot: (roomId: number, slotId: string) => void;
  moveSource: { shift: 1 | 2; roomId: number; slotId: string; name: string } | null;
  onStartMove: (roomId: number, slotId: string, name: string) => void;
  onTapTargetSlot: (roomId: number, slotId: string) => void;
  assignedFaculty: Set<string>;
  compactMode: boolean;
  slotFacultyOptions: Faculty[];
  facultyByName: Map<string, Faculty>;
  settings: CollegeSettings;
}) {
  const totalSlots = rooms.reduce((sum, r) => sum + r.slots.length, 0);
  const filledSlots = rooms.reduce((sum, r) => sum + r.slots.filter(s => s.facultyName).length, 0);
  const selectedSupervisor = supervisor ? facultyByName.get(supervisor) : undefined;
  const supervisorShiftLabel = getFacultyShiftLabel(selectedSupervisor);
  const showSupervisorShift2Warning = shiftNumber === 2 && isMorningFaculty(selectedSupervisor);

  return (
    <div className="theme-card rounded-xl shadow-sm p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 sm:mb-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-600 mt-1">{shiftNumber === 1 ? settings.shifts.shift1.name : settings.shifts.shift2.name} examination shift</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-100 text-blue-700 rounded-lg text-sm font-medium">
          <UserCheck size={16} />
          {filledSlots}/{totalSlots} Slots
        </div>
      </div>

      <div className="space-y-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Time Slot</label>
            <input
              type="text"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Duty Duration (Hours)</label>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={durationHours}
              onChange={(e) => setDurationHours(normalizeShiftDurationHours(e.target.value))}
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
          <div>
            <div className="text-sm font-medium text-slate-700">Room-wise Duty Hours</div>
            <div className="text-xs text-slate-500">
              {roomwiseHoursEnabled
                ? 'Invigilator hours will be read from each room. Supervisor remains shift-level.'
                : 'Default mode: all duties in this shift use shift duration.'}
            </div>
          </div>
          <button
            onClick={() => setRoomwiseHoursEnabled(!roomwiseHoursEnabled)}
            className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
              roomwiseHoursEnabled
                ? 'bg-blue-100 text-blue-800 border-blue-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            {roomwiseHoursEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">Supervisor</label>
          <select
            value={supervisor}
            onChange={(e) => setSupervisor(e.target.value)}
            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
          >
            <option value="">Select Supervisor</option>
            {availableSupervisors.map(f => (
              <option key={f.id} value={f.name}>
                {f.name}{getFacultyShiftLabel(f) ? ` (${getFacultyShiftLabel(f)})` : ''}
              </option>
            ))}
          </select>
          {supervisor && supervisorShiftLabel && (
            <div className="mt-2 text-xs text-slate-600">
              Selected supervisor shift: <span className="font-semibold">{supervisorShiftLabel}</span>
            </div>
          )}
          {showSupervisorShift2Warning && (
            <div className="duty-warning mt-2 flex items-center gap-1.5 text-xs rounded-md px-2.5 py-1.5">
              <AlertCircle size={13} />
              Morning teacher selected for Shift 2 ({settings.shifts.shift2.name}).
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-900">Examination Rooms</h3>
        </div>

        {rooms.map((room) => {
          const roomAssignedFaculty = room.slots
            .map(slot => (slot.facultyName ? facultyByName.get(slot.facultyName) : undefined))
            .filter((f): f is Faculty => Boolean(f));
          const roomInfo = getRoomInfo(room.roomNo);
          const studentCount = parseInt(room.students || '0', 10) || 0;
          const overCapacity = Boolean(roomInfo && studentCount > roomInfo.capacity);
          const allRoomInvigilatorsMale =
            settings.rules.femalePerRoom &&
            room.slots.length > 0 &&
            roomAssignedFaculty.length === room.slots.length &&
            roomAssignedFaculty.every(f => f.gender === 'Male');
          return (
          <div key={room.id} className="room-card border-2 rounded-lg p-3 sm:p-4 transition-colors">
            <div className="flex items-start gap-2 sm:gap-3 mb-3 sm:mb-4">
              <div className={`flex-1 min-w-0 grid grid-cols-2 gap-2 sm:gap-3 ${roomwiseHoursEnabled ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                    <DoorOpen size={14} className="text-blue-500" />
                    Room No.
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., 02"
                    value={room.roomNo}
                    onChange={(e) => updateRoom(room.id, 'roomNo', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                    <Users size={14} className="text-green-500" />
                    Students
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., 24"
                    value={room.students}
                    onChange={(e) => updateRoom(room.id, 'students', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                    <UserCheck size={14} className="text-purple-500" />
                    Invigilators
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., 2"
                    value={room.invigilators}
                    onChange={(e) => updateRoom(room.id, 'invigilators', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm"
                  />
                </div>
                {roomwiseHoursEnabled && (
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                      <Clock size={14} className="text-emerald-500" />
                      <span className="sm:hidden">Hours</span><span className="hidden sm:inline">Room Duty Hours</span>
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={getRoomDutyHours(room, durationHours)}
                      onChange={(e) => updateRoom(room.id, 'dutyHours', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm"
                    />
                  </div>
                )}
              </div>
              <button
                onClick={() => removeRoom(room.id)}
                className="p-2 shrink-0 text-red-600 hover:bg-red-50 rounded-lg transition-colors mt-5"
                aria-label="Remove room"
              >
                <Trash2 size={18} />
              </button>
            </div>
            {roomInfo && (
              <div className={`mb-3 text-xs ${overCapacity ? 'duty-warning flex items-center gap-2 rounded-md px-3 py-2' : 'text-slate-500'}`}>
                {overCapacity && <AlertCircle size={13} />}
                {overCapacity
                  ? `${studentCount} students is above the usual maximum for Room ${roomInfo.roomNo} (${roomInfo.capacity}). Please double-check.`
                  : `Usual maximum: ${roomInfo.capacity} students${roomInfo.floor !== undefined ? ` · ${formatFloor(roomInfo.floor)}` : ''}`}
              </div>
            )}
            {allRoomInvigilatorsMale && (
              <div className="duty-warning mb-4 flex items-center gap-2 text-xs rounded-md px-3 py-2">
                <AlertCircle size={13} />
                All invigilators in this room are male. Please assign at least one female teacher.
              </div>
            )}

            {/* Invigilator Slots */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Invigilator Slots</div>
              {room.slots.map((slot, idx) => {
                const selectedFaculty = slot.facultyName ? facultyByName.get(slot.facultyName) : undefined;
                const slotShiftLabel = getFacultyShiftLabel(selectedFaculty);
                const showShift2Warning = settings.rules.morningOutOfShift2 && shiftNumber === 2 && isMorningFaculty(selectedFaculty);
                const slotAge = selectedFaculty?.birthYear ? new Date().getFullYear() - selectedFaculty.birthYear : undefined;
                const showFloorWarning = Boolean(settings.rules.seniorFloors.enabled && slotAge !== undefined && slotAge >= settings.rules.seniorFloors.seniorAge && roomInfo?.floor !== undefined && roomInfo.floor >= 2);
                const isMoveSource = Boolean(moveSource && moveSource.shift === shiftNumber && moveSource.roomId === room.id && moveSource.slotId === slot.id);
                const isMoveTarget = Boolean(moveSource && !isMoveSource);
                return (
                <div
                  key={slot.id}
                  onDragOver={onDragOver}
                  onDrop={() => onDropOnSlot(room.id, slot.id)}
                  className={`relative border-2 border-dashed rounded-lg p-2 sm:p-3 transition-all ${
                    slot.facultyName 
                      ? 'slot-assigned' 
                      : 'slot-empty'
                  } ${isMoveTarget ? 'ring-2 ring-amber-400' : ''} ${isMoveSource ? 'ring-2 ring-blue-400' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <div className="slot-number w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold">
                      {idx + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      {moveSource ? (
                        isMoveSource ? (
                          <button
                            type="button"
                            onClick={() => onTapTargetSlot(room.id, slot.id)}
                            className="w-full text-left text-sm font-medium px-2 py-1.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200"
                          >
                            {slot.facultyName} · moving (tap to cancel)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onTapTargetSlot(room.id, slot.id)}
                            className="w-full text-left text-sm font-medium px-2 py-1.5 rounded-md bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 truncate"
                          >
                            {slot.facultyName ? `Swap with ${slot.facultyName}` : `Move ${moveSource.name} here`}
                          </button>
                        )
                      ) : compactMode ? (
                        <select
                          value={slot.facultyName || ''}
                          onChange={(e) => onSelectSlotFaculty(room.id, slot.id, e.target.value)}
                          className="w-full min-w-0 px-2 py-2 border border-slate-300 rounded-md text-sm bg-white"
                        >
                          <option value="">Select Invigilator</option>
                          {slotFacultyOptions
                            .filter(f =>
                              // Hide anyone already used elsewhere in this shift (another
                              // slot/room or as supervisor); keep this slot's own pick.
                              f.name === slot.facultyName ||
                              (f.name !== supervisor && !rooms.some(r => r.slots.some(sl => !(r.id === room.id && sl.id === slot.id) && sl.facultyName === f.name)))
                            )
                            .map(f => (
                            <option key={`slot-option-${room.id}-${slot.id}-${f.id}`} value={f.name}>
                              {f.name}{getFacultyShiftLabel(f) ? ` (${getFacultyShiftLabel(f)})` : ''}
                            </option>
                          ))}
                        </select>
                      ) : slot.facultyName ? (
                        <div
                          draggable
                          onDragStart={(e) => onDragStart(e, {
                            type: 'faculty',
                            facultyName: slot.facultyName!,
                            sourceShift: shiftNumber,
                            sourceRoomId: room.id,
                            sourceSlotId: slot.id
                          })}
                          className="flex items-center gap-2 cursor-move min-w-0"
                          title="Drag to another slot to move; drop on a filled slot to swap"
                        >
                          <GripVertical size={14} className="text-blue-400 shrink-0" />
                          <span className="slot-name font-medium text-sm truncate">{slot.facultyName}</span>
                          {slotShiftLabel && (
                            <span className="text-[11px] font-semibold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">
                              {slotShiftLabel}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="slot-placeholder text-sm italic">Drag faculty here...</span>
                      )}
                    </div>
                    {slot.facultyName && !moveSource && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onStartMove(room.id, slot.id, slot.facultyName!);
                          }}
                          className="p-1.5 rounded text-blue-600 hover:bg-blue-50"
                          title="Move or swap with another slot"
                          aria-label="Move or swap"
                        >
                          <ArrowLeftRight size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromSlot(room.id, slot.id);
                          }}
                          className="slot-remove-btn p-1.5 rounded transition-colors"
                          aria-label="Remove"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                  {slot.facultyName && showFloorWarning && (
                    <div className="duty-warning mt-2 flex items-center gap-1.5 text-[11px] rounded-md px-2 py-1">
                      <AlertCircle size={12} />
                      Senior teacher on {formatFloor(roomInfo?.floor)} — a ground/first-floor room may be better.
                    </div>
                  )}
                  {slot.facultyName && showShift2Warning && (
                    <div className="duty-warning mt-2 flex items-center gap-1.5 text-[11px] rounded-md px-2 py-1">
                      <AlertCircle size={12} />
                      Morning teacher selected for Shift 2 ({settings.shifts.shift2.name}).
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>
          );
        })}

        <div className="pt-2 flex justify-end">
          <button
            onClick={addRoom}
            className="add-room-btn w-full sm:w-auto flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            <Plus size={16} />
            Add Room
          </button>
        </div>
      </div>
    </div>
  );
}
