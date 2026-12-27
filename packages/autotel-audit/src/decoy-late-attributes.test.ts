import { describe, expect, it } from 'vitest';
import {
  createSecuritySignalProcessor,
  type SecuritySignal,
} from './security-signals.js';
import type { MutableSpanLike } from './span-shape.js';

describe('decoy paths with attributes added after start', () => {
  it('detects the request when its target becomes available before ending', () => {
    const signals: SecuritySignal[] = [];
    const processor = createSecuritySignalProcessor({
      decoyPaths: ['/backup.zip'],
      metrics: false,
      onSignal: (signal) => signals.push(signal),
    });
    const span: MutableSpanLike = {
      attributes: {},
      kind: 1,
      spanContext: () => ({ traceId: 'trace' }),
      setAttribute(key, value) {
        this.attributes[key] = value;
      },
    };
    processor.onStart(span);
    span.setAttribute('url.path', '/backup.zip');
    processor.onEnding(span);
    processor.onEnd(span);

    expect(signals).toContainEqual({
      signal: 'decoy_route_touched',
      path: '/backup.zip',
    });
    expect(span.attributes['security.event']).toBe('decoy.touched');
  });
});
