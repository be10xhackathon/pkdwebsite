import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { toTenDigitPhone } from "@/lib/phone";

const SETTINGS_STORAGE_KEY = "pkd_settings_v1";

type SettingsState = {
  hospitalName: string;
  mobile: string;
  email: string;
  address: string;
  emailNotifications: boolean;
  systemUpdates: boolean;
};

const defaultSettings: SettingsState = {
  hospitalName: "PKD Nursing Home",
  mobile: "5550001111",
  email: "admin@pkdnursinghome.com",
  address: "123 Medical Drive, Healthcare City",
  emailNotifications: true,
  systemUpdates: true,
};

const Settings = () => {
  const [settings, setSettings] = useState<SettingsState>(defaultSettings);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SettingsState>;
      setSettings((prev) => ({ ...prev, ...parsed }));
    } catch {
      // Ignore invalid local settings payloads and continue with defaults.
    }
  }, []);

  const handleSave = async () => {
    setIsSaving(true);
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    toast({ title: "Settings saved", description: "Your changes have been saved successfully." });
    setIsSaving(false);
  };

  return (
    <DashboardLayout title="Settings" subtitle="System configuration">
      <div className="max-w-2xl space-y-6">
        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Hospital Information</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Hospital Name</Label>
              <Input value={settings.hospitalName} onChange={(e) => setSettings((s) => ({ ...s, hospitalName: e.target.value }))} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Mobile</Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  value={settings.mobile}
                  onChange={(e) => setSettings((s) => ({ ...s, mobile: toTenDigitPhone(e.target.value) }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input value={settings.email} onChange={(e) => setSettings((s) => ({ ...s, email: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Address</Label>
              <Input value={settings.address} onChange={(e) => setSettings((s) => ({ ...s, address: e.target.value }))} />
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Notifications</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {[
              ["Email Notifications", "Receive email alerts for new appointments", "emailNotifications"],
              ["System Updates", "Get notified about system maintenance", "systemUpdates"],
            ].map(([title, desc, key]) => (
              <div key={title} className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-xs text-muted-foreground">{desc}</p>
                </div>
                <Switch
                  checked={settings[key as keyof SettingsState] as boolean}
                  onCheckedChange={(checked) => setSettings((s) => ({ ...s, [key]: checked }))}
                />
              </div>
            ))}
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button onClick={() => void handleSave()} disabled={isSaving}>{isSaving ? "Saving..." : "Save Changes"}</Button>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default Settings;
