import { describe, expect, it } from 'vitest';
import { McpServer } from '@modelcontextprotocol/server';
import { registerTools } from '../src/tools/index';
import type { TelemetryBackend } from '../src/backends/telemetry';
import { pickErrorMessage } from '../src/tools/diagnosis';
import type {
  BackendCapabilities,
  BackendHealth,
  LogSearchQuery,
  MetricSearchQuery,
  TraceSearchQuery,
} from '../src/types';

function stubBackend(caps: BackendCapabilities): TelemetryBackend {
  return {
    kind: 'stub',
    healthCheck: async (): Promise<BackendHealth> => ({
      healthy: true,
      message: 'ok',
    }),
    capabilities: () => caps,
    listServices: async () => ({ services: [] }),
    listOperations: async () => ({ operations: [] }),
    searchTraces: async (_q: TraceSearchQuery) => ({
      items: [],
      totalCount: 0,
    }),
    searchSpans: async () => ({ items: [], totalCount: 0 }),
    getTrace: async () => null,
    serviceMap: async () => ({ nodes: [], edges: [] }),
    summarizeTrace: async () => null,
    listMetrics: async (_q?: MetricSearchQuery) => ({
      items: [],
      totalCount: 0,
    }),
    getMetricSeries: async () => [],
    searchLogs: async (_q?: LogSearchQuery) => ({
      items: [],
      totalCount: 0,
    }),
    getCorrelatedSignals: async () => ({
      trace: null,
      metrics: [],
      logs: [],
    }),
  } satisfies TelemetryBackend;
}

function collectRegisteredTools(
  backend: TelemetryBackend,
  selection?: Parameters<typeof registerTools>[3],
): Set<string> {
  const server = new McpServer({ name: 't', version: '0.0.0' });
  const registered = new Set<string>();
  const original = server.registerTool.bind(server);
  // SAFETY: this wrapper records the name and forwards every argument to the
  // bound original, so it behaves as registerTool for the registration below.
  server.registerTool = ((name: string, ...rest: unknown[]) => {
    registered.add(name);
    // Forward to preserve any side effects while capturing the name.
    // SAFETY: `original` is server.registerTool bound above; this call
    // forwards the same arguments it was given.
    const forward = original as (
      ..._args: unknown[]
    ) => ReturnType<typeof server.registerTool>;
    return forward(name, ...rest);
  }) as typeof server.registerTool;
  registerTools(server, backend, undefined, selection);
  return registered;
}

describe('capability-aware tool registration', () => {
  it('hides trace tools when backend has no traces', () => {
    const names = collectRegisteredTools(
      stubBackend({
        traces: 'unsupported',
        metrics: 'available',
        logs: 'unsupported',
      }),
    );
    expect(names.has('search_traces')).toBe(false);
    expect(names.has('search_spans')).toBe(false);
    expect(names.has('find_errors')).toBe(false);
    expect(names.has('service_map')).toBe(false);
    expect(names.has('correlate')).toBe(false);
    expect(names.has('discover_trace_fields')).toBe(false);
    expect(names.has('discover_log_fields')).toBe(false);
    expect(names.has('discover_services')).toBe(true);
    expect(names.has('list_metrics')).toBe(true);
    expect(names.has('get_metric_series')).toBe(true);
    expect(names.has('search_logs')).toBe(false);
    expect(names.has('compare_feature_flags')).toBe(false);
  });

  it('hides log tool when backend has no logs', () => {
    const names = collectRegisteredTools(
      stubBackend({
        traces: 'available',
        metrics: 'available',
        logs: 'unsupported',
      }),
    );
    expect(names.has('search_logs')).toBe(false);
    expect(names.has('compare_feature_flags')).toBe(false);
    expect(names.has('list_metrics')).toBe(true);
    expect(names.has('search_traces')).toBe(true);
    expect(names.has('discover_trace_fields')).toBe(true);
    expect(names.has('discover_log_fields')).toBe(false);
    expect(names.has('discover_services')).toBe(true);
  });

  it('registers the full trace toolset when everything is available', () => {
    const names = collectRegisteredTools(
      stubBackend({
        traces: 'available',
        metrics: 'available',
        logs: 'available',
      }),
    );
    for (const name of [
      'search_traces',
      'search_spans',
      'get_trace',
      'summarize_trace',
      'service_map',
      'find_errors',
      'find_anomalies',
      'find_root_cause',
      'check_slos',
      'correlate',
      'explain_slowdown',
      'list_metrics',
      'get_metric_series',
      'search_logs',
      'discover_trace_fields',
      'discover_log_fields',
      'discover_services',
    ]) {
      expect(names.has(name), `expected ${name} registered`).toBe(true);
    }
  });

  it('health tools and collector-config tools always register', () => {
    const names = collectRegisteredTools(
      stubBackend({
        traces: 'unsupported',
        metrics: 'unsupported',
        logs: 'unsupported',
      }),
    );
    expect(names.has('backend_health')).toBe(true);
    expect(names.has('validate_collector_config')).toBe(true);
  });
});

describe('pickErrorMessage precedence', () => {
  it('prefers exception.message above all other keys', () => {
    expect(
      pickErrorMessage({
        'exception.message': 'explicit exception',
        'error.message': 'generic error',
        'validation.error': 'bad IBAN',
      }),
    ).toBe('explicit exception');
  });

  it('falls back through error.message and validation.error', () => {
    expect(
      pickErrorMessage({
        'validation.error': 'Invalid IBAN format',
        'otel.status_description': 'An error has occurred',
      }),
    ).toBe('Invalid IBAN format');
  });

  it('uses otel.status_description when nothing else is present', () => {
    expect(
      pickErrorMessage({
        'otel.status_description': 'An error has occurred',
      }),
    ).toBe('An error has occurred');
  });

  it('returns undefined when no recognised key carries a string', () => {
    expect(pickErrorMessage({})).toBeUndefined();
    expect(pickErrorMessage({ 'error.message': 42 })).toBeUndefined();
  });
});

describe('toolsets', () => {
  const all = {
    traces: 'available',
    metrics: 'available',
    logs: 'available',
  } as const;

  it('registers only the chosen groups', () => {
    const names = collectRegisteredTools(stubBackend(all), {
      toolsets: ['core'],
    });
    expect(names.has('search_traces')).toBe(true);
    expect(names.has('aggregate_spans')).toBe(true);
    expect(names.has('get_llm_usage')).toBe(false);
    expect(names.has('collector_list_components')).toBe(false);
    expect(names.has('semconv_list_namespaces')).toBe(false);
  });

  it('leaves out named tools whatever their group', () => {
    const names = collectRegisteredTools(stubBackend(all), {
      omitTools: ['service_map'],
    });
    expect(names.has('service_map')).toBe(false);
    expect(names.has('collector_list_components')).toBe(true);
  });
});

it('offers flag comparisons only when both traces and logs are available', () => {
  const names = collectRegisteredTools(
    stubBackend({
      traces: 'available',
      logs: 'available',
      metrics: 'unsupported',
    }),
  );
  expect(names.has('compare_feature_flags')).toBe(true);
});
