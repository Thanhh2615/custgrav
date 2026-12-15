interface HostAppLike {
    isPackaged: boolean;
}
interface HostAutoUpdaterLike {
    installerPath?: string | null;
}
export declare function scheduleCustgravUpBeforeInstall(options: {
    app: HostAppLike;
    autoUpdater?: HostAutoUpdaterLike;
    waitForInstaller?: boolean;
    relaunchArgs?: string[];
    appExecPath?: string;
}): Promise<boolean>;
export {};
//# sourceMappingURL=update-hook.d.ts.map