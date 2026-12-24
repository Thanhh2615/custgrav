# Changelog

All notable changes to **CustGrav** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.3.4] — 2026-12-24

### Changed
- fix(overlay): support Antigravity 2.42.0 and 2.43.0 models settings

### Fixed
- **Antigravity 2.42.0 16-Locale Overlay Compatibility (`host-dom-labels.ts`):**
  - Added Polish (`pl`) translations across settings, model/usage, MCP, orchestrator/executor model, refresh, API-key, view-usage, effort, Main Agent/Subagent, and New badge matchers.
  - Added localized 2.42.0 `Refresh models` and `Refresh plan and quota` labels (including the picker header refresh aria-label), localized `None` effort words, and 2.42.0 `New` badge variants (`Nowość`, `Nowa`, `新機能`, `新規作成`, `新功能`, `新建`, `新增`, `새로 만들기`, `Nuova`, `Создать`).
- **Antigravity 2.43.0 Split Models Settings Compatibility (`host-dom-labels.ts`, `picker-observer.ts`):**
  - Added a dedicated 16-locale `models` host-label kind (`Models`/`Mô hình`/`Modele`/etc.) for the split `Models` Settings screen introduced in Antigravity 2.43.0 so `findSettingsMount()` remounts `#agy-custom-models-section` under the visible Models content instead of returning `null`.
  - Updated `clickModelsSettingsNav()` fallback to recognize localized singular `Models` tab labels when the `settings-nav-item-Models` test id is unavailable, while preserving legacy `Models & Usage`/MCP matching and ignoring hidden Usage screen refresh controls.

## [2.3.3] — 2026-12-18

### Fixed
- **Antigravity Desktop 2.41.3 Overlay & 15-Locale Compatibility (`host-dom-labels.ts`, `theme-and-dom.ts`, `picker-observer.ts`, `picker-groups-menu.ts`, `picker-groups-modal.ts`):**
  - Added the 2.41.3 plural English `refreshQuota` label (`"Refresh quota and credits data"`) so `findRefreshButton` no longer misclassifies Desktop as Standalone on English hosts.
  - Added shared `HOST_EXCLUDED_PICKER_CONTROL_SELECTOR` excluding Antigravity 2.41.3 non-model picker controls (`model-selector-manage-api-key`, `model-selector-plan-locked-group`, `model-selector-plan-locked-item`, `model-selector-plan-footer`, `model-selector-refresh`, `model-selector-mode-back`, `model-selector-mode-row`, `model-selector-mode-pill`, `model-selector-picker-effort-box`, `model-selector-picker-effort-pill`) from `menuItemRows`, row eligibility, effort detection, and token/icon sampling.
  - Replaced English-only effort, `New` badge, `Main Agent`/`Subagent`, and `Manage API Key` matchers with 15-locale helpers (`de`, `en`, `es`, `fr`, `id`, `it`, `ja`, `ko`, `pt-BR`, `ru`, `th`, `tr`, `vi`, `zh-CN`, `zh-TW`), including Thai/caseless-script and unspaced DOM span prefixes plus localized Agent Selector submenu guards.
- **Windows Post-Update Hook & ARM64 Installer Compatibility (`update-hook.ts`, `ipc-bridge.ts`):**
  - Made `resourcesPath` comparison in `scheduleCustgravUpBeforeInstall` case-insensitive on Windows (`Programs\antigravity` vs `Programs\Antigravity`) while preserving POSIX case sensitivity and rejecting blank paths.
  - Added `Antigravity-arm64.exe` to default `installerProcessNames` alongside `Antigravity-x64.exe`.

## [2.3.2] — 2026-12-17

### Changed
- fix(runtime): reuse cached native catalog on fetchAvailableModels failure

## [2.3.1] — 2026-12-16

### Added
- **Picker Model Groups (`picker-groups-store.ts`, `picker-groups-menu.ts`, `picker-groups-modal.ts`):**
  - Persistent atomic file-locked storage (`picker_groups.json` under the Antigravity config directory) supporting named custom + built-in model groups with revision checks (`409` optimistic concurrency protection) and corrupt-fallback recovery.
  - Native-styled hoverable and keyboard-navigable group rows in the primary model picker (`layers`, custom multi-color SVG icons across 12 designs and 6 color palettes) placed strictly below ungrouped built-in/Orchestrator rows and above ungrouped custom models.
  - XL no-blur Group Manager modal (`#agy-manage-groups`, `#agy-model-manage-groups`) featuring group creation, renaming, deletion, reordering, 5 filter pills (`All`, `Selected`, `Ungrouped`, `Built-in`, `Custom`), bulk select/clear, auto-group ungrouped custom models by provider, manual built-in model name entry, live picker preview, and stacked integration inside Add/Edit Model.
  - Summary subtitles showing the most recently used model in each group (falling back to the first member when never clicked) and a Quick Model Settings icon button in the primary model picker header.
  - Full EN/VI localization including `groups.pickerMenuAria` (`aria-label` on group flyout panels) and `groups.savedNotice` status confirmation on `#agy-main-status`.
