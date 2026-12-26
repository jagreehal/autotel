<script lang="ts">
  // What happened around the occurrence shown: the user's steps and the failing
  // request's logs, in one list, in the order they happened.
  import type { IssuePayload } from '../../issues';
  import { fetchIssue } from '../issues-client';
  import { timeZoneSignal } from '../store.svelte';
  import { formatClock } from '../timeFormat';

  interface Props {
    fingerprint: string;
    firstSeen: number;
    /** When the occurrence shown happened. */
    lastSeen: number;
  }
  let { fingerprint, firstSeen, lastSeen }: Props = $props();

  let payload = $state<IssuePayload | null>(null);

  $effect(() => {
    let current = true;
    const seen = { start: firstSeen, end: lastSeen };
    void fetchIssue(fingerprint, seen).then((next) => {
      if (current) payload = next;
    });
    return () => (current = false);
  });

  const steps = $derived(
    [
      ...(payload?.breadcrumbs ?? []).map((crumb) => ({
        timestamp: crumb.timestamp,
        label: crumb.category ?? 'step',
        text: crumb.message,
      })),
      ...(payload?.logs ?? []).map((log) => ({
        timestamp: log.timestamp,
        label: (log.severity ?? 'log').toLowerCase(),
        text: log.body,
      })),
    ].sort((a, b) => a.timestamp - b.timestamp),
  );
</script>

{#if steps.length > 0}
  <section aria-label="Around this error">
    <h5 class="text-xs font-semibold text-fg-muted mb-1.5">
      Around this error
    </h5>
    <ol
      class="max-h-60 overflow-auto rounded border border-line divide-y divide-line-subtle bg-surface"
    >
      {#each steps as step, i (i)}
        <li class="flex items-baseline gap-3 px-3 py-1 text-xs font-mono">
          <span class="text-fg-subtle tabular-nums shrink-0"
            >{formatClock(step.timestamp, timeZoneSignal.value)}</span
          >
          <span
            class={step.label === 'error'
              ? 'w-20 shrink-0 truncate text-danger'
              : 'w-20 shrink-0 truncate text-fg-subtle'}>{step.label}</span
          >
          <span class="min-w-0 text-fg at-wrap-anywhere">{step.text}</span>
        </li>
      {/each}
    </ol>
  </section>
{/if}
