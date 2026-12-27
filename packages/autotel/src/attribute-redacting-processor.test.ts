/**
 * Tests for AttributeRedactingProcessor
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  TracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace';
import {
  AttributeRedactingProcessor,
  REDACTOR_PATTERNS,
  REDACTOR_PRESETS,
  createAttributeRedactor,
  createRedactedSpan,
  normalizeAttributeRedactorConfig,
  type AttributeRedactorFn,
  type AttributeRedactorConfig,
} from './attribute-redacting-processor';
import type {
  SpanProcessor,
  ReadableSpan,
  Span,
} from '@opentelemetry/sdk-trace';
import type { Attributes } from '@opentelemetry/api';
import {
  emptyContext,
  readableSpanDouble,
  sdkSpanDouble,
} from './testing/doubles.js';

/**
 * Mock span processor to capture forwarded spans
 */
class MockSpanProcessor implements SpanProcessor {
  public startedSpans: Span[] = [];
  public endedSpans: ReadableSpan[] = [];
  public flushed = false;
  public shutdownCalled = false;

  onStart(span: Span): void {
    this.startedSpans.push(span);
  }

  onEnd(span: ReadableSpan): void {
    this.endedSpans.push(span);
  }

  async forceFlush(): Promise<void> {
    this.flushed = true;
  }

  async shutdown(): Promise<void> {
    this.shutdownCalled = true;
  }
}

/**
 * Create a mock ReadableSpan with given attributes
 */
function createMockReadableSpan(attributes: Attributes): ReadableSpan {
  return readableSpanDouble({
    name: 'test-span',
    kind: 0,
    spanContext: () => ({
      traceId: 'trace123',
      spanId: 'span123',
      traceFlags: 1,
    }),
    startTime: [0, 0],
    endTime: [1, 0],
    status: { code: 0 },
    attributes,
    links: [],
    events: [],
    duration: [1, 0],
    ended: true,
    resource: { attributes: {} },
    instrumentationScope: { name: 'test', version: '1.0.0' },
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  });
}

/**
 * Create a mock mutable Span
 */
function createMockSpan(): Span {
  return sdkSpanDouble({
    name: 'test-span',
    spanContext: () => ({
      traceId: 'trace123',
      spanId: 'span123',
      traceFlags: 1,
    }),
  });
}

