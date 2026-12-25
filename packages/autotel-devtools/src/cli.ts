#!/usr/bin/env node
// src/cli.ts
import { createServer } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { constants } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DevtoolsServer } from './server/server';
import { attachDevtoolsRoutes } from './server/http';
import { resolveSourceRoot } from './server/source-file';
import type { SourceMapResolverOptions } from './server/sourcemap';
import { hostHeaderIsLoopback } from './server/origin-guard';
import { listenLoopbackDualStack } from './server/listen';
import { probePortHolder } from './server/identity';
import { startOtlpGrpcReceiver } from './server/grpc';
import {
  buildAgentEnv,
  parseTargets,
  REPOSITORY_MODES,
  runAgentSetup,
  runRepositoryHook,
} from './agent-setup';
import type { RepositoryMode } from './agent-setup';

interface CliOptions {
  port: number;
  host: string;
  title?: string;
  /** sqlite file backing the store. Absent means in-memory. */
  dbPath?: string;
  maxTraces?: number;
  maxDbBytes?: number;
  grpcPort: number;
}

function printHelp(): void {
  process.stdout.write(
    `autotel-devtools - Standalone OTLP receiver with web devtools UI

Usage: autotel-devtools [port] [options]
       autotel-devtools run [options] [--verify [--timeout <seconds>]] -- <command>
       autotel-devtools claude [claude args] [--print-env] [--log-prompts] [--log-api-bodies]
       autotel-devtools agents <enable|disable|status> [--target=claude-code,codex]

Subcommands:
  run -- <command>     Start the receiver AND your app, with OTEL_EXPORTER_OTLP_* pointed
                       here. Stops when the app exits, with the app's exit code. Takes
                       the options below; add --db to keep the telemetry.
                         --verify       Exit 1 when the app sent no telemetry (for CI and agents)
                         --timeout <s>  With --verify, for a server: stop it and exit 0 at the
                                        first telemetry, or exit 1 after this many seconds
  claude               Start the receiver AND launch Claude Code wired to it
                       (HTTP/protobuf → this receiver, 1s intervals, session id on).
                       Open the "Agents" tab to watch sessions, tokens, cost,
                       tool / MCP / sub-agent / skill usage live.
                         --print-env    Print the telemetry env block and exit (don't launch)
                         --log-prompts  Capture prompt, reply and tool-input text (default: lengths only / private)
                         --log-api-bodies  Capture raw API bodies: stop reasons, thinking
                                        tokens, cache lifetimes (they hold the conversation)
  agents               Route coding agents here persistently, by editing their config:
                       Claude Code ~/.claude/settings.json (CLAUDE_CONFIG_DIR) and
                       Codex ~/.codex/config.toml (CODEX_HOME). disable removes only
                       values still as written; previous destinations are not restored.
                         --target <list>  claude-code,codex (default: both)
                         --endpoint <url> Receiver base URL (default: http://127.0.0.1:4318)
                         --log-prompts    Capture prompt, reply and tool-input text
                         --log-api-bodies Capture raw API bodies (Claude Code)
                         --repository <m> path | name | off (default: path). Claude Code
                                          gets a SessionStart hook naming the session's
                                          repository, so the Agents tab can filter by it

Arguments:
  port                 Port to listen on (shorthand for --port; must be a positive integer)

Options:
  -p, --port <port>    Port to listen on (default: 4318, env: AUTOTEL_DEVTOOLS_PORT).
                       If the port is taken, the next free port is used and a warning is shown.
  -H, --host <host>    Host to bind to (default: 127.0.0.1, env: AUTOTEL_DEVTOOLS_HOST)
  -t, --title <title>  Dashboard title, shown in the banner and browser tab
  -d, --db <path>      Keep telemetry in a sqlite file so it survives restarts
                       (default: in-memory, env: AUTOTEL_DEVTOOLS_DB)
      --max-traces <n> Traces retained before the oldest are pruned
                       (default: 100000, env: AUTOTEL_DEVTOOLS_MAX_TRACES)
      --grpc-port <n>  OTLP/gRPC port (default: 4317, env: AUTOTEL_DEVTOOLS_GRPC_PORT)
      --db-max-size <size> Logical store cap, e.g. 512mb or 2gb
                       (default: 512mb memory / 2gb disk, env: AUTOTEL_DEVTOOLS_DB_MAX_SIZE)
                       (env: AUTOTEL_DEVTOOLS_TITLE)
  Env limits:          AUTOTEL_MAX_TRACE_COUNT, AUTOTEL_MAX_LOG_COUNT
  -h, --help           Show this help message
  -v, --version        Show version number

Endpoints:
  GET    /             Web devtools UI (fullpage)
  GET    /widget.js    Widget bundle (embed in your app)
  POST   /v1/traces    Receive OTLP JSON trace data
  GET    /v1/traces    Read back received traces (verify ingestion in tests)
  DELETE /v1/traces    Clear captured telemetry (test reset)
  POST   /v1/logs      Receive OTLP JSON log data
  POST   /v1/metrics   Receive OTLP JSON metric data
  gRPC   :4317         Receive OTLP protobuf traces, logs and metrics
  WS     /ws           WebSocket stream for real-time updates
  GET    /healthz      Health check

Examples:
  npx autotel-devtools
  npx autotel-devtools 4319
  npx autotel-devtools -p 4319 -H 0.0.0.0
  npx autotel-devtools run -- node app.js     # your app, no exporter config
  npx autotel-devtools run --verify --timeout 30 -- npm run dev
  npx autotel-devtools claude                 # watch Claude Code in the Agents tab
  npx autotel-devtools claude --print-env     # just print the env (for MDM / VS Code)
  npx autotel-devtools agents enable          # every new Claude Code / Codex session, here

Then point your app:
  OTEL_EXPORTER_OTLP_PROTOCOL=http/json OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 node app.js

View in browser:
  http://localhost:4318

Or embed widget in your app:
  <script src="http://localhost:4318/widget.js"></script>
` + '\n',
  );
}

