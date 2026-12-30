import type { Metadata } from "next";
import Link from "next/link";
import { Video } from "../Video";
import styles from "../page.module.css";

const FIREFOX_URL = "https://addons.mozilla.org/firefox/addon/huh/";
// GitHub redirects this to the file in the newest release, so it never needs updating
const CHROME_ZIP_URL = "https://github.com/AnshShinde2007/huh/releases/latest/download/huh-chrome.zip";

export const metadata: Metadata = {
  title: "How it works — Huh?",
  description: "Add Huh? to Firefox, Chrome or another Chromium browser and explain your first word.",
};

export default function HowItWorksPage() {
  return (
    <section className={styles.section}>
      <h2 className={styles.center}>Download the latest release</h2>
      <div className={styles.downloads}>
        <div>
          <h3>Firefox</h3>
          <a className="btn btn-outline" href={FIREFOX_URL} target="_blank" rel="noopener noreferrer">Add to Firefox</a>
        </div>
        <div>
          <h3>Chromium browsers</h3>
          <a className="btn btn-outline" href={CHROME_ZIP_URL}>Download the zip</a>
        </div>
      </div>

      <h2>Why download the zip?</h2>
      <p>This extension is still in development. Also, I couldn&apos;t get an international credit card to buy a Google developer account. That&apos;s why.</p>

      <h2>How to use it in Chrome then?</h2>
      <Video name="install-chrome" title="Installing Huh? in Chrome from the zip" />
      <ol className={styles.steps}>
        <li>Download the zip and unzip it.</li>
        <li>Open <code>chrome://extensions</code> and turn on Developer mode.</li>
        <li>Press &ldquo;Load unpacked&rdquo; and pick the <code>huh-chrome</code> folder.</li>
        <li>Keep that folder. Chrome runs the extension from it.</li>
      </ol>
      <p>It&apos;s the same in Edge, Brave and other Chromium browsers. The zip doesn&apos;t update itself, so come back here for new versions.</p>

      <h2>Connect your account</h2>
      <ol className={styles.steps}>
        <li><Link href="/dashboard">Log in</Link> and copy your token.</li>
        <li>Open the extension, paste the token and press Connect.</li>
        <li>Refresh any tabs that were already open.</li>
      </ol>

      <h2>Look something up</h2>
      <dl className={styles.features}>
        <dt>Select it</dt>
        <dd>Select a word or phrase and press the &ldquo;huh?&rdquo; button that appears.</dd>
        <dt>Alt+click it</dt>
        <dd>Hold Alt and click a word to skip the button. It also helps with text that&apos;s hard to select.</dd>
        <dt>Right-click it</dt>
        <dd>Select the text, right-click and choose &ldquo;Explain with Huh?&rdquo;. Use this for PDFs and text boxes.</dd>
      </dl>

      <h2>Use your own API key</h2>
      <ol className={styles.steps}>
        <li>Open the extension and go to the BYOK tab. It stands for &ldquo;bring your own key&rdquo;.</li>
        <li>Pick your provider, paste the key and press Save.</li>
        <li>If your account is connected, untick &ldquo;Use Huh? Groq credits&rdquo; on the Dashboard tab.</li>
      </ol>

      <h2>If something doesn&apos;t work</h2>
      <dl className={styles.features}>
        <dt>No button appears</dt>
        <dd>Refresh the page. Extensions can&apos;t run on some pages, such as browser settings and extension stores. If it&apos;s missing everywhere, check that the button is turned on in the extension.</dd>
        <dt>The meaning is wrong</dt>
        <dd>Select a few more words so Huh? has a better idea of what you mean.</dd>
        <dt>It says your token is invalid</dt>
        <dd>Making a new token turns off the old one. Copy the current token from your <Link href="/dashboard">dashboard</Link> and connect again.</dd>
        <dt>There&apos;s no graph</dt>
        <dd>Private companies don&apos;t have one, and a few funds and bonds aren&apos;t on Yahoo Finance.</dd>
      </dl>
    </section>
  );
}
