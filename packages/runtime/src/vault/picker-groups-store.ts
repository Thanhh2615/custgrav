/** Durable storage and strict validation for CustGrav primary Model Picker groups (`picker_groups.json`). */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  acquireFileLockAsync,
  acquireFileLockSync,
  releaseFileLock,
  renameWithRetrySync,
  unlinkWithRetrySync,
} from './file-lock';
import { scrubSensitiveLogText } from '../engine/http-helpers';

export const PICKER_GROUP_ICON_IDS = [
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
] as const;

export type PickerGroupIconId = (typeof PICKER_GROUP_ICON_IDS)[number];

export const PICKER_GROUP_COLOR_IDS = ['auto', 'violet', 'sunset', 'ocean', 'rose', 'gold', 'jade'] as const;

export type PickerGroupColorId = (typeof PICKER_GROUP_COLOR_IDS)[number];

export interface PickerModelGroup {
  id: string;
  name: string;
  icon: PickerGroupIconId;
  color?: Exclude<PickerGroupColorId, 'auto'>;
  members: string[];
}

export interface PickerGroupsConfig {
  schemaVersion: 1;
  groups: PickerModelGroup[];
}

export type PickerGroupsConfigSource = 'default' | 'file' | 'corrupt-fallback';

export interface PickerGroupsValidationResult {
  valid: boolean;
  value?: PickerGroupsConfig;
  error?: string;
}

const VALID_ICON_SET = new Set<string>(PICKER_GROUP_ICON_IDS);
const VALID_COLOR_SET = new Set<string>(PICKER_GROUP_COLOR_IDS);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_ROOT_KEYS = new Set(['schemaVersion', 'groups']);
const ALLOWED_GROUP_KEYS = new Set(['id', 'name', 'icon', 'color', 'members']);
const GROUP_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const REVISION_PATTERN = /^[0-9a-f]{64}$/;
const MAX_GROUPS = 40;
const MAX_MEMBERS_PER_GROUP = 100;
const MAX_GROUP_NAME_CHARS = 60;
const MAX_MEMBER_KEY_CHARS = 240;
const MAX_PICKER_GROUPS_BYTES = 256 * 1024;
const GROUPS_CHANGED_MESSAGE = 'Model Groups configuration changed. Reload and try again.';
const GROUPS_CORRUPT_MESSAGE =
  'Model Groups configuration file is invalid and using fallback defaults. Save without revision guard or repair the file.';

interface PickerGroupsFingerprint {
  mtimeMs: number;
  ctimeMs: number;
  size: number;
  ino: number;
}

interface PickerGroupsCacheEntry {
  fingerprint: PickerGroupsFingerprint;
  config: PickerGroupsConfig;
  source: 'file' | 'corrupt-fallback';
}

const groupsConfigCache = new Map<string, PickerGroupsCacheEntry>();
const groupsConfigWriteQueues = new Map<string, Promise<void>>();

function statusError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

function isPlainObjectWithoutForbiddenKeys(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) return false;
  }
  return true;
}

function canonicalMemberDedupKey(member: string): string {
  if (member.startsWith('native:')) {
    return `native:${member.slice('native:'.length).trim().toLowerCase()}`;
  }
  return member;
}

function clonePickerGroupsConfig(config: PickerGroupsConfig): PickerGroupsConfig {
  return {
    schemaVersion: 1,
    groups: config.groups.map((group) => ({
      id: group.id,
      name: group.name,
      icon: group.icon,
      ...(group.color ? { color: group.color } : {}),
      members: [...group.members],
    })),
  };
}

export function getDefaultPickerGroupsConfig(): PickerGroupsConfig {
  return { schemaVersion: 1, groups: [] };
}

