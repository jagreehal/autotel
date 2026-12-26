import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { z as zod3 } from 'zod/v3';
import { manifestDigest } from './manifest-digest.js';

it('leaves a Zod 3 output schema description getter unread', async () => {
  const read = vi.fn(() => 'description');
  const outputSchema = zod3.object({ value: zod3.string() });
  Object.defineProperty(outputSchema, 'description', { get: read });

  await manifestDigest('tool', 'example', { outputSchema });

  expect(read).not.toHaveBeenCalled();
});

it('does not invoke an inherited array getter in output schema metadata', async () => {
  const read = vi.fn(() => 'example');
  const examples: string[] = [];
  examples.length = 1;
  const prototype = Object.create(Array.prototype);
  Object.defineProperty(prototype, '0', { get: read });
  Object.setPrototypeOf(examples, prototype);
  const outputSchema = z.object({ value: z.string().meta({ examples }) });

  await manifestDigest('tool', 'example', { outputSchema });

  expect(read).not.toHaveBeenCalled();
});

it('does not invoke a raw output shape field named _zod', async () => {
  const read = vi.fn(() => z.string());
  const outputSchema = Object.defineProperty({}, '_zod', {
    enumerable: true,
    get: read,
  });

  await manifestDigest('tool', 'example', { outputSchema });

  expect(read).not.toHaveBeenCalled();
});

it('does not invoke an inherited array getter in a list of required fields', async () => {
  const read = vi.fn(() => 'value');
  const required: string[] = [];
  required.length = 1;
  const prototype = Object.create(Array.prototype);
  Object.defineProperty(prototype, '0', { get: read });
  Object.defineProperty(prototype, Symbol.iterator, { get: read });
  Object.setPrototypeOf(required, prototype);

  const made = await manifestDigest('tool', 'example', {
    outputSchema: { type: 'object', required },
  });

  expect(made).toMatch(/^[0-9a-f]{16}$/);
  expect(read).not.toHaveBeenCalled();
});

it('invokes no getter put on a definition in an output schema', async () => {
  const read = vi.fn(() => 'read');
  const noted = zod3.string().describe('Said');
  for (const name of ['checks', 'coerce'])
    Object.defineProperty(noted._def, name, { enumerable: true, get: read });
  const four = z.string();
  Object.defineProperty(four._zod.def, 'error', {
    enumerable: true,
    get: read,
  });
  const digests = [];
  for (const outputSchema of [
    zod3.object({ noted }),
    zod3.object({ noted: zod3.string().describe('Other') }),
    z.object({ four }),
  ])
    digests.push(await manifestDigest('tool', 'example', { outputSchema }));

  expect(read).not.toHaveBeenCalled();
  expect(new Set(digests).size).toBe(3);
  expect(digests).not.toContain(undefined);
});

it('sees what is beside a field called toJSON', async () => {
  const digests = [];
  for (const field of ['inputSchema', 'outputSchema'])
    for (const value of [z.string(), z.number()])
      for (const toJSON of [z.string(), z.number()])
        for (const fields of [
          { toJSON, value },
          z.object({ toJSON, value }),
          { type: 'object', properties: { toJSON: {}, value: { value } } },
        ])
          digests.push(
            await manifestDigest('tool', 'example', { [field]: fields }),
          );

  expect(digests).not.toContain(undefined);
  expect(new Set(digests).size).toBe(20);
});

it('sees the data of an output value that says something else', async () => {
  const digests = [];
  for (const value of ['a', 'b'])
    digests.push(
      await manifestDigest('tool', 'example', {
        outputSchema: { const: { value, toJSON: () => 'x' } },
      }),
    );

  expect(new Set(digests).size).toBe(2);
});

it('sees what is beside a getter called ~standard', async () => {
  const read = vi.fn(() => z.string());
  const digests = [];
  for (const value of [z.string(), z.number()]) {
    const outputSchema = Object.defineProperty({ value }, '~standard', {
      enumerable: true,
      get: read,
    });
    digests.push(await manifestDigest('tool', 'example', { outputSchema }));
  }

  expect(read).not.toHaveBeenCalled();
  expect(digests).not.toContain(undefined);
  expect(new Set(digests).size).toBe(2);
});

it('sees the data of an input default that says something else', async () => {
  const digests = [];
  for (const mode of ['preview', 'preview', 'apply']) {
    const value = { mode, toJSON: () => 'default' };
    digests.push(
      await manifestDigest('tool', 'example', {
        inputSchema: z.object({ q: z.any().default(value) }),
      }),
    );
  }

  expect(digests[0]).toBe(digests[1]);
  expect(digests[2]).not.toBe(digests[0]);
});

it('sees a JSON Schema that has a ~standard of its own', async () => {
  const digests = [];
  for (const field of ['inputSchema', 'outputSchema'])
    for (const extension of ['extension', { of: 'x' }, null])
      for (const type of ['string', 'number'])
        digests.push(
          await manifestDigest('tool', 'example', {
            [field]: {
              type: 'object',
              '~standard': extension,
              properties: { value: { type, '~standard': extension } },
            },
          }),
        );

  expect(digests).not.toContain(undefined);
  expect(new Set(digests).size).toBe(digests.length);
});

it('does not invoke a nested getter called ~standard', async () => {
  const read = vi.fn(() => 'read');
  const value = Object.defineProperty({ sibling: z.string() }, '~standard', {
    enumerable: true,
    get: read,
  });

  await manifestDigest('tool', 'example', {
    outputSchema: { type: 'object', properties: { value } },
  });

  expect(read).not.toHaveBeenCalled();
});
