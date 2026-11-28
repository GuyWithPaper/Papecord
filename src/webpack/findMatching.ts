/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Patch } from "@utils/types";

import { StringMultiMatcher } from "./multiMatcher";

/**
 * Below this many string finds, calling includes once per find is cheaper than one matcher pass
 * (measured on real Discord modules: matcher ~3.8ns/char, includes ~0.3ns/char per find).
 */
export const MATCHER_MIN_PATTERNS = 16;

let matcher: StringMultiMatcher | null = null;
/** Number of string finds for which building the matcher last failed (-1: none) */
let failedBuildCount = -1;

/**
 * Returns a function answering `code.includes(find)` for the string finds of `patches`,
 * scanning `code` once for all of them instead of once per find when there are many.
 */
export function getStringFindChecker(patches: readonly Pick<Patch, "find">[], code: string): (find: string) => boolean {
    let stringFinds = 0;
    let isStale = matcher == null;

    for (let i = 0; i < patches.length; i++) {
        const { find } = patches[i];
        if (typeof find !== "string") continue;

        stringFinds++;
        if (!isStale && !matcher!.has(find)) isStale = true;
    }

    const plainIncludes = (find: string) => code.includes(find);

    if (stringFinds < MATCHER_MIN_PATTERNS || stringFinds === failedBuildCount) {
        // Release the automaton once few patches remain
        matcher = null;
        return plainIncludes;
    }

    try {
        if (isStale) {
            matcher = new StringMultiMatcher(patches.flatMap(p => typeof p.find === "string" ? [p.find] : []));
        }

        const currentMatcher = matcher!;
        const found = currentMatcher.matchAll(code);

        return find => currentMatcher.has(find) ? found.has(find) : code.includes(find);
    } catch {
        // Never fail where plain includes would not; don't retry until the set of finds changes size
        matcher = null;
        failedBuildCount = stringFinds;
        return plainIncludes;
    }
}
