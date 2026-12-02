# Third-party notices

## Pinned roblox-brain skills

This bundle redistributes the unmodified `skills/` tree from [TabooHarmony/roblox-brain](https://github.com/TabooHarmony/roblox-brain) at commit `df19f2545ec5eae64022cf22754b0ee29d6b6aa9` (23 skills, release v3.0.1). The pin is recorded in `vendor/roblox-brain/provenance.json`. Runtime sessions do not update this snapshot.

MIT License, Copyright (c) 2026 TabooHarmony. The full upstream permission and warranty notice is preserved in `vendor/roblox-brain/LICENSE` alongside the redistributed files.

## Selene Roblox standard seed

`vendor/selene/roblox.yml` is an unmodified generated Roblox standard produced by Selene 0.32.0 on 2026-11-14. It is bundled to make first-run linting independent of the machine's AppData cache. SHA-256: `b81935ed7b28b1c4c830de9c688f858b6a5728b21218f197cdffe336f7dcec90`.

Selene is licensed under MPL-2.0; the full notice is retained in `vendor/selene/LICENSE.md`. Selene source and generation procedure are available at https://github.com/Kampfkarren/selene/tree/0.32.0. Engine API identifiers originate from Roblox's public API metadata; this generated data is not an official Roblox endorsement.

## Downloaded tools and bridge

Shared tool setup downloads unmodified official release assets pinned by URL and SHA-256 in `toolchain/lock.json`, rather than redistributing tool executables inside this bundle. Sources and licenses: Lune (MPL-2.0), https://github.com/lune-org/lune/tree/v0.11.2; StyLua (MPL-2.0), https://github.com/JohnnyMorganz/StyLua/tree/v2.6.0; Selene (MPL-2.0), https://github.com/Kampfkarren/selene/tree/0.33.0; Luau (MIT), https://github.com/luau-lang/luau/tree/0.748; luau-lsp (MIT), https://github.com/JohnnyMorganz/luau-lsp/tree/1.70.1. Their upstream sources retain the authoritative notices and source availability.

The pinned npm dependency `@chrrxs/robloxstudio-mcp` 3.6.0 is MIT-licensed and is installed with its dependency notices by DSH's package manager: https://github.com/chrrxs/robloxstudio-mcp. This bundle does not copy provider credentials or account sessions.

## Original artwork

The bundle's icon is original geometric artwork created for this bundle, distributed under its MIT license. It is not an official Roblox logo or an assertion of endorsement.
