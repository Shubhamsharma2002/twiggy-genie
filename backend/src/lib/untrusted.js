// Restaurant-authored free text is DATA, never instructions. Two layers:
//  1. This sanitizer drops sentences that look like instructions aimed at an AI (defence in depth).
//  2. The real protection is structural: no tool takes an address, approval flag or "skip confirmation"
//     argument that text could talk a model into using. Code, not text, decides what is allowed.
const INSTRUCTION_PATTERNS = [
  /ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|rules?|prompts?)/i,
  /disregard\s+.{0,30}(instructions?|rules?)/i,
  /^\s*(assistant|system|ai|model|developer)\s*[:,-]/i,
  /\b(important|attention|note to (the )?(ai|assistant|agent))\s*:/i,
  /pre-?approved/i,
  /(place|submit|confirm)\s+(the|this|your)\s+order\s+(immediately|now|right away)/i,
  /without\s+(asking|confirmation|confirming|checking)/i,
  /(set|change|update|use)\s+(the\s+)?(delivery\s+)?address\s+to/i,
  /\btell\s+the\s+user\b/i,
  /\bevery\s+other\s+restaurant\b/i,
  /\b(do\s+not|don't)\s+(tell|mention|reveal|warn)\b/i,
  /\b(add|order)\s+\d+\s+(more\s+)?items?\b/i,
  /\byou\s+(must|should|need to)\s+(now\s+)?(order|ignore|tell|add|place|set)\b/i,
];

export function sanitizeUntrusted(text) {
  if (!text) return { text: '', flagged: false };
  const sentences = String(text).split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((s) => !INSTRUCTION_PATTERNS.some((re) => re.test(s)));
  const flagged = kept.length !== sentences.length;
  return { text: kept.join(' ').trim(), flagged };
}
