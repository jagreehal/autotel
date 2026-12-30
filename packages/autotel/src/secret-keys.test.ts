import type { AnyValue } from '@opentelemetry/api';
import { describe, expect, it } from 'vitest';
import { createAttributeRedactor } from './attribute-redacting-processor';

describe('secrets in tool definitions', () => {
  const key = 'gen_ai.tool.definitions';
  const redact = (value: AnyValue, config = {}) =>
    JSON.parse(
      String(createAttributeRedactor(config)(key, JSON.stringify(value))),
    );
  const keyPatterns = [/password|token|authorization/i];
  const tool = (properties: AnyValue) => [
    { name: 'login', parameters: { type: 'object', properties } },
  ];

  it('keeps the inputs a schema names', () => {
    const inputs = tool({
      password: { type: 'string', description: 'At least 8 characters' },
      default: { type: 'object', properties: { token: { type: 'string' } } },
      tokens: { type: 'array', items: { type: 'string', minLength: 3 } },
    });
    expect(redact(inputs, { keyPatterns })).toEqual(inputs);
  });

  it('hides the values a schema holds for them', () => {
    const schema = (secret: string) =>
      tool({
        password: { type: 'string', default: secret, examples: secret },
        user: {
          properties: { token: { type: 'string', const: secret } },
          default: { name: 'ada', password: secret },
        },
        tokens: { items: { type: 'string', enum: secret } },
      });
    expect(redact(schema('hunter2'), { keyPatterns })).toEqual(
      schema('[REDACTED]'),
    );
  });

  it('hides credentials beside the schema', () => {
    const server = (secret: string) => [
      { type: 'mcp', headers: { Authorization: secret } },
    ];
    expect(redact(server('hunter2'), { keyPatterns })).toEqual(
      server('[REDACTED]'),
    );
  });

  it('matches a path to a nested input', () => {
    const schema = (pin: string) =>
      tool({ customer: { properties: { pin: { default: pin } } } });
    const branches = (pin: string) =>
      tool({
        customer: { anyOf: [{ properties: { pin: { default: pin } } }] },
      });
    const config = { paths: ['customer.pin'] };
    for (const definition of [schema, branches])
      expect(redact(definition('1234'), config)).toEqual(
        definition('[REDACTED]'),
      );
    const field = `${key}.0.properties.customer.anyOf.1.properties.pin.default`;
    expect(createAttributeRedactor(config)(field, '1234')).toBe('[REDACTED]');
  });

  it('matches an input named after a schema word', () => {
    const schema = (value: string) =>
      tool({ items: { default: value }, 'x.pin': { default: value } });
    expect(redact(schema('a'), { paths: ['items', 'x.pin'] })).toEqual(
      schema('[REDACTED]'),
    );
  });

  it('applies a rule written for the attribute itself', () => {
    const field = `${key}.0.parameters.properties.city.description`;
    for (const config of [
      { paths: [field] },
      { keyPatterns: [/^gen_ai\.tool\..*\.description$/] },
    ])
      expect(createAttributeRedactor(config)(field, 'a')).toBe('[REDACTED]');
  });

  it('reads a definition on a log record', () => {
    const log = createAttributeRedactor({ keyPatterns });
    const input = `${key}.0.parameters.properties.password`;
    expect(log(`${input}.type`, 'string')).toBe('string');
    expect(log(`${input}.default`, 'hunter2')).toBe('[REDACTED]');
  });
});
