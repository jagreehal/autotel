// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupLongTaskObserver } from './long-tasks';
import { captureEvents, eventsNamed } from './test-events';

class FakeObserver {
  static last: FakeObserver | undefined;
  static supportedEntryTypes = ['longtask'];
  static observed: string | undefined;
  constructor(
    private readonly callback: (list: { getEntries: () => unknown[] }) => void,
  ) {
    FakeObserver.last = this;
  }
  observe(options: { type: string }): void {
    FakeObserver.observed = options.type;
  }
  disconnect(): void {}
  emit(entries: unknown[]): void {
    this.callback({ getEntries: () => entries });
  }
}

describe('long tasks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    captureEvents();
    FakeObserver.supportedEntryTypes = ['longtask'];
    vi.stubGlobal('PerformanceObserver', FakeObserver);
  });

  it('emits the canonical app.jank event', () => {
    setupLongTaskObserver({ debug: false });
    FakeObserver.last!.emit([{ duration: 137.4, startTime: 900 }]);

    const [event] = eventsNamed('app.jank');
    expect(event).toBeDefined();
    // `app.jank.period` and `.threshold` are documented in SECONDS. Recording
    // 50 for the browser's 50ms long-task threshold would claim a fifty-second
    // frame budget.
    expect(event.attributes['app.jank.period']).toBeCloseTo(0.1374, 4);
    expect(event.attributes['app.jank.threshold']).toBe(0.05);
  });

  it('claims no frame count, because the browser reports none', () => {
    setupLongTaskObserver({ debug: false });
    FakeObserver.last!.emit([{ duration: 60, startTime: 1 }]);
    expect(
      eventsNamed('app.jank')[0].attributes['app.jank.frame_count'],
    ).toBeUndefined();
  });

  it('emits one event per long task', () => {
    setupLongTaskObserver({ debug: false });
    FakeObserver.last!.emit([
      { duration: 60, startTime: 1 },
      { duration: 90, startTime: 2 },
    ]);
    expect(eventsNamed('app.jank')).toHaveLength(2);
  });

  it('does not emit the old homegrown span name', () => {
    setupLongTaskObserver({ debug: false });
    FakeObserver.last!.emit([{ duration: 60, startTime: 1 }]);
    expect(eventsNamed('long_task')).toHaveLength(0);
    expect(
      eventsNamed('app.jank')[0].attributes['app.jank.duration'],
    ).toBeUndefined();
  });

  it('names the longest script of a long animation frame, where supported', () => {
    FakeObserver.supportedEntryTypes = ['longtask', 'long-animation-frame'];
    setupLongTaskObserver({
      debug: false,
      redactor: (value) => value.replaceAll(/user-\d+/g, '[id]'),
    });
    expect(FakeObserver.observed).toBe('long-animation-frame');
    FakeObserver.last!.emit([
      {
        duration: 180,
        blockingDuration: 120,
        scripts: [
          { duration: 20, sourceURL: 'https://app.example.com/a.js' },
          {
            duration: 140,
            sourceURL: 'https://app.example.com/b.js?token=s3cret',
            sourceFunctionName: 'render',
            invoker: 'BUTTON#user-4821.onclick',
            invokerType: 'event-listener',
          },
        ],
      },
    ]);
    expect(eventsNamed('app.jank')[0].attributes).toMatchObject({
      'app.jank.period': 0.18,
      'app.jank.blocking_duration': 0.12,
      'app.jank.longest_script.duration': 0.14,
      'app.jank.longest_script.url': 'https://app.example.com/b.js',
      'app.jank.longest_script.function': 'render',
      'app.jank.longest_script.invoker': 'BUTTON#[id].onclick',
      'app.jank.longest_script.invoker_type': 'event-listener',
    });
  });
});
