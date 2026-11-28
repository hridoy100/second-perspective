export type ModelCatalog = { primaryLabel: string; primary: string[]; openai: string[] };
export type StudyAccess = { id: string; token: string; expiresAt: number; catalog: ModelCatalog };
export type ModelSettings = { provider: "primary" | "openai"; primary: string; openai?: string };

const ACCESS = "bt.access";
const SETTINGS = "bt.models";

export function getAccess(): StudyAccess | null {
  try {
    const value: StudyAccess | null = JSON.parse(sessionStorage.getItem(ACCESS) ?? "null");
    return value?.token && value.expiresAt > Date.now() ? value : null;
  } catch {
    return null;
  }
}

export function saveAccess(value: StudyAccess) {
  sessionStorage.setItem(ACCESS, JSON.stringify(value));
  sessionStorage.removeItem(SETTINGS);
}

export function updateCatalog(id: string, catalog: ModelCatalog) {
  const access = getAccess();
  if (access?.id === id) sessionStorage.setItem(ACCESS, JSON.stringify({ ...access, catalog }));
}

export function clearAccess() {
  sessionStorage.removeItem(ACCESS);
  sessionStorage.removeItem(SETTINGS);
}

export function getModelSettings(): ModelSettings {
  const catalog = getAccess()?.catalog;
  let stored: Partial<ModelSettings> = {};
  try {
    stored = JSON.parse(sessionStorage.getItem(SETTINGS) ?? "null") ?? {};
  } catch {
    // Older or incomplete settings use the study defaults.
  }
  return {
    provider: stored.provider === "openai" && catalog?.openai.length ? "openai" : "primary",
    primary: stored.primary && catalog?.primary.includes(stored.primary) ? stored.primary : "default",
    openai: stored.openai && catalog?.openai.includes(stored.openai) ? stored.openai : catalog?.openai[0],
  };
}

export function saveModelSettings(settings: ModelSettings) {
  sessionStorage.setItem(SETTINGS, JSON.stringify(settings));
}
