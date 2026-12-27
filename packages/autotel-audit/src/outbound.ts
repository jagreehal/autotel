import type { SignalReport } from './security-signals.js';
import { isClientSpan, markDetected, readString } from './span-shape.js';
import type { MutableSpanLike, ReadableSpanLike } from './span-shape.js';

export interface NewDestinationSignal {
  signal: 'new_destination';
  /** The host called, without its port. */
  host: string;
}

export interface OutboundOptions {
  /** Hosts that are always expected. `*.example.com` covers its subdomains. */
  known?: readonly string[];
  /**
   * How long after start-up to learn hosts before reporting new ones.
   * Default ten minutes, or 0 when `known` is given.
   */
  learnMs?: number;
  /** Hosts remembered; past it the oldest is forgotten. Default 10_000. */
  maxHosts?: number;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** The host an outbound span called, in lower case and without its port. */
function destinationHost(span: ReadableSpanLike): string | undefined {
  const address = readString(span.attributes, [
    'server.address',
    'net.peer.name',
  ]);
  if (address !== undefined) {
    // An IPv6 address without brackets has more than one colon and no port.
    return address.toLowerCase().replace(/^([^:]+|\[[^\]]+\]):\d+$/, '$1');
  }
  const url = readString(span.attributes, ['url.full', 'http.url']);
  return url !== undefined && URL.canParse(url)
    ? new URL(url).hostname.toLowerCase()
    : undefined;
}

function isKnown(host: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) =>
    pattern.startsWith('*.')
      ? host.endsWith(pattern.slice(1))
      : host === pattern,
  );
}

/** Outbound calls to a host this process has not called before. */
export function createOutboundDetector(
  options: OutboundOptions,
  now: () => number,
  report: SignalReport,
): (span: ReadableSpanLike, writable?: MutableSpanLike) => void {
  const known = (options.known ?? []).map((host) => host.toLowerCase());
  const learnMs = options.learnMs ?? (options.known ? 0 : 600_000);
  const maxHosts = options.maxHosts ?? 10_000;
  const learnUntil = now() + learnMs;
  const seen = new Set<string>();

  return (span, writable) => {
    if (!isClientSpan(span)) return;
    const host = destinationHost(span);
    if (host === undefined || seen.has(host) || LOOPBACK.has(host)) return;
    if (seen.size >= maxHosts) {
      const [oldest] = seen;
      if (oldest !== undefined) seen.delete(oldest);
    }
    seen.add(host);
    if (now() < learnUntil || isKnown(host, known)) return;

    report.signal(
      { signal: 'new_destination', host },
      { signal: 'new_destination' },
    );
    if (!writable) return;
    markDetected(
      writable,
      {
        name: 'egress.destination.new',
        category: 'network',
        severity: 'warning',
        reason: 'first_call_to_host',
        targetType: 'host',
        targetId: host,
      },
      { metrics: report.metrics },
    );
  };
}
