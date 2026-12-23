---
status: done
---
# Adopt web-ui-kit components fully and run a UX pass

## Description
The product owner finds the viewer/editor apps ugly and hard to use. web-ui-kit item 012 found the main cause is under-adoption: bare native <button>/<input>/<select> where the kit offers styled components. Audit this app's screens, replace native controls with kit components (including the kit's select, tooltip and toast components, and the checkbox/switch once web-ui-kit 030 lands), fix layout hierarchy and spacing, and verify in the running app.

## Acceptance Criteria
- [x] Every interactive control that has a kit equivalent uses it (list of exceptions justified in the item notes)
- [x] Screens checked in light and dark themes at desktop and narrow widths
- [x] Keyboard-only walkthrough of the main flow works with visible focus
- [x] Visual-regression baselines regenerated and reviewed

## Notes
Follow-up of web-ui-kit 012. Missing components discovered here become web-ui-kit backlog items, not per-app workarounds.

## Result (2026-12-23)
Every screen redone and checked on 184 captures (two real characters, 1440, 1024 and 390 wide, light and dark, English and French): none scrolls sideways, no console error. Kept as native controls: the palette's hidden file input and the info icon's button (web-ui-kit item 037 gives what they lacked). Decision 024 for the Palette page. What was found on the way: items 031 and 032.
