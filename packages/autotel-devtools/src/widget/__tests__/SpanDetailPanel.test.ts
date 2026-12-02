/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/svelte';
import SpanDetailPanel from '../components/SpanDetailPanel.svelte';
import {
  logsSignal,
  selectedTraceIdSignal,
  selectedSpanIdSignal,
  selectedTabSignal,
} from '../store.svelte';
import type { SpanData, TraceData } from '../types';
import { sampleQueryTraces } from '../components/__fixtures__/queries';

function makeSpan(overrides: Partial<SpanData> = {}): SpanData {
  return {
    traceId: 'trace-1',
    spanId: 'span-1',
    name: 'op',
    kind: 'INTERNAL',
    startTime: 1000,
    endTime: 1100,
    duration: 100,
    attributes: {},
    status: { code: 'OK' },
    ...overrides,
  };
}

function makeTrace(span: SpanData): TraceData {
  return {
    traceId: span.traceId,
    correlationId: span.traceId.slice(0, 16),
    rootSpan: span,
    spans: [span],
    startTime: span.startTime,
    endTime: span.endTime,
    duration: span.duration,
    status: 'OK',
    service: 'svc',
  };
}

describe('SpanDetailPanel — code location', () => {
  afterEach(cleanup);

  it('renders a clickable editor deep-link from code.* attributes', () => {
    const span = makeSpan({
      attributes: {
        'code.filepath': '/Users/me/app/src/users.ts',
        'code.lineno': 42,
      },
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });

    const link = screen.getByText('users.ts:42').closest('a');
    expect(link).not.toBeNull();
    expect(link!.getAttribute('href')).toBe(
      'vscode://file/Users/me/app/src/users.ts:42',
    );
  });

  it('omits the Code Location section when there are no code.* attributes', () => {
    const span = makeSpan({ attributes: { 'http.method': 'GET' } });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });
    expect(screen.queryByText('Code Location')).toBeNull();
  });
});

describe('SpanDetailPanel — sensitive attributes', () => {
  afterEach(cleanup);

  it('shows token counts, redacts string credentials, and reveals on click', async () => {
    const span = makeSpan({
      attributes: {
        'gen_ai.usage.input_tokens': 907,
        'gen_ai.usage.output_tokens': 114,
        'http.request.header.authorization': 'Bearer abc',
        'http.request.header.x-api-key': ['key-one'],
      },
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });
    expect(screen.getByText('907')).toBeTruthy();
    expect(screen.getByText('114')).toBeTruthy();
    // Header attributes are auto-instrumentation: collapsed until opened.
    expect(screen.queryAllByText('[redacted]')).toHaveLength(0);
    await fireEvent.click(screen.getByText('Resource & auto (2)'));
    expect(screen.queryByText('Bearer abc')).toBeNull();
    expect(screen.queryByText(/key-one/)).toBeNull();
    expect(screen.getAllByText('[redacted]')).toHaveLength(2);
    await fireEvent.click(screen.getAllByText('[redacted]')[0]);
    expect(screen.getByText('Bearer abc')).toBeTruthy();
  });
});

describe('SpanDetailPanel — navigable IDs', () => {
  afterEach(() => {
    cleanup();
    selectedTraceIdSignal.value = null;
    selectedSpanIdSignal.value = null;
    selectedTabSignal.value = 'traces';
  });

  it('navigates to the parent span when the Parent Span ID link is clicked', () => {
    const parent = makeSpan({ spanId: 'parent-1', name: 'parent' });
    const child = makeSpan({
      spanId: 'child-1',
      parentSpanId: 'parent-1',
      name: 'child',
    });
    const trace = makeTrace(parent);
    trace.spans = [parent, child];
    render(SpanDetailPanel, {
      props: { span: child, trace, onClose: () => {} },
    });

    const link = screen.getByTitle('Go to parent span');
    expect(link.tagName).toBe('BUTTON');
    link.click();
    expect(selectedTraceIdSignal.value).toBe(trace.traceId);
    expect(selectedSpanIdSignal.value).toBe('parent-1');
  });

  it('leaves Parent Span ID as plain text when the parent is not in the trace', () => {
    const child = makeSpan({
      spanId: 'child-1',
      parentSpanId: 'remote-parent',
    });
    render(SpanDetailPanel, {
      props: { span: child, trace: makeTrace(child), onClose: () => {} },
    });
    // The value renders, but not as an activatable link.
    expect(screen.getByText('remote-parent').tagName).toBe('CODE');
  });

  it('opens a linked span in the waterfall when a cross-trace link is clicked', async () => {
    const span = makeSpan({
      links: [{ traceId: 'other-trace', spanId: 'other-span' }],
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });

    // The Links section is collapsed by default — expand it first.
    await fireEvent.click(screen.getByText('Links (1)'));

    const link = (
      await screen.findAllByTitle('Open linked span in the Traces waterfall')
    )[0];
    expect(link.tagName).toBe('BUTTON');
    await fireEvent.click(link);
    expect(selectedTraceIdSignal.value).toBe('other-trace');
    expect(selectedSpanIdSignal.value).toBe('other-span');
    expect(selectedTabSignal.value).toBe('traces');
  });
});

