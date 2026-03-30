import { useEffect, useMemo, useRef, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Save, Pencil, Trash2, X } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { toTenDigitPhone } from "@/lib/phone";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";

const SETTINGS_STORAGE_KEY = "pkd_settings_v1";

type ServiceConfigRow = {
  original_id: number;
  service_id: string;
  service_code: string;
  category: string;
  service_name: string;
  fee_amount: string;
  gst: string;
  is_new?: boolean;
};

type LoginUserRow = {
  original_id: number;
  id: string;
  username: string;
  login_type: string;
  initials: string;
  email: string;
  is_new?: boolean;
};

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

const isAdminLoginType = () => {
  const fromGlobal =
    typeof window !== "undefined" && typeof (window as any).LoginType === "string"
      ? String((window as any).LoginType)
      : "";
  const fromSession =
    typeof window !== "undefined"
      ? String(sessionStorage.getItem("pkd_auth_login_type") || "")
      : "";
  const loginType = (fromGlobal || fromSession).trim().toLowerCase();
  return loginType === "admin";
};

const Settings = () => {
  const [settings, setSettings] = useState<SettingsState>(defaultSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [serviceRows, setServiceRows] = useState<ServiceConfigRow[]>([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [servicesSavingId, setServicesSavingId] = useState<number | string | null>(null);
  const [servicesDeletingId, setServicesDeletingId] = useState<number | string | null>(null);
  const [editingServiceKeys, setEditingServiceKeys] = useState<string[]>([]);
  const [serviceOriginalByKey, setServiceOriginalByKey] = useState<Record<string, ServiceConfigRow>>({});
  const [pendingFocusRowKey, setPendingFocusRowKey] = useState<string | null>(null);
  const serviceCodeInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [servicesSearch, setServicesSearch] = useState("");
  const [userRows, setUserRows] = useState<LoginUserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersSavingId, setUsersSavingId] = useState<number | string | null>(null);
  const [usersDeletingId, setUsersDeletingId] = useState<number | string | null>(null);
  const [editingUserKeys, setEditingUserKeys] = useState<string[]>([]);
  const [userOriginalByKey, setUserOriginalByKey] = useState<Record<string, LoginUserRow>>({});
  const [canEditSettings, setCanEditSettings] = useState<boolean>(() => isAdminLoginType());

  useEffect(() => {
    setCanEditSettings(isAdminLoginType());
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SettingsState>;
      setSettings((prev) => ({ ...prev, ...parsed }));
    } catch {
      // Ignore invalid local settings payloads and continue with defaults.
    }
  }, []);

  const loadServices = async () => {
    setServicesLoading(true);
    try {
      const rows = await apiGet<Array<{
        service_id: number;
        service_code?: string;
        category?: string;
        service_name?: string;
        fee_amount?: number | string;
        gst?: number | string;
      }>>("/services");
      const mapped = (rows || []).map((r) => ({
        original_id: Number(r.service_id || 0),
        service_id: String(r.service_id ?? ""),
        service_code: String(r.service_code ?? ""),
        category: String(r.category ?? ""),
        service_name: String(r.service_name ?? ""),
        fee_amount: String(r.fee_amount ?? "0"),
        gst: String(r.gst ?? "0"),
      }));
      setServiceRows(mapped);
      setEditingServiceKeys([]);
      setServiceOriginalByKey({});
    } catch (error: any) {
      toast({
        title: "Failed to load services",
        description: error?.message || "Unable to fetch services table.",
        variant: "destructive",
      });
    } finally {
      setServicesLoading(false);
    }
  };

  useEffect(() => {
    void loadServices();
  }, []);

  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const rows = await apiGet<Array<{
        id: number;
        username?: string;
        login_type?: string;
        initials?: string;
        email?: string;
      }>>("/login-users");
      const mapped = (rows || []).map((r) => ({
        original_id: Number(r.id || 0),
        id: String(r.id ?? ""),
        username: String(r.username ?? ""),
        login_type: String(r.login_type ?? "User"),
        initials: String(r.initials ?? ""),
        email: String(r.email ?? ""),
      }));
      setUserRows(mapped);
      setEditingUserKeys([]);
      setUserOriginalByKey({});
    } catch (error: any) {
      toast({
        title: "Failed to load users",
        description: error?.message || "Unable to fetch login_users table.",
        variant: "destructive",
      });
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const handleSave = async () => {
    if (!canEditSettings) return;
    setIsSaving(true);
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    toast({ title: "Settings saved", description: "Your changes have been saved successfully." });
    setIsSaving(false);
  };

  const updateServiceRow = (index: number, key: keyof ServiceConfigRow, value: string) => {
    if (!canEditSettings) return;
    setServiceRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, [key]: value } : row)));
  };

  const getServiceRowKey = (row: ServiceConfigRow, index: number) =>
    row.original_id ? `id-${row.original_id}` : `new-${index}`;

  const isServiceRowEditing = (row: ServiceConfigRow, index: number) =>
    editingServiceKeys.includes(getServiceRowKey(row, index));

  const setServiceRowEditing = (row: ServiceConfigRow, index: number, editing: boolean) => {
    if (!canEditSettings) return;
    const key = getServiceRowKey(row, index);
    if (editing) {
      setServiceOriginalByKey((prev) => (prev[key] ? prev : { ...prev, [key]: { ...row } }));
    } else {
      setServiceOriginalByKey((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    setEditingServiceKeys((prev) => {
      if (editing) {
        if (prev.includes(key)) return prev;
        return [...prev, key];
      }
      return prev.filter((k) => k !== key);
    });
  };

  const handleCancelServiceRow = (row: ServiceConfigRow, index: number) => {
    if (!canEditSettings) return;
    const key = getServiceRowKey(row, index);
    if (row.is_new || !row.original_id) {
      setServiceRows((prev) => prev.filter((_, idx) => idx !== index));
      setEditingServiceKeys((prev) => prev.filter((k) => k !== key));
      setServiceOriginalByKey((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    const original = serviceOriginalByKey[key];
    if (original) {
      setServiceRows((prev) => prev.map((r, idx) => (idx === index ? { ...original } : r)));
    }
    setServiceRowEditing(row, index, false);
  };

  const upsertServiceRow = async (row: ServiceConfigRow) => {
    const serviceId = Number(row.service_id);
    const feeAmount = Number(row.fee_amount);
    const gstAmount = Number(row.gst);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      throw new Error("service_id must be a positive number.");
    }
    if (!row.service_code.trim() || !row.service_name.trim()) {
      throw new Error("service_code and service_name are required.");
    }
    if (!Number.isFinite(feeAmount) || feeAmount < 0) {
      throw new Error("fee_amount must be a non-negative number.");
    }
    if (!Number.isFinite(gstAmount) || gstAmount < 0) {
      throw new Error("gst must be a non-negative number.");
    }

    const payload = {
      service_id: serviceId,
      service_code: row.service_code.trim(),
      category: row.category.trim(),
      service_name: row.service_name.trim(),
      fee_amount: feeAmount,
      gst: gstAmount,
    };

    if (row.is_new || !row.original_id) {
      await apiPost("/services", payload);
    } else {
      await apiPost("/services", {
        ...payload,
        _method: "PUT",
        id: Number(row.original_id),
      });
    }
  };

  const handleSaveServiceRow = async (row: ServiceConfigRow, index: number) => {
    if (!canEditSettings) return;
    const savingKey = getServiceRowKey(row, index);
    setServicesSavingId(savingKey);
    try {
      await upsertServiceRow(row);
      toast({ title: "Service saved", description: `${row.service_name || row.service_code} updated.` });
      setServiceRowEditing(row, index, false);
      await loadServices();
    } catch (error: any) {
      toast({
        title: "Update failed",
        description: error?.message || "Unable to save service row.",
        variant: "destructive",
      });
    } finally {
      setServicesSavingId(null);
    }
  };

  const handleDeleteServiceRow = async (row: ServiceConfigRow) => {
    if (!canEditSettings) return;
    if (row.is_new) {
      const idx = serviceRows.findIndex((r) => r === row);
      const key = idx >= 0 ? `new-${idx}` : "";
      setServiceRows((prev) => prev.filter((r) => r !== row));
      if (key) {
        setEditingServiceKeys((prev) => prev.filter((k) => k !== key));
      }
      return;
    }
    const confirmed = window.confirm(`Delete service ${row.service_code} - ${row.service_name}?`);
    if (!confirmed) return;

    setServicesDeletingId(row.original_id);
    try {
      await apiPost("/services", {
        _method: "DELETE",
        id: Number(row.original_id),
      });
      toast({ title: "Service deleted", description: `${row.service_name || row.service_code} deleted.` });
      await loadServices();
    } catch (error: any) {
      toast({
        title: "Delete failed",
        description: error?.message || "Unable to delete service row.",
        variant: "destructive",
      });
    } finally {
      setServicesDeletingId(null);
    }
  };

  const handleAddService = () => {
    if (!canEditSettings) return;
    setServicesSearch("");
    const nextId =
      serviceRows.reduce((max, row) => {
        const value = Number(row.service_id);
        return Number.isFinite(value) ? Math.max(max, value) : max;
      }, 0) + 1;
    const newIndex = serviceRows.length;
    const newRowKey = `new-${newIndex}`;

    setServiceRows((prev) => ([
      ...prev,
      {
        original_id: 0,
        service_id: String(nextId),
        service_code: "",
        category: "",
        service_name: "",
        fee_amount: "0",
        gst: "0",
        is_new: true,
      },
    ]));
    setEditingServiceKeys((prev) => [...prev, newRowKey]);
    setPendingFocusRowKey(newRowKey);
  };

  const filteredServiceRows = useMemo(() => {
    const query = servicesSearch.trim().toLowerCase();
    const indexedRows = serviceRows.map((row, index) => ({ row, index }));
    if (!query) return indexedRows;
    return indexedRows.filter(({ row }) => {
      const feeText = String(row.fee_amount ?? "");
      const gstText = String(row.gst ?? "");
      return (
        String(row.service_id ?? "").toLowerCase().includes(query) ||
        row.service_code.toLowerCase().includes(query) ||
        row.category.toLowerCase().includes(query) ||
        row.service_name.toLowerCase().includes(query) ||
        feeText.toLowerCase().includes(query) ||
        gstText.toLowerCase().includes(query)
      );
    });
  }, [serviceRows, servicesSearch]);

  const updateUserRow = (index: number, key: keyof LoginUserRow, value: string) => {
    if (!canEditSettings) return;
    setUserRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, [key]: value } : row)));
  };

  const getUserRowKey = (row: LoginUserRow, index: number) =>
    row.original_id ? `id-${row.original_id}` : `new-${index}`;

  const isUserRowEditing = (row: LoginUserRow, index: number) =>
    editingUserKeys.includes(getUserRowKey(row, index));

  const setUserRowEditing = (row: LoginUserRow, index: number, editing: boolean) => {
    if (!canEditSettings) return;
    const key = getUserRowKey(row, index);
    if (editing) {
      setUserOriginalByKey((prev) => (prev[key] ? prev : { ...prev, [key]: { ...row } }));
    } else {
      setUserOriginalByKey((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    setEditingUserKeys((prev) => {
      if (editing) {
        if (prev.includes(key)) return prev;
        return [...prev, key];
      }
      return prev.filter((k) => k !== key);
    });
  };

  const handleCancelUserRow = (row: LoginUserRow, index: number) => {
    if (!canEditSettings) return;
    const key = getUserRowKey(row, index);
    if (row.is_new || !row.original_id) {
      setUserRows((prev) => prev.filter((_, idx) => idx !== index));
      setEditingUserKeys((prev) => prev.filter((k) => k !== key));
      setUserOriginalByKey((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    const original = userOriginalByKey[key];
    if (original) {
      setUserRows((prev) => prev.map((r, idx) => (idx === index ? { ...original } : r)));
    }
    setUserRowEditing(row, index, false);
  };

  const upsertUserRow = async (row: LoginUserRow) => {
    const id = Number(row.id);
    if (!Number.isFinite(id) || id <= 0) throw new Error("id must be a positive number.");
    if (!row.username.trim()) throw new Error("username is required.");
    if (!row.login_type.trim()) throw new Error("login_type is required.");
    const payload = {
      username: row.username.trim(),
      login_type: row.login_type.trim(),
      initials: row.initials.trim(),
      email: row.email.trim(),
    };
    if (row.is_new || !row.original_id) {
      await apiPost("/login-users", { ...payload, id, password: "pkd@123" });
      return;
    }
    await apiPut(`/login-users/${row.original_id}`, payload);
  };

  const handleSaveUserRow = async (row: LoginUserRow, index: number) => {
    if (!canEditSettings) return;
    const key = getUserRowKey(row, index);
    setUsersSavingId(key);
    try {
      await upsertUserRow(row);
      toast({ title: "User saved", description: `${row.username} updated.` });
      setUserRowEditing(row, index, false);
      await loadUsers();
    } catch (error: any) {
      toast({ title: "Save failed", description: error?.message || "Unable to save user row.", variant: "destructive" });
    } finally {
      setUsersSavingId(null);
    }
  };

  const handleDeleteUserRow = async (row: LoginUserRow) => {
    if (!canEditSettings) return;
    if (row.is_new) {
      const idx = userRows.findIndex((r) => r === row);
      const key = idx >= 0 ? `new-${idx}` : "";
      setUserRows((prev) => prev.filter((r) => r !== row));
      if (key) setEditingUserKeys((prev) => prev.filter((k) => k !== key));
      return;
    }
    const ok = window.confirm(`Delete user ${row.username}?`);
    if (!ok) return;
    setUsersDeletingId(row.original_id);
    try {
      await apiDelete(`/login-users/${row.original_id}`);
      toast({ title: "User deleted", description: `${row.username} deleted.` });
      await loadUsers();
    } catch (error: any) {
      toast({ title: "Delete failed", description: error?.message || "Unable to delete user row.", variant: "destructive" });
    } finally {
      setUsersDeletingId(null);
    }
  };

  const handleAddUser = () => {
    if (!canEditSettings) return;
    const nextId =
      userRows.reduce((max, row) => {
        const value = Number(row.id);
        return Number.isFinite(value) ? Math.max(max, value) : max;
      }, 0) + 1;
    const newIndex = userRows.length;
    setUserRows((prev) => ([
      ...prev,
      {
        original_id: 0,
        id: String(nextId),
        username: "",
        login_type: "User",
        initials: "",
        email: "",
        is_new: true,
      },
    ]));
    setEditingUserKeys((prev) => [...prev, `new-${newIndex}`]);
  };

  useEffect(() => {
    if (!pendingFocusRowKey) return;
    const input = serviceCodeInputRefs.current[pendingFocusRowKey];
    if (input) {
      input.focus();
      input.select();
      setPendingFocusRowKey(null);
    }
  }, [pendingFocusRowKey, serviceRows]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.metaKey &&
        event.key.toLowerCase() === "a"
      ) {
        event.preventDefault();
        if (!canEditSettings || servicesLoading || servicesSavingId !== null || servicesDeletingId !== null) return;
        handleAddService();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEditSettings, servicesLoading, servicesSavingId, servicesDeletingId, serviceRows]);

  return (
    <DashboardLayout title="Settings" subtitle="System configuration">
      <div className="w-full space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">Hospital Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label>Hospital Name</Label>
                  <Input value={settings.hospitalName} disabled={!canEditSettings} onChange={(e) => setSettings((s) => ({ ...s, hospitalName: e.target.value }))} />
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
                    disabled={!canEditSettings}
                    onChange={(e) => setSettings((s) => ({ ...s, mobile: toTenDigitPhone(e.target.value) }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={settings.email} disabled={!canEditSettings} onChange={(e) => setSettings((s) => ({ ...s, email: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Address</Label>
                <Input value={settings.address} disabled={!canEditSettings} onChange={(e) => setSettings((s) => ({ ...s, address: e.target.value }))} />
              </div>
              <div className="flex justify-end border-t pt-3">
                <Button onClick={() => void handleSave()} disabled={isSaving || !canEditSettings}>{isSaving ? "Saving..." : "Save Changes"}</Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">Users</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {usersLoading ? (
                <p className="text-sm text-muted-foreground">Loading users...</p>
              ) : (
                <div className="max-h-[320px] overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>ID</TableHead>
                        <TableHead>User Name</TableHead>
                        <TableHead>Login Type</TableHead>
                        <TableHead>Initials</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {userRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center text-muted-foreground py-8">No users</TableCell>
                        </TableRow>
                      ) : (
                        userRows.map((row, index) => {
                          const rowKey = getUserRowKey(row, index);
                          const isEditingRow = isUserRowEditing(row, index);
                          const isSavingRow = usersSavingId === rowKey;
                          const isDeletingRow = usersDeletingId === row.original_id;
                          return (
                            <TableRow key={rowKey}>
                              <TableCell><Input value={row.id} disabled /></TableCell>
                              <TableCell><Input value={row.username} disabled={!canEditSettings || !isEditingRow} onChange={(e) => updateUserRow(index, "username", e.target.value)} /></TableCell>
                              <TableCell><Input value={row.login_type} disabled={!canEditSettings || !isEditingRow} onChange={(e) => updateUserRow(index, "login_type", e.target.value)} /></TableCell>
                              <TableCell><Input value={row.initials} disabled={!canEditSettings || !isEditingRow} onChange={(e) => updateUserRow(index, "initials", e.target.value)} /></TableCell>
                              <TableCell><Input value={row.email} disabled={!canEditSettings || !isEditingRow} onChange={(e) => updateUserRow(index, "email", e.target.value)} /></TableCell>
                              <TableCell>
                                <div className="flex justify-start gap-1">
                                  <Button type="button" variant="ghost" size="icon" title="Edit" disabled={!canEditSettings || isSavingRow || isDeletingRow} onClick={() => setUserRowEditing(row, index, true)}>
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" variant="ghost" size="icon" title="Save" disabled={!canEditSettings || !isEditingRow || isSavingRow || isDeletingRow} onClick={() => void handleSaveUserRow(row, index)}>
                                    <Save className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    title="Cancel"
                                    disabled={!canEditSettings || !isEditingRow || isSavingRow || isDeletingRow}
                                    onClick={() => handleCancelUserRow(row, index)}
                                  >
                                    <X className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" variant="ghost" size="icon" title="Delete" className="text-destructive hover:text-destructive" disabled={!canEditSettings || isSavingRow || isDeletingRow} onClick={() => void handleDeleteUserRow(row)}>
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="flex justify-end border-t pt-3">
                <Button onClick={handleAddUser} disabled={!canEditSettings || usersLoading || usersSavingId !== null || usersDeletingId !== null}>
                  +New User
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base font-bold text-black">Configure Services</CardTitle></CardHeader>
          <CardContent className="space-y-4 min-h-[560px]">
            <div className="flex items-end justify-between gap-3">
              <div className="max-w-sm w-full">
                <Label htmlFor="services-search">Search</Label>
                <Input
                  id="services-search"
                  placeholder="Search by code, category, name, fee, GST"
                  value={servicesSearch}
                  onChange={(e) => setServicesSearch(e.target.value)}
                />
              </div>
              <Button onClick={handleAddService} disabled={!canEditSettings || servicesLoading || servicesSavingId !== null || servicesDeletingId !== null}>
                +New Service
              </Button>
            </div>
            {servicesLoading ? (
              <p className="text-sm text-muted-foreground">Loading services...</p>
            ) : (
              <div className="max-h-[500px] overflow-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Service ID</TableHead>
                      <TableHead>Service Code</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Service Name</TableHead>
                      <TableHead>Fee Amount</TableHead>
                      <TableHead>GST</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredServiceRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                          {serviceRows.length === 0 ? "No service records" : "No matching services"}
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredServiceRows.map(({ row, index }) => {
                        const rowKey = getServiceRowKey(row, index);
                        const isEditingRow = isServiceRowEditing(row, index);
                        const isSavingRow = servicesSavingId === rowKey;
                        const isDeletingRow = servicesDeletingId === row.original_id;
                        return (
                          <TableRow key={rowKey}>
                            <TableCell>
                              <Input value={row.service_id} disabled onChange={(e) => updateServiceRow(index, "service_id", e.target.value)} />
                            </TableCell>
                            <TableCell>
                              <Input
                                ref={(node) => { serviceCodeInputRefs.current[rowKey] = node; }}
                                value={row.service_code}
                                disabled={!canEditSettings || !isEditingRow}
                                onChange={(e) => updateServiceRow(index, "service_code", e.target.value)}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.category}
                                disabled={!canEditSettings || !isEditingRow}
                                onChange={(e) => updateServiceRow(index, "category", e.target.value)}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.service_name}
                                disabled={!canEditSettings || !isEditingRow}
                                onChange={(e) => updateServiceRow(index, "service_name", e.target.value)}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.fee_amount}
                                disabled={!canEditSettings || !isEditingRow}
                                onChange={(e) => updateServiceRow(index, "fee_amount", e.target.value)}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.gst}
                                disabled={!canEditSettings || !isEditingRow}
                                onChange={(e) => updateServiceRow(index, "gst", e.target.value)}
                              />
                            </TableCell>
                            <TableCell>
                              <div className="flex justify-start gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  title="Edit"
                                  disabled={!canEditSettings || isSavingRow || isDeletingRow}
                                  onClick={() => setServiceRowEditing(row, index, true)}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  title="Save"
                                  disabled={!canEditSettings || !isEditingRow || isSavingRow || isDeletingRow}
                                  onClick={() => void handleSaveServiceRow(row, index)}
                                >
                                  <Save className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  title="Cancel"
                                  disabled={!canEditSettings || !isEditingRow || isSavingRow || isDeletingRow}
                                  onClick={() => handleCancelServiceRow(row, index)}
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  title="Delete"
                                  className="text-destructive hover:text-destructive"
                                  disabled={!canEditSettings || isSavingRow || isDeletingRow}
                                  onClick={() => void handleDeleteServiceRow(row)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

export default Settings;
