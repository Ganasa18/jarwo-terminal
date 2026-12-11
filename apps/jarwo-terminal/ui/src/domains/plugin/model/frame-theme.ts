// The window's colours under the names Orca's plugins read (`--orca-…`).

/** Orca's token → the window's variable it is here. */
const TOKENS: Record<string, string> = {
  background: "--surface", "editor-surface": "--term-bg", foreground: "--text", card: "--card", "card-foreground": "--text", popover: "--card", "popover-foreground": "--text",
  primary: "--accent", "primary-foreground": "--accent-text", secondary: "--surface-2", "secondary-foreground": "--text", muted: "--surface-2", "muted-foreground": "--text-muted",
  accent: "--surface-2", "accent-foreground": "--text", border: "--border", "floating-border": "--border", "menu-separator": "--border", input: "--border", ring: "--focus",
  destructive: "--err-text", success: "--ok-text", warning: "--ask", "chart-1": "--accent", "chart-2": "--ok-text", "chart-3": "--ask", "chart-4": "--busy", "chart-5": "--err-text",
  sidebar: "--side", "sidebar-foreground": "--text", "sidebar-primary": "--accent", "sidebar-primary-foreground": "--accent-text", "sidebar-accent": "--surface-2",
  "sidebar-accent-foreground": "--text", "sidebar-border": "--border", "sidebar-ring": "--focus", "text-link": "--accent",
};

/** The tokens' values; `read` gives a window variable's. */
export function frameTokens(read: (name: string) => string): Record<string, string> {
  const out: Record<string, string> = { "--orca-radius": "8px" };
  for (const [token, variable] of Object.entries(TOKENS)) {
    const value = read(variable).trim();
    if (value) out[`--orca-${token}`] = value;
  }
  return out;
}
