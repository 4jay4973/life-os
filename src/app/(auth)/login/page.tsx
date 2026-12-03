"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    if (mode === "signup" && !consent) {
      setMessage({ type: "error", text: "Please confirm you are 18+ and accept the Privacy Policy." });
      return;
    }

    if (password.length < 10) {
      setMessage({ type: "error", text: "Password must be at least 10 characters." });
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { consent_accepted: true },
          },
        });
        if (error) throw error;
        setMessage({
          type: "success",
          text: "Account created! Check your email to verify your address, then log in.",
        });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push("/");
        router.refresh();
      }
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Authentication failed. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    if (mode === "signup" && !consent) {
      setMessage({ type: "error", text: "Please confirm you are 18+ and accept the Privacy Policy." });
      return;
    }
    try {
      const supabase = createClient();
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
    } catch {
      setMessage({ type: "error", text: "Could not start Google sign-in." });
    }
  }

  return (
    <div className="min-h-screen w-full max-w-[390px] mx-auto px-5 py-8 flex flex-col justify-between gap-6">
      <main className="flex flex-col gap-6">
        {/* Brand Header */}
        <header className="flex flex-col items-center text-center gap-3 pt-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-tint border border-slate-border flex items-center justify-center shadow-[0_2px_10px_-2px_rgba(16,185,129,0.18)]">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3" y="3" width="8" height="8" rx="2.5" fill="#10B981" />
              <rect x="13" y="3" width="8" height="8" rx="4" fill="#0F172A" />
              <rect x="3" y="13" width="18" height="8" rx="3" fill="#00885D" />
            </svg>
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-[22px] leading-[28px] font-bold tracking-[-0.3px] text-deep-slate">
              LifeOS — Your Daily Money &amp; Life Assistant
            </h1>
            <p className="text-[13px] leading-[19px] text-slate-muted">
              Calm daily tracking for your spending, bills, and personal goals.
            </p>
          </div>
        </header>

        {/* Auth Card */}
        <article className="w-full p-6 rounded-2xl bg-crisp-white border border-slate-border shadow-[0_4px_20px_-2px_rgba(15,23,42,0.04)] flex flex-col gap-5">
          {/* Mode Tabs */}
          <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-track border border-slate-border">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => {
                setMode("login");
                setMessage(null);
              }}
              className={`py-2.5 px-4 rounded-xl text-[15px] font-semibold transition-colors ${
                mode === "login" ? "bg-crisp-white text-deep-slate shadow-sm" : "text-slate-muted hover:text-deep-slate"
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => {
                setMode("signup");
                setMessage(null);
              }}
              className={`py-2.5 px-4 rounded-xl text-[15px] font-semibold transition-colors ${
                mode === "signup" ? "bg-crisp-white text-deep-slate shadow-sm" : "text-slate-muted hover:text-deep-slate"
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-medium text-deep-slate">Email address</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="w-full min-h-12 px-4 py-2.5 rounded-xl bg-crisp-white border border-slate-border text-[14px] text-deep-slate placeholder:text-slate-muted focus:outline-none focus:border-emerald-green focus:ring-2 focus:ring-emerald-tint"
              />
            </label>

            <div className="flex flex-col gap-1">
              <label htmlFor="password-input" className="text-[13px] font-medium text-deep-slate">
                Password
              </label>
              <div className="relative flex items-center">
                <input
                  id="password-input"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={10}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 10 characters"
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  className="w-full min-h-12 pl-4 pr-12 py-2.5 rounded-xl bg-crisp-white border border-slate-border text-[14px] text-deep-slate placeholder:text-slate-muted focus:outline-none focus:border-emerald-green focus:ring-2 focus:ring-emerald-tint"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="w-9 h-9 rounded-xl text-slate-muted absolute right-1.5 inline-flex items-center justify-center hover:text-deep-slate hover:bg-slate-track"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {mode === "signup" && (
              <div className="p-3.5 rounded-xl bg-soft-off-white border border-slate-border">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 h-5 w-5 rounded border-slate-subtle text-emerald-green focus:ring-emerald-green cursor-pointer shrink-0"
                  />
                  <span className="flex items-start gap-2 text-[13px] leading-[19px] text-slate-muted">
                    <ShieldCheck className="w-4 h-4 text-emerald-deep mt-0.5 shrink-0" />
                    <span>
                      I confirm I am 18+ and agree to the{" "}
                      <span className="text-deep-slate font-medium underline">Privacy Policy</span> &amp;{" "}
                      <span className="text-deep-slate font-medium underline">Terms</span>
                    </span>
                  </span>
                </label>
              </div>
            )}

            {message && (
              <p
                role="alert"
                className={`text-[13px] px-3 py-2 rounded-xl ${
                  message.type === "error"
                    ? "bg-error-tint text-error"
                    : "bg-emerald-tint text-emerald-deep"
                }`}
              >
                {message.text}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] px-6 py-3 rounded-2xl bg-emerald-green text-on-emerald-green text-[15px] font-semibold hover:bg-emerald-deep hover:text-crisp-white transition-colors disabled:opacity-60"
            >
              {loading ? "Please wait..." : mode === "signup" ? "Create Account" : "Log In"}
            </button>
          </form>

          <div className="flex items-center gap-3 text-[12px] text-slate-muted">
            <span className="h-px flex-1 bg-slate-border" />
            <span>or</span>
            <span className="h-px flex-1 bg-slate-border" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-crisp-white border border-slate-border text-[14px] font-semibold text-deep-slate hover:bg-slate-track transition-colors inline-flex items-center justify-center gap-2.5"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>
        </article>
      </main>

      <footer className="text-center text-[12px] text-slate-muted pb-2">
        We never store your bank passwords or full card numbers.
      </footer>
    </div>
  );
}
