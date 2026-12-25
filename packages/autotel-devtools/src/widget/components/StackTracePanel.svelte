<script lang="ts">
  // Container: turns a raw stack-trace string into a browsable list of frames
  // with the source for whichever one you pick.
  //
  // The loader is injected rather than built here so this component never needs
  // to know the receiver's URL — and so tests and stories can hand it a fake
  // without intercepting the network.
  import { untrack } from 'svelte';
  import StackFrameList from './StackFrameList.svelte';
  import SourcePeek from './SourcePeek.svelte';
  import { parseStackTrace, type StackFrame } from '../../server/parse-stack';
  import type { SourceWindow } from '../../server/source-file';
  import type { SourceLoader } from '../source-client';
  import { editorSchemeSignal } from '../store.svelte';
  import { buildHref } from '../utils/codeLocation';

  interface Props {
    stackTrace: string;
    loadSource: SourceLoader;
    /** Lines either side of the failing line. */
    context?: number;
  }

  let { stackTrace, loadSource, context = 4 }: Props = $props();

  // The caller's error object is replaced on every update. Going through the
  // text keeps these frames, and the reader's pick, until the stack changes.
  const stack = $derived(stackTrace);
  const frames = $derived(parseStackTrace(stack));

  let selected = $state<StackFrame | null>(null);
  let sourceWindow = $state<SourceWindow | null>(null);
  // Distinguishes "not asked yet" from "asked, and there was nothing" — only
  // the latter should explain itself.
  let hasLoaded = $state(false);

  // Sequence number, not the frame object: assigning to `selected` wraps it in
  // a `$state` proxy, so `selected !== frame` is true even for the same frame
  // and would discard every response.
  let latestRequest = 0;

  // Open on the line that threw: the innermost app frame is what the reader
  // came for. Quiet when it cannot be read, since nobody asked for it yet.
  $effect(() => {
    const first = frames.find((frame) => frame.kind === 'app');
    const request = ++latestRequest;
    selected = null;
    sourceWindow = null;
    hasLoaded = false;
    if (!first) return;
    // Untracked: only a new stack starts over, not new props around it.
    void untrack(() => loadSource(first, context)).then((loaded) => {
      if (!loaded || request !== latestRequest) return;
      selected = first;
      sourceWindow = loaded;
      hasLoaded = true;
    });
  });

  // The receiver shows paths relative to its root, so the link needs the
  // frame's own path, and only an absolute one opens in an editor.
  const editorHref = $derived(
    selected && /^(?:\/|[A-Za-z]:[\\/])/.test(selected.file)
      ? buildHref(
          editorSchemeSignal.value,
          selected.file,
          selected.line,
          selected.column,
        )
      : undefined,
  );

  async function select(frame: StackFrame) {
    selected = frame;
    hasLoaded = false;
    const request = ++latestRequest;

    const loaded = await loadSource(frame, context);

    // Ignore a response the reader has already moved on from.
    if (request !== latestRequest) return;
    sourceWindow = loaded;
    hasLoaded = true;
  }
</script>

{#if frames.length > 0}
  <div class="flex flex-col gap-2">
    <div class="overflow-hidden rounded border border-line">
      <StackFrameList {frames} {selected} onselect={select} />
    </div>

    {#if hasLoaded}
      <div class="overflow-hidden rounded border border-line">
        <SourcePeek window={sourceWindow} {editorHref} />
      </div>
    {/if}
  </div>
{/if}
