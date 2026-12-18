/**
 * Primary Model Picker grouping & Antigravity-native flyout submenu controller.
 * Sandbox-safe preload module (no dynamic global access, only local ./ imports).
 */
import { type CustomModelEntry, type PickerGroupsConfig, type PickerModelGroup, type PreloadState } from './types';
import { bindUiAttribute, formatUiMessage, message, protectUiRoot } from './i18n';
import {
  hasHostFooterAgentPrefix,
  hasHostRoleSubmenuPrefix,
  isHostBadgeWord,
  isHostEffortWord,
  isHostFooterAgentLabel,
  isHostNonModelMenuLabel,
  isHostRoleMenuLabel,
  stripTrailingHostEffort,
} from './host-dom-labels';
import {
  canonicalPickerMemberKey,
  createCheckIcon,
  createChevronIcon,
  createCustomModelIconWrap,
  createPickerGroupIconWrap,
  element,
  ensureBodyPanelZIndex,
  hasNativeAntigravityTheme,
  normalizePickerGroupColor,
  normalizePickerGroupIcon,
  positionAnchoredFlyoutPanel,
  readPickerGroupLastUsed,
  recordKnownNativeModels,
  recordPickerGroupLastUsed,
  renderReasoningLabel,
  rowOriginalText,
  sampleNativeMenuTokens,
  savedEffortMessage,
  supportsReasoningEffort,
} from './theme-and-dom';

const GROUP_HOVER_OPEN_DELAY_MS = 100;
const GROUP_HOVER_CLOSE_DELAY_MS = 160;

export interface ClassifiedPickerRow {
  row: HTMLElement;
  kind: 'builtin' | 'custom' | 'role' | 'unknown';
  memberKey: string | null;
  displayName: string;
  effortText: string;
  customEntry?: CustomModelEntry;
  selected: boolean;
  positiveNative: boolean;
}

export interface PickerGroupsMenuOptions {
  state: PreloadState;
  menu: HTMLElement;
  header?: HTMLElement;
  initialConfig: PickerGroupsConfig;
  pickerVisible: (node: HTMLElement) => boolean;
  isReasoningPanelActiveForFlyout: (node?: Node | null, includePending?: boolean) => boolean;
  isSavingReasoning: () => boolean;
  isSuppressingProxyEvents: () => boolean;
  onCloseReasoningPanel: (restoreFocus?: boolean) => void;
  onOpenMemberReasoning: (
    memberRow: HTMLElement,
    realRow: HTMLElement,
    entry: CustomModelEntry,
    valueNode: HTMLElement,
    trigger: HTMLElement,
    focusOption: boolean,
    returnFocusTarget: HTMLElement,
  ) => void;
  onToggleMemberReasoning: (
    memberRow: HTMLElement,
    realRow: HTMLElement,
    entry: CustomModelEntry,
    valueNode: HTMLElement,
    trigger: HTMLElement,
    returnFocusTarget: HTMLElement,
  ) => void;
  onOpenMemberNativeEffort: (
    memberRow: HTMLElement,
    realRow: HTMLElement,
    displayName: string,
    trigger: HTMLElement,
    focusOption: boolean,
    returnFocusTarget: HTMLElement,
  ) => void;
  onToggleMemberNativeEffort: (
    memberRow: HTMLElement,
    realRow: HTMLElement,
    displayName: string,
    trigger: HTMLElement,
    returnFocusTarget: HTMLElement,
  ) => void;
  onScheduleReasoningHoverClose: (relatedTarget: EventTarget | null) => void;
  onCancelReasoningHoverClose: () => void;
  isReasoningOpenForRow: (memberRow: HTMLElement) => boolean;
}

export interface PickerGroupsMenuController {
  sync: (
    query: string,
    realRows: HTMLElement[],
    matchedCustomRows: Map<HTMLElement, CustomModelEntry>,
    modelsLoaded?: boolean,
  ) => void;
  getRowGroup: (row: HTMLElement) => PickerModelGroup | undefined;
  rememberRowSelection: (realRow: HTMLElement) => void;
  setGroups: (config: PickerGroupsConfig) => void;
  closeFlyout: (restoreFocus?: boolean) => void;
  scheduleHoverClose: (relatedTarget: EventTarget | null) => void;
  isInsideFlyout: (node: Node | null) => boolean;
  isActiveGroupRow: (node: Node | null) => boolean;
  repositionFlyout: () => void;
  getVisibleGroupRows: () => HTMLElement[];
  cleanup: () => void;
}

function isNativeEffortGroupMember(member: ClassifiedPickerRow): boolean {
  if (member.kind !== 'builtin') return false;
  if (member.row.querySelector('[data-testid="model-selector-effort-group"]')) return true;
  const hasPopup = member.row.getAttribute('aria-haspopup');
  return Boolean(hasPopup && hasPopup !== 'false');
}

function hasPositiveNativeEvidence(row: HTMLElement): boolean {
  if (row.querySelector('[data-testid="model-selector-effort-group"]')) return true;
  const hasPopup = row.getAttribute('aria-haspopup');
  if (hasPopup && hasPopup !== 'false') return true;
  if (row.querySelector('[data-testid="model-selector-icon"], img[data-icon]')) return true;
  return false;
}

