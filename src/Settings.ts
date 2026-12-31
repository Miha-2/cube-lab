// Player preferences, kept in localStorage between visits.
// Storage can be unavailable (private mode, blocked cookies), so every access is guarded.

export const aaModes = ["OFF", "FXAA", "MSAA"] as const;
export const settingLimits = {
    sensitivity: { min: 0.25, max: 3, step: 0.05 },
    fov: { min: 50, max: 100, step: 1 },
    zoom: { min: 1, max: 4, step: 0.1 },
    sprintFov: { min: 0, max: 15, step: 1 },
    motionBlur: { min: 0, max: 100, step: 5 },
} as const;

export const switches = [
    "sound", "showStats", "timer", "postProcessing", "ssao", "bloom", "vignette", "shadows",
    "fog", "reflections", "normalMapping", "parallax", "laserEffects", "keypadAnimation"
] as const;

export type Settings = Record<keyof typeof settingLimits, number> &
    Record<typeof switches[number], boolean> & { antiAliasing: typeof aaModes[number] };

export const defaultSettings: Readonly<Settings> = {
    sensitivity: 1, fov: 65, zoom: 2.5, sprintFov: 10, motionBlur: 100,
    sound: true, timer: true, showStats: true, postProcessing: true, antiAliasing: "MSAA",
    ssao: true, bloom: true, vignette: true, shadows: true, fog: true,
    reflections: true, normalMapping: true, parallax: true, laserEffects: true,
    keypadAnimation: true,
};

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
    const settings = { ...defaultSettings };
    for (const name of Object.keys(settingLimits) as (keyof typeof settingLimits)[]) {
        settings[name] = clamp(stored[name], settingLimits[name], defaultSettings[name]);
    }
    for (const name of switches) {
        const value = stored[name];
        if (typeof value === "boolean") settings[name] = value;
    }
    settings.antiAliasing = aaModes.find(mode => mode === stored.antiAliasing) ?? defaultSettings.antiAliasing;
    return settings;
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
