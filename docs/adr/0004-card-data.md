# 0004. Ship a local card catalog

Accepted 2026-12-29

A Scryfall API outage used to prevent even the starter decks from opening on a new device. DeckLab runs on static hosts and has no application server.

Build a reduced catalog from Scryfall’s Oracle cards, default printings and Oracle tags. Keep one playable printing per Oracle ID, preferring paper, plus the printing fields needed for filters and the builder’s role tags with their descendants. Include game pieces and omit art cards. Verify the conversion before replacing the manifest. A failed refresh stops deployment. GitHub Pages rebuilds weekly.

After first paint, the first lookup starts a worker. It verifies and caches the hashed download, decompresses it and keeps the index off the UI thread. Only answers cross back. If the catalog takes more than a second, which it does on slow connections, ask Scryfall first and wait for the catalog only when Scryfall can't answer. The existing card store takes precedence and uses the catalog date for price refreshes.

Use Scryfall when the catalog cannot load, for other printings and for queries the parser cannot fully handle. If a saved printing is unavailable, look up the Oracle ID, then the name, without editing the deck. The bundle can lag new releases, prices and changes to Scryfall’s search rules. Images still depend on Scryfall. See [licensing](../licensing.md#card-data-and-images).

## Checks

On 2026-12-29 the catalog held 37,004 cards in 6.8 MB. The review compared 33 searches with live Scryfall, sorted by popularity: every count and first page matched. With `api.scryfall.com` blocked in headless Chrome, starter covers, a pasted deck list with a typo, and Matchups all worked without a request to it. Behind a 200 kB/s download, starter covers took 1.6 seconds with Scryfall available and 35 seconds without. Real phones, Safari and Firefox are untested.
