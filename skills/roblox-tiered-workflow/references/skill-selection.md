# Current upstream and domain guidance

## Use the bundled pin

The installed bundle includes all 23 roblox-brain skills from release v3.0.0 at commit `22ea420a017d5f9543678b4c59659c110330f586`. Its `vendor/roblox-brain/provenance.json` records the source and license. The filesystem skill provider reads those installed roots directly; loading skills makes no home-directory checkout and requires no network.

Record that SHA in assignments and verification evidence. Captain and workers load the same installed snapshot. Treat it as pinned guidance, not a claim to be the latest upstream. Changes to the pin belong in a separately tested bundle update; ordinary game work does not run setup, update-brain.mjs, Git fetch, or package installation for skills.

## Select before work

All 23 roblox-brain skills are available across core, gameplay, design and tools. Each skill is one `SKILL.md`; there is no `references/full.md` to read. Select from the actual scope and load the relevant skills through the skill tool before implementation, debugging or independent review. Availability is not loading, and loading every skill is not the workflow.

v3 renamed or merged several v2 skills. Use only the new names: `roblox-luau` (was luau-core, luau-patterns, luau-types), `roblox-ui` (was gui, gui-components), `roblox-data` (was server-data), `roblox-growth` (was growth-design, liveops), `roblox-building` (was lighting), `roblox-text` (was text-chat, localization), `roblox-debugging` (was testing). `roblox-game-design`, `roblox-player-psychology` and `roblox-collaboration-mode` were removed; their platform-policy rules are in `roblox-monetization`, shared-Studio etiquette is in `roblox-studio-mcp`, and the yes-before-irreversible-actions gate is in `roblox-publish-checklist`.

| Scope | Starting skills |
|---|---|
| Luau source changes | roblox-luau |
| Module boundaries, service contracts, lifecycle, teleports, reserved servers | roblox-architecture, roblox-luau |
| Client/server communication, replication, remotes, multiplayer | roblox-networking, roblox-security |
| Persistence, player profiles, transactions, MemoryStore, MessagingService | roblox-data, roblox-security |
| GUI, phone layout, screens, lifecycle cleanup | roblox-ui; roblox-input for touch/controller/input |
| Runtime cost, leaks, profiling, large scenes | roblox-performance plus affected domain skills |
| Script Sync, local tooling | roblox-tooling |
| Either Studio MCP, playtests, live inspection | roblox-studio-mcp, roblox-tooling |
| Live-only bugs, logs, tests, TestService/Jest | roblox-debugging |
| Publish, save, subplaces, irreversible or production actions | roblox-publish-checklist |
| Other gameplay/design/cloud scope | Matching catalog skill: animation-vfx, audio, building (includes lighting), camera, npc-ai, physics, text (chat, filtering, localization), analytics, growth, monetization, cloud |

Use live skill descriptions to extend this starting map when domains overlap. Derive actionable design constraints and checks, not just a list of skill names.

## Assignments and review

Captain includes `Brain revision: <SHA>` and `Required skills: <names>` with each implementation/review task. Worker loads the authoritative instructions before work and reports loaded names, applied checks, evidence and unresolved findings. Reviewer evaluates the actual changed behavior against that guidance; a reported skill list alone is not correctness evidence.

### Enforcement

The Roblox preset enforces this contract with deny-only tool guards; each denial names the fix.

- **Lead grounding.** `subagent`, `edit`, `write` and `apply_patch` are refused until the lead has loaded `roblox-tiered-workflow` and at least one roblox-brain domain skill in this session. Reading, searching, answering and ordinary messages are never gated.
- **Assignment.** Every `subagent` prompt, including one a worker sends to its own helper, needs these lines (Markdown bullets and emphasis are fine):

  ```
  Brain revision: <pinned SHA or a 7+ character prefix>
  Required skills: <exact names, comma/and/bracket list or "- name" bullets>
  Report: loaded skills, applied checks, evidence and unresolved findings.
  ```

  The sender must have loaded every skill it requires. `Required skills: none — <reason>` is allowed for read-only work and is logged; that worker cannot edit files.
- **Contract changes.** A `send_message` that contains `Required skills:` is a contract change and is held to the same rules. The worker adds those skills to its requirements, and a read-only worker can be promoted this way. Only the worker's own parent can change its contract; a message up to one's parent is a report and is not checked.
- **Worker.** A worker cannot edit files until every skill its active contract requires is loaded in its own session.
- **Pinned or identical copies.** A skill counts when the `skill` result shows it was served from this bundle's pinned directory, or from a project or user copy with the same name whose files match the pinned skill (line endings and dotfiles such as `.setup-managed.json` are ignored). A copy that differs, for example another roblox-brain version, does not count unless the user set `"acceptProjectCopies": "any"`; then it counts and the audit marks it `matchesPin: false`. When the runtime reports a differing copy, report the mismatch to the user and ask. Never move, rename, delete or edit skill folders such as `.claude/skills` or `.agents/skills`: other harnesses use them. Never change Roblox settings yourself.
- **Old names.** roblox-brain v2 names resolve to their v3 skill in contracts and loads: `roblox-gui` and `roblox-gui-components` → `roblox-ui`; `roblox-luau-core`, `-patterns`, `-types` → `roblox-luau`; `roblox-server-data` → `roblox-data`; `roblox-lighting` → `roblox-building`; `roblox-growth-design`, `roblox-liveops` → `roblox-growth`; `roblox-localization`, `roblox-text-chat` → `roblox-text`; `roblox-testing` → `roblox-debugging`. The removed `roblox-collaboration-mode`, `roblox-game-design` and `roblox-player-psychology` are ignored. Write new contracts with the v3 names.
- **Acceptance.** `roblox_skill_audit` reads every descendant worker's log, including finished ones, and lists required, loaded, shadowed and missing skills, plus `copies`: every skill served from a project or user copy, with `servedFrom`, `matchesPin` and the copy's recorded brain `commit` when it has one. `update_goal` with `complete` is refused while any worker has no valid pinned contract, is missing a required skill, or has evidence that cannot be read (including an unreadable catalog entry or a final log that failed to load). After a restart, call `roblox_skill_audit` first.

Evidence comes only from session logs, never from what a worker says it loaded.

If skill discovery fails, repair access or supply the full authoritative text and needed references from the recorded revision, noting that delivery. For older unguided code, load the relevant skills and perform a new review rather than claiming retroactive compliance.
