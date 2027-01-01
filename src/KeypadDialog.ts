import { playSound } from "./Sound.ts";
import type { Scene } from "./Scene.ts";
import { setGameInputPaused } from "./systems/GameSystem.ts";
import { getKeypadInteractionTarget, submitKeypadCode } from "./systems/HubSystem.ts";

export function createKeypadDialog(scene: Scene, canvas: HTMLCanvasElement, onClose: (escapeHeld: boolean) => void) {
    const dialog = document.querySelector<HTMLDialogElement>("#keypad")!;
    const title = dialog.querySelector<HTMLElement>("#keypad-title")!;
    const labels = dialog.querySelectorAll<HTMLElement>(".keypad-digits small");
    const slots = dialog.querySelectorAll<HTMLElement>(".keypad-digits span");
    const status = dialog.querySelector<HTMLElement>("[role=status]")!;
    const confirm = dialog.querySelector<HTMLButtonElement>("[data-key=confirm]")!;
    const parts = dialog.querySelectorAll<HTMLButtonElement>(".keypad-digits button");
    const drafts = { hub: ["", ""], storage: ["", ""], exit: ["", "", "", ""] };
    let digits = drafts.hub;
    let part = 0;
    let width = 2;
    let locked = false;
    let unpowered = false;
    let lockMessage = "";

    function display(message = "") {
        const value = digits.map(group => (group + "  ").slice(0, width)).join("");
        if (!unpowered) getKeypadInteractionTarget(scene)?.showInput?.(value);
        slots.forEach((slot, i) => {
            parts[i].hidden = i >= digits.length;
            if (parts[i].hidden) return;
            parts[i].disabled = unpowered;
            parts[i].classList.toggle("incomplete", !unpowered && digits[i].length < width);
            slot.textContent = (digits[i] + "––").slice(0, width);
            parts[i].classList.toggle("current", !unpowered && i === part);
        });
        confirm.disabled = locked || digits.some(value => value.length < width);
        const instruction = digits === drafts.exit ? "Vnesi števke pod simboli." : "Izberi polje in vnesi kodo.";
        status.textContent = message || (locked ? lockMessage : confirm.disabled ? instruction : "Potrdi kodo s tipko Enter.");
        dialog.classList.toggle("invalid", !!message);
    }

    function close(escapeHeld = false) {
        if (!dialog.open) return;
        dialog.close();
        setGameInputPaused(false);
        onClose(escapeHeld);
    }

    function input(key: string) {
        if (key === "cancel") {
            close();
            return;
        }
        if (unpowered) return;
        if (key.startsWith("part")) {
            part = Number(key.slice(4));
            display();
            return;
        }
        if (key === "confirm") {
            if (confirm.disabled) return;
            if (submitKeypadCode(scene, digits.join(""))) {
                playSound("accept");
                close();
            } else {
                playSound("reject");
                digits.fill("");
                part = 0;
                display("Napačna koda. Poskusi znova.");
            }
        } else if (key === "erase") {
            if (!digits[part]) {
                for (let offset = 1; offset < digits.length; offset++) {
                    const previous = (part - offset + digits.length) % digits.length;
                    if (digits[previous]) { part = previous; break; }
                }
            }
            digits[part] = digits[part].slice(0, -1);
            display();
        } else if (/^[0-9]$/.test(key)) {
            if (digits[part].length === width) digits[part] = "";
            playSound("key", Number(key));
            digits[part] += key;
            if (digits[part].length === width) {
                const next = digits.findIndex(value => value.length < width);
                if (next >= 0) part = next;
            }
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
        if (key === "Escape") close(true);
        else input(key === "Backspace" ? "erase" : key === "Enter" ? "confirm" : key);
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
            lockMessage = exit ? "Zaslon je brez napajanja." : "Za potrditev reši uganko v skladišču.";
            width = storage || exit ? 1 : 2;
            title.textContent = exit ? "Izhod" : storage ? "Skladišče" : "Osrednja vrata";
            dialog.classList.toggle("symbols", exit);
            const names = storage ? ["STORAGE A", "STORAGE B"] : ["POWER", "STORAGE"];
            labels.forEach((label, i) => {
                label.textContent = target.symbols?.[i] ?? names[i] ?? "";
            });
            digits = drafts[target.kind];
            const empty = digits.findIndex(value => value.length < width);
            part = empty < 0 ? digits.length - 1 : empty;
            display();
            setGameInputPaused(true);
            dialog.showModal();
            if (document.pointerLockElement === canvas) document.exitPointerLock();
        }
    };
}
