import { test } from 'autotel-vitest';
import { expectOwnTrace } from './assertions';

test('first', ({ task }) => expectOwnTrace(task));
test('second has its own trace', ({ task }) => expectOwnTrace(task));
