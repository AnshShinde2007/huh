import Image from "next/image";
import Link from "next/link";
import catSticker from "../../logo.png";
import styles from "./page.module.css";

export default function LandingPage() {
  return (
    <div className={styles.page}>
      <header className="site-header">
        <Link href="/" className="logo">Huh?</Link>
        <nav className={styles.nav} aria-label="Main">
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <a href="#how-to-use">How to use</a>
        </nav>
        {/* The dashboard shows the sign-in form to anyone who isn't signed in */}
        <Link href="/dashboard" className="btn btn-outline btn-sm">Login</Link>
      </header>

      <main className={styles.main}>
        <div className={styles.intro}>
          <Image className={styles.cat} src={catSticker} alt="A confused cat above the word HUH" sizes="340px" priority />
          <p>How many times, while researching or surfing the web, have you seen a word and thought</p>
          <h1>Huh? Ye kya hai</h1>
          <p>For those words and concepts</p>
          <p>I made Huh? Ironic, right?</p>
          <p>Select <mark>the word</mark></p>
          <p>Huh?</p>
          <p>Get the word&apos;s explanation</p>
          <p>It works on concepts, words, places, and many other things like that.</p>
        </div>

        <section id="features" className={styles.section}>
          <h2>Features</h2>
          <dl className={styles.features}>
            <dt>Words and concepts</dt>
            <dd>A short explanation that fits the sentence you found it in. Single words come with a pronunciation you can listen to.</dd>
            <dt>People</dt>
            <dd>Who they are, with a photo and a wiki link.</dd>
            <dt>Companies</dt>
            <dd>What they do, plus the share price and last month&apos;s graph if they&apos;re listed.</dd>
            <dt>Places</dt>
            <dd>What it is, and a button that opens it in Google Maps.</dd>
            <dt>PDFs</dt>
            <dd>Right-click the selected text and choose &ldquo;Explain with Huh?&rdquo;.</dd>
          </dl>
        </section>

        <section id="pricing" className={styles.section}>
          <h2>Pricing</h2>
          <p>You get 250 free credits when you sign up. One new explanation uses one credit.</p>
          <p>Or use your own API key from Claude, ChatGPT, Gemini, Groq and others. That uses no credits; you pay your provider directly.</p>
        </section>

        <section id="how-to-use" className={styles.section}>
          <h2>How to use</h2>
          <ol className={styles.steps}>
            <li>Add the Huh? extension to Chrome or Firefox.</li>
            <li><Link href="/dashboard">Log in</Link> and copy your token.</li>
            <li>Paste the token into the extension.</li>
            <li>Select a word on any page and press the button that appears, or Alt+click the word.</li>
          </ol>
        </section>
      </main>
    </div>
  );
}
