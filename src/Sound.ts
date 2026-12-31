// Short synthesized effects. Frequencies sweep from start to end in seconds.
const effects = {
    pickup: [230, 540, 0.13],
    drop: [160, 52, 0.15],
    switch: [360, 105, 0.08],
    dash: [330, 45, 0.18],
    key: [750, 700, 0.045],
    accept: [480, 960, 0.24],
    reject: [180, 90, 0.25],
} as const;

let context: AudioContext | undefined;
let enabled = false;

// Unlock audio only from the user's Play or Resume gesture.
export function enableSound(on: boolean) {
    enabled = on;
    if (!on || !window.AudioContext) return;
    try {
        context ??= new AudioContext();
        if (context.state === "suspended") context.resume().catch(() => {});
    } catch {
        enabled = false;
    }
}

export function playSound(effect: keyof typeof effects) {
    if (!enabled || context?.state !== "running") return;
    const [start, end, duration] = effects[effect];
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.type = effect === "key" || effect === "accept" ? "sine" : "triangle";
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
}
