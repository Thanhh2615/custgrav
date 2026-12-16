import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ModelStore } from '../src/vault/model-store';
import { createModelManager } from '../src/catalog/model-management';
import { createModelActions } from '../src/catalog/model-actions';
import {
  PICKER_GROUP_ICON_IDS,
  computePickerGroupsRevision,
  getDefaultPickerGroupsConfig,
  loadPickerGroupsConfigState,
  savePickerGroupsConfigAsync,
  validatePickerGroupsConfig,
  type PickerGroupsConfig,
} from '../src/vault/picker-groups-store';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'custgrav-picker-groups-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const dummyCodec = {
  encryptString: (v: string) => `enc:${v}`,
  decryptString: (v: string) => v.replace(/^enc:/, ''),
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('picker-groups-store persistence and validation', () => {
  it('returns default empty state without creating picker_groups.json', () => {
    const dir = makeTempDir();
    const state = loadPickerGroupsConfigState(dir);
    expect(state).toEqual({
      config: { schemaVersion: 1, groups: [] },
      source: 'default',
    });
    expect(fs.existsSync(path.join(dir, 'picker_groups.json'))).toBe(false);
    expect(getDefaultPickerGroupsConfig()).toEqual({ schemaVersion: 1, groups: [] });
    expect(PICKER_GROUP_ICON_IDS).toEqual([
      'layers',
      'folder',
      'hub',
      'orbit',
      'code',
      'bolt',
      'brain',
      'terminal',
      'grid',
      'star',
      'portal',
      'flux',
    ]);
  });

  it('saves valid groups atomically, enforces expectedRevision 409, and round-trips mixed built-in + custom members', async () => {
    const dir = makeTempDir();
    const initial = loadPickerGroupsConfigState(dir);
    const rev0 = computePickerGroupsRevision(initial.source, initial.config);

    const payload: PickerGroupsConfig = {
      schemaVersion: 1,
      groups: [
        {
          id: 'grp-coding',
          name: 'Coding',
          icon: 'code',
          members: ['native:Claude Opus 5.5', 'custom:models/gpt-5-codex'],
        },
        {
          id: 'grp-fast',
          name: 'Fast Models',
          icon: 'bolt',
          members: ['native:Gemini 4 Hydrogen'],
        },
      ],
    };

    const saved = await savePickerGroupsConfigAsync(dir, payload, { expectedRevision: rev0 });
    expect(saved).toEqual(payload);
    const loaded = loadPickerGroupsConfigState(dir);
    expect(loaded.source).toBe('file');
    expect(loaded.config).toEqual(payload);

    const rev1 = computePickerGroupsRevision(loaded.source, loaded.config);
    expect(rev1).not.toBe(rev0);

    // Stale revision must fail with status 409
    await expect(
      savePickerGroupsConfigAsync(
        dir,
        { schemaVersion: 1, groups: [] },
        { expectedRevision: rev0 },
      ),
    ).rejects.toMatchObject({ status: 409 });

    // Current revision succeeds
    const cleared = await savePickerGroupsConfigAsync(
      dir,
      { schemaVersion: 1, groups: [] },
      { expectedRevision: rev1 },
    );
    expect(cleared).toEqual({ schemaVersion: 1, groups: [] });
  });

  it('rejects duplicate group IDs/names, cross-group duplicate members, invalid icons, malformed prefixes, prototype keys, and limits', () => {
    expect(validatePickerGroupsConfig(null).valid).toBe(false);
    expect(validatePickerGroupsConfig({ schemaVersion: 2, groups: [] }).valid).toBe(false);

    // Duplicate IDs (case-insensitive)
    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [
          { id: 'grp-a', name: 'One', icon: 'layers', members: [] },
          { id: 'GRP-A', name: 'Two', icon: 'folder', members: [] },
        ],
      }).valid,
    ).toBe(false);

    // Duplicate names (case-insensitive after trim)
    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [
          { id: 'grp-1', name: 'Coding', icon: 'layers', members: [] },
          { id: 'grp-2', name: '  coding  ', icon: 'code', members: [] },
        ],
      }).valid,
    ).toBe(false);

    // Cross-group duplicate member (violates 1-model-at-most-1-group invariant)
    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [
          { id: 'grp-1', name: 'Coding', icon: 'code', members: ['custom:models/alpha'] },
          { id: 'grp-2', name: 'Review', icon: 'star', members: ['custom:models/alpha'] },
        ],
      }).valid,
    ).toBe(false);
    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [
          { id: 'grp-1', name: 'Coding', icon: 'code', members: ['native:Claude Opus 5.5'] },
          { id: 'grp-2', name: 'Review', icon: 'star', members: ['native:claude opus 5.5'] },
        ],
      }).valid,
    ).toBe(false);

    // Invalid icon
    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [{ id: 'grp-1', name: 'Coding', icon: 'rocket', members: [] }],
      }).valid,
    ).toBe(false);

    // Malformed member prefix or empty body
    for (const badMember of ['models/alpha', 'custom:', 'native:   ', 'other:foo', 'custom:bad\nname']) {
      expect(
        validatePickerGroupsConfig({
          schemaVersion: 1,
          groups: [{ id: 'grp-1', name: 'Coding', icon: 'layers', members: [badMember] }],
        }).valid,
        badMember,
      ).toBe(false);
    }

    // Prototype pollution key rejected
    const polluted = JSON.parse('{"schemaVersion":1,"groups":[],"__proto__":{"polluted":true}}');
    expect(validatePickerGroupsConfig(polluted).valid).toBe(false);

    // > 40 groups rejected
    const tooManyGroups = Array.from({ length: 41 }, (_, i) => ({
      id: `grp-${i}`,
      name: `Group ${i}`,
      icon: 'layers',
      members: [],
    }));
    expect(validatePickerGroupsConfig({ schemaVersion: 1, groups: tooManyGroups }).valid).toBe(false);

    // > 100 members in a group rejected
    const tooManyMembers = Array.from({ length: 101 }, (_, i) => `custom:models/m-${i}`);
    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [{ id: 'grp-1', name: 'Huge', icon: 'layers', members: tooManyMembers }],
      }).valid,
    ).toBe(false);
  });

  it('fails open on corrupt JSON and refuses symlinked picker_groups.json', async () => {
    const dir = makeTempDir();
    const targetPath = path.join(dir, 'picker_groups.json');
    fs.writeFileSync(targetPath, '{broken json', 'utf8');
    const warnings: string[] = [];
    const corrupt = loadPickerGroupsConfigState(dir, { onWarn: (m) => warnings.push(m) });
    expect(corrupt.source).toBe('corrupt-fallback');
    expect(corrupt.config).toEqual({ schemaVersion: 1, groups: [] });
    expect(warnings.length).toBeGreaterThan(0);

    // Saving with expectedRevision on corrupt-fallback throws 409, while saving without expectedRevision repairs it
    const corruptRev = computePickerGroupsRevision(corrupt.source, corrupt.config);
    await expect(
      savePickerGroupsConfigAsync(dir, { schemaVersion: 1, groups: [] }, { expectedRevision: corruptRev }),
    ).rejects.toMatchObject({ status: 409 });

    await savePickerGroupsConfigAsync(dir, {
      schemaVersion: 1,
      groups: [{ id: 'grp-ok', name: 'Recovered', icon: 'folder', members: [] }],
    });
    expect(loadPickerGroupsConfigState(dir).source).toBe('file');

    // Symlink check when OS permits creating file symlinks
    const symDir = makeTempDir('custgrav-picker-sym-');
    const outside = path.join(symDir, 'outside.json');
    fs.writeFileSync(outside, JSON.stringify({ schemaVersion: 1, groups: [] }), 'utf8');
    const symFile = path.join(symDir, 'picker_groups.json');
    let createdLink = false;
    try {
      fs.symlinkSync(outside, symFile, 'file');
      createdLink = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EACCES') throw error;
    }
    if (createdLink) {
      expect(loadPickerGroupsConfigState(symDir, { onWarn: () => undefined }).source).toBe('corrupt-fallback');
      await expect(savePickerGroupsConfigAsync(symDir, { schemaVersion: 1, groups: [] })).rejects.toThrow(/symlink/i);
    }
  });

  it('synchronizes custom model rename and delete inside picker_groups.json and exposes storage RPC channels', async () => {
    const dir = makeTempDir();
    const store = new ModelStore(path.join(dir, 'custom_models.json'), dummyCodec);
    store.save({
      name: 'models/alpha',
      displayName: 'Alpha',
      provider: 'openai',
      apiKey: 'sk-test-alpha',
      apiUrl: 'https://api.openai.com/v1/chat/completions',
      externalModelName: 'gpt-5',
    });

    const manager = createModelManager(dir, dummyCodec, async () => undefined);
    const actions = createModelActions(manager);
    const initialRpc = (await actions['storage:get-picker-groups']()) as {
      success: boolean;
      config: PickerGroupsConfig;
      configSource: string;
      revision: string;
    };
    expect(initialRpc.success).toBe(true);
    expect(initialRpc.configSource).toBe('default');

    const savedRpc = (await actions['storage:save-picker-groups'](
      {
        schemaVersion: 1,
        groups: [
          {
            id: 'grp-work',
            name: 'Work',
            icon: 'terminal',
            color: 'sunset',
            members: ['custom:models/alpha', 'native:Gemini 4 Neon'],
          },
        ],
      },
      initialRpc.revision,
    )) as { success: boolean; config: PickerGroupsConfig; configSource: string; revision: string };
    expect(savedRpc.success).toBe(true);
    expect(savedRpc.configSource).toBe('file');

    // Renaming models/alpha -> models/beta updates custom:models/alpha -> custom:models/beta
    store.save({
      name: 'models/beta',
      originalName: 'models/alpha',
      displayName: 'Beta',
      provider: 'openai',
      apiKey: '********',
      apiUrl: 'https://api.openai.com/v1/chat/completions',
      externalModelName: 'gpt-5',
    });
    const afterRename = loadPickerGroupsConfigState(dir).config.groups[0];
    expect(afterRename.members).toEqual(['custom:models/beta', 'native:Gemini 4 Neon']);
    expect(afterRename.color).toBe('sunset');

    // Deleting models/beta removes custom:models/beta while keeping group, color, and native member intact
    store.delete('models/beta');
    const afterDelete = loadPickerGroupsConfigState(dir).config.groups[0];
    expect(afterDelete.members).toEqual(['native:Gemini 4 Neon']);
    expect(afterDelete.color).toBe('sunset');
  });

  it('rejects saving a schema-valid config whose serialized UTF-8 size exceeds 256 KiB', async () => {
    const dir = makeTempDir();
    // 20 groups × 100 members × ~160 chars = ~330 KiB > 256 KiB cap
    const groups = Array.from({ length: 20 }, (_, gIdx) => ({
      id: `grp-${gIdx}`,
      name: `Group ${gIdx}`,
      icon: 'layers' as const,
      members: Array.from({ length: 100 }, (_, mIdx) => `custom:models/g${gIdx}-m${mIdx}-${'x'.repeat(140)}`),
    }));
    await expect(savePickerGroupsConfigAsync(dir, { schemaVersion: 1, groups })).rejects.toThrow(/256|size|exceed/i);
    expect(fs.existsSync(path.join(dir, 'picker_groups.json'))).toBe(false);
  });

  it('supports all 12 bespoke icon IDs and optional per-group gradient color palette (omitting auto, rejecting invalid)', async () => {
    const dir = makeTempDir();
    const saved = await savePickerGroupsConfigAsync(dir, {
      schemaVersion: 1,
      groups: [
        { id: 'g-hub', name: 'Hub', icon: 'hub', color: 'ocean', members: [] },
        { id: 'g-orbit', name: 'Orbit', icon: 'orbit', color: 'violet', members: [] },
        { id: 'g-portal', name: 'Portal', icon: 'portal', color: 'sunset', members: [] },
        { id: 'g-flux', name: 'Flux', icon: 'flux', color: 'auto', members: [] },
        { id: 'g-legacy', name: 'Legacy Star', icon: 'star', members: [] },
      ],
    });
    expect(saved.groups.map((g) => ({ id: g.id, icon: g.icon, color: g.color }))).toEqual([
      { id: 'g-hub', icon: 'hub', color: 'ocean' },
      { id: 'g-orbit', icon: 'orbit', color: 'violet' },
      { id: 'g-portal', icon: 'portal', color: 'sunset' },
      { id: 'g-flux', icon: 'flux', color: undefined },
      { id: 'g-legacy', icon: 'star', color: undefined },
    ]);
    expect('color' in saved.groups[3]).toBe(false);
    expect('color' in saved.groups[4]).toBe(false);

    const reloaded = loadPickerGroupsConfigState(dir);
    expect(reloaded.config.groups[0].color).toBe('ocean');
    expect(reloaded.config.groups[3].icon).toBe('flux');

    expect(
      validatePickerGroupsConfig({
        schemaVersion: 1,
        groups: [{ id: 'bad-color', name: 'Bad', icon: 'layers', color: 'rainbow', members: [] }],
      }).valid,
    ).toBe(false);
  });
});