export function validatePickerGroupsConfig(input: unknown): PickerGroupsValidationResult {
  if (!isPlainObjectWithoutForbiddenKeys(input)) {
    return { valid: false, error: 'Model Groups configuration must be a plain object.' };
  }
  for (const key of Object.keys(input)) {
    if (!ALLOWED_ROOT_KEYS.has(key)) {
      return { valid: false, error: `Unknown property in Model Groups configuration: ${key}` };
    }
  }
  if (input.schemaVersion !== 1) {
    return { valid: false, error: 'Model Groups schemaVersion must be 1.' };
  }
  if (!Array.isArray(input.groups)) {
    return { valid: false, error: 'Model Groups "groups" must be an array.' };
  }
  if (input.groups.length > MAX_GROUPS) {
    return { valid: false, error: `At most ${MAX_GROUPS} model groups are supported.` };
  }

  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const seenMembers = new Set<string>();
  const normalizedGroups: PickerModelGroup[] = [];

  for (let i = 0; i < input.groups.length; i++) {
    const rawGroup = input.groups[i];
    if (!isPlainObjectWithoutForbiddenKeys(rawGroup)) {
      return { valid: false, error: `Group #${i + 1} must be a plain object.` };
    }
    for (const key of Object.keys(rawGroup)) {
      if (!ALLOWED_GROUP_KEYS.has(key)) {
        return { valid: false, error: `Unknown property in group #${i + 1}: ${key}` };
      }
    }
    if (typeof rawGroup.id !== 'string' || !GROUP_ID_PATTERN.test(rawGroup.id.trim())) {
      return { valid: false, error: `Group #${i + 1} has an invalid id.` };
    }
    const id = rawGroup.id.trim();
    const idKey = id.toLowerCase();
    if (seenIds.has(idKey)) {
      return { valid: false, error: `Duplicate group id: ${id}` };
    }
    seenIds.add(idKey);

    if (typeof rawGroup.name !== 'string') {
      return { valid: false, error: `Group "${id}" name must be a string.` };
    }
    const name = rawGroup.name.replace(/\s+/g, ' ').trim();
    if (!name || name.length > MAX_GROUP_NAME_CHARS || CONTROL_CHAR_PATTERN.test(name)) {
      return {
        valid: false,
        error: `Group name must be 1-${MAX_GROUP_NAME_CHARS} printable characters.`,
      };
    }
    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey)) {
      return { valid: false, error: `Duplicate group name: "${name}"` };
    }
    seenNames.add(nameKey);

    const iconRaw = rawGroup.icon === undefined ? 'layers' : rawGroup.icon;
    if (typeof iconRaw !== 'string' || !VALID_ICON_SET.has(iconRaw)) {
      return { valid: false, error: `Group "${name}" has an unsupported icon.` };
    }
    const icon = iconRaw as PickerGroupIconId;

    const colorRaw = rawGroup.color === undefined ? 'auto' : rawGroup.color;
    if (typeof colorRaw !== 'string' || !VALID_COLOR_SET.has(colorRaw)) {
      return { valid: false, error: `Group "${name}" has an unsupported color palette.` };
    }
    const color = colorRaw === 'auto' ? undefined : (colorRaw as Exclude<PickerGroupColorId, 'auto'>);

    if (!Array.isArray(rawGroup.members)) {
      return { valid: false, error: `Group "${name}" members must be an array.` };
    }
    if (rawGroup.members.length > MAX_MEMBERS_PER_GROUP) {
      return {
        valid: false,
        error: `Group "${name}" cannot exceed ${MAX_MEMBERS_PER_GROUP} models.`,
      };
    }

    const members: string[] = [];
    for (const rawMember of rawGroup.members) {
      if (typeof rawMember !== 'string') {
        return { valid: false, error: `Group "${name}" contains a non-string member.` };
      }
      if (rawMember.length > MAX_MEMBER_KEY_CHARS || CONTROL_CHAR_PATTERN.test(rawMember)) {
        return { valid: false, error: `Group "${name}" contains an invalid member identifier.` };
      }
      let normalizedMember: string;
      if (rawMember.startsWith('custom:')) {
        const body = rawMember.slice('custom:'.length).trim();
        if (!body) {
          return { valid: false, error: `Group "${name}" contains an empty custom model member.` };
        }
        normalizedMember = `custom:${body}`;
      } else if (rawMember.startsWith('native:')) {
        const body = rawMember.slice('native:'.length).replace(/\s+/g, ' ').trim();
        if (!body) {
          return { valid: false, error: `Group "${name}" contains an empty native model member.` };
        }
        normalizedMember = `native:${body}`;
      } else {
        return {
          valid: false,
          error: `Group "${name}" member "${rawMember}" must start with "custom:" or "native:".`,
        };
      }
      const dedupKey = canonicalMemberDedupKey(normalizedMember);
      if (seenMembers.has(dedupKey)) {
        return {
          valid: false,
          error: `Model "${normalizedMember}" cannot belong to more than one group.`,
        };
      }
      seenMembers.add(dedupKey);
      members.push(normalizedMember);
    }

    normalizedGroups.push({
      id,
      name,
      icon,
      ...(color ? { color } : {}),
      members,
    });
  }

  return { valid: true, value: { schemaVersion: 1, groups: normalizedGroups } };
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalValue(item));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const child = (value as Record<string, unknown>)[key];
      if (child !== undefined) out[key] = canonicalValue(child);
    }
    return out;
  }
  return value;
}

