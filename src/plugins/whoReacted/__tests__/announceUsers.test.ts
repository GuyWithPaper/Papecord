/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { announceUnknownUsers } from "@plugins/whoReacted/announceUsers";

test("only users Discord doesn't have yet are announced, in order", () => {
    const known = new Set(["2", "4"]);
    const dispatched: any[] = [];
    announceUnknownUsers(
        [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }],
        id => known.has(id) ? { id } : undefined,
        action => dispatched.push(action)
    );
    assert.deepEqual(dispatched, [
        { type: "USER_UPDATE", user: { id: "1" } },
        { type: "USER_UPDATE", user: { id: "3" } },
    ]);
});

test("a user that appears twice in one response is announced once", () => {
    const store = new Map<string, unknown>();
    const dispatched: any[] = [];
    announceUnknownUsers(
        [{ id: "1" }, { id: "1" }],
        id => store.get(id),
        action => { dispatched.push(action); store.set(action.user.id, action.user); }
    );
    assert.equal(dispatched.length, 1);
});

test("nothing is announced when every user is known", () => {
    const dispatched: any[] = [];
    announceUnknownUsers([{ id: "1" }], id => ({ id }), a => dispatched.push(a));
    assert.deepEqual(dispatched, []);
});
