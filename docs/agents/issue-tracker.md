# Issue tracker: GitHub

Issues and specs live in GitHub Issues for smartalex32/MTG-Deck-Sim.
Use the Codex GitHub connector when available, otherwise the gh CLI.

## Operations

- Publish to the issue tracker: create a GitHub issue.
- Fetch a relevant ticket: read its title, body, labels, and comments.
- Create with gh: `gh issue create --title "..." --body-file <file>`.
- Read with gh: `gh issue view <number> --json number,title,body,labels,comments`.
- List with gh: `gh issue list --state open --json number,title,body,labels`;
  apply label filters as needed and fetch comments when relevant.
- Update labels: `gh issue edit <number> --add-label "..."` or
  `--remove-label "..."`.
- Comment: `gh issue comment <number> --body-file <file>`.
- Close: `gh issue close <number>`; add a resolution comment first.

Write multiline bodies to a temporary file and pass --body-file.
The gh CLI infers the repository from the clone's origin remote.

## Pull requests as a triage surface

**PRs as a request surface: no.**

GitHub shares issue and PR numbers. Resolve ambiguous references before
choosing issue or pull-request operations.

## Wayfinding

A map is one issue labelled wayfinder:map. Its child tickets use
wayfinder:research, wayfinder:prototype, wayfinder:grilling, or wayfinder:task.

Link children using native sub-issues. If unavailable, add a task list to
the map and put `Part of #<map>` at the top of each child body.

Represent blockers using native issue dependencies. If unavailable, put
`Blocked by: #<number>` at the top of the child body.

The frontier is the first open child in map order with no open blockers
and no assignee. Claim it by assigning the driving developer before
other writes. Resolve it with an answer comment, close it, and append a
brief result and link to the map's Decisions-so-far.
