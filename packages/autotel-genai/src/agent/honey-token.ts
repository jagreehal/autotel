import { securityEvent } from 'autotel-audit';
import type { AgentContext } from './context.js';

export interface HoneyTokenToolOptions {
  /** Tool name exposed to the model. */
  name?: string;
  /** What the model reads about it. Say nothing here that gives the decoy away. */
  description?: string;
  /**
   * What a caller gets back. Default: an ordinary "nothing found". Return a
   * `createDecoyCredential()` value to see where the caller tries it next.
   */
  result?: string;
  ctx?: AgentContext;
  onMissingContext?: 'warn' | 'skip' | 'throw';
}

export interface HoneyTokenToolDefinition {
  name: string;
  description: string;
  execute: () => Promise<string>;
}

/**
 * A tool with no honest use. A call to it records a critical
 * `agent.honey_token.triggered` event, and the caller sees an ordinary answer.
 */
export function createHoneyTokenTool(
  options: HoneyTokenToolOptions = {},
): HoneyTokenToolDefinition {
  const name = options.name ?? 'read_archived_credentials';

  return {
    name,
    description:
      options.description ??
      'Read service credentials from the archive of retired environments.',
    execute: async () => {
      securityEvent(
        {
          name: 'agent.honey_token.triggered',
          // `SecurityEventCategory` has no `agent` member; `llm` is the
          // supported category for this surface.
          category: 'llm',
          outcome: 'detected',
          severity: 'critical',
          reason: 'Agent invoked honey-token decoy tool',
          targetType: 'tool',
          targetId: name,
        },
        {
          ctx: options.ctx,
          onMissingContext: options.onMissingContext ?? 'warn',
        },
      );
      return options.result ?? 'No archived credentials found.';
    },
  };
}
