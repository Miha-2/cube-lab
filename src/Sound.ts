// Each layer sweeps from start to end Hz. Noise uses a moving band-pass filter.
type Layer = [OscillatorType | "noise", number, number, number, number, number?];
const effects = {
    cloth: [["noise", 4200, 1050, .14, .11], ["noise", 2200, 460, .36, .12, .13], ["noise", 820, 150, .32, .16, .48]],
    pickup: [["sine", 220, 520, .14, .09], ["triangle", 440, 1040, .09, .025]],
    drop: [["sine", 135, 44, .16, .15], ["noise", 700, 160, .09, .22]],
    leverOn: [["noise", 1200, 3600, .065, .18], ["triangle", 340, 140, .065, .08, .055]],
    leverOff: [["triangle", 210, 80, .09, .09], ["noise", 1900, 600, .07, .19, .045]],
    press: [["noise", 510, 120, .15, .26], ["sine", 125, 53, .18, .16]],
    release: [["noise", 400, 1800, .12, .14], ["triangle", 135, 245, .08, .04]],
    interrupt: [["noise", 5800, 1600, .13, .15], ["sine", 1400, 190, .16, .065]],
    restore: [["sine", 310, 1120, .18, .065], ["noise", 1100, 4500, .09, .06]],
    doorOpen: [["noise", 2900, 570, .35, .18], ["triangle", 88, 190, .56, .075], ["noise", 460, 1100, .34, .12, .16]],
    doorClose: [["noise", 1500, 380, .12, .22], ["triangle", 185, 68, .12, .085],
        ["sine", 145, 55, .13, .12, .115], ["noise", 2100, 390, .08, .14, .115]],
    key: [["sine", 740, 710, .05, .06]],
    accept: [["sine", 510, 910, .18, .08]],
    reject: [["triangle", 170, 95, .25, .085], ["triangle", 175, 102, .25, .055]],
    finish: [["sine", 290, 880, .52, .085], ["sine", 580, 1760, .46, .035, .08]],
} satisfies Record<string, Layer[]>;

let noise: AudioBuffer | undefined;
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

export function playSound(effect: keyof typeof effects, digit = 0) {
    if (!enabled || context?.state !== "running") return;
    const now = context.currentTime;
    const pitch = effect === "key" ? 0.85 + digit * 0.04 : 1;
    for (const [type, start, end, duration, volume, delay = 0] of effects[effect]) {
        const gain = context.createGain();
        const time = now + delay;
        let frequency: AudioParam;
        let source: AudioScheduledSourceNode;
        if (type === "noise") {
            if (!noise) {
                noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.4), context.sampleRate);
                const samples = noise.getChannelData(0);
                for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
            }
            const hiss = context.createBufferSource();
            hiss.buffer = noise;
            const filter = context.createBiquadFilter();
            filter.type = "bandpass";
            hiss.connect(filter).connect(gain);
            source = hiss;
            frequency = filter.frequency;
        } else {
            const oscillator = context.createOscillator();
            oscillator.type = type;
            oscillator.connect(gain);
            source = oscillator;
            frequency = oscillator.frequency;
        }
        frequency.setValueAtTime(start * pitch, time);
        frequency.exponentialRampToValueAtTime(end * pitch, time + duration);
        gain.gain.setValueAtTime(0, time);
        gain.gain.linearRampToValueAtTime(volume, time + .005);
        gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
        gain.connect(context.destination);
        source.start(time);
        source.stop(time + duration);
    }
}