function printVersion(): void {
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const pkgPath = resolve(dir, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    process.stdout.write(`${pkg.version}\n`);
  } catch {
    process.stdout.write('unknown\n');
  }
}

function parseArgs(argv: string[]): CliOptions | null {
  const options: CliOptions = {
    port: parsePort(process.env.AUTOTEL_DEVTOOLS_PORT || '4318'),
    host: process.env.AUTOTEL_DEVTOOLS_HOST || '127.0.0.1',
    title: process.env.AUTOTEL_DEVTOOLS_TITLE,
    dbPath: process.env.AUTOTEL_DEVTOOLS_DB,
    maxTraces: parseCount(process.env.AUTOTEL_DEVTOOLS_MAX_TRACES),
    maxDbBytes: parseBytes(process.env.AUTOTEL_DEVTOOLS_DB_MAX_SIZE),
    grpcPort: parsePort(process.env.AUTOTEL_DEVTOOLS_GRPC_PORT || '4317'),
  };

  // An explicit `--port`/`-p` always wins, regardless of where it sits in
  // argv. A bare numeric positional is shorthand for `--port`, but only when
  // no explicit flag was given — and only the first positional counts, so a
  // stray "4318" can't override an earlier positional either.
  let portWasExplicit = false;
  let positionalPortConsumed = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      return null;
    }
    if (arg === '--version' || arg === '-v') {
      printVersion();
      return null;
    }
    if ((arg === '--port' || arg === '-p') && next) {
      options.port = parsePort(next);
      portWasExplicit = true;
      i++;
      continue;
    }
    if ((arg === '--host' || arg === '-H') && next) {
      options.host = next;
      i++;
      continue;
    }
    if ((arg === '--title' || arg === '-t') && next) {
      options.title = next;
      i++;
      continue;
    }
    if ((arg === '--db' || arg === '-d') && next) {
      options.dbPath = next;
      i++;
      continue;
    }
    if (arg === '--max-traces' && next) {
      options.maxTraces = parseCount(next);
      i++;
      continue;
    }
    if (arg === '--grpc-port' && next) {
      options.grpcPort = parsePort(next);
      i++;
      continue;
    }
    if (arg === '--db-max-size' && next) {
      options.maxDbBytes = parseBytes(next);
      i++;
      continue;
    }
    if (/^\d+$/.test(arg) && !positionalPortConsumed) {
      if (!portWasExplicit) options.port = parsePort(arg);
      positionalPortConsumed = true;
      continue;
    }
  }

  return options;
}

