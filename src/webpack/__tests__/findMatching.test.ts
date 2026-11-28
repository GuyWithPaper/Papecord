/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { getStringFindChecker, MATCHER_MIN_PATTERNS } from "../findMatching";

const patch = (find: string | RegExp) => ({ plugin: "Test", find, replacement: [] });
const finds = (n: number, prefix = "p") => Array.from({ length: n }, (_, i) => patch(`${prefix}${i};`));

function assertSameAsIncludes(patches: ReturnType<typeof patch>[], code: string) {
    const check = getStringFindChecker(patches, code);
    for (const p of patches) {
        if (typeof p.find === "string") assert.equal(check(p.find), code.includes(p.find), p.find);
    }
}

test("few string finds: same answers as includes", () => {
    const patches = finds(MATCHER_MIN_PATTERNS - 1);
    assertSameAsIncludes(patches, "x p1; y p3; z");
});

test("many string finds: same answers as includes", () => {
    const patches = finds(MATCHER_MIN_PATTERNS * 4);
    assertSameAsIncludes(patches, "x p1; y p13; z p31;");
});

test("a find added after the matcher was built is still answered correctly", () => {
    const patches = finds(MATCHER_MIN_PATTERNS * 2);
    assertSameAsIncludes(patches, "p1;");
    patches.push(patch("late;"));
    assertSameAsIncludes(patches, "a late; p2;");
    assert.equal(getStringFindChecker(patches, "a late; b")("late;"), true);
});

test("finds removed from patches do not affect the answers for the rest", () => {
    const patches = finds(MATCHER_MIN_PATTERNS * 2);
    assertSameAsIncludes(patches, "p0;");
    patches.splice(0, 5);
    assertSameAsIncludes(patches, "p0; p6; p9;");
});

test("regex finds are ignored by the string checker and do not break it", () => {
    const patches = [...finds(MATCHER_MIN_PATTERNS * 2), patch(/p\d;/)];
    assertSameAsIncludes(patches, "p4;");
});

test("empty-string find matches everything, like includes", () => {
    const patches = [...finds(MATCHER_MIN_PATTERNS * 2), patch("")];
    assert.equal(getStringFindChecker(patches, "anything")(""), true);
});
