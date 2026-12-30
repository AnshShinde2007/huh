"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountLink } from "./AccountLink";
import styles from "./page.module.css";

const PAGES = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/how-it-works", label: "How it works" },
];

// The home page gets the full menu, the others a way back and their title
export function SiteHeader() {
  const pathname = usePathname();
  const page = PAGES.find(({ href }) => href === pathname);

  if (page) {
    return (
      <header className={`site-header ${styles.pageHeader}`}>
        <Link href="/" className={styles.back} aria-label="Back to home">
          <svg width="40" height="20" viewBox="0 0 40 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M38 10H2M12 2 2 10l10 8" />
          </svg>
        </Link>
        <h1>{page.label}</h1>
      </header>
    );
  }

  return (
    <header className="site-header">
      <Link href="/" className="logo">Huh?</Link>
      <nav className={styles.nav} aria-label="Main">
        {PAGES.map(({ href, label }) => (
          <Link key={href} href={href}>{label}</Link>
        ))}
      </nav>
      <AccountLink />
    </header>
  );
}