function firstRowTextLeaf(row: HTMLElement): string {
  for (const el of Array.from(row.querySelectorAll<HTMLElement>('*'))) {
    if (
      el.closest('.agy-custom-model-icon, .agy-trigger-effort, .agy-reasoning-control, .agy-reasoning-panel') ||
      el.tagName.toLowerCase() === 'svg' ||
      el.tagName.toLowerCase() === 'img' ||
      el.hasAttribute('data-icon') ||
      el.children.length > 0
    ) {
      continue;
    }
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return '';
}

function isFooterAgentRow(row: HTMLElement): boolean {
  if (row.matches('[data-testid="agent-selector-submenu"]')) return true;
  const attrLabel = row.getAttribute('data-model-label')?.trim() || '';
  if (attrLabel && isHostFooterAgentLabel(attrLabel)) return true;
  const firstLeaf = firstRowTextLeaf(row);
  if (firstLeaf && isHostFooterAgentLabel(firstLeaf)) return true;
  const fullText = rowOriginalText(row).replace(/\s+/g, ' ').trim();
  if (isHostFooterAgentLabel(fullText)) return true;
  return row.getAttribute('aria-haspopup') === 'menu' && hasHostFooterAgentPrefix(fullText);
}

function isRoleRow(row: HTMLElement): boolean {
  if (row.matches('[data-testid="model-selector-orchestrator"], [data-testid="agent-selector-submenu"]')) {
    return true;
  }
  const attrLabel = row.getAttribute('data-model-label')?.trim() || '';
  if (attrLabel && isHostRoleMenuLabel(attrLabel)) return true;
  const firstLeaf = firstRowTextLeaf(row);
  if (firstLeaf && isHostRoleMenuLabel(firstLeaf)) return true;
  const fullText = rowOriginalText(row).replace(/\s+/g, ' ').trim();
  if (isHostRoleMenuLabel(fullText)) return true;
  if (row.getAttribute('aria-haspopup') === 'menu' && hasHostRoleSubmenuPrefix(fullText)) {
    return true;
  }
  return false;
}

export function extractNativeModelBaseLabel(row: HTMLElement): string {
  if (isRoleRow(row)) return '';
  const effortGroup = row.querySelector<HTMLElement>('[data-testid="model-selector-effort-group"]');
  if (effortGroup && !effortGroup.closest('.agy-reasoning-control, .agy-reasoning-panel')) {
    const clean = (effortGroup.textContent || '').replace(/\s+/g, ' ').trim();
    if (clean) return clean;
  }
  const attrBase = row.getAttribute('data-model-base')?.trim() || row.getAttribute('data-model-label')?.trim() || '';
  if (attrBase && !isHostNonModelMenuLabel(attrBase)) {
    return attrBase.replace(/\s+/g, ' ').trim();
  }
  const leaves: string[] = [];
  for (const el of Array.from(row.querySelectorAll<HTMLElement>('*'))) {
    if (
      el.closest('.agy-custom-model-icon, .agy-trigger-effort, .agy-reasoning-control, .agy-reasoning-panel') ||
      el.tagName.toLowerCase() === 'svg' ||
      el.tagName.toLowerCase() === 'img' ||
      el.hasAttribute('data-icon') ||
      el.children.length > 0
    ) {
      continue;
    }
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (isHostEffortWord(text) || isHostBadgeWord(text)) continue;
    leaves.push(text);
  }
  if (leaves.length) {
    const first = leaves[0];
    if (!isHostNonModelMenuLabel(first)) {
      return first;
    }
    return '';
  }
  const fallback = stripTrailingHostEffort(rowOriginalText(row));
  if (!fallback || hasHostRoleSubmenuPrefix(fallback) || isHostNonModelMenuLabel(fallback)) {
    return '';
  }
  return fallback;
}

function extractNativeEffortText(row: HTMLElement): string {
  for (const el of Array.from(row.querySelectorAll<HTMLElement>('span, div'))) {
    if (
      el.children.length > 0 ||
      (el.hasAttribute('data-testid') && el.getAttribute('data-testid') === 'model-selector-effort-group') ||
      el.closest('.agy-reasoning-control, .agy-reasoning-panel, .agy-trigger-effort')
    ) {
      continue;
    }
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text && isHostEffortWord(text)) {
      return text;
    }
  }
  return '';
}

function isRowExplicitlySelected(row: HTMLElement): boolean {
  if (
    row.getAttribute('aria-checked') === 'true' ||
    row.getAttribute('aria-selected') === 'true' ||
    row.getAttribute('data-state') === 'checked' ||
    row.getAttribute('data-selected') === 'true' ||
    row.hasAttribute('data-checked') ||
    row.classList.contains('text-foreground') ||
    row.dataset.agyEffortSelected === 'true'
  ) {
    return true;
  }
  if (row.querySelector('[data-testid="menu-item-check"], [data-agy-effort-accessory]')) {
    return true;
  }
  if (row.getAttribute('aria-haspopup') === 'menu') {
    const trailingIconSpans = Array.from(row.querySelectorAll<HTMLElement>(':scope > span')).filter(
      (span) =>
        !span.classList.contains('agy-custom-model-icon') &&
        !span.classList.contains('agy-reasoning-control') &&
        !span.classList.contains('agy-trigger-effort') &&
        !span.textContent?.trim() &&
        Boolean(span.querySelector('svg')),
    );
    if (trailingIconSpans.length >= 2) return true;
  } else {
    const trailing = row.querySelector<HTMLElement>(':scope > .ml-auto.shrink-0');
    if (trailing && !trailing.textContent?.trim() && trailing.querySelector('svg')) {
      return true;
    }
  }
  return false;
}

function cloneNativeLeadingIcon(realRow: HTMLElement): HTMLElement {
  const wrap = element('span', 'agy-group-member-icon');
  wrap.setAttribute('aria-hidden', 'true');
  const firstCandidate =
    realRow.querySelector<HTMLElement>('[data-testid="model-selector-icon"]') ||
    realRow.querySelector<HTMLElement>('img[data-icon]') ||
    realRow.querySelector<HTMLElement>('[data-icon]');
  if (firstCandidate && !firstCandidate.closest('.agy-reasoning-control, .agy-reasoning-panel')) {
    const cloned = firstCandidate.cloneNode(true) as HTMLElement;
    cloned.removeAttribute('id');
    cloned.removeAttribute('data-testid');
    wrap.append(cloned);
    return wrap;
  }
  for (const child of Array.from(realRow.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child.textContent || '').trim()) break;
      continue;
    }
    if (!(child instanceof Element)) continue;
    if (
      child.classList.contains('agy-custom-model-icon') ||
      child.classList.contains('agy-reasoning-control') ||
      child.classList.contains('agy-reasoning-panel') ||
      child.classList.contains('ml-auto')
    ) {
      continue;
    }
    const text = (child.textContent || '').trim();
    if (text) break;
    const iconEl =
      child.tagName.toLowerCase() === 'svg' || child.tagName.toLowerCase() === 'img'
        ? child
        : child.querySelector<Element>('svg, img');
    if (iconEl) {
      const cloned = iconEl.cloneNode(true) as Element;
      cloned.removeAttribute('id');
      if (cloned.tagName.toLowerCase() === 'svg') {
        cloned.setAttribute('width', '14');
        cloned.setAttribute('height', '14');
      }
      wrap.append(cloned);
      return wrap;
    }
  }
  return wrap;
}