describe('AttributeRedactingProcessor', () => {
  let mockProcessor: MockSpanProcessor;

  beforeEach(() => {
    mockProcessor = new MockSpanProcessor();
  });

  describe('custom redactor function', () => {
    it('should redact attributes using custom function', () => {
      const redactor: AttributeRedactorFn = (key, value) => {
        if (key === 'password') return '[REDACTED]';
        return value;
      };
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: { redactor },
      });

      const span = createMockReadableSpan({
        password: 'secret123',
        username: 'john',
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans).toHaveLength(1);
      expect(mockProcessor.endedSpans[0]!.attributes.password).toBe(
        '[REDACTED]',
      );
      expect(mockProcessor.endedSpans[0]!.attributes.username).toBe('john');
    });

    it('should forward span to wrapped processor', () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      const span = createMockReadableSpan({ test: 'value' });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans).toHaveLength(1);
    });

    it('should pass through onStart unchanged', () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      const span = createMockSpan();
      processor.onStart(span, emptyContext());

      expect(mockProcessor.startedSpans).toHaveLength(1);
    });
  });

  describe('built-in presets', () => {
    describe('default preset', () => {
      it('should redact email addresses with smart masking', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'default',
        });

        const span = createMockReadableSpan({
          'user.email': 'john.doe@example.com',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes['user.email']).toBe(
          'j***@***.com',
        );
      });

      it('should redact phone numbers with smart masking', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'default',
        });

        const span = createMockReadableSpan({
          'user.phone': '555-123-4567',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes['user.phone']).toBe(
          '********67',
        );
      });

      it('should redact SSNs', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'default',
        });

        const span = createMockReadableSpan({
          'user.ssn': '123-45-6789',
        });
        processor.onEnd(span);

        // SSN has no smart mask; falls back to the default replacement.
        expect(mockProcessor.endedSpans[0]!.attributes['user.ssn']).toBe(
          '[REDACTED]',
        );
      });

      it('should redact credit card numbers with smart masking', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'default',
        });

        const span = createMockReadableSpan({
          'payment.card': '4111-1111-1111-1111',
        });
        processor.onEnd(span);

        // PCI-DSS compliant: last 4 digits preserved.
        expect(mockProcessor.endedSpans[0]!.attributes['payment.card']).toBe(
          '****1111',
        );
      });

      it('should redact sensitive keys by name', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'default',
        });

        const span = createMockReadableSpan({
          password: 'mypassword123',
          secret: 'mysecret',
          token: 'abc123token',
          apiKey: 'my-api-key',
          'db.password': 'dbpass',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes.password).toBe(
          '[REDACTED]',
        );
        expect(mockProcessor.endedSpans[0]!.attributes.secret).toBe(
          '[REDACTED]',
        );
        expect(mockProcessor.endedSpans[0]!.attributes.token).toBe(
          '[REDACTED]',
        );
        expect(mockProcessor.endedSpans[0]!.attributes.apiKey).toBe(
          '[REDACTED]',
        );
        // The last dot segment is matched too.
        expect(mockProcessor.endedSpans[0]!.attributes['db.password']).toBe(
          '[REDACTED]',
        );
      });

      it('should redact nested sensitive keys by their last segment', () => {
        const redact = createAttributeRedactor('default');

        expect(redact('user.password', 'hunter2')).toBe('[REDACTED]');
        expect(redact('err.token', 'abc')).toBe('[REDACTED]');
        expect(redact('payment.client.api_key', 'k')).toBe('[REDACTED]');
        // Semconv request headers are string arrays; the type is kept.
        expect(
          redact('http.request.header.authorization', [
            'Bearer abc',
            'Basic x',
          ]),
        ).toEqual(['[REDACTED]', '[REDACTED]']);
      });

      it('should redact bank details and date of birth by key', () => {
        const redact = createAttributeRedactor('default');

        expect(redact('beneficiary.acct_number', '12345678')).toBe(
          '[REDACTED]',
        );
        expect(redact('accountNumber', '12345678')).toBe('[REDACTED]');
        expect(redact('payee.iban', 'GB29NWBK60161331926819')).toBe(
          '[REDACTED]',
        );
        expect(redact('bic_swift', 'NWBKGB2L')).toBe('[REDACTED]');
        expect(redact('sort_code', '60-16-13')).toBe('[REDACTED]');
        expect(redact('user.date_of_birth', '1990-01-01')).toBe('[REDACTED]');
        expect(redact('dob', '1990-01-01')).toBe('[REDACTED]');
        expect(redact('account.id', 'acc_1')).toBe('acc_1');
      });

      it('should not redact keys that only contain a sensitive word', () => {
        const redact = createAttributeRedactor('default');

        expect(redact('password_policy.min_length', '12')).toBe('12');
        expect(redact('auth.method', 'oauth')).toBe('oauth');
        expect(redact('token_count', '42')).toBe('42');
        expect(redact('gen_ai.usage.input_tokens', 1228)).toBe(1228);
        expect(redact('gen_ai.usage.output_tokens', 237)).toBe(237);
        expect(redact('http.request.header.accept', ['text/html'])).toEqual([
          'text/html',
        ]);
      });

      it('should not redact non-sensitive fields', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'default',
        });

        const span = createMockReadableSpan({
          'user.id': '12345',
          'http.method': 'GET',
          'http.url': '/api/users',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes['user.id']).toBe(
          '12345',
        );
        expect(mockProcessor.endedSpans[0]!.attributes['http.method']).toBe(
          'GET',
        );
        expect(mockProcessor.endedSpans[0]!.attributes['http.url']).toBe(
          '/api/users',
        );
      });
    });

    describe('strict preset', () => {
      it('should redact Bearer tokens with smart masking', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'strict',
        });

        const span = createMockReadableSpan({
          'log.message': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes['log.message']).toBe(
          'Bearer ***',
        );
      });

      it('should redact JWTs with smart masking', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'strict',
        });

        const span = createMockReadableSpan({
          'log.detail':
            'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes['log.detail']).toBe(
          'eyJ***.***',
        );
      });

      it('should redact API keys in values', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'strict',
        });

        const span = createMockReadableSpan({
          'request.query': 'apiKey=abc123def456',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes['request.query']).toBe(
          '[REDACTED]',
        );
      });
    });

    describe('pci-dss preset', () => {
      it('should redact credit card numbers', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'pci-dss',
        });

        const span = createMockReadableSpan({
          'payment.cardNumber': '4111111111111111',
        });
        processor.onEnd(span);

        expect(
          mockProcessor.endedSpans[0]!.attributes['payment.cardNumber'],
        ).toBe('[REDACTED]');
      });

      it('should redact card-related keys', () => {
        const processor = new AttributeRedactingProcessor(mockProcessor, {
          redactor: 'pci-dss',
        });

        const span = createMockReadableSpan({
          cardNumber: '4111111111111111',
          cvv: '123',
          pan: '4111111111111111',
        });
        processor.onEnd(span);

        expect(mockProcessor.endedSpans[0]!.attributes.cardNumber).toBe(
          '[REDACTED]',
        );
        expect(mockProcessor.endedSpans[0]!.attributes.cvv).toBe('[REDACTED]');
        expect(mockProcessor.endedSpans[0]!.attributes.pan).toBe('[REDACTED]');
      });
    });
  });

  describe('custom configuration', () => {
    it('should use custom key patterns', () => {
      const config: AttributeRedactorConfig = {
        keyPatterns: [/internal_id/i],
        replacement: '***',
      };
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: config,
      });

      const span = createMockReadableSpan({
        internal_id: 'secret-internal-123',
        public_id: 'public-456',
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes.internal_id).toBe('***');
      expect(mockProcessor.endedSpans[0]!.attributes.public_id).toBe(
        'public-456',
      );
    });

    it('should use custom value patterns', () => {
      const config: AttributeRedactorConfig = {
        builtins: false,
        valuePatterns: [
          {
            name: 'customerId',
            pattern: /CUST-\d{8}/g,
            replacement: 'CUST-***',
          },
        ],
      };
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: config,
      });

      const span = createMockReadableSpan({
        'order.customer': 'CUST-12345678',
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes['order.customer']).toBe(
        'CUST-***',
      );
    });

    it('should use custom replacement string', () => {
      const config: AttributeRedactorConfig = {
        keyPatterns: [/^secret$/],
        replacement: '<<HIDDEN>>',
      };
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: config,
      });

      const span = createMockReadableSpan({
        secret: 'my-secret-value',
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes.secret).toBe('<<HIDDEN>>');
    });

    it('should redact exact dot-path matches from paths config', () => {
      const config: AttributeRedactorConfig = {
        builtins: false,
        paths: ['user.password'],
      };
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: config,
      });

      const span = createMockReadableSpan({
        'user.password': 'super-secret',
        'billing.password': 'keep-this',
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes['user.password']).toBe(
        '[REDACTED]',
      );
      expect(mockProcessor.endedSpans[0]!.attributes['billing.password']).toBe(
        'keep-this',
      );
    });
  });

  describe('array handling', () => {
    it('should redact PII in string arrays with smart masking', () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      const span = createMockReadableSpan({
        'user.emails': ['john@example.com', 'jane@example.org'],
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes['user.emails']).toEqual([
        'j***@***.com',
        'j***@***.org',
      ]);
    });

    it('should preserve non-string array elements', () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      const span = createMockReadableSpan({
        'request.ids': [1, 2, 3],
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes['request.ids']).toEqual([
        1, 2, 3,
      ]);
    });
  });

  describe('non-string values', () => {
    it('should preserve numeric values', () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      const span = createMockReadableSpan({
        'http.status_code': 200,
        'request.duration_ms': 150.5,
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans[0]!.attributes['http.status_code']).toBe(
        200,
      );
      expect(
        mockProcessor.endedSpans[0]!.attributes['request.duration_ms'],
      ).toBe(150.5);
    });

    it('should preserve boolean values', () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      const span = createMockReadableSpan({
        'request.authenticated': true,
        'cache.hit': false,
      });
      processor.onEnd(span);

      expect(
        mockProcessor.endedSpans[0]!.attributes['request.authenticated'],
      ).toBe(true);
      expect(mockProcessor.endedSpans[0]!.attributes['cache.hit']).toBe(false);
    });
  });

  describe('error handling', () => {
    it('hides a value the redactor throws on, and forwards the span', () => {
      const redactor: AttributeRedactorFn = (key, value) => {
        if (key === 'user.email') throw new Error('Redactor error');
        return value;
      };
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: { redactor },
      });

      const span = createMockReadableSpan({
        'user.email': 'john@example.com',
        'user.plan': 'pro',
      });
      processor.onEnd(span);

      expect(mockProcessor.endedSpans).toHaveLength(1);
      expect(mockProcessor.endedSpans[0]!.attributes).toEqual({
        'user.email': '[REDACTED]',
        'user.plan': 'pro',
      });
    });

    it('should throw for unknown preset', () => {
      expect(() => {
        new AttributeRedactingProcessor(mockProcessor, {
          // SAFETY: deliberately not a preset name; the constructor must reject
          // it at runtime, which is what this test checks.
          redactor: 'unknown-preset' as 'default',
        });
      }).toThrow('Unknown attribute redactor preset');
    });
  });

  describe('lifecycle methods', () => {
    it('should forward forceFlush to wrapped processor', async () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      await processor.forceFlush();

      expect(mockProcessor.flushed).toBe(true);
    });

    it('should forward shutdown to wrapped processor', async () => {
      const processor = new AttributeRedactingProcessor(mockProcessor, {
        redactor: 'default',
      });

      await processor.shutdown();

      expect(mockProcessor.shutdownCalled).toBe(true);
    });
  });
});