export function computePickerGroupsRevision(source: PickerGroupsConfigSource, config: PickerGroupsConfig): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalValue([source, config])), 'utf8')
    .digest('hex');
}

export function pickerGroupsConfigPath(dataDirectory: string): string {
  return path.join(path.resolve(dataDirectory), 'picker_groups.json');
}

function safeLstatGroupsConfig(filename: string): { stat: fs.Stats; fingerprint: PickerGroupsFingerprint } | undefined {
  try {
    const stat = fs.lstatSync(filename);
    return {
      stat,
      fingerprint: { mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, size: stat.size, ino: stat.ino },
    };
  } catch {
    return undefined;
  }
}

function sameFingerprint(a: PickerGroupsFingerprint, b: PickerGroupsFingerprint): boolean {
  return a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.size === b.size && a.ino === b.ino;
}

function assertNotSymlink(filename: string): void {
  try {
    if (fs.lstatSync(filename).isSymbolicLink()) {
      throw new Error('Refusing symlinked picker_groups.json path.');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
    throw error;
  }
}

function writePickerGroupsAtomic(filename: string, data: PickerGroupsConfig): void {
  const serialized = JSON.stringify(data, null, 2) + '\n';
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PICKER_GROUPS_BYTES) {
    throw statusError(400, 'Picker groups configuration exceeds maximum size (256 KiB).');
  }
  const dir = path.dirname(filename);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertNotSymlink(filename);
  const tmp = path.join(dir, `.picker_groups.${process.pid}.${randomUUID()}.tmp`);
  let fd: number | undefined;
  try {
    fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    fs.writeFileSync(fd, serialized, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    renameWithRetrySync(tmp, filename);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore close error */
      }
    }
    try {
      unlinkWithRetrySync(tmp);
    } catch {
      /* ignore cleanup error */
    }
    throw error;
  }
}

