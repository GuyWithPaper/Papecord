/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { StringMultiMatcher } from "../multiMatcher";

const oracle = (patterns: string[], text: string) => new Set(patterns.filter(p => text.includes(p)));

test("reports every overlapping pattern", () => {
    const m = new StringMultiMatcher(["he", "she", "his", "hers"]);
    assert.deepEqual(m.matchAll("ushers"), new Set(["he", "she", "hers"]));
});

test("empty pattern matches any text, like includes('')", () => {
    const m = new StringMultiMatcher(["", "x"]);
    assert.deepEqual(m.matchAll(""), new Set([""]));
    assert.deepEqual(m.matchAll("abc"), new Set([""]));
});

test("handles non-ASCII and surrogate pairs", () => {
    const patterns = ["👽", "é,", "\u{10FFFF}", "a👽b"];
    const m = new StringMultiMatcher(patterns);
    for (const text of ["xa👽b", "café,", "\u{10FFFF}", "\uD83D", "nothing"]) {
        assert.deepEqual(m.matchAll(text), oracle(patterns, text), text);
    }
});

test("text containing characters absent from all patterns", () => {
    const m = new StringMultiMatcher(["abc"]);
    assert.deepEqual(m.matchAll("zzzabzzabczz"), new Set(["abc"]));
    assert.deepEqual(m.matchAll("zzzz"), new Set());
});

test("duplicate patterns collapse to one entry", () => {
    const m = new StringMultiMatcher(["dup", "dup"]);
    assert.deepEqual(m.matchAll("a dup"), new Set(["dup"]));
});

test("has() tells whether a pattern is part of the automaton", () => {
    const m = new StringMultiMatcher(["a", ""]);
    assert.equal(m.has("a"), true);
    assert.equal(m.has(""), true);
    assert.equal(m.has("b"), false);
});

test("refuses pattern sets whose table would be unreasonably large", () => {
    // 3000 distinct code units x ~6000 states would need tens of millions of table entries
    const wide = Array.from({ length: 6000 }, (_, i) => String.fromCharCode(0x4E00 + (i % 3000)) + String.fromCharCode(0x4E00 + ((i * 7) % 3000)));
    assert.throws(() => new StringMultiMatcher(wide), RangeError);
});

test("randomized differential against includes", () => {
    let seed = 12345;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const alphabet = "ab.(){}\"é";
    const str = (len: number) => Array.from({ length: len }, () => alphabet[rand(alphabet.length)]).join("");

    for (let i = 0; i < 2000; i++) {
        const patterns = Array.from({ length: 1 + rand(12) }, () => str(rand(6)));
        const text = str(rand(60));
        const m = new StringMultiMatcher(patterns);
        assert.deepEqual(m.matchAll(text), oracle(patterns, text), JSON.stringify({ patterns, text }));
    }
});
