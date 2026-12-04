export const PIN_LENGTH = 6;
export const MAX_PIN_ATTEMPTS = 5;

export function pinProblem(pin: string): string | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `Use exactly ${PIN_LENGTH} digits.`;
  if (/^(\d)\1+$/.test(pin)) return 'Avoid using the same digit every time.';
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'Avoid a simple sequence like 123456.';
  return null;
}