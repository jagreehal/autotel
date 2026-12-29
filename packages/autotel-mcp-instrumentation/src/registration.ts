/**
 * A registration as the SDK serves it now: its name, its callback and its
 * definition can all change through `update()`.
 */
import type { resolveConfig } from './types';
import { DEFINITION_FIELDS, manifestDigest } from './manifest-digest.js';
import { descriptorOf, isReadOnFirstCall } from './schema-reader.js';
import {
  type ManifestAssessment,
  type McpToolAnnotations,
  assessManifest,
  extractManifestTextSurface,
} from './security.js';
import {
  type UnknownRecord,
  asRecord,
  asString,
  callMethod,
  isFunction,
  readProperty,
} from './values.js';

type ManifestConfig = Pick<
  ReturnType<typeof resolveConfig>,
  'classifyDescriptions' | 'securityClassifier' | 'validateToolBudgets'
>;

/**
 * Manifest assessments, memoised on the classifier and the normalised surface.
 *
 * A manifest is assessed at registration time, and `2026-07-28` builds a server
 * per request — so `instrumentMcpServer` runs per request, and without this the
 * classifier (potentially an LLM call) is billed on every request to re-read a
 * description that has not changed. Module scope is what makes it work: it is
 * the only scope that outlives the per-request server.
 *
 * Keyed by classifier first, because two configs may disagree about the same
 * text and a shared verdict would attribute one classifier's security finding
 * to the other. `NO_CLASSIFIER` stands in when only budgets are being checked.
 *
 * Unbounded in the number of distinct manifests, which is the tool
 * count for any normal server. Add an LRU bound if a server ever generates tool
 * names or descriptions per request.
 */
const manifestAssessments = new WeakMap<
  object,
  Map<string, Promise<ManifestAssessment | undefined>>
>();
const NO_CLASSIFIER = {};

/** A registration as its `update()` last left it. */
export interface LiveRegistration {
  name: string;
  resourceUri?: string;
  /** What the SDK returned for it, once it has. */
  registered?: unknown;
  /**
   * Every name (for a fixed resource, URI) it was registered under. A call may
   * use an earlier one: v1 goes on serving some, and a rename does not stop a
   * call that runs.
   */
  calledAs?: Set<string>;
  /** Run once it has: the SDK reads the application's config first. */
  onRegistered?: () => void;
}

/** What a call reads of its registration when it runs. */
export interface CurrentRegistration {
  live?: LiveRegistration;
  annotations?: () => McpToolAnnotations | undefined;
  manifestAssessment?: AssessManifest;
}

/** Asked with the name a call used, and the URI for a fixed resource. */
type AssessManifest = (
  name: string,
  uri: string | undefined,
) => Promise<ManifestAssessment | undefined>;

/**
 * The key a server's private registry holds a registration under, if any:
 * `expected` when that is one. v1 can hold it under two: it goes on serving the
 * name between two renames. Without `expected` it is the first.
 */
export function registryKey(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- an McpServer of either SDK era; only its registry is read, and checked.
  server: unknown,
  registry: string,
  registration: LiveRegistration,
  expected?: string,
): string | undefined {
  const entries = asRecord(readProperty(server, registry)) ?? {};
  const { registered } = registration;
  if (expected !== undefined && entries[expected] === registered)
    return expected;
  return Object.keys(entries).find((key) => entries[key] === registered);
}

export type RegisteredType = 'tool' | 'resource' | 'prompt';

/**
 * What an McpServer serves a request with, looked up as the SDK does: in its
 * own registry, whose order decides between templates that both match.
 */
export function servedRegistration(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- an McpServer of either SDK era; only its registries are read, and checked.
  server: unknown,
  type: RegisteredType,
  asked: string,
): UnknownRecord | undefined {
  const registry = (name: string) => asRecord(readProperty(server, name)) ?? {};
  if (type === 'tool') return asRecord(registry('_registeredTools')[asked]);
  if (type === 'prompt') return asRecord(registry('_registeredPrompts')[asked]);

  const { href } = new URL(asked);
  const owner = asRecord(server);
  // v2 also finds a URI registered in another spelling; v1 does not.
  const find = readProperty(owner, 'findStaticResource');
  const fixed =
    owner && isFunction(find)
      ? callMethod(find, owner, [{ href }])
      : registry('_registeredResources')[href];
  if (fixed) return asRecord(fixed);
  for (const entry of Object.values(registry('_registeredResourceTemplates'))) {
    const template = readProperty(entry, 'resourceTemplate');
    const pattern = asRecord(readProperty(template, 'uriTemplate'));
    if (pattern && callMethod(readProperty(pattern, 'match'), pattern, [href]))
      return asRecord(entry);
  }
  return undefined;
}

interface NotedChanges {
  name?: string;
  uri?: string;
}

const givenCallbacks = new WeakMap<(...args: any[]) => any, any>();

/**
 * `wrap` for a registration's callback, which `update()` may be given back:
 * what is traced already is traced anew, not twice.
 */
export function wrapOnce(wrap: (callback: any) => (...args: any[]) => any) {
  return (callback: any) => {
    const given = givenCallbacks.get(callback) ?? callback;
    const traced = wrap(given);
    givenCallbacks.set(traced, given);
    return traced;
  };
}

