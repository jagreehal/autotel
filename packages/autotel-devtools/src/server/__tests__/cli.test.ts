import { describe, it, expect, afterEach, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve as pathResolve } from 'node:path';

const CLI_PATH = pathResolve(__dirname, '../../../dist/cli.js');
const PKG_DIR = pathResolve(__dirname, '../../../');

describe('CLI', () => {
  let proc: ChildProcess | null = null;

  afterEach(() => {
    if (proc && !proc.killed) {
      proc.kill('SIGTERM');
    }
    proc = null;
  });

  it('wires Claude Code for all three signals with --print-env', async () => {
    const output = await runCli(['claude', '--print-env']);
    // Metrics and logs alone leave the span hierarchy — interaction → llm_request
    // → tool, and the sub-agent tree under it — unrequested and unrecorded.
    expect(output).toContain('export CLAUDE_CODE_ENABLE_TELEMETRY=1');
    expect(output).toContain('export CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1');
    expect(output).toContain('export OTEL_TRACES_EXPORTER=otlp');
    expect(output).toContain('export OTEL_METRICS_EXPORTER=otlp');
    expect(output).toContain('export OTEL_LOGS_EXPORTER=otlp');
    // Prompt text and API bodies stay out unless they are asked for.
    expect(output).not.toContain('OTEL_LOG_USER_PROMPTS');
    expect(output).not.toContain('OTEL_LOG_TOOL_DETAILS');
    expect(output).not.toContain('OTEL_LOG_RAW_API_BODIES');
  });

  it('captures prompt, reply and tool-input text with --log-prompts', async () => {
    const output = await runCli(['claude', '--print-env', '--log-prompts']);
    expect(output).toContain('export OTEL_LOG_USER_PROMPTS=1');
    expect(output).toContain('export OTEL_LOG_TOOL_DETAILS=1');
  });

  it('exports raw API bodies with --log-api-bodies', async () => {
    const output = await runCli(['claude', '--print-env', '--log-api-bodies']);
    expect(output).toContain('export OTEL_LOG_RAW_API_BODIES=1');
  });

  it('reads --repository as one argument, leaving the next option alone', async () => {
    const home = mkdtempSync(join(tmpdir(), 'autotel-cli-'));
    const saved = process.env.HOME;
    process.env.HOME = home;
    try {
      const output = await runCli([
        'agents',
        'enable',
        '--repository',
        'off',
        '--target',
        'claude-code',
      ]);
      expect(output).toContain('repository: off');
      expect(output).not.toContain('codex:');
    } finally {
      process.env.HOME = saved;
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('prints help with --help', async () => {
    const output = await runCli(['--help']);
    expect(output).toContain('autotel-devtools');
    expect(output).toContain('--port');
    expect(output).toContain('[port]'); // positional shorthand is documented
    expect(output).toContain('/v1/traces');
    expect(output).toContain('widget.js');
  });

  it('documents the store flags, which persistence is useless without', async () => {
    const output = await runCli(['--help']);
    expect(output).toContain('--db');
    expect(output).toContain('--max-traces');
    // The default has to be stated: an in-memory default that looks persistent
    // is how someone loses a session they assumed was on disk.
    expect(output).toMatch(/in-memory/i);
  });

  it('prints version with --version', async () => {
    const output = await runCli(['--version']);
    // Output may contain npm warnings on stderr; extract the last non-empty line
    const lines = output
      .trim()
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const versionLine = lines[lines.length - 1];
    expect(versionLine).toMatch(/^\d+\.\d+\.\d+$|^unknown$/);
  });

  it('starts server on specified port', async () => {
    const port = 9123 + Math.floor(Math.random() * 100);
    proc = spawn(process.execPath, [CLI_PATH, '-p', String(port)], {
      cwd: PKG_DIR,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const output = await waitForOutput(proc, 'OTLP', 5000);
    expect(output).toContain(String(port));

    await expectDevtoolsOn(reportedPort(output));
  });

  it('accepts port as the first positional argument', async () => {
    const port = 9223 + Math.floor(Math.random() * 100);
    proc = spawn(process.execPath, [CLI_PATH, String(port)], {
      cwd: PKG_DIR,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const output = await waitForOutput(proc, 'OTLP', 5000);
    expect(output).toContain(String(port));

    await expectDevtoolsOn(reportedPort(output));
  });

  it('combines positional port with --host', async () => {
    const port = 9323 + Math.floor(Math.random() * 100);
    proc = spawn(
      process.execPath,
      [CLI_PATH, String(port), '-H', '127.0.0.1'],
      {
        cwd: PKG_DIR,
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );

    const output = await waitForOutput(proc, 'OTLP', 5000);
    expect(output).toContain(String(port));

    await expectDevtoolsOn(reportedPort(output));
  });

  describe('run', () => {
    function run(args: string[], env: Record<string, string> = {}) {
      return new Promise<{
        code: number | null;
        stdout: string;
        stderr: string;
      }>((resolve) => {
        const child = spawn(process.execPath, [CLI_PATH, 'run', ...args], {
          cwd: PKG_DIR,
          env: { ...process.env, ...env },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        proc = child;
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => (stdout += d));
        child.stderr.on('data', (d) => (stderr += d));
        child.on('close', (code) => resolve({ code, stdout, stderr }));
      });
    }
    const port = () => String(9723 + Math.floor(Math.random() * 100));
    const grpc = ['--grpc-port', '0'];
    // What an exporter does, reading only the environment it was given.
    const SEND = `fetch(process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ body: { stringValue: 'hi' } }] }] }] }),
    }).then(() => { console.log('app output'); process.exit(3); })`;

    it('points the app here, over an endpoint already in the shell', async () => {
      const result = await run(
        ['-p', port(), ...grpc, '--verify', '--', process.execPath, '-e', SEND],
        { OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://127.0.0.1:1/v1/logs' },
      );
      expect(result.stderr).toContain('received 0 spans, 1 logs');
      // The app's own output and exit code pass through untouched.
      expect(result.stdout).toBe('app output\n');
      expect(result.code).toBe(3);
    });

    it('fails --verify when nothing arrived, and only then', async () => {
      const silent = ['--', process.execPath, '-e', ''];
      const verified = await run([
        '-p',
        port(),
        ...grpc,
        '--verify',
        ...silent,
      ]);
      expect(verified.code).toBe(1);
      expect(verified.stderr).toContain('no telemetry arrived');
      expect((await run(['-p', port(), ...grpc, ...silent])).code).toBe(0);
    });

    it('counts what arrived even when retention drops as much', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'devtools-run-'));
      const sendTrace = (
        id: string,
      ) => `fetch(process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [{
          traceId: '${id.repeat(32)}', spanId: '${id.repeat(16)}', name: 'work', kind: 1,
          startTimeUnixNano: String(BigInt(Date.now()) * 1000000n),
          endTimeUnixNano: String(BigInt(Date.now() + 1) * 1000000n),
        }] }] }] }),
      })`;
      const options = ['--db', join(dir, 'runs.sqlite'), '--max-traces', '1'];
      try {
        for (const id of ['a', 'b']) {
          const result = await run([
            '-p',
            port(),
            ...grpc,
            ...options,
            '--verify',
            '--',
            process.execPath,
            '-e',
            sendTrace(id),
          ]);
          expect(result.stderr).toContain('received 1 spans');
          expect(result.code).toBe(0);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('passes on a SIGINT sent to it alone, and waits for the app', async () => {
      const app = `process.on('SIGINT', () => setTimeout(() => {
        console.log('flushed'); process.exit(7);
      }, 100));
      setInterval(() => {}, 1000); console.log('ready');`;
      const finished = run([
        '-p',
        port(),
        ...grpc,
        '--',
        process.execPath,
        '-e',
        app,
      ]);
      await waitForOutput(proc!, 'ready', 10_000);
      proc!.kill('SIGINT');
      const result = await finished;
      expect(result.stdout).toBe('ready\nflushed\n');
      expect(result.code).toBe(7);
    });

    // The shell stays between the CLI and the server, as npm does.
    const server = (script: string) => [
      '--',
      'sh',
      '-c',
      '"$0" -e "$1"; true',
      process.execPath,
      `console.log(process.pid); setInterval(() => {}, 1000); ${script}`,
    ];
    const isRunning = (pid: string) => {
      try {
        return process.kill(Number(pid), 0);
      } catch {
        return false;
      }
    };

    it('passes a server at its first telemetry and stops all of it', async () => {
      const result = await run([
        '-p',
        port(),
        ...grpc,
        '--verify',
        '--timeout',
        '10',
        ...server(SEND.replace('process.exit(3);', '')),
      ]);
      expect(result.stderr).toContain('telemetry arrived, stopping the app');
      expect(result.stderr).toContain('1 logs');
      expect(result.code).toBe(0);
      expect(isRunning(result.stdout.split('\n')[0]!)).toBe(false);
    });

    it('fails a server that stays quiet for the whole timeout', async () => {
      const result = await run([
        '-p',
        port(),
        ...grpc,
        '--verify',
        '--timeout',
        '1',
        ...server(''),
      ]);
      expect(result.stderr).toContain('nothing arrived in 1s');
      expect(result.code).toBe(1);
      expect(isRunning(result.stdout.trim())).toBe(false);
    });

    it('keeps the exit code of an app that ends before the timeout', async () => {
      const result = await run([
        '-p',
        port(),
        ...grpc,
        '--verify',
        '--timeout',
        '10',
        '--',
        process.execPath,
        '-e',
        'process.exit(4)',
      ]);
      expect(result.code).toBe(4);
    });

    it('refuses a timeout it cannot use', async () => {
      const app = ['--', process.execPath, '-e', ''];
      for (const flags of [
        ['--timeout', '5'],
        ['--verify', '--timeout'],
        ['--verify', '--timeout', 'soon'],
      ]) {
        const result = await run([...flags, ...app]);
        expect(result.code).toBe(2);
        expect(result.stderr).toContain('--timeout takes a number of seconds');
      }
    });

    it('explains itself without a command', async () => {
      const result = await run(['--verify']);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('run [options] [--verify] -- <command>');
    });
  });

  it('rejects invalid port with non-zero exit', async () => {
    const child = spawn(process.execPath, [CLI_PATH, 'not-a-port'], {
      cwd: PKG_DIR,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const exitCode: number = await new Promise((resolve) => {
      child.on('close', (code) => resolve(code ?? -1));
      setTimeout(() => {
        child.kill();
        resolve(-1);
      }, 3000);
    });
    expect(exitCode).not.toBe(0);
  });

  it('falls forward to the next free port when the requested one is taken', async () => {
    const port = 9523 + Math.floor(Math.random() * 100);
    // Occupy the requested port before launching the CLI.
    const blocker = spawn(
      process.execPath,
      [
        '-e',
        `require('http').createServer().listen(${port}, '127.0.0.1', () => console.log('listening'))`,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    // Wait for the bind, not for a guess at how long a bind takes: the CLI
    // only falls forward if the port is genuinely taken by the time it starts.
    await waitForOutput(blocker, 'listening', 5000);

    try {
      proc = spawn(process.execPath, [CLI_PATH, String(port)], {
        cwd: PKG_DIR,
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      // Wait for the port-fallback warning — it's printed AFTER the URL
      // block, so we get the full startup output in one go.
      const output = await waitForOutput(proc, 'was busy', 5000);
      expect(output).toMatch(new RegExp(`port ${port} was busy`));
      // The reported UI URL should be on a different port (port+1, since we
      // only block one port).
      expect(output).toMatch(/http:\/\/127\.0\.0\.1:\d+/);
      const actual = Number(output.match(/http:\/\/127\.0\.0\.1:(\d+)/)![1]);
      expect(actual).toBeGreaterThan(port);

      await expectDevtoolsOn(actual);
    } finally {
      blocker.kill('SIGTERM');
    }
  });

  /**
   * The port the CLI says it bound, which is not the requested one when that
   * port was busy and it fell forward.
   */
  function reportedPort(output: string): number {
    const match = output.match(
      /http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)/,
    );
    expect(match).not.toBeNull();
    return Number(match![1]);
  }

  /**
   * Devtools answering, not merely something answering.
   *
   * A port chosen by number can be held by anything on a developer's machine
   * or a busy CI box, and a stranger's 404 there should not read as the CLI
   * failing to start. The identity header is what tells the two apart. The
   * retry covers the gap between the CLI printing its URL and the listener
   * accepting connections.
   */
  async function expectDevtoolsOn(port: number): Promise<void> {
    await vi.waitFor(
      async () => {
        const res = await fetch(`http://127.0.0.1:${port}/healthz`);
        expect(res.status).toBe(200);
        expect(res.headers.get('x-autotel-devtools')).toBeTruthy();
      },
      { timeout: 5000, interval: 100 },
    );
  }

  function runCli(args: string[]): Promise<string> {
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [CLI_PATH, ...args], {
        cwd: PKG_DIR,
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout?.on('data', (d) => (output += d.toString()));
      child.stderr?.on('data', (d) => (output += d.toString()));
      child.on('close', () => resolve(output));
      setTimeout(() => {
        child.kill();
        resolve(output);
      }, 3000);
    });
  }

  function waitForOutput(
    child: ChildProcess,
    substring: string,
    timeout: number,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(
        () => reject(new Error(`Timeout waiting for "${substring}"`)),
        timeout,
      );
      child.stdout?.on('data', (data) => {
        output += data.toString();
        if (output.includes(substring)) {
          clearTimeout(timer);
          resolve(output);
        }
      });
      child.stderr?.on('data', (data) => {
        output += data.toString();
        if (output.includes(substring)) {
          clearTimeout(timer);
          resolve(output);
        }
      });
    });
  }
});
