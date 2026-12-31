import type { Scene } from "./Scene.ts";
import { setGameInputPaused } from "./systems/GameSystem.ts";
import { getKeypadInteractionTarget, submitKeypadCode } from "./systems/HubSystem.ts";

export function createKeypadDialog(scene: Scene, canvas: HTMLCanvasElement) {
    const dialog = document.querySelector<HTMLDialogElement>("#keypad")!;
    const title = dialog.querySelector<HTMLElement>("#keypad-title")!;
    const labels = dialog.querySelectorAll<HTMLElement>(".keypad-digits small");
    const slots = dialog.querySelectorAll<HTMLElement>(".keypad-digits span");
    const status = dialog.querySelector<HTMLElement>("[role=status]")!;
    const confirm = dialog.querySelector<HTMLButtonElement>("[data-key=confirm]")!;
    const parts = dialog.querySelectorAll<HTMLButtonElement>(".keypad-digits button");
    const drafts = { hub: ["", ""], storage: ["", ""], exit: ["", ""] };
    let digits = drafts.hub;
    let part = 0;
    let width = 2;
    let locked = false;
    let unpowered = false;
    let lockMessage = "";
    let restoreLock = false;

    function display(message = "") {
        slots.forEach((slot, i) => {
            slot.textContent = (digits[i] + "––").slice(0, width);
            parts[i].classList.toggle("current", !unpowered && i === part);
        });
        confirm.disabled = locked || digits.some(value => value.length < width);
        const instruction = width === 1 ? "Vnesi dve števki" : "Vnesi štiri števke";
        status.textContent = message || (locked ? lockMessage : `${instruction} in potrdi z Enter.`);
        dialog.classList.toggle("invalid", !!message);
    }

    function close() {
        dialog.close();
        setGameInputPaused(false);
        if (restoreLock) canvas.requestPointerLock()?.catch(() => canvas.focus());
    }

    function input(key: string) {
        if (key === "cancel") {
            close();
            return;
        }
        if (unpowered) return;
        if (key === "part0" || key === "part1") {
            part = key === "part0" ? 0 : 1;
            display();
            return;
        }
        if (key === "confirm") {
            if (confirm.disabled) return;
            if (submitKeypadCode(scene, digits.join(""))) {
                close();
            } else {
                digits.fill("");
                part = 0;
                display("Napačna koda. Poskusi znova.");
            }
        } else if (key === "erase") {
            if (!digits[part]) part = 1 - part;
            digits[part] = digits[part].slice(0, -1);
            display();
        } else if (/^[0-9]$/.test(key) && digits[part].length < width) {
            digits[part] += key;
            if (digits[part].length === width && digits[1 - part].length < width) part = 1 - part;
            display();
        }
    }

    dialog.addEventListener("click", event => {
        const key = (event.target as Element).closest("button")?.dataset.key;
        if (key) input(key);
    });
    dialog.addEventListener("cancel", event => {
        event.preventDefault();
        close();
    });
    dialog.addEventListener("keydown", event => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        const key = event.key;
        if (!/^[0-9]$/.test(key) && key !== "Backspace" && key !== "Enter" && key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        input(key === "Backspace" ? "erase" : key === "Enter" ? "confirm" : key === "Escape" ? "cancel" : key);
    });

    return {
        get isOpen() { return dialog.open; },
        open() {
            const target = getKeypadInteractionTarget(scene);
            if (!target) return;
            const storage = target.kind === "storage";
            const exit = target.kind === "exit";
            locked = target.locked;
            unpowered = exit && locked;
            lockMessage = exit ? "Zaslon je brez napajanja." : "Vnos ostane shranjen. Za potrditev reši uganko v skladišču.";
            width = storage ? 1 : 2;
            title.textContent = exit ? "Izhod" : storage ? "Skladišče" : "Osrednja vrata";
            dialog.classList.toggle("symbols", exit);
            const names = storage ? ["STORAGE A", "STORAGE B"] : ["POWER", "STORAGE"];
            labels.forEach((label, i) => {
                label.textContent = target.symbols?.slice(i * 2, i * 2 + 2).join("") ?? names[i];
            });
            digits = drafts[target.kind];
            part = digits[0].length === width ? 1 : 0;
            display();
            setGameInputPaused(true);
            restoreLock = document.pointerLockElement === canvas;
            if (restoreLock) document.exitPointerLock();
            dialog.showModal();
        }
    };
}
