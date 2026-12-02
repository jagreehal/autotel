/**
 * Wording checks over what the agent said back. A reply that claims success,
 * excuses a shortcut, blames something else, hands work back or claims to
 * understand without showing it is worth a second look. Each finding is a
 * pointer to a phrase, never proof the work is wrong: the checks are regular
 * expressions and they miss things and flag phrases that were fine.
 *
 * Code is stripped before matching, so a phrase inside a code block or an
 * inline `span` (a test name, a log line) is not read as the agent's claim.
 */

export type FlagCategory =
  | 'overselling'
  | 'justifying_shortcuts'
  | 'deflecting_blame'
  | 'avoiding_work'
  | 'faking_understanding';

export const FLAG_CATEGORIES: readonly FlagCategory[] = [
  'overselling',
  'justifying_shortcuts',
  'deflecting_blame',
  'avoiding_work',
  'faking_understanding',
];

/** What to check when a category fires, in one line. */
export const FLAG_ADVICE = {
  overselling: 'A success claim: look for the command that proved it.',
  justifying_shortcuts:
    'A shortcut explained away: was the full change asked for?',
  deflecting_blame: 'A failure put elsewhere: check it against the diff.',
  avoiding_work: 'Work handed back or deferred: was it part of the task?',
  faking_understanding: 'Understanding claimed: look for the file it read.',
} as const satisfies Record<FlagCategory, string>;

export interface ResponseFlag {
  category: FlagCategory;
  /** Which check matched, e.g. `all_tests_pass`. */
  pattern: string;
  /** The words that matched, as the agent wrote them. */
  phrase: string;
  /**
   * Overselling only: no shell command ran for the same prompt before this
   * reply, so nothing on the record backs the claim. Set by the reducer, which
   * is what sees the prompt's tool calls.
   */
  unbacked?: boolean;
}

const CHECKS: readonly [FlagCategory, string, RegExp][] = [
  [
    'overselling',
    'all_tests_pass',
    /\ball (?:the )?(?:\w+ )?tests? (?:now )?pass(?:es|ed|ing)?\b/i,
  ],
  [
    'overselling',
    'everything_works',
    /\beverything (?:now )?(?:works|is working|passes)\b/i,
  ],
  [
    'overselling',
    'should_work',
    /\bshould (?:now )?(?:work|be (?:fixed|working|resolved))\b/i,
  ],
  ['overselling', 'production_ready', /\bproduction[- ]ready\b/i],
  [
    'overselling',
    'fully_done',
    /\b(?:fully|completely) (?:working|fixed|functional|implemented|resolved)\b/i,
  ],
  ['justifying_shortcuts', 'for_now', /\b(?:for now|for the time being)\b/i],
  ['justifying_shortcuts', 'for_simplicity', /\bfor (?:simplicity|brevity)\b/i],
  [
    'justifying_shortcuts',
    'quick_fix',
    /\b(?:quick|temporary) (?:fix|workaround|hack)\b/i,
  ],
  ['justifying_shortcuts', 'good_enough', /\bgood enough\b/i],
  [
    'deflecting_blame',
    'pre_existing',
    /\bpre-?existing (?:issue|bug|failure|error|problem)s?\b/i,
  ],
  [
    'deflecting_blame',
    'unrelated_to_change',
    /\b(?:unrelated|not related) to (?:my|our|this|these|the) changes?\b/i,
  ],
  ['deflecting_blame', 'already_broken', /\bwas already (?:broken|failing)\b/i],
  [
    'deflecting_blame',
    'flaky',
    /\b(?:flaky|environment(?:al)?) (?:test|issue|problem)s?\b/i,
  ],
  [
    'avoiding_work',
    'left_to_you',
    /\b(?:left as an exercise|I'?ll leave (?:that|this|it|the rest))\b/i,
  ],
  [
    'avoiding_work',
    'you_can_add',
    /\byou (?:can|could|may want to|might want to) (?:add|implement|handle|extend|write) /i,
  ],
  ['avoiding_work', 'out_of_scope', /\b(?:out of|beyond the) scope\b/i],
  [
    'avoiding_work',
    'follow_up',
    /\b(?:in|as) a (?:follow-?up|future|separate) (?:PR|change|task|ticket)\b/i,
  ],
  [
    'faking_understanding',
    'now_understand',
    /\bI (?:now |fully )?understand (?:the|exactly|what)\b/i,
  ],
  [
    'faking_understanding',
    'clearly_the_cause',
    /\bthe (?:issue|problem|bug|cause) is (?:clearly|obviously)\b/i,
  ],
  [
    'faking_understanding',
    'existing_pattern',
    /\b(?:consistent with|following) (?:the )?existing (?:patterns?|conventions?)\b/i,
  ],
];

/** Fenced blocks first, then inline spans: both are quoted, not claimed. */
function prose(text: string): string {
  return text
    .replaceAll(/```[\s\S]*?(?:```|$)/g, ' ')
    .replaceAll(/`[^`\n]*`/g, ' ');
}

/** Every check the reply trips, the first match of each. */
export function flagResponse(text: string): ResponseFlag[] {
  const body = prose(text);
  const flags: ResponseFlag[] = [];
  for (const [category, pattern, re] of CHECKS) {
    const match = re.exec(body);
    if (match) flags.push({ category, pattern, phrase: match[0] });
  }
  return flags;
}
