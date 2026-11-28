/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { dispatchWaitFor, storeNameFilter } from "../dispatchWaitFor";

type Filter = (m: any) => boolean;
type Callback = (m: any, id: PropertyKey) => void;

/** Verbatim copy of the upstream loop from runFactoryWithWrap, used as the oracle */
function upstreamDispatch(exports: any, moduleId: PropertyKey, waitForSubscriptions: Map<Filter, Callback>, logError: (...a: any[]) => void) {
    for (const [filter, callback] of waitForSubscriptions) {
        try {
            if (filter(exports)) {
                waitForSubscriptions.delete(filter);
                callback(exports, moduleId);
                continue;
            }
        } catch (err) {
            logError("filter/callback", err);
        }

        if (typeof exports !== "object") {
            continue;
        }

        for (const exportKey in exports) {
            try {
                try {
                    var exportValue = exports[exportKey];
                } catch {
                    continue;
                }

                if (exportValue != null && filter(exportValue)) {
                    waitForSubscriptions.delete(filter);
                    callback(exportValue, moduleId);
                    break;
                }
            } catch (err) {
                logError("export filter/callback", err);
            }
        }
    }
}

const byProps = (...props: string[]): Filter => m => props.every(p => m[p] !== void 0);

class Store { }
function makeStore(name: string) {
    const C = class extends Store { };
    (C as any).displayName = name;
    return new C();
}

/** Runs both implementations on identical fresh setups and compares everything observable */
function assertEquivalent(makeExports: () => any, makeSubs: (log: string[], track: Map<object, string>, exports: any) => Array<[Filter, Callback]>) {
    const run = (impl: typeof upstreamDispatch) => {
        const log: string[] = [];
        const track = new Map<object, string>();
        const exports = makeExports();
        const label = (v: any) => (typeof v === "object" || typeof v === "function") && v !== null
            ? (track.get(v) ?? (track.set(v, `obj${track.size}`), track.get(v)))
            : JSON.stringify(v);
        const subs = new Map<Filter, Callback>();
        const names = new Map<Filter, string>();
        makeSubs(log, track, exports).forEach(([f, cb], i) => {
            names.set(f, `sub${i}`);
            subs.set(f, (m, id) => { log.push(`cb sub${i} ${label(m)} ${String(id)}`); cb(m, id); });
        });
        impl(exports, 42, subs, (where, err) => log.push(`err ${where} ${(err as Error)?.message}`));
        log.push("remaining " + [...subs.keys()].map(f => names.get(f) ?? "added").join(","));
        return log;
    };

    assert.deepEqual(run(dispatchWaitFor), run(upstreamDispatch));
}

test("mixed store, props and custom filters resolve identically", () => {
    assertEquivalent(
        () => ({ a: makeStore("UserStore"), b: { getUser() { } }, c: makeStore("GuildStore"), d: "str", e: 5 }),
        () => [
            [storeNameFilter("GuildStore"), () => { }],
            [byProps("getUser"), () => { }],
            [storeNameFilter("Missing"), () => { }],
            [storeNameFilter("UserStore"), () => { }],
            [m => typeof m === "string", () => { }],
        ]
    );
});

test("top-level match wins over nested", () => {
    assertEquivalent(
        () => Object.assign(makeStore("TopStore"), { inner: makeStore("TopStore") }),
        () => [[storeNameFilter("TopStore"), () => { }]]
    );
});

test("first matching nested export wins", () => {
    assertEquivalent(
        () => ({ x: makeStore("S"), y: makeStore("S") }),
        () => [[storeNameFilter("S"), () => { }], [byProps("nope"), () => { }]]
    );
});

test("throwing getters are skipped", () => {
    assertEquivalent(
        () => Object.defineProperties({}, {
            bad: { enumerable: true, get() { throw new Error("tdz"); } },
            good: { enumerable: true, value: makeStore("S") }
        }),
        () => [[storeNameFilter("S"), () => { }], [byProps("x"), () => { }]]
    );
});

test("throwing filters are logged the same way", () => {
    assertEquivalent(
        () => ({ a: { x: 1 }, b: makeStore("S") }),
        () => [[() => { throw new Error("boom"); }, () => { }], [storeNameFilter("S"), () => { }]]
    );
});

test("store value whose constructor getter throws", () => {
    assertEquivalent(
        () => ({ evil: Object.defineProperty({}, "constructor", { get() { throw new Error("ctor"); } }), ok: makeStore("S") }),
        () => [[storeNameFilter("S"), () => { }]]
    );
});

test("throwing callbacks behave like upstream (including re-delivery)", () => {
    assertEquivalent(
        () => Object.assign(makeStore("S"), { inner: makeStore("S"), inner2: makeStore("S") }),
        () => [[storeNameFilter("S"), () => { throw new Error("cb"); }]]
    );
});

