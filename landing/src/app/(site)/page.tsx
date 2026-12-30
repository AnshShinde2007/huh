import Image from "next/image";
import Link from "next/link";
import catSticker from "../../../logo.png";
import styles from "./page.module.css";

export default function LandingPage() {
  return (
    <>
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

      <section className={styles.more}>
        <h2>Same word, different page</h2>
        <p>Huh? looks at the sentence around the word. Take &ldquo;Python&rdquo;:</p>
        <dl className={styles.features}>
          <dt>&ldquo;Install Python before you run the script.&rdquo;</dt>
          <dd>A programming language.</dd>
          <dt>&ldquo;The python swallowed the deer whole.&rdquo;</dt>
          <dd>A large snake that squeezes its prey.</dd>
        </dl>

        <h2>More than a dictionary</h2>
        <p>People come with a photo, companies with their share price, and places with a map link. <Link href="/features">See all the features</Link>.</p>

        <h2>Try it</h2>
        <p>You get 250 free credits when you sign up, or you can <Link href="/pricing">use your own API key</Link>.</p>
        <Link href="/how-it-works" className={`btn btn-outline ${styles.cta}`}>How to get started</Link>
      </section>
    </>
  );
}