- **Built-In Thinking Effort Cascade in Group Flyouts (`picker-observer.ts`, `picker-groups-menu.ts`):**
  - Built-in effort-capable models placed inside picker groups open a native-matched Thinking Effort submenu cascade bound cleanly to Antigravity's Base UI effort popup (`pointerdown`/`mousedown` proxy, async React portal cancellation, microtask stray-popup cleanup, and `Escape`/`ArrowLeft` dismiss).
- **Antigravity 2.41.1 & IDE 2.10.0 Compatibility (`host-dom-labels.ts`, `context-usage-preload.ts`, `ide.mjs`, `google-native-client.ts`, `up.mjs`):**
  - Expanded host label detection and context-usage `aria-label` selectors across 15 Antigravity 2.41.1 locales (`en`, `vi`, `ja`, `de`, `ko`, `zh-CN`, `zh-TW`, `fr`, `es`, `pt-BR`, `ru`, `it`, `pl`, `tr`, `th`) plus exclusion of Antigravity 2.41.1 header action buttons.
  - Updated Antigravity IDE native Windows support through `2.10.0` (verified binary hash and `2.5.5-2.10.0` client allowlist) and desktop `patchLanguageServer` routing via `custgrav up`.
- **Cloud Code Media RPC Passthrough (`google-forwarder.ts`):**
  - Added `uploadMedia` and `lookupMedia` passthrough handlers with >64 KiB upload bypass and extended timeout handling (`300s`).

### Changed
- **Overlay Refactoring & Code Hygiene (`theme-and-dom.ts`, `picker-groups-menu.ts`, `picker-observer.ts`):**
  - Extracted shared `NATIVE_EFFORT_WORD_RE`, `ROLE_SUBMENU_PREFIX_RE`, `canonicalPickerMemberKey`, `ensureBodyPanelZIndex`, and `positionAnchoredFlyoutPanel` helpers into `theme-and-dom.ts`.
  - Extracted `attachMemberEffortCascade` in `picker-groups-menu.ts` across custom and built-in flyout members, and unified `mountGlassEffortPanel` / `focusActivePanelOption` inside `mountPickerMenuController` for both custom reasoning panels and mirrored native effort panels.
- **Pixel-Exact Antigravity 2.41.1 Geometry & Output Cap Safety:**
  - Aligned custom/group picker rows, popout `text-compact` sizing, border radius tokens, and icon spacing (`4px 8px` row padding) with native Antigravity 2.41.1 rows while excluding informational `createInfoIcon` SVGs from native model-icon classification.
  - Added `safeCatalogMaxOutputTokens` normalization across `capabilities.ts`, `catalog-injector.ts`, and `model-management.ts`.

### Fixed
- **Colliding Custom DisplayName & `Main Agent` Guards (`picker-observer.ts`, `picker-groups-menu.ts`):**
  - Prevented unlabeled custom models whose `displayName` matches built-in effort-group rows from colliding with native built-in entries or misclassifying `Main Agent` as a built-in model, while failing closed on native-icon rows/triggers.
- **Built-In Effort Navigation & Async Portal Leaks (`picker-observer.ts`):**
  - Fixed `initialFocus`, `Home`, `End`, `ArrowDown`, and `ArrowUp` inside mirrored native effort panels so disabled (`aria-disabled="true"` / `disabled`) options are skipped cleanly even when the checked option itself is disabled.
- **Modal Validation, Last-Used Storage Cap & `isHostByokBadgeActive`:**
  - Relaxed modal group ID validation to preserve hand-edited uppercase IDs (such as `"Coding"`) while enforcing case-insensitive uniqueness, truncated normalized group names to `MAX_GROUP_NAME_LENGTH` before duplicate-name checks, and aligned `isValidLastUsedMemberKey` with the store's `240`-character limit.
  - Fixed `isHostByokBadgeActive` false positives on multilingual pending-relaunch / negated API-key status strings (`ja`, `de`, `ko`, `zh-CN`, `vi`, `th`, `tr`), Turkish `İ` case-folding, and French curly apostrophes (`’`).

### Security
- **Parent-Directory Symlink Guard (`file-resolver.ts`):**
  - Added per-segment `lstatSync` symlink verification across `storage.json` parent directories (including `Antigravity IDE` paths) before reading host storage metadata.

## [2.3.0] — 2026-12-15

