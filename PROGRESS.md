# Volt Arena - checkpoint

COMPLETE: shared logic, server (rooms/combat/validation/sockets/healthz/shutdown), client (renderer, arena, movement, camera,
4 weapons + models + animations, effects, audio, HUD, damage numbers, hit markers, scoreboard, settings, rooms UI, reconnect), README + deploy guide.
TESTED: 32 node tests (shared + server). Client: syntax + import resolution + stubbed-three smoke test.
NOT TESTED (needs a real browser / network): WebGL visuals, audio, pointer lock, two-machine play, Render deploy, balance/feel.
NEXT (after first real playtest): tune weapon view offsets (weaponModels.js hip/ads), balance in shared/config.js, fix any browser-only bugs.
MOBILE: touch.js + CSS added (untested on real phones).
ADDED: no self-damage, RPG/grenade/mallet launch, grenade (slot 5, 3/match), mallet (slot 6). 36 tests pass. Client untested in a real browser.

UPDATED: added a local Practice Arena with tall climbable buildings, bounce pads, moving target bots, moving aim targets, local shooting hit detection, score/accuracy HUD, and an exit-to-menu pause flow. Tuned the mallet swing animation to move away from the center of the view. Existing multiplayer/server files are unchanged apart from shared client movement accepting an optional collision map. Automated server/shared suite: 36 tests pass. Browser/WebGL playtest still required; visual behaviour and trampoline/building feel have not been verified in a real browser.
