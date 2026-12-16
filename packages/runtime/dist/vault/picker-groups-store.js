"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.PICKER_GROUP_COLOR_IDS = exports.PICKER_GROUP_ICON_IDS = void 0;
exports.getDefaultPickerGroupsConfig = getDefaultPickerGroupsConfig;
exports.validatePickerGroupsConfig = validatePickerGroupsConfig;
exports.computePickerGroupsRevision = computePickerGroupsRevision;
exports.pickerGroupsConfigPath = pickerGroupsConfigPath;
exports.loadPickerGroupsConfigState = loadPickerGroupsConfigState;
exports.savePickerGroupsConfigAsync = savePickerGroupsConfigAsync;
exports.syncPickerGroupsOnModelRename = syncPickerGroupsOnModelRename;
exports.syncPickerGroupsOnModelDelete = syncPickerGroupsOnModelDelete;
/** Durable storage and strict validation for CustGrav primary Model Picker groups (`picker_groups.json`). */
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const node_crypto_1 = require("node:crypto");
const file_lock_1 = require("./file-lock");
const http_helpers_1 = require("../engine/http-helpers");
exports.PICKER_GROUP_ICON_IDS = [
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
];
exports.PICKER_GROUP_COLOR_IDS = ['auto', 'violet', 'sunset', 'ocean', 'rose', 'gold', 'jade'];
const VALID_ICON_SET = new Set(exports.PICKER_GROUP_ICON_IDS);
const VALID_COLOR_SET = new Set(exports.PICKER_GROUP_COLOR_IDS);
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
const GROUPS_CORRUPT_MESSAGE = 'Model Groups configuration file is invalid and using fallback defaults. Save without revision guard or repair the file.';
const groupsConfigCache = new Map();
const groupsConfigWriteQueues = new Map();
function statusError(status, message) {
    return Object.assign(new Error(message), { status });
}
function isPlainObjectWithoutForbiddenKeys(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null)
        return false;
    for (const key of Object.getOwnPropertyNames(value)) {
        if (FORBIDDEN_KEYS.has(key))
            return false;
    }
    return true;
}
function canonicalMemberDedupKey(member) {
    if (member.startsWith('native:')) {
        return `native:${member.slice('native:'.length).trim().toLowerCase()}`;
    }
    return member;
}
function clonePickerGroupsConfig(config) {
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
function getDefaultPickerGroupsConfig() {
    return { schemaVersion: 1, groups: [] };
}
function validatePickerGroupsConfig(input) {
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
    const seenIds = new Set();
    const seenNames = new Set();
    const seenMembers = new Set();
    const normalizedGroups = [];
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
        const icon = iconRaw;
        const colorRaw = rawGroup.color === undefined ? 'auto' : rawGroup.color;
        if (typeof colorRaw !== 'string' || !VALID_COLOR_SET.has(colorRaw)) {
            return { valid: false, error: `Group "${name}" has an unsupported color palette.` };
        }
        const color = colorRaw === 'auto' ? undefined : colorRaw;
        if (!Array.isArray(rawGroup.members)) {
            return { valid: false, error: `Group "${name}" members must be an array.` };
        }
        if (rawGroup.members.length > MAX_MEMBERS_PER_GROUP) {
            return {
                valid: false,
                error: `Group "${name}" cannot exceed ${MAX_MEMBERS_PER_GROUP} models.`,
            };
        }
        const members = [];
        for (const rawMember of rawGroup.members) {
            if (typeof rawMember !== 'string') {
                return { valid: false, error: `Group "${name}" contains a non-string member.` };
            }
            if (rawMember.length > MAX_MEMBER_KEY_CHARS || CONTROL_CHAR_PATTERN.test(rawMember)) {
                return { valid: false, error: `Group "${name}" contains an invalid member identifier.` };
            }
            let normalizedMember;
            if (rawMember.startsWith('custom:')) {
                const body = rawMember.slice('custom:'.length).trim();
                if (!body) {
                    return { valid: false, error: `Group "${name}" contains an empty custom model member.` };
                }
                normalizedMember = `custom:${body}`;
            }
            else if (rawMember.startsWith('native:')) {
                const body = rawMember.slice('native:'.length).replace(/\s+/g, ' ').trim();
                if (!body) {
                    return { valid: false, error: `Group "${name}" contains an empty native model member.` };
                }
                normalizedMember = `native:${body}`;
            }
            else {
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
function canonicalValue(value) {
    if (Array.isArray(value))
        return value.map((item) => canonicalValue(item));
    if (value && typeof value === 'object') {
        const out = {};
        for (const key of Object.keys(value).sort()) {
            const child = value[key];
            if (child !== undefined)
                out[key] = canonicalValue(child);
        }
        return out;
    }
    return value;
}
function computePickerGroupsRevision(source, config) {
    return (0, node_crypto_1.createHash)('sha256')
        .update(JSON.stringify(canonicalValue([source, config])), 'utf8')
        .digest('hex');
}
function pickerGroupsConfigPath(dataDirectory) {
    return path.join(path.resolve(dataDirectory), 'picker_groups.json');
}
function safeLstatGroupsConfig(filename) {
    try {
        const stat = fs.lstatSync(filename);
        return {
            stat,
            fingerprint: { mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, size: stat.size, ino: stat.ino },
        };
    }
    catch {
        return undefined;
    }
}
function sameFingerprint(a, b) {
    return a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.size === b.size && a.ino === b.ino;
}
function assertNotSymlink(filename) {
    try {
        if (fs.lstatSync(filename).isSymbolicLink()) {
            throw new Error('Refusing symlinked picker_groups.json path.');
        }
    }
    catch (error) {
        if (error?.code === 'ENOENT')
            return;
        throw error;
    }
}
function writePickerGroupsAtomic(filename, data) {
    const serialized = JSON.stringify(data, null, 2) + '\n';
    if (Buffer.byteLength(serialized, 'utf8') > MAX_PICKER_GROUPS_BYTES) {
        throw statusError(400, 'Picker groups configuration exceeds maximum size (256 KiB).');
    }
    const dir = path.dirname(filename);
    if (!fs.existsSync(dir))
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    assertNotSymlink(filename);
    const tmp = path.join(dir, `.picker_groups.${process.pid}.${(0, node_crypto_1.randomUUID)()}.tmp`);
    let fd;
    try {
        fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
        fs.writeFileSync(fd, serialized, 'utf8');
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        fd = undefined;
        (0, file_lock_1.renameWithRetrySync)(tmp, filename);
    }
    catch (error) {
        if (fd !== undefined) {
            try {
                fs.closeSync(fd);
            }
            catch {
                /* ignore close error */
            }
        }
        try {
            (0, file_lock_1.unlinkWithRetrySync)(tmp);
        }
        catch {
            /* ignore cleanup error */
        }
        throw error;
    }
}
function loadPickerGroupsConfigState(dataDirectory, options) {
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
        const warnFn = options?.onWarn ?? ((msg) => console.warn(msg));
        warnFn((0, http_helpers_1.scrubSensitiveLogText)(`[Vault] Invalid picker_groups.json; falling back to defaults (${reason})`));
        return { config: getDefaultPickerGroupsConfig(), source: 'corrupt-fallback' };
    }
    const cached = groupsConfigCache.get(filename);
    if (cached && sameFingerprint(cached.fingerprint, before.fingerprint)) {
        return { config: clonePickerGroupsConfig(cached.config), source: cached.source };
    }
    let parsedConfig;
    let warnReason;
    try {
        const rawText = fs.readFileSync(filename, 'utf8');
        const parsedJson = JSON.parse(rawText);
        const validated = validatePickerGroupsConfig(parsedJson);
        if (validated.valid && validated.value) {
            parsedConfig = validated.value;
        }
        else {
            warnReason = validated.error || 'schema validation failed';
        }
    }
    catch (error) {
        if (error?.code === 'ENOENT') {
            groupsConfigCache.delete(filename);
            return { config: getDefaultPickerGroupsConfig(), source: 'default' };
        }
        warnReason = error instanceof Error ? error.message : String(error);
    }
    const after = safeLstatGroupsConfig(filename);
    if (parsedConfig) {
        if (after && !after.stat.isSymbolicLink() && sameFingerprint(before.fingerprint, after.fingerprint)) {
            groupsConfigCache.set(filename, { fingerprint: after.fingerprint, config: parsedConfig, source: 'file' });
        }
        else {
            groupsConfigCache.delete(filename);
        }
        return { config: clonePickerGroupsConfig(parsedConfig), source: 'file' };
    }
    const warnFn = options?.onWarn ?? ((msg) => console.warn(msg));
    warnFn((0, http_helpers_1.scrubSensitiveLogText)(`[Vault] Invalid picker_groups.json; falling back to defaults (${warnReason || 'invalid'})`));
    const fallback = getDefaultPickerGroupsConfig();
    if (after && !after.stat.isSymbolicLink() && sameFingerprint(before.fingerprint, after.fingerprint)) {
        groupsConfigCache.set(filename, { fingerprint: after.fingerprint, config: fallback, source: 'corrupt-fallback' });
    }
    else {
        groupsConfigCache.delete(filename);
    }
    return { config: clonePickerGroupsConfig(fallback), source: 'corrupt-fallback' };
}
function runSerializedGroupsWrite(filename, task) {
    const previous = groupsConfigWriteQueues.get(filename) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(() => task());
    const tail = run.then(() => undefined, () => undefined);
    groupsConfigWriteQueues.set(filename, tail);
    void tail.finally(() => {
        if (groupsConfigWriteQueues.get(filename) === tail)
            groupsConfigWriteQueues.delete(filename);
    });
    return run;
}
function withGroupsLockSync(filename, operation) {
    const lockPath = `${filename}.lock`;
    const token = (0, node_crypto_1.randomUUID)();
    let acquired = false;
    try {
        (0, file_lock_1.acquireFileLockSync)(lockPath, token, { label: 'picker groups config' });
        acquired = true;
        return operation();
    }
    finally {
        if (acquired)
            (0, file_lock_1.releaseFileLock)(lockPath, token);
    }
}
async function withGroupsLockAsync(filename, operation) {
    return runSerializedGroupsWrite(filename, async () => {
        const lockPath = `${filename}.lock`;
        const token = (0, node_crypto_1.randomUUID)();
        let acquired = false;
        try {
            await (0, file_lock_1.acquireFileLockAsync)(lockPath, token, { label: 'picker groups config' });
            acquired = true;
            return await operation();
        }
        finally {
            if (acquired)
                (0, file_lock_1.releaseFileLock)(lockPath, token);
        }
    });
}
function applySaveGroupsConfig(filename, validated) {
    writePickerGroupsAtomic(filename, validated);
    const after = safeLstatGroupsConfig(filename);
    if (after && !after.stat.isSymbolicLink()) {
        groupsConfigCache.set(filename, { fingerprint: after.fingerprint, config: validated, source: 'file' });
    }
    else {
        groupsConfigCache.delete(filename);
    }
    return clonePickerGroupsConfig(validated);
}
function normalizeExpectedRevision(value) {
    const revision = typeof value === 'string' ? value.toLowerCase() : '';
    if (!REVISION_PATTERN.test(revision)) {
        throw statusError(400, 'expectedRevision must be a 64-character hex digest');
    }
    return revision;
}
async function savePickerGroupsConfigAsync(dataDirectory, input, options) {
    const expectedRevision = options?.expectedRevision === undefined ? undefined : normalizeExpectedRevision(options.expectedRevision);
    const validated = validatePickerGroupsConfig(input);
    if (!validated.valid || !validated.value) {
        throw statusError(400, validated.error || 'Invalid Model Groups configuration');
    }
    const filename = pickerGroupsConfigPath(dataDirectory);
    return withGroupsLockAsync(filename, () => {
        assertNotSymlink(filename);
        if (expectedRevision !== undefined) {
            const { config, source } = loadPickerGroupsConfigState(dataDirectory, { onWarn: () => undefined });
            if (source === 'corrupt-fallback')
                throw statusError(409, GROUPS_CORRUPT_MESSAGE);
            if (computePickerGroupsRevision(source, config) !== expectedRevision) {
                throw statusError(409, GROUPS_CHANGED_MESSAGE);
            }
        }
        return applySaveGroupsConfig(filename, validated.value);
    });
}
/** Update `custom:<oldName>` references in `picker_groups.json` when a custom model is renamed. */
function syncPickerGroupsOnModelRename(dataDirectory, oldName, newName) {
    if (!oldName || !newName || oldName === newName)
        return false;
    const filename = pickerGroupsConfigPath(dataDirectory);
    if (!safeLstatGroupsConfig(filename))
        return false;
    return withGroupsLockSync(filename, () => {
        const state = loadPickerGroupsConfigState(dataDirectory, { onWarn: () => undefined });
        if (state.source !== 'file')
            return false;
        const oldKey = `custom:${oldName}`;
        const newKey = `custom:${newName}`;
        let changed = false;
        const alreadyHasNew = state.config.groups.some((group) => group.members.includes(newKey));
        const nextGroups = state.config.groups.map((group) => {
            if (!group.members.includes(oldKey))
                return group;
            changed = true;
            const nextMembers = alreadyHasNew
                ? group.members.filter((member) => member !== oldKey)
                : group.members.map((member) => (member === oldKey ? newKey : member));
            return { ...group, members: nextMembers };
        });
        if (!changed)
            return false;
        applySaveGroupsConfig(filename, { schemaVersion: 1, groups: nextGroups });
        return true;
    });
}
/** Remove `custom:<name>` references from `picker_groups.json` when a custom model is deleted. */
function syncPickerGroupsOnModelDelete(dataDirectory, name) {
    if (!name)
        return false;
    const filename = pickerGroupsConfigPath(dataDirectory);
    if (!safeLstatGroupsConfig(filename))
        return false;
    return withGroupsLockSync(filename, () => {
        const state = loadPickerGroupsConfigState(dataDirectory, { onWarn: () => undefined });
        if (state.source !== 'file')
            return false;
        const targetKey = `custom:${name}`;
        let changed = false;
        const nextGroups = state.config.groups.map((group) => {
            if (!group.members.includes(targetKey))
                return group;
            changed = true;
            return { ...group, members: group.members.filter((member) => member !== targetKey) };
        });
        if (!changed)
            return false;
        applySaveGroupsConfig(filename, { schemaVersion: 1, groups: nextGroups });
        return true;
    });
}
//# sourceMappingURL=picker-groups-store.js.map