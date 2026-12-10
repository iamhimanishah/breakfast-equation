# UI redesign: cozy winter night

> Update 2026-12-10: at Himani's request the town illustration is no longer used. The background is now a night sky drawn in CSS (sky gradient, moon, stars, snowy hills) in `.winter-bg`, so there is no outside image to credit. The snow, tint and vignette are unchanged.

Date: 2026-12-08
Status: approved look (see mockup), built on branch `design/winter-mascot-refresh`

## Intent and why

Keep the app's playful personality but make it feel more polished and seasonal: a
cozy winter night. The look is driven by a reference illustration (a snowy carousel
town at dusk) that Himani provided and holds a license for.

## Goals

- A warm, characterful winter theme that reads as "a lit room on a snowy evening".
- A more polished, charming mascot: the existing placeholder blueberry becomes a
  kawaii blueberry chef in a toque, keeping the same four moods and `mood` prop.
- Falling snow as ambient atmosphere, off under reduced motion.
- No regression to the data: every nutrition number keeps its source, estimates stay
  flagged, and the three state colors keep their meaning (rose = needs a look,
  green = target met, amber = flagged estimate / manual).

## Non-goals

- A separate light/dark toggle. The design is inherently a dark night page with warm
  paper cards; one theme for now.
- Changing any engine, parsing, or results logic. This is presentation only.

## Approaches considered

1. Original hand-built SVG winter scene as the background. Safe to ship, fully ours,
   but after iterating it did not match the painterly reference and read as cluttered.
2. The licensed reference illustration as a full-page background image. Chosen:
   Himani confirmed licensing, and it gives the exact mood. The image lives at
   `public/winter-bg.jpeg`; credit and license go in the README before publishing.
3. A flat "retro cartoon" scene. Tried and rejected (too busy, palette felt cheap).

## What was decided

- Palette: night page (`--night`), warm paper cards (`--card` / `--card-2`), berry
  primary, rose, leaf, and a warm lamplight accent (`--lamp`). Fredoka + Inter stay.
- Background: `WinterBackground` renders a fixed cover image, a legibility tint, two
  depth layers of translucent snow, and a vignette. Stacking keeps the vignette behind
  the cards and the near snow in front of them.
- Mascot: `Mascot.tsx` redrawn as the blueberry chef (line-art, flat fills, toque),
  same `Mood` type, `MOOD_LABEL`, `size` prop, and `mascot mascot-${mood}` classes.
- Cards float as warm paper with a soft double shadow and a faint inner frame. Topbar,
  hero, and footer text switch to light ink over the scene.

## Left to the builder / follow-ups

- Numeric contrast pass on the hero/topbar/footer text over the image with the
  accessibility-engineering skill (tint plus text-shadow is in place; confirm AA).
  Done 2026-12-10 for the CSS sky (PR #29): every line is at least 6.4:1 at 320 to 1920px.
- ~~Replace the README credit placeholder with the real artist attribution and license.~~
  No longer needed: the image is gone (2026-12-10).
- ~~Consider an optimized/`webp` version of the background for large screens.~~ No longer
  needed: the sky is CSS.

The approved visual reference is `2026-12-08-ui-winter-redesign-mockup.html` in this
folder (open in a browser).