/**
 * A positive integer option, or undefined when unset.
 *
 * Unlike `parsePort` this does not exit on a bad value: a nonsense retention
 * cap should fall back to the default rather than refuse to start a viewer.
 */
function parseCount(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function parseBytes(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = value
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/);
  if (!match) return undefined;
  const factors = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };
  // SAFETY: group 2 of the pattern matches only the unit alternatives spelled
  // out above, lower-cased before it gets here, so it is a key of `factors`.
  // An absent group falls back to bytes.
  const unit = (match[2] as keyof typeof factors) || 'b';
  return Math.floor(Number(match[1]) * factors[unit]);
}

function parsePort(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    process.stderr.write(`[autotel-devtools] invalid port: ${value}\n`);
    process.exit(2);
  }
  return n;
}

interface RunningReceiver {
  wsServer: DevtoolsServer;
  closeAll: () => Promise<void>;
  addresses: string[];
  warnings: string[];
  boundPort: number;
  uiBase: string;
  grpcAddress: string;
}

async function startReceiver(
  options: CliOptions & { verbose?: boolean },
): Promise<RunningReceiver> {
  const httpServer = createServer();
  const loopbackOnly = hostHeaderIsLoopback(options.host);
  // Lets the Errors tab show the line that threw. See `resolveSourceRoot`.
  const sourceRoot = resolveSourceRoot(
    process.env.AUTOTEL_DEVTOOLS_SOURCE_ROOT,
    process.cwd(),
    loopbackOnly,
  );
  // Stacks from local bundles (wrangler, vite) map back through the maps
  // beside them; production maps can be dropped in AUTOTEL_DEVTOOLS_SOURCEMAPS.
  const sourceMaps: SourceMapResolverOptions = {
    roots: sourceRoot ? [sourceRoot] : [],
  };
  const mapsDir = process.env.AUTOTEL_DEVTOOLS_SOURCEMAPS;
  if (mapsDir) sourceMaps.mapsDir = mapsDir;
  const wsServer = new DevtoolsServer({
    server: httpServer,
    host: options.host,
    verbose: options.verbose ?? true,
    dbPath: options.dbPath,
    maxTraces: options.maxTraces,
    maxDbBytes: options.maxDbBytes,
    sourceMaps,
    publicUrl: `http://${options.host === '0.0.0.0' ? '127.0.0.1' : options.host}:${options.port}`,
  });
  attachDevtoolsRoutes(httpServer, wsServer, {
    loopbackOnly,
    title: options.title,
    sourceRoot,
  });

  const listeners = listenLoopbackDualStack({
    primary: httpServer,
    port: options.port,
    host: options.host,
    attachSecondary: (s) => {
      attachDevtoolsRoutes(s, wsServer, {
        loopbackOnly,
        title: options.title,
        sourceRoot,
      });
      // The live tail has to answer on this family too, or a client using the
      // other form of `localhost` sees telemetry over HTTP and no stream.
      wsServer.attachWebSocket(s);
    },
  });

  const { addresses, warnings, port: boundPort } = await listeners.ready;
  const grpc = await startOtlpGrpcReceiver({
    devtools: wsServer,
    host: options.host,
    port: options.grpcPort,
  });
  if (grpc.port !== options.grpcPort) {
    warnings.push(
      `OTLP/gRPC port ${options.grpcPort} was busy; using ${grpc.port}.`,
    );
  }

  // Falling forward to a different port means the one we wanted is held by
  // someone else. Classify them: another autotel-devtools (benign) versus a
  // foreign process. The foreign case is the silent footgun — apps keep
  // exporting OTLP to the requested port and reach that process, not us, so
  // this UI stays empty while they see export errors. Say so, with the fix.
  if (boundPort !== options.port) {
    const holder = await probePortHolder(options.host, options.port);
    if (holder === 'autotel-devtools') {
      warnings.push(
        `another autotel-devtools is already running on port ${options.port}; ` +
          `this instance is on ${boundPort}. Use the existing one, or stop it and restart here.`,
      );
    } else {
      warnings.push(
        `port ${options.port} is held by another process that is NOT autotel-devtools. ` +
          `Anything exporting OTLP to :${options.port} is reaching that process, not this devtools. ` +
          `Point your exporter at :${boundPort}, or free :${options.port} and restart.`,
      );
    }
  }

  const uiBase = `http://${options.host === 'localhost' ? '127.0.0.1' : options.host}:${boundPort}`;
  return {
    wsServer,
    closeAll: () =>
      Promise.all([
        wsServer.close(),
        listeners.closeSibling(),
        grpc.close(),
      ]).then(() => undefined),
    addresses,
    warnings,
    boundPort,
    uiBase,
    grpcAddress: grpc.address,
  };
}

