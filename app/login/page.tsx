"use client";

import React, { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    google?: any;
  }
}

type AuthConfig = {
  googleClientId: string;
  passwordLoginEnabled: boolean;
  collegeName: string;
  shortName: string;
};

export default function LoginPage() {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const buttonRef = useRef<HTMLDivElement>(null);

  const goNext = (role?: string) => {
    const from = new URLSearchParams(window.location.search).get('from') || '/';
    window.location.href = role === 'teacher' ? '/my-duties' : from;
  };

  useEffect(() => {
    fetch('/api/auth/config', { cache: 'no-store' })
      .then(r => r.json())
      .then(setConfig)
      .catch(() => setError('Could not reach the server.'));
  }, []);

  // Load Google's sign-in script and draw its button.
  useEffect(() => {
    if (!config?.googleClientId) return;
    const onCredential = async (resp: { credential?: string }) => {
      if (!resp?.credential) return;
      setError('');
      setLoading(true);
      try {
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: resp.credential })
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(body.error || 'Sign-in failed.');
          return;
        }
        goNext(body.role);
      } finally {
        setLoading(false);
      }
    };
    const render = () => {
      if (!window.google?.accounts?.id || !buttonRef.current) return;
      window.google.accounts.id.initialize({ client_id: config.googleClientId, callback: onCredential, ux_mode: 'popup' });
      window.google.accounts.id.renderButton(buttonRef.current, { theme: 'outline', size: 'large', text: 'signin_with', width: 300 });
    };
    if (window.google?.accounts?.id) {
      render();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = render;
    script.onerror = () => setError('Could not load Google sign-in. Check your internet connection.');
    document.head.appendChild(script);
  }, [config?.googleClientId]);

  const passwordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || 'Invalid password.');
        return;
      }
      goNext('admin');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen login-bg flex items-center justify-center p-5">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-7 sm:p-9 border border-white/60">
        <div className="flex flex-col items-center text-center mb-7">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={64} height={64} className="h-16 w-16 mb-4 drop-shadow-lg" />
          <h1 className="text-2xl font-bold text-slate-900">Exam Duty Roster</h1>
          <p className="text-sm text-slate-600 mt-1">{config?.collegeName || ' '}</p>
        </div>

        {config && !config.googleClientId && (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 p-3 rounded-lg mb-4">
            Google sign-in is not set up yet (GOOGLE_CLIENT_ID is missing). See SETUP.md.
          </div>
        )}

        {config?.googleClientId && (
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-slate-700 self-start">Sign in with the Google account your college registered.</p>
            <div ref={buttonRef} className="min-h-[44px]" />
            {loading && <p className="text-sm text-slate-500">Signing in…</p>}
          </div>
        )}

        {error && <div className="mt-4 text-sm text-red-700 bg-red-50 p-3 rounded-lg">{error}</div>}

        {config?.passwordLoginEnabled && (
          <div className="mt-6 pt-4 border-t border-slate-200">
            {!showPassword ? (
              <button type="button" onClick={() => setShowPassword(true)} className="text-xs text-slate-500 hover:text-slate-700 underline">
                Admin password sign-in (setup / emergency)
              </button>
            ) : (
              <form onSubmit={passwordSignIn} className="space-y-3">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  placeholder="Admin password"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={loading || !password}
                  className="w-full px-4 py-3 bg-slate-800 text-white rounded-lg font-medium hover:bg-slate-900 disabled:bg-slate-300"
                >
                  {loading ? 'Signing in…' : 'Sign in as Admin'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
