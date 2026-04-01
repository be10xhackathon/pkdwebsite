const IST_TIME_ZONE = "Asia/Kolkata";

export const todayISOInIST = () => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
};

export const nowInIST = () => new Date(new Date().toLocaleString("en-US", { timeZone: IST_TIME_ZONE }));

export const IST_TIMEZONE = IST_TIME_ZONE;

export const formatDateDdMmYyyy = (value?: string | null) => {
  const text = String(value || "").trim();
  if (!text) return "";
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);
  if (m) {
    const [, yyyy, mm, dd, rest] = m;
    return `${dd}-${mm}-${yyyy}${rest || ""}`;
  }
  return text;
};
