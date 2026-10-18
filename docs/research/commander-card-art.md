# Commander card data and artwork research

Verified: 2026-10-18. Scope: Commander deck creation/import and in-app card
presentation. This is implementation research, not legal advice.

## Findings

### Catalog and identity

**Fact.** Scryfall exposes a UUID `id` for an individual card object/printing
and a UUID `oracle_id` for a card's Oracle identity. The latter is stable over
reprints, but is absent at the root of `reversible_card` layouts, where it is
on the faces instead. The API also exposes `prints_search_uri`. [Scryfall card
field definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L1440-L1496)

**Fact.** A printing includes set code, string collector number, language,
image state, image URIs, artist data, and (when supplied) `illustration_id`.
`illustration_id` is stable across reprints that use the same artwork, but may
be missing for newly spoiled cards. Image state can be `missing`,
`placeholder`, `lowres`, or `highres_scan`. [Scryfall card field
definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L2005-L2142)

**Fact.** Multi-faced cards expose `card_faces`; for a single-faced card the
face-specific values live at the root, while multi-faced cards carry them on
their faces. The image URI object is likewise face/side-specific, rather than
reliably root-level for every layout. [Scryfall card field
definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L1652-L1666)
[Scryfall image/face fields](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L2342-L2443)

**Fact.** Scryfall's bulk offerings include Oracle Cards (one representative
object per Oracle identity), Unique Artwork (one object for each artwork),
Default Cards (each English printing, or its sole printed language), and All
Cards (all languages). The bulk documentation also says that every product
card type is included, including tokens, emblems, and funny cards. [Scryfall
bulk data API](https://scryfall.com/docs/api/bulk-data)

**Inference.** Represent a deck line as gameplay identity plus quantity, with
the Scryfall printing UUID as the optional presentation selection:

| Need | Persisted reference | Why |
| --- | --- | --- |
| Deck rules/import resolution | `oracle_id` (or a normalized face identity where root identity is absent) | Reprints share game text; printing changes must not rewrite a deck. |
| Chosen card rendering | Scryfall printing `id` | Exact edition, language, frame, and image remain reproducible. |
| Art grouping/filtering | optional `illustration_id` per rendered face | Lets the picker group identical art without treating it as an identity. |
| Audit/debugging | source refresh version/timestamp plus set and collector number | Allows lookup when a source record changes. |

Do not use a name, set/collector pair, image URL, or `illustration_id` as the
primary deck-line identity. Names are ambiguous, collector numbers are only
unique within a set, image URLs are delivery locations, and one artwork may be
missing or span reprints.

### Search, import, and art choice

**Fact.** Scryfall advises bulk data for large lookup/download workloads rather
than repeating per-card searches. Its API FAQ asks clients to stay below ten
requests per second, use a meaningful `User-Agent` and `Accept` header, use
HTTPS, and reduce load on a 429 rather than retrying through it. [Scryfall API
access FAQ](https://scryfall.com/docs/faqs/i-m-having-trouble-accessing-the-scryfall-api-or-i-m-blocked-17)

**Inference.** Ingest Default Cards into an application catalog for initial
Commander search, imports, print selection, tokens, and presentation metadata.
Use Oracle Cards only as a smaller supplemental gameplay index if useful; it
cannot enumerate a card's printings. Resolve pasted deck-list names against the
local catalog, then present ambiguous matches for confirmation. A collection
lookup API request is suitable for small, interactive misses, subject to the
rate rules; bulk data is the routine catalog path.

**Inference.** The artwork picker should list eligible printings for the
resolved gameplay identity, grouping identical `illustration_id` values but
retaining individual printing choices. It must render every card face and
handle transform/modal double-faced, meld/related, split, adventure, flip, and
reversible layouts as data-driven layouts, never as a fixed front/back model.
For tokens and emblems, resolve them as separate catalog objects from a card's
related-parts relationship; do not infer a token image from the source card.

**Inference.** A signed-in player may save a deck and an optional printing
selection per deck line (or per copy only if the product deliberately supports
mixed printings). A guest paste-and-play flow uses a deterministic default
printing from the catalog and keeps art selection unavailable. Recommended
default tie-break: English, paper, non-digital, high-resolution, latest
eligible release date, then Scryfall printing UUID. Record the resulting
printing ID in the ephemeral game setup so the same catalog snapshot renders
the same game.

**Fact.** The source can report unavailable or incomplete imagery and artist
metadata, especially for newly spoiled cards. [Scryfall card field
definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L2005-L2142)

**Inference.** When image data is missing, show an application-owned neutral
card-back/"image unavailable" treatment with the card name and never silently
substitute unrelated art. Keep artist attribution from the selected printing
where it is present; the exact visible attribution format remains a product and
legal decision.

### Images, caching, and rights

**Fact.** Scryfall provides image URLs in the card object and directs large
image downloads to bulk-oriented workflows; its file domains are outside the
API request-rate limit, but the FAQ still directs clients to avoid excessive
API traffic. [Scryfall API access
FAQ](https://scryfall.com/docs/faqs/i-m-having-trouble-accessing-the-scryfall-api-or-i-m-blocked-17)

**Fact.** Scryfall's API documentation asks consumers to cache downloaded data
or process it locally for at least 24 hours, and describes daily bulk data
files. [Scryfall API documentation](https://scryfall.com/docs/api)

**Fact.** Wizards' Fan Content Policy permits free community fan content under
conditions: it must be clearly unofficial with the prescribed notice, cannot
require payment/subscription/email registration to access it, and may not use
Wizards IP in other games or game components. The policy says cards, pictures,
and artwork are Wizards IP and reserves Wizards' right to stop or restrict use.
[Wizards Fan Content
Policy](https://company.wizards.com/en/legal/fancontentpolicy)

**Fact.** Wizards' current general terms separately restrict use of its
websites/services to personal, non-commercial use and prohibit unauthorized
scraping, reproduction, and exploitation of images/artwork except as expressly
authorized. [Wizards General Terms](https://company.wizards.com/en/legal/terms)

**Recommendation.** Do not bundle, proxy, or persist arbitrary player-uploaded
art. Fetch only a selected Scryfall-provided card image for display, respect
Scryfall's current image/data rules and response headers, use a bounded
application image cache (start with 24 hours and a size eviction policy), and
serve an unavailable placeholder on fetch failure. Keep source URLs out of
long-lived deck records: store the printing ID and resolve a current URL from
the refreshed catalog. Before a public, commercial, subscription-gated, or
otherwise monetized launch, obtain written rights advice/permission; the Fan
Content Policy is not a safe basis to assume that a product with accounts and
saved decks may redistribute art.

### Refresh policy

**Fact.** Scryfall says bulk data is updated daily and gameplay fields change
less often; it says that weekly downloads or downloads shortly after set
releases normally suffice for gameplay-only use. [Scryfall API
documentation](https://scryfall.com/docs/api)

**Recommendation.** Refresh the bulk manifest no more than daily, retain the
prior validated catalog if a download or parse fails, and atomically activate a
new catalog only after validation. Keep the source download time and bulk
update timestamp/version with the catalog. Preserve saved printing IDs across
refreshes; if one disappears, retain the saved reference and render a
deterministic fallback with a visible "selection unavailable" state instead of
rewriting the deck. Refresh either weekly plus a post-release run, or daily if
the product promises spoiler/new-print availability.

## Open product and legal questions

1. Is the product strictly free fan content, or will it have paid access,
   subscriptions, account requirements, ads, or a commercial operator? This
   determines whether the proposed art display needs a license beyond the fan
   policy.
2. Does "select art" mean choose a printing for the whole deck line, each
   physical copy, or a cosmetic art-only view that can differ from the selected
   printing's frame/language?
3. Which formats and products belong in the first Commander catalog: paper
   only, digital printings, Universes Beyond, funny/acorn, and foreign-language
   cards?
4. Is offline image availability required? If so, obtain source-owner approval
   for the intended caching/distribution model before committing to it.
5. What attribution, content-warning, takedown, and unavailable-image UX is
   required for the intended audience and release model?

## Source limitations

Scryfall's official documentation pages were reachable by URL but returned
HTTP 403 to the research reader on the verification date. Claims about its
schema are therefore cross-checked against Scryfall's maintained
[`api-types`](https://github.com/scryfall/api-types) repository, while the
recommendations above remain conservative. Re-verify Scryfall's API and image
terms immediately before implementation and each public release.
