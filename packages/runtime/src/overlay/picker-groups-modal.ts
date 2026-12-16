/**
 * Spacious XL, zero-lag Antigravity-native Model Groups Management Modal & Add/Edit assignment sync.
 * Uses warm-cache frame-0 paint, no-blur scrim, memoized catalog, 2-column member cards,
 * 12 bespoke multi-color icons + 6 gradient color palettes, and O(1) incremental DOM updates.
 */
import {
  PICKER_GROUP_COLOR_IDS,
  PICKER_GROUP_ICON_IDS,
  PROVIDER_DISPLAY_LABELS,
  assertIpcArray,
  formatErrorMessage,
  requireSuccess,
  storageAPI,
  type CustomModelEntry,
  type OpenPickerGroupsOptions,
  type PickerGroupColorId,
  type PickerGroupIconId,
  type PickerGroupsConfig,
  type PickerGroupsPayload,
  type PickerModelGroup,
  type PreloadState,
} from './types';
import {
  attachTooltip,
  button,
  canonicalPickerMemberKey,
  createPickerGroupIconSvg,
  createPickerGroupIconWrap,
  element,
  getPickerGroupSwatchGradient,
  isHostRoleMenuLabel,
  normalizePickerGroupColor,
  normalizePickerGroupIcon,
  openModal,
  readKnownNativeModels,
  readPickerGroupsCache,
  recordKnownNativeModels,
  setStatus,
  writePickerGroupsCache,
} from './theme-and-dom';
import { UiError, type UiText, bindUiAttribute, formatUiMessage, message, setUiElementText } from './i18n';
import { matchesHostLabel } from './host-dom-labels';
import type { UiMessageKey } from './ui-messages';

const MAX_PICKER_GROUPS = 40;
const MAX_GROUP_NAME_LENGTH = 60;

const ICON_LABEL_KEYS: Record<PickerGroupIconId, UiMessageKey> = {
  layers: 'groups.icon.layers',
  folder: 'groups.icon.folder',
  hub: 'groups.icon.hub',
  orbit: 'groups.icon.orbit',
  code: 'groups.icon.code',
  bolt: 'groups.icon.bolt',
  brain: 'groups.icon.brain',
  terminal: 'groups.icon.terminal',
  grid: 'groups.icon.grid',
  star: 'groups.icon.star',
  portal: 'groups.icon.portal',
  flux: 'groups.icon.flux',
};

const COLOR_LABEL_KEYS: Record<PickerGroupColorId, UiMessageKey> = {
  auto: 'groups.color.auto',
  violet: 'groups.color.violet',
  sunset: 'groups.color.sunset',
  ocean: 'groups.color.ocean',
  rose: 'groups.color.rose',
  gold: 'groups.color.gold',
  jade: 'groups.color.jade',
};

const PROVIDER_DEFAULT_ICONS: Record<string, PickerGroupIconId> = {
  openai: 'bolt',
  'openai-responses': 'bolt',
  'openai-codex': 'code',
  anthropic: 'brain',
  google: 'layers',
  'google-cloudcode': 'layers',
  deepseek: 'flux',
  ollama: 'terminal',
  lmstudio: 'terminal',
  llamacpp: 'terminal',
  vllm: 'terminal',
  openrouter: 'portal',
};

function generateGroupId(seed: string, existingIds: Set<string>): string {
  const baseSlug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const root = baseSlug && /^[a-z0-9]/.test(baseSlug) ? baseSlug : 'group';
  let candidate = root;
  let seq = 2;
  while (existingIds.has(candidate.toLowerCase())) {
    const suffix = `-${seq++}`;
    candidate = `${root.slice(0, 64 - suffix.length)}${suffix}`;
  }
  return candidate;
}

function cloneGroupsConfig(config: PickerGroupsConfig): PickerGroupsConfig {
  return {
    schemaVersion: 1,
    groups: config.groups.map((g) => {
      const color = normalizePickerGroupColor(g.color);
      return {
        id: g.id,
        name: g.name,
        icon: normalizePickerGroupIcon(g.icon),
        ...(color !== 'auto' ? { color } : {}),
        members: [...g.members],
      };
    }),
  };
}

function findGroupOwningMember(groups: PickerModelGroup[], memberKey: string): PickerModelGroup | undefined {
  const canonical = canonicalPickerMemberKey(memberKey);
  return groups.find((g) => g.members.some((m) => canonicalPickerMemberKey(m) === canonical));
}

function assignMemberExclusively(groups: PickerModelGroup[], targetGroupId: string, memberKey: string): void {
  const canonical = canonicalPickerMemberKey(memberKey);
  for (const group of groups) {
    const existingIdx = group.members.findIndex((m) => canonicalPickerMemberKey(m) === canonical);
    if (group.id === targetGroupId) {
      if (existingIdx < 0) group.members.push(memberKey);
    } else if (existingIdx >= 0) {
      group.members.splice(existingIdx, 1);
    }
  }
}

function removeMemberFromGroup(group: PickerModelGroup, memberKey: string): void {
  const canonical = canonicalPickerMemberKey(memberKey);
  for (let i = group.members.length - 1; i >= 0; i--) {
    if (canonicalPickerMemberKey(group.members[i]) === canonical) {
      group.members.splice(i, 1);
    }
  }
}

