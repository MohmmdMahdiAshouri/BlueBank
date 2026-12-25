const PERSIAN_DIGIT_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function toEnglishDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (char) => {
    return PERSIAN_DIGIT_MAP[char] ?? ARABIC_INDIC_DIGIT_MAP[char] ?? char;
  });
}

export function extractDigits(input: string, maxLength?: number): string {
  const normalized = toEnglishDigits(input).replace(/\D+/g, '');
  if (typeof maxLength === 'number' && maxLength >= 0) {
    return normalized.slice(0, maxLength);
  }

  return normalized;
}

export function maskPhoneNumber(phone: string): string {
  const digits = extractDigits(phone);
  if (digits.length < 10) {
    return digits;
  }

  const normalized = digits.startsWith('0') ? `98${digits.slice(1)}` : digits;
  const prefix = normalized.slice(0, 5);
  const suffix = normalized.slice(-4);
  return `+${prefix}***${suffix}`;
}
