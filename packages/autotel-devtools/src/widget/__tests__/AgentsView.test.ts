/**
 * @vitest-environment jsdom
 *
 * AgentsView renders coding-agent sessions reconstructed by the autotel-agents
 * reducers. Covers the empty state (launch command) and a populated state
 * exercising sessions list, aggregate strip, MCP / sub-agent / skill breakdowns,
 * and the prompt-privacy reveal toggle.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/svelte';
import AgentsView from '../components/AgentsView.svelte';
import { clearAllData, updateWidgetData } from '../store.svelte';
import { sampleAgentSessions } from '../components/__fixtures__/agents';

describe('AgentsView', () => {
  beforeEach(() => clearAllData());
  afterEach(() => {
    cleanup();
    clearAllData();
  });

  it('shows the launch command in the empty state', () => {
    render(AgentsView);
    expect(screen.getByText(/Waiting for coding-agent telemetry/)).toBeTruthy();
    expect(screen.getByText(/npx autotel-devtools claude/)).toBeTruthy();
  });

  it('lists sessions and surfaces MCP / sub-agent / skill in the aggregate strip', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    // Detail header shows the full selected id; the list shows truncated ids.
    expect(await screen.findByText('sess-feature-build')).toBeTruthy();
    expect(screen.getByText(/sess-qui/)).toBeTruthy(); // truncated list entry
    // aggregate strip chips (icon + text, matched loosely). mcp:github also
    // appears in the timeline detail, so allow multiples there.
    expect(screen.getAllByText(/mcp:github/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Explore/)).toBeTruthy();
    expect(screen.getByText(/tdd/)).toBeTruthy();
  });

  it('shows the rich session detail with a per-tool breakdown by default', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    // Rich session is most-recently-active → selected by default. These names
    // appear in both the tool breakdown and the timeline, so allow multiples.
    expect((await screen.findAllByText('Task')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Skill').length).toBeGreaterThan(0);
    expect(
      screen.getAllByText('mcp__github__create_issue').length,
    ).toBeGreaterThan(0);
  });

  it('shows what the response bodies said about each call', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    expect(await screen.findByText('max_tokens 1')).toBeTruthy();
    expect(screen.getByText('1,800 thinking')).toBeTruthy();
    expect(screen.getByText(/cache written 19,663 1h \/ 0 5m/)).toBeTruthy();
    expect(screen.getByText(/largest request 100,140 B/)).toBeTruthy();
    expect(screen.getByText(/stop:max_tokens/)).toBeTruthy();
  });

  it('keeps prompts private by default and toggles reveal', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    const toggle = await screen.findByTitle(/Reveal \/ hide captured prompt/);
    expect(toggle.textContent).toMatch(/Reveal text/);
    await fireEvent.click(toggle);
    expect(toggle.textContent).toMatch(/Hide text/);
  });

  it('lists flagged replies, marking a success claim nothing backed', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    expect(await screen.findByText('Flagged replies')).toBeTruthy();
    expect(screen.getByText(/1 flagged\s+of 1/)).toBeTruthy();
    expect(screen.getAllByText('“Everything works”').length).toBeGreaterThan(0);
    expect(screen.getByText('nothing ran')).toBeTruthy();
  });

  it('counts side calls apart, naming their source', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    const chip = await screen.findByText(/1 side call ·/);
    expect(chip.getAttribute('title')).toMatch(/generate_session_title ×1/);
  });

  it('expands a request to what it added to the context, text hidden until revealed', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    const buttons = await screen.findAllByRole('button', {
      name: 'Show what this event carried',
    });
    for (const button of buttons) await fireEvent.click(button);
    expect(screen.getByText('Added to the context:')).toBeTruthy();
    expect(screen.getByText('reminder')).toBeTruthy();
    expect(screen.queryByText(/src\/retry.ts was modified/)).toBeNull();
    expect(screen.getByText(/past the 60 KB/)).toBeTruthy();

    await fireEvent.click(screen.getByTitle(/Reveal \/ hide captured prompt/));
    expect(screen.getByText(/src\/retry.ts was modified/)).toBeTruthy();
  });

  it('filters the timeline by event type chips and free text', async () => {
    render(AgentsView);
    updateWidgetData({ agents: sampleAgentSessions() });

    const chip = await screen.findByRole('button', { name: /^tool_result/ });
    const before = screen.getAllByText('tool_result').length;
    await fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    // Only tool_result rows remain: no api_request badge in the list.
    expect(screen.queryAllByText('api_request').length).toBeLessThanOrEqual(1);
    expect(screen.getAllByText('tool_result').length).toBe(before);

    await fireEvent.input(screen.getByLabelText('Filter timeline events'), {
      target: { value: 'zzz-no-such-event' },
    });
    expect(screen.getByText('No events match.')).toBeTruthy();
  });

  it('compares request context by event time when an older request arrives last', async () => {
    const session = sampleAgentSessions().find(
      (s) => s.id === 'sess-feature-build',
    )!;
    const request = session.timeline.find((e) => e.type === 'api_request')!;
    const added = [{ kind: 'prompt' as const, chars: 2, text: 'hi' }];
    session.timeline = [
      {
        ...request,
        id: 'newer',
        timestamp: 2000,
        contextLineageId: 'repl_main_thread',
        request: { systemChars: 140, toolDefinitions: 3, messages: 1, added },
      },
      {
        ...request,
        id: 'older',
        timestamp: 1000,
        contextLineageId: 'repl_main_thread',
        request: { systemChars: 100, toolDefinitions: 3, messages: 1, added },
      },
    ];
    render(AgentsView);
    updateWidgetData({ agents: [session] });
    const buttons = await screen.findAllByRole('button', {
      name: 'Show what this event carried',
    });
    for (const button of buttons) await fireEvent.click(button);
    expect(
      screen.getByText(
        /Changed since the previous request: system prompt \+40 chars/,
      ),
    ).toBeTruthy();
  });
});
