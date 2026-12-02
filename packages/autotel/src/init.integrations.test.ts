import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trace, context, propagation } from '@opentelemetry/api';
import type { AutotelSdk, AutotelSdkOptions } from './sdk';
import type { DeepMockProxy } from 'vitest-mock-extended';
import { mockDeep } from 'vitest-mock-extended';
import {
  _setAutoInstrumentationsLoader,
  _resetAutoInstrumentationsLoader,
  type InstrumentationSwitches,
} from './init';
import type {
  Instrumentation,
  InstrumentationConfig,
} from '@opentelemetry/instrumentation';
import type {
  MeterProvider,
  TracerProvider,
  LoggerProvider,
} from '@opentelemetry/api';
import type { UnknownRecord } from './values';

/** Pino's own field bag: what LogFn takes, mirrored by this fake logger. */
type LogFields = UnknownRecord;

/** What an exporter or instrumentation was constructed with. */
type RecordedOptions = Record<string, ConfigValue>;

/** A value inside a recorded options bag. */
type ConfigValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | ((...args: never[]) => ConfigValue)
  | Array<ConfigValue>
  | { [key: string]: ConfigValue };

type SdkRecord = {
  options: RecordedOptions;
  instance: DeepMockProxy<AutotelSdk>;
};

const mockedModules = [
  './sdk',
  '@opentelemetry/exporter-trace-otlp-http',
  '@opentelemetry/exporter-metrics-otlp-http',
  '@opentelemetry/sdk-metrics',
];

// Mock instrumentation classes with exact names from OpenTelemetry.
// AutotelSdk.start() calls lifecycle hooks on each instrumentation instance.
class MockInstrumentationBase implements Instrumentation {
  instrumentationName = 'mock-instrumentation';
  instrumentationVersion = '1.0.0';
  config: InstrumentationConfig;

  constructor(config: InstrumentationConfig & RecordedOptions = {}) {
    this.config = config;
  }

  setConfig(config: InstrumentationConfig) {
    this.config = config;
  }
  getConfig(): InstrumentationConfig {
    return this.config;
  }
  setTracerProvider(_provider: TracerProvider) {}
  setMeterProvider(_provider: MeterProvider) {}
  setLoggerProvider(_provider: LoggerProvider) {}
  enable() {}
  disable() {}
}

class MongoDBInstrumentation extends MockInstrumentationBase {}

class MongooseInstrumentation extends MockInstrumentationBase {}

class HttpInstrumentation extends MockInstrumentationBase {}

