<script lang="ts">
  import type { FlagCohort } from '../../feature-flags';
  import {
    connectionUrlSignal,
    timeWindowSignal,
    openSpanInWaterfall,
  } from '../store.svelte';
  import { httpBaseFromWsUrl } from '../source-client';
  import { resolveWindow, toQueryWindow } from '../timeWindow';

  let rows = $state<FlagCohort[]>([]);
  let status = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
  let message = $state('');
  let truncated = $state(false);
  let request: AbortController | undefined;
  $effect(() => {
    // A result belongs to the connection and window that produced it.
    void connectionUrlSignal.value;
    void timeWindowSignal.value;
    request?.abort();
    status = 'idle';
    rows = [];
    return () => request?.abort();
  });

  async function load() {
    const connection = connectionUrlSignal.value;
    if (!connection) {
      status = 'error';
      message = 'Connect to devtools to compare flag decisions.';
      return;
    }
    request?.abort();
    const current = new AbortController();
    request = current;
    status = 'loading';
    const params = new URLSearchParams();
    const window = toQueryWindow(
      resolveWindow(timeWindowSignal.value, Date.now()),
    );
    if (window) {
      params.set('start', String(window.start));
      params.set('end', String(window.end));
    }
    try {
      const response = await fetch(
        `${httpBaseFromWsUrl(connection)}/api/analysis/flags?${params}`,
        { signal: current.signal },
      );
      if (!response.ok)
        throw new Error(
          `Flag comparison failed (${response.status}). Try again.`,
        );
      const report: { rows: FlagCohort[]; truncated: boolean } =
        await response.json();
      if (current.signal.aborted) return;
      rows = report.rows;
      truncated = report.truncated;
      status = 'ready';
    } catch (cause) {
      if (current.signal.aborted) return;
      message =
        cause instanceof Error
          ? cause.message
          : 'Flag comparison failed. Try again.';
      status = 'error';
    }
  }
  const answer = (row: FlagCohort) =>
    row.variant ??
    (row.value === undefined ? 'unavailable' : JSON.stringify(row.value));
</script>

<section
  class="border-b border-line px-4 py-3"
  aria-label="Feature flag comparisons"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h4 class="text-xs font-medium text-fg">Feature flag decisions</h4>
    <button
      class="rounded border border-line px-2 py-1 text-xs text-fg hover:bg-subtle disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      onclick={load}
      disabled={status === 'loading'}
    >
      {status === 'loading' ? 'Loading decisions…' : 'Compare flag decisions'}
    </button>
  </div>
  <p class="mt-1 text-[11px] text-fg-muted">
    Error rate and p95 come from the spans that made each decision.
  </p>
  {#if status === 'error'}
    <p class="mt-2 text-xs text-danger" role="alert">{message}</p>
  {:else if status === 'ready'}
    {#if truncated}<p class="mt-2 text-xs text-warning">
        Limited to 20,000 evaluations. Narrow the window.
      </p>{/if}
    {#if rows.length === 0}
      <p class="mt-2 text-xs text-fg-muted">
        No flag decisions in this window. Record them with recordFeatureFlag and
        export logs.
      </p>
    {:else}
      <div class="mt-2 max-h-64 overflow-auto">
        <table class="w-full min-w-[600px] text-left text-xs">
          <caption class="sr-only"
            >Flag answers and correlated span outcomes</caption
          >
          <thead class="text-fg-muted"
            ><tr>
              <th scope="col" class="py-1 pr-3 font-medium">Flag / service</th>
              <th scope="col" class="py-1 pr-3 font-medium">Answer</th>
              <th scope="col" class="py-1 pr-3 font-medium"
                >Evaluations / spans</th
              >
              <th scope="col" class="py-1 pr-3 font-medium">Error rate</th>
              <th scope="col" class="py-1 pr-3 font-medium">p95</th>
              <th scope="col" class="py-1 font-medium">Evidence</th>
            </tr></thead
          >
          <tbody
            >{#each rows as row}
              <tr class="border-t border-line-subtle">
                <td class="py-2 pr-3"
                  ><span class="font-mono">{row.key}</span><span
                    class="block text-fg-muted"
                    >{row.service || 'unknown service'}</span
                  ></td
                >
                <td class="py-2 pr-3 font-mono"
                  >{answer(row)}{#if row.reason}<span
                      class="block text-fg-muted">{row.reason}</span
                    >{/if}</td
                >
                <td class="py-2 pr-3 tabular-nums"
                  >{row.evaluations} / {row.spans}</td
                >
                <td class="py-2 pr-3 tabular-nums"
                  >{row.errorRate === null
                    ? 'unknown'
                    : `${(row.errorRate * 100).toFixed(1)}%`}</td
                >
                <td class="py-2 pr-3 tabular-nums"
                  >{row.p95Ms === null
                    ? 'unknown'
                    : `${row.p95Ms.toFixed(1)} ms`}</td
                >
                <td class="py-2"
                  >{#if row.traceIds[0]}<button
                      class="text-accent underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                      onclick={() => openSpanInWaterfall(row.traceIds[0])}
                      >Open trace</button
                    >{:else}<span class="text-fg-muted">No trace</span>{/if}</td
                >
              </tr>
            {/each}</tbody
          >
        </table>
      </div>
    {/if}
  {/if}
</section>
