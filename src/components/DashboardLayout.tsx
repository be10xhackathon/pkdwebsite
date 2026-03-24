import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface DashboardLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
}

export function DashboardLayout({ children, title, subtitle }: DashboardLayoutProps) {
  const sessionUser = typeof window !== "undefined" ? (sessionStorage.getItem("pkd_auth_user") || "") : "";
  const userFromGlobal = typeof window !== "undefined" ? ((window as any).LoggedInUser || "") : "";
  const loggedInUser = (userFromGlobal || sessionUser || "").trim();
  const initialsFromSession = typeof window !== "undefined" ? (sessionStorage.getItem("pkd_auth_initials") || "") : "";
  const initialsFromGlobal = typeof window !== "undefined" ? ((window as any).LoggedInInitials || "") : "";
  const avatarInitials = (initialsFromGlobal || initialsFromSession || sessionUser.slice(0, 2) || "AD")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 4);

  const handleLogout = () => {
    if (typeof window !== "undefined") {
      const confirmed = window.confirm("Are you sure you want to logout?");
      if (!confirmed) {
        return;
      }

      window.LoggedInUser = "";
      (window as any).LoggedInInitials = "";
      sessionStorage.removeItem("pkd_auth_ok");
      sessionStorage.removeItem("pkd_auth_user");
      sessionStorage.removeItem("pkd_auth_initials");
      window.dispatchEvent(new CustomEvent("pkd:logout"));
      window.alert("You're successfully logged out.");
      window.close();
      if (!window.closed) {
        window.open("", "_self");
        window.close();
      }
    }
  };

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full">
        <AppSidebar />
        <div className="flex-1 flex flex-col">
          <header className="h-16 flex items-center justify-between border-b px-4 md:px-6 bg-card">
            <div className="flex items-center gap-3">
              <SidebarTrigger />
              <div>
                <h1 className="text-lg font-bold text-foreground">{title}</h1>
                {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="icon" className="relative">
                <Bell className="h-4 w-4" />
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-destructive" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="rounded-full focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                    aria-label="User menu"
                  >
                    <Avatar className="h-8 w-8">
                      <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
                        {avatarInitials}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleLogout}>
                    {`Logout ${loggedInUser}`}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          <main className="flex-1 p-4 md:p-6 overflow-auto">{children}</main>
        </div>
      </div>
    </SidebarProvider>
  );
}
