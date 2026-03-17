export const normalizePhone = (value: string) => value.replace(/\D/g, "");

export const toTenDigitPhone = (value: string) => normalizePhone(value).slice(0, 10);

export const isValidTenDigitPhone = (value: string) => normalizePhone(value).length === 10;
