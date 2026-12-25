// HTTP surface for issues: list and inspect, change status, send now, and
// manage destinations, automations and run history. Every route sits behind
// the same loopback/Origin guard as the other read-back routes: issues carry
// stack traces and request data, and destinations carry credentials.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import {
  redactDestination,
  type Automation,
  type Destination,
  type IssueStatus,
} from '../issues';
import { asString } from '../widget/attrs';
import { asObject, type JsonObject } from '../widget/utils/json-fields';
import { allowSensitiveRequest } from './origin-guard';
import { BadRequest, readJsonBody, sendJson } from './otlp';
import type { DevtoolsServer } from './server';

const DAY = 86_400_000;
const STATUSES: readonly IssueStatus[] = ['active', 'resolved', 'ignored'];
const REDACTED = '••••';

const REQUIRED = new Map<Destination['type'], string[]>([
  ['webhook', ['url']],
  ['claude-code', ['routineId', 'token']],
  ['cursor', ['url']],
  ['devin', ['orgId', 'token']],
  ['slack', ['url']],
  ['pagerduty', ['routingKey']],
]);
const SECRET_FIELDS = ['secret', 'token', 'authorization', 'routingKey', 'url'];

function isRedacted(value: string): boolean {
  try {
    return decodeURIComponent(value).includes(REDACTED);
  } catch {
    return value.includes(REDACTED);
  }
}

function required(object: JsonObject | undefined): JsonObject {
  if (!object) throw new BadRequest('Expected a JSON object');
  return object;
}

async function readObject(req: IncomingMessage): Promise<JsonObject> {
  return required(asObject(await readJsonBody(req)));
}

function isHttpsOrLoopback(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname))
    );
  } catch {
    return false;
  }
}

/**
 * Validate a destination, keeping stored credentials when the client sends
 * back the redacted placeholder it was shown.
 */
function parseDestination(
  body: JsonObject,
  existing: Destination | undefined,
): Destination {
  // SAFETY: a type that is not one of these has no entry, and is refused below.
  const type = body.type as Destination['type'];
  const requiredFields = REQUIRED.get(type);
  if (!requiredFields)
    throw new BadRequest(`Unknown destination type: ${String(type)}`);
  const merged: JsonObject = { ...body };
  for (const field of SECRET_FIELDS) {
    // URLs carry the placeholder percent-encoded in their query.
    if (existing && isRedacted(asString(merged[field]) ?? '')) {
      merged[field] = asObject(existing)?.[field];
    }
  }
  // Headers come back redacted one by one: keep each stored value the client
  // left as the placeholder, take any it changed or added.
  if (merged.headers !== undefined) {
    const sent = required(asObject(merged.headers));
    const stored = existing?.type === 'webhook' ? (existing.headers ?? {}) : {};
    merged.headers = Object.fromEntries(
      Object.entries(sent)
        .map(([name, value]) => [
          name,
          asString(value)?.includes(REDACTED) ? stored[name] : String(value),
        ])
        .filter(([, value]) => value !== undefined),
    );
  }
  for (const field of requiredFields) {
    if (!asString(merged[field])) {
      throw new BadRequest(`${type} destination needs ${field}`);
    }
  }
  const url = asString(merged.url);
  if (url !== undefined && !isHttpsOrLoopback(url)) {
    throw new BadRequest('Destination URL must be https (or http on loopback)');
  }
  // SAFETY: every field this type requires was checked to be a string above.
  return {
    ...merged,
    type,
    id: asString(merged.id) || randomUUID(),
    name: asString(merged.name) || type,
  } as Destination;
}

function parseAutomation(
  body: JsonObject,
  devtools: DevtoolsServer,
): Automation {
  const trigger = required(asObject(body.trigger));
  let parsedTrigger: Automation['trigger'];
  if (trigger.type === 'threshold') {
    const count = Number(trigger.count);
    if (!Number.isInteger(count) || count < 1)
      throw new BadRequest('threshold count must be an integer >= 1');
    parsedTrigger = { type: 'threshold', count };
  } else if (trigger.type === 'recurrence') {
    const inactiveMs = Number(trigger.inactiveMs);
    // Cloudflare's bounds: one hour to 365 days.
    if (!(inactiveMs >= 3_600_000 && inactiveMs <= 365 * DAY)) {
      throw new BadRequest(
        'recurrence inactiveMs must be between 1 hour and 365 days',
      );
    }
    parsedTrigger = { type: 'recurrence', inactiveMs };
  } else {
    throw new BadRequest('trigger.type must be threshold or recurrence');
  }
  const destinationId = String(body.destinationId ?? '');
  if (!devtools.issueEngine.hasDestination(destinationId)) {
    throw new BadRequest(`Unknown destination: ${destinationId}`);
  }
  return {
    id: asString(body.id) || randomUUID(),
    name: asString(body.name) || parsedTrigger.type,
    trigger: parsedTrigger,
    destinationId,
    enabled: body.enabled !== false,
    services: Array.isArray(body.services)
      ? body.services.filter((service) => asString(service) !== undefined)
      : undefined,
  };
}