### Added
- **Post-Update Patch Restoration (`update-hook.ts`):** New Windows host hook (`scheduleCustgravUpBeforeInstall`) that intercepts the Antigravity auto-updater (`quitAndInstall`) and the `app:relaunch` IPC handler, waits for the installer to exit and `resources/app.asar` to change (size/mtime fingerprint, 5-minute default timeout), then runs `custgrav up --mode desktop --no-build --no-doctor` detached and relaunches Antigravity with the original `process.argv` arguments.
- **Installer-Aware Update Helper Contract (`ipc-bridge.ts`):** `buildDesktopUpdateHelperSource` now accepts `relaunchArgs`, `waitForInstaller`, `archiveFingerprint`, `installerProcessNames`, `installerWaitTimeoutMs`, `relaunchOnFailure`, and `relaunchOnTimeout`; the generated helper polls `tasklist` for NSIS/Antigravity installer processes, requires a stable 1.5s clear window and an unlocked archive, and fails closed when the update archive never changes.
- **Patcher Coverage for `dist/updater.js` and `dist/ipcHandlers.js`:** `planRuntimePatch` now injects `require('./custgrav/host/update-hook')` into the electron-updater call site (setting `autoRunAppAfterInstall = false` when the hook is scheduled) and replaces the unique `app.relaunch({ args })` call, growing the planned vendor edits from three to five files (the `ipcHandlers.js` edit is optional when the vendor file is absent).

### Changed
- **Archive Unlock Now Returns a Verdict:** `waitForArchiveUnlock` returns `true`/`false` instead of silently returning; a locked or missing `app.asar` after the installer run is treated as an incomplete update rather than patched blindly.
- **Idempotent Runtime Patching:** Files already carrying the `custgravUpdateHook`/`custgravScheduled` markers are returned unchanged, so repeated patch runs never double-inject the hook.

### Fixed
- **Relaunch Argument Preservation:** The update helper relaunches Antigravity with the captured `process.argv.slice(1)` instead of an empty argument list, keeping IDE and launch flags intact.
- **Failure and Timeout Recovery:** When the patch run fails or the installer never replaces the archive, the helper relaunches the unpatched Antigravity instead of leaving the user with no window, and logs the exact stage in `custgrav-update.log`.

### Security
- **Fail-Closed Anchor Validation (`runtime-patch.mjs`):** The patcher aborts with `UNSUPPORTED_RUNTIME` when the expected `electron-updater` require, `quitAndInstall` call, or unique relaunch anchor is missing or duplicated.
- **Hardened Helper Launch:** The helper file is written with mode `0o600` and the `wx` flag (refusing symlinks and existing files), spawned detached with `NoDefaultCurrentDirectoryInExePath=1`, and installer detection is bounded by `tasklist` timeouts.

## [2.2.1] — 2026-12-14

### Changed
- fix(update): install GitHub release tarball instead of npm registry package

## [2.2.0] — 2026-12-14

### Changed
- feat(cli): add custgrav update to self-update and restore the host patch

## [2.1.6] — 2026-12-14

### Changed
- fix(patcher): support Antigravity 2.40.0 baseLsArgs httpServerPort spread
- feat(cli): auto-open Model Manager UI on IDE/zero-patch --launch

### Added
- **`custgrav up --launch` Browser UI Auto-Open & `--no-open`:** Automatically open the browser Model Manager UI when launching Antigravity in IDE or Zero-Patch mode (`custgrav up --launch` and Quick Menu option `2`), add `--no-open` to opt out (rejecting contradictory `--open --no-open`), and align CLI help and EN/VI reference documentation.

### Fixed
- **Antigravity Desktop v2.40.0 `baseLsArgs` Compatibility (`UNSUPPORTED_RUNTIME`):** Extend `validateSharedLsArgs` (`validateBaseLsSpreads`) in `runtime-patch.mjs` to accept the optional `...(opts.httpServerPort !== undefined ? ['--http_server_port', String(opts.httpServerPort)] : [])` spread added in Antigravity `2.40.0` `dist/lsDefaults.js`, while continuing to fail closed on unrecognized, optional-chaining, or duplicate spreads.

## [2.1.5] — 2026-12-11

### Changed
- fix(runtime): normalize ultra reasoning to max on OpenAI wire

### Fixed
- **OpenAI-Compatible `ultra` Reasoning 400:** Normalize the `ultra` UI effort to `max` on OpenAI Chat Completions and Responses wire payloads, so models that advertise `ultra` but reject it upstream (e.g. Cockpit GPT-6.2 Sol) no longer return HTTP 400; the settings UI keeps the `ultra` option.

## [2.1.4] — 2026-12-10

### Added
- **English & Vietnamese Desktop UI Localization (`overlay`):** Added independent `Auto / Tiếng Việt / English` language preference (`#agy-ui-language`), live in-place `WeakMap`-backed DOM bindings without remounting modals or losing drafts, localized EN/VI host Settings and picker recognition (`host-dom-labels.ts`), HTML5 `translate="no"` + `lang` scoping on CustGrav roots, and structured live `UiError` handling across Settings, Model Manager, Diagnostics, Roles & Swarm, and Google Fleet.
- **Orchestrator/Executor Roles & Swarm Management:** Added the 4-tab **Roles & Swarm** modal (**Models**, **Swarm**, **Advanced**, **Preview**), per-row **Swarm** toggles/badges, CLI flags (`custgrav models roles set`), and merge-only Swarm custom model suggestion support across vault, catalog, engine, and docs.

