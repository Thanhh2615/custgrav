import * as os from 'node:os';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => os.tmpdir() },
  ipcMain: { handle: vi.fn() },
  shell: { openExternal: vi.fn() },
}));

import { buildDesktopUpdateHelperSource } from '../src/host/ipc-bridge';
import { pathsReferToSameDirectory } from '../src/host/update-hook';

describe('Windows desktop update hook compatibility (Antigravity 2.41.3)', () => {
  it('compares Windows resourcesPath case-insensitively and ignores trailing separators', () => {
    expect(
      pathsReferToSameDirectory(
        'C:\\Users\\Vitech\\AppData\\Local\\Programs\\antigravity\\resources',
        'C:\\Users\\Vitech\\AppData\\Local\\Programs\\Antigravity\\resources',
        'win32',
      ),
    ).toBe(true);

    expect(
      pathsReferToSameDirectory(
        'C:\\Users\\Vitech\\AppData\\Local\\Programs\\antigravity\\resources\\',
        'c:/Users/Vitech/AppData/Local/Programs/Antigravity/resources',
        'win32',
      ),
    ).toBe(true);

    expect(pathsReferToSameDirectory('C:\\', 'c:\\', 'win32')).toBe(true);

    expect(
      pathsReferToSameDirectory(
        'C:\\Users\\Vitech\\AppData\\Local\\Programs\\antigravity\\resources',
        'C:\\Other\\Antigravity\\resources',
        'win32',
      ),
    ).toBe(false);

    expect(pathsReferToSameDirectory('', 'C:\\Antigravity\\resources', 'win32')).toBe(false);
    expect(pathsReferToSameDirectory('   ', '   ', 'win32')).toBe(false);
  });

  it('preserves case-sensitive path comparison on POSIX platforms', () => {
    expect(pathsReferToSameDirectory('/opt/antigravity/resources', '/opt/Antigravity/resources', 'linux')).toBe(false);
    expect(pathsReferToSameDirectory('/opt/antigravity/resources', '/opt/Antigravity/resources', 'darwin')).toBe(false);
    expect(pathsReferToSameDirectory('/opt/antigravity/resources/', '/opt/antigravity/resources', 'darwin')).toBe(true);
    expect(pathsReferToSameDirectory('/', '/', 'linux')).toBe(true);
  });

  it('includes Antigravity-arm64.exe alongside Antigravity-x64.exe in default installerProcessNames', () => {
    const source = buildDesktopUpdateHelperSource({
      parentPid: 1234,
      repoRoot: 'D:\\repo',
      binPath: 'D:\\repo\\packages\\cli\\bin.mjs',
      resourcesPath: 'C:\\Users\\Vitech\\AppData\\Local\\Programs\\antigravity\\resources',
      dataDir: 'C:\\Users\\Vitech\\.gemini\\antigravity',
      appExecPath: 'C:\\Users\\Vitech\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe',
      logPath: 'C:\\Users\\Vitech\\.gemini\\antigravity\\custgrav-update.log',
    });

    expect(source).toContain('"Antigravity-x64.exe"');
    expect(source).toContain('"Antigravity-arm64.exe"');
  });
});
