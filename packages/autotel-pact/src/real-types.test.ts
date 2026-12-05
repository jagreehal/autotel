import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MessageConsumerPact } from '@pact-foundation/pact';
import type { init } from 'autotel';
import { expect, it } from 'vitest';
import {
  createPactLedgerProcessor,
  type MessageConsumerPactLike,
} from './index';

type SpanProcessors = NonNullable<
  NonNullable<Parameters<typeof init>[0]>['spanProcessors']
>;

// Type-checked by `pnpm type-check`: the structural types accept the real classes.
it('accepts Pact-JS MessageConsumerPact and fits autotel spanProcessors', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'autotel-pact-'));
  const pact: MessageConsumerPactLike = new MessageConsumerPact({
    consumer: 'OrderShipper',
    provider: 'OrderService',
    dir,
  });
  const processors: SpanProcessors = [createPactLedgerProcessor({ dir })];
  expect(pact.verify).toBeInstanceOf(Function);
  expect(processors).toHaveLength(1);
});
