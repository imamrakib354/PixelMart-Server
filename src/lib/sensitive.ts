// Patterns for personal, payment and account data that must never be sent to the AI.
const patterns = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/, // email address
  /(?:\+?88)?[\s-]?01[3-9](?:[\s-]?\d){8}(?!\d)/, // Bangladeshi mobile number
  /\+\d(?:[\s-]?\d){7,}/, // international phone number
  /\d(?:[\s-]?\d){12,18}/, // payment card or bank account number (13 to 19 digits)
  /\b(?:cvv|cvc|otp|pin)\b\D{0,10}\d{3,8}\b/i, // card security code, one-time code or PIN
  /\b(?:password|passcode|pwd)\s*(?:is\b|[:=])\s*\S+/i, // "my password is ..."
  /\beyJ[\w-]+\.[\w-]+/, // JWT
  /\b(?:(?:sk|pk|rk|whsec)_|AIza|AQ\.)[\w-]{16,}/, // API keys
  /\b[0-9a-f]{24}\b/i, // database id of an order, a user or a product
];

/** True when the text clearly holds personal, payment or account data. */
export function hasSensitiveInfo(value: string) {
  // Bangla digits count as normal digits.
  const normal = value
    .normalize("NFKC")
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
  return patterns.some((pattern) => pattern.test(normal));
}
