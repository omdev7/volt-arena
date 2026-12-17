# Volt Arena - checkpoint

COMPLETE: shared logic, server (rooms/combat/validation/sockets/healthz/shutdown), client (renderer, arena, movement, camera,
4 weapons + models + animations, effects, audio, HUD, damage numbers, hit markers, scoreboard, settings, rooms UI, reconnect), README + deploy guide.
TESTED: 32 node tests (shared + server). Client: syntax + import resolution + stubbed-three smoke test.
NOT TESTED (needs a real browser / network): WebGL visuals, audio, pointer lock, two-machine play, Render deploy, balance/feel.
NEXT (after first real playtest): tune weapon view offsets (weaponModels.js hip/ads), balance in shared/config.js, fix any browser-only bugs.
MOBILE: touch.js + CSS added (untested on real phones).
ADDED: no self-damage, RPG/grenade/mallet launch, grenade (slot 5, 3/match), mallet (slot 6). 36 tests pass. Client untested in a real browser.
ADDED: practice arena (bots, dummies, buildings, trampolines), mallet screen fix. 40 tests pass. Untested in browser.