function printEnvBlock(env: Record<string, string>): void {
  for (const [key, value] of Object.entries(env)) {
    process.stdout.write(`export ${key}=${value}\n`);
  }
}

interface ClaudeOptions {
  port: number;
  host: string;
  printEnv: boolean;
  logPrompts: boolean;
  logApiBodies: boolean;
  claudeArgs: string[];
}

function parseClaudeArgs(argv: string[]): ClaudeOptions {
  const opts: ClaudeOptions = {
    port: parsePort(process.env.AUTOTEL_DEVTOOLS_PORT || '4318'),
    host: process.env.AUTOTEL_DEVTOOLS_HOST || '127.0.0.1',
    printEnv: false,
    logPrompts: false,
    logApiBodies: false,
    claudeArgs: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--') {
      opts.claudeArgs.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '--print-env') {
      opts.printEnv = true;
      continue;
    }
    if (arg === '--log-prompts') {
      opts.logPrompts = true;
      continue;
    }
    if (arg === '--log-api-bodies') {
      opts.logApiBodies = true;
      continue;
    }
    if ((arg === '--port' || arg === '-p') && next) {
      opts.port = parsePort(next);
      i++;
      continue;
    }
    if ((arg === '--host' || arg === '-H') && next) {
      opts.host = next;
      i++;
      continue;
    }
    // Anything else is passed straight through to `claude`.
    opts.claudeArgs.push(arg);
  }
  return opts;
}

async function runClaudeSubcommand(argv: string[]): Promise<void> {
  const opts = parseClaudeArgs(argv);

  // --print-env needs no running server: emit the block for the configured
  // port so users can paste it into a shell / managed-settings file.
  if (opts.printEnv) {
    const uiBase = `http://${opts.host === 'localhost' ? '127.0.0.1' : opts.host}:${opts.port}`;
    printEnvBlock(buildAgentEnv(uiBase, opts.logPrompts, opts.logApiBodies));
    return;
  }

  const receiver = await startReceiver({
    port: opts.port,
    host: opts.host,
    grpcPort: 4317,
  });
  const env = buildAgentEnv(
    receiver.uiBase,
    opts.logPrompts,
    opts.logApiBodies,
  );

  process.stdout.write(`\n  autotel-devtools — Claude Code\n\n`);
  process.stdout.write(`  Receiver:  ${receiver.uiBase}\n`);
  process.stdout.write(
    `  UI:        ${receiver.uiBase}   → open the "Agents" tab\n`,
  );
  if (!opts.logPrompts) {
    process.stdout.write(
      `  Prompts:   private (length only) — add --log-prompts to capture text\n`,
    );
  }
  if (!opts.logApiBodies) {
    process.stdout.write(
      `  API bodies: off — add --log-api-bodies for stop reasons, thinking and cache lifetimes\n`,
    );
  }
  for (const w of receiver.warnings) process.stdout.write(`  ⚠ ${w}\n`);
  process.stdout.write(`\n  Launching claude…\n\n`);

  const child = spawn('claude', opts.claudeArgs, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });

  const shutdown = () => {
    receiver.closeAll().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  child.on('error', (err) => {
    // SAFETY: this is `spawn`'s own error callback, and the errors Node raises
    // there are system errors carrying `code` — the shape ErrnoException names.
    const reason =
      (err as NodeJS.ErrnoException).code === 'ENOENT'
        ? `'claude' not found on PATH. Install Claude Code, or run the receiver alone with 'npx autotel-devtools' and point claude at ${receiver.uiBase} using --print-env.`
        : err.message;
    process.stderr.write(`[autotel-devtools] ${reason}\n`);
    receiver.closeAll().then(() => process.exit(1));
  });
  child.on('exit', (code) => {
    receiver.closeAll().then(() => process.exit(code ?? 0));
  });
}

