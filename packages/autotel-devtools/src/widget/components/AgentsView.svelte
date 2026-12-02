<script lang="ts">
  /**
   * Agents tab — observe coding agents (Claude Code, opencode, Codex)
   * from the OpenTelemetry metrics + log events they emit. Session-centric:
   * a sessions list → per-session timeline + rollup, with an aggregate strip
   * across all sessions. Sessions are reconstructed server-side by the
   * `autotel-agents` reducers; this view just renders.
   */
  import {
    Bot,
    Terminal,
    DollarSign,
    Coins,
    Wrench,
    Server,
    Sparkles,
    GitBranch,
    AlertTriangle,
    MessageSquare,
    Eye,
    EyeOff,
    Check,
    X,
    Plug,
    Blocks,
    Webhook,
    Scissors,
    Gauge,
    Flag,
    ChevronRight,
    ChevronDown,
  } from '@lucide/svelte';
  import {
    sortedAgentSessionsSignal,
    selectedAgentSessionSignal,
    agentAggregateSignal,
    agentRepositoriesSignal,
    agentRepositoryFilterSignal,
    selectAgentSession,
  } from '../store.svelte';
  import {
    formatNumber,
    formatDuration,
    formatTimestamp,
    redact,
  } from '../utils';
  import { FLAG_ADVICE, requestChanges } from 'autotel-agents';
  import type {
    AgentEvent,
    AgentSession,
    FlagCategory,
    RequestContents,
    UsageBreakdown,
  } from 'autotel-agents';
  import CopyButton from './CopyButton.svelte';
  import SearchInput from './SearchInput.svelte';

  const launchCommand = 'npx autotel-devtools claude';

  const sessions = $derived(sortedAgentSessionsSignal.value);
  const selected = $derived(selectedAgentSessionSignal.value);
  const agg = $derived(agentAggregateSignal.value);

  // Privacy: prompts are private by default. When text IS present (opt-in
  // capture), keep it masked until the user reveals it, and scrub obvious
  // secrets either way.
  let reveal = $state(false);
  function cost(usd: number): string {
    if (usd === 0) return '$0';
    return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
  }

  // A total over requests that were not all priced is a lower bound, and one
  // over none of them is not a measurement: `$?` rather than a confident `$0`.
  // Same rule as autotel-agents' accountingStatus, inlined for bundle size.
  function spend(usd: number, requests: number, unpriced: number): string {
    if (!unpriced) return cost(usd);
    return unpriced >= requests ? '$?' : `${cost(usd)}+?`;
  }
  const spendOf = (u: UsageBreakdown) =>
    spend(u.costUsd, u.requests, u.unpriced);
  const rollupSpend = (r: AgentSession['rollup']) =>
    spend(r.costUsd, r.apiRequests, r.unpricedRequests);

  const repositories = $derived(agentRepositoriesSignal.value);

  function shortId(id: string): string {
    return id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
  }

  function entries(record: Record<string, number>): [string, number][] {
    return Object.entries(record)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1]);
  }

  // Breakdowns are sorted by spend, not by name: the expensive slice is the one
  // worth reading first, and it is rarely the alphabetical one.
  function usage(
    record: Record<string, UsageBreakdown>,
  ): [string, UsageBreakdown][] {
    return Object.entries(record).sort((a, b) => b[1].costUsd - a[1].costUsd);
  }

  function eventLabel(e: AgentEvent): string {
    switch (e.type) {
      case 'api_request':
        return e.model ?? 'api request';
      case 'api_error':
        return 'api error';
      case 'tool_result':
      case 'tool_decision':
        return e.tool?.name ?? 'tool';
      case 'user_prompt':
        return 'prompt';
      case 'assistant_response':
        return 'reply';
      case 'mcp_connection':
        return e.mcpServerName ?? 'mcp server';
      case 'plugin_loaded':
        return e.pluginName ?? 'plugin';
      case 'hook_execution':
        return e.hookName ?? 'hook';
      default:
        return e.rawEventName;
    }
  }

  function eventDetail(e: AgentEvent): string {
    const parts: string[] = [];
    if (e.type === 'api_request') {
      if (e.costUsd !== undefined) parts.push(cost(e.costUsd));
      const tok = (e.inputTokens ?? 0) + (e.outputTokens ?? 0);
      if (tok > 0) parts.push(`${formatNumber(tok)} tok`);
      if (e.durationMs) parts.push(formatDuration(e.durationMs));
      // What drove the call, when the agent says: a request at high effort or
      // from a named skill reads differently from the same cost without them.
      if (e.effort) parts.push(e.effort);
      if (e.speed) parts.push(e.speed);
      if (e.skillName) parts.push(`skill:${e.skillName}`);
      if (e.agentName) parts.push(`agent:${e.agentName}`);
      // From the response body, when API bodies are exported.
      if (e.stopReason) parts.push(`stop:${e.stopReason}`);
      if (e.thinkingTokens)
        parts.push(`${formatNumber(e.thinkingTokens)} thinking`);
      if (e.toolUses?.length) parts.push(`→ ${e.toolUses.join(', ')}`);
      if (e.requestBytes) parts.push(`${formatNumber(e.requestBytes)} B sent`);
      if (e.callKind === 'side') parts.push(`side:${e.contextLineageId}`);
    } else if (e.type === 'assistant_response') {
      if (e.flags?.length)
        parts.push(e.flags.map((f) => `“${f.phrase}”`).join(' '));
      if (e.responseText)
        parts.push(
          reveal
            ? redact(e.responseText)
            : `${e.responseLength ?? e.responseText.length} chars (hidden)`,
        );
      else if (e.responseLength !== undefined)
        parts.push(`${e.responseLength} chars`);
    } else if (e.type === 'tool_result') {
      if (e.tool?.isMcp && e.tool.mcpServer)
        parts.push(`mcp:${e.tool.mcpServer}`);
      else if (e.tool) parts.push(e.tool.category);
      if (e.success === false) parts.push('failed');
      if (e.durationMs) parts.push(formatDuration(e.durationMs));
    } else if (e.type === 'tool_decision') {
      if (e.tool) parts.push(e.tool.category);
    } else if (e.type === 'user_prompt') {
      if (e.promptText)
        parts.push(
          reveal
            ? redact(e.promptText)
            : `${e.promptLength ?? e.promptText.length} chars (hidden)`,
        );
      else if (e.promptLength !== undefined)
        parts.push(`${e.promptLength} chars`);
    } else if (e.type === 'api_error') {
      if (e.statusCode) parts.push(String(e.statusCode));
      if (e.errorMessage) parts.push(e.errorMessage);
    } else if (e.type === 'mcp_connection') {
      if (e.mcpStatus) parts.push(e.mcpStatus);
      if (e.mcpTransport) parts.push(e.mcpTransport);
      if (e.durationMs) parts.push(formatDuration(e.durationMs));
    } else if (e.type === 'plugin_loaded') {
      if (e.pluginVersion) parts.push(`v${e.pluginVersion}`);
    } else if (e.type === 'hook_execution') {
      if (e.hookBlocked) parts.push(`${e.hookBlocked} blocked`);
      if (e.hookErrored) parts.push(`${e.hookErrored} errored`);
    }
    return parts.join(' · ');
  }

  function rollupTotalTokens(s: AgentSession): number {
    return s.rollup.inputTokens + s.rollup.outputTokens;
  }

  // Timeline filters, built from what this session actually contains: one
  // chip per event type present (with its count), plus free text over the
  // label and detail columns. Empty selection means every type.
  let timelineTypes = $state(new Set<string>());
  let timelineQuery = $state('');
  const timelineTypeCounts = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const e of selected?.timeline ?? [])
      counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  });
  function toggleTimelineType(type: string) {
    const next = new Set(timelineTypes);
    if (!next.delete(type)) next.add(type);
    timelineTypes = next;
  }
  // newest events first, filtered, then capped so a long session stays responsive
  const timeline = $derived.by(() => {
    if (!selected) return [];
    const present = new Set(timelineTypeCounts.map(([t]) => t));
    const types = [...timelineTypes].filter((t) => present.has(t));
    const q = timelineQuery.trim().toLowerCase();
    return [...selected.timeline]
      .reverse()
      .filter(
        (e) =>
          (types.length === 0 || types.includes(e.type)) &&
          (!q ||
            e.type.includes(q) ||
            `${eventLabel(e)} ${eventDetail(e)}`.toLowerCase().includes(q)),
      )
      .slice(0, 200);
  });
  const sessionTools = $derived(
    selected
      ? Object.values(selected.rollup.tools).sort((a, b) => b.count - a.count)
      : [],
  );

  // Runtime environment: MCP server connections, loaded plugins, hook runs —
  // modeled from mcp_server_connection / plugin_loaded / hook_execution events.
  const mcpConns = $derived(
    selected ? Object.values(selected.rollup.mcpConnections) : [],
  );
  const plugins = $derived(
    selected ? Object.values(selected.rollup.plugins) : [],
  );
  const hooks = $derived(selected?.rollup.hooks);

  // Context resets, keyed by the api_request they were detected at, so the
  // timeline can mark the boundary in place. Inferred from token-count
  // discontinuities — see `autotel-agents/compaction`.
  const compactions = $derived(selected?.rollup.compactions ?? []);
  /** A stop the agent did not choose: the output limit, or a refusal. */
  const CUT_SHORT = new Set([
    'max_tokens',
    'refusal',
    'model_context_window_exceeded',
  ]);
  /**
   * What the response bodies said, as chips. Empty unless API bodies are
   * exported. Stop reasons come first, most frequent first.
   */
  const bodyFacts = $derived.by((): [string, boolean][] => {
    const r = selected?.rollup;
    if (!r) return [];
    const facts: [string, boolean][] = Object.entries(r.stopReasons)
      .sort(([, x], [, y]) => y - x)
      .map(([reason, n]) => [`${reason} ${n}`, CUT_SHORT.has(reason)]);
    if (r.thinkingTokens)
      facts.push([`${formatNumber(r.thinkingTokens)} thinking`, false]);
    if (r.cacheWrite1hTokens + r.cacheWrite5mTokens)
      facts.push([
        `cache written ${formatNumber(r.cacheWrite1hTokens)} 1h / ${formatNumber(r.cacheWrite5mTokens)} 5m`,
        false,
      ]);
    if (r.largestRequestBytes)
      facts.push([
        `largest request ${formatNumber(r.largestRequestBytes)} B`,
        false,
      ]);
    return facts;
  });
  const compactionAt = $derived(
    new Map(compactions.map((c) => [c.atEventId, c])),
  );
  const droppedTokens = $derived(
    compactions.reduce((sum, c) => sum + c.droppedTokens, 0),
  );
  // Replies that tripped a wording check, newest first.
  const flagged = $derived(
    (selected?.timeline ?? [])
      .filter((e) => e.flags?.length)
      .reverse()
      .slice(0, 50),
  );
  const flagLabel = (category: FlagCategory) => category.replaceAll('_', ' ');

  // Each request's fixed context against the previous request on the same
  // conversation (lineage), so a system-prompt or tool change between two
  // turns reads as a change, not two unrelated sizes.
  const previousRequest = $derived.by(() => {
    const previous = new Map<string, RequestContents>();
    const last = new Map<string, RequestContents>();
    // Event time, not arrival: a request that arrives late must not read as
    // the successor of the ones after it.
    const byTime = [...(selected?.timeline ?? [])].sort(
      (a, b) => a.timestamp - b.timestamp,
    );
    for (const e of byTime) {
      if (e.type !== 'api_request' || !e.request) continue;
      const lineage = e.contextLineageId ?? '';
      const before = last.get(lineage);
      if (before) previous.set(e.id, before);
      last.set(lineage, e.request);
    }
    return previous;
  });

  let expanded = $state(new Set<string>());
  function toggleExpanded(id: string) {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    expanded = next;
  }
  const expandable = (e: AgentEvent) =>
    Boolean(
      e.request?.added?.length ||
      (e.type === 'api_request' && e.requestBytes && !e.request) ||
      e.responseText ||
      e.toolInput,
    );

  const hasEnv = $derived(
    mcpConns.length > 0 ||
      plugins.length > 0 ||
      (hooks !== undefined && hooks.runs > 0),
  );
