import { useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { MedicalChatbot } from "@/components/MedicalChatbot";
import Index from "./pages/Index";
import Patients from "./pages/Patients";
import Appointments from "./pages/Appointments";
import Doctors from "./pages/Doctors";
import Departments from "./pages/Departments";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import OPD from "./pages/OPD";
import IPD from "./pages/IPD";
import Pharma from "./pages/Pharma";
import Billing from "./pages/Billing";
import Discharge from "./pages/Discharge";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const FIELD_SELECTOR = [
  "input:not([type='hidden']):not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  "button[role='combobox']:not([disabled])",
  "[contenteditable='true']",
].join(", ");

const App = () => {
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
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/appointments" element={<Appointments />} />
            <Route path="/doctors" element={<Doctors />} />
            <Route path="/departments" element={<Departments />} />
            <Route path="/opd" element={<OPD />} />
            <Route path="/ipd" element={<IPD />} />
            <Route path="/pharma" element={<Pharma />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/discharge" element={<Discharge />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          <MedicalChatbot />
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
