// Default rooms (Victoria Institution). Each college replaces these in Settings.
// capacity = highest number of students seated in saved rosters (Mar–Oct 2026) or in
// the office's seat allotment of 18.12.2026, whichever is larger;
// used only for a soft warning. Floors as given by the department (Dec 2026).

export interface RoomInfo {
  roomNo: string;
  capacity: number;
  /** 0 = ground floor. */
  floor?: number;
}

export const DEFAULT_ROOMS: RoomInfo[] = [
  { roomNo: '2', capacity: 25, floor: 2 },
  { roomNo: '3', capacity: 25, floor: 2 },
  { roomNo: '5', capacity: 21, floor: 2 },
  { roomNo: '6', capacity: 44, floor: 1 },
  { roomNo: '7', capacity: 26, floor: 1 },
  { roomNo: '10', capacity: 80, floor: 0 },
  { roomNo: '11', capacity: 50, floor: 0 },
  { roomNo: '16', capacity: 18, floor: 1 },
  { roomNo: '17', capacity: 47, floor: 1 },
  { roomNo: '18', capacity: 37, floor: 1 },
  { roomNo: '19', capacity: 54, floor: 1 },
  { roomNo: '22', capacity: 103, floor: 2 },
  { roomNo: '23', capacity: 40, floor: 2 },
  { roomNo: '24', capacity: 37, floor: 2 },
  { roomNo: '25', capacity: 43, floor: 2 },
  { roomNo: '26', capacity: 42, floor: 2 },
  { roomNo: '27', capacity: 22, floor: 1 },
  { roomNo: '28', capacity: 35, floor: 1 },
  { roomNo: '27+28', capacity: 58, floor: 1 },
  { roomNo: '30', capacity: 30, floor: 1 },
  { roomNo: '31', capacity: 46, floor: 1 },
  { roomNo: '32', capacity: 30, floor: 2 },
  { roomNo: '34', capacity: 45, floor: 3 }
];

/** "07" -> "7", "28 + 27" -> "27+28", "27&28" -> "27+28". */
export const normalizeRoomNo = (value: string): string => {
  const parts = (value || '')
    .toUpperCase()
    .split(/[+&,/]|\bAND\b/)
    .map(p => p.replace(/\s+/g, '').replace(/^0+(?=\d)/, ''))
    .filter(Boolean);
  const sorted = [...parts].sort((a, b) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.localeCompare(b);
  });
  return sorted.join('+');
};

// The college's current room list (from Settings). Defaults until settings load.
let ROOM_MAP = new Map(DEFAULT_ROOMS.map(r => [normalizeRoomNo(r.roomNo), r]));

export const setActiveRooms = (rooms: RoomInfo[]) => {
  ROOM_MAP = new Map(rooms.map(r => [normalizeRoomNo(r.roomNo), r]));
};

export const getRoomInfo = (roomNo: string): RoomInfo | undefined => {
  const key = normalizeRoomNo(roomNo);
  if (!key) return undefined;
  const known = ROOM_MAP.get(key);
  if (known) return known;
  // Combined rooms not listed together (e.g. 16+17): add up the parts' capacities.
  const parts = key.split('+');
  if (parts.length > 1 && parts.every(p => ROOM_MAP.has(p))) {
    return { roomNo: key, capacity: parts.reduce((s, p) => s + (ROOM_MAP.get(p)?.capacity || 0), 0) };
  }
  return undefined;
};

export const formatFloor = (floor?: number): string =>
  floor === undefined ? '' : floor === 0 ? 'Ground floor' : `Floor ${floor}`;
