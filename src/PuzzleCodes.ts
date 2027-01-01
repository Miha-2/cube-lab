import type { GlTF } from "./parsers/GLTFData.ts";

export type PuzzleCodes = {
    power: string;
    storageInput: string;
    storageOutput: string;
    exit: string;
};

function drawDigits(count: number) {
    const pool = Array.from("0123456789");
    let digits = "";
    while (digits.length < count) {
        digits += pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    }
    return digits;
}

// Sample once per scene. Keep leading zeros and separate the Storage clues
// from the two rewards that together unlock the central gate.
export function createPuzzleCodes(): PuzzleCodes {
    const digits = drawDigits(6);
    return {
        power: digits.slice(0, 2),
        storageInput: digits.slice(2, 4),
        storageOutput: digits.slice(4),
        exit: drawDigits(4)
    };
}

const icons: Record<string, string> = { triangle: "△", diamond: "◇", circle: "○", square: "□" };

export function exitClues(map: GlTF, code: string) {
    const nodes = map.nodes ?? [];
    const order = nodes.find(node => node.name === "R09_ExitKeypad")?.extras?.symbol_order;
    const names = String(order).toLowerCase().split(/\s*,\s*/);
    if (names.length !== 4 || new Set(names).size !== 4) throw Error("Invalid exit symbol order.");
    return names.map((name, i) => {
        const sign = nodes.find(node =>
            String(node.extras?.symbol_number_pair).toLowerCase().match(/_([a-z]+)_\d$/)?.[1] === name);
        const mesh = sign?.children?.map(index => nodes[index]).find(node => node.name?.endsWith("_Symbols"));
        if (!icons[name] || !mesh?.name) throw Error("Missing exit sign for " + name);
        return { symbol: icons[name], mesh: mesh.name, digit: code[i] };
    });
}