describe('createRedactedSpan', () => {
  it('should create a proxy that intercepts attributes', () => {
    const span = createMockReadableSpan({
      password: 'secret123',
      username: 'john',
    });

    const redactor: AttributeRedactorFn = (key, value) => {
      if (key === 'password') return '[REDACTED]';
      return value;
    };

    const redactedSpan = createRedactedSpan(span, redactor);

    expect(redactedSpan.attributes.password).toBe('[REDACTED]');
    expect(redactedSpan.attributes.username).toBe('john');
  });

  it('should preserve other span properties', () => {
    const span = createMockReadableSpan({ test: 'value' });
    const redactor: AttributeRedactorFn = (_, value) => value;

    const redactedSpan = createRedactedSpan(span, redactor);

    expect(redactedSpan.name).toBe('test-span');
    expect(redactedSpan.duration).toEqual([1, 0]);
    expect(redactedSpan.spanContext().traceId).toBe('trace123');
  });

  it('should handle methods correctly', () => {
    const span = createMockReadableSpan({ test: 'value' });
    const redactor: AttributeRedactorFn = (_, value) => value;

    const redactedSpan = createRedactedSpan(span, redactor);

    // spanContext is a method that should still work
    const context = redactedSpan.spanContext();
    expect(context.traceId).toBe('trace123');
    expect(context.spanId).toBe('span123');
  });

  it('redacts event and link attributes on an exported span', () => {
    const exporter = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [
        new AttributeRedactingProcessor(new SimpleSpanProcessor({ exporter }), {
          redactor: 'default',
        }),
      ],
    });
    const email = 'jane.payee@example.com';
    const span = provider.getTracer('test').startSpan('op', {
      links: [
        {
          context: {
            traceId: 'a'.repeat(32),
            spanId: 'b'.repeat(16),
            traceFlags: 1,
          },
          attributes: { 'payee.email': email },
        },
      ],
    });
    span.setAttribute('payee.email', email);
    // What useLogger().set() + emitNow() produce: the same fields on an event.
    span.addEvent('log.emit.manual', { 'payee.email': email });
    span.end();

    const finished = exporter.getFinishedSpans()[0]!;
    expect(finished.events[0]?.attributes?.['payee.email']).toBe(
      'j***@***.com',
    );
    expect(finished.links[0]?.attributes?.['payee.email']).toBe('j***@***.com');
    expect(finished.attributes['payee.email']).toBe('j***@***.com');
  });
});

