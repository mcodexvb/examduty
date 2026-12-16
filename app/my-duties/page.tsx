"use client";

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { formatFloor } from '@/lib/rooms';

type Line = {
  date: string;
  shift: 1 | 2;
  shiftName: string;
  time: string;
  role: 'supervisor' | 'invigilator';
  roomNo?: string;
  floor?: number;
  hours: number;
  amount: number;
};
type Resp = {
  linked: boolean;
  email?: string;
  college: { name: string; shortName: string };
  currency?: string;
  ratesSet?: boolean;
  faculty?: { name: string; department: string; designation: string };
  duties?: Line[];
};

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

export default function MyDutiesPage() {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState('');
  const [session, setSession] = useState<{ email: string; role: string; roleLabel: string } | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    fetch('/api/session', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(setSession).catch(() => null);
    fetch('/api/my-duties', { cache: 'no-store' })
      .then(async r => {
        if (r.status === 401) { window.location.href = '/login'; return null; }
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not load your duties.');
        return r.json();
      })
      .then(d => {
        if (!d) return;
        setData(d);
        try {
          if (!sessionStorage.getItem('vic_visit_logged')) {
            sessionStorage.setItem('vic_visit_logged', '1');
            void fetch('/api/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'visit', detail: { page: 'my duties' } }) });
          }
        } catch {
          // private mode
        }
      })
      .catch(e => setError(String(e.message || e)));
  }, []);

  const { upcoming, past, totals } = useMemo(() => {
    const lines = data?.duties || [];
    return {
      upcoming: lines.filter(l => l.date >= today),
      past: lines.filter(l => l.date < today).reverse(),
      totals: lines.reduce((a, l) => ({ n: a.n + 1, h: a.h + l.hours, amt: a.amt + l.amount }), { n: 0, h: 0, amt: 0 })
    };
  }, [data, today]);

  const logout = async () => {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login';
  };

  const DutyCard = ({ l }: { l: Line }) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="font-semibold text-slate-900">{fmtDate(l.date)}</div>
        <div className="text-sm text-slate-600">{l.shiftName}{l.time ? ` · ${l.time}` : ''}</div>
        <div className="text-sm text-slate-800 mt-1">
          {l.role === 'supervisor' ? 'Supervisor' : `Invigilator · Room ${l.roomNo}`}
          {l.floor !== undefined ? ` · ${formatFloor(l.floor)}` : ''}
        </div>
      </div>
      <div className="text-right text-sm text-slate-600 shrink-0">
        {l.hours} h{data?.ratesSet ? <div className="font-medium text-slate-800">{data.currency}{l.amount.toFixed(2)}</div> : null}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.svg" alt="" width={36} height={36} className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-900 truncate">My exam duties</h1>
            <p className="text-xs text-slate-500 truncate">{data?.college.name || ''}{session?.email ? ` · ${session.email}` : ''}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {session && session.role !== 'teacher' && (
              <Link href="/" className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700">Full roster</Link>
            )}
            <button onClick={logout} className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700">Log out</button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {error && <div className="text-sm text-red-700 bg-red-50 p-3 rounded-lg">{error}</div>}
        {!data && !error && <p className="text-sm text-slate-500">Loading…</p>}

        {data && !data.linked && (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 p-4 rounded-lg">
            Your account ({data.email}) isn&apos;t linked to a faculty record yet. Ask the admin to add this email to your record.
          </div>
        )}

        {data?.linked && (
          <>
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-lg font-semibold text-slate-900">{data.faculty?.name}</div>
              <div className="text-sm text-slate-600">{data.faculty?.designation} · {data.faculty?.department}</div>
              <div className="mt-3 grid grid-cols-3 gap-3 text-center">
                <div><div className="text-2xl font-bold text-slate-900">{totals.n}</div><div className="text-xs text-slate-500">Duties</div></div>
                <div><div className="text-2xl font-bold text-slate-900">{totals.h.toFixed(1)}</div><div className="text-xs text-slate-500">Hours</div></div>
                <div>
                  <div className="text-2xl font-bold text-slate-900">{data.ratesSet ? `${data.currency}${totals.amt.toFixed(0)}` : '—'}</div>
                  <div className="text-xs text-slate-500">Remuneration</div>
                </div>
              </div>
            </div>

            <section>
              <h2 className="text-sm font-semibold text-slate-700 mb-2">Upcoming ({upcoming.length})</h2>
              {upcoming.length === 0 ? <p className="text-sm text-slate-500">No upcoming duties.</p> : (
                <div className="space-y-2">{upcoming.map((l, i) => <DutyCard key={`u-${i}`} l={l} />)}</div>
              )}
            </section>

            <section>
              <h2 className="text-sm font-semibold text-slate-700 mb-2">Past ({past.length})</h2>
              {past.length === 0 ? <p className="text-sm text-slate-500">No past duties.</p> : (
                <div className="space-y-2">{past.map((l, i) => <DutyCard key={`p-${i}`} l={l} />)}</div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
