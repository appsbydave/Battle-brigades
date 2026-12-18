# Brigade Battles

A turn-based American Civil War wargame for phones, built from the *American Civil War* house rules (version 3, December 2026) for the TravelBattle grid.

Play two players on one device, or against the computer (Recruit, Captain or General). Coming next: multiple save files and online play by private link code.

## Files

- `index.html`: page and styles
- `engine.js`: the rules engine. Pure state in, state out, no DOM; dice come from a seeded generator stored in the game state.
- `ai.js`: the computer opponent. Plans with exact dice odds, never sees future rolls.
- `ui.js`: board drawing, screens and turn flow
- `img/`: unit art
- `tests/`: `node tests/sim.js` checks the rulebook's worked fight example and plays random games looking for rule errors; `node tests/ai.js` plays the difficulty levels against each other

## Hosting

Static site with no build step. On Cloudflare Pages: framework preset "None", build command empty, output directory `/`.
