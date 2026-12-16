// Roles and what each may do. Change the table below to adjust permissions.

export type Role = 'admin' | 'exam-incharge' | 'committee' | 'teacher';

export const ROLES: Role[] = ['admin', 'exam-incharge', 'committee', 'teacher'];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  'exam-incharge': 'Exam in-charge',
  committee: 'Exam Committee Member',
  teacher: 'Teacher'
};

export type Permission =
  | 'viewAll'          // see all duty charts, dashboard, directory, remuneration
  | 'editRoster'       // create/edit/save duty charts, Smart Fill, mark leave
  | 'deleteRoster'     // delete saved charts, reset a date
  | 'dontPairs'        // see the Don't-pair list (warnings, Smart Fill)
  | 'manageDontPairs'  // add/remove Don't pairs
  | 'manageFaculty'    // add/edit/retire faculty, exemptions, birth years, emails
  | 'manageSettings'   // college settings, rooms, rules, rates
  | 'manageUsers'      // add/remove users and roles
  | 'backups'          // download/restore/reset all data
  | 'ownDuties';       // see own duties and remuneration

export const PERMISSIONS: Record<Role, Permission[]> = {
  admin: ['viewAll', 'editRoster', 'deleteRoster', 'dontPairs', 'manageDontPairs', 'manageFaculty', 'manageSettings', 'manageUsers', 'backups', 'ownDuties'],
  'exam-incharge': ['viewAll', 'editRoster', 'deleteRoster', 'dontPairs', 'ownDuties'],
  committee: ['viewAll', 'dontPairs', 'ownDuties'],
  teacher: ['ownDuties']
};

export const can = (role: Role | null | undefined, permission: Permission) =>
  Boolean(role && PERMISSIONS[role]?.includes(permission));

export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && (ROLES as string[]).includes(value);

export interface AppUser {
  email: string;
  role: Exclude<Role, 'teacher'>; // teachers are recognised from the email on their faculty record
  name?: string;
}

export const normalizeEmail = (value: unknown) =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';

export const normalizeUsers = (raw: unknown): AppUser[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: AppUser[] = [];
  raw.forEach((u: any) => {
    const email = normalizeEmail(u?.email);
    if (!email || !email.includes('@') || seen.has(email)) return;
    if (!isRole(u?.role) || u.role === 'teacher') return;
    seen.add(email);
    out.push({ email, role: u.role, name: typeof u?.name === 'string' ? u.name.trim().slice(0, 100) : undefined });
  });
  return out;
};
