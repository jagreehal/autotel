/**
 * Main-thread jank.
 *
 * A long frame is the browser telling you the page stopped responding for a
 * while. OpenTelemetry already names this signal `app.jank`, so that is what
 * this emits — the same observation a mobile SDK reports, under the same name,
 * so one dashboard covers both.
 *
 * Long animation frames are used where the browser has them: unlike a long
 * task they say which script ran, and include rendering. Elsewhere, long
 * tasks.
 */

import { emitEvent } from './emit-event';
import { APP, AUTOTEL_WEB, WEB_EVENT } from './semconv';
import { stripUrl } from './url-privacy';

/**
 * The browser reports a task or frame as long past 50ms. Expressed in
 * **seconds**, because `app.jank.threshold` and `app.jank.period` are
 * documented in seconds — recording 50 there would claim a fifty-second frame
 * budget.
 */
const LONG_TASK_THRESHOLD_SECONDS = 0.05;
const MAX_URL_LENGTH = 1024;

export interface LongTasksConfig {
  debug: boolean;
  /** Applied to the script URL, function and invoker before they leave. */
  redactor?: (value: string) => string;
}

/** The fields of a long-animation-frame script entry read here. */
interface ScriptTiming {
  duration: number;
  sourceURL?: string;
  sourceFunctionName?: string;
  invoker?: string;
  invokerType?: string;
}

interface JankEntry {
  duration: number;
  blockingDuration?: number;
  scripts?: ScriptTiming[];
}

/** The longest script's attributes; empty values are left out. */
function scriptAttributes(
  script: ScriptTiming,
  redact: (value: string) => string,
) {
  const values = {
    [AUTOTEL_WEB.JANK_LONGEST_SCRIPT_DURATION]: script.duration / 1000,
    // Redact before capping: a cut through a token leaves a fragment the
    // redactor no longer matches.
    [AUTOTEL_WEB.JANK_LONGEST_SCRIPT_URL]:
      script.sourceURL &&
      redact(stripUrl(script.sourceURL)).slice(0, MAX_URL_LENGTH),
    [AUTOTEL_WEB.JANK_LONGEST_SCRIPT_FUNCTION]:
      script.sourceFunctionName && redact(script.sourceFunctionName),
    [AUTOTEL_WEB.JANK_LONGEST_SCRIPT_INVOKER]:
      script.invoker && redact(script.invoker),
    [AUTOTEL_WEB.JANK_LONGEST_SCRIPT_INVOKER_TYPE]: script.invokerType,
  };
  return Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== undefined && value !== '',
    ),
  );
}

function jankAttributes(entry: JankEntry, redact: (value: string) => string) {
  let longest: ScriptTiming | undefined;
  for (const script of entry.scripts ?? []) {
    if (!longest || script.duration > longest.duration) longest = script;
  }
  return {
    // The window this jank is reported for is the task or frame itself.
    [APP.JANK_PERIOD]: entry.duration / 1000,
    [APP.JANK_THRESHOLD]: LONG_TASK_THRESHOLD_SECONDS,
    // `app.jank.frame_count` is deliberately absent: a long task reports no
    // frames, and a long animation frame is always one.
    ...(entry.blockingDuration !== undefined && {
      [AUTOTEL_WEB.JANK_BLOCKING_DURATION]: entry.blockingDuration / 1000,
    }),
    ...(longest && scriptAttributes(longest, redact)),
  };
}

export function setupLongTaskObserver(config: LongTasksConfig): void {
  if (globalThis.window === undefined || !window.PerformanceObserver) return;
  const redact = config.redactor ?? ((value: string) => value);
  const type = PerformanceObserver.supportedEntryTypes?.includes(
    'long-animation-frame',
  )
    ? 'long-animation-frame'
    : 'longtask';

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        // SAFETY: both entry types carry `duration`; the frame fields are
        // optional and checked before use.
        emitEvent(WEB_EVENT.JANK, jankAttributes(entry as JankEntry, redact));
        if (config.debug) {
          console.debug('[autotel-web] app.jank:', entry.duration, 'ms');
        }
      }
    });
    observer.observe({ type, buffered: true });
  } catch {
    // Unsupported in some browsers; its absence is not an error.
    if (config.debug) {
      console.debug(`[autotel-web] ${type} observer not supported`);
    }
  }
}
