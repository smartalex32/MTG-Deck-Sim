# Forge Licensing Note — Phase 0

Status: technical risk note, not legal advice. Obtain counsel before distributing a product that bundles, modifies, or otherwise conveys Forge.

## Observed License

The checked Phase 0 Forge source tree at `forge-2.0.14` includes the GNU General Public License, version 3, in its root `LICENSE` file. The pinned runtime is treated as GPL-3.0-covered for this project unless a dependency-level review proves a more specific exception.

## Operational Boundary

This repository starts Forge as a separately installed Java process and communicates only through command-line arguments and captured files. It does not import Forge classes, link Forge into Node code, or ship a modified Forge build in Phase 0. This separation is an engineering boundary, not a legal conclusion about whether a particular deployment is a combined work.

## Decision Rules for Phase 1

- Private/internal use of a modified GPL program does not itself require public release. The GPL's network-interaction language does not, by itself, require source release merely because users interact with a hosted service.
- If we convey Forge or a modified Forge build to customers/users (for example, in a Docker image, desktop package, or downloadable appliance), preserve license and copyright notices and provide the required corresponding source and build/install information under GPL-3.0.
- Any Forge instrumentation patch (such as a JSONL event hook) must be kept as a clearly documented, reproducible patch against a pinned Forge commit. If it is conveyed, it must be made available under GPL-3.0 with the accompanying source obligations.
- Do not claim that the future web application can be proprietary, GPL-exempt, or legally separate based only on process isolation. Have counsel review the packaging, deployment, code boundaries, dependencies, and commercial model before a public release.

## Phase 0 Outcome

Proceed with Forge only as a replaceable external engine. Prefer the current unmodified process integration for Phase 1 exploration. Treat a Forge fork/patch or any redistributed runtime as a release-management and legal-review milestone, not an incidental implementation detail.

## References

- [Forge repository license](https://github.com/Card-Forge/forge/blob/master/LICENSE)
- [GNU GPL v3, especially sections 4–6](https://www.gnu.org/licenses/gpl-3.0.en.html)
- [GNU GPL FAQ: private modifications and network use](https://www.gnu.org/licenses/gpl-faq.en.html#GPLRequireSourcePostedPublic)
