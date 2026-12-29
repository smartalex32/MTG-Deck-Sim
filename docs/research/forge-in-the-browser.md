# Running Forge in the browser: rewrite or compile?

Research from 28 December 2026. See [ADR 0003](../adr/0003-browser-forge.md) for the subsequent decision and browser tests.

## Answer

Do not rewrite Forge. Compile it. Forge's Java already builds to WebAssembly, and I ran two such builds here without Java. They played complete AI games under Forge's rules at roughly the speed of desktop Forge. The result is a set of static files that Cloudflare can serve, with the game running on the player's device.

It cannot run *inside* a Cloudflare Worker. Workers allow 128 MB of memory and the engine needs more than 256 MB.

## What Forge is

Measured on the `forge-2.0.14` source, the version DeckLab pins.

| Part | Java lines | What it does |
| --- | ---: | --- |
| `forge-core` | 25,916 | Card database, decks, mana, card file parsing |
| `forge-game` | 126,572 | The rules |
| `forge-ai` | 56,667 | The computer player |
| **Needed for DeckLab** | **about 209,000** | |
| Desktop, mobile and shared interface code | about 297,000 | Not needed |

Cards are not Java. They are 33,587 small text scripts (24 MB, 4.5 MB compressed) in a language Forge interprets while playing. That language has 192 effect types, about 180 trigger names, 81 kinds of static ability, 34 replacement events, about 250 keywords and 1,220 parameter names, counted from the scripts. The long tail is the problem for a rewrite:

| Features supported, most common first | Cards that would fully work |
| ---: | ---: |
| 50 | 51% |
| 100 | 69% |
| 200 | 85% |
| 400 | 96% |
| 741 (all) | 100% |

This is an optimistic count: it ignores parameters and interactions between cards.

What makes Forge awkward on the web is small and known:

- **It stops and waits.** The rules call `PlayerController` (109 abstract methods) and block until someone answers. A browser cannot block its main thread, so the engine needs a worker and either shared memory or cooperative threads.
- **It builds objects by name** for triggers, replacements, keywords and AI policies. The compiler has to be told about those classes.
- **The AI is limited by time**, five seconds by default. Results depend on the speed of the device unless that is replaced by a fixed amount of work.

## Evidence that a rewrite is the wrong trade