async function loadInitWithMocks() {
  const sdkInstances: SdkRecord[] = [];
  const traceExporterOptions: RecordedOptions[] = [];
  const metricExporterOptions: RecordedOptions[] = [];
  const autoInstrumentationsConfig: InstrumentationSwitches[] = [];
  const logMessages: {
    level: string;
    message: string;
  }[] = [];

  class MockSdk {
    constructor(options: RecordedOptions) {
      const instance = mockDeep<AutotelSdk>();
      instance.start.mockImplementation(() => {});
      instance.shutdown.mockResolvedValue();
      sdkInstances.push({ options, instance });
      return instance;
    }
  }

  class MockOTLPTraceExporter {
    options: RecordedOptions;

    constructor(options: RecordedOptions) {
      this.options = options;
      traceExporterOptions.push(options);
    }

    export(): void {}
  }

  class MockOTLPMetricExporter {
    options: RecordedOptions;

    constructor(options: RecordedOptions) {
      this.options = options;
      metricExporterOptions.push(options);
    }

    export(): void {}
  }

  class MockPeriodicExportingMetricReader {
    constructor(public options: RecordedOptions) {}
  }

  // Mock getNodeAutoInstrumentations function
  const mockGetNodeAutoInstrumentations = vi.fn(
    (config?: InstrumentationSwitches) => {
      if (config) {
        autoInstrumentationsConfig.push(config);
      }

      // Simulate returning auto-instrumentations based on config
      const instrumentations: AutotelSdkOptions['instrumentations'] = [];

      // If MongoDB is not explicitly disabled, add it
      if (
        !config ||
        !config['@opentelemetry/instrumentation-mongodb'] ||
        config['@opentelemetry/instrumentation-mongodb'].enabled !== false
      ) {
        instrumentations.push(new MongoDBInstrumentation());
      }

      // If Mongoose is not explicitly disabled, add it
      if (
        !config ||
        !config['@opentelemetry/instrumentation-mongoose'] ||
        config['@opentelemetry/instrumentation-mongoose'].enabled !== false
      ) {
        instrumentations.push(new MongooseInstrumentation());
      }

      // If HTTP is not explicitly disabled, add it
      if (
        !config ||
        !config['@opentelemetry/instrumentation-http'] ||
        config['@opentelemetry/instrumentation-http'].enabled !== false
      ) {
        instrumentations.push(new HttpInstrumentation());
      }

      return instrumentations;
    },
  );

  // Mock logger to capture log messages (Pino-compatible signature: extra, message)
  const mockLogger = {
    info: vi.fn((extra: LogFields | string, msg?: string) => {
      logMessages.push({ level: 'info', message: msg || '' });
    }),
    warn: vi.fn((extra: LogFields | string, msg?: string) => {
      logMessages.push({ level: 'warn', message: msg || '' });
    }),
    error: vi.fn((extra: LogFields | string, msg?: string) => {
      logMessages.push({ level: 'error', message: msg || '' });
    }),
    debug: vi.fn((extra: LogFields | string, msg?: string) => {
      logMessages.push({ level: 'debug', message: msg || '' });
    }),
  };

  /* oxlint-disable anti-slop/no-module-mocking -- init() exposes no seam for the statically imported exporter classes this harness records */
  vi.doMock('./sdk', () => ({
    AutotelSdk: MockSdk,
    releaseOtelGlobals: vi.fn(),
    adoptInstrumentations: vi.fn(),
  }));

  vi.doMock('@opentelemetry/exporter-trace-otlp-http', () => ({
    OTLPTraceExporter: MockOTLPTraceExporter,
  }));

  vi.doMock('@opentelemetry/exporter-metrics-otlp-http', () => ({
    OTLPMetricExporter: MockOTLPMetricExporter,
  }));

  vi.doMock('@opentelemetry/sdk-metrics', () => ({
    PeriodicExportingMetricReader: MockPeriodicExportingMetricReader,
  }));

  // vi.doMock is not hoisted, so ./init must be imported after the mocks
  // above are registered; a static import would bind the unmocked module.
  // eslint-disable-next-line eslint-js/no-restricted-syntax
  const initModule = await import('./init');

  // Inject the mock loader via the exported setter
  initModule._setAutoInstrumentationsLoader(
    () => mockGetNodeAutoInstrumentations,
  );

  return {
    init: initModule.init,
    getConfig: initModule.getConfig,
    sdkInstances,
    traceExporterOptions,
    metricExporterOptions,
    autoInstrumentationsConfig,
    logMessages,
    mockLogger,
    mockGetNodeAutoInstrumentations,
    initModule,
  };
}

