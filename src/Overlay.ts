import { formatTime, switches, settingLimits, type Settings } from "./Settings.ts";

export type MenuMode = "start" | "pause";

// An error with a message meant for the player. Other errors get a generic message.
export class PlayerFacingError extends Error {
    constructor(readonly playerMessage: string, details?: string) {
        super(details ?? playerMessage);
    }
}

function element<T extends HTMLElement>(id: string) {
    const found = document.getElementById(id);
    if (!found) throw Error(`index.html is missing #${id}`);
    return found as T;
}

// Controls the full-screen panels (loading, start/pause menu, ending, error) in index.html.
export function createOverlay(settings: Settings, onSettingsChange: (settings: Settings) => void) {
    const overlay = element<HTMLDivElement>("overlay");
    const panels = {
        loading: element<HTMLElement>("loading-panel"),
        menu: element<HTMLElement>("menu-panel"),
        ending: element<HTMLElement>("ending-panel"),
        error: element<HTMLElement>("error-panel"),
    };
    const loadingStatus = element<HTMLElement>("loading-status");
    const progress = element<HTMLElement>("loading-progress");
    const play = element<HTMLButtonElement>("play");
    const restart = element<HTMLButtonElement>("restart");
    const pointerNote = element<HTMLElement>("pointer-note");
    const controlsButton = element<HTMLButtonElement>("controls-button");
    const settingsButton = element<HTMLButtonElement>("settings-button");
    const back = element<HTMLButtonElement>("back");
    const title = element("menu-title");
    const menuTime = element<HTMLElement>("menu-time");
    const playAgain = element<HTMLButtonElement>("play-again");

    function show(screen: keyof typeof panels) {
        if (overlay.dataset.screen === "error") return;
        for (const name of Object.keys(panels) as (keyof typeof panels)[]) panels[name].hidden = name !== screen;
        overlay.dataset.screen = screen;
        overlay.hidden = false;
        panels.loading.setAttribute("aria-busy", String(screen === "loading"));
    }

    const tabs = Array.from(panels.menu.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    function selectTab(selected: HTMLButtonElement) {
        for (const tab of tabs) {
            const active = tab === selected;
            tab.tabIndex = active ? 0 : -1;
            tab.setAttribute("aria-selected", String(active));
            element(tab.getAttribute("aria-controls")!).hidden = !active;
        }
    }
    tabs.forEach((tab, index) => {
        tab.onclick = () => selectTab(tab);
        tab.onkeydown = event => {
            let next: number;
            switch (event.key) {
                case "ArrowRight": next = (index + 1) % tabs.length; break;
                case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
                case "Home": next = 0; break;
                case "End": next = tabs.length - 1; break;
                default: return;
            }
            event.preventDefault();
            selectTab(tabs[next]);
            tabs[next].focus();
        };
    });

    // Settings controls apply immediately and are saved by the caller.
    const ranges = Object.keys(settingLimits) as (keyof typeof settingLimits)[];
    const aa = element<HTMLSelectElement>("antiAliasing");
    const postControls = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-post]");
    const checkbox = (name: typeof switches[number]) => element<HTMLInputElement>(name === "showStats" ? "show-stats" : name);
    function renderSettings() {
        element("keypad").classList.toggle("animated", settings.keypadAnimation);
        for (const name of ranges) {
            const value = settings[name];
            element<HTMLInputElement>(name).value = String(value);
            element<HTMLOutputElement>(name + "-value").value = name === "sensitivity" || name === "zoom"
                ? value.toFixed(name === "zoom" ? 1 : 2).replace(".", ",") + "×"
                : name === "motionBlur" ? value + "%" : (name === "sprintFov" ? "+" : "") + value + "°";
        }
        for (const name of switches) checkbox(name).checked = settings[name];
        aa.value = settings.antiAliasing;
        postControls.forEach(control => control.disabled = !settings.postProcessing);
    }
    function updateSettings(next: Partial<Settings>) {
        settings = { ...settings, ...next };
        renderSettings();
        onSettingsChange(settings);
    }
    for (const name of ranges) {
        const input = element<HTMLInputElement>(name);
        const limits = settingLimits[name];
        input.min = String(limits.min);
        input.max = String(limits.max);
        input.step = String(limits.step);
        input.addEventListener("input", () => updateSettings({ [name]: input.valueAsNumber }));
    }
    for (const name of switches) {
        const input = checkbox(name);
        input.addEventListener("input", () => updateSettings({ [name]: input.checked }));
    }
    aa.addEventListener("change", () => updateSettings({ antiAliasing: aa.value as Settings["antiAliasing"] }));
    renderSettings();

    const copyStatus = element("copy-status");
    element<HTMLButtonElement>("copy-error").onclick = async () => {
        const message = element("error-message").textContent;
        const details = element("error-details").textContent;
        try {
            await navigator.clipboard.writeText([message, details].filter(Boolean).join("\n\n"));
            copyStatus.textContent = "Napaka kopirana.";
        } catch {
            window.getSelection()?.selectAllChildren(element("error-text"));
            copyStatus.textContent = "Za kopiranje pritisni ⌘C ali Ctrl+C.";
        }
    };
    element<HTMLButtonElement>("reload").addEventListener("click", () => location.reload());
    restart.addEventListener("click", () => location.reload());
    playAgain.addEventListener("click", () => location.reload());

    let mainMenu: MenuMode = "start";
    const titles = { start: "Cube Lab", pause: "Premor", settings: "Nastavitve", controls: "Upravljanje" };

    function showMenuPanel(mode: keyof typeof titles) {
        panels.menu.dataset.mode = mode;
        title.textContent = titles[mode];
        pointerNote.hidden = true;
        panels.menu.focus({ preventScroll: true });
    }

    settingsButton.onclick = () => showMenuPanel("settings");
    controlsButton.onclick = () => showMenuPanel("controls");
    back.onclick = () => showMenuPanel(mainMenu);
    panels.menu.addEventListener("keydown", event => {
        if (event.key === "Escape" && panels.menu.dataset.mode !== mainMenu) showMenuPanel(mainMenu);
    });

    return {
        updateSettings,
        // fraction: 0..1, or undefined when the size is unknown.
        showLoading(status: string, fraction?: number) {
            if (overlay.dataset.screen !== "loading") show("loading");
            loadingStatus.textContent = status;
            progress.classList.toggle("indeterminate", fraction === undefined);
            const percent = fraction === undefined ? undefined : Math.round(Math.min(1, Math.max(0, fraction)) * 100);
            (progress.firstElementChild as HTMLElement).style.width = percent === undefined ? "" : `${percent}%`;
            if (percent === undefined) progress.removeAttribute("aria-valuenow");
            else progress.setAttribute("aria-valuenow", String(percent));
        },

        showMenu(mode: MenuMode, elapsed: number, onPlay: () => void) {
            show("menu");
            const paused = mode === "pause";
            mainMenu = mode;
            showMenuPanel(mode);
            play.textContent = paused ? "Nadaljuj" : "Začni igro";
            play.onclick = onPlay;
            restart.hidden = !paused;
            menuTime.hidden = !paused;
            menuTime.querySelector("strong")!.textContent = formatTime(elapsed);
        },

        // Shown when the browser refuses to capture the mouse (e.g. right after Esc).
        showPointerNote() {
            pointerNote.textContent = "Za zajem miške znova klikni »" + play.textContent + "«.";
            pointerNote.hidden = false;
        },

        showEnding(elapsed: number) {
            show("ending");
            const time = element("ending-time");
            time.textContent = formatTime(elapsed);
            time.classList.toggle("long", elapsed >= 3600);
            panels.ending.focus({ preventScroll: true });
        },

        showError(error: unknown) {
            show("error");
            copyStatus.textContent = "";
            const message = error instanceof PlayerFacingError
                ? error.playerMessage
                : "Med igro je prišlo do nepričakovane napake. Osveži stran in poskusi znova.";
            element("error-message").textContent = message;
            const details = error instanceof Error ? error.message : String(error);
            element("error-details").textContent = details === message ? "" : details;
            panels.error.focus();
        },

        hide() {
            overlay.hidden = true;
        },
    };
}