describe('REDACTOR_PATTERNS', () => {
  it('should export regex patterns for advanced users', () => {
    expect(REDACTOR_PATTERNS.email).toBeInstanceOf(RegExp);
    expect(REDACTOR_PATTERNS.phone).toBeInstanceOf(RegExp);
    expect(REDACTOR_PATTERNS.ssn).toBeInstanceOf(RegExp);
    expect(REDACTOR_PATTERNS.creditCard).toBeInstanceOf(RegExp);
    expect(REDACTOR_PATTERNS.bearerToken).toBeInstanceOf(RegExp);
    expect(REDACTOR_PATTERNS.sensitiveKey).toBeInstanceOf(RegExp);
  });

  describe('pattern matching', () => {
    it('email should match email addresses', () => {
      REDACTOR_PATTERNS.email.lastIndex = 0;
      expect(REDACTOR_PATTERNS.email.test('john@example.com')).toBe(true);
      REDACTOR_PATTERNS.email.lastIndex = 0;
      expect(
        REDACTOR_PATTERNS.email.test('john.doe+test@sub.example.org'),
      ).toBe(true);
    });

    it('creditCard should match credit card numbers', () => {
      // Reset lastIndex due to global flag
      REDACTOR_PATTERNS.creditCard.lastIndex = 0;
      expect(REDACTOR_PATTERNS.creditCard.test('4111111111111111')).toBe(true);
      REDACTOR_PATTERNS.creditCard.lastIndex = 0;
      expect(REDACTOR_PATTERNS.creditCard.test('4111-1111-1111-1111')).toBe(
        true,
      );
      REDACTOR_PATTERNS.creditCard.lastIndex = 0;
      expect(REDACTOR_PATTERNS.creditCard.test('4111 1111 1111 1111')).toBe(
        true,
      );
    });

    it('ssn should match SSN patterns', () => {
      REDACTOR_PATTERNS.ssn.lastIndex = 0;
      expect(REDACTOR_PATTERNS.ssn.test('123-45-6789')).toBe(true);
      REDACTOR_PATTERNS.ssn.lastIndex = 0;
      expect(REDACTOR_PATTERNS.ssn.test('123456789')).toBe(true);
    });

    it('phone should match US phone numbers', () => {
      REDACTOR_PATTERNS.phone.lastIndex = 0;
      expect(REDACTOR_PATTERNS.phone.test('555-123-4567')).toBe(true);
      REDACTOR_PATTERNS.phone.lastIndex = 0;
      expect(REDACTOR_PATTERNS.phone.test('555.123.4567')).toBe(true);
      REDACTOR_PATTERNS.phone.lastIndex = 0;
      expect(REDACTOR_PATTERNS.phone.test('5551234567')).toBe(true);
    });
  });
});

