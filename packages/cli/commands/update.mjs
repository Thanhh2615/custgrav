#!/usr/bin/env node
/** Self-update CustGrav and re-apply the host patch when the in-app updater is unavailable. */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readPackageVersion } from './manifest.mjs';

const CLI_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(CLI_DIR, '..', '..', '..');
const BIN_PATH = path.resolve(CLI_DIR, '..', 'bin.mjs');
const UPSTREAM_BRANCH = 'main';
const UPSTREAM_REPO_URL = 'https://github.com/Thanhh2615/CustGrav';
const GIT_SHA_RE = /^[a-f0-9]{7,40}$/i;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export const UPDATE_HELP_TEXT = [
  `custgrav update — Self-update CustGrav (${readPackageVersion()}) and re-apply the host patch`,
  '',
  'Usage:',
  '  custgrav update [options]',
  '',
  'Options:',
  '  --check     Only report whether an update is available',
  '  --no-apply  Update CustGrav but skip re-applying it to Antigravity',
  '  -h, --help  Show this help message',
  '',
  'Updates from the git checkout when one is detected, otherwise from npm.',
  'After updating, runs "custgrav up" so a patch lost to an Antigravity update is restored.',
].join('\n');

function fail(code, message) {
  throw Object.assign(new Error(`${code}: ${message}`), { code });
}