## [2.1.3] — 2026-12-09

### Fixed
- **Antigravity Desktop v2.39.0 Shimmed `BaseWindow` IPC Regression (`IPC_ORIGIN_DENIED`):** Updated `desktop-hook.ts` to classify both pure `BaseWindow`s and Antigravity v2.39.0 shimmed `BaseWindow`s (where `Object.defineProperty(baseWin, 'webContents', { get: () => hubWcv.webContents })` is defined on the `BaseWindow` instance) via `instanceof BrowserWindow`, `BrowserWindow.getAllWindows()`, and `contentView.children` ownership — resolving `Error: IPC_ORIGIN_DENIED` across `storage:*` IPC channels.
- **Inactive / Post-Load `BaseWindow` Attachment Timing:** Added `dom-ready` lifecycle tracking, destroyed-ID tombstones (`destroyedWebContentsIds`), and a fail-closed on-demand `onUnrecognizedSender` resync path for inactive `BaseWindow` Hub views without weakening empty-allowlist enforcement.

### Security
- **Default-Session & Shimmed-Getter Isolation (`desktop-hook.ts` / `ipc-bridge.ts`):** Enforced `session.defaultSession` matching to reject built-in browser tab `WebContentsView`s (`persist:hub-browser-*`) and SSH `BrowserWindow`s (`persist:ssh-*`), activated BaseWindow hub mode immediately upon detecting a Hub `BaseWindow` (closing pre-navigation races), failed closed when a shimmed `webContents` getter throws or returns falsy, and validated `senderFrame.url`/origin in `ipc-bridge.ts` before invoking `onUnrecognizedSender` (zero side effects on denied origins).

## [2.1.2] — 2026-12-09

### Fixed
- **Antigravity Desktop v2.39.0 `BaseWindow` / `WebContentsView` IPC Tracking:** Extended `desktop-hook.ts` to track pure `BaseWindow` Hub child `WebContentsView`s (with `WINDOW_ORIGIN` parity, safe destroyed-object property guards, initial-load `did-fail-load`/`preload-error` diagnostics, and `browser-window-focus` rescan for offscreen-attached views) while rejecting `<webview>` guests and auxiliary local-preview/remote `BrowserWindow`s.
- **Conversation Forking Git Worktrees:** Updated `file-resolver.ts` to admit validated depth-1 and depth-2 linked git worktrees under `~/.gemini/antigravity/worktrees/` without requiring VS Code `storage.json` while enforcing `gitdir` backlink, `commondir`/worktree-nesting, `HEAD`, `O_NOFOLLOW`, `deniedDirs`, `.git`, and symlink guards.
- **Personal Gemini API Keys & `zero-patch` Hygiene:** Passed native `/v1|v1beta/models*` requests carrying a real `x-goog-api-key`/`?key=` directly to Google (preserving `models/custom-*` and `custgrav-zero-patch-local` routing), gated synthetic `GEMINI_API_KEY` injection in `custgrav zero-patch launch` behind opt-in `--synthetic-gemini-key` (handling Windows case-insensitive env keys cleanly), and added BYOK / enterprise MCP Store allowlist notices in `doctor` and Settings overlay.
- **Native Context Ring Coexistence & Protobuf v2.39 Hardening:** Yielded `context-usage-preload.ts` cleanly to visible native `[data-testid="context-usage-indicator"]` (with `data-quotable-pane-cascade-id` split-pane support and ignored-mutation / debounced coexistence filtering), and hardened `findModelEntryFieldTag()` in `protobuf-codec.ts` to require nested model entries with field `#1` string/bytes so v2.39 repeated string fields never win tag selection.

### Security
- **Fail-Closed IPC Empty Allowlist (`ipc-bridge.ts`):** Enforced `allowedWebContentsIds` membership even when an empty `Set` is passed (while keeping omitted-set behavior unchanged).
- **Upstream Error Status Preservation (`CWE-636/755`):** Preserved upstream non-2xx HTTP status codes, raw bytes, and sanitized `Content-Type`/`Content-Encoding` headers on `GET /v1|v1beta/models` instead of masking errors as HTTP 200.
- **Comprehensive Log Secret Redaction (`CWE-532`):** Exported `scrubConsoleValue()` in `http-helpers.ts` (cross-realm `Error` copies, JSON-quoted keys, URL credentials, `Basic` auth, `Buffer`/`TypedArray` masking, expanded secret key patterns, throwing-getter safety), scrubbed `desktop-hook.ts` `console.error` / `dialog.showErrorBox` fail-closed, and scrubbed `model-store.ts` warnings before invoking `options.onWarn` or `console.warn`.
- **Hub Console HTML Escaping (`CWE-79`):** Escaped all interpolated row cells and guarded `Number.isFinite` cost formatting across `activity.js` (`renderHistoryTable`), `core.js` (`buildReqRows`), and `operations.js` (`toggleSessDetail`, `sessCompare`).

