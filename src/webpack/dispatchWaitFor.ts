/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

type FilterFn = ((mod: any) => boolean) & { $$vencordStoreName?: string; };
type CallbackFn = (module: any, id: PropertyKey) => void;
export type WaitForErrorKind = "filter/callback" | "export filter/callback";

/** Matches a Flux store by its displayName. Tagged so dispatch can compare names without calling it. */
export function storeNameFilter(name: string): FilterFn {
    const filter: FilterFn = m => m.constructor?.displayName === name;
    filter.$$vencordStoreName = name;
    return filter;
}

const THREW = Symbol("threw");

function readDisplayName(m: any): unknown {
    try {
        return m.constructor?.displayName;
    } catch {
        return THREW;
    }
}

/**
 * Hands a freshly loaded module's exports to every pending waitFor subscription whose filter matches.
 *
 * Same results, order and error reporting as checking each subscription against the exports one by one,
 * but each export is read once per module (not once per subscription), and store-name filters
 * compare a displayName read once per export instead of being called.
 */
export function dispatchWaitFor(
    exports: any,
    moduleId: PropertyKey,
    subscriptions: Map<FilterFn, CallbackFn>,
    onError: (kind: WaitForErrorKind, err: unknown, value: unknown, filter: FilterFn, callback: CallbackFn) => void
) {
    let topName: unknown = THREW;
    let topNameRead = false;
    let nested: any[] | undefined;
    let nestedNames: unknown[] | undefined;

    const isObject = typeof exports === "object";

    for (const [filter, callback] of subscriptions) {
        const storeName = filter.$$vencordStoreName;

        try {
            let matches: boolean;
            if (storeName === undefined) {
                matches = filter(exports);
            } else {
                if (!topNameRead) {
                    topName = readDisplayName(exports);
                    topNameRead = true;
                }
                matches = topName === THREW ? filter(exports) : topName === storeName;
            }

            if (matches) {
                subscriptions.delete(filter);
                callback(exports, moduleId);
                continue;
            }
        } catch (err) {
            onError("filter/callback", err, exports, filter, callback);
        }

        if (!isObject) {
            continue;
        }

        if (nested === undefined) {
            nested = [];
            for (const exportKey in exports) {
                // Some exports might have not been initialized yet due to circular imports, so try catch it.
                try {
                    var exportValue = exports[exportKey];
                } catch {
                    continue;
                }
                if (exportValue != null) nested.push(exportValue);
            }
        }

        if (storeName !== undefined && nestedNames === undefined) {
            nestedNames = nested.map(readDisplayName);
        }

        for (let i = 0; i < nested.length; i++) {
            const value = nested[i];
            try {
                const matches = storeName === undefined
                    ? filter(value)
                    : nestedNames![i] === THREW ? filter(value) : nestedNames![i] === storeName;

                if (matches) {
                    subscriptions.delete(filter);
                    callback(value, moduleId);
                    break;
                }
            } catch (err) {
                onError("export filter/callback", err, value, filter, callback);
            }
        }
    }
}
