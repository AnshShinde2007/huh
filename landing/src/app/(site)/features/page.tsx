import type { Metadata } from "next";
import Link from "next/link";
import { Video } from "../Video";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "Features — Huh?",
  description: "What Huh? can explain: words, people, companies, markets, places and PDFs.",
};

export default function FeaturesPage() {
  return (
    <section className={styles.section}>
      <Video name="features" title="Huh? explaining words on a web page" />

      <p>Huh? reads the text around the word, so you get the meaning that fits the page you&apos;re on.</p>

      <h2>What you can look up</h2>
      <dl className={styles.features}>
        <dt>Words and concepts</dt>
        <dd>A short explanation that fits the sentence you found it in. Single words come with a pronunciation you can listen to.</dd>
        <dt>People</dt>
        <dd>Who they are, with a photo and a wiki link.</dd>
        <dt>Companies</dt>
        <dd>What they do, plus the share price and last month&apos;s graph if they&apos;re listed.</dd>
        <dt>Markets</dt>
        <dd>The price and last month&apos;s graph for funds, indexes, commodities, crypto, currencies and more. Look up a general term like &ldquo;ETFs&rdquo; and you get a well-known example.</dd>
        <dt>Places</dt>
        <dd>What it is, and a button that opens it in Google Maps.</dd>
        <dt>PDFs</dt>
        <dd>Right-click the selected text and choose &ldquo;Explain with Huh?&rdquo;.</dd>
      </dl>

      <h2>Made to stay out of your way</h2>
      <dl className={styles.features}>
        <dt>No new tab</dt>
        <dd>The answer opens in a small card next to the word. Drag it if it covers something, and click anywhere else to close it.</dd>
        <dt>Short answers</dt>
        <dd>One to three sentences, so you can get back to reading.</dd>
        <dt>Instant repeats</dt>
        <dd>Recent lookups are kept in your browser. Look up the same word in a similar sentence and the answer appears right away.</dd>
        <dt>Your choice of controls</dt>
        <dd>Turn the &ldquo;huh?&rdquo; button or Alt+click on or off, and pick which corner the card opens in.</dd>
        <dt>Search history</dt>
        <dd>Connect your account and your lookups are saved to your <Link href="/dashboard">dashboard</Link>. Clear them whenever you like.</dd>
      </dl>

      <h2>What gets sent</h2>
      <p>Nothing is sent until you ask for an explanation. Then Huh? sends the text you selected and up to about 500 characters around it to the AI. It doesn&apos;t send the rest of the page.</p>
      <p>For photos, links and prices, it also looks up the name on Wikipedia or Yahoo Finance.</p>
      <p>If your account is connected, the selected text, the text around it and the explanation are saved in your history.</p>
    </section>
  );
}
