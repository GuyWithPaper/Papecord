/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Makes reacting users known to Discord's UserStore so their avatars can render.
 * Users the store already has are skipped: each USER_UPDATE wakes many stores,
 * and for up to 100 users per reaction that was the plugin's main cost when switching channels.
 */
export function announceUnknownUsers<U extends { id: string; }>(
    users: Iterable<U>,
    getUser: (id: string) => unknown,
    dispatch: (action: { type: "USER_UPDATE"; user: U; }) => void
) {
    for (const user of users) {
        if (getUser(user.id) != null) continue;
        dispatch({ type: "USER_UPDATE", user });
    }
}