export function classifyPrimaryMenuRows(
  realRows: HTMLElement[],
  matchedCustomRows: Map<HTMLElement, CustomModelEntry>,
  providersCache: PreloadState['providersCache'],
  modelsLoaded = true,
): ClassifiedPickerRow[] {
  const result: ClassifiedPickerRow[] = [];
  for (const row of realRows) {
    const customEntry = matchedCustomRows.get(row);
    if (customEntry) {
      const displayName = String(customEntry.displayName || customEntry.name).trim();
      const effortText = supportsReasoningEffort(customEntry, providersCache)
        ? formatUiMessage(savedEffortMessage(customEntry))
        : '';
      result.push({
        row,
        kind: 'custom',
        memberKey: `custom:${customEntry.name}`,
        displayName,
        effortText,
        customEntry,
        selected: isRowExplicitlySelected(row),
        positiveNative: false,
      });
      continue;
    }
    if (isRoleRow(row)) {
      result.push({
        row,
        kind: 'role',
        memberKey: null,
        displayName: rowOriginalText(row).trim(),
        effortText: '',
        selected: isRowExplicitlySelected(row),
        positiveNative: false,
      });
      continue;
    }
    const positiveNative = hasPositiveNativeEvidence(row);
    if (!modelsLoaded && !positiveNative) {
      result.push({
        row,
        kind: 'unknown',
        memberKey: null,
        displayName: rowOriginalText(row).trim(),
        effortText: '',
        selected: isRowExplicitlySelected(row),
        positiveNative: false,
      });
      continue;
    }
    const baseLabel = extractNativeModelBaseLabel(row);
    result.push({
      row,
      kind: 'builtin',
      memberKey: baseLabel ? `native:${baseLabel}` : null,
      displayName: baseLabel || rowOriginalText(row).trim(),
      effortText: extractNativeEffortText(row),
      selected: isRowExplicitlySelected(row),
      positiveNative,
    });
  }
  return result;
}

