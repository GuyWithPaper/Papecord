/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

type FilterFn = ((mod: any) => boolean) & { $$vencordStoreName?: string; };
type CallbackFn = (module: any, id: PropertyKey) => void;
export type WaitForErrorKind = "filter/callback" | "export filter/callback";
type OnError = (kind: WaitForErrorKind, err: unknown, value: unknown, filter: FilterFn, callback: CallbackFn) => void;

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
 * Same results, order and error reporting as checking each subscription against the live exports one by one.
 * Until the first callback runs, exports cannot change (filters and export getters are pure), so each export is
 * read once and store-name filters compare a displayName read once per export instead of being called.
 * Once any callback has run, it may have changed the exports, so the rest of the dispatch reads them live.
 */
export function dispatchWaitFor(exports: any, moduleId: PropertyKey, subscriptions: Map<FilterFn, CallbackFn>, onError: OnError) {
    const isObject = typeof exports === "object";

    let callbackRan = false;
    let topName: unknown = THREW;
    let topNameRead = false;
    let keys: string[] | undefined;
    let values: unknown[] | undefined;
    let names: unknown[] | undefined;

    /** The nested export scan for one subscription, reading live exports. Starts at keys[from] when continuing a snapshot scan. */
    const scanLive = (filter: FilterFn, callback: CallbackFn, from?: number) => {
        const visit = (exportKey: string) => {
            try {
                // Some exports might have not been initialized yet due to circular imports, so try catch it.
                try {
                    var exportValue = exports[exportKey];
                } catch {
                    return false;
                }

                if (exportValue != null && filter(exportValue)) {
                    subscriptions.delete(filter);
                    callback(exportValue, moduleId);
                    return true;
                }
            } catch (err) {
                onError("export filter/callback", err, exportValue, filter, callback);
            }
            return false;
        };

        if (from === undefined) {
            for (const exportKey in exports) {
                if (visit(exportKey)) break;
            }
        } else {
            // Continue the key list a for-in would have taken at the start of this scan:
            // keys deleted meanwhile are skipped, keys added meanwhile are not visited
            for (let i = from; i < keys!.length; i++) {
                if (!(keys![i] in exports)) continue;
                if (visit(keys![i])) break;
            }
        }
    };

    for (const [filter, callback] of subscriptions) {
        const storeName = callbackRan ? undefined : filter.$$vencordStoreName;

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
                callbackRan = true;
                callback(exports, moduleId);
                continue;
            }
        } catch (err) {
            onError("filter/callback", err, exports, filter, callback);
        }

        if (!isObject) {
            continue;
        }

        if (callbackRan) {
            scanLive(filter, callback);
            continue;
        }

        if (keys === undefined) {
            keys = [];
            values = [];
            for (const exportKey in exports) {
                keys.push(exportKey);
                try {
                    values.push(exports[exportKey]);
                } catch {
                    values.push(THREW);
                }
            }
        }

        if (storeName !== undefined && names === undefined) {
            names = values!.map(v => v === THREW || v == null ? THREW : readDisplayName(v));
        }

        for (let i = 0; i < keys.length; i++) {
            if (callbackRan) {
                // A callback threw during this scan and may have changed the exports
                scanLive(filter, callback, i);
                break;
            }

            const value = values![i];
            if (value === THREW || value == null) continue;

            try {
                const matches = storeName === undefined
                    ? filter(value)
                    : names![i] === THREW ? filter(value) : names![i] === storeName;

                if (matches) {
                    subscriptions.delete(filter);
                    callbackRan = true;
                    callback(value, moduleId);
                    break;
                }
            } catch (err) {
                onError("export filter/callback", err, value, filter, callback);
            }
        }
    }
}
