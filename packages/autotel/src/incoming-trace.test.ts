import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import {
  InstrumentationBase,
  type InstrumentationConfig,
} from '@opentelemetry/instrumentation';
import { describe, expect, it, vi } from 'vitest';
import {
  distrustIncomingTrace,
  withUntrustedIncomingTrace,
} from './incoming-trace';

const HTTP = '@opentelemetry/instrumentation-http';

type Hook = (request: IncomingMessage) => object;
type HttpConfig = InstrumentationConfig & { startIncomingSpanHook?: Hook };

/** An instrumentation built by hand, as `new HttpInstrumentation(config)`. */
class HandBuilt extends InstrumentationBase<HttpConfig> {
  constructor(name: string, config: HttpConfig = {}) {
    super(name, '1.0.0', config);
  }

  protected init() {
    return [];
  }
}

const request = () => {
  const message = new IncomingMessage(new Socket());
  message.headers = {
    traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
    tracestate: 'vendor=x',
    baggage: 'user.id=someone',
    authorization: 'Bearer kept',
  };
  return message;
};

const hookOf = (instrumentation: HandBuilt): Hook => {
  const hook = instrumentation.getConfig().startIncomingSpanHook;
  if (!hook) throw new Error('startIncomingSpanHook not set');
  return hook;
};

describe('distrustIncomingTrace', () => {
  it('drops the trace context headers before the http instrumentation reads them', () => {
    const http = new HandBuilt(HTTP);
    const incoming = request();

    distrustIncomingTrace([http]);
    hookOf(http)(incoming);

    expect(incoming.headers).toEqual({ authorization: 'Bearer kept' });
  });

  it("runs the caller's own hook after, and returns its attributes", () => {
    const callerHook = vi.fn(() => ({ 'app.tenant': 'a' }));
    const http = new HandBuilt(HTTP, { startIncomingSpanHook: callerHook });
    const incoming = request();

    distrustIncomingTrace([[http]]);
    const attributes = hookOf(http)(incoming);

    expect(callerHook).toHaveBeenCalledWith(incoming);
    expect(incoming.headers.traceparent).toBeUndefined();
    expect(attributes).toEqual({ 'app.tenant': 'a' });
  });

  it('wraps once when applied twice', () => {
    const http = new HandBuilt(HTTP);

    distrustIncomingTrace([http]);
    const first = hookOf(http);
    distrustIncomingTrace([http]);

    expect(hookOf(http)).toBe(first);
  });

  it('leaves other instrumentations alone', () => {
    const express = new HandBuilt('@opentelemetry/instrumentation-express');

    distrustIncomingTrace([express]);

    expect(express.getConfig()).not.toHaveProperty('startIncomingSpanHook');
  });
});

describe('withUntrustedIncomingTrace', () => {
  it('keeps the rest of the config', () => {
    const config = withUntrustedIncomingTrace({ ignoreIncomingRequestHook: 1 });

    expect(config).toMatchObject({ ignoreIncomingRequestHook: 1 });
  });
});
