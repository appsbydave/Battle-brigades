# Brigade Battles

A turn-based American Civil War wargame for phones, built from the *American Civil War* house rules (version 3, December 2026) for the TravelBattle grid.

Phase 1: two players on one device. Coming next: computer opponent, multiple save files, online play by private link code.

## Files

- `index.html`: page and styles
- `engine.js`: the rules engine. Pure state in, state out, no DOM; dice come from a seeded generator stored in the game state.
- `ui.js`: board drawing, screens and turn flow
- `img/`: unit art
- `tests/`: `node tests/sim.js` checks the rulebook's worked fight example and plays random games looking for rule errors

## Hosting

Static site with no build step. On Cloudflare Pages: framework preset "None", build command empty, output directory `/`.
