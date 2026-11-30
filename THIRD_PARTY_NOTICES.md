# Third-party notices

Kada's LICENSE applies to Kada-owned code and repository-owned character artwork. It does not relicense third-party packages, remote inputs, models or services. Dependencies are installed from the pinned npm lockfile; node_modules is not distributed in the source release.

| Direct runtime dependency | Pinned version | Declared license |
| --- | --- | --- |
| @earendil-works/chord | 1.4.0 | MIT |
| @earendil-works/pi-ai | 1.4.0 | MIT |
| @earendil-works/pi-coding-agent | 1.4.0 | MIT |
| @earendil-works/pi-durable | 1.4.0 | MIT |
| @modelcontextprotocol/sdk | 1.32.2 | MIT |
| @larksuiteoapi/node-sdk | 1.77.0 | MIT |
| dingtalk-stream | 2.1.6-beta.1 | MIT |
| @wecom/aibot-node-sdk | 1.0.7 | MIT |
| yaml | 2.9.0 | ISC |
| zod | 4.6.7 | MIT |
| croner | 11.0.1 | MIT |
| jsonc-parser | 3.3.1 | MIT |
| proper-lockfile | 4.1.2 | MIT |
| smol-toml | 1.9.1 | BSD-3-Clause |
| web-push | 3.6.7 | MPL-2.0 |

The lockfile records declared licenses for transitive packages. Keep their copyright and license files when redistributing installed dependencies; this table is not a replacement for those files. Development-only Python requirements are listed separately in scripts/cases/requirements.txt.

## Acknowledgments and external inputs

- Saved-login origin/loopback guards are extracted from OpenMausBot at `3aec210054cdbafec0701100796335f0de1a5b8e` (Apache-2.0), with original login/host references retained under `LOGIN-SOURCES.json`. Browser form filling uses the existing optional agent-browser 0.38.1 CLI; its protocol is checked against `aff6125c023b810ea3f2e5deec5379e9a4270bdc` (Apache-2.0). License, original auth storage reference and private adapter boundaries are retained in `third_party/agent-browser`. No driver binary is redistributed or installed by this source port.

- Organization membership/owner/invitation policy is adapted from Rakazo at `e64d73292179c16b29e4282b4ce6255e6e05d8be`; most-specific permission decisions are ported from Suparagent at `f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc`. Both are Apache-2.0. Exact reviewed source files, licensing and Kada adaptation details are retained in their respective `third_party` directories under `ORGANIZATION-SOURCES.json`. Their database/auth/Agent runtimes are not installed.

- Domestic channel parsers and platform protocols are adapted from [HKUDS/nanobot](https://github.com/HKUDS/nanobot) at `7379c99f71413bdf13bc6644d5a478fda6be990b` (MIT). Exact original runtime sources, LICENSE, NOTICE and a Git-blob/SHA-256 manifest are retained in `third_party/nanobot`. Kada uses its existing paired-channel relay and Pi runtime; the original Python Agent and MessageBus are not run.
- Portable template folder/package validation and the local catalogue are ported from [milind-soni/OpenMausBot](https://github.com/milind-soni/OpenMausBot) at `3aec210054cdbafec0701100796335f0de1a5b8e` (Apache-2.0). Exact original public source files and the extraction/import-path changes are recorded in `third_party/OpenMausBot/SHARE-SOURCES.json`; existing LICENSE and NOTICE apply. No `enterprise/` implementation is included.

- Pi provides the actual model/tool/session/runtime mechanisms. Kada is not endorsed by Pi's maintainers.
- DeepSeek APIs and optional Agent Reach are external network/service integrations with their own terms, credentials and potential fees.
- Experiment preparation scripts can download public NASA/NOAA/Our World in Data inputs and pinned open-source projects. Those inputs retain their upstream licenses and attribution; private download directories and original sessions are excluded from this source release.
- The handover example describes a Click source snapshot; Click is a separate Pallets project. Its source snapshot is not bundled in this repository. Supply the pinned source separately and retain its license when preparing a handover.
- The default Kada C6 concept was developed with AI-assisted image exploration; the shipped character is a native vector implementation maintained in desktop/PetApp.swift. Repository-owned illustrations and screenshots are covered by Kada's MIT license. No model weights or third-party character assets are included.