- [Manabrew](https://github.com/witchesofthehill/manabrew) ported Forge's engine to Rust one to one and compared both engines automatically. The port reached about 157,000 lines, "never reached Forge's card coverage", and was dropped once Forge compiled to WebAssembly.
- [phase.rs](https://github.com/phase-rs/phase) is an independent Rust engine started in March 2026, with one author at over 5,000 commits and more than a thousand from others. It reports 84% of all cards and 89% of Commander-legal ones. It is the strongest alternative.
- Forge itself merged 2,628 pull requests in the last year. A rewrite would have to keep chasing that. A compiled build takes an update.
- Translating Forge does not remove its licence. A port is still a derivative of GPL code.

## What I measured

Apple M5 Pro, one game at a time. The two WebAssembly builds are the ones served by [play.manabrew.app](https://play.manabrew.app) (compiled with GraalVM) and [forgeweb.app](https://forgeweb.app) (compiled with TeaVM), run in Node 26 with network and file writes blocked. Average seconds per game:

| | Java Forge 2.0.14 | GraalVM build | TeaVM build |
| --- | ---: | ---: | ---: |
| Standard duel, the two fixture decks, 30 games | 1.6 | 2.0 | 4.2 |
| Four-player Commander, 6 games | 29.7 | 24.0 | 29.7 |
| Start-up | about 5 | about 1.6 | about 1.7 |
| Failed or stuck games | 0 | 0 | 0 |

In headless Chrome the GraalVM build played 8 duels in 11 seconds including start-up. Eight workers together played 120 duels in 37 seconds, about 190 a minute.

Limits of these numbers:

- The builds use newer Forge versions than 2.0.14, and equal seeds do not give equal games. Six Commander games is a small sample. Read it as "about the same", not as a ranking.
- The TeaVM build also encodes every update for its interface, so its engine alone is somewhat faster than shown.
- I did not test Safari, Firefox or a phone.
- I did not check individual rulings. Forge Web compares its build with Java Forge message by message; I read that suite but did not run it.

### Memory

With the heap capped, the TeaVM build failed at 100 and 256 MB and played normally at 400 MB. Left alone, both builds grew to 1 to 2.8 GB. The Chrome tab used about 1.7 GB. Desktop browsers cope; older phones may not. Each extra parallel worker needs its own copy.

## Cloudflare

| Where | Works? | Why |
| --- | --- | --- |
| Static assets, engine in the player's browser | **Yes** | Files only, no server cost per game. Each file must be under 25 MiB, so the engine is stored compressed (or in R2) |
| Worker or Durable Object | **No** | [128 MB of memory](https://developers.cloudflare.com/workers/platform/limits/) on every plan, and 10 ms of CPU per request on Free |
| Containers | Yes, paid | Only needed for a trusted server, such as ranked play |

DeckLab already runs each game in the organizer's browser ([ADR 0002](../adr/0002-peer-to-peer-play.md)), so browser-only fits. A Worker can still do rooms and message relay.

## The two builds

| | GraalVM (`@manabrew/forge-wasm`) | TeaVM (Forge Web) |
| --- | --- | --- |
| Download, compressed | 18 to 26 MB, everything included | about 18 MB: 9.6 MB engine, the rest card data |
| Special server headers | **Required** (cross-origin isolation). GitHub Pages cannot send them; Cloudflare can | Not needed |
| Ready-made API for AI-only games and several seats | Yes, documented | No, it speaks the project's own Arena-style protocol |
| Changes to Forge's Java | About 1,300 lines over 56 files, in a fork | Own Forge fork, plus about 7,700 lines of build shims and glue |
| Behind it | Active team, 123 stars | Essentially one person, 3 stars |
| Licence | AGPL-3.0 or later | GPL-3.0 only |

The npm release of `@manabrew/forge-wasm` is 0.2.0. AI-only games need 0.3.0, which is not on npm, so it has to be built from source.

## Licence

Sending the engine to a browser is distribution, unlike today's setup where Forge is a separate program. DeckLab would have to be offered under compatible terms with its source available. The repository is already public but has no licence file. Card text and names still belong to Wizards of the Coast. See the [licensing note](../licensing.md). If DeckLab must stay closed or become commercial, both builds are out and phase.rs (MIT or Apache-2.0) is the option to evaluate.

## Suggested path

1. **Test → Forge in the browser.** Put the GraalVM build in a worker behind a small interface that DeckLab owns, return the existing report format, and host on Cloudflare with the two headers. This removes Java, the local server and the `.tools` install for matchups. Check that Scryfall images and PeerJS still work under cross-origin isolation.
   *Go on only if* 100 games finish without failures, results are close to Java Forge for the same decks, and Safari works.
2. **Pin and own the build.** Build from a fixed commit in CI, publish the source with it, and compare a set of games with Java Forge at every update.
3. **Play at the table under full rules.** Let Forge run the game and DeckLab's table show it, with the organizer's browser as host. This is the large part: the table has to handle every kind of question Forge asks.

Keep DeckLab's own engine. Forge has no Two-Headed Giant rules and knows nothing of Pinnacle, and DeckLab's bots need no large download or gigabyte of memory.

## Sources read

- Forge `forge-2.0.14` (a37a865), Manabrew c990fc0, Forge Web 8fcfa80, phase.rs 2111541
- [OpenMana](https://github.com/dev0gig/openmana), a third project running Forge in the browser with GraalVM
- [SA-engine](https://github.com/smallchao/SA-engine), a three-week-old MIT Rust engine with no AI. Its 99% coverage claim means scripts that load, which I did not verify as correct play
