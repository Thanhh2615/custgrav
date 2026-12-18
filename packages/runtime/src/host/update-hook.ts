import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { buildDesktopUpdateHelperSource, readPatchLanguageServerPreference, resolveNodeExecutable } from './ipc-bridge';

interface HostAppLike {
  isPackaged: boolean;
}

interface HostAutoUpdaterLike {
  installerPath?: string | null;
}

let scheduled = false;

function findInstallMetadata(): { dataDir: string; meta: Record<string, unknown> } | null {
  const candidates = [
    process.env.CUSTGRAV_DATA_DIR,
    process.env.AGY_MODEL_STUDIO_DATA_DIR,
    path.join(os.homedir(), '.gemini', 'antigravity'),
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate.length === 0) continue;
    const dataDir = path.resolve(candidate);
    if (seen.has(dataDir)) continue;
    seen.add(dataDir);
    const metaPath = path.join(dataDir, 'custgrav_install.json');
    try {
      const stat = fs.lstatSync(metaPath);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
      if (meta && typeof meta === 'object' && !Array.isArray(meta)) return { dataDir, meta };
    } catch {
      continue;
    }
  }
  return null;
}

export function pathsReferToSameDirectory(
  left: string,
  right: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!left.trim() || !right.trim()) return false;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const normalizedLeft = pathImpl.resolve(left);
  const normalizedRight = pathImpl.resolve(right);
  return platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function readArchiveFingerprint(resourcesPath: string): { size: number; mtimeMs: number } | null {
  try {
    const stat = fs.statSync(path.join(resourcesPath, 'app.asar'));
    if (!stat.isFile()) return null;
    return { size: stat.size, mtimeMs: stat.mtimeMs };
  } catch {
    return null;
  }
}

export async function scheduleCustgravUpBeforeInstall(options: {
  app: HostAppLike;
  autoUpdater?: HostAutoUpdaterLike;
  waitForInstaller?: boolean;
  relaunchArgs?: string[];
  appExecPath?: string;
}): Promise<boolean> {
  if (scheduled) return true;
  if (process.platform !== 'win32') return false;
  if (!options.app.isPackaged) return false;
  const installerPath = options.autoUpdater?.installerPath;
  const hasInstaller = typeof installerPath === 'string' && installerPath.length > 0;
  const waitForInstaller = options.waitForInstaller ?? hasInstaller;
  if (waitForInstaller && !hasInstaller) return false;
  if (waitForInstaller) {
    if (typeof installerPath !== 'string' || installerPath.length === 0) return false;
    try {
      if (!fs.lstatSync(installerPath).isFile()) return false;
    } catch {
      return false;
    }
  }

  const found = findInstallMetadata();
  if (!found) return false;
  const { dataDir, meta } = found;
  if (meta.mode !== 'desktop') return false;
  const repoRoot = typeof meta.repoRoot === 'string' ? path.resolve(meta.repoRoot) : '';
  const resourcesPath = typeof process.resourcesPath === 'string' ? path.resolve(process.resourcesPath) : '';
  const metaResources = typeof meta.resources === 'string' ? path.resolve(meta.resources) : '';
  if (!repoRoot || !resourcesPath) return false;
  if (metaResources && !pathsReferToSameDirectory(metaResources, resourcesPath)) return false;
  if (!fs.existsSync(path.join(repoRoot, 'packages', 'cli', 'bin.mjs'))) return false;
  const archiveFingerprint = readArchiveFingerprint(resourcesPath);
  if (!archiveFingerprint) return false;
  const nodeExec = resolveNodeExecutable();
  if (!path.isAbsolute(nodeExec) || !fs.existsSync(nodeExec)) return false;

  const logPath = path.join(dataDir, 'custgrav-update.log');
  try {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  } catch (error) {
    console.log(
      `[CustGravUpdateHook] Could not create data directory: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  const helperPath = path.join(dataDir, `custgrav-update-hook-${process.pid}-${Date.now()}.mjs`);
  try {
    if (fs.lstatSync(helperPath).isSymbolicLink()) return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
  }
  const script = buildDesktopUpdateHelperSource({
    parentPid: process.pid,
    repoRoot,
    binPath: path.join(repoRoot, 'packages', 'cli', 'bin.mjs'),
    resourcesPath,
    dataDir,
    appExecPath: options.appExecPath || process.execPath,
    logPath,
    patchLanguageServer: readPatchLanguageServerPreference(dataDir),
    waitForInstaller,
    relaunchArgs: options.relaunchArgs ?? [],
    archiveFingerprint,
    relaunchOnFailure: true,
    relaunchOnTimeout: true,
  });
  try {
    fs.writeFileSync(helperPath, script, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (error) {
    console.log(
      `[CustGravUpdateHook] Could not write helper: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  const childEnv =
    process.platform === 'win32' ? { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' } : { ...process.env };
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(nodeExec, [helperPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: childEnv,
      });
      child.once('error', (error) => {
        reject(new Error(`Could not launch Node updater helper: ${error.message}`));
      });
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
  } catch (error) {
    try {
      fs.rmSync(helperPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    console.log(`[CustGravUpdateHook] ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  scheduled = true;
  return true;
}