## [2.1.1] — 2026-12-08

### Changed
- fix(cli): default dataDirectory in proxy serviceCommand
- fix(overlay): scope modal card sizing away from native .agy-dialog

## [2.1.0] — 2026-12-08

### Changed
- feat(runtime): harden overlay and IPC UX and add gateway alias auto-sync
- feat(hub): align console contracts and add conditional ETag on model endpoints

## [2.0.5] — 2026-12-08

### Changed
- fix(overlay): add searchable paginated inline model loader in model modal
- docs(license): add Apache-2.0 attribution and thanks for vahapogut/antigravity-add-model

## [2.0.4] — 2026-12-08

### Changed
- fix(overlay,updater): decorate Settings Tlc model pickers and track installedCommit

## [2.0.3] — 2026-12-08

### Changed
- ci(release): publish GitHub Releases only and remove npm publish step

## [2.0.2] — 2026-12-08

### Changed
- fix(test): wait for drain backpressure in /GetAvailableModels buffer limit test

## [2.0.1] — 2026-12-08

### Added
- **Automated Main-Branch Version Bump & Release Pipeline:** Added zero-dependency `packages/cli/build/bump-version.mjs` (`npm run release:bump`) and extended `.github/workflows/release.yml` so every push to `main` automatically bumps SemVer when the current version is already tagged (skipping `[skip release]` commits to prevent loops), creates the matching `vX.Y.Z` tag, verifies all checks, publishes a GitHub Release with tarball + `SHA256SUMS.txt`, and publishes to npm with SHA-512 SRI retry safety.

### Fixed
- **1-Click `Update now` Lockfile Sync:** Updated `applyUpstreamUpdate()` so clicking **Update now** automatically runs `npm ci --ignore-scripts` whenever `package-lock.json` changed since the running build (both before fast-forward merge and when the local checkout was already merged), returning `LOCKFILE_INSTALL_FAILED` with a manual fallback command only if installation fails.
- **Cross-Platform CI Matrix Stability:** Enforced LF line endings on `NOTICE`, `LICENSE`, and `THIRD_PARTY_LICENSES/**` in `.gitattributes` (Windows checkout); updated `BUG-3b` host `storage.json` test isolation to set `HOME` on macOS (`darwin`); and respected `res.write()` backpressure (`drain`) in the `16 MiB` forwarding abort test (Ubuntu Node 24).

## [2.0.0] — 2026-12-08

### Breaking Changes
- **Monorepo Layout:** Split flat source/gateway trees into four `npm` workspaces under `packages/`: `@custgrav/kernel`, `@custgrav/runtime`, `@custgrav/hub`, and `@custgrav/cli` with a single root `package-lock.json`.
- **Node.js Requirement:** Raised minimum supported runtime to **Node.js >= 22.13.0** (native `node:sqlite`).
- **Unified CLI & Shell Wrapper Removal:** Replaced loose `scripts/*.mjs` files and platform shell wrappers with `custgrav` (`packages/cli/bin.mjs`).
- **Clean-Break Runtime Namespaces:** Rotated installer state home (`custgrav`), environment override (`CUSTGRAV_STATE_DIR`), OpenAI prompt cache key domain (`custgrav:openai-prompt-cache-key:v2`), loopback bridge session token (`custgrav-session-token`), and internal runtime directory (`dist/custgrav/` inside patched desktop archives). See [docs/guides/upgrading-to-v2.md](docs/guides/upgrading-to-v2.md).
- **Build Manifest Integrity:** Replaced the static hardcoded build-file list with a generated SHA-256 `packages/runtime/dist/manifest.json` verified during `host` preflight and `doctor` diagnostics.
- **Unshipped Legacy Shell Removal:** Removed unused desktop vendor shell scaffolding and dropped `electron-updater` and `shell-env` dependencies while keeping IPC bridge sender validation tests intact.