describe('REDACTOR_PRESETS', () => {
  it('should export preset configurations for advanced users', () => {
    expect(REDACTOR_PRESETS['default']).toBeDefined();
    expect(REDACTOR_PRESETS['strict']).toBeDefined();
    expect(REDACTOR_PRESETS['pci-dss']).toBeDefined();
  });

  it('presets should have required properties', () => {
    expect(REDACTOR_PRESETS['default'].replacement).toBe('[REDACTED]');
    expect(REDACTOR_PRESETS['default'].keyPatterns).toBeDefined();
    expect(REDACTOR_PRESETS['default'].valuePatterns).toBeDefined();
  });
});

describe('built-in value masking', () => {
  const redact = createAttributeRedactor('strict');

  it('masks a spaced IBAN whole instead of as a card number', () => {
    expect(redact('note', 'IBAN DE89 3704 0044 0532 0130 00')).toBe(
      'IBAN DE89****000',
    );
  });

  it('leaves a pnpm store path alone', () => {
    const path = 'node_modules/.pnpm/foo@1.2.3/node_modules/foo';
    expect(redact('code.filepath', path)).toBe(path);
  });

  it.each([
    ['user@example.com_x', 'u***@***.com_x'],
    ['user@example.com1', 'u***@***.com1'],
    [`${'x'.repeat(80)}@example.com`, 'x***@***.com'],
  ])('masks the whole address in %s', (input, masked) => {
    expect(redact('note', input)).toBe(masked);
  });

  it('stays linear on long inputs that almost match', () => {
    const started = performance.now();
    redact('body', 'a'.repeat(50_000));
    redact('body', 'eyJ-'.repeat(12_500));
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('edge cases', () => {
  let mockProcessor: MockSpanProcessor;

  beforeEach(() => {
    mockProcessor = new MockSpanProcessor();
  });

  it('should handle empty attributes', () => {
    const processor = new AttributeRedactingProcessor(mockProcessor, {
      redactor: 'default',
    });

    const span = createMockReadableSpan({});
    processor.onEnd(span);

    expect(mockProcessor.endedSpans).toHaveLength(1);
    expect(Object.keys(mockProcessor.endedSpans[0]!.attributes)).toHaveLength(
      0,
    );
  });

  it('should handle partial email redaction in mixed content', () => {
    const processor = new AttributeRedactingProcessor(mockProcessor, {
      redactor: 'default',
    });

    const span = createMockReadableSpan({
      message: 'User john@example.com signed up',
    });
    processor.onEnd(span);

    expect(mockProcessor.endedSpans[0]!.attributes.message).toBe(
      'User j***@***.com signed up',
    );
  });

  it('should handle multiple PII in same value', () => {
    const processor = new AttributeRedactingProcessor(mockProcessor, {
      redactor: 'default',
    });

    const span = createMockReadableSpan({
      contacts: 'Email: john@example.com, Phone: +1 555-123-4567',
    });
    processor.onEnd(span);

    expect(mockProcessor.endedSpans[0]!.attributes.contacts).toBe(
      'Email: j***@***.com, Phone: +1******67',
    );
  });
});

describe('normalizeAttributeRedactorConfig', () => {
  it('should preserve preset strings', () => {
    expect(normalizeAttributeRedactorConfig('default')).toBe('default');
  });

  it('should normalize regex-like values from serialized config', () => {
    const normalized = normalizeAttributeRedactorConfig({
      keyPatterns: ['password'],
      patterns: [{ source: String.raw`Bearer\s+\w+`, flags: 'gi' }],
      valuePatterns: [
        {
          name: 'customerId',
          pattern: { source: String.raw`CUST-\d{4}`, flags: 'g' },
          replacement: 'CUST-***',
        },
      ],
      paths: ['user.token'],
      builtins: ['email', 'jwt'],
      replacement: '[MASKED]',
    });

    expect(normalized).toMatchObject({
      keyPatterns: [expect.any(RegExp)],
      patterns: [expect.any(RegExp)],
      valuePatterns: [{ pattern: expect.any(RegExp) }],
      paths: ['user.token'],
      builtins: ['email', 'jwt'],
      replacement: '[MASKED]',
    });
  });

  it('should return undefined for unsupported raw values', () => {
    expect(normalizeAttributeRedactorConfig(42)).toBeUndefined();
    expect(normalizeAttributeRedactorConfig(null)).toBeUndefined();
  });
});

describe('credentials and false positives', () => {
  const redact = createAttributeRedactor('default');

  it('redacts any key ending in a credential word, and keeps counters', () => {
    expect(redact('region', 'ASIA_PACIFIC_SOUTHEAST_2')).toBe(
      'ASIA_PACIFIC_SOUTHEAST_2',
    );
    expect(redact('env', 'npm_config_user_agent_value')).toBe(
      'npm_config_user_agent_value',
    );
    for (const key of [
      'newPassword',
      'client_secret',
      'accessToken',
      'x-api-key',
      'aws.credentials',
      'proxy-authorization',
    ]) {
      expect(redact(key, 'v')).toBe('[REDACTED]');
    }
    for (const key of [
      'totalTokens',
      'gen_ai.usage.input_tokens',
      'tokensPerSecond',
      'oauth.provider',
      'author',
    ]) {
      expect(redact(key, 'v')).toBe('v');
    }
  });

  it("leaves a UUID's digit groups alone and still masks cards", () => {
    const path = '/api/orders/00000000-0000-4000-8000-000000000000';
    expect(redact('url.path', path)).toBe(path);
    expect(redact('note', 'pay 4111-1111-1111-1111 now')).toBe(
      'pay ****1111 now',
    );
    expect(redact('note', '4111 1111 1111 1111')).toBe('****1111');
  });

  it('masks vendor tokens to their prefix under any key', () => {
    expect(
      redact(
        'note',
        'ghp_abcdefghijklmnopqrstuvwxyz0123456789 sk-ant-api03-abc123def456ghi789 AKIAIOSFODNN7EXAMPLE sk_live_abcdefghijklmnop1234 xoxb-1234567890-abcdefghij',
      ),
    ).toBe('ghp_*** sk-ant-*** AKIA*** sk_live_*** xoxb-***');
  });

  it('masks a PEM private key after its header, whole or truncated', () => {
    expect(
      redact(
        'k',
        'a -----BEGIN RSA PRIVATE KEY-----\nMIIEvQ\n-----END RSA PRIVATE KEY----- b',
      ),
    ).toBe('a -----BEGIN RSA PRIVATE KEY-----*** b');
    expect(redact('k', '-----BEGIN PRIVATE KEY-----\nMIIE')).toBe(
      '-----BEGIN PRIVATE KEY-----***',
    );
  });

  it('masks the password in a URL and keeps the host', () => {
    expect(
      redact(
        'db.connection_string',
        'postgres://app:s3cret@db.example.com:5432/x',
      ),
    ).toBe('postgres://app:***@db.example.com:5432/x');
    expect(redact('note', 'see https://example.com/a@b')).toBe(
      'see https://example.com/a@b',
    );
  });

  it('stays linear on long inputs', () => {
    const start = performance.now();
    redact('x', 'a.'.repeat(50_000));
    redact('x', `-----BEGIN PRIVATE KEY-----${'A'.repeat(100_000)}`);
    redact('x', `sk-${'a-'.repeat(50_000)}`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