describe('SpanDetailPanel — database', () => {
  afterEach(cleanup);

  it('renders the database section with the system and SQL statement', () => {
    const span = makeSpan({
      attributes: {
        'db.system': 'postgresql',
        'db.statement': 'SELECT id FROM users',
        'db.sql.table': 'users',
      },
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });

    expect(screen.getByText('Database')).toBeTruthy();
    // `postgresql` shows in the system badge (and also in the raw attributes list).
    expect(screen.getAllByText('postgresql').length).toBeGreaterThanOrEqual(1);
    // SQL is tokenised; `users` appears in both the table field and the query.
    expect(screen.getAllByText('users').length).toBeGreaterThanOrEqual(1);
  });
});

describe('SpanDetailPanel — query plan', () => {
  afterEach(cleanup);

  it('shows the plan, the work it did, and the index to create', () => {
    const trace = sampleQueryTraces()[1]!;
    const span = trace.spans.find((s) => s.spanId === 'find')!;
    render(SpanDetailPanel, { props: { span, trace, onClose: () => {} } });

    const plan = screen.getByTestId('db-plan');
    expect(screen.getByLabelText('Plan stages').textContent).toMatch(
      /SORT\s*→\s*COLLSCAN/,
    );
    expect(plan.textContent).toContain('3750:1');
    expect(plan.textContent).toContain('Explain execution time');
    expect(plan.textContent).toContain(
      'This run read the whole collection and sorted the results in memory, examining 60000 to return 16.',
    );
    expect(plan.textContent).toContain(
      'db.orders.createIndex({ status: 1, createdAt: -1, total: 1 })',
    );
    expect(plan.textContent).toContain('createdAt desc');
    // A MongoDB statement is shown indented, not as one line.
    expect(screen.getByText(/"condition": \{/)).toBeTruthy();
  });

  it('calls a statement repeated in the trace a possible N+1', () => {
    const trace = sampleQueryTraces()[0]!;
    const span = trace.spans.find((s) => s.spanId === 'c2')!;
    render(SpanDetailPanel, { props: { span, trace, onClose: () => {} } });
    expect(
      screen.getByText(/Repeated ×5 in this trace: possible N\+1/),
    ).toBeTruthy();
  });
});

describe('SpanDetailPanel: own and auto attributes', () => {
  afterEach(cleanup);

  it('lists app attributes first, auto ones collapsed until opened or matched', async () => {
    const span = makeSpan({
      attributes: {
        'user.id': 'u4',
        'statements.outcome': 'send_failed',
        'deployment.environment': 'dev',
        'code.function': 'sendUser',
      },
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });
    expect(screen.getByText('send_failed')).toBeTruthy();
    expect(screen.queryByText('deployment.environment')).toBeNull();
    await fireEvent.click(screen.getByText('Resource & auto (2)'));
    expect(screen.getByText('deployment.environment')).toBeTruthy();
  });

  it('opens the auto section when the app set no attributes', () => {
    const span = makeSpan({
      attributes: {
        'deployment.environment': 'dev',
        'code.function': 'sendUser',
      },
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });
    expect(
      screen.getByText('Your code set no attributes on this span.'),
    ).toBeTruthy();
    expect(screen.getByText('deployment.environment')).toBeTruthy();
  });

  it('opens the auto section when the filter matches inside it', async () => {
    const span = makeSpan({
      attributes: { 'user.id': 'u4', 'code.function': 'sendUser' },
    });
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });
    await fireEvent.input(
      screen.getByLabelText('Filter attributes by key or value'),
      { target: { value: 'sendUser' } },
    );
    expect(screen.getByText('code.function')).toBeTruthy();
  });
});

it('shows every decision for this span without borrowing decisions from siblings', () => {
  const span = makeSpan();
  logsSignal.value = ['first', 'second', 'sibling'].map((key, index) => ({
    id: key,
    traceId: span.traceId,
    spanId: index === 2 ? 'another-span' : span.spanId,
    timestamp: 1050,
    body: 'feature_flag.evaluation',
    attributes: { 'feature_flag.key': key, 'feature_flag.result.value': false },
  }));
  try {
    render(SpanDetailPanel, {
      props: { span, trace: makeTrace(span), onClose: () => {} },
    });
    expect(
      screen.getByRole('region', { name: 'Feature flag decisions' })
        .textContent,
    ).toContain('second');
    expect(
      screen.getByRole('region', { name: 'Feature flag decisions' })
        .textContent,
    ).not.toContain('sibling');
    expect(
      screen.getByRole('region', { name: 'Feature flag decisions' })
        .textContent,
    ).toContain('false');
  } finally {
    logsSignal.value = [];
    cleanup();
  }
});
