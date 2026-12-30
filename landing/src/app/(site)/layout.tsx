import { SiteHeader } from "./SiteHeader";
import styles from "./page.module.css";

// Shared by the public pages. The dashboard has its own header.
export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>{children}</main>
    </div>
  );
}
