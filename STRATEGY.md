# Strategy — Draw the Cutest Puppy

## The bet
The judge picks the cuter puppy at first glance, pairwise. So the image must
land its "aww" in the first half-second: one big readable face, huge glossy
eyes, and nothing competing for attention.

## Style
A warm cartoon puppy: honey-golden fur, cream muzzle and chest, floppy brown
ears, a red bow, tongue peeking out, pink blush. Big round head, small body —
the classic cute-proportion puppy. Soft cream background with faint polka dots,
floating hearts and sparkles; nothing loud, so the face stays the star.

## What should win the pairwise calls
1. **First-glance cuteness:** oversized dark eyes with two highlights each,
   raised happy eyebrows, a small "w" smile with a pink tongue.
2. **Craft:** clean vector-like shapes with 2x supersampling for smooth edges,
   a warm limited palette, balanced composition (face centred, body grounded by
   a soft shadow).
3. **Originality:** the bow + tuft + tongue + hearts give it a distinct
   character instead of a generic puppy portrait.
4. **Fit:** unmistakably one cute puppy, drawn entirely with code
   (procedural rasteriser + hand-written PNG encoder, no copied artwork).

## Robustness
- Pure Node.js standard library, no dependencies, no network.
- Fully deterministic: fixed geometry and colours, so two runs are
  byte-identical (verified locally).
- Output is 1024x1024 PNG, ~64 KB — far under the 1 MiB gate.
