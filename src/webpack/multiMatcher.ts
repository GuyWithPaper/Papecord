/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Upper bound on DFA table size (16 MB of Int32). Vencord's real patch finds need ~0.5M entries */
export const MAX_TABLE_ENTRIES = 1 << 22;

/**
 * Finds which of many literal patterns occur in a text with a single pass over the text (Aho–Corasick, compiled to a DFA).
 *
 * For every pattern p given to the constructor, `matchAll(text).has(p) === text.includes(p)`.
 * Works on UTF-16 code units, exactly like String.prototype.includes.
 */
export class StringMultiMatcher {
    private readonly patterns: string[];
    private readonly patternSet: Set<string>;
    private readonly hasEmpty: boolean;
    /** code unit -> column. 0 = a code unit that appears in no pattern */
    private readonly classOf: Uint16Array;
    private readonly columns: number;
    /** delta[state * columns + column] = next state * columns (premultiplied) */
    private readonly delta: Int32Array;
    /** indexed by premultiplied state: pattern indices recognised when entering that state */
    private readonly outputs: Array<number[] | undefined>;

    constructor(patterns: Iterable<string>) {
        this.patternSet = new Set(patterns);
        this.hasEmpty = this.patternSet.has("");
        this.patterns = [...this.patternSet].filter(p => p !== "");

        this.classOf = new Uint16Array(65536);
        let columns = 1;
        for (const p of this.patterns) {
            for (let i = 0; i < p.length; i++) {
                const c = p.charCodeAt(i);
                if (this.classOf[c] === 0) this.classOf[c] = columns++;
            }
        }
        this.columns = columns;

        // states <= 1 + total pattern length. Refuse before allocating anything big
        const maxStates = 1 + this.patterns.reduce((sum, p) => sum + p.length, 0);
        if (maxStates * columns > MAX_TABLE_ENTRIES) {
            throw new RangeError(`StringMultiMatcher: ${maxStates} states x ${columns} columns exceeds ${MAX_TABLE_ENTRIES} table entries`);
        }

        // Trie. goto[state][column] = child state or -1
        const trie: Int32Array[] = [new Int32Array(columns).fill(-1)];
        const own: Array<number[] | undefined> = [undefined];
        this.patterns.forEach((p, idx) => {
            let s = 0;
            for (let i = 0; i < p.length; i++) {
                const col = this.classOf[p.charCodeAt(i)];
                let next = trie[s][col];
                if (next === -1) {
                    next = trie.length;
                    trie.push(new Int32Array(columns).fill(-1));
                    own.push(undefined);
                    trie[s][col] = next;
                }
                s = next;
            }
            (own[s] ??= []).push(idx);
        });

        // BFS: failure links -> full DFA transitions and merged outputs
        const stateCount = trie.length;
        const delta = new Int32Array(stateCount * columns);
        const fail = new Int32Array(stateCount);
        const outputs: Array<number[] | undefined> = new Array(stateCount * columns);
        const queue: number[] = [];

        for (let col = 0; col < columns; col++) {
            const child = trie[0][col];
            if (child === -1) {
                delta[col] = 0;
            } else {
                delta[col] = child * columns;
                fail[child] = 0;
                queue.push(child);
            }
        }

        for (let head = 0; head < queue.length; head++) {
            const s = queue[head];
            const f = fail[s];
            const merged = own[s] || own[f] ? [...(own[s] ?? []), ...(own[f] ?? [])] : undefined;
            own[s] = merged;
            if (merged) outputs[s * columns] = merged;

            for (let col = 0; col < columns; col++) {
                const child = trie[s][col];
                if (child === -1) {
                    delta[s * columns + col] = delta[f * columns + col];
                } else {
                    delta[s * columns + col] = child * columns;
                    fail[child] = delta[f * columns + col] / columns;
                    queue.push(child);
                }
            }
        }

        this.delta = delta;
        this.outputs = outputs;
    }

    /** Whether `pattern` was one of the patterns this matcher was built with */
    has(pattern: string) {
        return this.patternSet.has(pattern);
    }

    /** Every pattern (from the constructor) that occurs in `text` */
    matchAll(text: string): Set<string> {
        const found = new Set<string>();
        if (this.hasEmpty) found.add("");

        const { classOf, delta, outputs, patterns } = this;
        const remaining = patterns.length;
        if (remaining === 0) return found;

        let state = 0;
        for (let i = 0; i < text.length; i++) {
            state = delta[state + classOf[text.charCodeAt(i)]];
            const out = outputs[state];
            if (out !== undefined) {
                for (let j = 0; j < out.length; j++) found.add(patterns[out[j]]);
                if (found.size - (this.hasEmpty ? 1 : 0) === remaining) break;
            }
        }

        return found;
    }
}
