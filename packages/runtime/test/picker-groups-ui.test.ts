import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { buildPreloadSource } from '../../cli/build/bundle-overlay.mjs';
import { PICKER_GROUP_COLOR_IDS, PICKER_GROUP_ICON_IDS, type PickerGroupsConfig } from '../src/overlay/types';

vi.mock('electron', () => ({ ipcRenderer: { invoke: vi.fn() } }));

const preload = buildPreloadSource();

const openWindows: JSDOM[] = [];
afterEach(() => {
  for (const dom of openWindows.splice(0)) {
    dom.window.dispatchEvent(new dom.window.Event('pagehide'));
    dom.window.close();
  }
});

const settle = () => new Promise<void>((done) => setImmediate(done));

const CUSTOM_MODELS = [
  {
    name: 'models/codex-5-4',
    displayName: 'Codex 5.4',
    provider: 'openai-codex',
    apiFormat: 'openai-responses',
    apiUrl: 'https://chatgpt.com/backend-api/codex',
    apiKey: '',
    externalModelName: 'gpt-5.4',
    enabled: true,
    reasoningEffort: 'high',
    supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    name: 'models/deepseek-v3',
    displayName: 'DeepSeek V3',
    provider: 'openai',
    apiFormat: 'openai',
    apiUrl: 'https://api.deepseek.com/v1',
    apiKey: '********',
    externalModelName: 'deepseek-chat',
    enabled: true,
    supportsThinking: false,
  },
  {
    name: 'models/qwen-coder',
    displayName: 'Qwen Coder',
    provider: 'ollama',
    apiFormat: 'openai',
    apiUrl: 'http://127.0.0.1:11434/v1',
    apiKey: '',
    externalModelName: 'qwen2.5-coder:32b',
    enabled: true,
    supportsThinking: false,
  },
];

const PRESETS = [
  { id: 'openai', label: 'OpenAI', defaultUrl: 'https://api.openai.com/v1', apiFormat: 'openai', keyRequired: true },
  {
    id: 'openai-codex',
    label: 'OpenAI Codex',
    defaultUrl: 'https://chatgpt.com/backend-api/codex',
    apiFormat: 'openai-responses',
    keyRequired: false,
  },
  { id: 'ollama', label: 'Ollama', defaultUrl: 'http://127.0.0.1:11434/v1', apiFormat: 'openai', keyRequired: false },
];

async function createPickerFixture(opts: {
  html?: string;
  models?: Record<string, unknown>[];
  groupsConfig?: PickerGroupsConfig;
  language?: 'en' | 'vi';
  beforeLoad?: (dom: JSDOM) => void;
}) {
  const html = opts.html ?? '<section id="settings"><h2>Models &amp; Usage</h2></section>';
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, {
    url: 'http://127.0.0.1:54321/settings',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  openWindows.push(dom);
  await new Promise<void>((done) => dom.window.addEventListener('DOMContentLoaded', () => done(), { once: true }));
  if (opts.language) {
    dom.window.localStorage.setItem(
      'agy_custom_models_ui_prefs_v1',
      JSON.stringify({ showConfig: true, showDisabled: true, collapsedGroups: [], language: opts.language }),
    );
  }
  opts.beforeLoad?.(dom);

  let models = structuredClone(opts.models ?? CUSTOM_MODELS);
  let groupsConfig: PickerGroupsConfig = structuredClone(opts.groupsConfig ?? { schemaVersion: 1, groups: [] });
  let groupsRevision = 'rev-1';
  let saveSeq = 1;

  const calls: Array<{ channel: string; args: unknown[] }> = [];
  const handlers: Record<string, (...args: unknown[]) => unknown> = {
    'storage:get-custom-models': () => structuredClone(models),
    'storage:get-provider-presets': () => PRESETS,
    'storage:save-custom-model': (rawEntry) => {
      const entry = (rawEntry ?? {}) as Record<string, unknown>;
      const idx = models.findIndex((m) => m.name === (entry.originalName || entry.name));
      if (idx < 0) models.push(structuredClone(entry));
      else models[idx] = structuredClone(entry);
      return { success: true };
    },
    'storage:set-model-reasoning-effort': (rawTarget, effort) => {
      const target = rawTarget as { name?: unknown } | undefined;
      const found = models.find((m) => m.name === target?.name);
      if (!found) return { success: false, error: 'Model not found' };
      if (effort) found.reasoningEffort = effort;
      else delete found.reasoningEffort;
      return { success: true };
    },
    'storage:get-picker-groups': () => ({
      success: true,
      config: structuredClone(groupsConfig),
      configSource: groupsConfig.groups.length ? 'file' : 'default',
      revision: groupsRevision,
    }),
    'storage:save-picker-groups': (nextConfig, expectedRevision) => {
      if (expectedRevision !== undefined && expectedRevision !== groupsRevision) {
        return {
          success: false,
          statusCode: 409,
          error: 'Picker groups changed externally. Reload before saving.',
          revision: groupsRevision,
        };
      }
      groupsConfig = structuredClone((nextConfig as PickerGroupsConfig | undefined) ?? { schemaVersion: 1, groups: [] });
      groupsRevision = `rev-${++saveSeq}`;
      return {
        success: true,
        config: structuredClone(groupsConfig),
        configSource: 'file',
        revision: groupsRevision,
      };
    },
    'storage:get-orchestrator-roles': () => ({
      success: true,
      config: {},
      source: 'default',
      effective: { orchestrators: [], executors: [] },
    }),
    'storage:get-gateway': () => ({ url: '', token: '', dashboardUrl: '' }),
    'storage:sync-gateway-models': () => ({
      success: true,
      status: 'skipped',
      added: 0,
      updated: 0,
      removed: 0,
      skippedCollisions: 0,
      count: 0,
      changed: false,
    }),
    'storage:check-upstream-update': () => ({ success: true, upToDate: true }),
    'storage:get-diagnostics': () => ({
      success: true,
      active: 0,
      capacity: 200,
      summary: { requests: 0, succeeded: 0, failed: 0, cancelled: 0, measuredRequests: 0 },
      recentModels: [],
      requests: [],
    }),
  };

  const ipcRenderer = {
    invoke: vi.fn(async (channel: string, ...args: unknown[]) => {
      calls.push({ channel, args });
      if (!(channel in handlers)) return { success: true };
      return handlers[channel](...args);
    }),
  };

  const vmContext = dom.getInternalVMContext();
  runInContext(
    `(function(require, module, exports){ ${preload}\n})`,
    vmContext,
    { filename: 'overlay.js' },
  )(
    (id: string) => {
      if (id === 'electron') return { ipcRenderer };
      throw new Error(`Unexpected require: ${id}`);
    },
    { exports: {} },
    {},
  );
  dom.window.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  await settle();
  await new Promise<void>((done) => setTimeout(done, 40));

  return {
    dom,
    window: dom.window,
    document: dom.window.document,
    calls,
    setHandler: (channel: string, fn: (...args: unknown[]) => unknown) => {
      handlers[channel] = fn;
    },
    getGroupsConfig: () => structuredClone(groupsConfig),
    setGroupsConfig: (next: PickerGroupsConfig, rev?: string) => {
      groupsConfig = structuredClone(next);
      if (rev) groupsRevision = rev;
    },
  };
}

function buildPrimaryModelMenuHtml(opts: { selectedRowId?: string } = {}): string {
  const selected = opts.selectedRowId ?? 'row-neon';
  const ariaChecked = (id: string) => (selected === id ? ' aria-checked="true"' : ' aria-checked="false"');
  const checkSvg = (id: string) =>
    selected === id
      ? '<span data-testid="menu-item-check" class="ml-auto shrink-0"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></span>'
      : '';
  const chevronSvg = '<svg class="native-chevron" width="14" height="14" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>';

  return `
    <button id="composer-model-trigger" data-testid="model-selector-trigger" aria-expanded="true" aria-controls="primary-model-menu">
      <span class="whitespace-nowrap">Gemini 4 Neon</span>
    </button>
    <div id="primary-model-menu" role="menu" data-open="" aria-labelledby="composer-model-trigger" class="agy-overlay surface-glass">
      <div class="flex items-center justify-between">
        <div>Model</div>
        <button data-testid="model-selector-header-refresh" type="button">Refresh</button>
      </div>
      <div id="primary-model-rows" class="flex flex-col gap-px">
        <div id="row-neon" role="menuitem" aria-haspopup="menu"${ariaChecked('row-neon')} data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
          <img data-icon="" data-testid="model-selector-icon" src="data:image/svg+xml,<svg/>" width="14" height="14" />
          <span data-testid="model-selector-effort-group">Gemini 4 Neon</span>
          <span class="shrink-0 opacity-70 text-sm">Extra High</span>
          ${checkSvg('row-neon') || chevronSvg}
        </div>
        <div id="row-carbon" role="menuitem" aria-haspopup="menu"${ariaChecked('row-carbon')} data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
          <img data-icon="" data-testid="model-selector-icon" src="data:image/svg+xml,<svg/>" width="14" height="14" />
          <span data-testid="model-selector-effort-group">Gemini 4 Carbon</span>
          <span class="shrink-0 opacity-70 text-sm">Medium</span>
          ${checkSvg('row-carbon') || chevronSvg}
        </div>
        <div id="row-orch" role="menuitem" aria-haspopup="menu" data-testid="model-selector-orchestrator" data-model-label="Orchestrator" class="flex items-center gap-1.5">
          <span data-icon="" aria-hidden="true" style="width:14px;height:14px" class="inline-block shrink-0"></span>
          <span>Orchestrator</span>
          <span data-testid="model-selector-orchestrator-model" class="opacity-70">Gemini 4 Neon Extra High</span>
          ${chevronSvg}
        </div>
        <div id="row-claude-opus" role="menuitem" aria-haspopup="menu"${ariaChecked('row-claude-opus')} data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
          <img data-icon="" data-testid="model-selector-icon" src="data:image/svg+xml,<svg/>" width="14" height="14" />
          <span data-testid="model-selector-effort-group">Claude Opus 5.5</span>
          <span class="shrink-0 opacity-70 text-sm">Medium</span>
          ${checkSvg('row-claude-opus') || chevronSvg}
        </div>
        <div id="row-codex" role="menuitem"${ariaChecked('row-codex')} data-model="models/codex-5-4" class="flex items-center gap-1.5">
          <span>Codex 5.4</span>
          ${checkSvg('row-codex')}
        </div>
        <div id="row-deepseek" role="menuitem"${ariaChecked('row-deepseek')} data-model="models/deepseek-v3" class="flex items-center gap-1.5">
          <span>DeepSeek V3</span>
          ${checkSvg('row-deepseek')}
        </div>
        <div id="row-qwen" role="menuitem"${ariaChecked('row-qwen')} data-model="models/qwen-coder" class="flex items-center gap-1.5">
          <span>Qwen Coder</span>
          ${checkSvg('row-qwen')}
        </div>
      </div>
      <div class="border-t">
        <button data-testid="model-selector-add-custom-model" type="button">Add custom model</button>
        <div data-testid="model-selector-view-usage" role="menuitem">View usage</div>
      </div>
    </div>
  `;
}

function visibleRowIdsAndGroupNames(rowsContainer: HTMLElement): string[] {
  return Array.from(rowsContainer.children)
    .filter((child): child is HTMLElement => {
      if (!(child instanceof rowsContainer.ownerDocument.defaultView!.HTMLElement)) return false;
      return child.style.display !== 'none';
    })
    .map((el) =>
      el.classList.contains('agy-picker-group-row')
        ? `group:${el.dataset.agyPickerGroupId}`
        : el.id,
    );
}

describe('Picker Model Groups — Icons & Primary Model Picker Menu (Tasks 2 & 3)', () => {
  it('places group rows strictly after ungrouped built-in/Orchestrator rows and before ungrouped custom rows, hiding empty groups', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-claude-opus' }),
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'coding',
            name: 'Coding',
            icon: 'code',
            members: ['native:Claude Opus 5.5', 'custom:models/codex-5-4'],
          },
          {
            id: 'empty-group',
            name: 'Empty Group',
            icon: 'folder',
            members: ['custom:models/non-existent'],
          },
          {
            id: 'fast',
            name: 'Fast Local',
            icon: 'bolt',
            members: ['custom:models/deepseek-v3'],
          },
        ],
      },
    });

    const rowsContainer = f.document.getElementById('primary-model-rows')!;
    await vi.waitFor(() => {
      expect(rowsContainer.querySelectorAll('.agy-picker-group-row').length).toBe(2);
    });

    // Ungrouped built-ins (Neon, Carbon, Orchestrator) first -> Groups (coding, fast) -> Ungrouped custom (Qwen)
    expect(visibleRowIdsAndGroupNames(rowsContainer)).toEqual([
      'row-neon',
      'row-carbon',
      'row-orch',
      'group:coding',
      'group:fast',
      'row-qwen',
    ]);

    // Grouped real rows are folder-hidden while search is empty
    expect(f.document.getElementById('row-claude-opus')!.style.display).toBe('none');
    expect(f.document.getElementById('row-codex')!.style.display).toBe('none');
    expect(f.document.getElementById('row-deepseek')!.style.display).toBe('none');
    // 2.41.1 action buttons & View usage are untouched
    expect(f.document.querySelector('[data-testid="model-selector-header-refresh"]')).not.toBeNull();
    expect(f.document.querySelector('[data-testid="model-selector-add-custom-model"]')).not.toBeNull();
    expect(f.document.querySelector('[data-testid="model-selector-view-usage"]')).not.toBeNull();
  });

  it('places group rows above ungrouped custom rows when all built-in rows are grouped and no Orchestrator row exists', async () => {
    const html = buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }).replace(
      /<div id="row-orch"[\s\S]*?<\/div>\s*(?=<div id="row-claude-opus")/,
      '',
    );
    const f = await createPickerFixture({
      html,
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'all-native',
            name: 'Built-ins',
            icon: 'layers',
            members: ['native:Gemini 4 Neon', 'native:Gemini 4 Carbon', 'native:Claude Opus 5.5'],
          },
        ],
      },
    });

    const rowsContainer = f.document.getElementById('primary-model-rows')!;
    await vi.waitFor(() => {
      expect(rowsContainer.querySelectorAll('.agy-picker-group-row').length).toBe(1);
    });
    expect(visibleRowIdsAndGroupNames(rowsContainer)).toEqual([
      'group:all-native',
      'row-codex',
      'row-deepseek',
      'row-qwen',
    ]);
  });

  it('renders distinct Material Symbols 14px group icons (never the 5-dot custom model icon) and shows active member summary inline', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-claude-opus' }),
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'coding',
            name: 'Coding',
            icon: 'code',
            members: ['native:Claude Opus 5.5', 'custom:models/codex-5-4'],
          },
          {
            id: 'fast',
            name: 'Fast Local',
            icon: 'layers',
            members: ['custom:models/deepseek-v3'],
          },
        ],
      },
    });

    const codingGroup = await vi.waitFor(() => {
      const el = f.document.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="coding"]');
      if (!el) throw new Error('Group row not mounted');
      return el;
    });

    // Distinct 14px bespoke multi-color gradient emblem (24x24 viewBox, linearGradient stops, NOT 5-dot custom icon)
    const iconWrap = codingGroup.querySelector<HTMLElement>('.agy-group-row-icon')!;
    expect(iconWrap).not.toBeNull();
    expect(codingGroup.querySelector('.agy-custom-model-icon')).toBeNull();
    const svg = iconWrap.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.querySelectorAll('linearGradient').length).toBeGreaterThanOrEqual(2);
    expect(svg.querySelectorAll('circle').length).toBe(0);
    expect(svg.querySelectorAll('path').length).toBeGreaterThanOrEqual(3);
    expect(iconWrap.dataset.groupIcon).toBe('code');
    expect(iconWrap.dataset.groupColor).toBe('auto');

    // Active member summary dimmed inline matching Orchestrator row style
    expect(codingGroup.dataset.selected).toBe('true');
    const summary = codingGroup.querySelector<HTMLElement>('.agy-group-row-summary')!;
    expect(summary).not.toBeNull();
    expect(summary.textContent?.trim()).toBe('Claude Opus 5.5 Medium');

    // Inactive never-used group stays unselected (not bold/highlighted), shows its first model inline, and uses its own colorful icon (layers -> Prism Stack)
    const fastGroup = f.document.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="fast"]')!;
    expect(fastGroup.dataset.selected).toBeUndefined();
    expect(fastGroup.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('DeepSeek V3');
    expect(fastGroup.querySelector<HTMLElement>('.agy-group-row-icon')?.dataset.groupIcon).toBe('layers');
    expect(fastGroup.querySelector('svg path')?.getAttribute('d')).not.toBe(
      svg.querySelector('path')?.getAttribute('d'),
    );
    expect(PICKER_GROUP_ICON_IDS.length).toBe(12);
    expect(PICKER_GROUP_COLOR_IDS.length).toBe(7);
  });

  it('opens Antigravity-native flyout on hover/click/ArrowRight, displays member icons & efforts, and delegates click to real row', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-claude-opus' }),
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'coding',
            name: 'Coding',
            icon: 'terminal',
            members: ['native:Claude Opus 5.5', 'custom:models/codex-5-4'],
          },
        ],
      },
    });

    const codingGroup = await vi.waitFor(() => {
      const el = f.document.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="coding"]');
      if (!el) throw new Error('Group row not mounted');
      return el;
    });

    // Hover opens flyout after 100ms intent delay
    codingGroup.dispatchEvent(new f.window.MouseEvent('mouseenter', { bubbles: true }));
    const panel = await vi.waitFor(
      () => {
        const el = f.document.querySelector<HTMLElement>('.agy-picker-group-panel');
        if (!el) throw new Error('Flyout not open');
        return el;
      },
      { timeout: 600, interval: 10 },
    );

    expect(panel.classList.contains('agy-overlay')).toBe(true);
    expect(panel.classList.contains('surface-glass')).toBe(true);
    expect(panel.classList.contains('animate-slideIn')).toBe(true);
    expect(codingGroup.getAttribute('aria-expanded')).toBe('true');

    const members = Array.from(panel.querySelectorAll<HTMLElement>('.agy-picker-group-member'));
    expect(members.length).toBe(2);
    expect(members[0].textContent).toContain('Claude Opus 5.5');
    expect(members[0].textContent).toContain('Medium');
    expect(members[0].getAttribute('aria-checked')).toBe('true');
    expect(members[0].querySelector('img[data-icon], svg')).not.toBeNull();

    expect(members[1].textContent).toContain('Codex 5.4');
    expect(members[1].textContent).toContain('High');
    expect(members[1].querySelector('.agy-custom-model-icon')).not.toBeNull();

    // Clicking a member closes flyout and delegates to underlying real row
    const realCodex = f.document.getElementById('row-codex')!;
    const realClickSpy = vi.fn();
    realCodex.addEventListener('click', realClickSpy);
    members[1].click();
    expect(realClickSpy).toHaveBeenCalledTimes(1);
    expect(f.document.querySelector('.agy-picker-group-panel')).toBeNull();

    // Keyboard ArrowRight reopens flyout and focuses first member; Escape closes and returns focus
    codingGroup.focus();
    codingGroup.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const reopened = f.document.querySelector<HTMLElement>('.agy-picker-group-panel');
    expect(reopened).not.toBeNull();
    expect(reopened!.contains(f.document.activeElement)).toBe(true);

    reopened!.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(f.document.querySelector('.agy-picker-group-panel')).toBeNull();
    expect(f.document.activeElement).toBe(codingGroup);
  });

  it('cascades custom model Thinking Effort panel from inside a group flyout without closing the group flyout', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }),
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'coding',
            name: 'Coding',
            icon: 'code',
            members: ['custom:models/codex-5-4'],
          },
        ],
      },
    });

    const codingGroup = await vi.waitFor(() => {
      const el = f.document.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="coding"]');
      if (!el) throw new Error('Group row not mounted');
      return el;
    });
    codingGroup.click();

    const groupPanel = f.document.querySelector<HTMLElement>('.agy-picker-group-panel')!;
    expect(groupPanel).not.toBeNull();
    const codexMember = groupPanel.querySelector<HTMLElement>('.agy-picker-group-member')!;
    const effortTrigger = codexMember.querySelector<HTMLElement>('.agy-reasoning-trigger')!;
    expect(effortTrigger).not.toBeNull();

    // Clicking effort chevron opens .agy-reasoning-panel while keeping .agy-picker-group-panel open
    effortTrigger.click();
    const effortPanel = f.document.querySelector<HTMLElement>('.agy-reasoning-panel')!;
    expect(effortPanel).not.toBeNull();
    expect(f.document.querySelector('.agy-picker-group-panel')).toBe(groupPanel);

    // Selecting 'xhigh' saves reasoning effort and triggers underlying real row click
    const realCodex = f.document.getElementById('row-codex')!;
    const realClickSpy = vi.fn();
    realCodex.addEventListener('click', realClickSpy);
    const xhighBtn = effortPanel.querySelector<HTMLButtonElement>('.agy-reasoning-option[data-effort="xhigh"]')!;
    expect(xhighBtn).not.toBeNull();
    xhighBtn.click();

    await vi.waitFor(() => {
      expect(
        f.calls.some((c) => c.channel === 'storage:set-model-reasoning-effort' && c.args[1] === 'xhigh'),
      ).toBe(true);
      expect(realClickSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('reveals matching grouped models flat when searching by model name OR group name, and restores folder view when cleared', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }),
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'coding',
            name: 'Coding Suite',
            icon: 'code',
            members: ['native:Claude Opus 5.5', 'custom:models/codex-5-4'],
          },
        ],
      },
    });

    const rowsContainer = f.document.getElementById('primary-model-rows')!;
    await vi.waitFor(() => {
      expect(rowsContainer.querySelectorAll('.agy-picker-group-row').length).toBe(1);
    });

    const searchInput = f.document.querySelector<HTMLInputElement>('.agy-model-search-input')!;
    expect(searchInput).not.toBeNull();

    // 1. Search by model name inside a group
    searchInput.value = 'codex';
    searchInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    expect(rowsContainer.querySelectorAll('.agy-picker-group-row').length).toBe(0);
    expect(visibleRowIdsAndGroupNames(rowsContainer)).toEqual(['row-codex']);

    // Pressing Enter selects the flat matched row directly
    const codexClick = vi.fn();
    f.document.getElementById('row-codex')!.addEventListener('click', codexClick);
    searchInput.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(codexClick).toHaveBeenCalledTimes(1);

    // 2. Search by group name reveals ALL members of that group flat
    searchInput.value = 'coding suite';
    searchInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    expect(rowsContainer.querySelectorAll('.agy-picker-group-row').length).toBe(0);
    expect(visibleRowIdsAndGroupNames(rowsContainer)).toEqual(['row-claude-opus', 'row-codex']);

    // 3. Clearing search restores folder-grouped view
    searchInput.value = '';
    searchInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    expect(visibleRowIdsAndGroupNames(rowsContainer)).toEqual([
      'row-neon',
      'row-carbon',
      'row-orch',
      'group:coding',
      'row-deepseek',
      'row-qwen',
    ]);
  });

  it('never groups secondary Orchestrator or role picker menus, and restores all hidden rows cleanly when menu closes', async () => {
    const secondaryHtml = `
      ${buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' })}
      <div id="orch-submenu" role="menu" data-open="" data-nested="" aria-labelledby="row-orch">
        <div id="orch-sub-claude" role="menuitem" data-testid="orchestrator-picker-row">
          <span>Claude Opus 5.5</span>
          <span class="opacity-70">Medium</span>
        </div>
        <div id="orch-sub-codex" role="menuitem" data-testid="orchestrator-picker-row" data-model="models/codex-5-4">
          <span>Codex 5.4</span>
        </div>
      </div>
    `;
    const f = await createPickerFixture({
      html: secondaryHtml,
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'coding',
            name: 'Coding',
            icon: 'code',
            members: ['native:Claude Opus 5.5', 'custom:models/codex-5-4'],
          },
        ],
      },
    });

    await vi.waitFor(() => {
      expect(f.document.querySelectorAll('#primary-model-menu .agy-picker-group-row').length).toBe(1);
    });

    // Secondary Orchestrator submenu is strictly untouched
    const orchSubmenu = f.document.getElementById('orch-submenu')!;
    expect(orchSubmenu.querySelectorAll('.agy-picker-group-row').length).toBe(0);
    expect(f.document.getElementById('orch-sub-claude')!.style.display).not.toBe('none');
    expect(f.document.getElementById('orch-sub-codex')!.style.display).not.toBe('none');

    // Closing the primary menu cleans up group rows and restores hidden real rows
    const primaryMenu = f.document.getElementById('primary-model-menu')!;
    primaryMenu.setAttribute('data-state', 'closed');
    await vi.waitFor(() => {
      expect(primaryMenu.querySelectorAll('.agy-picker-group-row').length).toBe(0);
    });
    expect(f.document.getElementById('row-claude-opus')!.style.display).toBe('');
    expect(f.document.getElementById('row-codex')!.style.display).toBe('');
  });
});

