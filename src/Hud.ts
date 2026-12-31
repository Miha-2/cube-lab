import { formatTime } from "./Settings.ts";

export type Prompt = { x: number; y: number; text: string };

export function createHud(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d")!;
    const ice = "#98e9ed";
    const blue = "#2265a1";
    const panel = "#101923ed";
    const mono = 'Consolas, "Liberation Mono", monospace';
    let previous = "";
    return (seconds: number, charge: number, prompt: Prompt | undefined, stats: string, fps: string) => {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        const time = formatTime(seconds);
        const filled = Math.floor(44 * charge);
        const key = [w, h, time, filled, prompt?.text, prompt?.x, prompt?.y, stats, fps].join("|");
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
        const split = 34 + Math.ceil(ctx.measureText(time).width);
        ctx.fillStyle = panel;
        ctx.fillRect(14, h - 42, split + 73, 30);
        ctx.fillStyle = blue;
        ctx.fillRect(14, h - 42, 3, 30);
        ctx.fillRect(split, h - 36, 1, 18);
        ctx.fillStyle = "white";
        ctx.fillText(time, 25, h - 26);
        ctx.fillStyle = "#384a58";
        ctx.fillRect(split + 33, h - 30, 44, 6);
        ctx.fillStyle = filled === 44 ? ice : "#abc1cf";
        ctx.fillText("Q", split + 12, h - 27);
        ctx.fillRect(split + 33, h - 30, filled, 6);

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
            const x = w - width - 14, y = x < split + 96 ? h - 74 : h - 38;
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