/** Signal an app started as a process group, and say whether any of it is left. */
function signalGroup(child: ChildProcess, signal: NodeJS.Signals | 0): boolean {
  if (child.pid === undefined) return false;
  try {
    // Windows has no process groups to address.
    return process.kill(
      process.platform === 'win32' ? child.pid : -child.pid,
      signal,
    );
  } catch {
    return false;
  }
}

/** Stop everything the command started: a dev server is often npm's grandchild. */
async function stopGroup(child: ChildProcess): Promise<void> {
  signalGroup(child, 'SIGTERM');
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && signalGroup(child, 0)) await sleep(50);
  signalGroup(child, 'SIGKILL');
}

/** Take `--timeout <seconds>` out of `args`. NaN when its value is no use. */
function takeTimeout(args: string[]): number | undefined {
  const at = args.indexOf('--timeout');
  if (at === -1) return undefined;
  const [, value] = args.splice(at, 2);
  const seconds = Number(value);
  return seconds > 0 && seconds <= 86_400 ? seconds : Number.NaN;
}

/**
 * `run [options] [--verify] -- <command>`: the app under this receiver, for as
 * long as it lives. Its stdout stays its own, so everything here goes to stderr.
 */
async function runAppSubcommand(argv: string[]): Promise<void> {
  const split = argv.indexOf('--');
  const own = split === -1 ? argv : argv.slice(0, split);
  const [command, ...args] = split === -1 ? [] : argv.slice(split + 1);
  const timeout = takeTimeout(own);
  const verify = own.includes('--verify');
  const options = parseArgs(own);
  if (!options) return;
  const say = (line: string) =>
    process.stderr.write(`[autotel-devtools] ${line}\n`);
  if (!command) {
    say('usage: autotel-devtools run [options] [--verify] -- <command>');
    process.exit(2);
  }
  if (timeout !== undefined && !(verify && timeout > 0)) {
    say('--timeout takes a number of seconds, and goes with --verify');
    process.exit(2);
  }

  const receiver = await startReceiver({ ...options, verbose: false });
  const { uiBase, wsServer } = receiver;
  // Signal-specific settings beat the generic ones, so an endpoint in the
  // shell would keep sending there. Pin all of them to this receiver.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OTEL_EXPORTER_OTLP_ENDPOINT: uiBase,
    OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
  };
  for (const signal of ['TRACES', 'LOGS', 'METRICS']) {
    env[`OTEL_EXPORTER_OTLP_${signal}_ENDPOINT`] =
      `${uiBase}/v1/${signal.toLowerCase()}`;
    env[`OTEL_EXPORTER_OTLP_${signal}_PROTOCOL`] = 'http/protobuf';
  }

  say(`UI: ${uiBase}`);
  for (const warning of receiver.warnings) say(`⚠ ${warning}`);
  if (verify && timeout === undefined)
    say('checking when the app exits. For a server, add --timeout 30');

  // With a timeout this command ends the app, so the app gets a process group
  // to stop as one. That group can't read the terminal, so its stdin is a pipe
  // left open: some dev servers quit when stdin ends.
  const ownGroup = timeout !== undefined;
  const child = spawn(command, args, {
    stdio: [ownGroup ? 'pipe' : 'inherit', 'inherit', 'inherit'],
    env,
    detached: ownGroup && process.platform !== 'win32',
  });
  const forward = (signal: NodeJS.Signals) =>
    ownGroup ? signalGroup(child, signal) : child.kill(signal);
  // Stay up until the child exits, so what it flushes on the way out lands here.
  // Ctrl-C in a terminal signals the child too, and many apps take a second
  // SIGINT as "quit without flushing". Nothing says who sent the signal, so with
  // a terminal attached the child gets time to exit before it is passed on.
  const inTerminal = [process.stdin, process.stdout, process.stderr].some(
    (stream) => stream.isTTY,
  );
  process.on('SIGINT', () => {
    setTimeout(() => forward('SIGINT'), inTerminal && !ownGroup ? 2000 : 0);
  });
  process.on('SIGTERM', () => forward('SIGTERM'));
  if (ownGroup) process.on('SIGHUP', () => forward('SIGHUP'));

  // Arrivals, not stored rows: retention drops rows, and --db has old ones.
  const { received } = wsServer;
  const arrived = () => received.spans + received.logs + received.metrics > 0;

  const exited = new Promise<number>((settle) => {
    child.on('error', (error) => {
      say(`could not start ${command}: ${error.message}`);
      settle(127);
    });
    child.on('exit', (exitCode, signal) =>
      settle(exitCode ?? 128 + (signal ? constants.signals[signal] : 0)),
    );
  });

  let code: number | undefined;
  if (timeout === undefined) {
    code = await exited;
  } else {
    void exited.then((exitCode) => (code = exitCode));
    const deadline = Date.now() + timeout * 1000;
    while (code === undefined && !arrived() && Date.now() < deadline)
      await sleep(50);
    // An app that ended by itself keeps its exit code; one stopped here has
    // passed or failed on what arrived.
    if (code === undefined) {
      const verified = arrived();
      say(
        verified
          ? 'telemetry arrived, stopping the app'
          : `nothing arrived in ${timeout}s, stopping the app`,
      );
      await stopGroup(child);
      code = verified ? 0 : 1;
    }
  }

  say(
    `received ${received.spans} spans, ${received.logs} logs, ${received.metrics} metrics`,
  );
  await receiver.closeAll();
  if (verify && !arrived()) {
    say(
      'no telemetry arrived. Is an OpenTelemetry SDK started, and does it flush before the process exits?',
    );
    process.exit(code || 1);
  }
  process.exit(code);
}