export function createPickerGroupsMenuController(opts: PickerGroupsMenuOptions): PickerGroupsMenuController {
  const { state, menu, header, pickerVisible } = opts;
  let config: PickerGroupsConfig = opts.initialConfig;
  let disposed = false;

  const rowToGroup = new Map<HTMLElement, PickerModelGroup>();
  const rowToMember = new Map<HTMLElement, { groupId: string; memberKey: string }>();
  const groupRowElements = new Map<string, HTMLElement>();
  const groupRowDisposers = new Map<string, () => void>();
  const lastUsedByGroup = readPickerGroupLastUsed();
  const lastObservedActiveByGroup = new Map<string, string>();
  const pendingSelectedByGroup = new Map<string, string>();
  let liveGroupMembers = new Map<string, { group: PickerModelGroup; members: ClassifiedPickerRow[] }>();

  const rememberGroupLastUsed = (groupId: string, memberKey: string | null) => {
    if (!groupId || !memberKey) return;
    const canonical = canonicalPickerMemberKey(memberKey);
    if (lastUsedByGroup[groupId] === canonical) return;
    lastUsedByGroup[groupId] = canonical;
    recordPickerGroupLastUsed(groupId, canonical);
  };

  let activeFlyout: {
    groupId: string;
    groupRow: HTMLElement;
    panel: HTMLElement;
    signature: string;
  } | null = null;
  let hoverOpenTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverOpenGroupId: string | undefined;
  let hoverCloseTimer: ReturnType<typeof setTimeout> | undefined;
  let memberHoverTimer: ReturnType<typeof setTimeout> | undefined;
  let memberHoverRow: HTMLElement | undefined;
  let enterFrameOuter: number | undefined;
  let enterFrameInner: number | undefined;

  const cancelHoverOpen = () => {
    if (hoverOpenTimer !== undefined) {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = undefined;
    }
    hoverOpenGroupId = undefined;
  };
  const cancelHoverClose = () => {
    if (hoverCloseTimer !== undefined) {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = undefined;
    }
  };
  const cancelMemberHover = () => {
    if (memberHoverTimer !== undefined) {
      clearTimeout(memberHoverTimer);
      memberHoverTimer = undefined;
    }
    memberHoverRow = undefined;
  };
  const cancelEnterAnimation = () => {
    if (enterFrameOuter !== undefined && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(enterFrameOuter);
    }
    if (enterFrameInner !== undefined && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(enterFrameInner);
    }
    enterFrameOuter = undefined;
    enterFrameInner = undefined;
  };

  const positionFlyout = (panel: HTMLElement, groupRow: HTMLElement) => {
    positionAnchoredFlyoutPanel(menu, groupRow, panel, 224, 200);
  };

  const applyFallbackRowTokens = (target: HTMLElement, isSelected: boolean) => {
    if (hasNativeAntigravityTheme()) return;
    const tokens = sampleNativeMenuTokens(menu, header);
    if (tokens.itemFontFamily) target.style.fontFamily = tokens.itemFontFamily;
    if (tokens.itemFontSize) target.style.fontSize = tokens.itemFontSize;
    if (tokens.itemLineHeight) target.style.lineHeight = tokens.itemLineHeight;
    if (tokens.itemPaddingTop) target.style.paddingTop = tokens.itemPaddingTop;
    if (tokens.itemPaddingRight) target.style.paddingRight = tokens.itemPaddingRight;
    if (tokens.itemPaddingBottom) target.style.paddingBottom = tokens.itemPaddingBottom;
    if (tokens.itemPaddingLeft) target.style.paddingLeft = tokens.itemPaddingLeft;
    if (tokens.itemBorderRadius) target.style.borderRadius = tokens.itemBorderRadius;
    if (isSelected) {
      if (tokens.selectedColor) target.style.color = tokens.selectedColor;
    } else if (tokens.itemColor) {
      target.style.color = tokens.itemColor;
    }
  };

  const applyFallbackPanelTokens = (panel: HTMLElement) => {
    if (hasNativeAntigravityTheme()) return;
    let current: HTMLElement | null = menu;
    while (current) {
      const bg = window.getComputedStyle(current).backgroundColor;
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
        panel.style.backgroundColor = bg;
        break;
      }
      current = current.parentElement;
    }
    const menuStyle = window.getComputedStyle(menu);
    const tokens = sampleNativeMenuTokens(menu, header);
    if (menuStyle.color) panel.style.color = menuStyle.color;
    panel.style.fontFamily = tokens.itemFontFamily || menuStyle.fontFamily || '';
    panel.style.fontSize = tokens.itemFontSize || '13px';
    if (tokens.itemLineHeight) panel.style.lineHeight = tokens.itemLineHeight;
    if (menuStyle.borderRadius && menuStyle.borderRadius !== '0px') panel.style.borderRadius = menuStyle.borderRadius;
    if (
      menuStyle.borderColor &&
      menuStyle.borderColor !== 'transparent' &&
      menuStyle.borderColor !== 'rgba(0, 0, 0, 0)'
    ) {
      panel.style.borderColor = menuStyle.borderColor;
    }
    if (menuStyle.boxShadow && menuStyle.boxShadow !== 'none') panel.style.boxShadow = menuStyle.boxShadow;
  };

  const closeFlyout = (restoreFocus = false) => {
    cancelHoverOpen();
    cancelHoverClose();
    cancelMemberHover();
    cancelEnterAnimation();
    if (!activeFlyout) return;
    const { groupRow, panel } = activeFlyout;
    activeFlyout = null;
    if (opts.isReasoningPanelActiveForFlyout(undefined, true)) {
      opts.onCloseReasoningPanel(false);
    }
    delete groupRow.dataset.open;
    groupRow.setAttribute('aria-expanded', 'false');
    const popoverPanel = panel as HTMLElement & { hidePopover?: () => void };
    if (typeof popoverPanel.hidePopover === 'function') {
      try {
        popoverPanel.hidePopover();
      } catch {
        /* ignore if already closed */
      }
    }
    panel.remove();
    if (restoreFocus && groupRow.isConnected) {
      groupRow.focus({ preventScroll: true });
    }
  };

  const scheduleHoverClose = (relatedTarget: EventTarget | null) => {
    cancelHoverClose();
    if (!activeFlyout || opts.isSavingReasoning()) return;
    const nextNode = relatedTarget instanceof Node ? relatedTarget : null;
    if (
      nextNode &&
      (activeFlyout.panel.contains(nextNode) ||
        activeFlyout.groupRow.contains(nextNode) ||
        opts.isReasoningPanelActiveForFlyout(nextNode))
    ) {
      return;
    }
    hoverCloseTimer = setTimeout(() => {
      hoverCloseTimer = undefined;
      if (!activeFlyout || opts.isSavingReasoning()) return;
      if (opts.isReasoningPanelActiveForFlyout()) return;
      if (document.activeElement && activeFlyout.panel.contains(document.activeElement)) return;
      closeFlyout(false);
    }, GROUP_HOVER_CLOSE_DELAY_MS);
  };

  const computeMembersSignature = (group: PickerModelGroup, members: ClassifiedPickerRow[]): string =>
    `${group.name}|${group.icon}|${normalizePickerGroupColor(group.color)}|` +
    members
      .map((m) => `${m.memberKey || m.displayName}:${m.displayName}:${m.effortText}:${m.selected ? '1' : '0'}`)
      .join(';');

  const attachMemberEffortCascade = (
    memberRow: HTMLElement,
    cascade: {
      host: HTMLElement;
      trigger: HTMLButtonElement;
      selected: boolean;
      onOpen: (focusOption: boolean) => void;
      onToggle: () => void;
    },
  ) => {
    const { host, trigger, selected, onOpen, onToggle } = cascade;
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.append(createChevronIcon(menu));
    for (const evt of ['pointerdown', 'mousedown', 'mouseup']) {
      trigger.addEventListener(evt, (e) => e.stopPropagation());
    }
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      cancelMemberHover();
      if (!opts.isSavingReasoning()) onToggle();
    });
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        cancelMemberHover();
        if (!opts.isSavingReasoning()) onOpen(true);
      }
    });
    const trailing = element('span', 'agy-group-member-trailing');
    if (selected) {
      const checkWrap = element('span', 'agy-group-member-check');
      checkWrap.setAttribute('aria-hidden', 'true');
      checkWrap.append(createCheckIcon(menu));
      trailing.append(checkWrap);
    }
    trailing.append(trigger);
    host.append(trailing);

    memberRow.addEventListener('mouseenter', () => {
      cancelHoverClose();
      opts.onCancelReasoningHoverClose();
      if (opts.isSavingReasoning() || opts.isReasoningOpenForRow(memberRow)) {
        cancelMemberHover();
        return;
      }
      cancelMemberHover();
      memberHoverRow = memberRow;
      memberHoverTimer = setTimeout(() => {
        memberHoverTimer = undefined;
        memberHoverRow = undefined;
        if (disposed || opts.isSavingReasoning() || !memberRow.isConnected || !pickerVisible(menu)) return;
        onOpen(false);
      }, GROUP_HOVER_OPEN_DELAY_MS);
    });
    memberRow.addEventListener('mouseleave', (e) => {
      if (memberHoverRow === memberRow) cancelMemberHover();
      if (!opts.isSavingReasoning() && opts.isReasoningOpenForRow(memberRow)) {
        opts.onScheduleReasoningHoverClose(e.relatedTarget);
      }
    });
    memberRow.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && !opts.isSavingReasoning()) {
        e.preventDefault();
        e.stopPropagation();
        cancelMemberHover();
        onOpen(true);
      }
    });
  };

  const buildMemberRow = (groupId: string, member: ClassifiedPickerRow): HTMLElement => {
    const memberRow = element('div', 'agy-overlay-item agy-picker-group-member no-focus-ring');
    memberRow.setAttribute('role', 'menuitemradio');
    memberRow.tabIndex = 0;
    if (member.memberKey) memberRow.dataset.agyMemberKey = member.memberKey;
    memberRow.setAttribute('aria-checked', String(member.selected));
    if (member.selected) memberRow.dataset.selected = 'true';

    if (member.kind === 'custom') {
      memberRow.append(createCustomModelIconWrap('agy-group-member-icon'));
    } else {
      memberRow.append(cloneNativeLeadingIcon(member.row));
    }

    const labelSpan = element('span', 'agy-group-member-label', member.displayName);
    memberRow.append(labelSpan);

    const hasCustomEffort =
      member.kind === 'custom' &&
      Boolean(member.customEntry && supportsReasoningEffort(member.customEntry, state.providersCache));
    const hasNativeEffort = isNativeEffortGroupMember(member);

    if (hasCustomEffort && member.customEntry) {
      const entry = member.customEntry;
      const control = element('span', 'agy-reasoning-control');
      control.dataset.modelName = entry.name;
      const valueNode = element('span', 'agy-reasoning-value');
      const trigger = element('button', 'agy-reasoning-trigger no-focus-ring') as HTMLButtonElement;
      renderReasoningLabel(valueNode, trigger, entry);
      control.append(valueNode);
      attachMemberEffortCascade(memberRow, {
        host: control,
        trigger,
        selected: member.selected,
        onOpen: (focusOption) =>
          opts.onOpenMemberReasoning(memberRow, member.row, entry, valueNode, trigger, focusOption, memberRow),
        onToggle: () => opts.onToggleMemberReasoning(memberRow, member.row, entry, valueNode, trigger, memberRow),
      });
      memberRow.append(control);
    } else if (hasNativeEffort) {
      if (member.effortText) {
        memberRow.append(element('span', 'agy-group-member-effort', member.effortText));
      }
      const trigger = element('button', 'agy-reasoning-trigger no-focus-ring') as HTMLButtonElement;
      bindUiAttribute(
        trigger,
        'aria-label',
        member.effortText
          ? message('picker.thinkingEffortFor', { model: member.displayName, effort: member.effortText })
          : message('picker.thinkingEffortForTitle', { model: member.displayName }),
      );
      attachMemberEffortCascade(memberRow, {
        host: memberRow,
        trigger,
        selected: member.selected,
        onOpen: (focusOption) =>
          opts.onOpenMemberNativeEffort(memberRow, member.row, member.displayName, trigger, focusOption, memberRow),
        onToggle: () => opts.onToggleMemberNativeEffort(memberRow, member.row, member.displayName, trigger, memberRow),
      });
    } else {
      if (member.effortText) {
        memberRow.append(element('span', 'agy-group-member-effort', member.effortText));
      }
      if (member.selected) {
        const trailing = element('span', 'agy-group-member-trailing');
        const checkWrap = element('span', 'agy-group-member-check');
        checkWrap.setAttribute('aria-hidden', 'true');
        checkWrap.append(createCheckIcon(menu));
        trailing.append(checkWrap);
        memberRow.append(trailing);
      }
      memberRow.addEventListener('mouseenter', () => {
        cancelHoverClose();
        cancelMemberHover();
        if (opts.isReasoningPanelActiveForFlyout(undefined, true) && !opts.isSavingReasoning()) {
          opts.onCloseReasoningPanel(false);
        }
      });
    }

    const selectMember = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      if (opts.isSavingReasoning()) return;
      if (member.memberKey) {
        const canonical = canonicalPickerMemberKey(member.memberKey);
        rememberGroupLastUsed(groupId, canonical);
        pendingSelectedByGroup.set(groupId, canonical);
        const bucket = liveGroupMembers.get(groupId);
        if (bucket && groupRowElements.get(groupId)?.isConnected) {
          renderOrUpdateGroupRow(bucket.group, bucket.members);
        }
      }
      const realRow = member.row;
      closeFlyout(false);
      if (realRow.isConnected) {
        realRow.click();
      }
    };
    memberRow.addEventListener('click', selectMember);
    memberRow.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        selectMember(e);
      }
    });
    applyFallbackRowTokens(memberRow, member.selected);
    return memberRow;
  };

  const openFlyout = (groupId: string, focusFirstMember: boolean) => {
    if (disposed || opts.isSavingReasoning()) return;
    cancelHoverOpen();
    cancelHoverClose();
    const bucket = liveGroupMembers.get(groupId);
    const groupRow = groupRowElements.get(groupId);
    if (!bucket || !bucket.members.length || !groupRow || !groupRow.isConnected) return;

    const nextSig = computeMembersSignature(bucket.group, bucket.members);
    if (activeFlyout && activeFlyout.groupId === groupId && activeFlyout.signature === nextSig) {
      positionFlyout(activeFlyout.panel, groupRow);
      if (focusFirstMember) {
        const items = Array.from(activeFlyout.panel.querySelectorAll<HTMLElement>('.agy-picker-group-member'));
        const selected = items.find((el) => el.getAttribute('aria-checked') === 'true') || items[0];
        selected?.focus({ preventScroll: true });
      }
      return;
    }

    closeFlyout(false);

    const panel = element('div', 'agy-overlay surface-glass animate-slideIn agy-picker-group-panel');
    protectUiRoot(panel);
    panel.style.position = 'fixed';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('data-open', '');
    bindUiAttribute(panel, 'aria-label', message('groups.pickerMenuAria', { group: bucket.group.name }));
    panel.dataset.agyPickerGroupId = groupId;

    const prefersReducedMotion = Boolean(
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    if (prefersReducedMotion) {
      panel.setAttribute('data-instant', '');
    } else {
      panel.setAttribute('data-starting-style', '');
    }

    const popoverPanel = panel as HTMLElement & { showPopover?: () => void };
    const showPopover =
      typeof popoverPanel.showPopover === 'function' ? popoverPanel.showPopover.bind(popoverPanel) : undefined;
    if (showPopover) {
      panel.setAttribute('popover', 'manual');
    }

    for (const evt of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
      panel.addEventListener(evt, (e) => e.stopPropagation());
    }
    panel.addEventListener('mouseenter', cancelHoverClose);
    panel.addEventListener('mouseleave', (e) => scheduleHoverClose(e.relatedTarget));

    const memberNodes: HTMLElement[] = [];
    for (const member of bucket.members) {
      const memberRow = buildMemberRow(groupId, member);
      memberNodes.push(memberRow);
      panel.append(memberRow);
    }

    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        closeFlyout(true);
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') && memberNodes.length) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Home') {
          memberNodes[0]?.focus({ preventScroll: true });
          return;
        }
        if (e.key === 'End') {
          memberNodes[memberNodes.length - 1]?.focus({ preventScroll: true });
          return;
        }
        const active =
          document.activeElement instanceof HTMLElement
            ? document.activeElement.closest<HTMLElement>('.agy-picker-group-member')
            : null;
        const idx = active ? memberNodes.indexOf(active) : -1;
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = idx < 0 ? 0 : (idx + delta + memberNodes.length) % memberNodes.length;
        memberNodes[nextIdx]?.focus({ preventScroll: true });
      }
    });

    if (showPopover) {
      menu.append(panel);
    } else {
      (document.body || menu).append(panel);
    }
    applyFallbackPanelTokens(panel);
    if (showPopover) {
      try {
        showPopover();
      } catch {
        panel.removeAttribute('popover');
        if (document.body && panel.parentElement !== document.body) {
          document.body.append(panel);
        }
      }
    }
    if (panel.parentElement === document.body) {
      ensureBodyPanelZIndex(menu, panel);
    }
    positionFlyout(panel, groupRow);
    groupRow.setAttribute('aria-expanded', 'true');
    groupRow.dataset.open = 'true';
    activeFlyout = { groupId, groupRow, panel, signature: nextSig };

    if (!prefersReducedMotion) {
      void panel.offsetWidth;
      if (typeof window.requestAnimationFrame === 'function') {
        cancelEnterAnimation();
        enterFrameOuter = window.requestAnimationFrame(() => {
          enterFrameOuter = undefined;
          if (disposed || activeFlyout?.panel !== panel || !panel.isConnected) return;
          enterFrameInner = window.requestAnimationFrame(() => {
            enterFrameInner = undefined;
            if (disposed || activeFlyout?.panel !== panel || !panel.isConnected) return;
            panel.removeAttribute('data-starting-style');
          });
        });
      } else {
        panel.removeAttribute('data-starting-style');
      }
    }

    if (focusFirstMember) {
      const initial = memberNodes.find((el) => el.getAttribute('aria-checked') === 'true') || memberNodes[0];
      initial?.focus({ preventScroll: true });
    }
  };

  const renderOrUpdateGroupRow = (group: PickerModelGroup, members: ClassifiedPickerRow[]): HTMLElement => {
    const activeMember = members.find((m) => m.selected);
    const activeCanonical = activeMember?.memberKey ? canonicalPickerMemberKey(activeMember.memberKey) : '';
    const prevObservedActive = lastObservedActiveByGroup.get(group.id) || '';
    if (activeCanonical) {
      if (activeCanonical !== prevObservedActive) {
        lastObservedActiveByGroup.set(group.id, activeCanonical);
        pendingSelectedByGroup.delete(group.id);
        rememberGroupLastUsed(group.id, activeCanonical);
      }
    } else if (prevObservedActive) {
      lastObservedActiveByGroup.delete(group.id);
      pendingSelectedByGroup.delete(group.id);
    }
    const pendingKey = pendingSelectedByGroup.get(group.id);
    const pendingMember = pendingKey
      ? members.find((m) => Boolean(m.memberKey && canonicalPickerMemberKey(m.memberKey) === pendingKey))
      : undefined;
    const lastUsedKey = lastUsedByGroup[group.id];
    const lastUsedMember =
      !activeMember && !pendingMember && lastUsedKey
        ? members.find((m) => Boolean(m.memberKey && canonicalPickerMemberKey(m.memberKey) === lastUsedKey))
        : undefined;
    const summaryMember = pendingMember || activeMember || lastUsedMember || members[0];
    const summaryText = summaryMember
      ? summaryMember.effortText
        ? `${summaryMember.displayName} ${summaryMember.effortText}`
        : summaryMember.displayName
      : '';
    const iconId = normalizePickerGroupIcon(group.icon);
    const colorId = normalizePickerGroupColor(group.color);
    const isSelected = Boolean(activeMember);
    const renderKey = `${group.name}|${iconId}|${colorId}|${summaryText}|${isSelected ? '1' : '0'}`;

    let groupRow = groupRowElements.get(group.id);
    if (!groupRow) {
      groupRow = element('div', 'agy-overlay-item agy-picker-group-row no-focus-ring');
      protectUiRoot(groupRow);
      groupRow.setAttribute('role', 'menuitem');
      groupRow.tabIndex = 0;
      groupRow.setAttribute('aria-haspopup', 'menu');
      groupRow.setAttribute('aria-expanded', 'false');
      groupRow.dataset.agyPickerGroupId = group.id;

      const onPointerDown = (e: Event) => e.stopPropagation();
      const onClick = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (opts.isSavingReasoning()) return;
        if (activeFlyout?.groupId === group.id) {
          closeFlyout(false);
        } else {
          openFlyout(group.id, false);
        }
      };
      const onMouseEnter = () => {
        cancelHoverClose();
        if (opts.isSavingReasoning()) return;
        if (activeFlyout?.groupId === group.id) {
          cancelHoverOpen();
          return;
        }
        if (hoverOpenGroupId === group.id && hoverOpenTimer !== undefined) return;
        cancelHoverOpen();
        hoverOpenGroupId = group.id;
        hoverOpenTimer = setTimeout(() => {
          hoverOpenTimer = undefined;
          hoverOpenGroupId = undefined;
          if (disposed || opts.isSavingReasoning() || !groupRow?.isConnected || !pickerVisible(menu)) return;
          openFlyout(group.id, false);
        }, GROUP_HOVER_OPEN_DELAY_MS);
      };
      const onMouseLeave = (e: MouseEvent) => {
        if (hoverOpenGroupId === group.id) cancelHoverOpen();
        if (activeFlyout?.groupId === group.id) scheduleHoverClose(e.relatedTarget);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          openFlyout(group.id, true);
        } else if ((e.key === 'Escape' || e.key === 'ArrowLeft') && activeFlyout?.groupId === group.id) {
          e.preventDefault();
          e.stopPropagation();
          closeFlyout(true);
        }
      };

      groupRow.addEventListener('pointerdown', onPointerDown);
      groupRow.addEventListener('mousedown', onPointerDown);
      groupRow.addEventListener('click', onClick);
      groupRow.addEventListener('mouseenter', onMouseEnter);
      groupRow.addEventListener('mouseleave', onMouseLeave);
      groupRow.addEventListener('keydown', onKeyDown);

      groupRowElements.set(group.id, groupRow);
      groupRowDisposers.set(group.id, () => {
        groupRow?.removeEventListener('pointerdown', onPointerDown);
        groupRow?.removeEventListener('mousedown', onPointerDown);
        groupRow?.removeEventListener('click', onClick);
        groupRow?.removeEventListener('mouseenter', onMouseEnter);
        groupRow?.removeEventListener('mouseleave', onMouseLeave);
        groupRow?.removeEventListener('keydown', onKeyDown);
        groupRow?.remove();
      });
    }

    if (groupRow.dataset.agyRenderKey !== renderKey) {
      groupRow.dataset.agyRenderKey = renderKey;
      if (isSelected) groupRow.dataset.selected = 'true';
      else delete groupRow.dataset.selected;

      const children: HTMLElement[] = [
        createPickerGroupIconWrap(iconId, '', colorId),
        element('span', 'agy-group-row-name', group.name),
      ];
      if (summaryText) {
        children.push(element('span', 'agy-group-row-summary', summaryText));
      }
      const chevronWrap = element('span', 'agy-group-row-chevron');
      chevronWrap.setAttribute('aria-hidden', 'true');
      chevronWrap.append(createChevronIcon(menu));
      children.push(chevronWrap);
      groupRow.replaceChildren(...children);
      applyFallbackRowTokens(groupRow, isSelected);
    }

    return groupRow;
  };

  const removeAllGroupRows = () => {
    closeFlyout(false);
    for (const dispose of groupRowDisposers.values()) dispose();
    groupRowDisposers.clear();
    groupRowElements.clear();
  };

  const sync = (
    query: string,
    realRows: HTMLElement[],
    matchedCustomRows: Map<HTMLElement, CustomModelEntry>,
    modelsLoaded = true,
  ) => {
    if (disposed) return;

    const classified = classifyPrimaryMenuRows(realRows, matchedCustomRows, state.providersCache, modelsLoaded);

    // Observe confirmed built-in models for the Management Modal checklist (persisted to localStorage).
    // Never mutate state.knownNativeLabels here (matchPickerRows owns that), and require positive native
    // evidence + loaded custom models so unloaded custom rows can never poison localStorage.
    if (modelsLoaded) {
      const discoveredNativeLabels: string[] = [];
      for (const item of classified) {
        if (item.kind === 'builtin' && item.positiveNative && item.memberKey?.startsWith('native:')) {
          discoveredNativeLabels.push(item.memberKey.slice('native:'.length));
        }
      }
      if (discoveredNativeLabels.length) {
        recordKnownNativeModels(discoveredNativeLabels);
      }
    }

    rowToGroup.clear();
    rowToMember.clear();
    liveGroupMembers = new Map();

    if (!config.groups.length || !classified.length) {
      removeAllGroupRows();
      return;
    }

    // Build canonical memberKey -> group lookup (case-insensitive for native:, exact for custom:).
    const memberToGroup = new Map<string, PickerModelGroup>();
    for (const group of config.groups) {
      for (const memberKey of group.members) {
        const canonical = canonicalPickerMemberKey(memberKey);
        if (!memberToGroup.has(canonical)) {
          memberToGroup.set(canonical, group);
        }
      }
    }

    // Index classified rows by canonical memberKey so we preserve configured member order inside flyouts.
    const classifiedByKey = new Map<string, ClassifiedPickerRow>();
    for (const item of classified) {
      if (!item.memberKey) continue;
      const canonical = canonicalPickerMemberKey(item.memberKey);
      const group = memberToGroup.get(canonical);
      if (group) {
        rowToGroup.set(item.row, group);
        rowToMember.set(item.row, { groupId: group.id, memberKey: canonical });
        if (!classifiedByKey.has(canonical)) {
          classifiedByKey.set(canonical, item);
        }
      }
    }

    const activeGroups: Array<{ group: PickerModelGroup; members: ClassifiedPickerRow[] }> = [];
    for (const group of config.groups) {
      const members: ClassifiedPickerRow[] = [];
      for (const key of group.members) {
        const found = classifiedByKey.get(canonicalPickerMemberKey(key));
        if (found) members.push(found);
      }
      if (members.length) {
        liveGroupMembers.set(group.id, { group, members });
        activeGroups.push({ group, members });
      }
    }

    // During active search, hide group rows so flat search results show real clickable member rows.
    if (query || !activeGroups.length) {
      removeAllGroupRows();
      return;
    }

    // Remove stale group rows no longer active.
    const activeIds = new Set(activeGroups.map((entry) => entry.group.id));
    for (const [id, dispose] of Array.from(groupRowDisposers.entries())) {
      if (!activeIds.has(id)) {
        if (activeFlyout?.groupId === id) closeFlyout(false);
        dispose();
        groupRowDisposers.delete(id);
        groupRowElements.delete(id);
      }
    }

    // Determine exact placement anchor:
    // Strictly AFTER last ungrouped built-in/Orchestrator row, and BEFORE first ungrouped custom row.
    // Never let unmatched plain rows after custom rows or footer agent rows (Main Agent) drag groups downward.
    const rowsContainer = classified[0].row.parentElement || menu;
    const hasAnyPositiveNative = classified.some(
      (item) => item.row.parentElement === rowsContainer && item.kind === 'builtin' && item.positiveNative,
    );
    let lastUngroupedBuiltin: HTMLElement | null = null;
    let firstUngroupedCustom: HTMLElement | null = null;
    for (const item of classified) {
      if (item.row.parentElement !== rowsContainer) continue;
      if (rowToGroup.has(item.row)) continue;
      if (item.kind === 'custom') {
        if (!firstUngroupedCustom) firstUngroupedCustom = item.row;
      } else if (item.kind === 'builtin') {
        if (!firstUngroupedCustom && (item.positiveNative || !hasAnyPositiveNative)) {
          lastUngroupedBuiltin = item.row;
        }
      } else if (item.kind === 'role') {
        if (!firstUngroupedCustom && !isFooterAgentRow(item.row)) {
          lastUngroupedBuiltin = item.row;
        }
      }
    }

    const desiredNodes = activeGroups.map(({ group, members }) => renderOrUpdateGroupRow(group, members));

    // Anchor insertion: strictly idempotent in BOTH branches so focused group rows never lose focus.
    let alreadyInOrder = true;
    if (lastUngroupedBuiltin) {
      let cursor: ChildNode | null = lastUngroupedBuiltin.nextSibling;
      for (const node of desiredNodes) {
        if (cursor !== node) {
          alreadyInOrder = false;
          break;
        }
        cursor = cursor.nextSibling;
      }
    } else {
      const refNode: ChildNode | null = firstUngroupedCustom || classified[0].row;
      let cursor: ChildNode | null = refNode ? refNode.previousSibling : rowsContainer.lastChild;
      for (let i = desiredNodes.length - 1; i >= 0; i--) {
        if (cursor !== desiredNodes[i]) {
          alreadyInOrder = false;
          break;
        }
        cursor = cursor.previousSibling;
      }
    }

    if (!alreadyInOrder) {
      if (lastUngroupedBuiltin) {
        let prev: HTMLElement = lastUngroupedBuiltin;
        for (const node of desiredNodes) {
          if (prev.nextSibling !== node) {
            prev.after(node);
          }
          prev = node;
        }
      } else {
        const refNode: ChildNode | null = firstUngroupedCustom || classified[0].row;
        for (const node of desiredNodes) {
          rowsContainer.insertBefore(node, refNode);
        }
      }
    }

    if (activeFlyout) {
      const activeBucket = liveGroupMembers.get(activeFlyout.groupId);
      if (!activeBucket || !activeFlyout.groupRow.isConnected) {
        closeFlyout(false);
      } else {
        const nextSig = computeMembersSignature(activeBucket.group, activeBucket.members);
        if (nextSig !== activeFlyout.signature && !opts.isReasoningPanelActiveForFlyout(undefined, true)) {
          openFlyout(activeFlyout.groupId, false);
        } else {
          positionFlyout(activeFlyout.panel, activeFlyout.groupRow);
        }
      }
    }
  };

  const onDocumentPointerDown = (e: Event) => {
    if (opts.isSavingReasoning() || opts.isSuppressingProxyEvents()) return;
    const target = e.target instanceof Node ? e.target : null;
    if (hoverOpenGroupId && (!target || !groupRowElements.get(hoverOpenGroupId)?.contains(target))) {
      cancelHoverOpen();
    }
    if (!activeFlyout) return;
    if (
      target &&
      (activeFlyout.panel.contains(target) ||
        activeFlyout.groupRow.contains(target) ||
        opts.isReasoningPanelActiveForFlyout(target))
    ) {
      return;
    }
    closeFlyout(false);
  };

  const onMenuMouseOver = (e: MouseEvent) => {
    if (opts.isSavingReasoning()) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (!target) return;
    const otherItem = target.closest('[role="menuitem"], [role="menuitemradio"], [role="option"]');
    if (
      hoverOpenGroupId &&
      otherItem &&
      otherItem !== groupRowElements.get(hoverOpenGroupId) &&
      !groupRowElements.get(hoverOpenGroupId)?.contains(target)
    ) {
      cancelHoverOpen();
    }
    if (!activeFlyout) return;
    if (
      activeFlyout.panel.contains(target) ||
      activeFlyout.groupRow.contains(target) ||
      opts.isReasoningPanelActiveForFlyout(target)
    ) {
      return;
    }
    if (otherItem && otherItem !== activeFlyout.groupRow) {
      closeFlyout(false);
    }
  };

  const rememberRowSelection = (realRow: HTMLElement) => {
    const entry = rowToMember.get(realRow);
    if (!entry) return;
    rememberGroupLastUsed(entry.groupId, entry.memberKey);
    pendingSelectedByGroup.set(entry.groupId, entry.memberKey);
    const bucket = liveGroupMembers.get(entry.groupId);
    if (bucket && groupRowElements.get(entry.groupId)?.isConnected) {
      renderOrUpdateGroupRow(bucket.group, bucket.members);
    }
  };

  const onMenuClickCapture = (e: Event) => {
    const target = e.target instanceof Element ? e.target : null;
    if (
      !target ||
      target.closest('.agy-picker-group-row, .agy-picker-group-panel, .agy-reasoning-control, .agy-reasoning-panel')
    ) {
      return;
    }
    const row = target.closest<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="option"]');
    if (row && rowToMember.has(row)) {
      rememberRowSelection(row);
    }
  };

  menu.addEventListener('click', onMenuClickCapture, true);
  menu.addEventListener('mouseover', onMenuMouseOver);
  document.addEventListener('pointerdown', onDocumentPointerDown);

  return {
    sync,
    getRowGroup: (row) => rowToGroup.get(row),
    rememberRowSelection,
    setGroups: (next) => {
      config = next;
    },
    closeFlyout,
    scheduleHoverClose,
    isInsideFlyout: (node) => Boolean(node && activeFlyout?.panel.contains(node)),
    isActiveGroupRow: (node) => Boolean(node && activeFlyout?.groupRow.contains(node)),
    repositionFlyout: () => {
      if (!activeFlyout) return;
      if (!activeFlyout.groupRow.isConnected || !pickerVisible(activeFlyout.groupRow) || !pickerVisible(menu)) {
        closeFlyout(false);
        return;
      }
      positionFlyout(activeFlyout.panel, activeFlyout.groupRow);
    },
    getVisibleGroupRows: () =>
      Array.from(groupRowElements.values()).filter((el) => el.isConnected && pickerVisible(el)),
    cleanup: () => {
      disposed = true;
      menu.removeEventListener('click', onMenuClickCapture, true);
      menu.removeEventListener('mouseover', onMenuMouseOver);
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      removeAllGroupRows();
      rowToGroup.clear();
      rowToMember.clear();
      lastObservedActiveByGroup.clear();
      pendingSelectedByGroup.clear();
      liveGroupMembers.clear();
    },
  };
}
