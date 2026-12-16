/** Node tracing runtime. `#runtime` resolves here unless a Workers condition applies. */
export {
  flushRootTelemetry,
  track,
  withTracing,
  SpanKind,
  type TraceContext,
} from 'autotel';
