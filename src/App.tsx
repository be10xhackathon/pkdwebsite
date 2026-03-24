import { FormEvent, useEffect, useRef, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { MedicalChatbot } from "@/components/MedicalChatbot";
import { apiPost } from "@/lib/api";
import Index from "./pages/Index";
import Patients from "./pages/Patients";
import Appointments from "./pages/Appointments";
import Doctors from "./pages/Doctors";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import EhrEmr from "./pages/EhrEmr";
import OPD from "./pages/OPD";
import IPD from "./pages/IPD";
import Pharma from "./pages/Pharma";
import Billing from "./pages/Billing";
import Discharge from "./pages/Discharge";
import NotFound from "./pages/NotFound";

declare global {
  interface Window {
    LoggedInUser?: string;
    LoggedInInitials?: string;
    LoginType?: string;
  }
}

const queryClient = new QueryClient();
const APP_BUILD = "2026-03-18.2";
const MAX_LOGIN_ATTEMPTS = 3;

const FIELD_SELECTOR = [
  "input:not([type='hidden']):not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  "button[role='combobox']:not([disabled])",
  "[contenteditable='true']",
].join(", ");

const App = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => sessionStorage.getItem("pkd_auth_ok") === "1"
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loginAttemptsLeft, setLoginAttemptsLeft] = useState(MAX_LOGIN_ATTEMPTS);
  const [loginLoading, setLoginLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotUsername, setForgotUsername] = useState("");
  const [forgotOtp, setForgotOtp] = useState("");
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState("");
  const [forgotStatus, setForgotStatus] = useState("");
  const [forgotError, setForgotError] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const sessionUser = sessionStorage.getItem("pkd_auth_user") || "";
    const sessionInitials = sessionStorage.getItem("pkd_auth_initials") || "";
    const sessionLoginType = sessionStorage.getItem("pkd_auth_login_type") || "";
    if (isAuthenticated && sessionUser) {
      window.LoggedInUser = sessionUser;
      window.LoggedInInitials = sessionInitials;
      window.LoginType = sessionLoginType;
    } else {
      window.LoggedInUser = "";
      window.LoggedInInitials = "";
      window.LoginType = "";
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const onLogout = () => {
      sessionStorage.removeItem("pkd_auth_ok");
      sessionStorage.removeItem("pkd_auth_user");
      sessionStorage.removeItem("pkd_auth_initials");
      sessionStorage.removeItem("pkd_auth_login_type");
      window.LoggedInUser = "";
      window.LoggedInInitials = "";
      window.LoginType = "";
      setIsAuthenticated(false);
      setPassword("");
      setError("");
    };
    window.addEventListener("pkd:logout", onLogout as EventListener);
    return () => window.removeEventListener("pkd:logout", onLogout as EventListener);
  }, []);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loginAttemptsLeft <= 0) {
      setError("Maximum login attempts reached. Please use Forgot Password.");
      return;
    }
    const user = username.trim();
    if (user === "" || password === "") {
      setError("Username and password are required.");
      return;
    }
    setLoginLoading(true);
    setError("");
    try {
      const resp = await apiPost<{ user?: { initials?: string; login_type?: string } }>("/auth", {
        action: "login",
        username: user,
        password,
      });
      const initials = (resp?.user?.initials || "")
        .trim()
        .toUpperCase()
        .slice(0, 4);
      const loginType = (resp?.user?.login_type || "").trim();
      sessionStorage.setItem("pkd_auth_ok", "1");
      sessionStorage.setItem("pkd_auth_user", user);
      sessionStorage.setItem("pkd_auth_initials", initials);
      sessionStorage.setItem("pkd_auth_login_type", loginType);
      window.LoggedInUser = user;
      window.LoggedInInitials = initials;
      window.LoginType = loginType;
      setLoginAttemptsLeft(MAX_LOGIN_ATTEMPTS);
      setIsAuthenticated(true);
    } catch (e: any) {
      const remaining = Math.max(loginAttemptsLeft - 1, 0);
      setLoginAttemptsLeft(remaining);
      if (remaining > 0) {
        setError(`Invalid username or password. ${remaining} attempt${remaining === 1 ? "" : "s"} left.`);
      } else {
        setError("Maximum login attempts reached. Please use Forgot Password.");
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSendOtp = async () => {
    const user = forgotUsername.trim() || username.trim();
    if (!user) {
      setForgotError("Enter username to send OTP.");
      return;
    }
    setOtpLoading(true);
    setForgotError("");
    setForgotStatus("");
    try {
      const resp = await apiPost<{ message?: string }>("/auth", {
        action: "request_otp",
        username: user,
      });
      setOtpSent(true);
      setForgotStatus(resp?.message || "OTP sent to info@pkdnursinghome.com");
      setForgotUsername(user);
    } catch (e: any) {
      setForgotError(e?.message || "Failed to send OTP.");
    } finally {
      setOtpLoading(false);
    }
  };

  const handleResetPassword = async () => {
    const user = forgotUsername.trim() || username.trim();
    if (!user || !forgotOtp.trim() || !forgotNewPassword) {
      setForgotError("Username, OTP and new password are required.");
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setForgotError("New password and confirm password do not match.");
      return;
    }

    setResetLoading(true);
    setForgotError("");
    setForgotStatus("");
    try {
      const resp = await apiPost<{ message?: string }>("/auth", {
        action: "reset_password",
        username: user,
        otp: forgotOtp.trim(),
        new_password: forgotNewPassword,
      });
      setForgotStatus(resp?.message || "Password reset successful.");
      setPassword("");
      setForgotOtp("");
      setForgotNewPassword("");
      setForgotConfirmPassword("");
      setForgotOpen(false);
      setOtpSent(false);
    } catch (e: any) {
      setForgotError(e?.message || "Failed to reset password.");
    } finally {
      setResetLoading(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) {
      usernameInputRef.current?.focus();
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active) return;

      const fields = Array.from(document.querySelectorAll<HTMLElement>(FIELD_SELECTOR))
        .filter((el) => el.offsetParent !== null);
      if (fields.length === 0) return;

      const currentIndex = fields.indexOf(active);
      if (currentIndex === -1) return;

      event.preventDefault();
      const nextIndex = event.shiftKey
        ? (currentIndex - 1 + fields.length) % fields.length
        : (currentIndex + 1) % fields.length;
      fields[nextIndex].focus();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <div data-app-build={APP_BUILD} style={{ display: "none" }} />
        {isAuthenticated ? (
          <BrowserRouter basename="/pkdnursing">
            <Routes>
              <Route path="/index.html" element={<Navigate to="/" replace />} />
              <Route path="/" element={<Index />} />
              <Route path="/patients" element={<Patients />} />
              <Route path="/appointments" element={<Appointments />} />
              <Route path="/doctors" element={<Doctors />} />
              <Route path="/opd" element={<OPD />} />
              <Route path="/ipd" element={<IPD />} />
              <Route path="/pharma" element={<Pharma />} />
              <Route path="/billing" element={<Billing />} />
              <Route path="/discharge" element={<Discharge />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/ehr-emr" element={<EhrEmr />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <MedicalChatbot />
          </BrowserRouter>
        ) : (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 p-4">
            <div className="w-full max-w-sm rounded-xl border border-white/15 bg-white p-6 shadow-xl">
              <h2 className="text-xl font-semibold text-slate-900">Login</h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter credentials to access PKD Hospital Management System.
              </p>
              <form onSubmit={handleLogin} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Username</label>
                  <input
                    ref={usernameInputRef}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={loginLoading || loginAttemptsLeft <= 0}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    placeholder="Enter username"
                    autoComplete="username"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loginLoading || loginAttemptsLeft <= 0}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    placeholder="Enter password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <div className="text-right">
                  <button
                    type="button"
                    className="text-xs font-medium text-slate-700 underline"
                    onClick={() => {
                      setForgotOpen((v) => !v);
                      setForgotUsername(username.trim());
                      setForgotError("");
                      setForgotStatus("");
                    }}
                  >
                    Forgot Password?
                  </button>
                </div>
                {forgotOpen ? (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <p className="text-xs font-semibold text-slate-700">Reset Password</p>
                    <input
                      type="text"
                      value={forgotUsername}
                      onChange={(e) => setForgotUsername(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                      placeholder="Username"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSendOtp()}
                        disabled={otpLoading}
                        className="rounded-md bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600 disabled:opacity-60"
                      >
                        {otpLoading ? "Sending..." : "Send OTP"}
                      </button>
                      <span className="self-center text-[11px] text-slate-600">
                        OTP will be emailed to info@pkdnursinghome.com
                      </span>
                    </div>
                    {otpSent ? (
                      <>
                        <input
                          type="text"
                          value={forgotOtp}
                          onChange={(e) => setForgotOtp(e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                          placeholder="Enter OTP"
                        />
                        <input
                          type="password"
                          value={forgotNewPassword}
                          onChange={(e) => setForgotNewPassword(e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                          placeholder="New password"
                        />
                        <input
                          type="password"
                          value={forgotConfirmPassword}
                          onChange={(e) => setForgotConfirmPassword(e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                          placeholder="Confirm new password"
                        />
                        <button
                          type="button"
                          onClick={() => void handleResetPassword()}
                          disabled={resetLoading}
                          className="w-full rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                        >
                          {resetLoading ? "Resetting..." : "Reset Password"}
                        </button>
                      </>
                    ) : null}
                    {forgotError ? <p className="text-xs text-red-600">{forgotError}</p> : null}
                    {forgotStatus ? <p className="text-xs text-green-700">{forgotStatus}</p> : null}
                  </div>
                ) : null}
                {error ? <p className="text-sm text-red-600">{error}</p> : null}
                {loginAttemptsLeft > 0 && loginAttemptsLeft < MAX_LOGIN_ATTEMPTS ? (
                  <p className="text-xs text-slate-600">Attempts left: {loginAttemptsLeft}</p>
                ) : null}
                <button
                  type="submit"
                  disabled={loginLoading || loginAttemptsLeft <= 0}
                  className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {loginLoading ? "Signing In..." : "Sign In"}
                </button>
              </form>
            </div>
          </div>
        )}
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
