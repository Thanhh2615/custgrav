export declare const PICKER_GROUP_ICON_IDS: readonly ["layers", "folder", "hub", "orbit", "code", "bolt", "brain", "terminal", "grid", "star", "portal", "flux"];
export type PickerGroupIconId = (typeof PICKER_GROUP_ICON_IDS)[number];
export declare const PICKER_GROUP_COLOR_IDS: readonly ["auto", "violet", "sunset", "ocean", "rose", "gold", "jade"];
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
export declare function getDefaultPickerGroupsConfig(): PickerGroupsConfig;
export declare function validatePickerGroupsConfig(input: unknown): PickerGroupsValidationResult;
export declare function computePickerGroupsRevision(source: PickerGroupsConfigSource, config: PickerGroupsConfig): string;
export declare function pickerGroupsConfigPath(dataDirectory: string): string;
export declare function loadPickerGroupsConfigState(dataDirectory: string, options?: {
    onWarn?: (message: string) => void;
}): {
    config: PickerGroupsConfig;
    source: PickerGroupsConfigSource;
};
export declare function savePickerGroupsConfigAsync(dataDirectory: string, input: unknown, options?: {
    expectedRevision?: unknown;
}): Promise<PickerGroupsConfig>;
/** Update `custom:<oldName>` references in `picker_groups.json` when a custom model is renamed. */
export declare function syncPickerGroupsOnModelRename(dataDirectory: string, oldName: string, newName: string): boolean;
/** Remove `custom:<name>` references from `picker_groups.json` when a custom model is deleted. */
export declare function syncPickerGroupsOnModelDelete(dataDirectory: string, name: string): boolean;
//# sourceMappingURL=picker-groups-store.d.ts.map