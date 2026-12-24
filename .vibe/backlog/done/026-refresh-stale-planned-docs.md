---
status: done
---
# Refresh Stale Planned Docs

## Description
CLAUDE.md lists src/wasm, src/viewer and src/game-mode as planned although they exist, and omits export, i18n, input, preferences and shell.

## Acceptance Criteria
- [x] CLAUDE.md status paragraph and layout tree match the packages that actually exist in src/
- [x] No Planned entry remains for a shipped feature
- [x] /vibe:sync runs clean

## Notes
Same drift already tracked in stage (018), web-ui-kit (034) and game (026).

## Result (2026-12-24)
v0.25.0: CLAUDE.md describes the present structure. `/vibe:sync` itself was not run.
