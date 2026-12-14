import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HELP_TEXT, resolveCommand } from '../../cli/bin.mjs';
import {
  UPDATE_HELP_TEXT,
  formatUpdateSummary,
  inspectUpdateSource,
  isCustGravRemoteUrl,
  parseUpdateArgs,
  runUpdateCommand,
} from '../../cli/commands/update.mjs';

const tempDirs: string[] = [];
const HEAD = '1'.repeat(40);
const TARGET = '2'.repeat(40);
const RELEASE_TARBALL_URL = 'https://github.com/Thanhh2615/custgrav/releases/latest/download/custgrav.tgz';

type ExecCall = { command: string; args: string[]; capture?: boolean };
type ExecResult = { status: number; stdout: string; stderr: string };

function makeRoot({ name = 'custgrav', version = '2.1.6', git = false } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'custgrav-update-'));
  tempDirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
  if (git) fs.mkdirSync(path.join(dir, '.git'));
  return dir;
}

function writeBuildManifest(rootDir: string): void {
  const distDir = path.join(rootDir, 'packages', 'runtime', 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'manifest.json'), '{}');
}

function makeGlobalInstall(version = '2.2.0'): string {
  const globalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'custgrav-global-'));
  tempDirs.push(globalRoot);
  const installRoot = path.join(globalRoot, 'custgrav');
  fs.mkdirSync(installRoot, { recursive: true });
  fs.writeFileSync(path.join(installRoot, 'package.json'), JSON.stringify({ name: 'custgrav', version }));
  return globalRoot;
}

function scriptedExec(handler: (call: ExecCall) => Partial<ExecResult> | undefined) {
  return vi.fn((call: ExecCall) => ({ status: 0, stdout: '', stderr: '', ...(handler(call) ?? {}) }));
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop() as string, { recursive: true, force: true });
  }
});

describe('custgrav update argument routing', () => {
  it('parses flags and rejects unknown options', () => {
    expect(parseUpdateArgs([])).toEqual({ check: false, apply: true });
    expect(parseUpdateArgs(['--check'])).toEqual({ check: true, apply: true });
    expect(parseUpdateArgs(['--no-apply'])).toEqual({ check: false, apply: false });
    expect(parseUpdateArgs(['--help'])).toEqual({ help: true });
    expect(parseUpdateArgs(['-h'])).toEqual({ help: true });
    expect(() => parseUpdateArgs(['--bogus'])).toThrow(/Unknown option/);
  });

  it('registers the command and help text', () => {
    expect(HELP_TEXT).toContain('update [--check]');
    expect(UPDATE_HELP_TEXT).toContain('--check');
    expect(UPDATE_HELP_TEXT).toContain('--no-apply');
    expect(resolveCommand(['update', '--check'])).toEqual({
      script: 'commands/update.mjs',
      args: ['--check'],
    });
  });

  it('recognizes CustGrav remotes', () => {
    expect(isCustGravRemoteUrl('https://github.com/Thanhh2615/CustGrav.git')).toBe(true);
    expect(isCustGravRemoteUrl('git@github.com:Thanhh2615/CustGrav.git')).toBe(true);
    expect(isCustGravRemoteUrl('https://github.com/other/CustGrav.git')).toBe(false);
    expect(isCustGravRemoteUrl('https://github.com/Thanhh2615/CustGrav/issues')).toBe(false);
  });
});

describe('custgrav update source detection', () => {
  it('detects an npm installation', () => {
    const root = makeRoot();
    expect(inspectUpdateSource(root, vi.fn())).toMatchObject({ mode: 'npm', version: '2.1.6' });
  });

  it('rejects non-CustGrav roots', () => {
    const root = makeRoot({ name: 'other' });
    expect(inspectUpdateSource(root, vi.fn())).toMatchObject({ mode: 'invalid' });
  });

  it('detects a valid git checkout', () => {
    const root = makeRoot({ git: true });
    const exec = scriptedExec((call) => {
      const key = call.args.join(' ');
      if (key.includes('remote get-url origin')) {
        return { stdout: 'https://github.com/Thanhh2615/CustGrav.git' };
      }
      if (key.includes('rev-parse --abbrev-ref HEAD')) return { stdout: 'main\n' };
      if (key.includes('rev-parse HEAD')) return { stdout: `${HEAD}\n` };
      return undefined;
    });
    expect(inspectUpdateSource(root, exec)).toMatchObject({
      mode: 'checkout',
      branch: 'main',
      head: HEAD.slice(0, 7),
    });
  });

  it('rejects a checkout whose origin is not the CustGrav upstream', () => {
    const root = makeRoot({ git: true });
    const exec = scriptedExec((call) =>
      call.args.join(' ').includes('remote get-url origin')
        ? { stdout: 'https://github.com/fork/CustGrav.git' }
        : undefined,
    );
    expect(inspectUpdateSource(root, exec)).toMatchObject({ mode: 'invalid' });
  });
});

