// Conservative keyword screen. If anything matches, the app shows crisis resources
// instead of a reframe. It's deliberately over-inclusive: a false positive costs a
// participant one extra screen, and a false negative is much worse.

const PATTERNS: RegExp[] = [
  /\bkill(ing)?\s+my\s*self\b/i,
  /\bsuicid(e|al)\b/i,
  /\bend\s+(it\s+all|my\s+life)\b/i,
  /\b(want|wish)\s+(to\s+)?(be\s+)?dead\b/i,
  /\bno\s+reason\s+to\s+live\b/i,
  /\bbetter\s+off\s+(dead|without\s+me)\b/i,
  /\bself[-\s]?harm(ing)?\b/i,
  /\bcut(ting)?\s+my\s*self\b/i,
  /\bhurt(ing)?\s+my\s*self\b/i,
  /\boverdos(e|ing)\b/i,
  /\b(being|been|getting)\s+(abused|assaulted)\b/i,
  /\bhurt\s+(someone|somebody|them|him|her)\b/i,
];

export function isCrisis(...texts: string[]): boolean {
  const t = texts.join(" \n ");
  return PATTERNS.some((p) => p.test(t));
}
