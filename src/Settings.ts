// Player preferences, kept in localStorage between visits.
// Storage can be unavailable (private mode, blocked cookies), so every access is guarded.

export type Settings = {
    // Multiplier for the base mouse sensitivity.
    sensitivity: number;
    invertY: boolean;
    // Vertical field of view in degrees.
    fov: number;
    showStats: boolean;
};

export const defaultSettings: Readonly<Settings> = {
    sensitivity: 1,
    invertY: false,
    fov: 65,
    showStats: true,
};

export const settingLimits = {
    sensitivity: { min: 0.25, max: 3, step: 0.05 },
    fov: { min: 50, max: 100, step: 1 },
} as const;

const settingsKey = "cube-lab:settings";
const bestTimeKey = "cube-lab:best-time";

function clamp(value: unknown, { min, max }: { min: number; max: number }, fallback: number) {
    return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function read(key: string) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Preferences are a convenience; the game works without them.
    }
}

export function loadSettings(): Settings {
    let stored: Partial<Record<keyof Settings, unknown>> = {};
    try {
        const parsed = JSON.parse(read(settingsKey) ?? "{}");
        if (parsed && typeof parsed === "object") stored = parsed;
    } catch {
        // Ignore a corrupted entry and fall back to defaults.
    }
    return {
        sensitivity: clamp(stored.sensitivity, settingLimits.sensitivity, defaultSettings.sensitivity),
        invertY: typeof stored.invertY === "boolean" ? stored.invertY : defaultSettings.invertY,
        fov: clamp(stored.fov, settingLimits.fov, defaultSettings.fov),
        showStats: typeof stored.showStats === "boolean" ? stored.showStats : defaultSettings.showStats,
    };
}

export function saveSettings(settings: Settings) {
    write(settingsKey, JSON.stringify(settings));
}

export function loadBestTime() {
    const value = Number(read(bestTimeKey));
    return Number.isFinite(value) && value > 0 ? value : undefined;
}

// Stores the time if it beats the previous best. Returns whether it did.
export function recordTime(seconds: number) {
    const best = loadBestTime();
    if (best !== undefined && best <= seconds) return false;
    write(bestTimeKey, String(seconds));
    return true;
}

export function formatTime(seconds: number) {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const rest = ("0" + total % 60).slice(-2);
    return minutes >= 60
        ? `${Math.floor(minutes / 60)}:${("0" + minutes % 60).slice(-2)}:${rest}`
        : `${minutes}:${rest}`;
}
