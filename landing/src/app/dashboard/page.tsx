'use client';

import Link from "next/link";
import { useState, useEffect } from "react";
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from "firebase/firestore";
import { auth, db, googleProvider, githubProvider } from "@/lib/firebase";
import { setSignedInHint } from "@/lib/signedInHint";

interface HistoryItem {
  id: string;
  selection: string;
  title: string;
  type: string;
  subtitle?: string;
  description: string;
  source?: string;
  createdAt?: { toDate?: () => Date };
}

function generateLinkToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `huh_${hex}`;
}

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  // False until Firebase has checked for an existing session
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState({ msg: "", isError: false });
  const [loading, setLoading] = useState(false);

  const [linkToken, setLinkToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const showStatus = (msg: string, isError = false) => {
    setStatus({ msg, isError });
  };

  useEffect(() => {
    let unsubUser: (() => void) | undefined;
    let unsubHistory: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      setSignedInHint(Boolean(u));
      unsubUser?.();
      unsubHistory?.();

      if (!u) {
        setLinkToken("");
        setCredits(null);
        setHistory([]);
        return;
      }

      try {
        const userRef = doc(db, "users", u.uid);
        const snap = await getDoc(userRef);

        if (!snap.exists() || !snap.data().linkToken) {
          const newToken = generateLinkToken();
          const initialCredits =
            snap.exists() && typeof snap.data().credits === "number"
              ? snap.data().credits
              : 250;

          await setDoc(
            userRef,
            {
              email: u.email || null,
              credits: initialCredits,
              linkToken: newToken,
              updatedAt: serverTimestamp(),
              ...(snap.exists() ? {} : { createdAt: serverTimestamp() }),
            },
            { merge: true }
          );

          await setDoc(doc(db, "linkTokens", newToken), {
            uid: u.uid,
            createdAt: serverTimestamp(),
          });
        }

        unsubUser = onSnapshot(userRef, (docSnap) => {
          const data = docSnap.data();
          if (data) {
            setLinkToken(data.linkToken || "");
            setCredits(typeof data.credits === "number" ? data.credits : 0);
          }
        });

        const historyQuery = query(
          collection(db, "users", u.uid, "history"),
          orderBy("createdAt", "desc"),
          limit(50)
        );
        unsubHistory = onSnapshot(historyQuery, (querySnap) => {
          const items: HistoryItem[] = querySnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<HistoryItem, "id">),
          }));
          setHistory(items);
        });
      } catch (err: unknown) {
        const e = err as { message?: string };
        console.error(err);
        showStatus("Error loading account: " + (e.message || "Unknown error"), true);
      }
    });

    return () => {
      unsubAuth();
      unsubUser?.();
      unsubHistory?.();
    };
  }, []);

  const handleCopyToken = async () => {
    if (!linkToken) return;
    try {
      await navigator.clipboard.writeText(linkToken);
      showStatus("Token copied! Paste it into the huh? extension popup.", false);
    } catch {
      showStatus("Could not copy automatically. Reveal and copy the token manually.", true);
    }
  };

  const handleRegenerateToken = async () => {
    if (!user) return;
    try {
      setLoading(true);
      const oldToken = linkToken;
      const nextToken = generateLinkToken();
      await setDoc(doc(db, "linkTokens", nextToken), {
        uid: user.uid,
        createdAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, "users", user.uid),
        {
          linkToken: nextToken,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      if (oldToken) {
        await deleteDoc(doc(db, "linkTokens", oldToken)).catch(() => {});
      }
      showStatus("Generated a new token. Paste the new token into your extension.", false);
    } catch (err: unknown) {
      const e = err as { message?: string };
      showStatus("Failed to regenerate token: " + (e.message || "Unknown error"), true);
    } finally {
      setLoading(false);
    }
  };

  const handleClearHistory = async () => {
    if (!user || history.length === 0) return;
    try {
      setLoading(true);
      const snap = await getDocs(collection(db, "users", user.uid, "history"));
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      showStatus("Search history cleared.", false);
    } catch (err: unknown) {
      const e = err as { message?: string };
      showStatus("Failed to clear history: " + (e.message || "Unknown error"), true);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    try {
      setLoading(true);
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const e = err as { message?: string };
      showStatus(e.message || "Google sign-in failed", true);
    } finally {
      setLoading(false);
    }
  };

  const handleGithub = async () => {
    try {
      setLoading(true);
      await signInWithPopup(auth, githubProvider);
    } catch (err: unknown) {
      const e = err as { message?: string };
      showStatus(e.message || "GitHub sign-in failed", true);
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async () => {
    if (!email || !password) {
      showStatus("Please enter email and password", true);
      return;
    }
    try {
      setLoading(true);
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err: unknown) {
      const e = err as { code?: string; message?: string };
      if (e.code === "auth/user-not-found" || e.code === "auth/invalid-credential") {
        try {
          await createUserWithEmailAndPassword(auth, email, password);
        } catch (createErr: unknown) {
          const ce = createErr as { message?: string };
          showStatus(ce.message || "Registration failed", true);
        }
      } else {
        showStatus(e.message || "Sign-in failed", true);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-container">
      <header className="site-header">
        <Link href="/" className="logo">Huh?</Link>
        {user && (
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              signOut(auth);
              setStatus({ msg: "", isError: false });
            }}
          >
            Sign Out
          </button>
        )}
      </header>

      <main>
        {authReady && <h1>{user ? "Dashboard" : "Login"}</h1>}
        {authReady && !user && (
          <p className="subtitle">
            Sign in to get your extension token, use your free credits, and keep all your searches in one place.
          </p>
        )}

        <div className={`auth-container ${user ? "auth-container--wide" : ""}`}>
          {status.msg && (
            <div className={`status-message ${status.isError ? "status-error" : "status-success"}`}>
              {status.msg}
            </div>
          )}

          {!authReady ? (
            <p className="auth-loading" role="status">Loading your account…</p>
          ) : !user ? (
            <div className="auth-view">
              <button className="btn btn-outline" onClick={handleGoogle} disabled={loading}>
                Continue with Google
              </button>
              <button className="btn btn-outline" onClick={handleGithub} disabled={loading}>
                Continue with GitHub
              </button>

              <div className="divider">or</div>

              <div className="input-group">
                <input
                  type="email"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <input
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleEmailAuth()}
                />
              </div>
              <button className="btn" onClick={handleEmailAuth} disabled={loading}>
                {loading ? "Processing..." : "Sign In / Register"}
              </button>
            </div>
          ) : (
            <div className="dashboard-view">
              <div className="account-header">
                <div className="user-info" style={{ textAlign: "left" }}>
                  <h3>{user.email || user.displayName || "Signed in"}</h3>
                  <p>Connected account</p>
                </div>
                <div className="credits-pill">
                  <span className="credits-value">{credits ?? "—"}</span>
                  <span className="credits-label">credits left</span>
                </div>
              </div>

              <div className="extension-setup">
                <h4>Your Extension Token</h4>
                <p className="setup-help">
                  Copy this token and paste it into the <strong>huh?</strong> browser extension to use Groq credits and save your search history.
                </p>
                <div className="token-row">
                  <input
                    type={showToken ? "text" : "password"}
                    readOnly
                    value={linkToken}
                    aria-label="Extension token"
                  />
                  <button className="btn btn-outline btn-sm" onClick={() => setShowToken((v) => !v)}>
                    {showToken ? "Hide" : "Show"}
                  </button>
                  <button className="btn btn-sm" onClick={handleCopyToken} disabled={!linkToken}>
                    Copy
                  </button>
                </div>
                <button className="btn-link" onClick={handleRegenerateToken} disabled={loading}>
                  Regenerate token
                </button>
              </div>

              <div className="history-section">
                <div className="history-header">
                  <h4>Saved Search History ({history.length})</h4>
                  {history.length > 0 && (
                    <button className="btn-link" onClick={handleClearHistory} disabled={loading}>
                      Clear all
                    </button>
                  )}
                </div>

                {history.length === 0 ? (
                  <p className="history-empty">
                    No saved searches yet. Highlight text in the extension after entering your token to see your lookups here.
                  </p>
                ) : (
                  <div className="history-list">
                    {history.map((item) => (
                      <div key={item.id} className="history-card">
                        <div className="history-card-top">
                          <strong>{item.title}</strong>
                          <span className="history-badge">{item.type}</span>
                        </div>
                        {item.subtitle && <div className="history-subtitle">{item.subtitle}</div>}
                        <p className="history-desc">{item.description}</p>
                        <div className="history-meta">
                          <span>Searched: “{item.selection}”</span>
                          {item.createdAt?.toDate && (
                            <span>{item.createdAt.toDate().toLocaleString()}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
