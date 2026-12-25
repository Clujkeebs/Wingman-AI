# The look of Wingman

One look for the iPad app, the page on a computer and the website. All art is our own.

- **The flock.** Every agent is a small geometric bird: web/flock.js (`bird(shape, kin, {rest,size})` -> SVG text; SHAPES, KINS, COLOURS). iPad: Flock.swift
  (generated from it). Birds stand free, without a disc behind them. Working: the parts with class wing/wing2 flap (rotate a few degrees around their
  root) and the eyes look around, nothing else moves. Resting (paused): eyes closed (`rest: true`), 60 % opacity. Asks: an orange dot. News: a blue dot.
  On dark backgrounds set `--beak: #5C5C6E` so dark beaks stay visible.
- **Wingman itself** keeps its mark: the two wings on the deep blue disc (#2742D0).
- **The land from above.** web/land.js (`land(W, H, {seed, cell, P: DAY|NIGHT, clouds, birds, id})` -> SVG text). iPad: image set "Land" (day and
  night). It stands behind the big moments only: the welcome, an agent's computer (white browser window on the land), the website. Words never sit
  directly on it, only on white cards or windows on top.
- **Type.** Headlines: Funnel Display (web/funnel-display.woff2; iPad fonts FunnelDisplay-Medium / -SemiBold), weight 500, letter-spacing about -0.035em
  (very large: -0.045em), line-height about 1.0, sentence case. Text: website Funnel Sans; computer page and iPad keep the system font.
- **Colours, light:** page #FFFFFF, side list #F7F7F5, card #F4F4F2, raised #FFFFFF, words #131316, second words #6B6B73, line rgba(19,19,22,.09),
  what the owner said (bubble) #EFEFEC, primary button #131316 with white words, secondary button #EFEFEC, accent #2F5BFF (switches, links, live, unread
  dot), asks/waiting words #B25A00 and dot #F08A00, bad #C62348, good #0B7A50.
- **Colours, dark:** page #121214, side #18181B, card #1F1F23, raised #26262B, words #F4F4F2, second #A0A0A8, line rgba(255,255,255,.10), bubble #2A2A30,
  primary button #F4F4F2 with #131316 words, secondary #2A2A30, accent #7C97FF, asks #FFB454, bad #FF7E97, good #66D2A3.
- An agent's own colour appears only in its bird, in the light tint of its question card, and on @names in groups. Everything else is neutral.
- Radii: pills 999, cards 22-24, windows 18, small rows 14. Shadows only under windows and floating sheets, soft and large.
- Plain words, sentence case, no jargon, no emoji, no all-caps labels, no decorative arrows. Every control says what it does. Text at least 4.5:1.
- Nothing pushes the composer out of sight. Keyboard focus visible. Reduced motion respected. Dynamic Type on the iPad.
