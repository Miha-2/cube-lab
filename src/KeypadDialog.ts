import type { Scene } from "./Scene.ts";
import { setGameInputPaused } from "./systems/GameSystem.ts";
import { submitHubCode } from "./systems/HubSystem.ts";

export function createKeypadDialog(scene: Scene, canvas: HTMLCanvasElement) {
    const dialog = document.querySelector<HTMLDialogElement>("#keypad")!;
    const slots = dialog.querySelectorAll<HTMLElement>(".keypad-digits span");
    const status = dialog.querySelector<HTMLElement>("[role=status]")!;
    const confirm = dialog.querySelector<HTMLButtonElement>("[data-key=confirm]")!;
    let digits = "";
    let restoreLock = false;

    function display(message = "") {
        slots.forEach((slot, i) => { slot.textContent = digits[i] ?? "–"; });
        confirm.disabled = digits.length !== slots.length;
        status.textContent = message || "Vnesi štiri števke in potrdi z Enter.";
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
        } else if (key === "confirm") {
            if (digits.length !== slots.length) return;
            if (submitHubCode(scene, digits)) {
                close();
            } else {
                digits = "";
                display("Napačna koda. Poskusi znova.");
            }
        } else if (key === "erase") {
            digits = digits.slice(0, -1);
            display();
        } else if (/^[0-9]$/.test(key) && digits.length < slots.length) {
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
            digits = "";
            display();
            setGameInputPaused(true);
            restoreLock = document.pointerLockElement === canvas;
            if (restoreLock) document.exitPointerLock();
            dialog.showModal();
        }
    };
}