describe('custgrav update workflows', () => {
  it('installs the release tarball through cmd and re-applies the host patch', async () => {
    const root = makeRoot();
    const globalRoot = makeGlobalInstall();
    const exec = scriptedExec((call) =>
      call.args.join(' ').includes('root -g') ? { stdout: `${globalRoot}\n` } : undefined,
    );
    const apply = vi.fn(() => ({ status: 0 }));
    const log = vi.fn();

    const report = await runUpdateCommand({}, { rootDir: root, platform: 'win32', exec, apply, log });

    expect(report).toEqual({ ok: true, mode: 'npm', updated: true, applied: true });
    expect(exec).toHaveBeenCalledTimes(2);
    expect(exec.mock.calls[0][0].args).toEqual(['/d', '/s', '/c', `npm i -g ${RELEASE_TARBALL_URL}`]);
    expect(exec.mock.calls[1][0].args).toEqual(['/d', '/s', '/c', 'npm root -g']);
    expect(apply).toHaveBeenCalledWith(path.join(globalRoot, 'custgrav'));
  });

  it('skips the host re-apply with --no-apply', async () => {
    const root = makeRoot();
    const globalRoot = makeGlobalInstall();
    const exec = scriptedExec((call) =>
      call.args.join(' ').includes('root -g') ? { stdout: `${globalRoot}\n` } : undefined,
    );
    const apply = vi.fn(() => ({ status: 0 }));

    const report = await runUpdateCommand(
      { apply: false },
      { rootDir: root, platform: 'linux', exec, apply, log: vi.fn() },
    );

    expect(report).toMatchObject({ ok: true, mode: 'npm', updated: true, applied: false });
    expect(exec.mock.calls[0][0]).toMatchObject({ command: 'npm', args: ['i', '-g', RELEASE_TARBALL_URL] });
    expect(apply).not.toHaveBeenCalled();
  });

  it('fast-forwards a checkout, rebuilds, and re-applies', async () => {
    const root = makeRoot({ git: true });
    writeBuildManifest(root);
    const calls: string[] = [];
    const exec = scriptedExec((call) => {
      const key = call.args.join(' ');
      calls.push(key);
      if (key.includes('remote get-url origin')) {
        return { stdout: 'https://github.com/Thanhh2615/CustGrav.git' };
      }
      if (key.includes('rev-parse --abbrev-ref HEAD')) return { stdout: 'main' };
      if (key.includes('rev-parse FETCH_HEAD')) return { stdout: TARGET };
      if (key.includes('rev-parse HEAD')) return { stdout: HEAD };
      if (key.includes('status --porcelain')) return { stdout: '' };
      if (key.includes('diff --name-only')) return { stdout: 'package-lock.json' };
      return { status: 0, stdout: '' };
    });
    const apply = vi.fn(() => ({ status: 0 }));

    const report = await runUpdateCommand({}, { rootDir: root, platform: 'win32', exec, apply, log: vi.fn() });

    expect(report).toEqual({ ok: true, mode: 'checkout', updated: true, applied: true });
    expect(calls.some((key) => key.includes(`merge --ff-only ${TARGET}`))).toBe(true);
    const npmCommands = exec.mock.calls
      .map(([call]) => call.args)
      .filter((args) => args[0] === '/d' && args[1] === '/s' && args[2] === '/c')
      .map((args) => args[3]);
    expect(npmCommands).toEqual(['npm ci --ignore-scripts', 'npm run build']);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('refuses to update a dirty checkout', async () => {
    const root = makeRoot({ git: true });
    const exec = scriptedExec((call) => {
      const key = call.args.join(' ');
      if (key.includes('remote get-url origin')) {
        return { stdout: 'https://github.com/Thanhh2615/CustGrav.git' };
      }
      if (key.includes('rev-parse --abbrev-ref HEAD')) return { stdout: 'main' };
      if (key.includes('rev-parse FETCH_HEAD')) return { stdout: TARGET };
      if (key.includes('rev-parse HEAD')) return { stdout: HEAD };
      if (key.includes('status --porcelain')) return { stdout: ' M packages/cli/bin.mjs' };
      return undefined;
    });
    const apply = vi.fn(() => ({ status: 0 }));

    await expect(
      runUpdateCommand({}, { rootDir: root, platform: 'linux', exec, apply, log: vi.fn() }),
    ).rejects.toThrow(/DIRTY_CHECKOUT/);
    expect(apply).not.toHaveBeenCalled();
  });

  it('skips the merge but still applies a dirty checkout that is already up to date', async () => {
    const root = makeRoot({ git: true });
    const calls: string[] = [];
    const exec = scriptedExec((call) => {
      const key = call.args.join(' ');
      calls.push(key);
      if (key.includes('remote get-url origin')) {
        return { stdout: 'https://github.com/Thanhh2615/CustGrav.git' };
      }
      if (key.includes('rev-parse --abbrev-ref HEAD')) return { stdout: 'main' };
      if (key.includes('rev-parse FETCH_HEAD')) return { stdout: HEAD };
      if (key.includes('rev-parse HEAD')) return { stdout: HEAD };
      if (key.includes('status --porcelain')) return { stdout: ' M packages/cli/bin.mjs' };
      return undefined;
    });
    const apply = vi.fn(() => ({ status: 0 }));

    const report = await runUpdateCommand({}, { rootDir: root, platform: 'linux', exec, apply, log: vi.fn() });

    expect(report).toEqual({ ok: true, mode: 'checkout', updated: false, applied: true });
    expect(calls.some((key) => key.includes('merge --ff-only'))).toBe(false);
    expect(calls.some((key) => key.includes('npm run build'))).toBe(false);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('reports check results without applying', async () => {
    const npmRoot = makeRoot();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ tag_name: 'v2.2.0' }),
    }));
    const apply = vi.fn(() => ({ status: 0 }));

    const npmReport = await runUpdateCommand(
      { check: true },
      {
        rootDir: npmRoot,
        platform: 'win32',
        exec: scriptedExec(() => undefined),
        apply,
        log: vi.fn(),
        fetch: fetchMock,
      },
    );
    expect(npmReport).toMatchObject({ check: true, mode: 'npm', current: '2.1.6', latest: '2.2.0', upToDate: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/releases/latest');
    expect(apply).not.toHaveBeenCalled();

    const checkoutRoot = makeRoot({ git: true });
    const checkoutExec = scriptedExec((call) => {
      const key = call.args.join(' ');
      if (key.includes('remote get-url origin')) {
        return { stdout: 'https://github.com/Thanhh2615/CustGrav.git' };
      }
      if (key.includes('rev-parse --abbrev-ref HEAD')) return { stdout: 'main' };
      if (key.includes('rev-parse FETCH_HEAD')) return { stdout: TARGET };
      if (key.includes('rev-parse HEAD')) return { stdout: HEAD };
      return undefined;
    });
    const checkoutReport = await runUpdateCommand(
      { check: true },
      { rootDir: checkoutRoot, platform: 'linux', exec: checkoutExec, apply, log: vi.fn() },
    );
    expect(checkoutReport).toMatchObject({
      check: true,
      mode: 'checkout',
      current: HEAD.slice(0, 7),
      latest: TARGET.slice(0, 7),
      upToDate: false,
    });
    expect(apply).not.toHaveBeenCalled();
  });

  it('fails the check when the release lookup is unavailable', async () => {
    const root = makeRoot();
    const fetchMock = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }));

    await expect(
      runUpdateCommand({ check: true }, { rootDir: root, fetch: fetchMock, log: vi.fn() }),
    ).rejects.toThrow(/CHECK_FAILED/);
  });

  it('fails when the host re-apply fails', async () => {
    const root = makeRoot();
    const globalRoot = makeGlobalInstall();
    const exec = scriptedExec((call) =>
      call.args.join(' ').includes('root -g') ? { stdout: `${globalRoot}\n` } : undefined,
    );
    const apply = vi.fn(() => ({ status: 1 }));

    await expect(
      runUpdateCommand({}, { rootDir: root, platform: 'linux', exec, apply, log: vi.fn() }),
    ).rejects.toThrow(/APPLY_FAILED/);
  });
});

describe('custgrav update summary', () => {
  it('formats check and update outcomes', () => {
    expect(
      formatUpdateSummary({ check: true, mode: 'npm', current: '2.1.6', latest: '2.2.0', upToDate: false }),
    ).toBe('CustGrav update available (release tarball): 2.1.6 -> 2.2.0.');
    expect(formatUpdateSummary({ check: true, mode: 'checkout', current: 'aaaaaaa', latest: 'bbbbbbb', upToDate: true })).toBe(
      'CustGrav is up to date (git checkout): aaaaaaa.',
    );
    expect(formatUpdateSummary({ updated: true, applied: true })).toContain('CustGrav updated.');
    expect(formatUpdateSummary({ updated: false, applied: false })).toContain('--no-apply');
  });
});
