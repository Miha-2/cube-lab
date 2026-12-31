import { formatTime } from "./Settings.ts";

export type Prompt = { x: number; y: number; text: string };

export function createHud(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d")!;
    const ice = "#98e9ed";
    const blue = "#2265a1";
    const panel = "#101923ed";
    const mono = 'Consolas, "Liberation Mono", monospace';
    let previous = "";
    return (seconds: number | undefined, zoom: number, prompt: Prompt | undefined, stats: string, fps: string) => {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        const time = seconds === undefined ? "" : formatTime(seconds);
        const magnification = zoom > 1 ? (time ? "  " : "") + zoom.toFixed(1).replace(".", ",") + "×" : "";
        const key = [w, h, time, magnification, prompt?.text, prompt?.x, prompt?.y, stats, fps].join("|");
        if (previous === key) return;
        previous = key;
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.textBaseline = "middle";
        const cx = Math.round(w / 2), cy = Math.round(h / 2);
        ctx.fillStyle = "#0008";
        ctx.fillRect(cx - 8, cy - 2, 16, 4);
        ctx.fillRect(cx - 2, cy - 8, 4, 16);
        ctx.fillStyle = ice;
        ctx.fillRect(cx - 7, cy - 1, 14, 2);
        ctx.fillRect(cx - 1, cy - 7, 2, 14);

        ctx.font = "bold 14px " + mono;
        const timerWidth = 22 + Math.ceil(ctx.measureText(time + magnification).width);
        if (time || magnification) {
            ctx.fillStyle = panel;
            ctx.fillRect(14, h - 42, timerWidth, 30);
            ctx.fillStyle = blue;
            ctx.fillRect(14, h - 42, 3, 30);
            ctx.fillStyle = "white";
            ctx.fillText(time, 25, h - 26);
            if (magnification) {
                ctx.fillStyle = ice;
                ctx.fillText(magnification, 25 + ctx.measureText(time).width, h - 26);
            }
        }

        if (prompt) {
            const text = prompt.text.toUpperCase();
            const width = Math.ceil(ctx.measureText(text).width) + 46;
            const x = Math.max(4, Math.min(w - width - 4, prompt.x - Math.round(width / 2)));
            const y = Math.max(4, prompt.y - 42);
            ctx.fillStyle = blue;
            ctx.fillRect(x, y + 3, width, 31);
            ctx.fillStyle = panel;
            ctx.fillRect(x, y, width, 31);
            ctx.fillStyle = ice;
            ctx.fillRect(x + 9, y + 6, 18, 19);
            ctx.fillStyle = "#0c202a";
            ctx.fillText("E", x + 14, y + 16);
            ctx.fillStyle = "white";
            ctx.fillText(text, x + 35, y + 16);
        }

        if (stats) {
            ctx.font = "bold 12px " + mono;
            const label = stats.toUpperCase();
            const width = Math.ceil(ctx.measureText(label + fps).width) + 32;
            const x = w - width - 14, y = x < timerWidth + 26 ? h - 74 : h - 38;
            ctx.fillStyle = panel;
            ctx.fillRect(x, y, width, 26);
            ctx.fillStyle = blue;
            ctx.fillRect(x, y, 3, 26);
            ctx.fillStyle = "#c5d6e0";
            ctx.fillText(label, x + 10, y + 14);
            ctx.fillStyle = ice;
            ctx.fillText(fps, x + width - ctx.measureText(fps).width - 10, y + 14);
        }
    };
}