/**
 * `changes` with its callback traced, and a note of the name and URI in it.
 * Only what the SDK reads is read, when it does: a getter may answer once, and
 * a copy would lose a class's getters, and an heir its private fields.
 */
function followedChanges(
  changes: UnknownRecord,
  wrap: (callback: any) => (...args: any[]) => any,
) {
  const noted: NotedChanges = {};
  const target: UnknownRecord = {};
  const followed = new Proxy(target, {
    get: (_target, key) => {
      const value = changes[String(key)];
      if (key === 'name' || key === 'uri') noted[key] = asString(value);
      return key === 'callback' && isFunction(value) ? wrap(value) : value;
    },
    has: (_target, key) => key in changes,
    // For an SDK that copies them.
    ownKeys: () => Reflect.ownKeys(changes),
    getOwnPropertyDescriptor: (_target, key) => {
      const own = Object.getOwnPropertyDescriptor(changes, key);
      return own && { configurable: true, enumerable: own.enumerable };
    },
  });
  return { followed, noted };
}

/**
 * Follow `update()` on what the SDK returned: it may rename the registration,
 * and a replaced callback has to be traced like the first. `disable()`,
 * `enable()` and `remove()` go through it too. The SDK's own registry says
 * what a registration is served as: v1 ignores a rename back to the first name.
 */
export function followUpdates(
  live: LiveRegistration,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the SDK's registration, whose shape varies by SDK version; only `update` is read.
  registered: unknown,
  wrap: (callback: any) => (...args: any[]) => any,
  servedAs: (expected: string) => string | undefined,
): void {
  live.registered = registered;
  live.onRegistered?.();
  const registration = asRecord(registered);
  // A request never asks for a template by its name.
  const calledAs = registration?.resourceTemplate
    ? undefined
    : new Set([live.resourceUri ?? live.name]);
  live.calledAs = calledAs;
  const update = registration?.update;
  if (!registration || !isFunction(update)) return;
  registration.update = (changes: UnknownRecord) => {
    const { followed, noted } = followedChanges(changes, wrap);
    // Without any, the SDK says so.
    const given = asRecord(changes) ? followed : changes;
    let isDone = false;
    try {
      const result = callMethod(update, registration, [given]);
      isDone = true;
      return result;
    } finally {
      // v1 can fail after it has renamed it.
      sync(noted, isDone);
    }
  };
  const sync = (noted: NotedChanges, isDone: boolean) => {
    // A fixed resource is served by its URI, and everything else by its name.
    if (live.resourceUri === undefined || registration.resourceTemplate) {
      const name = noted.name ?? live.name;
      calledAs?.add(name);
      live.name = servedAs(name) ?? (isDone ? name : live.name);
      // A template is reported by its name, not by one of the URIs it matches.
      if (live.resourceUri !== undefined) live.resourceUri = live.name;
    } else {
      const uri = noted.uri ?? live.resourceUri;
      calledAs?.add(uri);
      live.name =
        asString(unlessItThrows(() => registration.name)) ?? live.name;
      live.resourceUri = servedAs(uri) ?? (isDone ? uri : live.resourceUri);
    }
  };
}

/**
 * What the SDK advertises for a registration now. `registered` is the object
 * `registerTool` and the like returned, which `update()` changes; the config
 * answers until there is one, and for a field it does not have.
 */
export function definitionNow(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the registration config the SDK accepts, whose shape varies by SDK version; each reader checks the fields it uses.
  configObject: unknown,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the SDK's registration, whose shape varies by SDK version; only the definition fields are read.
  registered?: unknown,
  fields = DEFINITION_FIELDS,
): UnknownRecord {
  const current = asRecord(registered) ?? {};
  const now: UnknownRecord = {};
  for (const field of fields) {
    const holder = field in current ? current : asRecord(configObject);
    // Left for `manifestDigest`, which does not run it before the SDK does.
    const get =
      field === 'outputSchema' && holder && descriptorOf(holder, field)?.get;
    if (get) Object.defineProperty(now, field, { get, enumerable: true });
    else now[field] = holder?.[field];
  }
  return now;
}

/** For the application's own getters, which the SDK does not need for a call. */
export function unlessItThrows<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

type CheckOutput = (
  live: LiveRegistration,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a tool's result, passthrough-typed by the SDK, whose own check reads it.
  result: unknown,
) => Promise<void>;

