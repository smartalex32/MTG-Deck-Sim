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

**Fact.** `card_faces` is the schema's array for a multi-faced card. Image
URIs are side-specific: the schema places them at the root for a single-sided
card (including a multi-part single-side layout such as a split or adventure
card) and on `card_faces` for a card with two sides. Code must inspect the
layout/data location rather than assume every `card_faces` entry has a distinct
front/back image. [Scryfall card field
definitions](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L1652-L1666)
[Scryfall image/face fields](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts#L2342-L2443)

**Unverified pending direct Scryfall documentation access.** The published
bulk-data page is reported to define Oracle Cards, Unique Artwork, Default
Cards, and All Cards, with different identity/printing coverage, and to include
tokens and emblems. Direct verification was blocked by HTTP 403 on the
verification date. Treat the precise bulk-file semantics and coverage as a
pre-implementation check against [Scryfall bulk data
API](https://scryfall.com/docs/api/bulk-data), not as a settled source fact.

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

**Unverified pending direct Scryfall documentation access.** Search-indexed
content for Scryfall's API FAQ reports a ceiling below ten requests per second,
meaningful `User-Agent` and `Accept` headers, HTTPS, and reduced load after a
429. The page itself returned HTTP 403 to the research reader. Verify those
operational requirements against the [Scryfall API access
FAQ](https://scryfall.com/docs/faqs/i-m-having-trouble-accessing-the-scryfall-api-or-i-m-blocked-17)
before relying on exact thresholds.

**Inference.** Once its coverage is directly verified, ingest the printing-level
bulk file into an application catalog for initial Commander search, imports,
print selection, tokens, and presentation metadata. A gameplay-identity-only
file cannot enumerate printings. Resolve pasted deck-list names against the
local catalog, then present ambiguous matches for confirmation. A collection
lookup API request is suitable for small, interactive misses after the API
rate/usage rules are verified; bulk data is the likely routine catalog path.

**Inference.** The artwork picker should list eligible printings for the
resolved gameplay identity, grouping identical `illustration_id` values but
retaining individual printing choices. It must render card data according to
its layout: transform/modal double-faced and reversible layouts may use
side-level images, whereas split and adventure cards can share a root-level
image. Model meld/related objects and tokens as explicit related catalog
objects; do not infer a token image from the source card.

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

**Unverified pending direct Scryfall documentation access.** Search-indexed
content for Scryfall says to use bulk workflows for large lookups/image
downloads and to cache fetched data for at least 24 hours. The FAQ and API
documentation themselves returned HTTP 403 to the research reader. Verify
image-hosting, cache, and request rules against the [API access
FAQ](https://scryfall.com/docs/faqs/i-m-having-trouble-accessing-the-scryfall-api-or-i-m-blocked-17)
and [API documentation](https://scryfall.com/docs/api) before implementation.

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

**Recommendation.** Do not add arbitrary player-uploaded art to this scope.
For a source-backed implementation, retain the selected printing ID rather than
a long-lived image URL, resolve the current image from the catalog, and use a
bounded cache plus an unavailable placeholder. A 24-hour minimum is a sensible
initial candidate only if it is confirmed by the source's current terms. The
observed Fan Content Policy sets conditions for free fan content; it does not
resolve how this product's accounts, saved decks, hosting, or future business
model fit those conditions. Record that interpretation as unresolved rather
than treating this report as permission or as a release gate.

### Refresh policy

**Unverified pending direct Scryfall documentation access.** Search-indexed
content reports daily bulk updates and less-frequent gameplay changes, but the
official page was inaccessible to the research reader. Confirm the source's
current cadence and file timestamps through the [Scryfall API
documentation](https://scryfall.com/docs/api).

**Recommendation.** Make refresh cadence configurable after that confirmation.
Retain the prior validated catalog if a download or parse fails, and atomically
activate a new catalog only after validation. Keep source download time and
bulk update timestamp/version with the catalog. Preserve saved printing IDs
across refreshes; if one disappears, retain the reference and render a
deterministic fallback with a visible "selection unavailable" state instead of
rewriting the deck.

## Open product and legal questions

1. Is the product strictly free fan content, or will it have paid access,
   subscriptions, account requirements, ads, or a commercial operator? How
   does that intended model fit the observed Fan Content Policy conditions?
2. Does "select art" mean choose a printing for the whole deck line, each
   physical copy, or a cosmetic art-only view that can differ from the selected
   printing's frame/language?
3. Which formats and products belong in the first Commander catalog: paper
   only, digital printings, Universes Beyond, funny/acorn, and foreign-language
   cards?
4. Is offline image availability required, and what do the current source image
   and caching terms permit for that delivery model?
5. What attribution, content-warning, takedown, and unavailable-image UX is
   required for the intended audience and release model?

## Source limitations

Scryfall's official documentation pages were reachable by URL but returned
HTTP 403 to the research reader on the verification date. Schema facts are
therefore limited to Scryfall's maintained
[`api-types`](https://github.com/scryfall/api-types) repository. Statements
that depend on inaccessible API/FAQ/bulk documentation are explicitly marked
unverified. Re-check those current documents before implementation and when the
product model changes.