describe('Picker Model Groups — Management Modal & Add/Edit Model Integration (Task 4)', () => {
  it('shows always-visible Model groups button in Settings header even when Configuration tools is toggled OFF', async () => {
    const f = await createPickerFixture({ language: 'en' });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    expect(manageBtn.textContent?.trim()).toBe('Model groups');
    expect(manageBtn.hidden).toBe(false);

    // Toggle Configuration tools switch OFF -> Model groups button must remain visible
    const configSwitch = f.document.getElementById('agy-toggle-config') as HTMLButtonElement;
    expect(configSwitch).not.toBeNull();
    configSwitch.click();
    expect(configSwitch.getAttribute('aria-checked')).toBe('false');
    expect(manageBtn.hidden).toBe(false);
    expect(manageBtn.closest('[hidden]')).toBeNull();

    // Clicking opens the Antigravity-native Model groups modal
    manageBtn.click();
    const modal = await vi.waitFor(() => {
      const overlay = f.document.querySelector<HTMLElement>('#agy-modal-overlay, .agy-modal-overlay');
      if (!overlay) throw new Error('Groups modal did not open');
      return overlay;
    });
    expect(modal.textContent).toContain('Model groups');
  });

  it('supports creating, renaming, switching icon, reordering, deleting, strict 1-group member move, adding built-in name, saving, and 409 conflict display', async () => {
    const f = await createPickerFixture({
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          { id: 'alpha', name: 'Alpha', icon: 'layers', members: ['custom:models/codex-5-4'] },
          { id: 'beta', name: 'Beta', icon: 'bolt', members: ['native:Gemini 4 Neon'] },
        ],
      },
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();

    const newBtn = await vi.waitFor(() => {
      expect(f.document.querySelectorAll('.agy-groups-list-item').length).toBe(2);
      const btn = f.document.getElementById('agy-groups-new-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
      return btn;
    });

    // Create a new group
    newBtn.click();
    expect(f.document.querySelectorAll('.agy-groups-list-item').length).toBe(3);

    // Rename new group and pick 'code' icon
    const nameInput = f.document.getElementById('agy-group-name-input') as HTMLInputElement;
    nameInput.value = 'Coding';
    nameInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));

    const codeIconBtn = f.document.querySelector<HTMLButtonElement>('.agy-icon-choice[data-icon-id="code"]')!;
    expect(codeIconBtn).not.toBeNull();
    codeIconBtn.click();
    expect(codeIconBtn.getAttribute('aria-checked')).toBe('true');

    // Toggle custom:models/codex-5-4 (currently in Alpha) -> moves cleanly into Coding (strict 1-group)
    const codexCheck = f.document.querySelector<HTMLInputElement>(
      'input[type="checkbox"][data-member-key="custom:models/codex-5-4"]',
    )!;
    expect(codexCheck).not.toBeNull();
    expect(codexCheck.checked).toBe(false);
    codexCheck.checked = true;
    codexCheck.dispatchEvent(new f.window.Event('change', { bubbles: true }));

    // Add a custom built-in model name directly into Coding
    const nativeInput = f.document.getElementById('agy-group-add-native-input') as HTMLInputElement;
    const nativeAddBtn = f.document.getElementById('agy-group-add-native-btn') as HTMLButtonElement;
    nativeInput.value = 'Gemini 4 Argon';
    nativeAddBtn.click();
    expect(
      f.document.querySelector<HTMLInputElement>('input[type="checkbox"][data-member-key="native:Gemini 4 Argon"]')
        ?.checked,
    ).toBe(true);

    // Move Coding up once (from index 2 -> index 1) and delete Beta (now at index 2)
    const codingItem = Array.from(f.document.querySelectorAll<HTMLElement>('.agy-groups-list-item')).find(
      (el) => el.dataset.active === 'true',
    )!;
    codingItem.querySelector<HTMLButtonElement>('button[data-action="move-up"]')!.click();
    const listItemsAfterMove = Array.from(f.document.querySelectorAll<HTMLElement>('.agy-groups-list-item'));
    expect(listItemsAfterMove[1].querySelector('.agy-groups-list-name')?.textContent).toBe('Coding');

    listItemsAfterMove[2].querySelector<HTMLButtonElement>('button[data-action="delete"]')!.click();
    expect(f.document.querySelectorAll('.agy-groups-list-item').length).toBe(2);

    // Simulate external revision change -> 409 conflict stays open and shows error
    f.setGroupsConfig(f.getGroupsConfig(), 'rev-stale-conflict');
    const saveBtn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement;
    saveBtn.click();
    await vi.waitFor(() => {
      const statusEl = f.document.querySelector<HTMLElement>('.agy-modal-card .agy-status.agy-error');
      expect(statusEl?.textContent).toContain('changed externally');
    });
    // Modal stayed open on 409
    expect(f.document.getElementById('agy-groups-save-btn')).not.toBeNull();

    // Restore matching revision and save cleanly
    f.setGroupsConfig(f.getGroupsConfig(), 'rev-1');
    saveBtn.click();
    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
    });

    const saved = f.getGroupsConfig();
    expect(saved.groups.map((g) => ({ name: g.name, icon: g.icon, members: g.members }))).toEqual([
      { name: 'Alpha', icon: 'layers', members: [] },
      { name: 'Coding', icon: 'code', members: ['custom:models/codex-5-4', 'native:Gemini 4 Argon'] },
    ]);
  });

  it('auto-groups ungrouped enabled custom models by provider without stealing already-grouped models', async () => {
    const f = await createPickerFixture({
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [{ id: 'custom-fav', name: 'Favorites', icon: 'star', members: ['custom:models/codex-5-4'] }],
      },
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();

    const autoBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-auto-provider-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Auto-group button still loading');
      return btn;
    });

    autoBtn.click();
    f.document.getElementById('agy-groups-save-btn')!.click();

    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
    });

    const saved = f.getGroupsConfig();
    // Favorites kept codex-5-4; DeepSeek (openai) and Qwen (ollama) got provider groups
    expect(saved.groups.find((g) => g.name === 'Favorites')?.members).toEqual(['custom:models/codex-5-4']);
    expect(saved.groups.find((g) => g.name === 'OpenAI')?.members).toEqual(['custom:models/deepseek-v3']);
    expect(saved.groups.find((g) => g.name === 'Ollama')?.members).toEqual(['custom:models/qwen-coder']);
  });

  it('integrates Picker group select and stacked Manage groups modal into Add/Edit Model modal and syncs assignment on save', async () => {
    const f = await createPickerFixture({
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          { id: 'coding', name: 'Coding', icon: 'code', members: ['custom:models/codex-5-4'] },
          { id: 'fast', name: 'Fast', icon: 'bolt', members: [] },
        ],
      },
    });

    // Open Edit modal for Codex 5.4
    const editBtn = await vi.waitFor(() => {
      const row = Array.from(f.document.querySelectorAll<HTMLElement>('#agy-custom-models-content [data-model-name]')).find(
        (el) => el.dataset.modelName === 'models/codex-5-4',
      );
      const btn = row?.querySelector<HTMLButtonElement>('button[data-action="edit"], .agy-btn-edit') ||
        Array.from(row?.querySelectorAll<HTMLButtonElement>('button') || []).find((b) => b.textContent?.trim() === 'Edit');
      if (!btn) throw new Error('Edit button not ready');
      return btn;
    });
    editBtn.click();

    const groupSelect = await vi.waitFor(() => {
      const el = f.document.getElementById('agy-model-picker-group') as HTMLSelectElement | null;
      if (!el || el.options.length < 3) throw new Error('Picker group select not populated');
      return el;
    });
    expect(groupSelect.value).toBe('coding');

    // Open stacked Manage groups modal from inside Edit Model modal
    const stackedManageBtn = f.document.getElementById('agy-model-manage-groups') as HTMLButtonElement;
    expect(stackedManageBtn).not.toBeNull();
    stackedManageBtn.click();

    const stackedNewBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-new-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Stacked modal still loading');
      return btn;
    });
    // Both modals exist stacked simultaneously
    expect(f.document.querySelectorAll('#agy-modal-overlay, .agy-modal-overlay').length).toBeGreaterThanOrEqual(2);

    // Create a 'Research' group in the stacked modal and save
    stackedNewBtn.click();
    const stackedNameInput = f.document.getElementById('agy-group-name-input') as HTMLInputElement;
    stackedNameInput.value = 'Research';
    stackedNameInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    f.document.getElementById('agy-groups-save-btn')!.click();

    // Stacked modal closes; Edit Model modal stays open and its dropdown now includes 'Research'
    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
      const opts = Array.from(groupSelect.options).map((o) => o.textContent?.trim());
      expect(opts).toContain('Research');
    });

    // Reassign Codex 5.4 to 'Research' and click Save model
    const researchOpt = Array.from(groupSelect.options).find((o) => o.textContent?.trim() === 'Research')!;
    groupSelect.value = researchOpt.value;
    groupSelect.dispatchEvent(new f.window.Event('change', { bubbles: true }));

    const saveModelBtn = Array.from(f.document.querySelectorAll<HTMLButtonElement>('.agy-modal-foot button')).find(
      (b) => b.textContent?.trim() === 'Save model',
    )!;
    saveModelBtn.click();

    await vi.waitFor(() => {
      const saved = f.getGroupsConfig();
      const coding = saved.groups.find((g) => g.id === 'coding');
      const research = saved.groups.find((g) => g.name === 'Research');
      expect(coding?.members).not.toContain('custom:models/codex-5-4');
      expect(research?.members).toContain('custom:models/codex-5-4');
    });
  });

  it('live-switches EN <-> VI locale in the Settings button, Model groups modal, and Add/Edit Picker group field', async () => {
    const f = await createPickerFixture({
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [{ id: 'coding', name: 'Coding', icon: 'code', members: [] }],
      },
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    expect(manageBtn.textContent?.trim()).toBe('Model groups');

    // Switch language selector to Vietnamese
    const langSelect = f.document.getElementById('agy-ui-language') as HTMLSelectElement;
    langSelect.value = 'vi';
    langSelect.dispatchEvent(new f.window.Event('change', { bubbles: true }));

    expect(manageBtn.textContent?.trim()).toBe('Nhóm mô hình');

    // Open modal in Vietnamese
    manageBtn.click();
    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).not.toBeNull();
    });
    expect(f.document.getElementById('agy-groups-new-btn')?.textContent?.trim()).toBe('Nhóm mới');
    expect(f.document.getElementById('agy-groups-auto-provider-btn')?.textContent?.trim()).toBe(
      'Tạo theo nhà cung cấp',
    );
    expect(f.document.getElementById('agy-groups-save-btn')?.textContent?.trim()).toBe('Lưu nhóm');
  });

  it('does not poison knownNativeLabels or localStorage on cold start when groups resolve before custom models', async () => {
    let releaseModels!: (value: unknown) => void;
    const delayedModels = new Promise((resolve) => {
      releaseModels = resolve;
    });
    // Plain custom row WITHOUT data-model attribute (matched solely by label once custom models load)
    const html = buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }).replace(
      'data-model="models/codex-5-4"',
      '',
    );
    const f = await createPickerFixture({
      html,
      groupsConfig: {
        schemaVersion: 1,
        groups: [{ id: 'coding', name: 'Coding', icon: 'code', members: ['custom:models/codex-5-4'] }],
      },
      beforeLoad: (dom) => {
        dom.window.sessionStorage.clear();
        dom.window.localStorage.removeItem('agy_known_native_models_v1');
      },
    });
    // Re-test with a fresh fixture where storage:get-custom-models is explicitly delayed behind storage:get-picker-groups
    f.dom.window.dispatchEvent(new f.dom.window.Event('pagehide'));
    const dom = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, {
      url: 'http://127.0.0.1:54321/settings',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    openWindows.push(dom);
    await new Promise<void>((done) => dom.window.addEventListener('DOMContentLoaded', () => done(), { once: true }));
    const ipcRenderer = {
      invoke: vi.fn(async (channel: string) => {
        if (channel === 'storage:get-custom-models') return delayedModels;
        if (channel === 'storage:get-provider-presets') return PRESETS;
        if (channel === 'storage:get-picker-groups') {
          return {
            success: true,
            config: {
              schemaVersion: 1,
              groups: [{ id: 'coding', name: 'Coding', icon: 'code', members: ['custom:models/codex-5-4'] }],
            },
            configSource: 'file',
            revision: 'rev-cold',
          };
        }
        return { success: true };
      }),
    };
    runInContext(`(function(require, module, exports){ ${preload}\n})`, dom.getInternalVMContext(), {
      filename: 'overlay.js',
    })((id: string) => {
      if (id === 'electron') return { ipcRenderer };
      throw new Error(`Unexpected require: ${id}`);
    }, { exports: {} }, {});
    dom.window.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    // Let storage:get-picker-groups resolve while storage:get-custom-models is still pending
    await new Promise<void>((done) => setTimeout(done, 50));

    // localStorage must NOT contain the custom model label 'Codex 5.4'
    const storedNative = dom.window.localStorage.getItem('agy_known_native_models_v1') || '';
    expect(storedNative).not.toContain('Codex 5.4');

    // Now resolve custom models -> Codex 5.4 must still be recognized as custom & grouped!
    releaseModels(structuredClone(CUSTOM_MODELS));
    await vi.waitFor(() => {
      const grp = dom.window.document.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="coding"]');
      if (!grp) throw new Error('Coding group not mounted after custom models loaded');
      expect(dom.window.document.getElementById('row-codex')!.style.display).toBe('none');
    });
  });

  it('recovers from corrupt-fallback by omitting expectedRevision on save, and keeps Save disabled when initial load fails', async () => {
    const f = await createPickerFixture({ language: 'en' });
    // 1. Simulate corrupt-fallback from backend
    let lastSaveExpectedRev: unknown = 'UNSET';
    f.setHandler('storage:get-picker-groups', () => ({
      success: true,
      config: { schemaVersion: 1, groups: [] },
      configSource: 'corrupt-fallback',
      revision: 'deadbeef'.repeat(8),
    }));
    f.setHandler('storage:save-picker-groups', (cfg, expectedRevision) => {
      lastSaveExpectedRev = expectedRevision;
      if (expectedRevision !== undefined) {
        return { success: false, statusCode: 409, error: 'Corrupt file conflict' };
      }
      return { success: true, config: cfg, configSource: 'file', revision: 'rev-recovered' };
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();

    const saveBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Save not ready');
      return btn;
    });
    saveBtn.click();
    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
    });
    expect(lastSaveExpectedRev).toBeUndefined();

    // 2. Simulate IPC load failure envelope -> Save / New / Auto buttons must remain disabled
    f.setHandler('storage:get-picker-groups', () => ({
      success: false,
      error: 'Simulated storage read error',
    }));
    manageBtn.click();
    await vi.waitFor(() => {
      const statusEl = f.document.querySelector<HTMLElement>('.agy-modal-card .agy-status.agy-error');
      expect(statusEl?.textContent).toContain('Simulated storage read error');
    });
    expect((f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement).disabled).toBe(true);
    expect((f.document.getElementById('agy-groups-new-btn') as HTMLButtonElement).disabled).toBe(true);
    expect((f.document.getElementById('agy-groups-auto-provider-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('matches native: members case-insensitively in picker & modal, detects data-checked/text-foreground selection, and preserves focus when all built-ins are grouped', async () => {
    const html = buildPrimaryModelMenuHtml({ selectedRowId: 'none' })
      .replace(/<div id="row-orch"[\s\S]*?<\/div>\s*(?=<div id="row-claude-opus")/, '')
      .replace(
        '<div id="row-claude-opus" role="menuitem" aria-haspopup="menu" aria-checked="false"',
        '<div id="row-claude-opus" role="menuitem" aria-haspopup="menu" data-checked="" class="text-foreground"',
      );
    const f = await createPickerFixture({
      html,
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'native-mix',
            name: 'Native Mix',
            icon: 'layers',
            members: ['native:gemini 4 neon', 'native:gemini 4 carbon', 'native:claude opus 5.5'],
          },
        ],
      },
    });

    const grpRow = await vi.waitFor(() => {
      const el = f.document.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="native-mix"]');
      if (!el) throw new Error('Group row not mounted');
      return el;
    });
    // Case-insensitive native: match + data-checked/text-foreground active detection!
    expect(grpRow.dataset.selected).toBe('true');
    expect(grpRow.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('Claude Opus 5.5 Medium');

    // Focus group row and trigger a DOM mutation inside menu -> idempotent anchor check must preserve focus!
    grpRow.focus();
    expect(f.document.activeElement).toBe(grpRow);
    const probeSpan = f.document.createElement('span');
    f.document.getElementById('row-qwen')!.append(probeSpan);
    await new Promise<void>((done) => setTimeout(done, 40));
    expect(f.document.activeElement).toBe(grpRow);
  });

  it('deduplicates case-insensitive native names in modal and normalizes unprefixed model IDs on Add Model save', async () => {
    const f = await createPickerFixture({
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          { id: 'g1', name: 'Group One', icon: 'layers', members: ['native:Gemini 4 Neon'] },
          { id: 'g2', name: 'Group Two', icon: 'code', members: [] },
        ],
      },
    });

    // 1. In modal, typing lowercase 'gemini 4 neon' into Group Two moves existing native:Gemini 4 Neon cleanly without duplicate
    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();
    await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
    });
    const g2Btn = Array.from(f.document.querySelectorAll<HTMLElement>('.agy-groups-list-item')).find(
      (el) => el.dataset.groupId === 'g2',
    )!.querySelector<HTMLButtonElement>('.agy-groups-list-select')!;
    g2Btn.click();

    const addNativeInput = f.document.getElementById('agy-group-add-native-input') as HTMLInputElement;
    addNativeInput.value = 'gemini 4 neon';
    f.document.getElementById('agy-group-add-native-btn')!.click();
    f.document.getElementById('agy-groups-save-btn')!.click();
    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
    });
    expect(f.getGroupsConfig().groups.find((g) => g.id === 'g1')?.members).toEqual([]);
    expect(f.getGroupsConfig().groups.find((g) => g.id === 'g2')?.members).toEqual(['native:Gemini 4 Neon']);

    // 2. Add Model with unprefixed Config ID ('my-fast-gpt') + group 'g2' -> saves canonical 'custom:models/my-fast-gpt'
    f.document.getElementById('agy-add-model')!.click();
    const modelIdInput = await vi.waitFor(() => {
      const el = f.document.getElementById('agy-model-id') as HTMLInputElement | null;
      if (!el) throw new Error('Add model modal did not open');
      return el;
    });
    const apiKeyInput = f.document.getElementById('agy-api-key') as HTMLInputElement;
    apiKeyInput.value = 'sk-test-key-123';
    modelIdInput.value = 'gpt-4o-mini';
    const configIdInput = f.document.getElementById('agy-model-name') as HTMLInputElement | null;
    if (configIdInput) configIdInput.value = 'my-fast-gpt';
    const groupSelect = f.document.getElementById('agy-model-picker-group') as HTMLSelectElement;
    groupSelect.value = 'g2';
    groupSelect.dispatchEvent(new f.window.Event('change', { bubbles: true }));

    const saveModelBtn = Array.from(f.document.querySelectorAll<HTMLButtonElement>('.agy-modal-foot button')).find(
      (b) => b.textContent?.trim() === 'Save model',
    )!;
    saveModelBtn.click();

    await vi.waitFor(() => {
      const g2Members = f.getGroupsConfig().groups.find((g) => g.id === 'g2')?.members || [];
      expect(g2Members.some((m) => m.startsWith('custom:models/'))).toBe(true);
    });
    const g2Members = f.getGroupsConfig().groups.find((g) => g.id === 'g2')?.members || [];
    expect(g2Members.every((m) => !m.startsWith('custom:') || m.startsWith('custom:models/'))).toBe(true);
  });

  it('opens XL no-blur modal with 12 bespoke icons, 6 color palettes, live mini preview, 5 filters, bulk actions, and O(1) zero-lag DOM updates', async () => {
    const f = await createPickerFixture({
      language: 'en',
      html: `<section id="settings"><h2>Models &amp; Usage</h2></section>${buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' })}`,
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          { id: 'ds', name: 'Deepseek custom', icon: 'star', members: ['custom:models/deepseek-v3'] },
        ],
      },
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();

    await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
    });

    // XL size + no-blur scrim class + CSS specificity verification (no blur on primary #agy-modal-overlay, 0 marginBottom on name label)
    const overlay = f.document.querySelector<HTMLElement>('#agy-modal-overlay, .agy-modal-overlay')!;
    const card = overlay.querySelector<HTMLElement>('.agy-modal-card')!;
    expect(overlay.classList.contains('agy-modal-no-blur')).toBe(true);
    expect(card.dataset.size).toBe('xl');
    const styleText = f.document.getElementById('agy-manager-style')?.textContent || '';
    expect(styleText).toContain('#agy-modal-overlay.agy-modal-no-blur,.agy-modal-overlay.agy-modal-no-blur{backdrop-filter:none');
    expect(styleText).toContain('#agy-modal-overlay .agy-groups-editor .agy-field,.agy-modal-overlay .agy-groups-editor .agy-field');
    expect(f.window.getComputedStyle(f.document.getElementById('agy-group-name-input')!.closest('label.agy-field')!).marginBottom).toBe('0px');

    // 12 bespoke icons & 7 color swatches rendered
    expect(f.document.querySelectorAll('.agy-icon-choice').length).toBe(12);
    expect(f.document.querySelectorAll('.agy-color-choice').length).toBe(7);

    // O(1) DOM identity check: typing group name must NOT recreate sidebar item node, and updates mini preview live
    const sidebarItemBefore = f.document.querySelector<HTMLElement>('.agy-groups-list-item[data-group-id="ds"]')!;
    const nameInput = f.document.getElementById('agy-group-name-input') as HTMLInputElement;
    nameInput.value = 'DeepSeek Pro';
    nameInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    expect(f.document.querySelector<HTMLElement>('.agy-groups-list-item[data-group-id="ds"]')).toBe(sidebarItemBefore);
    expect(sidebarItemBefore.querySelector('.agy-groups-list-name')?.textContent).toBe('DeepSeek Pro');
    expect(f.document.querySelector('#agy-groups-mini-preview .agy-groups-mini-preview-name')?.textContent).toBe(
      'DeepSeek Pro',
    );

    // Pick new 'flux' icon + 'ocean' gradient palette -> updates mini preview & sidebar icon live
    f.document.querySelector<HTMLButtonElement>('.agy-icon-choice[data-icon-id="flux"]')!.click();
    f.document.querySelector<HTMLButtonElement>('.agy-color-choice[data-color-id="ocean"]')!.click();
    const miniIconWrap = f.document.querySelector<HTMLElement>('#agy-groups-mini-preview .agy-group-row-icon')!;
    expect(miniIconWrap.dataset.groupIcon).toBe('flux');
    expect(miniIconWrap.dataset.groupColor).toBe('ocean');
    expect(miniIconWrap.querySelector('stop')?.getAttribute('stop-color')).toBe('#38BDF8');

    // O(1) DOM identity check: toggling a member checkbox must NOT rebuild the member row DOM node!
    const codexRowBefore = f.document
      .querySelector<HTMLInputElement>('input[data-member-key="custom:models/codex-5-4"]')!
      .closest<HTMLElement>('.agy-groups-member-row')!;
    const codexCheck = codexRowBefore.querySelector<HTMLInputElement>('input')!;
    codexCheck.checked = true;
    codexCheck.dispatchEvent(new f.window.Event('change', { bubbles: true }));
    expect(
      f.document
        .querySelector<HTMLInputElement>('input[data-member-key="custom:models/codex-5-4"]')!
        .closest('.agy-groups-member-row'),
    ).toBe(codexRowBefore);
    expect(codexRowBefore.dataset.checked).toBe('true');
    expect(sidebarItemBefore.querySelector('.agy-groups-list-count')?.textContent).toBe('2');

    // 5 filter pills: Selected -> shows exactly 2; Ungrouped -> excludes those 2; Clear all -> count becomes 0; Select filtered -> selects all visible
    f.document.querySelector<HTMLButtonElement>('.agy-groups-filter-pills button[data-filter="selected"]')!.click();
    expect(f.document.querySelectorAll('.agy-groups-member-row').length).toBe(2);

    f.document.querySelector<HTMLButtonElement>('.agy-groups-filter-pills button[data-filter="custom"]')!.click();
    f.document.getElementById('agy-groups-clear-group')!.click();
    expect(sidebarItemBefore.querySelector('.agy-groups-list-count')?.textContent).toBe('0');

    f.document.getElementById('agy-groups-select-filtered')!.click();
    expect(sidebarItemBefore.querySelector('.agy-groups-list-count')?.textContent).toBe('3');

    // Save and confirm icon='flux' + color='ocean' persisted and live-synced to the open primary Model Picker!
    f.document.getElementById('agy-groups-save-btn')!.click();
    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
    });
    const saved = f.getGroupsConfig().groups[0];
    expect(saved.icon).toBe('flux');
    expect(saved.color).toBe('ocean');
    expect(saved.members.length).toBe(3);

    const pickerIcon = f.document.querySelector<HTMLElement>(
      '#primary-model-menu .agy-picker-group-row[data-agy-picker-group-id="ds"] .agy-group-row-icon',
    )!;
    expect(pickerIcon.dataset.groupIcon).toBe('flux');
    expect(pickerIcon.dataset.groupColor).toBe('ocean');
    expect(pickerIcon.querySelector('stop')?.getAttribute('stop-color')).toBe('#38BDF8');
  });

  it('locks editor mutation controls on failed load and live-updates inOtherGroup + disabled meta on EN <-> VI switch while modal is open', async () => {
    const modelsWithDisabled = [
      ...CUSTOM_MODELS,
      {
        name: 'models/disabled-one',
        displayName: 'Disabled Model',
        provider: 'openai',
        apiFormat: 'openai',
        apiUrl: 'https://api.openai.com/v1',
        apiKey: '********',
        externalModelName: 'gpt-disabled',
        enabled: false,
      },
    ];
    const f = await createPickerFixture({
      language: 'en',
      models: modelsWithDisabled,
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          { id: 'g1', name: 'Group A', icon: 'layers', members: [] },
          { id: 'g2', name: 'Group B', icon: 'code', members: ['custom:models/codex-5-4'] },
        ],
      },
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();
    await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
    });

    // While modal is open on Group A, codex-5-4 shows English inOtherGroup and disabled-one shows Disabled
    const codexMeta = f.document
      .querySelector<HTMLInputElement>('input[data-member-key="custom:models/codex-5-4"]')!
      .closest('.agy-groups-member-row')!
      .querySelector<HTMLElement>('.agy-groups-member-meta')!;
    const disabledMeta = f.document
      .querySelector<HTMLInputElement>('input[data-member-key="custom:models/disabled-one"]')!
      .closest('.agy-groups-member-row')!
      .querySelector<HTMLElement>('.agy-groups-member-meta')!;
    expect(codexMeta.textContent).toContain('In "Group B"');
    expect(disabledMeta.textContent).toContain('Disabled');

    // Switch language live to Vietnamese while modal stays open -> both metas translate in place!
    const langSelect = f.document.getElementById('agy-ui-language') as HTMLSelectElement;
    langSelect.value = 'vi';
    langSelect.dispatchEvent(new f.window.Event('change', { bubbles: true }));
    expect(codexMeta.textContent).toContain('Đang ở "Group B"');
    expect(disabledMeta.textContent).toContain('Đã tắt');

    // Close modal, simulate failed getPickerGroups() -> warm-painted mutation controls must all be disabled!
    f.document.querySelector<HTMLButtonElement>('.agy-modal-head button')!.click();
    f.setHandler('storage:get-picker-groups', () => ({ success: false, error: 'Read failure' }));
    manageBtn.click();
    await vi.waitFor(() => {
      const err = f.document.querySelector<HTMLElement>('.agy-modal-card .agy-status.agy-error');
      expect(err?.textContent).toContain('Read failure');
    });
    expect((f.document.getElementById('agy-group-name-input') as HTMLInputElement).disabled).toBe(true);
    expect(f.document.querySelector<HTMLButtonElement>('.agy-icon-choice')!.disabled).toBe(true);
    expect(f.document.querySelector<HTMLButtonElement>('.agy-color-choice')!.disabled).toBe(true);
    expect(f.document.querySelector<HTMLInputElement>('.agy-groups-member-row input')!.disabled).toBe(true);
    expect((f.document.getElementById('agy-groups-select-filtered') as HTMLButtonElement).disabled).toBe(true);
    expect((f.document.getElementById('agy-groups-clear-group') as HTMLButtonElement).disabled).toBe(true);
  });

  it('matches, icons, efforts, and groups unlabeled custom models whose displayName collides with native effort-group rows, without leaking Main Agent into built-ins', async () => {
    const collidingModels = [
      {
        name: 'models/custom/claude-sonnet-proxy',
        displayName: 'Claude Sonnet 5.5 Proxy',
        provider: 'anthropic',
        apiFormat: 'anthropic',
        apiUrl: 'https://api.anthropic.com',
        apiKey: '********',
        externalModelName: 'claude-sonnet-5-5',
        enabled: true,
        reasoningEffort: 'max',
        supportedReasoningEfforts: ['low', 'medium', 'high', 'max'],
      },
      {
        name: 'models/deepseek-v3',
        displayName: 'DeepSeek V4.1 Flash OpenCode',
        provider: 'openai',
        apiFormat: 'openai',
        apiUrl: 'https://api.deepseek.com/v1',
        apiKey: '********',
        externalModelName: 'deepseek-chat',
        enabled: true,
        reasoningEffort: 'max',
        supportedReasoningEfforts: ['low', 'medium', 'high', 'max'],
      },
      {
        name: 'models/custom/gemini-4-hydrogen-thinking',
        displayName: 'Gemini 4 Hydrogen',
        provider: 'custom',
        apiFormat: 'openai',
        apiUrl: 'http://127.0.0.1:8000/v1',
        apiKey: '********',
        externalModelName: 'gemini-4-hydrogen-thinking',
        enabled: true,
        reasoningEffort: 'max',
        supportedReasoningEfforts: ['minimal', 'low', 'medium', 'high', 'max'],
      },
      {
        name: 'models/custom/gemini-4-neon-thinking',
        displayName: 'Gemini 4 Neon',
        provider: 'custom',
        apiFormat: 'openai',
        apiUrl: 'http://127.0.0.1:8000/v1',
        apiKey: '********',
        externalModelName: 'gemini-4-neon-thinking',
        enabled: true,
        reasoningEffort: 'max',
        supportedReasoningEfforts: ['minimal', 'low', 'medium', 'high', 'max'],
      },
    ];

    const liveMenuHtml = `
      <section id="settings"><h2>Models &amp; Usage</h2></section>
      <div id="primary-model-menu" role="menu" data-open="" data-state="open">
        <div class="flex items-center justify-between"><span>Model</span><button data-testid="model-selector-header-refresh">R</button></div>
        <div class="flex flex-col gap-px" id="primary-rows-wrap">
          <div id="row-native-neon" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Gemini 4 Neon</span>
            <span class="opacity-70">Medium</span>
            <span>Mới</span>
          </div>
          <div id="row-native-carbon" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Gemini 4 Carbon</span>
            <span class="opacity-70">Medium</span>
          </div>
          <div id="row-native-hydrogen" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Gemini 4 Hydrogen</span>
            <span class="opacity-70">Medium</span>
          </div>
          <div id="row-orch" role="menuitem" aria-haspopup="menu" data-testid="model-selector-orchestrator" data-model-label="Orchestrator" class="flex items-center gap-1.5">
            <span>Orchestrator</span>
            <span class="opacity-70">Gemini 4 Neon Extra High</span>
          </div>
          <div id="row-native-opus" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Claude Opus 5.5</span>
            <span class="opacity-70">Medium</span>
          </div>
          <div id="row-native-sonnet" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Claude Sonnet 5.5</span>
            <span class="opacity-70">Medium</span>
          </div>
          <div id="row-custom-proxy" role="menuitem" class="flex items-center gap-1.5">
            <span data-icon="" aria-hidden="true" style="width:14px;height:14px"></span>
            <span>Claude Sonnet 5.5 Proxy</span>
          </div>
          <div id="row-custom-deepseek" role="menuitem" class="flex items-center gap-1.5">
            <span data-icon="" aria-hidden="true" style="width:14px;height:14px"></span>
            <span>DeepSeek V4.1 Flash OpenCode</span>
          </div>
          <div id="row-custom-hydrogen" role="menuitem" class="flex items-center gap-1.5">
            <span data-icon="" aria-hidden="true" style="width:14px;height:14px"></span>
            <span>Gemini 4 Hydrogen</span>
          </div>
          <div id="row-custom-neon" role="menuitem" class="flex items-center gap-1.5">
            <span data-icon="" aria-hidden="true" style="width:14px;height:14px"></span>
            <span>Gemini 4 Neon</span>
          </div>
        </div>
        <div id="row-view-usage" role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">Xem mức sử dụng</div>
        <div id="row-main-agent" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"></rect></svg>
          <span>Main Agent</span>
        </div>
      </div>
    `;

    const f = await createPickerFixture({
      html: liveMenuHtml,
      models: collidingModels,
      language: 'en',
      beforeLoad: (dom) => {
        // Simulate stale localStorage from earlier builds that recorded Main Agent
        dom.window.localStorage.setItem(
          'agy_known_native_models_v1',
          JSON.stringify(['Gemini 4 Neon', 'Gemini 4 Hydrogen', 'Main Agent', 'Orchestrator']),
        );
      },
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'group-ds',
            name: 'Deepseek Custom',
            icon: 'flux',
            members: ['custom:models/deepseek-v3'],
          },
          {
            id: 'group-gem',
            name: 'Gemini Webcustom',
            icon: 'layers',
            members: [
              'custom:models/custom/gemini-4-hydrogen-thinking',
              'custom:models/custom/gemini-4-neon-thinking',
            ],
          },
        ],
      },
    });

    // 1. Re-open the picker (realistic 2nd open after state.knownNativeLabels has been populated by pass 1!).
    const menu = f.document.getElementById('primary-model-menu')!;
    await vi.waitFor(() => {
      expect(f.document.getElementById('row-custom-proxy')?.querySelector('.agy-custom-model-icon')).toBeTruthy();
    });
    menu.setAttribute('data-state', 'closed');
    menu.removeAttribute('data-open');
    await vi.waitFor(() => {
      expect(menu.querySelector('.agy-model-search-input')).toBeNull();
    });
    menu.setAttribute('data-state', 'open');
    menu.setAttribute('data-open', '');

    // Both groups must STILL appear on 2nd+ opens, with colliding custom rows grouped & hidden while native effort-group rows stay visible!
    const gemGroupRow = await vi.waitFor(() => {
      const row = f.document.querySelector<HTMLElement>(
        '#primary-model-menu .agy-picker-group-row[data-agy-picker-group-id="group-gem"]',
      );
      if (!row) throw new Error('Gemini Webcustom group row was not mounted');
      return row;
    });
    const dsGroupRow = f.document.querySelector<HTMLElement>(
      '#primary-model-menu .agy-picker-group-row[data-agy-picker-group-id="group-ds"]',
    )!;
    expect(dsGroupRow).toBeTruthy();

    const customHydrogen = f.document.getElementById('row-custom-hydrogen')!;
    const customNeon = f.document.getElementById('row-custom-neon')!;
    const nativeHydrogen = f.document.getElementById('row-native-hydrogen')!;
    const nativeNeon = f.document.getElementById('row-native-neon')!;
    const customProxy = f.document.getElementById('row-custom-proxy')!;
    const nativeSonnet = f.document.getElementById('row-native-sonnet')!;

    expect(customHydrogen.style.display).toBe('none');
    expect(customNeon.style.display).toBe('none');
    expect(nativeHydrogen.style.display).not.toBe('none');
    expect(nativeNeon.style.display).not.toBe('none');
    expect(nativeHydrogen.querySelector('.agy-custom-model-icon')).toBeNull();
    expect(nativeNeon.querySelector('.agy-custom-model-icon')).toBeNull();

    // 2. Group rows must sit strictly AFTER Claude Sonnet 5.5 and BEFORE ungrouped Claude Sonnet 5.5 Proxy!
    const children = Array.from(f.document.getElementById('primary-rows-wrap')!.children);
    expect(children.indexOf(dsGroupRow)).toBeGreaterThan(children.indexOf(nativeSonnet));
    expect(children.indexOf(gemGroupRow)).toBeGreaterThan(children.indexOf(dsGroupRow));
    expect(children.indexOf(gemGroupRow)).toBeLessThan(children.indexOf(customProxy));

    // 3. Opening Gemini Webcustom flyout shows BOTH colliding custom models with 5-dot icon & Max effort control
    gemGroupRow.click();
    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="group-gem"]');
      if (!p) throw new Error('Gemini Webcustom flyout did not open');
      return p;
    });
    const members = Array.from(flyout.querySelectorAll<HTMLElement>('.agy-picker-group-member'));
    expect(members.map((m) => m.dataset.agyMemberKey)).toEqual([
      'custom:models/custom/gemini-4-hydrogen-thinking',
      'custom:models/custom/gemini-4-neon-thinking',
    ]);
    for (const member of members) {
      expect(member.querySelector('.agy-custom-model-icon svg')).toBeTruthy();
      expect(member.querySelector('.agy-reasoning-value')?.textContent).toBe('Max');
    }

    // 4. Open Model groups modal -> Main Agent / Orchestrator must NEVER appear as a Built-in model!
    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();
    await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
    });
    const memberKeys = Array.from(f.document.querySelectorAll<HTMLInputElement>('.agy-groups-member-row input')).map(
      (input) => input.dataset.memberKey,
    );
    expect(memberKeys).not.toContain('native:Main Agent');
    expect(memberKeys).not.toContain('native:Orchestrator');
    expect(memberKeys).toContain('native:Gemini 4 Hydrogen');
    expect(memberKeys).toContain('custom:models/custom/gemini-4-hydrogen-thinking');
  });

  it('decorates ungrouped colliding custom rows & composer trigger while failing closed on native-icon triggers/rows and keeping groups above Main Agent', async () => {
    const collidingNeon = {
      name: 'models/custom/gemini-4-neon-thinking',
      displayName: 'Gemini 4 Neon',
      provider: 'custom',
      apiFormat: 'openai',
      apiUrl: 'http://127.0.0.1:8000/v1',
      apiKey: '********',
      externalModelName: 'gemini-4-neon-thinking',
      enabled: true,
      reasoningEffort: 'max',
      supportedReasoningEfforts: ['low', 'medium', 'high', 'max'],
    };
    const groupedCodex = {
      ...CUSTOM_MODELS[0],
    };

    const html = `
      <button id="composer-trigger" type="button" data-testid="model-selector-trigger" data-model-label="Gemini 4 Neon">
        <span class="whitespace-nowrap">Gemini 4 Neon</span>
      </button>
      <section id="settings"><h2>Models &amp; Usage</h2></section>
      <div id="primary-model-menu" role="menu" data-open="" data-state="open">
        <div>Model</div>
        <div class="flex flex-col gap-px" id="rows-wrap">
          <div id="row-native-neon" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Gemini 4 Neon</span>
            <span class="opacity-70">Medium</span>
          </div>
          <div id="row-custom-codex" role="menuitem" class="flex items-center gap-1.5">
            <span data-icon="" aria-hidden="true" style="width:14px;height:14px"></span>
            <span>Codex 5.4</span>
          </div>
          <div id="row-custom-neon" role="menuitem" class="flex items-center gap-1.5">
            <span data-icon="" aria-hidden="true" style="width:14px;height:14px"></span>
            <span>Gemini 4 Neon</span>
          </div>
          <div id="row-main-agent" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
            <svg width="14" height="14" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"></rect></svg>
            <span>Main Agent</span>
          </div>
        </div>
        <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">View Usage</div>
      </div>
    `;

    const f = await createPickerFixture({
      html,
      models: [groupedCodex, collidingNeon],
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          { id: 'grp-native', name: 'Native Gemini', icon: 'star', members: ['native:Gemini 4 Neon'] },
          { id: 'grp-codex', name: 'Codex Group', icon: 'code', members: ['custom:models/codex-5-4'] },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const trigger = f.document.getElementById('composer-trigger')!;

    // Close and reopen menu so state.knownNativeEffortGroupLabels is warmed before pass 2
    await vi.waitFor(() => {
      expect(f.document.getElementById('row-custom-neon')?.querySelector('.agy-custom-model-icon')).toBeTruthy();
    });
    menu.setAttribute('data-state', 'closed');
    menu.removeAttribute('data-open');
    await vi.waitFor(() => expect(menu.querySelector('.agy-model-search-input')).toBeNull());
    menu.setAttribute('data-state', 'open');
    menu.setAttribute('data-open', '');

    // 1. Ungrouped colliding custom row gets 5-dot icon & Max effort; native Gemini 4 Neon is independently grouped!
    await vi.waitFor(() => {
      const customNeon = f.document.getElementById('row-custom-neon')!;
      expect(customNeon.style.display).not.toBe('none');
      expect(customNeon.querySelector('.agy-custom-model-icon svg')).toBeTruthy();
      expect(customNeon.querySelector('.agy-reasoning-value')?.textContent).toBe('Max');
      expect(f.document.getElementById('row-native-neon')!.style.display).toBe('none');
      expect(menu.querySelector('.agy-picker-group-row[data-agy-picker-group-id="grp-native"]')).toBeTruthy();
      expect(menu.querySelector('.agy-picker-group-row[data-agy-picker-group-id="grp-codex"]')).toBeTruthy();
    });

    // 2. Group rows stay ABOVE Main Agent (never pulled below Main Agent inside rows-wrap)
    const rowsWrap = f.document.getElementById('rows-wrap')!;
    const children = Array.from(rowsWrap.children);
    const grpCodex = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="grp-codex"]')!;
    const mainAgent = f.document.getElementById('row-main-agent')!;
    expect(children.indexOf(grpCodex)).toBeLessThan(children.indexOf(mainAgent));

    // 3. Composer trigger: custom Gemini 4 Neon (no native icon/effort) gets 5-dot icon & Max badge
    await vi.waitFor(() => {
      expect(trigger.querySelector('.agy-trigger-icon svg')).toBeTruthy();
      expect(trigger.querySelector('.agy-trigger-effort')?.textContent).toBe(' Max');
    });

    // 4. Composer trigger switched to native Gemini 4 Neon (with native img[data-icon], even without .opacity-70):
    //    must fail closed and strip custom trigger icon & effort!
    const nativeImg = f.document.createElement('img');
    nativeImg.setAttribute('data-icon', '');
    nativeImg.setAttribute('data-testid', 'model-selector-icon');
    trigger.prepend(nativeImg);
    await vi.waitFor(() => {
      expect(trigger.querySelector('.agy-trigger-effort')).toBeNull();
      expect(trigger.querySelector('.agy-trigger-icon')).toBeNull();
    });
  });

  it('enforces cold-start native trigger guards, leading-svg plain native fail-closed, parenthesized built-ins, and rejects ghost role add-native submissions', async () => {
    const collidingNeon = {
      name: 'models/custom/gemini-4-neon-thinking',
      displayName: 'Gemini 4 Neon',
      provider: 'custom',
      apiFormat: 'openai',
      apiUrl: 'http://127.0.0.1:8000/v1',
      apiKey: '********',
      externalModelName: 'gemini-4-neon-thinking',
      enabled: true,
      reasoningEffort: 'max',
      supportedReasoningEfforts: ['low', 'medium', 'high', 'max'],
    };
    const trailingCheckCustom = {
      ...CUSTOM_MODELS[0],
      name: 'models/codex-direct',
      displayName: 'Codex Direct Text',
    };

    // Cold-start triggers BEFORE any model picker menu has ever been opened:
    // - triggerA has explicit native img[data-icon] without .opacity-70 -> must fail closed on cold start!
    // - triggerB has sibling .opacity-70 effort outside labelHost -> must fail closed!
    // - triggerC is Orchestrator composite with explicit native img[data-icon] -> must fail closed!
    const html = `
      <button id="cold-native-icon-trigger" type="button" data-testid="model-selector-trigger" data-model-label="Gemini 4 Neon">
        <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
        <span class="whitespace-nowrap">Gemini 4 Neon</span>
      </button>
      <button id="cold-sibling-effort-trigger" type="button" data-testid="model-selector-trigger" data-model-label="Gemini 4 Neon">
        <span class="whitespace-nowrap">Gemini 4 Neon</span>
        <span class="opacity-70">Medium</span>
      </button>
      <button id="cold-orch-native-trigger" type="button" data-testid="model-selector-trigger">
        <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
        <span class="whitespace-nowrap">Orchestrator <span>Gemini 4 Neon</span></span>
      </button>
      <section id="settings"><h2>Models &amp; Usage</h2></section>
    `;

    const f = await createPickerFixture({
      html,
      models: [collidingNeon, trailingCheckCustom],
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [{ id: 'g-codex', name: 'Codex Group', icon: 'code', members: ['custom:models/codex-direct'] }],
      },
    });
    await settle();
    await new Promise((r) => setTimeout(r, 40));

    // 1. All 3 cold-start native triggers must stay completely clean (no false custom effort/icon)
    expect(f.document.getElementById('cold-native-icon-trigger')!.querySelector('.agy-trigger-effort')).toBeNull();
    expect(f.document.getElementById('cold-native-icon-trigger')!.querySelector('.agy-trigger-icon')).toBeNull();
    expect(f.document.getElementById('cold-sibling-effort-trigger')!.querySelector('.agy-trigger-effort')).toBeNull();
    expect(f.document.getElementById('cold-sibling-effort-trigger')!.querySelector('.agy-trigger-icon')).toBeNull();
    expect(f.document.getElementById('cold-orch-native-trigger')!.querySelector('.agy-trigger-effort')).toBeNull();

    // 2. Mount menu with:
    //    - single-effort plain native row having direct <svg> leading icon ("Gemini 4 Neon") -> must fail closed!
    //    - single-effort plain native row with wrapped <span><svg/></span> ("Gemini 3 (Preview)") -> recorded as built-in!
    //    - custom row with direct Text node + trailing checkmark <span><svg/></span> ("Codex Direct Text") -> MUST still match!
    //    - footer Main Agent row with trailing summary inside same container -> group rows stay ABOVE it!
    const menu = f.document.createElement('div');
    menu.id = 'edge-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-open', '');
    menu.setAttribute('data-state', 'open');
    menu.innerHTML = `
      <div>Model</div>
      <div id="edge-rows-wrap" class="flex flex-col gap-px">
        <div id="row-svg-native-neon" role="menuitem" class="flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"></circle></svg>
          <span>Gemini 4 Neon</span>
        </div>
        <div id="row-svg-native-preview" role="menuitem" class="flex items-center gap-1.5">
          <span class="shrink-0 w-4"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M2 2Z"></path></svg></span>
          <span>Gemini 3 (Preview)</span>
        </div>
        <div id="row-custom-direct-check" role="menuitem" class="flex items-center gap-1.5">Codex Direct Text<span><svg class="radio-check" width="14" height="14"><path d="M1 1Z"></path></svg></span></div>
        <div id="row-main-agent-summary" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"></rect></svg>
          <span>Main Agent</span>
          <span class="opacity-70">Default</span>
        </div>
      </div>
      <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">View Usage</div>
    `;
    f.document.body.append(menu);

    await vi.waitFor(() => {
      const grp = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="g-codex"]');
      if (!grp) throw new Error('Codex Direct Text group not mounted');
      expect(f.document.getElementById('row-custom-direct-check')!.style.display).toBe('none');
    });

    // Leading-svg plain native "Gemini 4 Neon" MUST NOT receive custom icon or effort control!
    const svgNativeNeon = f.document.getElementById('row-svg-native-neon')!;
    expect(svgNativeNeon.querySelector('.agy-custom-model-icon')).toBeNull();
    expect(svgNativeNeon.querySelector('.agy-reasoning-control')).toBeNull();

    // Group row stays strictly ABOVE "Main Agent Default" inside edge-rows-wrap (even with all custom models grouped)
    const wrapChildren = Array.from(f.document.getElementById('edge-rows-wrap')!.children);
    const grpCodex = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="g-codex"]')!;
    const mainAgentSummary = f.document.getElementById('row-main-agent-summary')!;
    expect(wrapChildren.indexOf(grpCodex)).toBeLessThan(wrapChildren.indexOf(mainAgentSummary));

    // 3. Open Model groups modal:
    //    - Legitimate parenthesized built-in "Gemini 3 (Preview)" IS shown!
    //    - Submitting "Main Agent" into the Add built-in input is rejected (no ghost member added!)
    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();
    await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
    });
    const keysBefore = Array.from(f.document.querySelectorAll<HTMLInputElement>('.agy-groups-member-row input')).map(
      (i) => i.dataset.memberKey,
    );
    expect(keysBefore).toContain('native:Gemini 3 (Preview)');
    expect(keysBefore).not.toContain('native:Main Agent');

    const countBefore = f.document.querySelector('.agy-groups-list-count')?.textContent?.trim();
    expect(countBefore).toBe('1');
    const addInput = f.document.getElementById('agy-group-add-native-input') as HTMLInputElement;
    addInput.value = 'Main Agent';
    f.document.getElementById('agy-group-add-native-btn')!.click();
    expect(f.document.querySelector('.agy-groups-list-count')?.textContent?.trim()).toBe('1');
    f.document.getElementById('agy-groups-save-btn')!.click();
    await vi.waitFor(() => expect(f.document.getElementById('agy-groups-save-btn')).toBeNull());
    expect(f.getGroupsConfig().groups[0].members).not.toContain('native:Main Agent');
  });

  it('shows most recently used model in group summary (or first model if never clicked) across picker reopen and member removal', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }),
      language: 'en',
      beforeLoad: (dom) => {
        dom.window.localStorage.removeItem('agy_picker_group_last_used_v1');
      },
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'multi',
            name: 'Multi Custom',
            icon: 'flux',
            members: ['custom:models/codex-5-4', 'custom:models/deepseek-v3', 'custom:models/qwen-coder'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="multi"]');
      if (!el) throw new Error('Group row not mounted');
      return el;
    });

    // 1. Never clicked yet and inactive -> shows FIRST model (Codex 5.4 High), NOT marked selected
    expect(groupRow.dataset.selected).toBeUndefined();
    expect(groupRow.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('Codex 5.4 High');

    // 2. Open flyout and click 2nd member (DeepSeek V3) -> persists last-used immediately
    groupRow.click();
    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="multi"]');
      if (!p) throw new Error('Flyout did not open');
      return p;
    });
    const deepseekItem = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="custom:models/deepseek-v3"]',
    )!;
    deepseekItem.click();

    const stored = JSON.parse(f.window.localStorage.getItem('agy_picker_group_last_used_v1') || '{}');
    expect(stored.multi).toBe('custom:models/deepseek-v3');

    // 3. Close and reopen picker (still with external built-in Gemini 4 Neon active) -> shows DeepSeek V3 (most recently used)
    menu.setAttribute('data-state', 'closed');
    menu.removeAttribute('data-open');
    await vi.waitFor(() => expect(menu.querySelector('.agy-model-search-input')).toBeNull());
    menu.setAttribute('data-state', 'open');
    menu.setAttribute('data-open', '');

    const reopenedGroup = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="multi"]');
      if (!el) throw new Error('Reopened group row not mounted');
      return el;
    });
    expect(reopenedGroup.dataset.selected).toBeUndefined();
    expect(reopenedGroup.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('DeepSeek V3');

    // 4. Externally selecting Qwen Coder makes it active, marks group selected, and updates last-used
    f.document.getElementById('row-neon')!.setAttribute('aria-checked', 'false');
    f.document.getElementById('row-qwen')!.setAttribute('aria-checked', 'true');
    await vi.waitFor(() => {
      expect(reopenedGroup.dataset.selected).toBe('true');
      expect(reopenedGroup.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('Qwen Coder');
    });
    expect(JSON.parse(f.window.localStorage.getItem('agy_picker_group_last_used_v1') || '{}').multi).toBe(
      'custom:models/qwen-coder',
    );

    // 5. If persisted last-used member is no longer in the menu, fall back cleanly to first live member (Codex 5.4 High)
    f.document.getElementById('row-qwen')!.remove();
    f.document.getElementById('row-neon')!.setAttribute('aria-checked', 'true');
    await vi.waitFor(() => {
      expect(reopenedGroup.dataset.selected).toBeUndefined();
      expect(reopenedGroup.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('Codex 5.4 High');
    });
  });

  it('mounts a quick Model Settings icon button in primary picker header (never secondary menus) and navigates to Models & Usage via router or fallback', async () => {
    const html = `
      <section id="settings" hidden><h2>Placeholder</h2></section>
      <button id="sidebar-settings-btn" type="button" data-testid="settings-button">Settings</button>
      <div id="primary-model-menu" role="menu" data-open="" data-state="open">
        <div data-testid="model-selector-header" class="flex items-center justify-between gap-2 text-sm px-2 pb-1">
          <span>Model</span>
          <span id="native-refresh-wrap" class="inline-flex">
            <button type="button" data-testid="model-selector-header-refresh" aria-label="Refresh">R</button>
          </span>
        </div>
        <div id="primary-rows" class="flex flex-col gap-px">
          <div id="row-neon" role="menuitem" aria-haspopup="menu" data-testid="model-selector-effort-group-row">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span data-testid="model-selector-effort-group">Gemini 4 Neon</span>
            <span class="opacity-70">Medium</span>
          </div>
          <div id="row-codex" role="menuitem"><span>Codex 5.4</span></div>
        </div>
        <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">View Usage</div>
      </div>
      <div id="orch-submenu" role="menu" data-open="" data-nested="">
        <div role="menuitem" data-testid="orchestrator-picker-row"><span>Codex 5.4</span></div>
      </div>
    `;

    const f = await createPickerFixture({
      html,
      language: 'en',
      beforeLoad: (dom) => {
        dom.window.history.replaceState(
          { __TSR_index: 2, key: 'k-init', __TSR_key: 'k-init' },
          '',
          '/c/abc?workspaceUri=file:///d:/repo&settingsProjectId=proj-1',
        );
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const refreshBtn = f.document.querySelector<HTMLButtonElement>('[data-testid="model-selector-header-refresh"]')!;
    const refreshWrap = f.document.getElementById('native-refresh-wrap')!;

    // 1. Settings button mounts inside refresh wrapper right after refresh button (without reparenting refreshBtn), never on secondary menu
    const settingsBtn = await vi.waitFor(() => {
      const btn = menu.querySelector<HTMLButtonElement>('.agy-picker-settings-btn');
      if (!btn) throw new Error('Quick Model Settings button not mounted');
      return btn;
    });
    expect(refreshBtn.parentElement).toBe(refreshWrap);
    expect(settingsBtn.parentElement).toBe(refreshWrap);
    expect(refreshBtn.nextElementSibling).toBe(settingsBtn);
    expect(settingsBtn.classList.contains('no-focus-ring')).toBe(true);
    expect(settingsBtn.getAttribute('aria-label')).toBe('Model settings');
    expect(settingsBtn.querySelector('svg path')?.getAttribute('d')).toContain('M387.69-100');
    expect(f.document.getElementById('orch-submenu')!.querySelector('.agy-picker-settings-btn')).toBeNull();
    // Never treated as a model row (no custom icon or reasoning control)
    expect(settingsBtn.querySelector('.agy-custom-model-icon')).toBeNull();
    expect(settingsBtn.querySelector('.agy-reasoning-control')).toBeNull();

    // 2. Clicking button dispatches Escape to dismiss menu, updates URL with settingsOpen=true&settingsScreen=Models (preserving workspaceUri, clearing settingsProjectId), and fires popstate
    let escapeFired = false;
    let popstateFired = false;
    let popstateState: Record<string, unknown> | null = null;
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') escapeFired = true;
    });
    f.window.addEventListener('popstate', (e) => {
      popstateFired = true;
      popstateState = (e as PopStateEvent).state as Record<string, unknown> | null;
      // Simulate TanStack Router opening Settings modal on Models & Usage
      const modal = f.document.createElement('div');
      modal.className = 'settings-modal-container';
      modal.innerHTML = '<h2>Models &amp; Usage</h2>';
      f.document.body.append(modal);
    });

    settingsBtn.click();
    expect(escapeFired).toBe(true);
    expect(popstateFired).toBe(true);
    const nextUrl = new URL(f.window.location.href);
    expect(nextUrl.pathname).toBe('/c/abc');
    expect(nextUrl.searchParams.get('workspaceUri')).toBe('file:///d:/repo');
    expect(nextUrl.searchParams.get('settingsOpen')).toBe('true');
    expect(nextUrl.searchParams.get('settingsScreen')).toBe('Models');
    expect(nextUrl.searchParams.has('settingsProjectId')).toBe(false);
    expect(popstateState?.__TSR_index).toBe(3);
    expect(typeof popstateState?.__TSR_key).toBe('string');

    // 3. Tier 0: When Settings modal is ALREADY open on General tab, clicking button switches directly to settings-nav-item-Models
    const openModalEl = f.document.querySelector<HTMLElement>('.settings-modal-container')!;
    const modelsNavClicked = vi.fn();
    openModalEl.innerHTML =
      '<h2>General</h2><button type="button" data-testid="settings-nav-item-Models">Models &amp; Usage</button>';
    openModalEl
      .querySelector<HTMLButtonElement>('[data-testid="settings-nav-item-Models"]')!
      .addEventListener('click', modelsNavClicked);
    popstateFired = false;
    settingsBtn.click();
    expect(modelsNavClicked).toHaveBeenCalledTimes(1);
    expect(popstateFired).toBe(false);

    // 4. Closing menu cleans up quick settings button & header marker cleanly
    menu.setAttribute('data-state', 'closed');
    menu.removeAttribute('data-open');
    await vi.waitFor(() => {
      expect(menu.querySelector('.agy-picker-settings-btn')).toBeNull();
    });
    expect(refreshWrap.hasAttribute('data-agy-picker-header-actions')).toBe(false);

    // 5. Tier 2 fallback (host without URL-driven Settings) + solo header without refresh button:
    openModalEl.remove();
    const f2 = await createPickerFixture({
      html: `
        <button id="sidebar-settings-btn-2" type="button" data-testid="settings-button">Settings</button>
        <div id="solo-menu" role="menu" data-open="" data-state="open">
          <div id="solo-header">Model</div>
          <div role="menuitem"><span>Codex 5.4</span></div>
          <div role="menuitem" aria-haspopup="menu">View Usage</div>
        </div>
      `,
      language: 'vi',
      beforeLoad: (dom) => {
        dom.window.history.replaceState({}, '', '/c/chat-2');
      },
    });
    const soloModelsClicked = vi.fn();
    f2.document.getElementById('sidebar-settings-btn-2')!.addEventListener('click', () => {
      const m = f2.document.createElement('div');
      m.className = 'settings-modal-container';
      m.innerHTML =
        '<h2>General</h2><button type="button" data-testid="settings-nav-item-Models">Mô hình &amp; Mức sử dụng</button>';
      m.querySelector<HTMLButtonElement>('[data-testid="settings-nav-item-Models"]')!.addEventListener(
        'click',
        soloModelsClicked,
      );
      f2.document.body.append(m);
    });
    const soloBtn = await vi.waitFor(() => {
      const btn = f2.document.querySelector<HTMLButtonElement>('#solo-menu .agy-picker-settings-btn');
      if (!btn) throw new Error('Solo header settings button not mounted');
      return btn;
    });
    expect(soloBtn.getAttribute('aria-label')).toBe('Cài đặt mô hình');
    expect(f2.document.getElementById('solo-header')!.dataset.agyPickerHeader).toBe('solo');
    soloBtn.click();
    await vi.waitFor(() => {
      expect(soloModelsClicked).toHaveBeenCalledTimes(1);
    });
    // Non-router host URL is cleanly restored to /c/chat-2 when Tier 2 fallback runs
    expect(f2.window.location.pathname + f2.window.location.search).toBe('/c/chat-2');
  });

  it.each(['Models', 'Mô hình'])(
    'clicks a localized %s Models nav label when the settings-nav-item-Models test id is absent',
    async (label) => {
      const f = await createPickerFixture({
        html: `
          <div id="primary-model-menu" role="menu" data-open="" data-state="open">
            <div data-testid="model-selector-header" class="flex items-center justify-between gap-2 text-sm px-2 pb-1">
              <span>Model</span>
              <button type="button" data-testid="model-selector-header-refresh" aria-label="Refresh">R</button>
            </div>
            <div role="menuitem"><span>Codex 5.4</span></div>
            <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">View Usage</div>
          </div>
          <div id="open-settings" class="settings-modal-container">
            <h2>General</h2>
            <button id="localized-models-nav" type="button">${label}</button>
          </div>
        `,
        beforeLoad: (dom) => {
          dom.window.history.replaceState({}, '', '/c/chat-models-nav');
        },
      });
      const clicked = vi.fn();
      f.document.getElementById('localized-models-nav')!.addEventListener('click', clicked);
      const settingsBtn = await vi.waitFor(() => {
        const btn = f.document.querySelector<HTMLButtonElement>('#primary-model-menu .agy-picker-settings-btn');
        if (!btn) throw new Error('Quick Model Settings button not mounted');
        return btn;
      });
      settingsBtn.click();
      await vi.waitFor(() => expect(clicked).toHaveBeenCalledTimes(1));
    },
  );

  it('hardens settings fallback against chat links, supports keyboard Enter/Space & live EN/VI on settings button, updates summary on cascading effort/immediate click, and sanitizes corrupted last-used storage', async () => {
    const f = await createPickerFixture({
      html: `
        <div data-testid="conversation-view">
          <article>
            <a id="evil-chat-settings-link" href="https://evil.example/settings">Settings</a>
            <button id="evil-chat-settings-btn" type="button">Settings</button>
          </article>
        </div>
        <a id="evil-external-anchor" href="https://evil.example/settings">Settings</a>
        <button id="real-sidebar-settings" type="button">Settings</button>
        <div id="temp-settings-modal" class="settings-modal-container">
          <section id="settings"><h2>Models &amp; Usage</h2></section>
        </div>
        <div id="primary-model-menu" role="menu" data-open="" data-state="open">
          <div id="inline-header" class="flex items-center justify-between">
            <span>Model</span>
            <button type="button" data-testid="model-selector-header-refresh" aria-label="Refresh">R</button>
          </div>
          <div id="primary-rows" class="flex flex-col gap-px">
            <div id="row-neon" role="menuitem" aria-haspopup="menu" aria-checked="true" data-testid="model-selector-effort-group-row">
              <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
              <span data-testid="model-selector-effort-group">Gemini 4 Neon</span>
              <span class="opacity-70">Medium</span>
            </div>
            <div id="row-codex" role="menuitem" data-model="models/codex-5-4"><span>Codex 5.4</span></div>
            <div id="row-deepseek" role="menuitem" data-model="models/deepseek-v3"><span>DeepSeek V3</span></div>
          </div>
          <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">View Usage</div>
        </div>
      `,
      language: 'en',
      beforeLoad: (dom) => {
        dom.window.history.replaceState({}, '', '/c/chat-sec');
        // Seed corrupted / prototype-polluting / invalid-prefix entries into localStorage
        dom.window.localStorage.setItem(
          'agy_picker_group_last_used_v1',
          '{"__proto__":"custom:models/evil","constructor":"custom:models/evil","g1":"invalid-key"}',
        );
      },
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'g1',
            name: 'Work Group',
            icon: 'code',
            members: ['custom:models/codex-5-4', 'custom:models/deepseek-v3'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="g1"]');
      if (!el) throw new Error('Work Group not mounted');
      return el;
    });
    const settingsBtn = menu.querySelector<HTMLButtonElement>('.agy-picker-settings-btn')!;
    expect(settingsBtn).toBeTruthy();
    // Direct-child refresh button uses data-agy-picker-header="inline"
    expect(f.document.getElementById('inline-header')!.dataset.agyPickerHeader).toBe('inline');

    // 1. Invalid-prefix localStorage entry ignored -> falls back cleanly to first model (Codex 5.4 High)
    expect(groupRow.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('Codex 5.4 High');

    // 2. Selecting DeepSeek V3 in flyout updates groupRow DOM summary IMMEDIATELY even if menu stays open!
    groupRow.click();
    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="g1"]');
      if (!p) throw new Error('Flyout did not open');
      return p;
    });
    flyout.querySelector<HTMLElement>('.agy-picker-group-member[data-agy-member-key="custom:models/deepseek-v3"]')!.click();
    expect(groupRow.querySelector('.agy-group-row-summary')?.textContent?.trim()).toBe('DeepSeek V3');

    // 3. Changing Codex 5.4 thinking effort via cascading effort panel updates lastUsedByGroup to Codex 5.4!
    groupRow.click();
    const flyout2 = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="g1"]');
      if (!p) throw new Error('Flyout 2 did not open');
      return p;
    });
    const codexEffortTrigger = flyout2.querySelector<HTMLButtonElement>(
      '.agy-picker-group-member[data-agy-member-key="custom:models/codex-5-4"] .agy-reasoning-trigger',
    )!;
    codexEffortTrigger.click();
    const effortPanel = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-reasoning-panel');
      if (!p) throw new Error('Effort panel did not open');
      return p;
    });
    effortPanel.querySelector<HTMLButtonElement>('.agy-reasoning-option[data-effort="xhigh"]')!.click();
    await vi.waitFor(() => {
      const saved = JSON.parse(f.window.localStorage.getItem('agy_picker_group_last_used_v1') || '{}');
      expect(saved.g1).toBe('custom:models/codex-5-4');
    });

    // 4. Live EN <-> VI switch updates mounted settingsBtn aria-label in place (non-vacuous!)
    const langSelect = await vi.waitFor(() => {
      const el = f.document.getElementById('agy-ui-language') as HTMLSelectElement | null;
      if (!el) throw new Error('Language selector not mounted');
      return el;
    });
    expect(settingsBtn.getAttribute('aria-label')).toBe('Model settings');
    langSelect.value = 'vi';
    langSelect.dispatchEvent(new f.window.Event('change', { bubbles: true }));
    expect(settingsBtn.getAttribute('aria-label')).toBe('Cài đặt mô hình');

    // Remove Settings modal so Tier 2 fallback runs (without data-testid="settings-button" on #real-sidebar-settings,
    // forcing the button/anchor fallback loop to actively skip chat link, chat button, and external anchor!)
    f.document.getElementById('temp-settings-modal')!.remove();

    // 5. Keyboard Enter on settingsBtn stops propagation to menu & skips untrusted/external candidates during Tier 2 fallback!
    const evilLinkClicked = vi.fn((e: Event) => e.preventDefault());
    const evilBtnClicked = vi.fn();
    const evilExternalClicked = vi.fn((e: Event) => e.preventDefault());
    const realSidebarClicked = vi.fn();
    const menuKeydownSeen = vi.fn();
    f.document.getElementById('evil-chat-settings-link')!.addEventListener('click', evilLinkClicked);
    f.document.getElementById('evil-chat-settings-btn')!.addEventListener('click', evilBtnClicked);
    f.document.getElementById('evil-external-anchor')!.addEventListener('click', evilExternalClicked);
    f.document.getElementById('real-sidebar-settings')!.addEventListener('click', realSidebarClicked);
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') menuKeydownSeen();
    });

    settingsBtn.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(menuKeydownSeen).not.toHaveBeenCalled();

    await vi.waitFor(() => {
      expect(realSidebarClicked).toHaveBeenCalledTimes(1);
    });
    expect(evilLinkClicked).not.toHaveBeenCalled();
    expect(evilBtnClicked).not.toHaveBeenCalled();
    expect(evilExternalClicked).not.toHaveBeenCalled();
  });

  it('cascades native built-in Thinking Effort options from inside a group flyout, delegates selection to the real Base UI option, and closes only the nested submenu on dismiss', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }),
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'gem-group',
            name: 'Gemini Webcustom',
            icon: 'layers',
            members: ['custom:models/codex-5-4', 'native:Gemini 4 Neon'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const refreshBtn = menu.querySelector<HTMLElement>('[data-testid="model-selector-header-refresh"]')!;
    refreshBtn.setAttribute('data-tooltip-id', 'refresh-tooltip');
    refreshBtn.innerHTML =
      '<svg class="native-refresh-icon" width="14" height="14" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>';
    const addCustomBtn = menu.querySelector<HTMLElement>('[data-testid="model-selector-add-custom-model"]')!;
    addCustomBtn.setAttribute('data-tooltip-id', 'add-custom-tooltip');
    addCustomBtn.innerHTML =
      '<svg class="native-add-icon" width="14" height="14" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg> Add custom model';
    const realNeonRow = f.document.getElementById('row-neon')!;
    realNeonRow.id = 'row-neon';

    // Simulate Base UI <Menu.SubmenuTrigger> (cxb + vF): touch pointerdown + mousedown mounts LK positioner/popup
    // without firing onDesktopClick; ArrowLeft on nativePopup closes ONLY the nested submenu.
    let pointerTypeSeen = '';
    let desktopClickBlockedByTouch = false;
    const desktopRowClicked = vi.fn();
    const effortOptionSelected = vi.fn();
    let nativePositioner: HTMLElement | null = null;
    let lastNativePositioner: HTMLElement | null = null;
    let nativePopup: HTMLElement | null = null;
    let arrowLeftClosedNested = 0;

    const closeSimulatedNativeSubmenu = () => {
      realNeonRow.setAttribute('aria-expanded', 'false');
      realNeonRow.removeAttribute('aria-controls');
      nativePositioner?.remove();
      nativePositioner = null;
      nativePopup = null;
    };

    const mountSimulatedNativeSubmenu = () => {
      if (nativePopup?.isConnected) return;
      nativePositioner = f.document.createElement('div');
      lastNativePositioner = nativePositioner;
      nativePositioner.className = 'z-[6000]';
      nativePositioner.style.position = 'fixed';
      nativePopup = f.document.createElement('div');
      nativePopup.id = 'native-neon-effort-popup';
      nativePopup.setAttribute('role', 'menu');
      nativePopup.setAttribute('data-open', '');
      nativePopup.setAttribute('data-nested', '');
      nativePopup.setAttribute('aria-labelledby', realNeonRow.id);
      nativePopup.innerHTML = `
        <div data-testid="model-selector-effort-header">
          <span>Thinking effort</span>
          <span data-testid="model-selector-effort-info" data-tooltip-id="effort-tip"><svg class="native-effort-info-svg" width="13" height="13" viewBox="0 -960 960 960"><path d="M440-280Z"/></svg></span>
        </div>
        <div role="menuitemradio" aria-checked="false" data-effort-item="minimal"><span data-testid="model-selector-effort-option" data-effort="minimal">Minimal</span></div>
        <div role="menuitemradio" aria-checked="false" data-effort-item="low"><span data-testid="model-selector-effort-option" data-effort="low">Low</span></div>
        <div role="menuitemradio" aria-checked="true" data-effort-item="medium"><span data-testid="model-selector-effort-option" data-effort="medium">Medium</span></div>
        <div role="menuitemradio" aria-checked="false" data-effort-item="high"><span data-testid="model-selector-effort-option" data-effort="high">High</span></div>
        <div role="menuitemradio" aria-checked="false" data-effort-item="xhigh"><span data-testid="model-selector-effort-option" data-effort="xhigh">Extra High</span></div>
      `;
      nativePopup.querySelectorAll<HTMLElement>('[role="menuitemradio"]').forEach((opt) => {
        opt.addEventListener('click', () => {
          effortOptionSelected(opt.dataset.effortItem);
          // Antigravity 2.41.1 PK (Menu.RadioItem) sets closeOnClick=false so xhigh stays open unless dismissed via ArrowLeft
          if (opt.dataset.effortItem !== 'xhigh') {
            closeSimulatedNativeSubmenu();
          }
        });
      });
      nativePopup.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          arrowLeftClosedNested++;
          closeSimulatedNativeSubmenu();
        }
      });
      nativePositioner.append(nativePopup);
      f.document.body.append(nativePositioner);
      realNeonRow.setAttribute('aria-controls', nativePopup.id);
      realNeonRow.setAttribute('aria-expanded', 'true');
    };

    realNeonRow.addEventListener('pointerdown', (e) => {
      pointerTypeSeen = (e as PointerEvent).pointerType || '';
      desktopClickBlockedByTouch = pointerTypeSeen === 'touch';
    });
    realNeonRow.addEventListener('pointercancel', () => {
      desktopClickBlockedByTouch = false;
    });
    realNeonRow.addEventListener('mousedown', (e) => {
      if (e.button === 0 && pointerTypeSeen === 'touch') {
        mountSimulatedNativeSubmenu();
      }
    });
    realNeonRow.addEventListener('click', () => {
      const blocked = desktopClickBlockedByTouch;
      desktopClickBlockedByTouch = false;
      if (!blocked) desktopRowClicked();
    });

    // Open Gemini Webcustom flyout
    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="gem-group"]');
      if (!el) throw new Error('Gemini Webcustom group row not mounted');
      return el;
    });
    groupRow.click();

    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="gem-group"]');
      if (!p) throw new Error('Group flyout did not open');
      return p;
    });

    // 1. Built-in effort-group member MUST render a trailing '>' reasoning trigger alongside its checkmark
    const builtinMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini 4 Neon"]',
    )!;
    const builtinTrigger = builtinMember.querySelector<HTMLButtonElement>('.agy-reasoning-trigger');
    expect(builtinTrigger).not.toBeNull();
    expect(builtinMember.querySelector('.agy-group-member-check')).not.toBeNull();

    // 2. Clicking '>' opens our top-layer Thinking Effort panel WITHOUT closing the group flyout,
    //    hides the offscreen native positioner via data-agy-native-effort-proxy="hidden",
    //    clones native [data-testid="model-selector-effort-info"] (never header refresh or add-custom button SVGs),
    //    and mirrors all 5 live native effort options!
    builtinTrigger!.click();
    const effortPanel = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-reasoning-panel');
      if (!p) throw new Error('Built-in cascading effort panel did not open');
      return p;
    });
    expect(flyout.isConnected).toBe(true);
    expect(nativePositioner?.dataset.agyNativeEffortProxy).toBe('hidden');
    expect(desktopRowClicked).not.toHaveBeenCalled();
    expect(effortPanel.querySelector('.agy-reasoning-info svg.native-refresh-icon')).toBeNull();
    expect(effortPanel.querySelector('.agy-reasoning-info svg.native-add-icon')).toBeNull();
    expect(effortPanel.querySelector('.agy-reasoning-info svg.native-effort-info-svg')).not.toBeNull();

    const options = Array.from(effortPanel.querySelectorAll<HTMLButtonElement>('.agy-reasoning-option'));
    expect(options.map((o) => o.querySelector('.agy-reasoning-option-label')?.textContent?.trim())).toEqual([
      'Minimal',
      'Low',
      'Medium',
      'High',
      'Extra High',
    ]);
    expect(options.find((o) => o.getAttribute('aria-checked') === 'true')?.textContent?.trim()).toBe('Medium');

    // 3. Pinning tooltip then pressing Escape unpins tooltip WITHOUT closing panel; second Escape closes panel + nested submenu
    const infoBtn = effortPanel.querySelector<HTMLButtonElement>('.agy-reasoning-info')!;
    const infoTip = effortPanel.querySelector<HTMLElement>('.agy-reasoning-tooltip')!;
    infoBtn.click();
    expect(infoTip.hidden).toBe(false);
    effortPanel.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(infoTip.hidden).toBe(true);
    expect(effortPanel.isConnected).toBe(true);
    expect(arrowLeftClosedNested).toBe(0);

    effortPanel.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(f.document.querySelector('.agy-reasoning-panel')).toBeNull();
    expect(arrowLeftClosedNested).toBe(1);
    expect(nativePopup).toBeNull();
    expect(lastNativePositioner?.dataset.agyNativeEffortProxy).toBeUndefined();
    expect(flyout.isConnected).toBe(true);
    expect(menu.hasAttribute('data-open')).toBe(true);

    // 3b. Pressing ArrowLeft on reopened mirror panel also dismisses only the panel + hidden native submenu
    builtinTrigger!.click();
    const effortPanelArrow = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-reasoning-panel');
      if (!p) throw new Error('Built-in effort panel did not reopen on click');
      return p;
    });
    effortPanelArrow.dispatchEvent(
      new f.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
    );
    expect(f.document.querySelector('.agy-reasoning-panel')).toBeNull();
    expect(arrowLeftClosedNested).toBe(2);
    expect(flyout.isConnected).toBe(true);

    // 4. Re-open via ArrowRight on builtinMember, then press Enter on "Extra High" -> delegates click FIRST to real Base UI option,
    //    then sends ArrowLeft to close PK (closeOnClick=false) and clears data-agy-native-effort-proxy!
    builtinMember.dispatchEvent(
      new f.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    const effortPanel2 = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-reasoning-panel');
      if (!p) throw new Error('Built-in effort panel did not reopen on ArrowRight');
      return p;
    });
    const extraHighBtn = Array.from(effortPanel2.querySelectorAll<HTMLButtonElement>('.agy-reasoning-option')).find(
      (btn) => btn.textContent?.trim() === 'Extra High',
    )!;
    extraHighBtn.dispatchEvent(
      new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(effortOptionSelected).toHaveBeenCalledWith('xhigh');
    expect(arrowLeftClosedNested).toBe(3);
    expect(nativePopup).toBeNull();
    expect(lastNativePositioner?.dataset.agyNativeEffortProxy).toBeUndefined();
    expect(f.document.querySelector('.agy-reasoning-panel')).toBeNull();
    expect(f.document.querySelector('.agy-picker-group-panel')).toBeNull();
    expect(JSON.parse(f.window.localStorage.getItem('agy_picker_group_last_used_v1') || '{}')['gem-group']).toBe(
      'native:gemini 4 neon',
    );

    // 5. Clicking the built-in member row directly afterward STILL triggers desktopRowClicked (pointercancel reset touch flag!)
    groupRow.click();
    const flyoutReopened = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="gem-group"]');
      if (!p) throw new Error('Flyout did not reopen');
      return p;
    });
    flyoutReopened
      .querySelector<HTMLElement>('.agy-picker-group-member[data-agy-member-key="native:Gemini 4 Neon"]')!
      .click();
    expect(desktopRowClicked).toHaveBeenCalledTimes(1);

    // 6. Group row aligns horizontally with native pl-2 rows (padding:4px 8px) and popout submenu CSS matches native Antigravity 2.41.1 LHc/LK/PK geometry (text-compact, py-1, gap-px, --nux-radius-md)
    const styleText = f.document.getElementById('agy-manager-style')?.textContent || '';
    expect(styleText).toContain(
      '.agy-picker-group-row{appearance:none;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;padding:4px 8px;margin:0;border:none;border-radius:var(--radius-md,6px);background:transparent;color:var(--secondary-foreground,#bcbdc6);font-family:var(--font-sans,inherit);font-size:var(--text-sm,12px);font-weight:var(--font-weight-normal,400);line-height:var(--text-sm--line-height,1.333333);',
    );
    expect(styleText).toContain(
      '.agy-picker-group-member{appearance:none;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;padding:4px 8px;margin:0;border:none;border-radius:var(--radius-md,6px);background:transparent;color:var(--secondary-foreground,#bcbdc6);font-family:inherit;font-size:var(--text-compact,13px);font-weight:var(--font-weight-normal,400);line-height:var(--text-compact--line-height,1.428571);',
    );
    expect(styleText).toContain('.agy-picker-group-member .agy-reasoning-value{font-size:inherit;line-height:inherit}');
    expect(styleText).toContain(
      '.agy-picker-group-panel{box-sizing:border-box;position:fixed;inset:auto;margin:0;z-index:5990;display:flex;flex-direction:column;gap:1px;min-width:224px;max-width:340px;max-height:min(70vh,420px);padding:4px;border:1px solid var(--glass-border,var(--border,rgb(255 255 255 / 0.085)));border-radius:var(--nux-radius-md,var(--radius-lg,10px));background-color:var(--glass,var(--card,#161618));color:var(--foreground,inherit);font-family:var(--font-sans,inherit);font-size:var(--text-compact,13px);line-height:var(--text-compact--line-height,1.428571);',
    );
    expect(styleText).toContain(
      '.agy-reasoning-panel{box-sizing:border-box;position:fixed;inset:auto;margin:0;z-index:6000;display:flex;flex-direction:column;gap:1px;min-width:160px;max-width:224px;padding:4px;border:1px solid var(--glass-border,var(--border,rgb(255 255 255 / 0.085)));border-radius:var(--nux-radius-md,var(--radius-lg,10px));',
    );
    expect(styleText).toContain(
      '.agy-reasoning-header{position:relative;display:flex;align-items:center;justify-content:space-between;gap:6px;',
    );
    expect(styleText).toContain(
      '.agy-reasoning-info{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;',
    );
    expect(styleText).toContain('.agy-reasoning-options{display:flex;flex-direction:column;gap:1px;');
    expect(styleText).toContain(
      '.agy-reasoning-option{appearance:none;display:flex;align-items:center;justify-content:space-between;gap:6px;',
    );
  });

  it('omits chevron trigger for plain non-effort built-in rows and closes hidden native submenu cleanly when switching between built-in and custom members', async () => {
    const htmlWithPlain = buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }).replace(
      '<div id="row-codex"',
      `<div id="row-plain-builtin" role="menuitem" class="flex items-center gap-1.5">
        <img data-icon="" data-testid="model-selector-icon" src="data:image/svg+xml,<svg/>" width="14" height="14" />
        <span>Gemini Plain Legacy</span>
      </div>
      <div id="row-codex"`,
    );
    const f = await createPickerFixture({
      html: htmlWithPlain,
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'mixed-group',
            name: 'Mixed Group',
            icon: 'layers',
            members: ['native:Gemini Plain Legacy', 'custom:models/codex-5-4', 'native:Gemini 4 Neon'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const realNeonRow = f.document.getElementById('row-neon')!;
    let arrowLeftCount = 0;
    let pointerTypeSeen = '';
    let nativePositioner: HTMLElement | null = null;
    let nativePopup: HTMLElement | null = null;

    realNeonRow.addEventListener('pointerdown', (e) => {
      pointerTypeSeen = (e as PointerEvent).pointerType || '';
    });
    realNeonRow.addEventListener('mousedown', (e) => {
      if (e.button === 0 && pointerTypeSeen === 'touch' && !nativePopup) {
        nativePositioner = f.document.createElement('div');
        nativePositioner.className = 'z-[6000]';
        nativePositioner.style.position = 'fixed';
        nativePopup = f.document.createElement('div');
        nativePopup.id = 'native-neon-switch-popup';
        nativePopup.setAttribute('role', 'menu');
        nativePopup.setAttribute('data-open', '');
        nativePopup.setAttribute('data-nested', '');
        nativePopup.setAttribute('aria-labelledby', realNeonRow.id);
        nativePopup.innerHTML =
          '<div data-testid="model-selector-effort-header">Thinking effort</div>' +
          '<div role="menuitemradio" aria-checked="true"><span data-testid="model-selector-effort-option" data-effort="medium">Medium</span></div>';
        nativePopup.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            ev.stopPropagation();
            arrowLeftCount++;
            realNeonRow.setAttribute('aria-expanded', 'false');
            realNeonRow.removeAttribute('aria-controls');
            nativePositioner?.remove();
            nativePopup = null;
          }
        });
        nativePositioner.append(nativePopup);
        f.document.body.append(nativePositioner);
        realNeonRow.setAttribute('aria-controls', nativePopup.id);
        realNeonRow.setAttribute('aria-expanded', 'true');
      }
    });

    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="mixed-group"]');
      if (!el) throw new Error('Mixed group row not mounted');
      return el;
    });
    groupRow.click();

    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="mixed-group"]');
      if (!p) throw new Error('Mixed flyout did not open');
      return p;
    });

    // 1. Plain non-effort built-in member must NOT render a chevron trigger
    const plainMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini Plain Legacy"]',
    )!;
    expect(plainMember).not.toBeNull();
    expect(plainMember.querySelector('.agy-reasoning-trigger')).toBeNull();

    const customMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="custom:models/codex-5-4"]',
    )!;
    const customTrigger = customMember.querySelector<HTMLButtonElement>('.agy-reasoning-trigger')!;
    const builtinMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini 4 Neon"]',
    )!;
    const builtinTrigger = builtinMember.querySelector<HTMLButtonElement>('.agy-reasoning-trigger')!;

    // 2. Open custom effort panel, then switch to built-in effort panel (single-panel exclusivity)
    customTrigger.click();
    await vi.waitFor(() => {
      const panel = f.document.querySelector<HTMLElement>('.agy-reasoning-panel');
      if (!panel) throw new Error('Custom panel did not open');
      expect(panel.getAttribute('aria-label')).toContain('Codex 5.4');
    });
    expect(customMember.dataset.agyEffortOpen).toBe('true');

    builtinTrigger.click();
    await vi.waitFor(() => {
      const panels = f.document.querySelectorAll<HTMLElement>('.agy-reasoning-panel');
      expect(panels.length).toBe(1);
      expect(panels[0].getAttribute('aria-label')).toContain('Gemini 4 Neon');
    });
    expect(customMember.dataset.agyEffortOpen).toBeUndefined();
    expect(builtinMember.dataset.agyEffortOpen).toBe('true');
    expect(nativePositioner?.dataset.agyNativeEffortProxy).toBe('hidden');

    // 3. Switch back to custom member -> closes built-in panel AND dismisses hidden native submenu cleanly
    customTrigger.click();
    await vi.waitFor(() => {
      const panels = f.document.querySelectorAll<HTMLElement>('.agy-reasoning-panel');
      expect(panels.length).toBe(1);
      expect(panels[0].getAttribute('aria-label')).toContain('Codex 5.4');
    });
    expect(flyout.isConnected).toBe(true);
    expect(arrowLeftCount).toBe(1);
    expect(nativePopup).toBeNull();
    expect(nativePositioner?.dataset.agyNativeEffortProxy).toBeUndefined();
    expect(builtinMember.dataset.agyEffortOpen).toBeUndefined();
    expect(customMember.dataset.agyEffortOpen).toBe('true');
  });

  it('cancels pending async native effort opens on plain-row hover or flyout close, dismisses late microtask popups, and ignores closed popups', async () => {
    const htmlWithPlain = buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }).replace(
      '<div id="row-codex"',
      `<div id="row-plain-builtin" role="menuitem" class="flex items-center gap-1.5">
        <img data-icon="" data-testid="model-selector-icon" src="data:image/svg+xml,<svg/>" width="14" height="14" />
        <span>Gemini Plain Legacy</span>
      </div>
      <div id="row-codex"`,
    );
    const f = await createPickerFixture({
      html: htmlWithPlain,
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'async-group',
            name: 'Async Group',
            icon: 'layers',
            members: ['native:Gemini Plain Legacy', 'native:Gemini 4 Neon'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const realNeonRow = f.document.getElementById('row-neon')!;

    // Pre-existing keepMounted closed popup should be ignored by findNativeEffortPopup(..., true)
    const staleClosedPopup = f.document.createElement('div');
    staleClosedPopup.id = 'stale-closed-neon-popup';
    staleClosedPopup.setAttribute('role', 'menu');
    staleClosedPopup.setAttribute('data-closed', '');
    staleClosedPopup.setAttribute('aria-hidden', 'true');
    staleClosedPopup.setAttribute('aria-labelledby', realNeonRow.id);
    staleClosedPopup.innerHTML =
      '<div role="menuitemradio" aria-checked="true"><span data-testid="model-selector-effort-option">Medium</span></div>';
    f.document.body.append(staleClosedPopup);
    realNeonRow.setAttribute('aria-controls', staleClosedPopup.id);

    let pointerTypeSeen = '';
    let arrowLeftClosedStray = 0;
    let delayedMountRuns = 0;
    let mountedStrayPopup: HTMLElement | null = null;
    let mountedStrayPositioner: HTMLElement | null = null;

    realNeonRow.addEventListener('pointerdown', (e) => {
      pointerTypeSeen = (e as PointerEvent).pointerType || '';
    });
    realNeonRow.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || pointerTypeSeen !== 'touch') return;
      // Simulate async React portal commit on microtask rather than synchronous mousedown
      queueMicrotask(() => {
        delayedMountRuns++;
        mountedStrayPositioner = f.document.createElement('div');
        mountedStrayPositioner.className = 'z-[6000]';
        mountedStrayPositioner.style.position = 'fixed';
        mountedStrayPopup = f.document.createElement('div');
        mountedStrayPopup.id = `async-neon-popup-${delayedMountRuns}`;
        mountedStrayPopup.setAttribute('role', 'menu');
        mountedStrayPopup.setAttribute('data-open', '');
        mountedStrayPopup.setAttribute('data-nested', '');
        mountedStrayPopup.setAttribute('aria-labelledby', realNeonRow.id);
        mountedStrayPopup.innerHTML =
          '<div role="menuitemradio" aria-checked="true"><span data-testid="model-selector-effort-option">Medium</span></div>';
        mountedStrayPopup.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            ev.stopPropagation();
            arrowLeftClosedStray++;
            realNeonRow.setAttribute('aria-expanded', 'false');
            realNeonRow.removeAttribute('aria-controls');
            mountedStrayPositioner?.remove();
            mountedStrayPopup = null;
          }
        });
        mountedStrayPositioner.append(mountedStrayPopup);
        f.document.body.append(mountedStrayPositioner);
        realNeonRow.setAttribute('aria-controls', mountedStrayPopup.id);
        realNeonRow.setAttribute('aria-expanded', 'true');
      });
    });

    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="async-group"]');
      if (!el) throw new Error('Async group row not mounted');
      return el;
    });
    groupRow.click();

    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="async-group"]');
      if (!p) throw new Error('Async flyout did not open');
      return p;
    });
    expect(flyout.getAttribute('aria-label')).toBe('Async Group models');

    const plainMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini Plain Legacy"]',
    )!;
    const builtinMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini 4 Neon"]',
    )!;
    const builtinTrigger = builtinMember.querySelector<HTMLButtonElement>('.agy-reasoning-trigger')!;

    // 1. Trigger open (pending async commit) -> staleClosedPopup MUST NOT trigger synchronous mirror mount;
    //    immediately hover plain non-effort row -> cancels pending open AND dismisses late microtask stray popup!
    builtinTrigger.click();
    expect(f.document.querySelector('.agy-reasoning-panel')).toBeNull();
    plainMember.dispatchEvent(new f.window.MouseEvent('mouseenter', { bubbles: false }));
    await settle();
    expect(delayedMountRuns).toBe(1);
    expect(arrowLeftClosedStray).toBe(1);
    expect(mountedStrayPopup).toBeNull();
    expect(f.document.querySelector('.agy-reasoning-panel')).toBeNull();
    expect(flyout.isConnected).toBe(true);

    // 2. Trigger open again -> immediately close flyout via Escape -> cancels pending open & closes stray popup!
    builtinTrigger.click();
    flyout.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(delayedMountRuns).toBe(2);
    expect(arrowLeftClosedStray).toBe(2);
    expect(mountedStrayPopup).toBeNull();
    expect(f.document.querySelector('.agy-picker-group-panel')).toBeNull();
    expect(f.document.querySelector('.agy-reasoning-panel')).toBeNull();
  });

  it('skips disabled native effort options on Home/End/Arrow navigation and localizes group flyout aria-label', async () => {
    const f = await createPickerFixture({
      html: buildPrimaryModelMenuHtml({ selectedRowId: 'row-neon' }),
      language: 'vi',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'nav-group',
            name: 'Nhóm AI',
            icon: 'layers',
            members: ['native:Gemini 4 Neon'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('primary-model-menu')!;
    const realNeonRow = f.document.getElementById('row-neon')!;

    let nativePositioner: HTMLElement | null = null;
    realNeonRow.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !nativePositioner) {
        nativePositioner = f.document.createElement('div');
        nativePositioner.className = 'z-[6000]';
        nativePositioner.style.position = 'fixed';
        const nativePopup = f.document.createElement('div');
        nativePopup.id = 'disabled-nav-neon-popup';
        nativePopup.setAttribute('role', 'menu');
        nativePopup.setAttribute('data-open', '');
        nativePopup.setAttribute('data-nested', '');
        nativePopup.setAttribute('aria-labelledby', realNeonRow.id);
        nativePopup.innerHTML = [
          '<div role="menuitemradio" aria-checked="false" aria-disabled="true"><span data-testid="model-selector-effort-option">Low</span></div>',
          '<div role="menuitemradio" aria-checked="true" aria-disabled="true"><span data-testid="model-selector-effort-option">Medium</span></div>',
          '<div role="menuitemradio" aria-checked="false"><span data-testid="model-selector-effort-option">High</span></div>',
          '<div role="menuitemradio" aria-checked="false"><span data-testid="model-selector-effort-option">Extra High</span></div>',
          '<div role="menuitemradio" aria-checked="false" aria-disabled="true"><span data-testid="model-selector-effort-option">Max</span></div>',
        ].join('');
        nativePositioner.append(nativePopup);
        f.document.body.append(nativePositioner);
        realNeonRow.setAttribute('aria-controls', nativePopup.id);
        realNeonRow.setAttribute('aria-expanded', 'true');
      }
    });

    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="nav-group"]');
      if (!el) throw new Error('Nav group row not mounted');
      return el;
    });
    groupRow.click();

    const flyout = await vi.waitFor(() => {
      const p = f.document.querySelector<HTMLElement>('.agy-picker-group-panel[data-agy-picker-group-id="nav-group"]');
      if (!p) throw new Error('Nav flyout did not open');
      return p;
    });
    expect(flyout.getAttribute('aria-label')).toBe('Các mô hình trong nhóm Nhóm AI');

    const builtinTrigger = flyout.querySelector<HTMLButtonElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini 4 Neon"] .agy-reasoning-trigger',
    )!;
    builtinTrigger.click();

    const panel = await vi.waitFor(() => {
      const el = f.document.querySelector<HTMLElement>('.agy-reasoning-panel');
      if (!el) throw new Error('Built-in mirror panel did not open');
      return el;
    });

    const optionButtons = Array.from(panel.querySelectorAll<HTMLButtonElement>('.agy-reasoning-option'));
    expect(optionButtons.map((btn) => btn.disabled)).toEqual([true, true, false, false, true]);
    // Checked option (Medium) is disabled, so initialFocus must land on the first enabled option (High).
    expect(f.document.activeElement).toBe(optionButtons[2]);

    const press = (key: string) => {
      panel.dispatchEvent(new f.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    };

    press('End');
    expect(f.document.activeElement).toBe(optionButtons[3]);

    press('ArrowDown');
    expect(f.document.activeElement).toBe(optionButtons[2]);

    press('ArrowDown');
    expect(f.document.activeElement).toBe(optionButtons[3]);

    press('ArrowUp');
    expect(f.document.activeElement).toBe(optionButtons[2]);

    press('ArrowUp');
    expect(f.document.activeElement).toBe(optionButtons[3]);

    press('Home');
    expect(f.document.activeElement).toBe(optionButtons[2]);
  });

  it('preserves pre-existing uppercase group IDs ("Coding") on save and writes groups.savedNotice to #agy-main-status', async () => {
    const f = await createPickerFixture({
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [{ id: 'Coding', name: 'Coding', icon: 'code', members: ['custom:models/codex-5-4'] }],
      },
    });

    const manageBtn = await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-manage-groups') as HTMLButtonElement | null;
      if (!btn) throw new Error('Model groups button not mounted');
      return btn;
    });
    manageBtn.click();

    await vi.waitFor(() => {
      const btn = f.document.getElementById('agy-groups-save-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) throw new Error('Modal still loading');
    });

    const deepseekCheck = f.document.querySelector<HTMLInputElement>('input[data-member-key="custom:models/deepseek-v3"]')!;
    deepseekCheck.checked = true;
    deepseekCheck.dispatchEvent(new f.window.Event('change', { bubbles: true }));

    f.document.getElementById('agy-groups-save-btn')!.click();

    await vi.waitFor(() => {
      expect(f.document.getElementById('agy-groups-save-btn')).toBeNull();
    });

    const saved = f.getGroupsConfig();
    expect(saved.groups).toHaveLength(1);
    expect(saved.groups[0].id).toBe('Coding');
    expect(saved.groups[0].members).toEqual(['custom:models/codex-5-4', 'custom:models/deepseek-v3']);
    expect(f.document.getElementById('agy-main-status')?.textContent?.trim()).toBe('Saved 1 model group(s).');
  });

  it('handles Antigravity 2.41.3 localized effort/badge/agent rows and excludes plan-locked/manage-api-key/plan-footer controls from picker groups', async () => {
    const html = `
      <button id="composer-trigger" type="button" data-testid="model-selector-trigger" aria-expanded="true" aria-controls="vi-2413-menu">
        <span>Gemini 4 Neon</span>
      </button>
      <div id="vi-2413-menu" role="menu" data-open="" data-state="open">
        <div class="flex items-center justify-between"><span>Mô hình</span><button data-testid="model-selector-header-refresh" type="button">R</button></div>
        <div id="vi-rows-wrap" class="flex flex-col gap-px">
          <div id="vi-native-neon" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
            <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
            <span>Gemini 4 Neon</span>
            <span class="opacity-70">Rất cao</span>
            <span class="badge">Mới</span>
          </div>
          <div id="vi-native-fallback" role="menuitem" class="flex items-center gap-1.5">Gemini 4 Carbon Trung bình</div>
          <div id="vi-custom-codex" role="menuitem" data-model="models/codex-5-4" class="flex items-center gap-1.5">
            <span>Codex 5.4</span>
          </div>
          <div id="vi-manage-api-key" role="menuitem" data-testid="model-selector-manage-api-key">Quản lý khoá API</div>
          <div data-testid="model-selector-plan-locked-group">
            <div id="vi-plan-locked" role="menuitem" data-testid="model-selector-plan-locked-item" data-model-label="Locked Ultra 9">
              <span>Locked Ultra 9</span>
            </div>
          </div>
          <div id="vi-plan-footer" role="menuitem" data-testid="model-selector-plan-footer">Upgrade Ultra</div>
          <div id="vi-main-agent" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5"><span>Tác nhân chính</span><span class="opacity-70">gpt-5</span></div>
          <div id="vi-subagent" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
            <span>Tác nhân phụ</span>
            <span class="opacity-70">Mặc định</span>
          </div>
        </div>
        <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">Xem mức sử dụng</div>
      </div>
    `;

    const f = await createPickerFixture({
      html,
      language: 'vi',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'grp-vi-native',
            name: 'Nhóm Gốc',
            icon: 'star',
            members: ['native:Gemini 4 Neon', 'native:Gemini 4 Carbon', 'custom:models/codex-5-4'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('vi-2413-menu')!;
    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="grp-vi-native"]');
      if (!el) throw new Error('Vietnamese group row not mounted');
      return el;
    });

    // Built-in rows with Vietnamese effort ("Rất cao", "Trung bình") and badge ("Mới") are matched and grouped
    expect(f.document.getElementById('vi-native-neon')!.style.display).toBe('none');
    expect(f.document.getElementById('vi-native-fallback')!.style.display).toBe('none');
    expect(f.document.getElementById('vi-custom-codex')!.style.display).toBe('none');

    // Non-model 2.41.3 rows remain visible and untouched, and localized Main Agent stays below group row
    expect(f.document.getElementById('vi-manage-api-key')!.style.display).not.toBe('none');
    expect(f.document.getElementById('vi-plan-locked')!.style.display).not.toBe('none');
    expect(f.document.getElementById('vi-plan-footer')!.style.display).not.toBe('none');

    const rowsWrap = f.document.getElementById('vi-rows-wrap')!;
    const children = Array.from(rowsWrap.children);
    expect(children.indexOf(groupRow)).toBeLessThan(children.indexOf(f.document.getElementById('vi-main-agent')!));

    // Open flyout and verify Vietnamese effort label "Rất cao" was extracted cleanly for Gemini 4 Neon
    groupRow.click();
    const flyout = await vi.waitFor(() => {
      const panel = f.document.querySelector<HTMLElement>(
        '.agy-picker-group-panel[data-agy-picker-group-id="grp-vi-native"]',
      );
      if (!panel) throw new Error('Vietnamese flyout did not open');
      return panel;
    });
    const neonMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini 4 Neon"]',
    );
    expect(neonMember).toBeTruthy();
    expect(neonMember?.querySelector('.agy-group-member-effort')?.textContent).toBe('Rất cao');

    // Non-model controls & localized role rows must NEVER leak into knownNativeModels storage
    const storedKnown = JSON.parse(f.window.localStorage.getItem('agy-known-native-models-v1') || '[]') as string[];
    expect(storedKnown).not.toContain('Quản lý khoá API');
    expect(storedKnown).not.toContain('Locked Ultra 9');
    expect(storedKnown).not.toContain('Upgrade Ultra');
    expect(storedKnown).not.toContain('Tác nhân chính');
    expect(storedKnown).not.toContain('Tác nhân phụ');
  });

  it('supports Antigravity 2.42.0 16-locale picker labels, new-badge variants, and mounted panel layout', async () => {
    const html = `
      <button id="composer-trigger-242" type="button" data-testid="model-selector-trigger" aria-expanded="true" aria-controls="menu-242">
        <span>Gemini 5 Test</span>
      </button>
      <div id="menu-242" role="menu" data-open="" data-state="open">
        <div data-testid="model-selector-panel">
          <div data-testid="model-selector-scroll-container">
            <div id="menu-242-header" data-testid="model-selector-header" class="flex items-center justify-between gap-2 text-sm px-2 pb-1">
              <span>Model</span>
              <button data-testid="model-selector-header-refresh" type="button" aria-label="Odśwież pakiet i przydział">R</button>
            </div>
            <div id="rows-242" class="flex flex-col gap-px">
              <div id="pl-native-242" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
                <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
                <span data-testid="model-selector-row-label">
                  <span data-testid="model-selector-row-label-text">Gemini 5 Test</span>
                  <span data-testid="model-selector-new-dot" aria-hidden="true"></span>
                  <span>Nowość</span>
                </span>
                <span class="opacity-70">Bardzo wysoki</span>
              </div>
              <div id="ja-native-242" role="menuitem" aria-haspopup="menu" class="flex items-center gap-1.5">
                <img data-icon="" data-testid="model-selector-icon" width="14" height="14" />
                <span data-testid="model-selector-row-label">
                  <span data-testid="model-selector-row-label-text">Gemini Zero</span>
                  <span>新機能</span>
                </span>
                <span class="opacity-70">なし</span>
              </div>
              <div id="custom-242-codex" role="menuitem" data-model="models/codex-5-4" class="flex items-center gap-1.5">
                <span data-testid="model-selector-row-label"><span data-testid="model-selector-row-label-text">Codex 5.4</span></span>
              </div>
              <div id="manage-api-key-242" role="menuitem" data-testid="model-selector-manage-api-key">Zarządzaj kluczem API</div>
            </div>
          </div>
        </div>
        <div role="menuitem" aria-haspopup="menu" data-testid="model-selector-view-usage">Zobacz wykorzystanie</div>
      </div>
    `;

    const f = await createPickerFixture({
      html,
      language: 'en',
      groupsConfig: {
        schemaVersion: 1,
        groups: [
          {
            id: 'grp-242',
            name: 'Grupa 2.42',
            icon: 'star',
            members: ['native:Gemini 5 Test', 'native:Gemini Zero', 'custom:models/codex-5-4'],
          },
        ],
      },
    });

    const menu = f.document.getElementById('menu-242')!;
    const groupRow = await vi.waitFor(() => {
      const el = menu.querySelector<HTMLElement>('.agy-picker-group-row[data-agy-picker-group-id="grp-242"]');
      if (!el) throw new Error('2.42 group row not mounted');
      return el;
    });

    expect(menu.querySelector('.agy-model-search-input')).toBeTruthy();
    expect(f.document.getElementById('menu-242-header')).toBeTruthy();
    expect(f.document.getElementById('pl-native-242')!.style.display).toBe('none');
    expect(f.document.getElementById('ja-native-242')!.style.display).toBe('none');
    expect(f.document.getElementById('custom-242-codex')!.style.display).toBe('none');
    expect(f.document.getElementById('manage-api-key-242')!.style.display).not.toBe('none');
    expect(menu.querySelector('[data-testid="model-selector-view-usage"]')!.style.display).not.toBe('none');

    groupRow.click();
    const flyout = await vi.waitFor(() => {
      const panel = f.document.querySelector<HTMLElement>(
        '.agy-picker-group-panel[data-agy-picker-group-id="grp-242"]',
      );
      if (!panel) throw new Error('2.42 flyout did not open');
      return panel;
    });
    const plMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini 5 Test"]',
    );
    const jaMember = flyout.querySelector<HTMLElement>(
      '.agy-picker-group-member[data-agy-member-key="native:Gemini Zero"]',
    );
    expect(plMember?.querySelector('.agy-group-member-effort')?.textContent).toBe('Bardzo wysoki');
    expect(jaMember?.querySelector('.agy-group-member-effort')?.textContent).toBe('なし');

    const storedKnown = JSON.parse(f.window.localStorage.getItem('agy-known-native-models-v1') || '[]') as string[];
    expect(storedKnown).not.toContain('Nowość');
    expect(storedKnown).not.toContain('Bardzo wysoki');
    expect(storedKnown).not.toContain('新機能');
    expect(storedKnown).not.toContain('なし');
    expect(storedKnown).not.toContain('Zarządzaj kluczem API');
    expect(storedKnown).not.toContain('Zobacz wykorzystanie');
  });
});

