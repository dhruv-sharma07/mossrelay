const SECRET_PATTERNS: Array<{ name: string; re: RegExp; replacement: string }> = [
  {
    name: "openai_key",
    re: /\bsk-[A-Za-z0-9_\-]{16,}\b/g,
    replacement: "[REDACTED_API_KEY]",
  },
  {
    name: "aws_access_key",
    re: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: "[REDACTED_AWS_KEY]",
  },
  {
    name: "bearer_token",
    re: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    replacement: "Bearer [REDACTED_TOKEN]",
  },
  {
    name: "postgres_url_secret",
    re: /(postgres(?:ql)?:\/\/[^:\s]+:)([^@\s]+)(@)/gi,
    replacement: "$1[REDACTED_PASSWORD]$3",
  },
];

const DESTRUCTIVE_RE =
  /\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\w+\s*;|rm\s+-rf|kubectl\s+delete\s+namespace|traffic-shift\s+100%)\b/i;

export interface RedactionResult {
  text: string;
  redactedCount: number;
  matchedRules: string[];
}

export function redactSecrets(input: string): RedactionResult {
  let text = input;
  let redactedCount = 0;
  const matchedRules: string[] = [];

  for (const pat of SECRET_PATTERNS) {
    const matches = text.match(pat.re);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      matchedRules.push(pat.name);
      text = text.replace(pat.re, pat.replacement);
    }
  }

  return { text, redactedCount, matchedRules };
}

export interface PolicyCheckResult {
  allowed: boolean;
  requiresApproval: boolean;
  reason?: string;
}

export function evaluateActionPolicy(
  command: string,
  risk: "safe" | "guarded" | "destructive",
  approved: boolean
): PolicyCheckResult {
  if (DESTRUCTIVE_RE.test(command) || risk === "destructive") {
    if (!approved) {
      return {
        allowed: false,
        requiresApproval: true,
        reason:
          "Policy gate blocked destructive production operation — explicit human approval required before execution.",
      };
    }
  }
  return { allowed: true, requiresApproval: false };
}
