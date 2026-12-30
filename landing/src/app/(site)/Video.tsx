import { existsSync } from "node:fs";
import { join } from "node:path";
import styles from "./page.module.css";

// Shows public/videos/<name>.mp4, or a placeholder until that file is added.
// Checked when the site is built.
export function Video({ name, title }: { name: string; title: string }) {
  if (!existsSync(join(process.cwd(), "public", "videos", `${name}.mp4`))) {
    return <div className={styles.video}>Video coming soon</div>;
  }
  return <video className={styles.video} src={`/videos/${name}.mp4`} aria-label={title} controls playsInline preload="metadata" />;
}
