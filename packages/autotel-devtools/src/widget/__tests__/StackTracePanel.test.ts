/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/svelte';
import StackTracePanel from '../components/StackTracePanel.svelte';
import type { SourceWindow } from '../../server/source-file';

const STACK =
  'TypeError: no quote\n' +
  '    at quoteShipment (file:///proj/src/carrier.ts:42:11)\n' +
  '    at ClientRequest.emit (node:events:509:28)';

const WINDOW: SourceWindow = {
  file: 'src/carrier.ts',
  line: 42,
  startLine: 41,
  lines: ['if (!quote) {', '  throw new TypeError("no quote");'],
};

afterEach(cleanup);

describe('StackTracePanel', () => {
  it('opens on the line that threw, linked to the editor', async () => {
    const loadSource = vi.fn().mockResolvedValue(WINDOW);
    render(StackTracePanel, { stackTrace: STACK, loadSource });

    expect(
      await screen.findByText('  throw new TypeError("no quote");', {
        normalizer: (t) => t,
      }),
    ).toBeTruthy();
    expect(loadSource).toHaveBeenCalledOnce();
    expect(
      screen.getByRole('link', { name: 'Open in editor' }).getAttribute('href'),
    ).toBe('vscode://file/proj/src/carrier.ts:42:11');
  });

  it('offers no editor link for a path that is not on this disk', async () => {
    const loadSource = vi.fn().mockResolvedValue(WINDOW);
    render(StackTracePanel, {
      stackTrace: 'Error: x\n    at pay (src/pay.ts:3:1)',
      loadSource,
    });

    expect(await screen.findByText('if (!quote) {')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('stays quiet when it cannot open the source by itself', async () => {
    const loadSource = vi.fn().mockResolvedValue(null);
    render(StackTracePanel, { stackTrace: STACK, loadSource });

    await vi.waitFor(() => expect(loadSource).toHaveBeenCalledOnce());
    expect(screen.queryByText(/could not be read/i)).toBeNull();
  });

  it('explains itself when the source cannot be read', async () => {
    const loadSource = vi.fn().mockResolvedValue(null);
    render(StackTracePanel, { stackTrace: STACK, loadSource });

    await fireEvent.click(
      screen.getByRole('button', { name: /quoteShipment/ }),
    );

    expect(await screen.findByText(/could not be read/i)).toBeTruthy();
  });

  it('keeps the chosen frame when the same stack arrives again', async () => {
    const loadSource = vi.fn(async (frame: { line: number }) => ({
      ...WINDOW,
      lines: [`line ${frame.line}`],
    }));
    const stackTrace =
      'Error: x\n    at pay (/proj/pay.ts:3:1)\n    at shop (/proj/shop.ts:9:1)';
    const view = render(StackTracePanel, { stackTrace, loadSource });
    await screen.findByText('line 3');
    await fireEvent.click(screen.getByRole('button', { name: /shop/ }));
    await screen.findByText('line 9');

    await view.rerender({ stackTrace: `${stackTrace}`, loadSource });
    expect(screen.getByText('line 9')).toBeTruthy();
    expect(loadSource).toHaveBeenCalledTimes(2);
  });

  it('opens on the new line when the stack changes', async () => {
    const loadSource = vi.fn(async (frame: { file: string; line: number }) => ({
      file: frame.file,
      line: frame.line,
      startLine: frame.line,
      lines: [`source for ${frame.file}`],
    }));
    const view = render(StackTracePanel, {
      stackTrace: 'Error: failed\n    at pay (/project/old.ts:3:1)',
      loadSource,
    });
    await screen.findByText('source for /project/old.ts');
    await view.rerender({
      stackTrace: 'Error: failed\n    at pay (/project/new.ts:9:1)',
      loadSource,
    });
    expect(await screen.findByText('source for /project/new.ts')).toBeTruthy();
    expect(screen.queryByText('source for /project/old.ts')).toBeNull();
  });

  it('clears the old source when the new stack cannot be read', async () => {
    const loadSource = vi
      .fn()
      .mockResolvedValueOnce(WINDOW)
      .mockResolvedValue(null);
    const view = render(StackTracePanel, { stackTrace: STACK, loadSource });
    await screen.findByText('if (!quote) {');

    await view.rerender({
      stackTrace: 'Error: x\n    at pay (/proj/pay.ts:3:1)',
      loadSource,
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('if (!quote) {')).toBeNull(),
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('renders nothing rather than an empty shell when there are no frames', () => {
    const { container } = render(StackTracePanel, {
      stackTrace: 'Error: thrown with no stack',
      loadSource: vi.fn(),
    });

    expect(container.textContent).toBe('');
  });
});