/**
 * The SDK's own check of a tool's result, to run inside the span: the SDK runs
 * it after the callback, when the span has ended. Checked here, a result is not
 * checked again. Undefined for a server without one.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- an McpServer of either SDK era; only its output check is read, and checked.
export function outputCheckOf(server: unknown): CheckOutput | undefined {
  const owner = asRecord(server);
  const check = readProperty(owner, 'validateToolOutput');
  if (!owner || !isFunction(check)) return undefined;
  // Concurrent calls can return one cached object, so entries stay. Keyed by
  // tool too: the SDK still checks a tool registered outside the proxy.
  const checked = new WeakMap<object, WeakSet<object>>();
  owner.validateToolOutput = async (...args: unknown[]) => {
    const [tool, result] = args.map((arg) => asRecord(arg));
    if (!tool || !result || !checked.get(result)?.has(tool))
      await callMethod(check, owner, args);
  };
  return async (live, value) => {
    const result = asRecord(value);
    const tool = asRecord(live.registered);
    if (!result || !tool) return;
    try {
      await callMethod(check, owner, [tool, result, live.name]);
    } catch (error) {
      // The SDK's error carries a caller-error code, and the tool made this one.
      // The SDK answers with the message, so keep it.
      const failure = new Error(
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
      failure.name = 'OutputValidationError';
      throw failure;
    }
    checked.set(result, (checked.get(result) ?? new WeakSet()).add(tool));
  };
}

/** What the classifier reads. */
const TEXT_FIELDS = [
  'description',
  'inputSchema',
  'argsSchema',
  'parameters',
  'arguments',
];

/** Of a resource's metadata: what a listing spreads, and no other getter run. */
export function ownDefinition(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the application's metadata; only the definition fields are read.
  metadata: unknown,
  fields = DEFINITION_FIELDS,
): UnknownRecord {
  const own = asRecord(metadata) ?? {};
  return definitionNow(
    own,
    undefined,
    fields.filter((field) =>
      Object.prototype.propertyIsEnumerable.call(own, field),
    ),
  );
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- the application's metadata; only its descriptors are read.
export function hasGetter(metadata: unknown): boolean {
  const members = Object.getOwnPropertyDescriptors(asRecord(metadata) ?? {});
  return Object.values(members).some((member) => member.get !== undefined);
}

/** A resource's metadata can have a name of its own, which is then listed. */
function listedName(definition: UnknownRecord, name: string): string {
  return asString(definition.name) ?? name;
}

/**
 * The assessment of one registration, asked for by each call. Its text is
 * shared (see above), and assessed now unless it takes reading a Zod schema.
 *
 * Its digest is worked out on each call, for a definition can be changed in
 * place, which nothing tells; a per-request server then pays for the tool it
 * ran, not for every tool it has.
 */
export function manifestAssessmentOf(
  type: 'tool' | 'resource' | 'prompt',
  live: LiveRegistration,
  definition: (fields?: string[], uri?: string) => UnknownRecord,
  config: ManifestConfig,
  isReadable = () => true,
): AssessManifest | undefined {
  if (!config.classifyDescriptions && !config.validateToolBudgets)
    return undefined;
  // A head start for the classifier, where the text can be read already. No more
  // is read: the SDK has yet to ask the application for the rest.
  live.onRegistered = () => {
    try {
      if (!isReadable()) return;
      const current = definition(TEXT_FIELDS);
      const schemas = [
        current.inputSchema,
        current.argsSchema,
        current.parameters,
      ];
      if (!schemas.some((schema) => isReadOnFirstCall(schema)))
        void getManifestAssessmentPromise(
          type,
          listedName(current, live.name),
          current,
          config,
        );
    } catch {
      // It cannot be read yet, which must not fail the registration.
    }
  };
  const assess: AssessManifest = async (name, uri) => {
    const digestNow = async () => {
      const current = definition(undefined, uri);
      return manifestDigest(type, listedName(current, name), current);
    };
    // Both read the definition before the wait: it may be changed in place. A
    // field only the digest needs may be unreadable, which leaves the verdict.
    const digest = digestNow().catch(() => null);
    const text = definition(TEXT_FIELDS);
    const assessment = await getManifestAssessmentPromise(
      type,
      listedName(text, name),
      text,
      config,
    );
    return assessment && { ...assessment, digest: (await digest) ?? undefined };
  };
  // A definition that cannot be read yet must not fail the call.
  return (name, uri) => assess(name, uri).catch(() => ({}));
}

function getManifestAssessmentPromise(
  type: 'tool' | 'resource' | 'prompt',
  name: string,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the registration config the SDK accepts, whose shape varies by SDK version; extractManifestTextSurface reads each field it uses.
  configObject: unknown,
  config: ManifestConfig,
): Promise<ManifestAssessment | undefined> | undefined {
  if (!config.classifyDescriptions && !config.validateToolBudgets) {
    return undefined;
  }
  const classifier = config.classifyDescriptions
    ? config.securityClassifier
    : undefined;
  const surface = extractManifestTextSurface(type, name, configObject);

  let byManifest = manifestAssessments.get(classifier ?? NO_CLASSIFIER);
  if (!byManifest) {
    byManifest = new Map();
    manifestAssessments.set(classifier ?? NO_CLASSIFIER, byManifest);
  }

  // `validateToolBudgets` is tri-state — undefined means "on" — so it is
  // stringified rather than coerced, and the surface carries everything else
  // the assessment reads.
  const key = `${String(config.validateToolBudgets)}:${JSON.stringify(surface)}`;
  const cached = byManifest.get(key);
  if (cached) {
    return cached;
  }

  const assessment = assessManifest(classifier, surface, {
    validateToolBudgets: config.validateToolBudgets,
  });
  byManifest.set(key, assessment);
  return assessment;
}