### Added
- **Self-Contained `custgrav` npm Package:** Configured root `package.json` metadata (`repository`, `bugs`, `keywords`, `publishConfig` with npm provenance, strict `files` allowlist), bundled required runtime dependencies (`@electron/asar`, `typescript`, `dotenv`, `undici`, `@modelcontextprotocol/sdk`, `electron-log`), vendored ESM `@custgrav/kernel` into `packages/hub/dist/kernel/` via `packages/cli/build/sync-hub-kernel.mjs`, removed unused `chrome-devtools-mcp` and `chart.js` (vendored UMD), and added `PREBUILT_PACKAGE` guard in `custgrav up` plus lazy Desktop patcher loading via zero-dep `packages/cli/commands/manifest.mjs`.
- **Friendly One-Command & Interactive CLI (`custgrav up`, `custgrav menu`, `proxy restart`):** Added `custgrav up` (alias `custgrav apply`, plus `npm run up` / `apply`) to check/rebuild stale workspace artifacts in source checkouts, auto-detect IDE vs Desktop vs Zero-Patch installations, apply host configuration, launch Desktop apps (`--launch`) or open the Zero-Patch browser UI (`--open`), restart the loopback proxy (`custgrav proxy restart`), and print a concise `doctor` summary; added an interactive numbered menu (`custgrav` in TTY / `custgrav menu`) including guided Orchestrator/Executor role assignment without typing internal slugs, plus consistent `--help` / `-h` (exit `0`) across all subcommands.
- **Streamlined Settings Overlay (`Restart`, Tooltips, Inline 1-Click Controls, Opt-In Update Check):** Added an always-accessible header **Restart** button (`storage:restart-runtime`) for relaunching Antigravity or reloading the standalone proxy in place, reusable `.agy-ui-tooltip` glass hover/focus tooltips replacing unnecessary modals for **Test generation**, **Test tools**, **Effort variants**, and empty **Discover local** checks, 1-click inline **Sync**, **Orchestrator**, and **Executor** row buttons, and an opt-in upstream update checker (`Check update`, `Auto-check`, `Update now`, `~/.gemini/antigravity/custgrav_install.json`) supporting source git checkouts while guiding npm installs to `npm i -g custgrav@latest`.
- **Native Orchestrator, Executor & Opt-In Swarm Role Controls:** Opted-in custom models (`nativeRoles`) merge cleanly into both Cloud Code (`listExperiments`) and AICode Mendel (`:fetchConfig`) responses with live upstream catalog filtering, fail-closed policy customization (`~/.gemini/antigravity/orchestrator_roles_config.json`), `custgrav models roles`, `AICODE_ENDPOINT_URL` IDE injection, and **Orchestrator roles** modal controls. Added opt-in **Swarm defaults** (`swarmDefaultWorkerModel` and `includeCustomInSwarmSuggestedModels`, both **OFF by default**) configurable via `orchestrator_roles_config.json`, `custgrav models roles set` (`--swarm-default-worker`, `--include-swarm-suggested`), and the Orchestrator roles modal.
- **3-Layer Zero-Hardcode Thinking Effort Discovery:** Parses provider `supportedReasoningEfforts`, `defaultReasoningEffort`, and `supported_parameters`, hides `Thinking effort` only when unsupported or `no-think/*`, deduplicates wire-identical levels across Adaptive Anthropic and budget-mapped providers, and exposes `storage:refresh-model-metadata`.
- **Codex CLI Local OAuth & Zero-Patch IDE Fallback:** Added `openai-codex` (`codex-local`) OAuth credential discovery (`$CODEX_HOME/auth.json` or `~/.codex/auth.json`, pinned to `https://chatgpt.com/backend-api/codex/responses`), OpenAI Responses background-task reasoning guard (`backgroundGuard`, default input threshold `4000` tokens), and opt-in `custgrav zero-patch` IDE fallback.
- **`--show-token` CLI Redaction Flag:** `custgrav proxy`, `custgrav zero-patch`, and `custgrav up` omit raw `#token=` bearer fragments from default stdout and `--json` output unless `--show-token` is passed explicitly.
- **`@custgrav/kernel`:** Strict TypeScript (`strict: true`) dual ESM+CJS shared package containing pure protocol codecs (Google, Ollama, media, tool calls, degraded tool sanitizer), capability detection, reasoning effort validation, inline `<think>` parsing, signature sanitization, usage normalization, and bounded LRU `CompatOptOutCache` (max 256 entries, post-2xx only).
- **Modular Offline-First Web Console (`packages/hub/console/`):** Split the 209 KB inline HTML monolith into `index.html`, `console.css` (Slate & Teal design system with local system font stack), `login.html`, `logo.png` (`brand/logo.png`), and 8 modular vanilla JavaScript files under `console/js/`.
- **Hub Parity Fixes:** Wired shared `VALID_REASONING_EFFORTS` into Console API validation, forwarded `thoughtSignature` and `redactedThinking` across hub engine/server streams, and cleared Anthropic compatibility opt-outs on `server.close()`.
- **Bilingual Diátaxis Documentation (EN + VI):** Fresh 1:1 symmetric English (`docs/`) and Vietnamese (`docs/vi/`) documentation sets with automated parity and link checks.
- **Compliance, Provenance & Release Automation:** Added root `NOTICE`, `packages/hub/LICENSE` (MIT scope for `@custgrav/hub`), `THIRD_PARTY_LICENSES/` (`antigravity-proxy` and `Chart.js v4.4.7`), `SECURITY.md`, `.github/dependabot.yml`, and `.github/workflows/release.yml` (npm provenance publishing + GitHub Release creation).