test("function exports are only checked at the top level", () => {
    assertEquivalent(
        () => Object.assign(function Comp() { }, { inner: makeStore("S") }),
        () => [[storeNameFilter("S"), () => { }], [m => typeof m === "function", () => { }]]
    );
});

test("a callback replacing an export is seen by later subscriptions", () => {
    assertEquivalent(
        () => ({ a: makeStore("A"), b: { x: 1 } }),
        (_log, _track, exports) => [
            [storeNameFilter("A"), () => { exports.a = makeStore("B"); }],
            [storeNameFilter("B"), () => { }],
        ]
    );
});

test("a callback adding an export is seen by later subscriptions", () => {
    assertEquivalent(
        () => ({ a: makeStore("A") }),
        (_log, _track, exports) => [
            [byProps("x"), () => { }],
            [storeNameFilter("A"), () => { exports.z = makeStore("Late"); }],
            [storeNameFilter("Late"), () => { }],
        ]
    );
});

test("a throwing callback that deletes and replaces exports mid-scan", () => {
    assertEquivalent(
        () => ({ a: makeStore("S"), b: makeStore("S"), c: makeStore("S"), d: makeStore("T") }),
        (_log, _track, exports) => [
            [byProps("nothing"), () => { }],
            [storeNameFilter("S"), () => { delete exports.b; exports.c = makeStore("T"); throw new Error("cb"); }],
            [storeNameFilter("T"), () => { }],
        ]
    );
});

test("a top-level callback mutating exports before the nested scan", () => {
    assertEquivalent(
        () => Object.assign(makeStore("S"), { inner: makeStore("X") }),
        (_log, _track, exports) => [
            [byProps("zzz"), () => { }],
            [storeNameFilter("S"), () => { exports.inner = makeStore("S"); throw new Error("top cb"); }],
            [storeNameFilter("X"), () => { }],
        ]
    );
});

test("randomized differential with callbacks that mutate exports and throw", () => {
    let seed = 99;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const names = ["A", "B", "C"];

    for (let i = 0; i < 1500; i++) {
        const shape = Array.from({ length: 1 + rand(5) }, (_, k) => [`k${k}`, rand(4) ? names[rand(3)] : null] as const);
        const actions = Array.from({ length: 1 + rand(6) }, () => ({ name: names[rand(3)], op: rand(5), key: `k${rand(6)}`, to: names[rand(3)], throws: rand(3) === 0 }));
        assertEquivalent(
            () => Object.fromEntries(shape.map(([k, n]) => [k, n ? makeStore(n) : { other: 1 }])),
            (_log, _track, exports) => actions.map(a => [storeNameFilter(a.name), () => {
                if (a.op === 0) exports[a.key] = makeStore(a.to);
                else if (a.op === 1) delete exports[a.key];
                else if (a.op === 2) exports[a.key + "new"] = makeStore(a.to);
                if (a.throws) throw new Error("cb");
            }])
        );
    }
});

test("subscriptions added by a callback during dispatch are visited too", () => {
    for (const impl of [dispatchWaitFor, upstreamDispatch]) {
        const subs = new Map<Filter, Callback>();
        const seen: string[] = [];
        subs.set(storeNameFilter("A"), () => subs.set(storeNameFilter("B"), m => seen.push(m.constructor.displayName)));
        impl({ a: makeStore("A"), b: makeStore("B") }, 1, subs, () => { });
        assert.deepEqual(seen, ["B"], impl.name);
    }
});

test("randomized differential", () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const names = ["A", "B", "C", "D"];
    const value = () => {
        switch (rand(6)) {
            case 0: return makeStore(names[rand(4)]);
            case 1: return { [`p${rand(4)}`]: 1 };
            case 2: return `s${rand(3)}`;
            case 3: return null;
            case 4: return () => { };
            default: return rand(10);
        }
    };

    for (let i = 0; i < 1500; i++) {
        const shape = Array.from({ length: rand(6) }, (_, k) => [`k${k}`, value()] as const);
        const topIsStore = rand(4) === 0 ? names[rand(4)] : null;
        const filterSpecs = Array.from({ length: 1 + rand(8) }, () => rand(2) ? ["store", names[rand(4)]] : ["props", `p${rand(4)}`]);
        assertEquivalent(
            () => Object.assign(topIsStore ? makeStore(topIsStore) : {}, Object.fromEntries(shape.map(([k, v]) => [k, typeof v === "object" && v !== null && !(v instanceof Store) ? { ...(v as object) } : v]))),
            () => filterSpecs.map(([kind, arg]) => [kind === "store" ? storeNameFilter(arg) : byProps(arg), () => { }])
        );
    }
});
