export interface ToolCatalogEntry {
  name: string;
  description: string;
  intent: string;
}

export function buildToolCatalog(): ToolCatalogEntry[] {
  return [
    {
      name: 'backend_health',
      description: 'Check backend health and readiness.',
      intent: 'confirm the backend is reachable',
    },
    {
      name: 'backend_capabilities',
      description:
        'Describe which telemetry signals the active backend can serve.',
      intent: 'see supported signals',
    },
    {
      name: 'list_services',
      description: 'List known services.',
      intent: 'discover services',
    },
    {
      name: 'list_operations',
      description: 'List operations for a service.',
      intent: 'discover service operations',
    },
    {
      name: 'search_traces',
      description:
        'Search traces by service, operation, status, tags, time window, and error flag.',
      intent: 'investigate traces',
    },
    {
      name: 'search_spans',
      description:
        'Search spans by service, operation, status, tags, time window, duration, and error flag.',
      intent: 'investigate spans',
    },
    {
      name: 'get_trace',
      description: 'Get a trace by trace ID.',
      intent: 'open one trace',
    },
    {
      name: 'import_traces',
      description:
        'Load an OTLP file (JSON, JSON lines or length-prefixed protobuf) into the built-in collector.',
      intent: "read a CI run's spans",
    },
    {
      name: 'summarize_trace',
      description: 'Summarize a trace into a compact incident-friendly view.',
      intent: 'read a trace summary',
    },
    {
      name: 'get_llm_usage',
      description: 'Aggregate LLM token usage by model and service.',
      intent: 'track token usage',
    },
    {
      name: 'find_errors',
      description: 'Find traces with error spans and extract error details.',
      intent: 'debug failures',
    },
    {
      name: 'list_issues',
      description:
        'Group failures into fingerprinted issues with counts, trend and regressions.',
      intent: 'triage what is broken',
    },
    {
      name: 'get_issue',
      description:
        'Stack trace, latest trace and surrounding logs for one issue.',
      intent: 'hand an issue to a fixer',
    },
    {
      name: 'aggregate_spans',
      description:
        'Count, error rate and latency percentiles grouped by any span field.',
      intent: 'compare endpoints, versions or services',
    },
    {
      name: 'aggregate_logs',
      description: 'Log counts and top message patterns per group.',
      intent: 'see what a service is logging',
    },
    {
      name: 'compare_feature_flags',
      description:
        'Compare every flag decision by answer using evaluation logs and exact span error rate and p95.',
      intent:
        'investigate a rollout, including boolean off and flags evaluated second',
    },
    {
      name: 'what_changed',
      description:
        'Version and feature flag changes in the window with error rate and p95 before and after.',
      intent: 'tie a regression to a deploy or a flag change',
    },
    {
      name: 'list_llm_models',
      description: 'Discover LLM models in use and their usage frequency.',
      intent: 'track model adoption',
    },
    {
      name: 'get_llm_model_stats',
      description:
        'Get latency, token, and error statistics for one LLM model.',
      intent: 'compare model efficiency',
    },
    {
      name: 'get_llm_expensive_traces',
      description: 'Find traces with the highest total LLM token usage.',
      intent: 'optimize cost',
    },
    {
      name: 'get_llm_slow_traces',
      description: 'Find the slowest traces that include LLM spans.',
      intent: 'optimize latency',
    },
    {
      name: 'list_llm_tools',
      description: 'Discover tool/function spans and group them by tool name.',
      intent: 'see tool usage',
    },
    {
      name: 'mcp_sessions',
      description:
        'Agent sessions on an instrumented MCP server: intents, outcomes, common tool paths, where sessions fail, and per-tool latency, errors and result size.',
      intent: 'see how agents use your MCP server',
    },
    {
      name: 'service_map',
      description:
        'Build a service dependency map with node and edge health metrics.',
      intent: 'see dependencies',
    },
    {
      name: 'list_metrics',
      description:
        'List the metrics a service emits: name, unit, kind, no data points.',
      intent: 'inspect metrics',
    },
    {
      name: 'get_metric_series',
      description:
        'Read the data points of one metric over a window, per attribute set.',
      intent: 'read metric values',
    },
    {
      name: 'search_logs',
      description:
        'Search logs by service, severity, message text, trace id or attributes.',
      intent: 'inspect logs',
    },
    {
      name: 'get_state_transitions',
      description:
        'Count persisted state transitions per entity, field, from, to, via and service over a window.',
      intent: 'compare documented flows with runtime evidence',
    },
    {
      name: 'get_entity_history',
      description:
        "Read one entity instance's state.transition log records, oldest first.",
      intent: 'follow one instance through its states',
    },
    {
      name: 'discover_services',
      description:
        'Discover services with cross-signal metadata and usage shape.',
      intent: 'discover service metadata',
    },
    {
      name: 'discover_trace_fields',
      description:
        'Discover trace/span field names, inferred types, and examples.',
      intent: 'discover trace fields',
    },
    {
      name: 'discover_log_fields',
      description: 'Discover log field names, inferred types, and examples.',
      intent: 'discover log fields',
    },
    {
      name: 'validate_collector_config',
      description: 'Validate an OTLP receiver collector config fragment.',
      intent: 'check collector config',
    },
    {
      name: 'explain_collector_config',
      description:
        'Explain the OTLP receiver collector config shape and defaults.',
      intent: 'learn collector config',
    },
    {
      name: 'suggest_collector_config',
      description: 'Suggest a minimal OTLP receiver collector config.',
      intent: 'generate collector config',
    },
    {
      name: 'collector_get_versions',
      description:
        'List available OpenTelemetry Collector schema versions supported by the upstream catalog.',
      intent: 'discover collector versions',
    },
    {
      name: 'collector_list_components',
      description:
        'List collector components for a given schema version and kind.',
      intent: 'discover collector components',
    },
    {
      name: 'collector_component_schema',
      description: 'Get JSON Schema for a collector component configuration.',
      intent: 'inspect collector schema',
    },
    {
      name: 'collector_component_readme',
      description: 'Get README/reference text for a collector component.',
      intent: 'inspect collector docs',
    },
    {
      name: 'collector_validate_component_config',
      description:
        'Validate collector component config against a versioned schema.',
      intent: 'validate collector component config',
    },
    {
      name: 'collector_refresh_catalog',
      description:
        'Refresh in-memory collector metadata cache from upstream sources.',
      intent: 'refresh collector metadata',
    },
    {
      name: 'semconv_list_namespaces',
      description: 'List OpenTelemetry semantic-convention namespaces.',
      intent: 'discover semantic conventions',
    },
    {
      name: 'semconv_get_namespace',
      description: 'Get semantic-convention groups for one namespace.',
      intent: 'inspect semantic conventions',
    },
    {
      name: 'semconv_refresh_cache',
      description: 'Clear semantic-convention cache.',
      intent: 'refresh semantic conventions',
    },
    {
      name: 'score_span_instrumentation',
      description:
        'Score a span for instrumentation quality and semantic convention coverage.',
      intent: 'score instrumentation',
    },
    {
      name: 'explain_instrumentation_score',
      description: 'Explain the instrumentation scoring rubric and fix ideas.',
      intent: 'understand instrumentation scoring',
    },
  ];
}
