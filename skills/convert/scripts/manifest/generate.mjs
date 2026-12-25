// The secrets that the panel creates at the first installation.
import { randomBytes, randomInt, randomUUID } from "node:crypto";

// 16 random characters or bytes cannot be guessed.
export const shortestSecret = 16;
export const longestSecret = 128;

const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Creates a new secret in the wanted form. */
export function generated({ type, length, bytes }) {
  switch (type) {
    case "password":
      return password(length);
    case "hex":
    case "base64":
      return randomBytes(bytes).toString(type);
    default:
      return randomUUID();
  }
}

/** Returns how long such a secret is, or 0 if the manifest describes none. */
export function generatedLength({ type, length, bytes }) {
  const size = type === "password" ? length : bytes;
  if (type === "uuid") return 36;
  if (size < shortestSecret || size > longestSecret) return 0;
  return { password: length, hex: 2 * bytes, base64: 4 * Math.ceil(bytes / 3) }[type] ?? 0;
}

// Some services insist on a lowercase letter, an uppercase letter, and a digit.
function password(length) {
  for (;;) {
    const result = Array.from({ length }, () => letters[randomInt(letters.length)]).join("");
    if (/[a-z]/.test(result) && /[A-Z]/.test(result) && /[0-9]/.test(result)) return result;
  }
}