### Changed
- **Deterministic `build-info.js` & `manifest.json`:** Updated `emitBuildInfo()` in `packages/cli/build/bundle-overlay.mjs` to emit `{ version, commit: "", branch: "" }` by default (removing live git `HEAD`/`branch` injection unless opted in via `CUSTGRAV_RELEASE_COMMIT` / `CUSTGRAV_RELEASE_BRANCH`) so `packages/runtime/dist/` and `manifest.json` remain deterministic across commits and branches.
- **Cohesive Runtime Engine:** Extracted `prompt-cache.ts`, `upstream-errors.ts`, `http-helpers.ts`, and `file-resolver.ts` from `engine/request-executor.ts` and `engine/server.ts`.
- **Grouped Hub Domain Modules:** Consolidated tiny hub helpers into `support.ts` (pure leaf module) and `auth.ts`, renamed `dashboard.ts` to `console-api.ts`, relocated context templates into `packages/hub/templates/`, and organized modules into `storage/`, `providers/`, and `context/`.
- **CLI & Telemetry Reliability:** Made `zero-patch status` fail-closed on unreadable state, added atomic two-phase `state.json` writes and stale-PID lock recovery across `zero-patch` and `proxy`, tolerated macOS `/var`/`/tmp`/`/etc` root aliases and Linux distro binary symlinks, added `'openai-codex'` format mapping to telemetry MCP, and made `collectBody()` in Hub Console API UTF-8 chunk-safe with timeout/abort handling.
- **User-Agent:** Updated OpenCode header user-agent to `custgrav/2.0.0`.

### Fixed
- **`/boost` Subagent Routing 409 & Anti-Spoofing Guard:** Skipped leading marker-free text-only `SYSTEM_MESSAGE` / `developer` / `system` preambles with linear `O(n)` parsing in `subagent-routing.ts` (preserving `isDeliveredSystemMessage()` anti-spoofing and tag-smuggling checks), fixing spurious HTTP `409` errors on `/boost` child requests, and closed a pre-existing `[functionResponse, marker]` bypass.
- **`/swarm` Worker Model Inheritance:** Added `rewriteSwarmCall()` so parent sessions running marker- or failover-routed custom models cleanly populate omitted `args.model` on `swarm` worker `add`/`model` calls (and honor opt-in `swarmDefaultWorkerModel`, failing closed when unavailable) without overwriting explicit `args.model` values or injecting markers into `args.brief`.
- **`/grill-me` `ask_question` & Hub Tool Calling:** Added `ask_question` alias resolution (`AskUserQuestion`, `ask_user_question`, `askQuestion`, `ask-question`, `request_user_input`, `prompt_user`) and non-mutating `normalizeLiveAskQuestionArgs()` in `translators/utils.ts`, alongside `@custgrav/hub` schema, `toolConfig`, and streaming tool-call fixes.
- **Built-In Skills Compatibility (Kernel, Runtime & Hub):**
  - Expanded vision capability detection (`@custgrav/kernel/capabilities`) for GPT-4.1 / GPT-4.5 / GPT-5–9 (including GPT-6), Qwen-VL, and GLM-V models while keeping text-only boundary models `false`.
  - Tightened Anthropic `degraded-tools.ts` history sanitization so `is_error === false` and zero-required-arg tool calls (`zeroRequiredTools`) are not falsely neutralized.
  - Added M432 8-section continuation/compaction prompt detection in `kernel/reasoning.ts` alongside 6- and 7-section checks.
  - Added `.ipynb` / `.sh` / `.bash` / `.zsh` attachment extensions/MIME types, `~/.gemini/antigravity/scratch/` safe subdir, request-scoped active workspace roots extracted strictly from trusted `systemInstruction` (`<user_information>`), and binary PDF/audio/video guards (`isBinaryAttachment()` + depth-bounded recursive `functionResponse.parts` base64 `inlineData` resolution instead of UTF-8 text decoding).
  - Added Antigravity v2 `write_file` / `edit_file` `ArtifactMetadata` handling (`<user_information>` parser), mid-turn `system`/`developer` message deferral while tool calls/outputs are pending (`openai.ts` and `openai-responses.ts`), OpenAI Responses structured output mapping (`text.format` `json_schema` / `json_object`) with `no-think/*` guard, recursive copy-on-write scalar coercion (`coerceSchemaScalarArgs()`) + `ToolSummary` alias, and Hub `run_command` `toolSummary` & nested `functionResponse.parts` handling.
- **Base UI Inline Orchestrator Submenu & Flyout Animation:** Fixed inline nested Base UI Orchestrator submenu icon (`data-agy-icon-slot`), effort value, and chevron rendering with direct-owner menu scoping (`isOwnedByMenu`) and `data-open`/`data-closed` tracking; matched native `150ms` `animate-slideIn` enter transition (`data-starting-style`, `prefers-reduced-motion: reduce` -> `data-instant`) and `100ms` hover-intent flyout delay (`0ms` on click / `ArrowRight`).

