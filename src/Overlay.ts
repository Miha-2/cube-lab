import { formatTime, settingLimits, type Settings } from "./Settings.ts";

function element<T extends HTMLElement>(id: string) {
    const found = document.getElementById(id);
    if (!found) throw Error(`index.html is missing #${id}`);
    return found as T;
}

export function createOverlay(settings: Settings, onSettingsChange: (settings: Settings) => void) {
    const overlay = element<HTMLDivElement>("overlay");
    const play = element<HTMLButtonElement>("play");
    const playAgain = element<HTMLButtonElement>("play-again");

    // Settings controls apply immediately and are saved by the caller.
    const sensitivity = element<HTMLInputElement>("sensitivity");
    const sensitivityValue = element<HTMLOutputElement>("sensitivity-value");
    const fov = element<HTMLInputElement>("fov");
    const fovValue = element<HTMLOutputElement>("fov-value");
    const invertY = element<HTMLInputElement>("invert-y");
    const showStats = element<HTMLInputElement>("show-stats");
    for (const [input, limits] of [[sensitivity, settingLimits.sensitivity], [fov, settingLimits.fov]] as const) {
        input.min = String(limits.min);
        input.max = String(limits.max);
        input.step = String(limits.step);
    }
    function renderSettings() {
        sensitivity.value = String(settings.sensitivity);
        sensitivityValue.value = `${settings.sensitivity.toFixed(2)}×`;
        fov.value = String(settings.fov);
        fovValue.value = `${settings.fov}°`;
        invertY.checked = settings.invertY;
        showStats.checked = settings.showStats;
    }
    function update() {
        settings = {
            sensitivity: Number(sensitivity.value),
            fov: Number(fov.value),
            invertY: invertY.checked,
            showStats: showStats.checked,
        };
        renderSettings();
        onSettingsChange(settings);
    }
    for (const input of [sensitivity, fov, invertY, showStats]) input.addEventListener("input", update);
    renderSettings();

    playAgain.addEventListener("click", () => location.reload());

    return {
        get visible() { return !overlay.hidden; },
        showMenu(onPlay: () => void) {
            play.disabled = false;
            play.onclick = () => {
                overlay.hidden = true;
                onPlay();
            };
            play.focus({ preventScroll: true });
        },

        showEnding(elapsed: number, best: number | undefined, isRecord: boolean) {
            element("menu-panel").hidden = true;
            element("ending-panel").hidden = false;
            overlay.hidden = false;
            element("ending-time").textContent = formatTime(elapsed);
            const bestLine = element("ending-best");
            bestLine.replaceChildren();
            if (isRecord) {
                bestLine.className = "stat record";
                bestLine.textContent = best === undefined ? "Prvi pobeg!" : "Nov osebni rekord!";
            } else if (best !== undefined) {
                bestLine.className = "stat";
                bestLine.append("Najboljši čas: ");
                const strong = document.createElement("strong");
                strong.textContent = formatTime(best);
                bestLine.append(strong);
            }
            playAgain.focus({ preventScroll: true });
        },
    };
}
