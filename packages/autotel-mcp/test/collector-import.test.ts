import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeOtlpRequest } from 'autotel-devtools/otlp-proto';
import { CollectorBackend } from '../src/backends/collector/index';
import { parseTraceFile } from '../src/backends/collector/receiver';

const TRACE = 'abcd1234abcd1234abcd1234abcd1234';

function request(spanId: string, name: string) {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'ci-svc' } },
          ],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: TRACE,
                spanId,
                name,
                startTimeUnixNano: '1000000000',
                endTimeUnixNano: '2000000000',
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('import_traces reads the files a Collector writes', () => {
  it('reads one JSON request, pretty-printed', () => {
    const file = JSON.stringify(request('abcd1234abcd0001', 'GET /a'), null, 2);
    expect(
      parseTraceFile(Buffer.from(file)).map((s) => s.operationName),
    ).toEqual(['GET /a']);
  });

  it('reads JSON lines', () => {
    const file = [
      request('abcd1234abcd0001', 'GET /a'),
      request('abcd1234abcd0002', 'GET /b'),
    ]
      .map((r) => JSON.stringify(r))
      .join('\n');
    expect(
      parseTraceFile(Buffer.from(file)).map((s) => s.operationName),
    ).toEqual(['GET /a', 'GET /b']);
  });

  it('reads length-prefixed protobuf, and stops on a cut-off file', () => {
    const message = encodeOtlpRequest(
      'traces',
      request('abcd1234abcd0001', 'GET /a'),
    );
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(message.byteLength);
    const file = Buffer.concat([prefix, message, prefix, message]);
    expect(parseTraceFile(file)).toHaveLength(2);
    expect(() => parseTraceFile(file.subarray(0, file.length - 1))).toThrow(
      /ends mid-request/,
    );
  });

  it.each([1, 2, 3])(
    'rejects a file cut off %i bytes into the next length prefix',
    (length) => {
      const message = encodeOtlpRequest('traces', { resourceSpans: [] });
      const prefix = Buffer.alloc(4);
      prefix.writeUInt32BE(message.byteLength);
      const file = Buffer.concat([prefix, message, prefix.subarray(0, length)]);
      expect(() => parseTraceFile(file)).toThrow(/ends mid-request/);
    },
  );

  it('loads the spans into the collector, so get_trace finds the trace', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'autotel-import-'));
    const file = path.join(dir, 'spans.json');
    writeFileSync(file, JSON.stringify(request('abcd1234abcd0001', 'GET /a')));
    const backend = new CollectorBackend({
      port: 0,
      maxTraces: 100,
      retentionMs: 3_600_000,
    });
    await backend.start();
    try {
      expect(await backend.importTraces(file)).toEqual({
        spanCount: 1,
        traceIds: [TRACE],
      });
      expect((await backend.getTrace(TRACE))?.spans[0]?.serviceName).toBe(
        'ci-svc',
      );
    } finally {
      await backend.stop();
    }
  });
});
