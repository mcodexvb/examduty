"use client";

import { useEffect } from 'react';

// Static site: redirect in the browser.
export default function AboutRedirectPage() {
  useEffect(() => {
    window.location.replace('/?tab=about');
  }, []);
  return null;
}
