---
date: 2026-12-23
status: accepted
---
# One box per animation, placed from Ikemen GO's own drawing code

**Context:** Item 031. The three stages fitted each frame's sprite to the stage on its own, and the GIF export ignored frame offsets and flips, so a frame with a larger sprite was drawn smaller and the character jumped; timing could be checked, movement and hit boxes could not.

**Decision:** `viewer/animation-box.ts` (`composeAnimationBox`, pure, from sprite metadata only) computes one box per animation, shared by the three stages and the GIF export. Frame placement, from Ikemen GO (`~/.cache/ikemen-go-ref/src` @54d4148a):
- `anim.go` frame parser (~l.73-82): an `H`/`V` flag sets Hscale/Vscale to -1 and negates Xoffset/Yoffset.
- `anim.go` `Animation.Draw` (~l.1056-1150): the offset is multiplied by the same sign (`xoff = xs * xoffBase`), so the two negations cancel: **the offset is not mirrored by a flip**. The sprite is drawn from `x = -x + Abs(xs) * spr.Offset[0]`, its axis.
- `render.go` `initRenderSpriteQuad` (~l.896-905) and `render_gl33.go` (~l.803-806): with a negative scale the quad runs from the anchor leftwards (upwards for y), i.e. **the image is mirrored about the axis**. Net rule: axis at origin + (x, y); unflipped sprite spans `[x - axisX, x - axisX + width]`, H flipped `[x - (width - axisX), x + axisX]`, same vertically.
- `char.go` `DebugClsn.Add` (~l.179-226): collision boxes hang from the character's origin and its `facing`; they are neither moved by a frame's offset nor mirrored by a frame's flag. They are added to the box only while shown; a frame whose sprite is missing from the sprite list (or blank) counts for nothing, its collision boxes included.
- The box also keeps `ORIGIN_MARK_RADIUS` pixels around the origin on the stages, where a small cross and a faint ground line mark the axis (`viewer/stage-draw.ts`); the GIF asks for neither.
- The viewport is fitted once per animation (and when the collision boxes are shown or hidden, which changes the box), through `viewport-fit.ts`; never per frame, so a hand zoom survives. The canvas takes the box's size; `drawPixels` gets the frame's placement as a fifth argument.

**Not modelled:** a frame's own scale and angle (Ikemen GO `Xscale`, `Yscale`, `Angle` columns of an `.air` line) and the storyboard-only "phantom pixel" offset adjustment. The `character` library's `Frame` carries none of them (only group, image, x, y, time, flip, blend, clsn1, clsn2), so the bridge gives this app no value. Ikemen GO also interpolates between frames when asked; not done.

**Supersedes** the placement part of decision 015 (GIF frames were aligned on the axis only; offsets and flips were ignored).
