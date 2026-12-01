# Cua Driver desktop source reference

This directory retains original source from [trycua/cua](https://github.com/trycua/cua), commit `ae482616f98007fe9d895b9bdd8a47e580bce7a2`, Cua Driver workspace version `0.70.6`. Copyright (c) 2025–2026 Cua AI, Inc.; MIT license. Original files keep their SPDX and copyright headers. The complete source-file mapping is in `SOURCES.json`.

`source/` is reference source, not a bundled executable or a new Kada runtime. Kada's `src/ports/platform-desktop.ts` adapts the original transport-free input/output contracts into strict TypeScript argument and result boundaries. The original, separately installed `cua-driver mcp` executable remains responsible for native screenshots, Accessibility/AT-SPI access, coordinate scaling, capture IDs, element-token validation, input delivery, session ownership and cleanup.

Kada narrows the original surface to screenshot/window discovery and pointer/keyboard input. It injects one configured original session label, limits actions to the most recent observation, omits screenshot output paths, permission prompts, approval bypass, policy changes, shell/file/process/clipboard/browser-code tools, and preserves uncertain action effects instead of converting them to confirmed success. Permission status is read with `prompt:false`; macOS additionally uses `probe_direct_capture:false`. No original native handler is rewritten or installed.

The optional Cua perception/OmniParser extension is not included, imported or required. Its separate AGPL licensing does not apply to the retained MIT Driver sources. The full upstream repository contains other software; this directory makes no license claim for unretained components.

Source retrieval and authoring only: no build, test, static review, hash/integrity command, driver startup, OS-permission request, runtime/account/device/service access, installation, commit or push was performed for this batch.