function validateDraftConfig(groups: PickerModelGroup[]): PickerGroupsConfig {
  if (groups.length > MAX_PICKER_GROUPS) {
    throw new UiError(message('groups.saveError'));
  }
  const seenNames = new Set<string>();
  const seenIds = new Set<string>();
  const seenMembers = new Set<string>();
  const normalized: PickerModelGroup[] = [];

  for (const group of groups) {
    const cleanName = group.name.replace(/\s+/g, ' ').trim().slice(0, MAX_GROUP_NAME_LENGTH);
    if (!cleanName) {
      throw new UiError(message('groups.nameRequired'));
    }
    const nameKey = cleanName.toLowerCase();
    if (seenNames.has(nameKey)) {
      throw new UiError(message('groups.duplicateName', { name: cleanName }));
    }
    seenNames.add(nameKey);

    let id = group.id.trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) || seenIds.has(id.toLowerCase())) {
      id = generateGroupId(cleanName, seenIds);
    }
    seenIds.add(id.toLowerCase());

    const uniqueMembers: string[] = [];
    for (const rawKey of group.members) {
      const key = rawKey.trim();
      if (!key || (!key.startsWith('custom:') && !key.startsWith('native:'))) continue;
      const canonical = canonicalPickerMemberKey(key);
      if (seenMembers.has(canonical)) continue;
      seenMembers.add(canonical);
      uniqueMembers.push(key);
    }

    const color = normalizePickerGroupColor(group.color);
    normalized.push({
      id,
      name: cleanName,
      icon: normalizePickerGroupIcon(group.icon),
      ...(color !== 'auto' ? { color } : {}),
      members: uniqueMembers,
    });
  }

  return { schemaVersion: 1, groups: normalized };
}

export async function refreshPickerGroupsFromServer(state: PreloadState): Promise<void> {
  try {
    const payload = await storageAPI.getPickerGroups();
    if (!payload || payload.success === false || !payload.config || !Array.isArray(payload.config.groups)) return;
    state.pickerGroupsConfig = {
      success: true,
      config: payload.config,
      configSource: payload.configSource || 'default',
      revision: payload.revision,
    };
    writePickerGroupsCache(payload.config);
    state.onSyncPickerGroups(payload.config);
  } catch {
    /* ignore non-critical refresh failures */
  }
}

export async function syncModelGroupAssignment(
  state: PreloadState,
  modelName: string,
  targetGroupId: string,
): Promise<void> {
  const cleanModelName = modelName.trim();
  if (!cleanModelName) return;
  const canonicalName = cleanModelName.startsWith('models/') ? cleanModelName : `models/${cleanModelName}`;
  const memberKey = `custom:${canonicalName}`;
  const currentPayload = requireSuccess(await storageAPI.getPickerGroups(), message('groups.loadError'));
  const baseConfig =
    currentPayload && currentPayload.config && Array.isArray(currentPayload.config.groups)
      ? cloneGroupsConfig(currentPayload.config)
      : { schemaVersion: 1 as const, groups: [] };

  const currentOwner = findGroupOwningMember(baseConfig.groups, memberKey);
  const desiredId = targetGroupId.trim();
  if ((currentOwner?.id || '') === desiredId) return;
  if (desiredId && !baseConfig.groups.some((g) => g.id === desiredId)) return;

  if (desiredId) {
    assignMemberExclusively(baseConfig.groups, desiredId, memberKey);
  } else if (currentOwner) {
    removeMemberFromGroup(currentOwner, memberKey);
  }

  const expectedRevision = currentPayload.configSource === 'corrupt-fallback' ? undefined : currentPayload.revision;
  const saved = requireSuccess(
    await storageAPI.savePickerGroups(baseConfig, expectedRevision),
    message('groups.saveError'),
  );
  const nextPayload: PickerGroupsPayload = {
    success: true,
    config: saved.config,
    configSource: saved.configSource || 'file',
    revision: saved.revision,
  };
  state.pickerGroupsConfig = nextPayload;
  writePickerGroupsCache(saved.config);
  state.onSyncPickerGroups(saved.config);
}

interface MemberOption {
  key: string;
  canonicalKey: string;
  kind: 'builtin' | 'custom';
  displayName: string;
  meta: UiText;
  searchText: string;
}

type MemberFilterKind = 'all' | 'selected' | 'ungrouped' | 'builtin' | 'custom';

interface SidebarItemRefs {
  root: HTMLElement;
  iconSlot: HTMLElement;
  nameNode: HTMLElement;
  countNode: HTMLElement;
}

interface MemberRowRefs {
  row: HTMLElement;
  checkbox: HTMLInputElement;
  metaNode: HTMLElement;
  opt: MemberOption;
}

