# Commander deck import paths

**Verified:** 2026-10-18. This note concerns a first release of the Commander
deck-import flow; it makes no promise of a live integration with either source.

## Evidence and limits

| Source | What is supported evidence | Product consequence |
| --- | --- | --- |
| Moxfield | Its maintained public-project wiki describes importing from a file, URL, or pasted list and exporting Arena and MTGO formats; it also says decks may be private, public, or unlisted. The page was last modified in 2020, so its current UI/format menu is **not independently verified**. [Moxfield feature page](https://github.com/moxfield/moxfield-public/wiki/Features) | A user can export/copy a deck and paste/upload it. Do not treat an old UI description as an API contract. |
| Archidekt | Official Archidekt staff says there is no maintained API documentation and that callers can hit a rate limiter; another staff reply says unauthenticated access returns only public information. Archidekt's own UI/community material documents text export formatting and CSV export options. [API statement](https://archidekt.com/forum/thread/2832338), [private/public restriction](https://archidekt.com/forum/thread/21858972), [text-export discussion](https://archidekt.com/forum/thread/6024990/1) | Accept user-provided exports. Do not use an endpoint discovered from browser traffic for saved-deck enumeration or private decks. |
| Both services | Their terms reserve a personal/non-commercial, revocable site-use license and prohibit forms of automated access or copying; Archidekt also explicitly forbids automated requests/queries. [Moxfield terms](https://sorcery.moxfield.com/help/terms), [Archidekt terms](https://archidekt.com/terms) | No scraping, credential capture, or polling. Obtain written provider approval before a server-side URL/API integration. |

Archidekt has described a request limit of roughly 80 requests per 60 seconds,
but that is a staff forum estimate rather than a published API SLA and must not
be treated as a quota for this product. [Request-throttle post](https://archidekt.com/forum/thread/9724958)

## Recommended first release

Ship one local import pipeline with two user-facing entry points:

1. **Paste decklist**: accept a plain-text, one-card-per-line list. Give concise
   errors for an unparseable quantity, unknown name, ambiguous name, invalid
   count, or unsupported section; show the user a review screen rather than
   guessing.
2. **Upload text file**: apply the same parser to `.txt` (and only other formats
   that have a deliberately tested parser). Explain that Moxfield and Archidekt
   users should use their site's Export/Copy command and upload or paste the
   result. Preserve the raw upload only with the user's consent and appropriate
   retention policy.

Treat Moxfield/Archidekt *URLs* as instructions to export and paste, not as
import inputs in v1. This supports private decks without asking for credentials,
does not depend on public visibility, avoids undocumented routes, and has a
durable fallback if either site changes. A later URL integration requires
provider authorization and a contract for availability, permissions, rate
limits, fields, and deprecation notice.

For a successful import, normalize each row to an internal card identity and
quantity, retain source line/section as non-authoritative provenance, and make
the user resolve all collisions before saving. A bare name intentionally does
not select a printing or artwork. If an export supplies a set and collector
number, validate that tuple and use it only when it resolves uniquely; otherwise
fall back to the product's deterministic default printing/art. Do not infer an
art choice from card names, labels, categories, foil markers, or pricing text.

## Commander-specific handling

The source may label a deck Commander or expose commander cards in a dedicated
section, but the evidence above does not establish a stable cross-provider export
schema. Therefore treat format, commander(s), companion, background, and
partner as imported *hints*:

- Recognize explicit, tested section headers where available; otherwise ask the
  user to choose commander(s) during review.
- Validate Commander deck size, singleton/color-identity rules, and card
  identity after the user confirms metadata. Do not silently move cards between
  main deck, sideboard, maybeboard, or commander slots.
- Surface a specific error when a claimed commander cannot be found, has an
  ambiguous name, or conflicts with the final list.

## Account and art policy

The requested product split is feasible without provider account integration:

- A **signed-in** product user saves the normalized deck, confirmed Commander
  metadata, and their explicitly chosen internal printing/art selections. Those
  selections are product data, not a synchronization claim with Moxfield or
  Archidekt.
- A **guest** follows `invite -> paste/upload -> review -> play`; resolve every
  card to the deterministic default art and do not expose art-changing controls.
  The invite must only grant access to the session it names; it must not reveal a
  host's saved deck library or art choices unless separately designed to do so.

## Known versus unverified

**Known:** both sites expose deck-export functionality in their product surfaces;
Archidekt does not publish a supported API contract; private Archidekt deck lists
need authentication; both sites' terms make automated harvesting an unsuitable
foundation. Moxfield's official public wiki explicitly lists file/URL/paste
import and Arena/MTGO export, but its age makes the current details unverified.

**Unverified and out of scope:** a current Moxfield API, either provider's stable
machine-readable export schema, bulk/account export, URL-import permission,
exact private/unlisted behavior for Moxfield, and reliable preservation of
printing/art, categories, Commander roles, or deck metadata in every export
variant. No feature should claim these until tested against a documented provider
agreement and representative fixtures.

## Open product decisions

1. Which textual grammars receive explicit fixtures first (recommend one simple
   count-plus-name grammar plus tested Moxfield/Archidekt copy exports)?
2. What deterministic default-art/printing rule applies when the source lacks an
   exact printing, and how is that rule versioned for saved/replayed decks?
3. Are uploaded raw lists retained, and if so for how long and under what
   privacy/access model?
4. Does the invite create an ephemeral guest session only, or can a guest later
   create an account and claim the imported deck?
