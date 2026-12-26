<script lang="ts">
  // Which editor source links open in. Remembered, and shared by every link.
  import { editorSchemeSignal, setEditorScheme } from '../store.svelte';
  import { EDITORS, type EditorScheme } from '../utils/codeLocation';
</script>

<select
  value={editorSchemeSignal.value}
  onchange={(e) => setEditorScheme(e.currentTarget.value as EditorScheme)}
  class="text-[10px] bg-subtle border border-line rounded px-1 py-0.5 text-fg-muted"
  title="Editor to open source files in"
  aria-label="Editor to open source files in"
>
  {#each EDITORS as editor (editor.value)}
    <option value={editor.value}>{editor.label}</option>
  {/each}
</select>