describe('init() integrations vs instrumentations', () => {
  beforeEach(() => {
    vi.resetModules();
    _resetAutoInstrumentationsLoader();
  });

  afterEach(async () => {
    for (const mod of mockedModules) {
      vi.doUnmock(mod);
    }
    vi.clearAllMocks();
    _resetAutoInstrumentationsLoader();
    delete process.env.AUTOTEL_METRICS;
    // Reset global OTel state that can leak between forked test files
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it('excludes manual instrumentations from auto-instrumentations when autoInstrumentations: true', async () => {
    const {
      init,
      sdkInstances,
      autoInstrumentationsConfig,
      mockLogger,
      logMessages,
    } = await loadInitWithMocks();

    const manualMongoDBInstrumentation = new MongoDBInstrumentation({
      requireParentSpan: false,
    });
    const manualMongooseInstrumentation = new MongooseInstrumentation({
      requireParentSpan: false,
    });

    init({
      service: 'test-app',
      autoInstrumentations: true,
      instrumentations: [
        manualMongoDBInstrumentation,
        manualMongooseInstrumentation,
      ],
      logger: mockLogger,
    });

    // Check that auto-instrumentations were called with exclusion config
    expect(autoInstrumentationsConfig).toHaveLength(1);
    const config = autoInstrumentationsConfig[0]!;
    expect(config['@opentelemetry/instrumentation-mongodb']).toEqual({
      enabled: false,
    });
    expect(config['@opentelemetry/instrumentation-mongoose']).toEqual({
      enabled: false,
    });

    // Check that manual instrumentations are in the final list
    // init() constructs exactly one SDK, so the last record is this run's.
    const options = sdkInstances.at(-1)!.options;
    // SAFETY: init() passes the instrumentations it resolved; the assertions
    // below are about which ones ended up in that list.
    const instrumentations = options.instrumentations as unknown[];
    expect(instrumentations).toContain(manualMongoDBInstrumentation);
    expect(instrumentations).toContain(manualMongooseInstrumentation);

    // Check that warning was logged about detected manual instrumentations
    const manualInstrumentationWarnings = logMessages.filter(
      (log) => log.level === 'info' && log.message.includes('Detected manual'),
    );
    expect(manualInstrumentationWarnings).toHaveLength(1);
    expect(manualInstrumentationWarnings[0]!.message).toContain(
      'Detected manual instrumentations',
    );
    expect(manualInstrumentationWarnings[0]!.message).toContain(
      'MongoDBInstrumentation',
    );
    expect(manualInstrumentationWarnings[0]!.message).toContain(
      'MongooseInstrumentation',
    );
  });

  it('excludes manual instrumentations from specific autoInstrumentations list', async () => {
    const {
      init,
      sdkInstances,
      autoInstrumentationsConfig,
      mockLogger,
      logMessages,
    } = await loadInitWithMocks();

    const manualMongoDBInstrumentation = new MongoDBInstrumentation({
      requireParentSpan: false,
    });

    init({
      service: 'test-app',
      autoInstrumentations: ['http', 'mongodb'],
      instrumentations: [manualMongoDBInstrumentation],
      logger: mockLogger,
    });

    // Check that auto-instrumentations were called with MongoDB disabled
    expect(autoInstrumentationsConfig).toHaveLength(1);
    const config = autoInstrumentationsConfig[0]!;
    expect(config['@opentelemetry/instrumentation-mongodb']).toEqual({
      enabled: false,
    });
    expect(config['@opentelemetry/instrumentation-http']).toEqual({
      enabled: true,
      applyCustomAttributesOnSpan: expect.any(Function),
    });

    // Check that manual MongoDB instrumentation is in the final list
    // init() constructs exactly one SDK, so the last record is this run's.
    const options = sdkInstances.at(-1)!.options;
    // SAFETY: init() passes the instrumentations it resolved; the assertions
    // below are about which ones ended up in that list.
    const instrumentations = options.instrumentations as unknown[];
    expect(instrumentations).toContain(manualMongoDBInstrumentation);

    // Check that warning was logged about detected manual instrumentations
    const manualInstrumentationWarnings = logMessages.filter(
      (log) => log.level === 'info' && log.message.includes('Detected manual'),
    );
    expect(manualInstrumentationWarnings).toHaveLength(1);
    expect(manualInstrumentationWarnings[0]!.message).toContain(
      'MongoDBInstrumentation',
    );
  });

  it('does not log warning when no manual instrumentations provided', async () => {
    const { init, mockLogger, logMessages } = await loadInitWithMocks();

    init({
      service: 'test-app',
      autoInstrumentations: true,
      logger: mockLogger,
    });

    // Check that no warning was logged
    const infoMessages = logMessages.filter(
      (log) => log.level === 'info' && log.message.includes('Detected manual'),
    );
    expect(infoMessages).toHaveLength(0);
  });

  it('does not log warning when autoInstrumentations is false', async () => {
    const { init, mockLogger, logMessages } = await loadInitWithMocks();

    const manualMongoDBInstrumentation = new MongoDBInstrumentation({
      requireParentSpan: false,
    });

    init({
      service: 'test-app',
      autoInstrumentations: false,
      instrumentations: [manualMongoDBInstrumentation],
      logger: mockLogger,
    });

    // Check that no warning was logged
    const infoMessages = logMessages.filter(
      (log) => log.level === 'info' && log.message.includes('Detected manual'),
    );
    expect(infoMessages).toHaveLength(0);
  });

  it('handles object-style autoInstrumentations config with manual instrumentations', async () => {
    const { init, sdkInstances, autoInstrumentationsConfig, mockLogger } =
      await loadInitWithMocks();

    const manualMongoDBInstrumentation = new MongoDBInstrumentation({
      requireParentSpan: false,
    });

    init({
      service: 'test-app',
      autoInstrumentations: {
        http: { enabled: true },
        mongodb: { enabled: true },
      },
      instrumentations: [manualMongoDBInstrumentation],
      logger: mockLogger,
    });

    // Check that auto-instrumentations were called with MongoDB disabled
    expect(autoInstrumentationsConfig).toHaveLength(1);
    const config = autoInstrumentationsConfig[0]!;
    expect(config['@opentelemetry/instrumentation-mongodb']).toEqual({
      enabled: false,
    });

    // Check that manual MongoDB instrumentation is in the final list
    // init() constructs exactly one SDK, so the last record is this run's.
    const options = sdkInstances.at(-1)!.options;
    // SAFETY: init() passes the instrumentations it resolved; the assertions
    // below are about which ones ended up in that list.
    const instrumentations = options.instrumentations as unknown[];
    expect(instrumentations).toContain(manualMongoDBInstrumentation);
  });

  it('drops incoming trace context on a hand-built http instrumentation with trustIncomingTraceContext: false', async () => {
    const { init, mockLogger } = await loadInitWithMocks();
    const http = new HttpInstrumentation();
    http.instrumentationName = '@opentelemetry/instrumentation-http';
    const untouched = new HttpInstrumentation();
    untouched.instrumentationName = '@opentelemetry/instrumentation-http';

    init({
      service: 'test-app',
      instrumentations: [http],
      trustIncomingTraceContext: false,
      logger: mockLogger,
    });

    const incoming = {
      headers: {
        traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
      },
    };
    // SAFETY: init() set the hook; the instrumentation types it this way.
    const { startIncomingSpanHook } = http.getConfig() as {
      startIncomingSpanHook: (request: typeof incoming) => object;
    };
    startIncomingSpanHook(incoming);

    expect(incoming.headers).toEqual({});
    expect(untouched.getConfig()).not.toHaveProperty('startIncomingSpanHook');
  });

  it('keeps incoming trace context by default', async () => {
    const { init, mockLogger } = await loadInitWithMocks();
    const http = new HttpInstrumentation();
    http.instrumentationName = '@opentelemetry/instrumentation-http';

    init({ service: 'test-app', instrumentations: [http], logger: mockLogger });

    expect(http.getConfig()).not.toHaveProperty('startIncomingSpanHook');
  });

  it('works correctly when no conflicts exist', async () => {
    const { init, sdkInstances, mockLogger, logMessages } =
      await loadInitWithMocks();

    const manualHttpInstrumentation = new HttpInstrumentation({
      requireParentSpan: false,
    });

    init({
      service: 'test-app',
      autoInstrumentations: ['mongodb', 'mongoose'],
      instrumentations: [manualHttpInstrumentation],
      logger: mockLogger,
    });

    // Check that manual instrumentation is in the final list
    // init() constructs exactly one SDK, so the last record is this run's.
    const options = sdkInstances.at(-1)!.options;
    // SAFETY: init() passes the instrumentations it resolved; the assertions
    // below are about which ones ended up in that list.
    const instrumentations = options.instrumentations as unknown[];
    expect(instrumentations).toContain(manualHttpInstrumentation);

    // Check that warning was logged (because manual HTTP provided with auto-integrations)
    const manualInstrumentationWarnings = logMessages.filter(
      (log) => log.level === 'info' && log.message.includes('Detected manual'),
    );
    expect(manualInstrumentationWarnings).toHaveLength(1);
    expect(manualInstrumentationWarnings[0]!.message).toContain(
      'HttpInstrumentation',
    );
  });

  it('prints setup warnings to the console when no logger is passed, unless silent', async () => {
    // Tests run from packages/autotel ("type": "module") without the loader hook.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { init } = await loadInitWithMocks();

    init({ service: 'test-app', autoInstrumentations: true });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('without the OTel loader hook'),
    );

    warn.mockClear();
    init({ service: 'test-app', autoInstrumentations: true, silent: true });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
