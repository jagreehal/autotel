<script lang="ts">
  /**
   * Web Vitals: how each page felt to load, and what the browser blames.
   *
   * Read from the store, every page of it, so the medians describe the window
   * asked for and not whatever the live tail still holds.
   */
  import { Gauge } from '@lucide/svelte';
  import {
    logsSignal,
    openSpanInWaterfall,
    setSelectedTab,
    setSelectedTrace,
    timeWindowSignal,
    timeZoneSignal,
  } from '../store.svelte';
  import { followLogs } from '../followLogs.svelte';
  import { resolveWindow, toQueryWindow } from '../timeWindow';
  import { formatClock } from '../timeFormat';
  import { cn } from '../utils/cn';
  import type { LogData } from '../types';
  import {
    formatVital,
    groupWebVitals,
    median,
    rateVital,
    VITALS,
    VITAL_NAMES,
    type VitalName,
    type VitalRating,
    type VitalSample,
  } from '../utils/webVitals';
  import TimeWindowPicker from './TimeWindowPicker.svelte';

  let logs = $state.raw<LogData[] | null>(null);
  let failed = $state(false);
  let selected = $state<{ page: string; name: VitalName } | null>(null);

  followLogs({
    request: () => ({
      query: '"browser.web_vital.name" != NULL',
      window: toQueryWindow(resolveWindow(timeWindowSignal.value, Date.now())),
    }),
    liveIds: () =>
      logsSignal.value
        .filter((log) => log.attributes?.['browser.web_vital.name'])
        .map((log) => log.id)
        .join(),
    onRead: (found) => {
      failed = !found;
      if (found) logs = found;
    },
  });

  const pages = $derived(groupWebVitals(logs ?? []));
  const samples = $derived(
    selected
      ? pages.find((entry) => entry.page === selected?.page)?.samples[
          selected.name
        ]
      : undefined,
  );

  const TONE = {
    good: 'text-success',
    'needs improvement': 'text-warning',
    poor: 'text-danger',
  } satisfies Record<VitalRating, string>;

  function openTrace(sample: VitalSample) {
    if (!sample.traceId) return;
    if (sample.spanId) openSpanInWaterfall(sample.traceId, sample.spanId);
    else {
      setSelectedTrace(sample.traceId);
      setSelectedTab('traces');
    }
  }
</script>

{#snippet cell(page: string, name: VitalName, found: VitalSample[] | undefined)}
  {#if found}
    {@const value = median(found)}
    {@const rating = rateVital(name, value)}
    {@const isSelected = selected?.page === page && selected.name === name}
    <button
      type="button"
      aria-pressed={isSelected}
      onclick={() => (selected = isSelected ? null : { page, name })}
      class={cn(
        'w-full rounded px-2 py-1 text-left hover:bg-hover',
        isSelected && 'bg-selected',
      )}
    >
      <span class={cn('block font-mono text-sm tabular-nums', TONE[rating])}
        >{formatVital(name, value)}</span
      >
      <span class="block text-[11px] text-fg-subtle"
        >{rating}{found.length > 1 ? `, median of ${found.length}` : ''}</span
      >
    </button>
  {:else}
    <span class="px-2 text-fg-subtle" title="Not reported">–</span>
  {/if}
{/snippet}

<div class="flex flex-col h-full">
  <div
    class="flex items-center justify-between gap-2 px-4 py-3 border-b border-line"
  >
    <h3 class="text-sm font-semibold flex items-center gap-2 text-fg">
      <Gauge size={16} />
      Web Vitals ({pages.length})
    </h3>
    <TimeWindowPicker
      selection={timeWindowSignal.value}
      onChange={(next) => (timeWindowSignal.value = next)}
    />
  </div>

  {#if failed}
    <p class="px-4 py-3 text-sm text-danger" role="alert">
      Could not read web vitals from the receiver.
    </p>
  {/if}

  {#if pages.length > 0}
    <div class="flex-1 overflow-auto">
      <table class="w-full text-xs">
        <thead>
          <tr class="border-b border-line text-left text-fg-subtle">
            <th scope="col" class="px-4 py-2 font-medium">Page</th>
            {#each VITAL_NAMES as name (name)}
              <th scope="col" class="px-3 py-2 font-medium"
                ><abbr title={VITALS[name].title} class="no-underline"
                  >{name.toUpperCase()}</abbr
                ></th
              >
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each pages as entry (entry.page)}
            <tr class="border-b border-line-subtle">
              <th
                scope="row"
                class="px-4 py-2 text-left font-mono font-normal text-fg at-wrap-anywhere"
                >{entry.page}</th
              >
              {#each VITAL_NAMES as name (name)}
                <td class="px-1 py-1"
                  >{@render cell(entry.page, name, entry.samples[name])}</td
                >
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="px-4 py-2 text-[11px] text-fg-subtle">
        Your own visits on this machine, not what your users see in the field.
      </p>

      {#if selected && samples}
        <section class="border-t border-line p-4" aria-label="Measurements">
          <h4 class="text-xs font-semibold text-fg mb-2">
            {VITALS[selected.name].title} on
            <span class="font-mono font-normal">{selected.page}</span>
          </h4>
          <ul class="divide-y divide-line-subtle">
            {#each samples as sample (sample.id)}
              <li class="py-2 text-xs">
                <div class="flex items-baseline gap-3">
                  <span
                    class={cn(
                      'font-mono tabular-nums',
                      TONE[rateVital(selected.name, sample.value)],
                    )}>{formatVital(selected.name, sample.value)}</span
                  >
                  <span class="font-mono text-fg-subtle"
                    >{formatClock(sample.timestamp, timeZoneSignal.value)}</span
                  >
                  {#if sample.traceId}
                    <button
                      type="button"
                      class="text-accent hover:underline"
                      onclick={() => openTrace(sample)}>Open trace</button
                    >
                  {/if}
                </div>
                {#if sample.details.length > 0}
                  <dl class="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
                    {#each sample.details as [key, value] (key)}
                      <div class="flex gap-1">
                        <dt class="text-fg-subtle">{key}</dt>
                        <dd class="font-mono text-fg-muted at-wrap-anywhere">
                          {value}
                        </dd>
                      </div>
                    {/each}
                  </dl>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  {:else if logs}
    <div class="p-8 text-center text-sm text-fg-subtle">
      <p>No web vitals in this window.</p>
      <p class="mt-1 text-xs">
        <code class="font-mono">initFull()</code> from
        <code class="font-mono">autotel-web/full</code> reports them. INP and CLS
        arrive when you leave the page or switch tab.
      </p>
    </div>
  {:else if !failed}
    <p class="p-8 text-center text-sm text-fg-subtle">Loading…</p>
  {/if}
</div>