/** Handles `/api/issues*`, `/api/issue-*`. Returns false for any other URL. */
export async function handleIssueRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  devtools: DevtoolsServer,
  loopbackOnly: boolean,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://devtools.local');
  const path = url.pathname;
  if (!path.startsWith('/api/issue')) return false;
  if (!allowSensitiveRequest(req.headers, loopbackOnly)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return true;
  }
  const store = devtools.issueStore;
  const now = Date.now();
  const window = {
    start: Number(url.searchParams.get('start') ?? now - DAY),
    end: Number(url.searchParams.get('end') ?? now),
  };

  try {
    const issueMatch = /^\/api\/issues\/([^/]+)(\/status|\/send)?$/.exec(path);

    if (req.method === 'GET' && path === '/api/issues') {
      const status = STATUSES.find(
        (known) => known === url.searchParams.get('status'),
      );
      const quietMs = url.searchParams.get('quietMs');
      sendJson(res, 200, {
        issues: store.list({
          ...window,
          status,
          service: url.searchParams.get('service') || undefined,
          limit: Number(url.searchParams.get('limit') ?? 100),
          quietMs: quietMs ? Number(quietMs) : undefined,
        }),
      });
      return true;
    }

    if (issueMatch) {
      const fingerprint = decodeURIComponent(issueMatch[1]!);
      const action = issueMatch[2];
      if (!store.getRow(fingerprint)) {
        sendJson(res, 404, { error: 'Issue not found' });
        return true;
      }
      if (req.method === 'GET' && !action) {
        const issue = store.get(fingerprint, window.start, window.end);
        const occurrence = store.latestOccurrence(
          fingerprint,
          url.searchParams.has('end') ? window.end : undefined,
        );
        // A later occurrence is not an answer about an earlier window.
        if (!issue || !occurrence) {
          sendJson(res, 404, { error: 'No stored occurrence by that time' });
          return true;
        }
        sendJson(res, 200, {
          ...devtools.issueEngine.payload(issue, 'manual', occurrence),
          occurrences: store.occurrences(fingerprint).slice(-20).reverse(),
          runs: store.runs({ fingerprint }),
        });
        return true;
      }
      if (req.method === 'POST' && action === '/status') {
        const wanted = (await readObject(req)).status;
        const status = STATUSES.find((known) => known === wanted);
        if (!status)
          throw new BadRequest('status must be active, resolved or ignored');
        store.setStatus(fingerprint, status, now);
        sendJson(res, 200, { fingerprint, status });
        return true;
      }
      if (req.method === 'POST' && action === '/send') {
        const body = await readObject(req);
        const destinationId = String(body.destinationId ?? '');
        if (!devtools.issueEngine.hasDestination(destinationId)) {
          throw new BadRequest(`Unknown destination: ${destinationId}`);
        }
        const sendWindow =
          body.end === undefined
            ? undefined
            : { start: Number(body.start ?? 0), end: Number(body.end) };
        if (
          sendWindow &&
          !(
            Number.isFinite(sendWindow.start) && Number.isFinite(sendWindow.end)
          )
        ) {
          throw new BadRequest('start and end must be epoch milliseconds');
        }
        const run = await devtools.issueEngine.send(
          fingerprint,
          destinationId,
          sendWindow,
        );
        sendJson(res, 200, { run });
        return true;
      }
    }

    if (path === '/api/issue-destinations' && req.method === 'GET') {
      sendJson(res, 200, {
        destinations: store.listDestinations().map(redactDestination),
      });
      return true;
    }
    if (path === '/api/issue-destinations' && req.method === 'POST') {
      const body = await readObject(req);
      const id = asString(body.id);
      const existing = id === undefined ? undefined : store.getDestination(id);
      const destination = parseDestination(body, existing);
      store.saveDestination(destination);
      sendJson(res, 200, { destination: redactDestination(destination) });
      return true;
    }
    const destinationMatch = /^\/api\/issue-destinations\/([^/]+)$/.exec(path);
    if (destinationMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(destinationMatch[1]!);
      if (store.listAutomations().some((a) => a.destinationId === id)) {
        throw new BadRequest('Destination is used by an automation');
      }
      sendJson(res, store.deleteDestination(id) ? 200 : 404, { id });
      return true;
    }

    if (path === '/api/issue-automations' && req.method === 'GET') {
      sendJson(res, 200, { automations: store.listAutomations() });
      return true;
    }
    if (path === '/api/issue-automations' && req.method === 'POST') {
      const automation = parseAutomation(await readObject(req), devtools);
      store.saveAutomation(automation);
      sendJson(res, 200, { automation });
      return true;
    }
    const automationMatch = /^\/api\/issue-automations\/([^/]+)$/.exec(path);
    if (automationMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(automationMatch[1]!);
      sendJson(res, store.deleteAutomation(id) ? 200 : 404, { id });
      return true;
    }

    if (path === '/api/issue-runs' && req.method === 'GET') {
      sendJson(res, 200, {
        runs: store.runs({
          fingerprint: url.searchParams.get('fingerprint') || undefined,
          automationId: url.searchParams.get('automationId') || undefined,
        }),
      });
      return true;
    }
  } catch (error) {
    sendJson(res, 400, {
      error: error instanceof Error ? error.message : String(error),
    });
    return true;
  }

  sendJson(res, 404, { error: 'Not found' });
  return true;
}
