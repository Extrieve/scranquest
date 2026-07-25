import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { FormEvent, ReactNode } from "react";
import { initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onIdTokenChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from "firebase/auth";
import type { Auth, User } from "firebase/auth";

type PublicAuthConfig =
  | { mode: "development" }
  | {
      mode: "firebase";
      apiKey: string;
      authDomain: string;
      projectId: string;
      appId: string;
    };

type AuthAccount = {
  email: string;
  displayName: string;
  emailVerified: boolean;
};

type AuthContextValue = {
  account: AuthAccount | null;
  loading: boolean;
  setupError: string | null;
  register: (name: string, email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshVerification: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
let activeAuth: Auth | null = null;

function accountFromUser(user: User): AuthAccount {
  return {
    email: user.email || "",
    displayName: user.displayName || user.email?.split("@")[0] || "Explorer",
    emailVerified: user.emailVerified,
  };
}

function friendlyAuthError(error: unknown): Error {
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  const messages: Record<string, string> = {
    "auth/email-already-in-use": "That email already has an account. Try signing in.",
    "auth/invalid-credential": "The email or password is incorrect.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/popup-blocked": "Your browser blocked Google sign-in. Allow pop-ups and try again.",
    "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
    "auth/too-many-requests": "Too many attempts. Wait a little while and try again.",
    "auth/weak-password": "Choose a password with at least eight characters.",
  };
  return new Error(messages[code] || "Authentication could not be completed. Please try again.");
}

async function readAuthConfig(): Promise<PublicAuthConfig> {
  const response = await fetch("/api/auth/config", { cache: "no-store" });
  const payload = (await response.json().catch(() => ({}))) as PublicAuthConfig & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Registration has not been configured.");
  return payload;
}

export async function getFirebaseIdToken(): Promise<string | null> {
  return activeAuth?.currentUser ? activeAuth.currentUser.getIdToken() : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<AuthAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState<string | null>(null);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void readAuthConfig()
      .then((config) => {
        if (cancelled) return;
        if (config.mode === "development") {
          setAccount({
            email: "explorer@example.test",
            displayName: "Local Explorer",
            emailVerified: true,
          });
          setLoading(false);
          return;
        }
        const app = initializeApp({
          apiKey: config.apiKey,
          authDomain: config.authDomain,
          projectId: config.projectId,
          appId: config.appId,
        });
        activeAuth = getAuth(app);
        unsubscribe = onIdTokenChanged(activeAuth, (user) => {
          if (cancelled) return;
          setAccount(user ? accountFromUser(user) : null);
          setLoading(false);
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setSetupError(error instanceof Error ? error.message : "Registration is unavailable.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    account,
    loading,
    setupError,
    async register(name, email, password) {
      if (!activeAuth) throw new Error("Registration is unavailable.");
      try {
        const credential = await createUserWithEmailAndPassword(activeAuth, email, password);
        await updateProfile(credential.user, { displayName: name.trim().slice(0, 120) });
        await sendEmailVerification(credential.user, { url: window.location.origin });
        setAccount(accountFromUser(credential.user));
      } catch (error) {
        throw friendlyAuthError(error);
      }
    },
    async signIn(email, password) {
      if (!activeAuth) throw new Error("Sign-in is unavailable.");
      try {
        const credential = await signInWithEmailAndPassword(activeAuth, email, password);
        setAccount(accountFromUser(credential.user));
      } catch (error) {
        throw friendlyAuthError(error);
      }
    },
    async resetPassword(email) {
      if (!activeAuth) throw new Error("Password recovery is unavailable.");
      if (!email.trim()) throw new Error("Enter your email address first.");
      try {
        await sendPasswordResetEmail(activeAuth, email.trim(), {
          url: window.location.origin,
        });
      } catch (error) {
        throw friendlyAuthError(error);
      }
    },
    async signInWithGoogle() {
      if (!activeAuth) throw new Error("Google sign-in is unavailable.");
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const credential = await signInWithPopup(activeAuth, provider);
        setAccount(accountFromUser(credential.user));
      } catch (error) {
        throw friendlyAuthError(error);
      }
    },
    async resendVerification() {
      if (!activeAuth?.currentUser) throw new Error("Sign in again to resend verification.");
      try {
        await sendEmailVerification(activeAuth.currentUser, { url: window.location.origin });
      } catch (error) {
        throw friendlyAuthError(error);
      }
    },
    async refreshVerification() {
      if (!activeAuth?.currentUser) throw new Error("Sign in again to check verification.");
      await reload(activeAuth.currentUser);
      if (activeAuth.currentUser.emailVerified) {
        await activeAuth.currentUser.getIdToken(true);
      }
      setAccount(accountFromUser(activeAuth.currentUser));
    },
    async signOut() {
      if (activeAuth) await firebaseSignOut(activeAuth);
      setAccount(null);
    },
  }), [account, loading, setupError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider is missing.");
  return context;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.loading) {
    return (
      <main className="loading-screen">
        <span className="brand-mark">SQ</span>
        <p>Preparing your culinary atlas…</p>
      </main>
    );
  }
  if (auth.setupError) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <span className="brand-mark">SQ</span>
          <span className="eyebrow">AUTHENTICATION UNAVAILABLE</span>
          <h1>ScranQuest is almost ready.</h1>
          <p>{auth.setupError}</p>
        </section>
      </main>
    );
  }
  if (!auth.account || !auth.account.emailVerified) return <AuthScreen />;
  return children;
}

function AuthScreen() {
  const auth = useAuth();
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [email, setEmail] = useState("");

  const run = async (action: () => Promise<void>, success?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (success) setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  if (auth.account && !auth.account.emailVerified) {
    return (
      <main className="auth-screen">
        <section className="auth-card">
          <span className="brand-mark">SQ</span>
          <span className="eyebrow">VERIFY YOUR EMAIL</span>
          <h1>Check your inbox.</h1>
          <p>We sent a verification link to <strong>{auth.account.email}</strong>. Verify it before opening your private journal.</p>
          {message && <p className="auth-message" role="status">{message}</p>}
          <button className="button primary wide" disabled={busy} onClick={() => void run(auth.refreshVerification)}>
            I’ve verified my email
          </button>
          <button className="button secondary wide" disabled={busy} onClick={() => void run(auth.resendVerification, "A fresh verification email is on its way.")}>
            Resend verification
          </button>
          <button className="text-button" onClick={() => void auth.signOut()}>Use another account</button>
        </section>
      </main>
    );
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") || "");
    const name = String(data.get("name") || "").trim();
    void run(() => registering ? auth.register(name, email.trim(), password) : auth.signIn(email.trim(), password));
  };

  return (
    <main className="auth-screen">
      <section className="auth-intro">
        <span className="brand-mark">SQ</span>
        <span className="eyebrow">EAT THE WORLD</span>
        <h1>Your next great meal starts somewhere new.</h1>
        <p>Get a country, follow your appetite, and keep every discovery in one private culinary atlas.</p>
      </section>
      <section className="auth-card">
        <span className="eyebrow">{registering ? "CREATE YOUR ATLAS" : "WELCOME BACK"}</span>
        <h2>{registering ? "Start exploring." : "Open your journal."}</h2>
        <button className="google-button" disabled={busy} onClick={() => void run(auth.signInWithGoogle)}>
          <span>G</span> Continue with Google
        </button>
        <div className="auth-divider"><span>or use email</span></div>
        <form onSubmit={submit}>
          {registering && <label>Name<input name="name" autoComplete="name" maxLength={120} required /></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Password<input name="password" type="password" autoComplete={registering ? "new-password" : "current-password"} minLength={8} required /></label>
          {!registering && (
            <button
              className="text-button auth-forgot"
              disabled={busy}
              type="button"
              onClick={() => void run(
                () => auth.resetPassword(email),
                "If that address has an account, a password reset email is on its way.",
              )}
            >
              Forgot password?
            </button>
          )}
          {message && <p className="auth-message" role="status">{message}</p>}
          <button className="button primary wide" disabled={busy} type="submit">
            {busy ? "One moment…" : registering ? "Create account" : "Sign in"}
          </button>
        </form>
        <button className="text-button auth-switch" onClick={() => { setRegistering(!registering); setMessage(null); }}>
          {registering ? "Already registered? Sign in" : "New here? Create an account"}
        </button>
        <small className="auth-fine-print">Your quests, journal, and photos are private to your verified account.</small>
      </section>
    </main>
  );
}
