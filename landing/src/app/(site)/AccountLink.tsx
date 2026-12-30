"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getSignedInHint } from "@/lib/signedInHint";

// Fires when another tab signs in or out
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

// The dashboard shows the sign-in form to anyone who isn't signed in
export function AccountLink() {
  const signedIn = useSyncExternalStore(subscribe, getSignedInHint, () => false);
  return (
    <Link href="/dashboard" className="btn btn-outline btn-sm">
      {signedIn ? "Dashboard" : "Login"}
    </Link>
  );
}