export function loadPickerGroupsConfigState(
  dataDirectory: string,
  options?: { onWarn?: (message: string) => void },
): { config: PickerGroupsConfig; source: PickerGroupsConfigSource } {
  const filename = pickerGroupsConfigPath(dataDirectory);
  const before = safeLstatGroupsConfig(filename);
  if (!before) {
    groupsConfigCache.delete(filename);
    return { config: getDefaultPickerGroupsConfig(), source: 'default' };
  }
  if (before.stat.isSymbolicLink() || !before.stat.isFile() || before.stat.size > MAX_PICKER_GROUPS_BYTES) {
    groupsConfigCache.delete(filename);
    const reason = before.stat.isSymbolicLink()
      ? 'symlink refused'
      : !before.stat.isFile()
        ? 'not a regular file'
        : 'file exceeds size limit';
    const warnFn = options?.onWarn ?? ((msg: string) => console.warn(msg));
    warnFn(scrubSensitiveLogText(`[Vault] Invalid picker_groups.json; falling back to defaults (${reason})`));
    return { config: getDefaultPickerGroupsConfig(), source: 'corrupt-fallback' };
  }

  const cached = groupsConfigCache.get(filename);
  if (cached && sameFingerprint(cached.fingerprint, before.fingerprint)) {
    return { config: clonePickerGroupsConfig(cached.config), source: cached.source };
  }

  let parsedConfig: PickerGroupsConfig | undefined;
  let warnReason: string | undefined;
  try {
    const rawText = fs.readFileSync(filename, 'utf8');
    const parsedJson: unknown = JSON.parse(rawText);
    const validated = validatePickerGroupsConfig(parsedJson);
    if (validated.valid && validated.value) {
      parsedConfig = validated.value;
    } else {
      warnReason = validated.error || 'schema validation failed';
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      groupsConfigCache.delete(filename);
      return { config: getDefaultPickerGroupsConfig(), source: 'default' };
    }
    warnReason = error instanceof Error ? error.message : String(error);
  }

  const after = safeLstatGroupsConfig(filename);
  if (parsedConfig) {
    if (after && !after.stat.isSymbolicLink() && sameFingerprint(before.fingerprint, after.fingerprint)) {
      groupsConfigCache.set(filename, { fingerprint: after.fingerprint, config: parsedConfig, source: 'file' });
    } else {
      groupsConfigCache.delete(filename);
    }
    return { config: clonePickerGroupsConfig(parsedConfig), source: 'file' };
  }

  const warnFn = options?.onWarn ?? ((msg: string) => console.warn(msg));
  warnFn(
    scrubSensitiveLogText(`[Vault] Invalid picker_groups.json; falling back to defaults (${warnReason || 'invalid'})`),
  );
  const fallback = getDefaultPickerGroupsConfig();
  if (after && !after.stat.isSymbolicLink() && sameFingerprint(before.fingerprint, after.fingerprint)) {
    groupsConfigCache.set(filename, { fingerprint: after.fingerprint, config: fallback, source: 'corrupt-fallback' });
  } else {
    groupsConfigCache.delete(filename);
  }
  return { config: clonePickerGroupsConfig(fallback), source: 'corrupt-fallback' };
}

function runSerializedGroupsWrite<T>(filename: string, task: () => Promise<T> | T): Promise<T> {
  const previous = groupsConfigWriteQueues.get(filename) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(() => task());
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  groupsConfigWriteQueues.set(filename, tail);
  void tail.finally(() => {
    if (groupsConfigWriteQueues.get(filename) === tail) groupsConfigWriteQueues.delete(filename);
  });
  return run;
}

function withGroupsLockSync<T>(filename: string, operation: () => T): T {
  const lockPath = `${filename}.lock`;
  const token = randomUUID();
  let acquired = false;
  try {
    acquireFileLockSync(lockPath, token, { label: 'picker groups config' });
    acquired = true;
    return operation();
  } finally {
    if (acquired) releaseFileLock(lockPath, token);
  }
}

async function withGroupsLockAsync<T>(filename: string, operation: () => Promise<T> | T): Promise<T> {
  return runSerializedGroupsWrite(filename, async () => {
    const lockPath = `${filename}.lock`;
    const token = randomUUID();
    let acquired = false;
    try {
      await acquireFileLockAsync(lockPath, token, { label: 'picker groups config' });
      acquired = true;
      return await operation();
    } finally {
      if (acquired) releaseFileLock(lockPath, token);
    }
  });
}

