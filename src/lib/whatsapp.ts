/**
 * Normalize an Indian or international WhatsApp phone number to digits-only with country code.
 * Defaults 10-digit numbers to India (+91). Returns null if invalid.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^0[6-9]\d{9}$/.test(digits)) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function isValidWhatsAppNumber(raw: string | null | undefined): boolean {
  return normalizeWhatsAppNumber(raw) !== null;
}

export function formatDisplayPhone(raw: string | null | undefined): string {
  const normalized = normalizeWhatsAppNumber(raw);
  if (!normalized) return "Not saved";
  if (normalized.startsWith("91") && normalized.length === 12) {
    return `+91 ${normalized.slice(2, 7)} ${normalized.slice(7)}`;
  }
  return `+${normalized}`;
}

/**
 * Build a regular WhatsApp chat URL (wa.me/<digits>) without public invoice links or Business API.
 * Staff manually attach the downloaded PDF inside the opened chat.
 */
export function buildRegularWhatsAppChatUrl(phone: string | null | undefined): string | null {
  const normalized = normalizeWhatsAppNumber(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}`;
}