</script>

<!-- One aggregate-strip chip: leading icon + text, coloured by `tone`. -->
{#snippet chip(icon: typeof Bot, text: string, tone: string)}
  {@const Icon = icon}
  <span class="flex items-center gap-1 px-2 py-1 bg-subtle rounded-md {tone}">
    <Icon size={12} />{text}
  </span>
{/snippet}

<div class="flex flex-col h-full">
  <div class="flex items-center justify-between p-4 pb-3 border-b border-line">
    <h3 class="text-sm font-semibold flex items-center gap-2 text-fg">
      <Bot size={16} class="text-violet-500" />
      Agents
      {#if sessions.length > 0}
        <span
          class="ml-1 px-2 py-0.5 text-xs font-medium bg-violet-100 text-violet-700 rounded-full"
        >
          {sessions.length}
        </span>
      {/if}
    </h3>
  </div>

  {#if sessions.length === 0}
    <!-- Empty state: one command to a live agent view -->
    <div
      class="flex-1 flex flex-col items-center justify-center text-center gap-4 px-6"
    >
      <Bot size={40} class="text-fg-muted opacity-40" />
      <div class="max-w-md">
        <p class="text-sm font-medium text-fg">
          Waiting for coding-agent telemetry
        </p>
        <p class="text-xs text-fg-muted mt-1.5">
          Launch Claude Code wired to this receiver and its sessions, tokens,
          cost, tool, MCP, sub-agent &amp; skill usage will appear here.
        </p>
      </div>
      <div
        class="flex items-center gap-2 bg-subtle border border-line rounded-md px-3 py-2 font-mono text-xs text-fg"
      >
        <Terminal size={13} class="text-fg-muted flex-shrink-0" />
        <span>{launchCommand}</span>
        <CopyButton value={launchCommand} label="Copy launch command" />
      </div>
      <p class="text-[11px] text-fg-muted/80 max-w-md">
        Uses OTLP <span class="font-mono">http/protobuf</span> on
        <span class="font-mono">:4318</span>. Standard OTLP/gRPC exporters can
        connect on <span class="font-mono">:4317</span>.
      </p>
    </div>
  {:else}
    <!-- Aggregate strip -->
    <div class="flex flex-wrap gap-2 p-3 border-b border-line text-xs">
      <span
        class="flex items-center gap-1 px-2 py-1 bg-subtle rounded-md text-fg"
      >
        <DollarSign size={12} class="text-emerald-500" />{spend(
          agg.costUsd,
          agg.apiRequests,
          agg.unpricedRequests,
        )}
      </span>
      <span
        class="flex items-center gap-1 px-2 py-1 bg-subtle rounded-md text-fg"
      >
        <Coins size={12} class="text-amber-500" />
        {formatNumber(agg.inputTokens)} in / {formatNumber(agg.outputTokens)} out
      </span>
      <span
        class="flex items-center gap-1 px-2 py-1 bg-subtle rounded-md text-fg"
      >
        <Check size={12} class="text-emerald-500" />{agg.accepted}
        <X size={12} class="text-red-500 ml-1" />{agg.rejected}
      </span>
      {#if agg.apiErrors > 0}
        <span
          class="flex items-center gap-1 px-2 py-1 bg-subtle rounded-md text-red-600"
        >
          <AlertTriangle size={12} />{agg.apiErrors} errors
        </span>
      {/if}
      {#each entries(agg.toolCategories) as [cat, n] (cat)}
        {@render chip(Wrench, `${cat} ${n}`, 'text-fg-muted')}
      {/each}
      {#each entries(agg.mcpServers) as [srv, n] (srv)}
        {@render chip(Server, `mcp:${srv} ${n}`, 'text-sky-600')}
      {/each}
      {#each entries(agg.subAgents) as [type, n] (type)}
        {@render chip(Bot, `${type} ${n}`, 'text-violet-600')}
      {/each}
      {#each entries(agg.skills) as [name, n] (name)}
        {@render chip(Sparkles, `${name} ${n}`, 'text-fuchsia-600')}
      {/each}
      {#each usage(agg.byEffort) as [effort, u] (effort)}
        {@render chip(Gauge, `${effort} ${spendOf(u)}`, 'text-amber-600')}
      {/each}
      {#each usage(agg.bySkill) as [name, u] (name)}
        {@render chip(Sparkles, `${name} ${spendOf(u)}`, 'text-fuchsia-600')}
      {/each}
      {#each usage(agg.byAgent) as [name, u] (name)}
        {@render chip(Bot, `${name} ${spendOf(u)}`, 'text-violet-600')}
      {/each}
      {#each usage(agg.byModel) as [model, u] (model)}
        <span class="px-2 py-1 bg-subtle rounded-md text-fg-muted font-mono"
          >{model} ×{u.requests}
          {spendOf(u)}</span
        >
      {/each}
    </div>

    <div class="flex-1 flex min-h-0">
      <!-- Sessions list -->
      <div class="w-64 flex-shrink-0 overflow-y-auto border-r border-line">
        {#if repositories.length > 0}
          <select
            class="w-full px-3 py-1.5 border-b border-line bg-transparent text-xs text-fg"
            aria-label="Filter sessions by repository"
            value={repositories.includes(
              agentRepositoryFilterSignal.value ?? '',
            )
              ? agentRepositoryFilterSignal.value
              : ''}
            onchange={(e) =>
              (agentRepositoryFilterSignal.value =
                e.currentTarget.value || null)}
          >
            <option value="">All repositories</option>
            {#each repositories as repo (repo)}
              <option value={repo}>{repo}</option>
            {/each}
          </select>
        {/if}
        {#each sessions as s (s.id)}
          <button
            class="w-full text-left px-3 py-2.5 border-b border-line hover:bg-subtle transition-colors {selected?.id ===
            s.id
              ? 'bg-subtle'
              : ''}"
            onclick={() => selectAgentSession(s.id)}
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-xs text-fg truncate"
                >{shortId(s.id)}</span
              >
              <span class="text-[11px] text-fg-muted truncate"
                >{s.repository ? `${s.repository.name} · ` : ''}{s.agent}</span
              >
            </div>
            <div class="flex items-center gap-2 mt-1 text-[11px] text-fg-muted">
              <span>{rollupSpend(s.rollup)}</span>
              <span>·</span>
              <span>{formatNumber(rollupTotalTokens(s))} tok</span>
              <span>·</span>
              <span>{formatDuration(s.lastSeen - s.firstSeen)}</span>
            </div>
          </button>
        {/each}
      </div>

      <!-- Session detail -->
      <div class="flex-1 overflow-y-auto min-w-0">
        {#if selected}
          <!-- Rollup header -->
          <div class="p-3 border-b border-line">
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-xs text-fg">{selected.id}</span>
              {#if selected.terminal || selected.appVersion}
                <span class="text-[11px] text-fg-muted">
                  {selected.terminal ?? ''}{selected.appVersion
                    ? ` · v${selected.appVersion}`
                    : ''}
                </span>
              {/if}
            </div>
            <div class="flex flex-wrap gap-2 mt-2 text-[11px]">
              <span class="px-2 py-0.5 bg-subtle rounded text-fg"
                >{rollupSpend(selected.rollup)}
                {#if selected.rollup.costEstimatedUsd > 0}
                  <span class="text-amber-500" title="includes estimated cost"
                    >~</span
                  >
                {/if}
              </span>
              <span class="px-2 py-0.5 bg-subtle rounded text-fg"
                >{formatNumber(selected.rollup.inputTokens)} in / {formatNumber(
                  selected.rollup.outputTokens,
                )} out</span
              >
              <span class="px-2 py-0.5 bg-subtle rounded text-fg"
                >{selected.rollup.apiRequests} req</span
              >
              {#if selected.rollup.sideCalls.requests > 0}
                <!-- Side calls are in the session's total, not in any
                     prompt's: the title, suggestions and summaries Claude
                     Code runs on its own. -->
                <span
                  class="px-2 py-0.5 bg-subtle rounded text-fg-muted"
                  title={`Side calls by source: ${Object.entries(
                    selected.rollup.byQuerySource,
                  )
                    .map(([source, u]) => `${source} ×${u.requests}`)
                    .join(', ')}`}
                  >{selected.rollup.sideCalls.requests} side call{selected
                    .rollup.sideCalls.requests === 1
                    ? ''
                    : 's'} · {spendOf(selected.rollup.sideCalls)}</span
                >
              {/if}
              {#if selected.rollup.flaggedResponses > 0}
                <span
                  class="px-2 py-0.5 rounded bg-amber-100 text-amber-700 flex items-center gap-1"
                  title="Replies whose wording tripped a check: a pointer, not proof"
                >
                  <Flag size={11} />{selected.rollup.flaggedResponses} flagged of
                  {selected.rollup.responses}
                </span>
              {/if}
              {#if compactions.length > 0}
                <!-- Not an error tone: compaction is the agent working
                     correctly. It bounds what the record can prove, so it
                     reads like a caveat, not a failure. -->
                <span
                  class="px-2 py-0.5 bg-subtle rounded text-fg-muted flex items-center gap-1 border border-line"
                  title="Context was replaced by a summary — inferred from token counts, not reported by the agent"
                >
                  <Scissors size={11} />{compactions.length} context reset{compactions.length >
                  1
                    ? 's'
                    : ''} · {formatNumber(droppedTokens)} tokens
                </span>
              {/if}
              <span
                class="px-2 py-0.5 bg-subtle rounded text-fg flex items-center gap-1"
              >
                <MessageSquare size={11} />{selected.rollup.prompts}
              </span>
              {#if selected.rollup.linesAdded || selected.rollup.linesRemoved}
                <span
                  class="px-2 py-0.5 bg-subtle rounded text-fg flex items-center gap-1"
                >
                  <GitBranch size={11} />+{selected.rollup
                    .linesAdded}/-{selected.rollup.linesRemoved}
                </span>
              {/if}
              {#if selected.rollup.commits}
                <span class="px-2 py-0.5 bg-subtle rounded text-fg"
                  >{selected.rollup.commits} commits</span
                >
              {/if}
            </div>
            {#if bodyFacts.length > 0}
              <!-- Read from the response bodies (--log-api-bodies). -->
              <div class="flex flex-wrap gap-2 mt-2 text-[11px]">
                {#each bodyFacts as [text, warn] (text)}
                  <span
                    class="px-2 py-0.5 rounded {warn
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-subtle text-fg'}">{text}</span
                  >
                {/each}
              </div>
            {/if}
          </div>

          <!-- Flagged replies -->
          {#if flagged.length > 0}
            <div class="p-3 border-b border-line">
              <div
                class="text-[11px] font-semibold text-fg-muted uppercase mb-2"
              >
                Flagged replies
              </div>
              <div class="flex flex-col gap-1">
                {#each flagged as e (e.id)}
                  {#each e.flags ?? [] as f (f.pattern)}
                    <div
                      class="flex items-center gap-2 text-xs"
                      title={FLAG_ADVICE[f.category]}
                    >
                      <span class="text-fg-muted tabular-nums flex-shrink-0"
                        >{formatTimestamp(e.timestamp)}</span
                      >
                      <span
                        class="px-1.5 py-0.5 rounded text-[10px] flex-shrink-0 bg-amber-100 text-amber-700"
                        >{flagLabel(f.category)}</span
                      >
                      <span class="text-fg truncate">“{f.phrase}”</span>
                      {#if f.unbacked}
                        <span
                          class="ml-auto flex-shrink-0 text-[10px] text-red-600"
                          title="No shell command ran for this prompt before the reply"
                          >nothing ran</span
                        >
                      {/if}
                    </div>
                  {/each}
                {/each}
              </div>
            </div>
          {/if}

          <!-- Per-tool breakdown -->
          {#if sessionTools.length > 0}
            <div class="p-3 border-b border-line">
              <div
                class="text-[11px] font-semibold text-fg-muted uppercase mb-2"
              >
                Tools &amp; MCP
              </div>
              <div class="flex flex-col gap-1">
                {#each sessionTools as t (t.name)}
                  <div class="flex items-center justify-between text-xs">
                    <span
                      class="font-mono text-fg truncate flex items-center gap-1.5"
                    >
                      {#if t.isMcp}<Server
                          size={11}
                          class="text-sky-500"
                        />{/if}
                      {#if t.category === 'subagent'}<Bot
                          size={11}
                          class="text-violet-500"
                        />{/if}
                      {#if t.category === 'skill'}<Sparkles
                          size={11}
                          class="text-fuchsia-500"
                        />{/if}
                      {t.name}
                    </span>
                    <span
                      class="text-fg-muted flex items-center gap-2 flex-shrink-0"
                    >
                      <span>×{t.count}</span>
                      {#if t.failures > 0}<span class="text-red-500"
                          >{t.failures} fail</span
                        >{/if}
                      {#if t.totalDurationMs > 0}<span
                          >{formatDuration(t.totalDurationMs)}</span
                        >{/if}
                      {#if t.contextTokens > 0}<span
                          title="Context this tool's results added"
                          >+{formatNumber(t.contextTokens)} tok</span
                        >{/if}
                    </span>
                  </div>
                {/each}
              </div>
            </div>
          {/if}

          <!-- Runtime environment: MCP servers, plugins, hooks -->
          {#if hasEnv}
            <div class="p-3 border-b border-line">
              <div
                class="text-[11px] font-semibold text-fg-muted uppercase mb-2"
              >
                Runtime environment
              </div>
              <div class="flex flex-col gap-1">
                {#each mcpConns as m (m.name)}
                  <div class="flex items-center justify-between text-xs">
                    <span
                      class="font-mono text-fg truncate flex items-center gap-1.5"
                    >
                      <Plug size={11} class="text-sky-500 flex-shrink-0" />
                      {m.name}
                    </span>
                    <span
                      class="text-fg-muted flex items-center gap-2 flex-shrink-0"
                    >
                      <span
                        class="w-1.5 h-1.5 rounded-full {m.connected
                          ? 'bg-emerald-500'
                          : 'bg-fg-subtle'}"
                        title={m.connected ? 'connected' : 'disconnected'}
                      ></span>
                      {#if m.transport}<span>{m.transport}</span>{/if}
                      {#if m.disconnects > 0}<span
                          >{m.connects}↑/{m.disconnects}↓</span
                        >{/if}
                    </span>
                  </div>
                {/each}
                {#each plugins as p (p.name)}
                  <div class="flex items-center justify-between text-xs">
                    <span
                      class="font-mono text-fg truncate flex items-center gap-1.5"
                    >
                      <Blocks
                        size={11}
                        class="text-fuchsia-500 flex-shrink-0"
                      />
                      {p.name}
                    </span>
                    {#if p.version}<span class="text-fg-muted flex-shrink-0"
                        >v{p.version}</span
                      >{/if}
                  </div>
                {/each}
                {#if hooks && hooks.runs > 0}
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-mono text-fg flex items-center gap-1.5">
                      <Webhook size={11} class="text-amber-500 flex-shrink-0" />
                      hooks
                    </span>
                    <span
                      class="text-fg-muted flex items-center gap-2 flex-shrink-0"
                    >
                      <span>×{hooks.runs}</span>
                      {#if hooks.blocked > 0}<span class="text-amber-600"
                          >{hooks.blocked} blocked</span
                        >{/if}
                      {#if hooks.errored > 0}<span class="text-red-500"
                          >{hooks.errored} err</span
                        >{/if}
                    </span>
                  </div>
                {/if}
              </div>
            </div>
          {/if}

          <!-- Timeline -->
          <div class="p-3">
            <div class="flex items-center justify-between mb-2">
              <div class="text-[11px] font-semibold text-fg-muted uppercase">
                Timeline
              </div>
              <button
                class="flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg"
                onclick={() => (reveal = !reveal)}
                title="Reveal / hide captured prompt, reply and context text"
              >
                {#if reveal}<EyeOff size={12} />Hide text{:else}<Eye
                    size={12}
                  />Reveal text{/if}
              </button>
            </div>
            {#if timelineTypeCounts.length > 0}
              <div class="flex flex-wrap items-center gap-1 mb-2">
                {#if timelineTypeCounts.length > 1}
                  {#each timelineTypeCounts as [type, n] (type)}
                    <button
                      type="button"
                      aria-pressed={timelineTypes.has(type)}
                      onclick={() => toggleTimelineType(type)}
                      class="px-1.5 py-0.5 rounded text-[10px] border transition-colors {timelineTypes.has(
                        type,
                      )
                        ? 'bg-accent/10 text-accent border-accent/40'
                        : 'bg-subtle text-fg-muted border-transparent hover:border-line'}"
                      >{type} <span class="opacity-70">{n}</span></button
                    >
                  {/each}
                {/if}
                <SearchInput
                  bind:value={timelineQuery}
                  placeholder="Filter events…"
                  ariaLabel="Filter timeline events"
                  class="relative ml-auto w-44"
                  inputClass="border-line focus:border-line py-0.5 text-[11px]"
                />
              </div>
            {/if}
            <div class="flex flex-col gap-1">
              {#if timeline.length === 0}
                <div class="py-3 text-center text-xs text-fg-subtle">
                  No events match.
                </div>
              {/if}
              {#each timeline as e (e.id)}
                {@const reset = compactionAt.get(e.id)}
                {#if reset}
                  <!-- Newest-first, so everything BELOW this line is what the
                       agent no longer had in context when it continued. -->
                  <div
                    class="flex items-center gap-2 my-1 text-[11px] {reset.confidence ===
                    'likely'
                      ? 'text-fg-muted'
                      : 'text-fg-muted/70'}"
                  >
                    <Scissors size={11} class="flex-shrink-0" />
                    <span class="whitespace-nowrap"
                      >{formatNumber(reset.droppedTokens)} tokens left the agent's
                      context · {reset.confidence}</span
                    >
                    <span
                      class="flex-1 border-t border-dashed {reset.confidence ===
                      'likely'
                        ? 'border-line'
                        : 'border-line/60'}"
                    ></span>
                  </div>
                {/if}
                {@const canExpand = expandable(e)}
                {@const open = canExpand && expanded.has(e.id)}
                <div
                  class="flex items-center gap-2 text-xs py-1 border-b border-line/50"
                >
                  {#if canExpand}
                    <button
                      type="button"
                      class="flex-shrink-0 text-fg-muted hover:text-fg"
                      aria-expanded={open}
                      aria-label="Show what this event carried"
                      onclick={() => toggleExpanded(e.id)}
                    >
                      {#if open}<ChevronDown size={12} />{:else}<ChevronRight
                          size={12}
                        />{/if}
                    </button>
                  {:else}
                    <span class="w-3 flex-shrink-0"></span>
                  {/if}
                  <span class="text-fg-muted tabular-nums flex-shrink-0"
                    >{formatTimestamp(e.timestamp)}</span
                  >
                  <span
                    class="px-1.5 py-0.5 rounded text-[10px] flex-shrink-0 {e.type ===
                    'api_error'
                      ? 'bg-red-100 text-red-700'
                      : e.decision === 'reject'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-subtle text-fg-muted'}">{e.type}</span
                  >
                  <span class="text-fg truncate">{eventLabel(e)}</span>
                  <span class="text-fg-muted truncate ml-auto text-right"
                    >{eventDetail(e)}</span
                  >
                </div>
                {#if open}
                  {@const changes = requestChanges(
                    previousRequest.get(e.id),
                    e.request,
                  )}
                  <div
                    class="ml-5 mb-1 p-2 bg-subtle rounded text-[11px] flex flex-col gap-1"
                  >
                    {#if e.type === 'api_request' && e.requestBytes && !e.request}
                      <span class="text-fg-muted"
                        >{formatNumber(e.requestBytes)} B sent: past the 60 KB Claude
                        Code exports, so its contents are not available.</span
                      >
                    {/if}
                    {#if changes.length > 0}
                      <span class="text-amber-700"
                        >Changed since the previous request: {changes.join(
                          ', ',
                        )}</span
                      >
                    {/if}
                    {#if e.request?.added?.length}
                      <span class="text-fg-muted">Added to the context:</span>
                      {#each e.request.added as block, i (i)}
                        <div class="flex items-start gap-2">
                          <span
                            class="px-1.5 py-0.5 rounded text-[10px] flex-shrink-0 {block.isError
                              ? 'bg-red-100 text-red-700'
                              : 'bg-surface text-fg-muted'}">{block.kind}</span
                          >
                          <span class="text-fg-muted flex-shrink-0 tabular-nums"
                            >{formatNumber(block.chars)} chars</span
                          >
                          {#if reveal && block.text}
                            <span
                              class="text-fg font-mono whitespace-pre-wrap break-all line-clamp-6"
                              >{redact(block.text)}</span
                            >
                          {/if}
                        </div>
                      {/each}
                    {/if}
                    {#if e.toolInput}
                      <span class="font-mono text-fg break-all"
                        >{reveal ? redact(e.toolInput) : 'input hidden'}</span
                      >
                    {/if}
                    {#if e.responseText}
                      {#if reveal}
                        <span class="text-fg whitespace-pre-wrap"
                          >{redact(e.responseText)}</span
                        >
                      {:else}
                        <span class="text-fg-muted">Reply hidden.</span>
                      {/if}
                      {#each e.flags ?? [] as f (f.pattern)}
                        <span class="text-amber-700"
                          >{flagLabel(f.category)}: “{f.phrase}” · {FLAG_ADVICE[
                            f.category
                          ]}</span
                        >
                      {/each}
                    {/if}
                  </div>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
