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
exports.pathsReferToSameDirectory = pathsReferToSameDirectory;
exports.scheduleCustgravUpBeforeInstall = scheduleCustgravUpBeforeInstall;
const fs = __importStar(require("node:fs"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_child_process_1 = require("node:child_process");
const ipc_bridge_1 = require("./ipc-bridge");
let scheduled = false;
function findInstallMetadata() {
    const candidates = [
        process.env.CUSTGRAV_DATA_DIR,
        process.env.AGY_MODEL_STUDIO_DATA_DIR,
        path.join(os.homedir(), '.gemini', 'antigravity'),
    ];
    const seen = new Set();
    for (const candidate of candidates) {
        if (typeof candidate !== 'string' || candidate.length === 0)
            continue;
        const dataDir = path.resolve(candidate);
        if (seen.has(dataDir))
            continue;
        seen.add(dataDir);
        const metaPath = path.join(dataDir, 'custgrav_install.json');
        try {
            const stat = fs.lstatSync(metaPath);
            if (!stat.isFile() || stat.isSymbolicLink())
                continue;
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
            if (meta && typeof meta === 'object' && !Array.isArray(meta))
                return { dataDir, meta };
        }
        catch {
            continue;
        }
    }
    return null;
}
function pathsReferToSameDirectory(left, right, platform = process.platform) {
    if (!left.trim() || !right.trim())
        return false;
    const pathImpl = platform === 'win32' ? path.win32 : path.posix;
    const normalizedLeft = pathImpl.resolve(left);
    const normalizedRight = pathImpl.resolve(right);
    return platform === 'win32'
        ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
        : normalizedLeft === normalizedRight;
}
function readArchiveFingerprint(resourcesPath) {
    try {
        const stat = fs.statSync(path.join(resourcesPath, 'app.asar'));
        if (!stat.isFile())
            return null;
        return { size: stat.size, mtimeMs: stat.mtimeMs };
    }
    catch {
        return null;
    }
}
async function scheduleCustgravUpBeforeInstall(options) {
    if (scheduled)
        return true;
    if (process.platform !== 'win32')
        return false;
    if (!options.app.isPackaged)
        return false;
    const installerPath = options.autoUpdater?.installerPath;
    const hasInstaller = typeof installerPath === 'string' && installerPath.length > 0;
    const waitForInstaller = options.waitForInstaller ?? hasInstaller;
    if (waitForInstaller && !hasInstaller)
        return false;
    if (waitForInstaller) {
        if (typeof installerPath !== 'string' || installerPath.length === 0)
            return false;
        try {
            if (!fs.lstatSync(installerPath).isFile())
                return false;
        }
        catch {
            return false;
        }
    }
    const found = findInstallMetadata();
    if (!found)
        return false;
    const { dataDir, meta } = found;
    if (meta.mode !== 'desktop')
        return false;
    const repoRoot = typeof meta.repoRoot === 'string' ? path.resolve(meta.repoRoot) : '';
    const resourcesPath = typeof process.resourcesPath === 'string' ? path.resolve(process.resourcesPath) : '';
    const metaResources = typeof meta.resources === 'string' ? path.resolve(meta.resources) : '';
    if (!repoRoot || !resourcesPath)
        return false;
    if (metaResources && !pathsReferToSameDirectory(metaResources, resourcesPath))
        return false;
    if (!fs.existsSync(path.join(repoRoot, 'packages', 'cli', 'bin.mjs')))
        return false;
    const archiveFingerprint = readArchiveFingerprint(resourcesPath);
    if (!archiveFingerprint)
        return false;
    const nodeExec = (0, ipc_bridge_1.resolveNodeExecutable)();
    if (!path.isAbsolute(nodeExec) || !fs.existsSync(nodeExec))
        return false;
    const logPath = path.join(dataDir, 'custgrav-update.log');
    try {
        fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
    catch (error) {
        console.log(`[CustGravUpdateHook] Could not create data directory: ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
    const helperPath = path.join(dataDir, `custgrav-update-hook-${process.pid}-${Date.now()}.mjs`);
    try {
        if (fs.lstatSync(helperPath).isSymbolicLink())
            return false;
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            return false;
    }
    const script = (0, ipc_bridge_1.buildDesktopUpdateHelperSource)({
        parentPid: process.pid,
        repoRoot,
        binPath: path.join(repoRoot, 'packages', 'cli', 'bin.mjs'),
        resourcesPath,
        dataDir,
        appExecPath: options.appExecPath || process.execPath,
        logPath,
        patchLanguageServer: (0, ipc_bridge_1.readPatchLanguageServerPreference)(dataDir),
        waitForInstaller,
        relaunchArgs: options.relaunchArgs ?? [],
        archiveFingerprint,
        relaunchOnFailure: true,
        relaunchOnTimeout: true,
    });
    try {
        fs.writeFileSync(helperPath, script, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    }
    catch (error) {
        console.log(`[CustGravUpdateHook] Could not write helper: ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
    const childEnv = process.platform === 'win32' ? { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' } : { ...process.env };
    try {
        await new Promise((resolve, reject) => {
            const child = (0, node_child_process_1.spawn)(nodeExec, [helperPath], {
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
    }
    catch (error) {
        try {
            fs.rmSync(helperPath, { force: true });
        }
        catch {
            // ignore cleanup error
        }
        console.log(`[CustGravUpdateHook] ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
    scheduled = true;
    return true;
}
//# sourceMappingURL=update-hook.js.map