/**
 * The invocation span every Lambda entry point creates (`wrapHandler`,
 * `traceLambda`, `tracingMiddleware`): its name, kind and attributes, and
 * what it records about the response or the error.
 */
import { SpanKind, type Attributes } from '@opentelemetry/api';
import type { LambdaContext, LambdaEvent } from '../types';
import { buildLambdaAttributes } from '../attributes';
import {
  detectTriggerType,
  messageConsumerAttributes,
} from './context-extractor';

const MAX_ERROR_MESSAGE_LENGTH = 500;
const MAX_RESPONSE_LENGTH = 4096;

/** Functions this instance has run; the first invocation of each is cold. */
const warm = new Set<string>();

export interface InvocationSpan {
  name: string;
  /** `CONSUMER` for an invocation that delivers messages. */
  kind: SpanKind | undefined;
  attributes: Attributes;
}

export function invocationSpan(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the handler's own event type; only optional fields are probed below
  event: unknown,
  lambdaContext: LambdaContext,
): InvocationSpan {
  const functionName = lambdaContext.functionName;
  const coldStart = !warm.has(functionName);
  warm.add(functionName);

  // SAFETY: only optional fields are probed, and an event with none of them
  // is trigger "other" with no messaging attributes.
  const lambdaEvent = event as LambdaEvent;
  const messaging = messageConsumerAttributes(lambdaEvent);
  const attributes: Attributes = {
    ...buildLambdaAttributes({
      awsRequestId: lambdaContext.awsRequestId,
      functionName,
      functionVersion: lambdaContext.functionVersion,
      coldStart,
      trigger: detectTriggerType(lambdaEvent),
    }),
    ...messaging,
  };
  // arn:aws:lambda:region:account-id:function:name
  const accountId = lambdaContext.invokedFunctionArn.split(':')[4];
  if (accountId) attributes['cloud.account.id'] = accountId;
  const region = process.env.AWS_REGION;
  if (region) attributes['cloud.region'] = region;

  return {
    name: `lambda.${functionName}`,
    kind: messaging ? SpanKind.CONSUMER : undefined,
    attributes,
  };
}

function truncate(message: string): string {
  return message.length <= MAX_ERROR_MESSAGE_LENGTH
    ? message
    : `${message.slice(0, MAX_ERROR_MESSAGE_LENGTH)}... (truncated)`;
}

/** `lambda.response` for `captureResponse`, or its size when it is too large. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a handler may return anything; only its JSON is read
export function responseAttributes(response: unknown): Attributes {
  if (response == null) return {};
  let json: string;
  try {
    json = JSON.stringify(response);
  } catch {
    return { 'lambda.response.serialization_failed': true };
  }
  return json.length <= MAX_RESPONSE_LENGTH
    ? { 'lambda.response': json }
    : {
        'lambda.response.truncated': true,
        'lambda.response.size': json.length,
      };
}

export interface InvocationError {
  message: string;
  attributes: Attributes;
}

/** Anything can be thrown, also what throws when it is read. */
function unlessItThrows<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** The span status message and `exception.*` attributes for a failed invocation. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a handler can throw anything
export function invocationError(error: unknown): InvocationError {
  const thrown = unlessItThrows(() =>
    error instanceof Error ? error : undefined,
  );
  const message = truncate(
    unlessItThrows(() => (thrown ? String(thrown.message) : String(error))) ??
      unlessItThrows(() => Object.prototype.toString.call(error)) ??
      'unprintable',
  );
  const attributes: Attributes = {
    'exception.type': unlessItThrows(() => thrown?.constructor.name) ?? 'Error',
    'exception.message': message,
  };
  const stack = unlessItThrows(() => thrown?.stack);
  // `Error.prepareStackTrace` can make it anything.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the one check there is for it
  if (typeof stack === 'string' && stack)
    attributes['exception.stacktrace'] = stack.slice(
      0,
      MAX_ERROR_MESSAGE_LENGTH,
    );
  return { message, attributes };
}
