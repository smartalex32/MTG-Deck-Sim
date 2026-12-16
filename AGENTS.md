# AGENTS.md

## Subagents

Custom subagent configurations are defined in:

`.codex/agents/`

Use those configured agents when delegating work. Select the agent whose role best matches the task.

### Delegation Rules

- Default to completing work directly.
- Create a subagent only when delegation provides a meaningful benefit.
- Good reasons to delegate include:
  - Work that can proceed independently in parallel.
  - A task that clearly matches a specialized configured agent.
  - Research, testing, review, or analysis that would otherwise interrupt the primary task.
  - A well-bounded task that can return a concise result to the primary agent.
- Do not create a subagent for trivial, sequential, or tightly coupled work.
- Prefer one appropriate subagent over several overlapping agents.
- Use no more than 3 concurrent subagents unless explicitly requested otherwise.
- Do not create subagents recursively unless clearly necessary.
- Give each subagent a narrow task, relevant context, and expected output.
- Pass a subagent only the context it needs to correctly implement, test, or design its assigned task.
- The primary agent remains responsible for integrating results and completing the task.

## Execution

Before delegating:

1. Determine whether delegation will materially improve speed, quality, or context efficiency.
2. Review the available configurations in `.codex/agents/`.
3. Select the smallest number of appropriate agents.
4. Continue primary work while independent subagent work runs when practical.

## Git Workflow

- Before starting a feature or milestone, create a dedicated branch named `codex/<feature-or-milestone>`.
- Complete the scoped work, including applicable tests and documentation updates, before opening a pull request.
- Push the active branch after each completed, validated increment; create a pull request when the feature or milestone is complete.
- Do not merge a pull request unless explicitly requested.
- Check whether the Codex GitHub connector can access the repository and use that connection when available.
- If no usable remote repository or pull-request host is configured, report that blocker after completing the local branch work and commit.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`smartalex32/MTG-Deck-Sim`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/`, with existing ADRs in `docs/decisions/`). See `docs/agents/domain.md`.
