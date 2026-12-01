# Rakazo media source port

Original project: https://github.com/elie222/rakazo
Fixed commit: e64d73292179c16b29e4282b4ce6255e6e05d8be
License: Apache-2.0; original LICENSE and UPSTREAM-NOTICE retained in the parent Rakazo directory.

The original OpenAI media provider and necessary prompt/MIME/attachment/network contract source files are retained at their original relative paths here. src/ports/rakazo-media-provider.ts adapts their actual image execution and validation to Kada configuration and existing public DNS/HTTPS boundaries. Pi owns execution/recovery/approval/usage; this port adds no media DB, runtime, worker, session or delivery store. MEDIA-SOURCES.json records exact paths and adaptations without claiming newly verified source integrity.

No tests, compilation, checks, review, real accounts, image provider calls or services were run. Fal video source is retained as part of the original common media provider file but is not a supported exported provider in this increment.
