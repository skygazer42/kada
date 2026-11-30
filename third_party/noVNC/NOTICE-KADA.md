# noVNC in Kada

Kada carries the unmodified noVNC 1.7.0 `core/` and `vendor/` source modules from the upstream `v1.7.0` release. The browser loads these original ES modules directly; no package installation or generated bundle is included in this port.

The core remains under MPL-2.0 with its original copyright headers, AUTHORS, LICENSE.txt and `docs/LICENSE.MPL-2.0`. Vendor and incorporated components retain their own notices and licenses, including `vendor/pako/LICENSE` and the notices in individual crypto files. They are separate from Kada's application license.

Source: https://github.com/novnc/noVNC/tree/v1.7.0

Kada's viewer/control/proxy adaptation references OpenMausBot `3aec210054cdbafec0701100796335f0de1a5b8e` (Apache-2.0). Its RFB filter traces to NousResearch/hermes-agent's MIT implementation; the retained original notice and license are under `third_party/OpenMausBot/computer-source/third_party/hermes-agent/LICENSE`.

No test, compilation, dependency installation or source integrity verification has been run for this port.
