const PREFIX = "view:";

export const viewTabId = (key: string): string => PREFIX + key;
export const isViewTab = (id: string): boolean => id.startsWith(PREFIX);
export const viewTabKey = (id: string): string => isViewTab(id) ? id.slice(PREFIX.length) : "";
