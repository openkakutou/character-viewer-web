---
slug: workspace-shell
title: Workspace shell
flow: 001
status: designed
source: [file(s) implementing it — filled by /ux:implement]
---

# Workspace shell

## Purpose

Persistent frame the user lives in for the rest of the session once a character is loaded: identifies the current character, hosts global actions (load a different character, preferences), and switches between the 6 sections without ever scrolling the page itself.

## Layout

`<wuik-app-shell>` filled to `100dvh` (not `100vh`, so a mobile browser's address-bar resize can't reintroduce page scroll even though desktop is the priority):
- **Toolbar slot** (`<wuik-toolbar>`): one wrapping row. Left: the app title with its version beside it (muted; the version is dropped below 640px), then the current character's name, bold, cut with an ellipsis when too long and carrying the full name as its `title`. Right: a "Load character…" `<wuik-button>` (opens `load-character-popup`), a ghost icon `<wuik-button>` for Preferences wrapped in a `<wuik-tooltip>` carrying its name (opens `preferences-popup`), and the language switcher. When the actions no longer fit beside the name (about 390px), the row wraps and the actions drop to a second, right-aligned line.
- **Section list**: a vertical `<wuik-tabs>` (decision 001): Characteristics, Palette, Sprites, Animation, In-game preview, Commands. Below 640px (the width where the kit's shell restacks) the same component turns horizontal: a strip above the content that scrolls sideways inside itself, so the page never does.
- **Main**: exactly one section at a time, filling the remaining space. Every section opens with a `<wuik-section-header>` (heading, one sentence of help, optional actions) followed by its panels; sections with a stage (Sprites, Animation, In-game preview, Commands) give the stage all the remaining height. Below a minimum height, or below 640px, the section scrolls instead; the shell itself never does.

Deviation from the first design: the narrow layout is a horizontal strip, not an icon-only sidebar, because `<wuik-tabs>` has no icon slot. `<wuik-sidebar-nav collapsed>` is the kit's icon rail; moving to it needs six icons and a change of the section-switch detection (decision 011), so it is left for a decision.

## States

| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| First load | Launch screen just succeeded | Shell appears with Characteristics active; other sections newly enabled | Browse Characteristics or switch section |
| Section disabled | (theoretically unreachable in this design — a character is always loaded once the shell exists) | n/a: the shell only ever renders once a character is loaded; the "no character yet" case is `launch-screen`'s job entirely, not a shell state | n/a |
| Switching sections | User clicks a different sidebar entry | Previous section's content is hidden (not destroyed — its DOM and state stay mounted, per the states expert's requirement to preserve selections and keep the existing stale-decode-token guards meaningful); new section's content shows, scrolled to its own last position | Interact with the new section |
| Loading a different character | User completes `load-character-popup` successfully | Toolbar name updates; every section's own internal state resets to its default; the sidebar's currently active section stays selected | Continue browsing the new character |
| Error loading a different character | `load-character-popup` shows a per-slot error | Shell and every section stay exactly as they were with the original character; nothing here changes | Retry in the popup |

## Interactions

| Element | Action | Result | Feedback (<100 ms) |
|---|---|---|---|
| Sidebar entry | Click / Enter / Space | Main content swaps to that section; focus moves to the section's own heading (also when the entry is already selected) | Visual selected-state change on the sidebar entry |
| Sidebar entry | Arrow Up/Down (Left/Right in the narrow strip), Home, End | The next/previous section is selected and shown; focus stays on the section list, so the arrows can be pressed again | Visual selected-state change on the sidebar entry |
| Sidebar entry (In-game preview) | Click | Main content swaps to `in-game-preview-section`'s "coming soon" screen — a real, reachable screen, not a dead disabled control | Same as any other section |
| "Load character…" toolbar button | Click | Opens `load-character-popup` over the still-visible workspace | Popup appears, focus moves inside |
| Preferences icon | Click | Opens `preferences-popup` over the still-visible workspace | Popup appears, focus moves inside |
| Animation section, when navigated away from while playing | (automatic) | Playback pauses at its current frame | Playback controls in `animation-player-section` show paused state next time it's viewed |

## Content

| Key | Text | Notes |
|---|---|---|
| toolbar.load-character | "Load character…" | ellipsis signals it opens a popup, per common desktop convention |
| toolbar.preferences | "Preferences" (icon + accessible name; icon alone is not a name per accessibility consultation) | gear icon |
| sidebar.characteristics | "Characteristics" | |
| sidebar.palette | "Palette" | |
| sidebar.sprites | "Sprites" | |
| sidebar.animation | "Animation" | |
| sidebar.in-game | "In-game preview" | |
| sidebar.in-game.badge | "Coming soon" | shown next to the label, not relied on alone (also stated in the section's own content) |

## Accessibility

- **Keyboard order:** toolbar controls (title is not focusable, "Load character…", Preferences) → sidebar section list (roving tabindex, one stop) → active section's own content.
- **Focus after each action:** *changed in the second round of item 023.* Activating an entry with a click, Enter or Space moves focus to the section's heading, never lost to `body`. Moving with the arrow keys (or Home/End) keeps focus on the section list (`<wuik-tabs>` reports which of the two happened in `wuik-tab-change`, `trigger: "navigation"` or `"activation"`, since kit 0.24): the first version moved focus to the heading on every switch, which made the arrows unusable (one press, then focus was in the content and the list had to be re-entered with Shift+Tab). The workspace's very first appearance (after launch-screen succeeds) moves focus to the Characteristics heading.
- **Announcements (live regions / screen reader):** section switches are structural (a real `role="tab"`/`aria-selected` change per `<wuik-tabs>`'s existing pattern, extended vertically), so a screen reader announces the newly selected tab through normal semantics — no extra live region needed for this alone. A character switch (toolbar name updates) should get one live-region announcement ("Now showing {name}") since it isn't itself a focus-moving event.
- **Contrast & targets:** sidebar entries and toolbar buttons meet the existing `web-ui-kit` AA baseline; the disabled/aria-disabled "In-game preview" distinction (used elsewhere, not here since this entry is actually clickable) doesn't apply to this screen.
- **Motion:** section switching is instant (no kit motion tokens exist yet, per inventory's known gaps) — no slide/fade animation to build or maintain.

## Links between sections (item 034)

A name that another section has (a state in Animation, Sounds or Commands, a sound in Commands, the sprite of the frame in Animation, the animation playing in Commands) is a link: it opens that section on the thing, chosen and in sight. The address says where one is (`#sounds/11,1`, `#commands/200`); an address opened directly lands there. Back (the browser's, Alt+Left) returns to the section and the link used. A name with nothing behind it is plain text. Every section's title is on one line, its sentence in a "?" hint beside it. See `.vibe/decisions/030-links-between-sections-history-sound-cues-and-the-default-palette.md`.
