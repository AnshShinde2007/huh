// Lets the public pages show "Dashboard" instead of "Login" without loading Firebase.
// It only picks a label: the dashboard still checks who is signed in.
const KEY = "huh:signed-in";

export function setSignedInHint(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: the header keeps saying Login
  }
}

export function getSignedInHint(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