export function parseUpdateArgs(args = []) {
  if (args.includes('--help') || args.includes('-h')) return { help: true };
  const options = { check: false, apply: true };
  for (const arg of args) {
    if (arg === '--check') options.check = true;
    else if (arg === '--no-apply') options.apply = false;
    else fail('USAGE', `Unknown option "${arg}". Run "custgrav update --help".`);
  }
  return options;
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function isCustGravRemoteUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (/^git@github\.com:Thanhh2615\/CustGrav(?:\.git)?$/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'github.com' &&
      !parsed.port &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      /^\/Thanhh2615\/CustGrav(?:\.git)?$/i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function defaultExec({ command, args = [], cwd, timeout = 120_000, capture = false }) {
  const result = spawnSync(command, args, {
    cwd,
    timeout,
    windowsHide: true,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  return {
    status: typeof result.status === 'number' ? result.status : 1,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error,
  };
}

function requireOk(result, label) {
  if (result.status === 0) return;
  const detail = String(result.stderr || result.stdout || result.error?.message || '')
    .trim()
    .split(/\r?\n/)
    .slice(-3)
    .join(' ');
  fail('UPDATE_FAILED', `${label} failed${detail ? `: ${detail}` : ''}.`);
}

function npmInvocation(args, platform) {
  return platform === 'win32'
    ? { command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `npm ${args.join(' ')}`] }
    : { command: 'npm', args };
}

function runNpm(args, cwd, platform, exec, timeout = 300_000, capture = false) {
  return exec({ ...npmInvocation(args, platform), cwd, timeout, capture });
}

export function inspectUpdateSource(rootDir = ROOT, exec = defaultExec) {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = readJson(pkgPath);
  if (!pkg || pkg.name !== 'custgrav') {
    return { mode: 'invalid', rootDir, reason: `Not a CustGrav installation (${pkgPath}).` };
  }
  const version = typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : readPackageVersion();
  if (!fs.existsSync(path.join(rootDir, '.git'))) {
    return { mode: 'npm', rootDir, version };
  }
  const remote = exec({
    command: 'git',
    args: ['-C', rootDir, 'remote', 'get-url', 'origin'],
    capture: true,
    timeout: 15_000,
  });
  if (remote.status !== 0 || !isCustGravRemoteUrl(remote.stdout)) {
    return { mode: 'invalid', rootDir, version, reason: `Checkout origin is not ${UPSTREAM_REPO_URL}.` };
  }
  const branch = exec({
    command: 'git',
    args: ['-C', rootDir, 'rev-parse', '--abbrev-ref', 'HEAD'],
    capture: true,
    timeout: 15_000,
  });
  const head = exec({
    command: 'git',
    args: ['-C', rootDir, 'rev-parse', 'HEAD'],
    capture: true,
    timeout: 15_000,
  });
  if (branch.status !== 0 || head.status !== 0) {
    return { mode: 'invalid', rootDir, version, reason: `Could not inspect the git checkout at ${rootDir}.` };
  }
  return {
    mode: 'checkout',
    rootDir,
    version,
    branch: branch.stdout.trim(),
    head: head.stdout.trim().slice(0, 7),
  };
}

function checkNpm(source, platform, exec) {
  const result = runNpm(['view', 'custgrav', 'version'], source.rootDir, platform, exec, 60_000, true);
  if (result.status !== 0) {
    requireOk(result, 'npm view custgrav version');
  }
  const latest = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => SEMVER_RE.test(line));
  if (!latest) fail('CHECK_FAILED', 'npm returned an unexpected version response.');
  return { mode: 'npm', current: source.version, latest, upToDate: source.version === latest };
}

function checkCheckout(source, exec) {
  const fetch = exec({
    command: 'git',
    args: ['-C', source.rootDir, 'fetch', '--no-tags', 'origin', UPSTREAM_BRANCH],
    capture: true,
    timeout: 120_000,
  });
  requireOk(fetch, 'git fetch');
  const head = exec({ command: 'git', args: ['-C', source.rootDir, 'rev-parse', 'HEAD'], capture: true, timeout: 15_000 });
  const target = exec({ command: 'git', args: ['-C', source.rootDir, 'rev-parse', 'FETCH_HEAD'], capture: true, timeout: 15_000 });
  requireOk(head, 'git rev-parse HEAD');
  requireOk(target, 'git rev-parse FETCH_HEAD');
  const headFull = head.stdout.trim();
  const targetFull = target.stdout.trim();
  if (!GIT_SHA_RE.test(headFull) || !GIT_SHA_RE.test(targetFull)) {
    fail('CHECK_FAILED', 'Could not resolve git commits.');
  }
  return {
    mode: 'checkout',
    current: headFull.slice(0, 7),
    latest: targetFull.slice(0, 7),
    upToDate: headFull === targetFull,
  };
}

function updateCheckout(source, platform, exec, log) {
  const rootDir = source.rootDir;
  if (source.branch !== UPSTREAM_BRANCH) {
    fail(
      'UNSUPPORTED_BRANCH',
      `Branch "${source.branch}" is not "${UPSTREAM_BRANCH}". Switch to ${UPSTREAM_BRANCH} or update manually.`,
    );
  }
  log(`[1/2] Updating git checkout ${rootDir} (${UPSTREAM_BRANCH})...`);
  const fetch = exec({
    command: 'git',
    args: ['-C', rootDir, 'fetch', '--no-tags', 'origin', UPSTREAM_BRANCH],
    timeout: 120_000,
  });
  requireOk(fetch, 'git fetch');
  const head = exec({ command: 'git', args: ['-C', rootDir, 'rev-parse', 'HEAD'], capture: true, timeout: 15_000 });
  const target = exec({ command: 'git', args: ['-C', rootDir, 'rev-parse', 'FETCH_HEAD'], capture: true, timeout: 15_000 });
  requireOk(head, 'git rev-parse HEAD');
  requireOk(target, 'git rev-parse FETCH_HEAD');
  const headFull = head.stdout.trim();
  const targetFull = target.stdout.trim();
  if (!GIT_SHA_RE.test(headFull) || !GIT_SHA_RE.test(targetFull)) {
    fail('UPDATE_FAILED', 'Could not resolve git commits.');
  }
  if (headFull === targetFull) {
    log(`Already up to date (${headFull.slice(0, 7)}).`);
    return false;
  }
  const status = exec({ command: 'git', args: ['-C', rootDir, 'status', '--porcelain'], capture: true, timeout: 15_000 });
  requireOk(status, 'git status');
  if (status.stdout.trim()) {
    fail('DIRTY_CHECKOUT', `Uncommitted changes in ${rootDir}. Commit or stash them, then retry.`);
  }
  const merge = exec({ command: 'git', args: ['-C', rootDir, 'merge', '--ff-only', targetFull], timeout: 120_000 });
  requireOk(merge, 'git merge --ff-only');
  const lockDiff = exec({
    command: 'git',
    args: ['-C', rootDir, 'diff', '--name-only', headFull, targetFull, '--', 'package-lock.json'],
    capture: true,
    timeout: 15_000,
  });
  if (lockDiff.status !== 0) log('[WARN] Could not diff package-lock.json; reinstalling dependencies.');
  if (lockDiff.status !== 0 || lockDiff.stdout.trim()) {
    log('Lockfile changed; installing dependencies...');
    requireOk(runNpm(['ci', '--ignore-scripts'], rootDir, platform, exec, 600_000), 'npm ci');
  }
  log('Building CustGrav...');
  requireOk(runNpm(['run', 'build'], rootDir, platform, exec, 600_000), 'npm run build');
  const manifestPath = path.join(rootDir, 'packages', 'runtime', 'dist', 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    fail('UPDATE_FAILED', 'Build finished but packages/runtime/dist/manifest.json is missing.');
  }
  return true;
}

function updateNpm(source, platform, exec, log) {
  log('[1/2] Updating CustGrav from npm...');
  requireOk(runNpm(['i', '-g', 'custgrav@latest'], source.rootDir, platform, exec, 600_000), 'npm i -g custgrav@latest');
  return true;
}

function defaultApply(rootDir = ROOT) {
  const binPath = path.resolve(rootDir, 'packages', 'cli', 'bin.mjs');
  const result = spawnSync(process.execPath, [binPath, 'up'], {
    stdio: 'inherit',
    windowsHide: true,
    env: process.env,
  });
  return { status: typeof result.status === 'number' ? result.status : 1, error: result.error };
}

export async function runUpdateCommand(options = {}, deps = {}) {
  const rootDir = options.rootDir || deps.rootDir || ROOT;
  const platform = deps.platform || process.platform;
  const exec = deps.exec || defaultExec;
  const apply = deps.apply || (() => defaultApply(rootDir));
  const log = deps.log || ((line) => console.log(line));
  const source = inspectUpdateSource(rootDir, exec);
  if (source.mode === 'invalid') fail('UNSUPPORTED_INSTALL', source.reason);
  if (options.check) {
    const status = source.mode === 'checkout' ? checkCheckout(source, exec) : checkNpm(source, platform, exec);
    return { ok: true, check: true, ...status };
  }
  const updated =
    source.mode === 'checkout' ? updateCheckout(source, platform, exec, log) : updateNpm(source, platform, exec, log);
  if (options.apply === false) {
    log('Skipping host re-apply (--no-apply). Run "custgrav up" when ready to apply.');
    return { ok: true, mode: source.mode, updated, applied: false };
  }
  log('[2/2] Re-applying CustGrav to Antigravity...');
  const applied = apply();
  if (applied.status !== 0) {
    fail('APPLY_FAILED', 'Host re-apply failed. Close Antigravity, then run "custgrav up" to retry.');
  }
  return { ok: true, mode: source.mode, updated, applied: true };
}

export function formatUpdateSummary(report) {
  if (report.check) {
    const scope = report.mode === 'checkout' ? 'git checkout' : 'npm';
    return report.upToDate
      ? `CustGrav is up to date (${scope}): ${report.current}.`
      : `CustGrav update available (${scope}): ${report.current} -> ${report.latest}.`;
  }
  const lines = [report.updated ? 'CustGrav updated.' : 'CustGrav already up to date.'];
  lines.push(
    report.applied
      ? 'Host patch re-applied.'
      : 'Host re-apply skipped (--no-apply). Run "custgrav up" when ready to apply.',
  );
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = parseUpdateArgs(process.argv.slice(2));
    if (options.help) {
      console.log(UPDATE_HELP_TEXT);
    } else {
      const report = await runUpdateCommand(options);
      console.log(formatUpdateSummary(report));
    }
  } catch (error) {
    console.error(`[ERROR] ${error.message}`);
    process.exitCode = 1;
  }
}
