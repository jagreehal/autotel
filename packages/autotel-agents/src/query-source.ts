/**
 * Which requests are the session's own work. Claude Code tags every model call
 * with `query_source`: the conversation (`repl_main_thread`, `sdk` under
 * `claude -p`), a sub-agent (`agent:*`), or one of its side calls: the
 * session title, the next-prompt suggestion, a web-page summary, a memory
 * extraction, compaction. Side calls cost money but answer no prompt, so a
 * prompt's spend counts the turn alone and the side calls are reported beside
 * it. A request with no `query_source` (opencode, Codex, older Claude Code)
 * is the turn's: nothing says otherwise.
 */

export type CallKind = 'turn' | 'side';

export function callKind(querySource: string | undefined): CallKind {
  if (
    querySource === undefined ||
    querySource === 'sdk' ||
    querySource.startsWith('repl_main_thread') ||
    querySource.startsWith('agent:')
  )
    return 'turn';
  return 'side';
}