### Security
- **Dependency CVE Remediation & Lockfile Integrity:** Upgraded `@modelcontextprotocol/sdk` (`1.32.2`), `@electron/asar` (`4.3.4`), `cross-spawn` (`7.1.2`), `hono` (`4.13.24`), and `@hono/node-server` (`2.1.11`) with clean SHA-512 lockfile entries (`npm audit --omit=dev` clean).
- **Runtime Hardening:** Added canonicalized path + segment-by-segment symlink walk, `O_RDONLY | O_NOFOLLOW`, TOCTOU `fstatSync` checks, directory allowlist/denylist, and MIME/extension validation in `file-resolver.ts` (shared with `translators/images.ts`); closed credential decryption oracles (`enc:`/`local-gcm:`/`fallback:`/`DECRYPTION_FAILED` rejected from callers in `resolveGateway`, `resolveProbe`, and `model-store.ts`); enforced `validateCredentialTransition()` on `google-cloudcode` and restricted production Google OAuth endpoints to official HTTPS port 443; tightened Electron IPC `isAllowedIpcSender()` (main-frame only, `<webview>` rejection, traversal-free `file://`, optional `WINDOW_ORIGIN` pinning); added URL query-string scrubbing (`sanitizeUrlForLog()`) and global log redaction hook; switched default `custom_models.json` writes to atomic `0o700`/`0o600`; guarded against prototype pollution in `extraBody` / `deepMergeObjects()`; added explicit `{ authTagLength: 16 }` on AES-256-GCM decipher; escaped Unicode single quotes and rejected control newlines in PowerShell `Set-Location`.
- **Hub & Web Console Hardening:** Added strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` headers; pinned optional provider icons to `simple-icons@16.40.0` with `referrerpolicy="no-referrer"`; added per-IP sliding-window rate limiting (`429` + `Retry-After`) on `/api/auth/login` and Basic Auth, bounded `SESSIONS` cache (`MAX_SESSIONS = 1000`), `currentPassword` verification + session revocation on credential rotation, and SHA-256 hashing prior to `timingSafeEqual`; validated `POST /api/pricing` and `POST /api/local/apply` schemas with full HTML escaping (incl. `&#39;`); rejected invalid/ReDoS regexes (`400`) and escaped glob metacharacters in `POST /api/blocklist`; cleared stored API keys on `*_BASE_URL` origin changes; clamped SQLite search pagination (`DEFAULT = 20`, `MAX = 50`); enabled atomic `0o600` config writes, secret log scrubbing, and explicit plaintext-HTTP startup warning when `AG_GATEWAY_REMOTE=true` binds non-loopback.

## [1.0.0] — 2026

*(Untagged initial standalone baseline; initial repository commit `f9ffbd8` recorded on `2026-12-06`.)*

### Core Proxy & Protocol Translators
- **Multi-Protocol Translation:** Bidirectional Gemini wire proxy translating to **OpenAI Chat Completions**, **OpenAI Responses API**, **Anthropic Messages**, and **Gemini-compatible** endpoints with streaming, tool calling, prompt cache key affinity, and vision/image inputs.
- **Thought Signature & Reasoning Hygiene:** Multi-turn reasoning replay, reasoning effort routing, thought-signature sanitization, and AICode Mendel payload normalization.
- **Resilience & Security:** Per-model circuit breaker with half-open probe ownership tokens, configurable retries and fallback chains, loopback security checks (`Sec-Fetch-Site` / host validation), and OS-backed / AES-256-GCM credential encryption.
- **Subagent Routing:** Isolated `invoke_subagent` routing with support for `/btw` and forked conversations inheriting parent subagent tool history.

### Storage, CLI & MCP Tooling
- **Atomic Model Store:** File-locked persistence (`custom_models.json`) preventing concurrent write corruption.
- **CLI & Automation:** Terminal model management, diagnostics, desktop/IDE host adapters, update preflight verification, and Cloudflare Workers AI setup wizard.
- **MCP Servers:** Built-in telemetry and custom-model delegation MCP servers.

### Web Hub & Branding
- **Standalone Hub:** Centralized multi-provider routing, browser console, request/session history, replay, and cost estimation.
- **CustGrav Identity:** Dark-glass CustGrav logo (`brand/logo.png`), repository alignment with `Thanhh2615/CustGrav`, and English/Vietnamese documentation.

[Unreleased]: https://github.com/Thanhh2615/CustGrav/compare/v2.3.1...HEAD
[2.3.1]: https://github.com/Thanhh2615/CustGrav/releases/tag/v2.3.1
[2.0.0]: https://github.com/Thanhh2615/CustGrav/releases/tag/v2.0.0
[1.0.0]: https://github.com/Thanhh2615/CustGrav/commits/main
