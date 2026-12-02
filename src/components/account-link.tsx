"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

type SessionState = { enabled: boolean; signedIn?: boolean };

// Desktop and mobile navigation share one request per page load.
let pending: Promise<SessionState | null> | null = null;
function sessionState() {
  pending ??= fetch("/api/account/session", { cache: "no-store" })
    .then((response) => (response.ok ? (response.json() as Promise<SessionState>) : null))
    .catch(() => null)
    .finally(() => setTimeout(() => (pending = null), 0));
  return pending;
}

// Shows Sign in or Account only when authentication is enabled. Public pages
// stay static; the session lookup happens in the browser after load and again
// after each navigation, because the header persists across client navigations.
export function AccountLink({ className, onNavigate }: { className: string; onNavigate?: () => void }) {
  const [state, setState] = useState<SessionState | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    let active = true;
    sessionState().then((value) => active && setState(value));
    return () => {
      active = false;
    };
  }, [pathname]);

  if (!state?.enabled) return null;
  return (
    <li>
      <Link href={state.signedIn ? "/account" : "/login"} onClick={onNavigate} className={className}>
        {state.signedIn ? "Account" : "Sign in"}
      </Link>
    </li>
  );
}
