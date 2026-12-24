---
status: done
---
# A character opens without the wait

## Description
On a machine four times slower than ours, a character took 9 to 24 s from the folder dropped to the first section: the eight sections were built at once, 69,156 nodes for Dizzy.

## Acceptance Criteria
- [x] A section is built when it is first opened, by its tab, a link or the address
- [x] The WASM modules are fetched together, and the sounds' one only when Sounds is opened
- [x] Measured before and after in Chromium, on Kung Fu Man, Link and Dizzy

## Result (2026-12-24)
v0.31.0, with web-ui-kit 0.29.3. Folder dropped to first section, CPU slowed 4 times, median of 3: Kung Fu Man 8.7 to 4.9 s, Link 23.8 to 4.7 s, Dizzy 11.2 to 5.6 s. What is left is mostly the library's own load (5.7 MB of JSON for Dizzy). Opening the In-game preview still takes 1 to 3 s on Dizzy.
