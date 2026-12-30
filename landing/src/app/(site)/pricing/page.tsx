import type { Metadata } from "next";
import Link from "next/link";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "Pricing — Huh?",
  description: "250 free credits when you sign up, or use your own API key.",
};

export default function PricingPage() {
  return (
    <section className={styles.section}>
      <p>There are two ways to use Huh?, and you can switch between them in the extension.</p>

      <h2>Free credits</h2>
      <p>You get 250 free credits when you sign up. One new explanation uses one credit.</p>
      <ul className={styles.steps}>
        <li>No API key needed.</li>
        <li>Repeat lookups that are still saved in your browser are free.</li>
        <li>If an explanation fails, you get the credit back.</li>
        <li>Photos, pronunciation, prices and graphs cost nothing extra.</li>
      </ul>

      <h2>Your own API key</h2>
      <p>Use a key from Claude, ChatGPT, Gemini, Grok, Groq, DeepSeek or OpenRouter. That uses no credits; you pay your provider directly.</p>
      <ul className={styles.steps}>
        <li>No limit from Huh?, only your provider&apos;s.</li>
        <li>Works without a Huh? account.</li>
        <li>Your key stays in your browser and is only sent to the provider you chose.</li>
      </ul>

      <h2>Questions</h2>
      <dl className={styles.features}>
        <dt>What happens when my credits run out?</dt>
        <dd>New lookups stop until you switch to your own API key. You can&apos;t buy more credits yet.</dd>
        <dt>Do credits expire?</dt>
        <dd>No.</dd>
        <dt>Where can I see how many are left?</dt>
        <dd>In the extension, or on your <Link href="/dashboard">dashboard</Link>.</dd>
      </dl>
    </section>
  );
}