export async function openPickerGroupsModal(state: PreloadState, options?: OpenPickerGroupsOptions): Promise<void> {
  const { body, status, footer, close } = openModal(state, message('groups.modalTitle'), {
    subtitle: message('groups.modalSubtitle'),
    size: 'xl',
    noBlur: true,
    stacked: options?.stacked,
  });
  body.classList.add('agy-groups-modal-body');

  const layout = element('div', 'agy-groups-layout');
  const sidebar = element('div', 'agy-groups-sidebar');
  const sidebarActions = element('div', 'agy-groups-sidebar-actions');
  const groupsList = element('div', 'agy-groups-list');
  const editorPane = element('div', 'agy-groups-editor');
  sidebar.append(sidebarActions, groupsList);
  layout.append(sidebar, editorPane);
  body.append(layout);

  const warmGroups = state.pickerGroupsConfig?.config || readPickerGroupsCache();
  let loadedRevision: string | undefined;
  let draft: PickerGroupsConfig = warmGroups ? cloneGroupsConfig(warmGroups) : { schemaVersion: 1, groups: [] };
  let activeGroupId: string | null = draft.groups[0]?.id ?? null;
  let memberSearch = '';
  let memberKindFilter: MemberFilterKind = 'all';
  let modelsCatalog: CustomModelEntry[] = state.modelList.length
    ? [...state.modelList]
    : [...state.customModelsCache.models];
  let memoizedCatalog: MemberOption[] = [];
  let loading = true;
  let loadSucceeded = false;

  const sidebarRefs = new Map<string, SidebarItemRefs>();
  let visibleMemberRefs: MemberRowRefs[] = [];

  const rebuildMemberCatalog = () => {
    const items: MemberOption[] = [];
    const seenKeys = new Set<string>();

    const isSyntheticCustomDisambig = (label: string): boolean => {
      for (const entry of modelsCatalog) {
        if (!entry?.name) continue;
        const base = String(entry.displayName || entry.name).trim();
        const shortName = String(entry.name).replace(/^models\//, '');
        if (!base || !shortName) continue;
        if (label === `${base} (${shortName})`) return true;
        const prefix = `${base} (${shortName} #`;
        if (label.startsWith(prefix) && label.endsWith(')') && /^[1-9]\d*$/.test(label.slice(prefix.length, -1))) {
          return true;
        }
      }
      return false;
    };
    const nativeNames = new Map<string, string>();
    const addNativeName = (raw: string) => {
      const clean = raw.replace(/\s+/g, ' ').trim();
      if (!clean || isHostRoleMenuLabel(clean) || matchesHostLabel('viewUsage', clean)) return;
      const lower = clean.toLowerCase();
      if (!nativeNames.has(lower)) nativeNames.set(lower, clean);
    };
    for (const label of readKnownNativeModels()) addNativeName(label);
    for (const label of state.knownNativeEffortGroupLabels) addNativeName(label);
    for (const label of state.knownNativeLabels) {
      if (!isSyntheticCustomDisambig(label)) addNativeName(label);
    }
    for (const group of draft.groups) {
      for (const key of group.members) {
        if (key.startsWith('native:')) addNativeName(key.slice('native:'.length));
      }
    }
    for (const label of nativeNames.values()) {
      const key = `native:${label}`;
      const canonicalKey = canonicalPickerMemberKey(key);
      if (seenKeys.has(canonicalKey)) continue;
      seenKeys.add(canonicalKey);
      items.push({
        key,
        canonicalKey,
        kind: 'builtin',
        displayName: label,
        meta: '',
        searchText: `${label} ${key}`.toLowerCase(),
      });
    }

    for (const entry of modelsCatalog) {
      if (!entry?.name) continue;
      const key = `custom:${entry.name}`;
      const canonicalKey = canonicalPickerMemberKey(key);
      if (seenKeys.has(canonicalKey)) continue;
      seenKeys.add(canonicalKey);
      const providerLabel = PROVIDER_DISPLAY_LABELS[entry.provider] || entry.provider;
      const displayName = (entry.displayName || entry.name).trim();
      const meta: UiText =
        entry.enabled === false
          ? message('common.joinDot', { first: providerLabel, second: message('common.disabled') })
          : providerLabel;
      items.push({
        key,
        canonicalKey,
        kind: 'custom',
        displayName,
        meta,
        searchText: `${displayName} ${formatUiMessage(meta)} ${key}`.toLowerCase(),
      });
    }
    for (const group of draft.groups) {
      for (const key of group.members) {
        if (!key.startsWith('custom:')) continue;
        const canonicalKey = canonicalPickerMemberKey(key);
        if (seenKeys.has(canonicalKey)) continue;
        seenKeys.add(canonicalKey);
        const rawName = key.slice('custom:'.length);
        const displayName = rawName.replace(/^models\//, '');
        items.push({
          key,
          canonicalKey,
          kind: 'custom',
          displayName,
          meta: rawName,
          searchText: `${displayName} ${rawName} ${key}`.toLowerCase(),
        });
      }
    }
    memoizedCatalog = items;
  };

  const groupDisplayText = (group: PickerModelGroup, fallbackIdx?: number): UiText => {
    const trimmed = group.name.trim();
    if (trimmed) return trimmed;
    const idx = fallbackIdx !== undefined ? fallbackIdx : draft.groups.indexOf(group);
    return message('groups.defaultName', { index: Math.max(1, idx + 1) });
  };

  // O(1) sidebar update helpers — zero full sidebar teardown on keystrokes, icon/color picks, or checkbox clicks
  const updateSidebarCounts = () => {
    for (const group of draft.groups) {
      const ref = sidebarRefs.get(group.id);
      if (ref) {
        const nextCount = String(group.members.length);
        if (ref.countNode.textContent !== nextCount) ref.countNode.textContent = nextCount;
      }
    }
  };
  const updateSidebarActiveName = (group: PickerModelGroup) => {
    const ref = sidebarRefs.get(group.id);
    if (!ref) return;
    setUiElementText(ref.nameNode, groupDisplayText(group));
  };
  const updateSidebarActiveIcon = (group: PickerModelGroup) => {
    const ref = sidebarRefs.get(group.id);
    if (!ref) return;
    const nextIcon = createPickerGroupIconWrap(group.icon, '', group.color);
    ref.iconSlot.replaceWith(nextIcon);
    ref.iconSlot = nextIcon;
  };

  const renderSidebar = () => {
    groupsList.replaceChildren();
    sidebarRefs.clear();
    if (!draft.groups.length) {
      groupsList.append(element('p', 'agy-muted', message('groups.emptyList')));
      return;
    }
    const locked = loading || !loadSucceeded;
    draft.groups.forEach((group, index) => {
      const item = element('div', 'agy-groups-list-item');
      item.dataset.groupId = group.id;
      if (group.id === activeGroupId) item.dataset.active = 'true';

      const selectBtn = element('button', 'agy-groups-list-select no-focus-ring') as HTMLButtonElement;
      selectBtn.type = 'button';
      const iconWrap = createPickerGroupIconWrap(group.icon, '', group.color);
      const nameSpan = element('span', 'agy-groups-list-name', groupDisplayText(group, index));
      const countSpan = element('span', 'agy-groups-list-count', String(group.members.length));
      selectBtn.append(iconWrap, nameSpan, countSpan);
      selectBtn.addEventListener('click', () => {
        if (activeGroupId === group.id) return;
        activeGroupId = group.id;
        for (const [id, ref] of sidebarRefs) {
          if (id === activeGroupId) ref.root.dataset.active = 'true';
          else delete ref.root.dataset.active;
        }
        renderEditor();
      });

      const controls = element('div', 'agy-groups-list-controls');
      const upBtn = element(
        'button',
        'agy-btn agy-button agy-button-xs agy-btn-ghost no-focus-ring',
        '↑',
      ) as HTMLButtonElement;
      upBtn.type = 'button';
      upBtn.dataset.action = 'move-up';
      bindUiAttribute(upBtn, 'aria-label', message('groups.moveUp'));
      upBtn.disabled = locked || index === 0;
      upBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (loading || !loadSucceeded || index <= 0) return;
        const [moved] = draft.groups.splice(index, 1);
        draft.groups.splice(index - 1, 0, moved);
        renderSidebar();
      });

      const downBtn = element(
        'button',
        'agy-btn agy-button agy-button-xs agy-btn-ghost no-focus-ring',
        '↓',
      ) as HTMLButtonElement;
      downBtn.type = 'button';
      downBtn.dataset.action = 'move-down';
      bindUiAttribute(downBtn, 'aria-label', message('groups.moveDown'));
      downBtn.disabled = locked || index === draft.groups.length - 1;
      downBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (loading || !loadSucceeded || index >= draft.groups.length - 1) return;
        const [moved] = draft.groups.splice(index, 1);
        draft.groups.splice(index + 1, 0, moved);
        renderSidebar();
      });

      const delBtn = element(
        'button',
        'agy-btn agy-button agy-button-xs agy-btn-ghost no-focus-ring',
        '×',
      ) as HTMLButtonElement;
      delBtn.type = 'button';
      delBtn.dataset.action = 'delete';
      bindUiAttribute(delBtn, 'aria-label', message('groups.deleteGroup'));
      delBtn.disabled = locked;
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (loading || !loadSucceeded) return;
        draft.groups.splice(index, 1);
        if (activeGroupId === group.id) {
          activeGroupId = draft.groups[Math.min(index, draft.groups.length - 1)]?.id ?? null;
        }
        renderAll();
      });

      controls.append(upBtn, downBtn, delBtn);
      item.append(selectBtn, controls);
      groupsList.append(item);
      sidebarRefs.set(group.id, { root: item, iconSlot: iconWrap, nameNode: nameSpan, countNode: countSpan });
    });
  };

  const syncMemberRowVisual = (ref: MemberRowRefs, activeGroup: PickerModelGroup) => {
    const owner = findGroupOwningMember(draft.groups, ref.opt.key);
    const inCurrent = owner?.id === activeGroup.id;
    const inOther = owner && owner.id !== activeGroup.id ? owner : undefined;
    ref.checkbox.checked = inCurrent;
    ref.row.dataset.checked = String(inCurrent);
    if (inOther) {
      ref.metaNode.dataset.other = 'true';
      setUiElementText(ref.metaNode, message('groups.inOtherGroup', { group: inOther.name }));
      ref.metaNode.hidden = false;
    } else if (ref.opt.meta !== '') {
      delete ref.metaNode.dataset.other;
      setUiElementText(ref.metaNode, ref.opt.meta);
      ref.metaNode.hidden = false;
    } else {
      delete ref.metaNode.dataset.other;
      setUiElementText(ref.metaNode, '');
      ref.metaNode.hidden = true;
    }
  };

  const renderMembersChecklist = (membersContainer: HTMLElement, activeGroup: PickerModelGroup) => {
    membersContainer.replaceChildren();
    visibleMemberRefs = [];
    const query = memberSearch.trim().toLowerCase();

    // Build owner map once per filter pass (O(totalMembers) instead of O(N*G))
    const ownerByCanonical = new Map<string, PickerModelGroup>();
    for (const g of draft.groups) {
      for (const m of g.members) {
        ownerByCanonical.set(canonicalPickerMemberKey(m), g);
      }
    }

    const filtered: MemberOption[] = [];
    for (const opt of memoizedCatalog) {
      const owner = ownerByCanonical.get(opt.canonicalKey);
      if (memberKindFilter === 'selected' && owner?.id !== activeGroup.id) continue;
      if (memberKindFilter === 'ungrouped' && owner !== undefined) continue;
      if (memberKindFilter === 'builtin' && opt.kind !== 'builtin') continue;
      if (memberKindFilter === 'custom' && opt.kind !== 'custom') continue;
      if (query && !opt.searchText.includes(query)) continue;
      filtered.push(opt);
    }

    if (!filtered.length) {
      membersContainer.append(element('p', 'agy-muted', message('groups.noMatchingModels')));
      return;
    }

    // Float currently selected members to top on group switch / filter change (stays stable while clicking checkboxes!)
    const selectedFirst: MemberOption[] = [];
    const unselectedRest: MemberOption[] = [];
    for (const opt of filtered) {
      if (ownerByCanonical.get(opt.canonicalKey)?.id === activeGroup.id) selectedFirst.push(opt);
      else unselectedRest.push(opt);
    }
    const ordered = [...selectedFirst, ...unselectedRest];

    const locked = loading || !loadSucceeded;
    const fragment = document.createDocumentFragment();
    for (const opt of ordered) {
      const owner = ownerByCanonical.get(opt.canonicalKey);
      const inCurrent = owner?.id === activeGroup.id;
      const inOther = owner && owner.id !== activeGroup.id ? owner : undefined;

      const row = element('label', 'agy-groups-member-row');
      row.dataset.checked = String(inCurrent);
      const checkbox = element('input', 'no-focus-ring') as HTMLInputElement;
      checkbox.type = 'checkbox';
      checkbox.checked = inCurrent;
      checkbox.disabled = locked;
      checkbox.dataset.memberKey = opt.key;

      const dot = element('span', 'agy-groups-member-dot');
      dot.dataset.kind = opt.kind;
      dot.setAttribute('aria-hidden', 'true');

      const copy = element('span', 'agy-groups-member-copy');
      const top = element('span', 'agy-groups-member-top');
      top.append(
        dot,
        element('span', 'agy-groups-member-name', opt.displayName),
        element('span', 'agy-pill', message(opt.kind === 'builtin' ? 'groups.badgeBuiltin' : 'groups.badgeCustom')),
      );

      const metaNode = element('span', 'agy-groups-member-meta');
      if (inOther) {
        metaNode.dataset.other = 'true';
        setUiElementText(metaNode, message('groups.inOtherGroup', { group: inOther.name }));
      } else if (opt.meta !== '') {
        setUiElementText(metaNode, opt.meta);
      } else {
        metaNode.hidden = true;
      }
      copy.append(top, metaNode);
      row.append(checkbox, copy);

      const ref: MemberRowRefs = { row, checkbox, metaNode, opt };
      visibleMemberRefs.push(ref);

      // O(1) incremental checkbox toggle — zero DOM grid rebuild!
      checkbox.addEventListener('change', () => {
        if (loading || !loadSucceeded) {
          syncMemberRowVisual(ref, activeGroup);
          return;
        }
        if (checkbox.checked) {
          assignMemberExclusively(draft.groups, activeGroup.id, opt.key);
        } else {
          removeMemberFromGroup(activeGroup, opt.key);
        }
        syncMemberRowVisual(ref, activeGroup);
        updateSidebarCounts();
      });

      fragment.append(row);
    }
    membersContainer.append(fragment);
  };

  const renderEditor = () => {
    editorPane.replaceChildren();
    visibleMemberRefs = [];
    const activeGroup = draft.groups.find((g) => g.id === activeGroupId);
    if (!activeGroup) {
      editorPane.append(element('p', 'agy-muted', message('groups.selectPrompt')));
      return;
    }

    const locked = loading || !loadSucceeded;
    // Top row: Group name input + Live Mini Picker Row Preview
    const topRow = element('div', 'agy-groups-top-row');
    const nameField = element('label', 'agy-field');
    nameField.append(element('span', '', message('groups.nameLabel')));
    const nameInput = element('input', 'no-focus-ring') as HTMLInputElement;
    nameInput.id = 'agy-group-name-input';
    nameInput.type = 'text';
    nameInput.maxLength = MAX_GROUP_NAME_LENGTH;
    nameInput.value = activeGroup.name;
    nameInput.disabled = locked;
    bindUiAttribute(nameInput, 'placeholder', message('groups.namePlaceholder'));
    nameField.append(nameInput);

    const previewWrap = element('div', 'agy-groups-mini-preview-wrap');
    previewWrap.append(element('span', 'agy-groups-mini-preview-label', message('groups.previewLabel')));
    const miniPreview = element('div', 'agy-groups-mini-preview');
    miniPreview.id = 'agy-groups-mini-preview';
    let previewIconSlot = createPickerGroupIconWrap(activeGroup.icon, '', activeGroup.color);
    const previewNameNode = element('span', 'agy-groups-mini-preview-name', groupDisplayText(activeGroup));
    const previewSubNode = element('span', 'agy-groups-mini-preview-sub', message('groups.previewSampleActive'));
    const previewChev = element('span', 'agy-groups-mini-preview-chev', '›');
    previewChev.setAttribute('aria-hidden', 'true');
    miniPreview.append(previewIconSlot, previewNameNode, previewSubNode, previewChev);
    previewWrap.append(miniPreview);
    topRow.append(nameField, previewWrap);

    const refreshMiniPreviewIcon = () => {
      const nextIcon = createPickerGroupIconWrap(activeGroup.icon, '', activeGroup.color);
      previewIconSlot.replaceWith(nextIcon);
      previewIconSlot = nextIcon;
    };

    // O(1) name input — never rebuilds sidebar!
    nameInput.addEventListener('input', () => {
      if (loading || !loadSucceeded) {
        nameInput.value = activeGroup.name;
        return;
      }
      activeGroup.name = nameInput.value;
      setUiElementText(previewNameNode, groupDisplayText(activeGroup));
      updateSidebarActiveName(activeGroup);
    });

    // Style controls: 12 Bespoke Icons + 7 Gradient Color Swatches
    const styleRow = element('div', 'agy-groups-style-row');
    const iconField = element('div', 'agy-field');
    iconField.append(element('span', '', message('groups.iconLabel')));
    const iconPicker = element('div', 'agy-icon-picker');
    iconPicker.setAttribute('role', 'radiogroup');
    bindUiAttribute(iconPicker, 'aria-label', message('groups.iconLabel'));
    const iconButtons: HTMLButtonElement[] = [];

    const renderIconPickerSvgs = () => {
      const colorId = normalizePickerGroupColor(activeGroup.color);
      for (const btn of iconButtons) {
        const id = btn.dataset.iconId as PickerGroupIconId;
        btn.replaceChildren(createPickerGroupIconSvg(id, 18, colorId));
      }
    };

    for (const iconId of PICKER_GROUP_ICON_IDS) {
      const btn = element('button', 'agy-icon-choice no-focus-ring') as HTMLButtonElement;
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.iconId = iconId;
      btn.setAttribute('aria-checked', String(activeGroup.icon === iconId));
      btn.disabled = locked;
      const labelMsg = message(ICON_LABEL_KEYS[iconId]);
      bindUiAttribute(btn, 'aria-label', labelMsg);
      attachTooltip(btn, labelMsg);
      btn.append(createPickerGroupIconSvg(iconId, 18, activeGroup.color));
      btn.addEventListener('click', () => {
        if (loading || !loadSucceeded) return;
        activeGroup.icon = iconId;
        for (const other of iconButtons) {
          other.setAttribute('aria-checked', String(other.dataset.iconId === iconId));
        }
        refreshMiniPreviewIcon();
        updateSidebarActiveIcon(activeGroup);
      });
      iconButtons.push(btn);
      iconPicker.append(btn);
    }
    iconField.append(iconPicker);

    const colorField = element('div', 'agy-field');
    colorField.append(element('span', '', message('groups.colorLabel')));
    const colorPicker = element('div', 'agy-color-picker');
    colorPicker.setAttribute('role', 'radiogroup');
    bindUiAttribute(colorPicker, 'aria-label', message('groups.colorLabel'));
    const colorButtons: HTMLButtonElement[] = [];
    const currentColor = normalizePickerGroupColor(activeGroup.color);

    for (const colorId of PICKER_GROUP_COLOR_IDS) {
      const btn = element('button', 'agy-color-choice no-focus-ring') as HTMLButtonElement;
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.colorId = colorId;
      btn.setAttribute('aria-checked', String(currentColor === colorId));
      btn.disabled = locked;
      const swatch = element('span', 'agy-color-swatch');
      swatch.style.background = getPickerGroupSwatchGradient(colorId);
      swatch.setAttribute('aria-hidden', 'true');
      btn.append(swatch, element('span', '', message(COLOR_LABEL_KEYS[colorId])));
      btn.addEventListener('click', () => {
        if (loading || !loadSucceeded) return;
        if (colorId === 'auto') delete activeGroup.color;
        else activeGroup.color = colorId;
        for (const other of colorButtons) {
          other.setAttribute('aria-checked', String(other.dataset.colorId === colorId));
        }
        renderIconPickerSvgs();
        refreshMiniPreviewIcon();
        updateSidebarActiveIcon(activeGroup);
      });
      colorButtons.push(btn);
      colorPicker.append(btn);
    }
    colorField.append(colorPicker);
    styleRow.append(iconField, colorField);

    // Members 2-column section with 5 quick filters + bulk select/clear
    const membersSection = element('div', 'agy-field agy-groups-members-section');
    const membersHead = element('div', 'agy-groups-members-head');
    membersHead.append(element('span', '', message('groups.membersLabel')));
    const bulkActions = element('div', 'agy-groups-bulk-actions');
    const selectFilteredBtn = element(
      'button',
      'agy-btn agy-button agy-button-xs agy-btn-ghost no-focus-ring',
      message('groups.selectFiltered'),
    ) as HTMLButtonElement;
    selectFilteredBtn.id = 'agy-groups-select-filtered';
    selectFilteredBtn.type = 'button';
    selectFilteredBtn.disabled = locked;
    const clearGroupBtn = element(
      'button',
      'agy-btn agy-button agy-button-xs agy-btn-ghost no-focus-ring',
      message('groups.clearGroup'),
    ) as HTMLButtonElement;
    clearGroupBtn.id = 'agy-groups-clear-group';
    clearGroupBtn.type = 'button';
    clearGroupBtn.disabled = locked;
    bulkActions.append(selectFilteredBtn, clearGroupBtn);
    membersHead.append(bulkActions);

    const filterRow = element('div', 'agy-groups-filter-row');
    const filterInput = element('input', 'no-focus-ring') as HTMLInputElement;
    filterInput.id = 'agy-group-members-filter';
    filterInput.type = 'search';
    filterInput.value = memberSearch;
    bindUiAttribute(filterInput, 'placeholder', message('groups.membersFilterPlaceholder'));

    const pills = element('div', 'agy-groups-filter-pills');
    const membersContainer = element('div', 'agy-groups-members-list');
    const kindDefs: Array<[MemberFilterKind, UiMessageKey]> = [
      ['all', 'groups.filterAll'],
      ['selected', 'groups.filterSelected'],
      ['ungrouped', 'groups.filterUngrouped'],
      ['builtin', 'groups.filterBuiltin'],
      ['custom', 'groups.filterCustom'],
    ];
    const kindButtons: HTMLButtonElement[] = [];
    for (const [kind, key] of kindDefs) {
      const pill = element(
        'button',
        kind === memberKindFilter
          ? 'agy-btn agy-button agy-button-xs agy-primary'
          : 'agy-btn agy-button agy-button-xs agy-btn-ghost',
        message(key),
      ) as HTMLButtonElement;
      pill.type = 'button';
      pill.dataset.filter = kind;
      pill.addEventListener('click', () => {
        memberKindFilter = kind;
        for (const b of kindButtons) {
          const isActive = b.dataset.filter === kind;
          b.classList.toggle('agy-primary', isActive);
          b.classList.toggle('agy-btn-ghost', !isActive);
        }
        renderMembersChecklist(membersContainer, activeGroup);
      });
      kindButtons.push(pill);
      pills.append(pill);
    }

    selectFilteredBtn.addEventListener('click', () => {
      if (loading || !loadSucceeded || !visibleMemberRefs.length) return;
      for (const ref of visibleMemberRefs) {
        assignMemberExclusively(draft.groups, activeGroup.id, ref.opt.key);
        syncMemberRowVisual(ref, activeGroup);
      }
      updateSidebarCounts();
    });
    clearGroupBtn.addEventListener('click', () => {
      if (loading || !loadSucceeded || !activeGroup.members.length) return;
      activeGroup.members.length = 0;
      for (const ref of visibleMemberRefs) {
        syncMemberRowVisual(ref, activeGroup);
      }
      updateSidebarCounts();
    });

    filterInput.addEventListener('input', () => {
      memberSearch = filterInput.value;
      renderMembersChecklist(membersContainer, activeGroup);
    });
    filterRow.append(filterInput, pills);

    // Inline "Add built-in model name" row
    const addNativeRow = element('div', 'agy-groups-add-native');
    const addNativeInput = element('input', 'no-focus-ring') as HTMLInputElement;
    addNativeInput.id = 'agy-group-add-native-input';
    addNativeInput.type = 'text';
    addNativeInput.maxLength = 120;
    addNativeInput.disabled = locked;
    bindUiAttribute(addNativeInput, 'placeholder', message('groups.addNativePlaceholder'));
    const addNativeBtn = element(
      'button',
      'agy-btn agy-button agy-button-xs',
      message('groups.addNativeBtn'),
    ) as HTMLButtonElement;
    addNativeBtn.id = 'agy-group-add-native-btn';
    addNativeBtn.type = 'button';
    addNativeBtn.disabled = locked;
    const handleAddNative = () => {
      if (loading || !loadSucceeded) return;
      const clean = addNativeInput.value.replace(/\s+/g, ' ').trim();
      if (!clean || isHostRoleMenuLabel(clean) || matchesHostLabel('viewUsage', clean)) return;
      const lower = clean.toLowerCase();
      const existingNative =
        memoizedCatalog.find((opt) => opt.kind === 'builtin' && opt.displayName.toLowerCase() === lower)?.displayName ||
        clean;
      recordKnownNativeModels([existingNative]);
      assignMemberExclusively(draft.groups, activeGroup.id, `native:${existingNative}`);
      addNativeInput.value = '';
      rebuildMemberCatalog();
      updateSidebarCounts();
      renderMembersChecklist(membersContainer, activeGroup);
    };
    addNativeBtn.addEventListener('click', handleAddNative);
    addNativeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddNative();
      }
    });
    addNativeRow.append(addNativeInput, addNativeBtn);

    renderMembersChecklist(membersContainer, activeGroup);
    membersSection.append(membersHead, filterRow, membersContainer, addNativeRow);
    editorPane.append(topRow, styleRow, membersSection);
  };

  const renderAll = () => {
    renderSidebar();
    renderEditor();
  };

  // Sidebar top actions: New group + Group by provider
  const newGroupBtn = element(
    'button',
    'agy-btn agy-button agy-button-xs agy-primary',
    message('groups.newGroup'),
  ) as HTMLButtonElement;
  newGroupBtn.id = 'agy-groups-new-btn';
  newGroupBtn.type = 'button';
  newGroupBtn.disabled = true;
  newGroupBtn.addEventListener('click', () => {
    if (loading || !loadSucceeded || draft.groups.length >= MAX_PICKER_GROUPS) return;
    const existingIds = new Set(draft.groups.map((g) => g.id.trim().toLowerCase()));
    const existingNames = new Set(draft.groups.map((g) => g.name.trim().toLowerCase()));
    let nextIndex = draft.groups.length + 1;
    let defaultName = formatUiMessage(message('groups.defaultName', { index: nextIndex }));
    while (existingNames.has(defaultName.toLowerCase())) {
      nextIndex++;
      defaultName = formatUiMessage(message('groups.defaultName', { index: nextIndex }));
    }
    const created: PickerModelGroup = {
      id: generateGroupId(`group-${nextIndex}`, existingIds),
      name: defaultName,
      icon: 'layers',
      members: [],
    };
    draft.groups.push(created);
    activeGroupId = created.id;
    renderAll();
    document.getElementById('agy-group-name-input')?.focus();
  });

  const autoProviderBtn = element(
    'button',
    'agy-btn agy-button agy-button-xs',
    message('groups.autoByProvider'),
  ) as HTMLButtonElement;
  autoProviderBtn.id = 'agy-groups-auto-provider-btn';
  autoProviderBtn.type = 'button';
  autoProviderBtn.disabled = true;
  attachTooltip(autoProviderBtn, message('groups.autoByProviderTip'));
  autoProviderBtn.addEventListener('click', () => {
    if (loading || !loadSucceeded) return;
    const enabledCustom = modelsCatalog.filter((m) => m && m.enabled !== false && m.name);
    let assignedCount = 0;
    const existingIds = new Set(draft.groups.map((g) => g.id.trim().toLowerCase()));
    for (const model of enabledCustom) {
      const key = `custom:${model.name}`;
      if (findGroupOwningMember(draft.groups, key)) continue;
      const providerLabel = (PROVIDER_DISPLAY_LABELS[model.provider] || model.provider || 'Custom').trim();
      let targetGroup = draft.groups.find((g) => g.name.trim().toLowerCase() === providerLabel.toLowerCase());
      if (!targetGroup) {
        if (draft.groups.length >= MAX_PICKER_GROUPS) break;
        const nextId = generateGroupId(providerLabel, existingIds);
        existingIds.add(nextId);
        targetGroup = {
          id: nextId,
          name: providerLabel.slice(0, MAX_GROUP_NAME_LENGTH),
          icon: PROVIDER_DEFAULT_ICONS[model.provider] || 'layers',
          members: [],
        };
        draft.groups.push(targetGroup);
      }
      targetGroup.members.push(key);
      assignedCount++;
    }
    if (assignedCount > 0) {
      if (!activeGroupId && draft.groups.length) activeGroupId = draft.groups[0].id;
      setStatus(status, message('groups.autoByProviderAdded', { count: assignedCount }));
      renderAll();
    } else {
      setStatus(status, message('groups.autoByProviderNone'));
    }
  });
  sidebarActions.append(newGroupBtn, autoProviderBtn);

  // Footer
  const footerNote = element('p', 'agy-modal-foot-note', message('groups.footerNote'));
  const footerActions = element('div', 'agy-actions');
  const cancelBtn = element(
    'button',
    'agy-btn agy-button agy-button-sm',
    message('common.cancel'),
  ) as HTMLButtonElement;
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', close);

  const saveBtn = button(
    message('groups.saveGroups'),
    async () => {
      if (loading || !loadSucceeded) return;
      const validated = validateDraftConfig(draft.groups);
      const saved = requireSuccess(
        await storageAPI.savePickerGroups(validated, loadedRevision),
        message('groups.saveError'),
      );
      const nextPayload: PickerGroupsPayload = {
        success: true,
        config: saved.config,
        configSource: saved.configSource || 'file',
        revision: saved.revision,
      };
      state.pickerGroupsConfig = nextPayload;
      writePickerGroupsCache(saved.config);
      state.onSyncPickerGroups(saved.config);
      if (!options?.stacked) {
        const mainStatus = document.getElementById('agy-main-status');
        if (mainStatus) {
          setStatus(mainStatus, message('groups.savedNotice', { count: saved.config.groups.length }));
        }
      }
      options?.onSaved?.(nextPayload);
      close();
    },
    status,
    true,
    'sm',
    { keepDisabled: () => loading || !loadSucceeded },
  );
  saveBtn.id = 'agy-groups-save-btn';
  saveBtn.disabled = true;
  footerActions.append(cancelBtn, saveBtn);
  footer.append(footerNote, footerActions);

  // Instant frame-0 warm paint so the modal appears immediately without blank flash
  rebuildMemberCatalog();
  if (draft.groups.length || modelsCatalog.length) {
    renderAll();
  }

  // Reconcile with authoritative storage over IPC (always fetch full model list when state.modelList is empty
  // because customModelsCache only stores enabled models).
  try {
    const [rawPayload, fetchedModels] = await Promise.all([
      storageAPI.getPickerGroups(),
      state.modelList.length
        ? Promise.resolve([...state.modelList])
        : storageAPI
            .getCustomModels()
            .then((raw) => assertIpcArray<CustomModelEntry>(raw, message('models.loadError'))),
    ]);
    if (!body.isConnected) return;
    const payload = requireSuccess(rawPayload, message('groups.loadError'));
    if (!payload.config || !Array.isArray(payload.config.groups)) {
      throw new UiError(message('groups.loadError'));
    }
    modelsCatalog = fetchedModels;
    draft = cloneGroupsConfig(payload.config);
    loadedRevision = payload.configSource === 'corrupt-fallback' ? undefined : payload.revision;
    state.pickerGroupsConfig = {
      success: true,
      config: payload.config,
      configSource: payload.configSource || 'default',
      revision: payload.revision,
    };
    writePickerGroupsCache(payload.config);
    if (payload.configSource === 'corrupt-fallback') {
      setStatus(status, message('groups.corruptLoadedStatus'), true);
    }
    activeGroupId =
      activeGroupId && draft.groups.some((g) => g.id === activeGroupId) ? activeGroupId : (draft.groups[0]?.id ?? null);
    loadSucceeded = true;
  } catch (error) {
    if (body.isConnected) {
      setStatus(status, formatErrorMessage(error, '') || message('groups.loadError'), true);
    }
  } finally {
    loading = false;
    if (body.isConnected) {
      rebuildMemberCatalog();
      newGroupBtn.disabled = !loadSucceeded;
      autoProviderBtn.disabled = !loadSucceeded;
      saveBtn.disabled = !loadSucceeded;
      renderAll();
    }
  }
}
