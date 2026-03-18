import { FormEvent, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { MedicalChatbot } from "@/components/MedicalChatbot";
import Index from "./pages/Index";
import Patients from "./pages/Patients";
import Appointments from "./pages/Appointments";
import Doctors from "./pages/Doctors";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import OPD from "./pages/OPD";
import IPD from "./pages/IPD";
import Pharma from "./pages/Pharma";
import Billing from "./pages/Billing";
import Discharge from "./pages/Discharge";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();
const LOGIN_USERNAME = "admin";
const LOGIN_PASSWORD = "pkd@123";
const APP_BUILD = "2026-03-18.2";

const FIELD_SELECTOR = [
  "input:not([type='hidden']):not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  "button[role='combobox']:not([disabled])",
  "[contenteditable='true']",
].join(", ");

const App = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const user = username.trim();
    if (user === LOGIN_USERNAME && password === LOGIN_PASSWORD) {
      setIsAuthenticated(true);
      setError("");
      return;
    }
    setError("Invalid username or password.");
  };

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
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <MedicalChatbot />
          </BrowserRouter>
        ) : (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 p-4">
            <div className="w-full max-w-sm rounded-xl border border-white/15 bg-white p-6 shadow-xl">
              <h2 className="text-xl font-semibold text-slate-900">Admin Login</h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter credentials to access PKD Hospital Management System.
              </p>
              <form onSubmit={handleLogin} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Username</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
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
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    placeholder="Enter password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                {error ? <p className="text-sm text-red-600">{error}</p> : null}
                <button
                  type="submit"
                  className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Sign In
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