async function runAgentsSubcommand(argv: string[]): Promise<void> {
  const [action, ...rest] = argv;
  if (action === 'hook') {
    // Claude Code's SessionStart hook. Whatever happens, exit 0 quietly: a
    // missing receiver is normal and must not show up as a hook error.
    try {
      let input = '';
      for await (const chunk of process.stdin) input += chunk;
      await runRepositoryHook(input);
    } catch {
      // receiver down or payload unexpected: nothing to correlate
    }
    return;
  }
  if (action !== 'enable' && action !== 'disable' && action !== 'status') {
    process.stderr.write(
      '[autotel-devtools] usage: autotel-devtools agents <enable|disable|status> [--target=claude-code,codex] [--endpoint=<url>] [--log-prompts]\n',
    );
    process.exit(1);
  }
  const host = process.env.AUTOTEL_DEVTOOLS_HOST || '127.0.0.1';
  const port = parsePort(process.env.AUTOTEL_DEVTOOLS_PORT || '4318');
  let endpoint = `http://${host === 'localhost' ? '127.0.0.1' : host}:${port}`;
  let target: string | undefined;
  let logPrompts = false;
  let logApiBodies = false;
  let repository: RepositoryMode = 'path';
  for (let i = 0; i < rest.length; i++) {
    const [flag, inline] = rest[i].split(/=(.*)/s, 2);
    const value = () => inline ?? rest[++i];
    if (flag === '--target') target = value();
    else if (flag === '--endpoint') endpoint = value();
    else if (flag === '--log-prompts') logPrompts = true;
    else if (flag === '--log-api-bodies') logApiBodies = true;
    else if (flag === '--repository') {
      const wanted = value();
      const mode = REPOSITORY_MODES.find((known) => known === wanted);
      if (!mode)
        throw new Error(`--repository expects ${REPOSITORY_MODES.join(', ')}`);
      repository = mode;
    } else throw new Error(`unknown option ${rest[i]}`);
  }
  const result = runAgentSetup(action, parseTargets(target), {
    endpoint,
    logPrompts,
    logApiBodies,
    repository,
    // Absolute path to this CLI, so the hook starts fast. After moving the
    // install, re-run `agents enable`.
    hookCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(realpathSync(process.argv[1]))} agents hook`,
  });
  for (const line of result.lines) process.stdout.write(`${line}\n`);
  if (!result.ok) process.exit(1);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);

  if (argv[0] === 'agents') {
    await runAgentsSubcommand(argv.slice(1));
    return;
  }

  if (argv[0] === 'run') {
    await runAppSubcommand(argv.slice(1));
    return;
  }

  // Subcommand: `autotel-devtools claude [claude args] [--print-env] [--log-prompts]`
  if (argv[0] === 'claude') {
    await runClaudeSubcommand(argv.slice(1));
    return;
  }

  const options = parseArgs(argv);
  if (!options) {
    process.exit(0);
  }

  const receiver = await startReceiver(options);
  const { addresses, warnings, uiBase } = receiver;
  const title = options.title || 'autotel-devtools';
  process.stdout.write(`\n  ${title}\n\n`);
  process.stdout.write(`  Listening: ${addresses.join('  +  ')}\n`);
  process.stdout.write(`  UI:        ${uiBase}   (open in a browser)\n`);
  process.stdout.write(`  OTLP:      ${uiBase}/v1/traces\n`);
  process.stdout.write(`  OTLP/gRPC: ${receiver.grpcAddress}\n`);
  process.stdout.write(`  WebSocket: ${uiBase.replace('http', 'ws')}/ws\n\n`);
  // The widget bundle auto-mounts on load, so the bare <script> tag is all the
  // user needs — spell that out, plus the two opt-in variations, so nobody
  // wonders whether they also have to add an element by hand.
  process.stdout.write(
    `  Embed in your app — paste into your HTML; a floating panel appears automatically:\n`,
  );
  process.stdout.write(`    <script src="${uiBase}/widget.js"></script>\n\n`);
  process.stdout.write(
    `    full screen instead:  <script src="${uiBase}/widget.js?mode=fullpage"></script>\n`,
  );
  process.stdout.write(
    `    choose where it goes: add <autotel-devtools></autotel-devtools> to your markup\n\n`,
  );
  process.stdout.write(`  Or point any OTLP exporter at this receiver:\n`);
  process.stdout.write(`    OTEL_EXPORTER_OTLP_PROTOCOL=http/json\n`);
  process.stdout.write(`    OTEL_EXPORTER_OTLP_ENDPOINT=${uiBase}\n\n`);
  process.stdout.write(
    `  Or use gRPC: OTEL_EXPORTER_OTLP_ENDPOINT=http://${receiver.grpcAddress}\n\n`,
  );
  // Self-check: confirm the collector is reachable AND that ingestion works,
  // not just that something is listening. Reading /v1/traces back is the same
  // check a test should make instead of trusting "the client tried to send".
  process.stdout.write(`  Verify ingestion: curl -s ${uiBase}/v1/traces\n\n`);
  for (const w of warnings) {
    process.stdout.write(`  ⚠ ${w}\n`);
  }
  if (warnings.length > 0) process.stdout.write('\n');

  const shutdown = () => {
    receiver.closeAll().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  process.stderr.write(
    `[autotel-devtools] failed to start: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
