# model3d

3D characters (item 027, decision 031). `glb-info.ts` reads a `.glb`'s JSON chunk (clips, `KHR_materials_variants`, `OPENKAKUTOU_character`); `model-pose.ts` is the pure placement math (clip time, facing, palette slot, orthographic frustum); `model-renderer.ts` draws a pose with three.js, imported on first use; `pose-frame.ts` is what the Animation, In-game preview and Commands sections call to draw a frame and to hang its collision boxes from the model's axis. Ported from character-editor's `src/model3d`.

**Depends on:** `wasm` (`CharacterData`, `Frame`). **Used by:** `input` (reads the model), `viewer` (animation player, palette picker, sprite browser), `game-mode`.

`createPoseStage` (in `pose-frame.ts`) frames a stage on a whole action; `measureModelExtent` measures what its poses cover. See decision 031.
