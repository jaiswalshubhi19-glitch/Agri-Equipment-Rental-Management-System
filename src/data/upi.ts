export const UPI_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
export const PHONE_REGEX = /^[6-9]\d{9}$/;

export function isValidUpiId(upiId: string): boolean {
  const trimmed = upiId.trim();
  if (!trimmed) return false;
  return UPI_REGEX.test(trimmed);
}

export function validateUpiId(upiId: string, required = false): { valid: boolean; message?: string } {
  const trimmed = upiId.trim();
  if (!trimmed) {
    return required
      ? { valid: false, message: 'UPI ID is required (e.g. name@okicici).' }
      : { valid: true };
  }
  if (!UPI_REGEX.test(trimmed)) {
    return {
      valid: false,
      message: 'Enter a valid UPI ID (e.g. ramesh.patel@okicici or 9826012345@ybl).',
    };
  }
  return { valid: true, message: 'Valid UPI ID format.' };
}

/**
 * Partially masks a UPI ID for display, e.g. "jaiswal.farm@okicici" -> "ja****@okicici"
 */
export function maskUpiId(upiId?: string): string {
  if (!upiId) return '—';
  const trimmed = upiId.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '****';
  const handle = trimmed.slice(0, atIndex);
  const bank = trimmed.slice(atIndex);
  const visible = handle.slice(0, Math.min(2, handle.length));
  return `${visible}****${bank}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '').slice(0, 10);
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand('copy');
    el.remove();
    return ok;
  } catch {
    return false;
  }
}
