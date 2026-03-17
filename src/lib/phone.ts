export const normalizePhone = (value: string) => value.replace(/\D/g, "");

export const isValidTenDigitPhone = (value: string) => normalizePhone(value).length === 10;