function applySaveGroupsConfig(filename: string, validated: PickerGroupsConfig): PickerGroupsConfig {
  writePickerGroupsAtomic(filename, validated);
  const after = safeLstatGroupsConfig(filename);
  if (after && !after.stat.isSymbolicLink()) {
    groupsConfigCache.set(filename, { fingerprint: after.fingerprint, config: validated, source: 'file' });
  } else {
    groupsConfigCache.delete(filename);
  }
  return clonePickerGroupsConfig(validated);
}

function normalizeExpectedRevision(value: unknown): string {
  const revision = typeof value === 'string' ? value.toLowerCase() : '';
  if (!REVISION_PATTERN.test(revision)) {
    throw statusError(400, 'expectedRevision must be a 64-character hex digest');
  }
  return revision;
}

export async function savePickerGroupsConfigAsync(
  dataDirectory: string,
  input: unknown,
  options?: { expectedRevision?: unknown },
): Promise<PickerGroupsConfig> {
  const expectedRevision =
    options?.expectedRevision === undefined ? undefined : normalizeExpectedRevision(options.expectedRevision);
  const validated = validatePickerGroupsConfig(input);
  if (!validated.valid || !validated.value) {
    throw statusError(400, validated.error || 'Invalid Model Groups configuration');
  }
  const filename = pickerGroupsConfigPath(dataDirectory);
  return withGroupsLockAsync(filename, () => {
    assertNotSymlink(filename);
    if (expectedRevision !== undefined) {
      const { config, source } = loadPickerGroupsConfigState(dataDirectory, { onWarn: () => undefined });
      if (source === 'corrupt-fallback') throw statusError(409, GROUPS_CORRUPT_MESSAGE);
      if (computePickerGroupsRevision(source, config) !== expectedRevision) {
        throw statusError(409, GROUPS_CHANGED_MESSAGE);
      }
    }
    return applySaveGroupsConfig(filename, validated.value!);
  });
}

/** Update `custom:<oldName>` references in `picker_groups.json` when a custom model is renamed. */
export function syncPickerGroupsOnModelRename(dataDirectory: string, oldName: string, newName: string): boolean {
  if (!oldName || !newName || oldName === newName) return false;
  const filename = pickerGroupsConfigPath(dataDirectory);
  if (!safeLstatGroupsConfig(filename)) return false;
  return withGroupsLockSync(filename, () => {
    const state = loadPickerGroupsConfigState(dataDirectory, { onWarn: () => undefined });
    if (state.source !== 'file') return false;
    const oldKey = `custom:${oldName}`;
    const newKey = `custom:${newName}`;
    let changed = false;
    const alreadyHasNew = state.config.groups.some((group) => group.members.includes(newKey));
    const nextGroups = state.config.groups.map((group) => {
      if (!group.members.includes(oldKey)) return group;
      changed = true;
      const nextMembers = alreadyHasNew
        ? group.members.filter((member) => member !== oldKey)
        : group.members.map((member) => (member === oldKey ? newKey : member));
      return { ...group, members: nextMembers };
    });
    if (!changed) return false;
    applySaveGroupsConfig(filename, { schemaVersion: 1, groups: nextGroups });
    return true;
  });
}

/** Remove `custom:<name>` references from `picker_groups.json` when a custom model is deleted. */
export function syncPickerGroupsOnModelDelete(dataDirectory: string, name: string): boolean {
  if (!name) return false;
  const filename = pickerGroupsConfigPath(dataDirectory);
  if (!safeLstatGroupsConfig(filename)) return false;
  return withGroupsLockSync(filename, () => {
    const state = loadPickerGroupsConfigState(dataDirectory, { onWarn: () => undefined });
    if (state.source !== 'file') return false;
    const targetKey = `custom:${name}`;
    let changed = false;
    const nextGroups = state.config.groups.map((group) => {
      if (!group.members.includes(targetKey)) return group;
      changed = true;
      return { ...group, members: group.members.filter((member) => member !== targetKey) };
    });
    if (!changed) return false;
    applySaveGroupsConfig(filename, { schemaVersion: 1, groups: nextGroups });
    return true;
  });
}
