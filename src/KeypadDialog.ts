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
    let length = 4;
    let locked = false;
    let lockMessage = "";
    let digits = "";
    let restoreLock = false;

    function display(message = "") {
        const width = length / 2;
        const padded = (digits + "––––").slice(0, length);
        slots.forEach((slot, i) => { slot.textContent = padded.slice(i * width, (i + 1) * width); });
        confirm.disabled = locked || digits.length !== length;
        const instruction = length === 2 ? "Vnesi dve števki" : "Vnesi štiri števke";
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
        if (locked) return;
        if (key === "confirm") {
            if (digits.length !== length) return;
            if (submitKeypadCode(scene, digits)) {
                close();
            } else {
                digits = "";
                display("Napačna koda. Poskusi znova.");
            }
        } else if (key === "erase") {
            digits = digits.slice(0, -1);
            display();
        } else if (/^[0-9]$/.test(key) && digits.length < length) {
            digits += key;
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
            lockMessage = exit ? "Zaslon je brez napajanja." : "Najprej reši uganko v skladišču.";
            length = storage ? 2 : 4;
            title.textContent = exit ? "Izhod" : storage ? "Skladišče" : "Osrednja vrata";
            dialog.classList.toggle("symbols", exit);
            const names = storage ? ["STORAGE A", "STORAGE B"] : ["POWER", "STORAGE"];
            labels.forEach((label, i) => {
                label.textContent = target.symbols?.slice(i * 2, i * 2 + 2).join("") ?? names[i];
            });
            digits = "";
            display();
            setGameInputPaused(true);
            restoreLock = document.pointerLockElement === canvas;
            if (restoreLock) document.exitPointerLock();
            dialog.showModal();
        }
    };
}
