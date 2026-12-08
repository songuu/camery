# `services/media-py` — Camery FFmpeg Media Service

Isolated Python 3.12+ media worker/HTTP service providing real FFmpeg/FFprobe execution for:

- **Media Probe (`POST /v1/probe`)**: Exact measured duration, codec, resolution, audio stream inspection, and container metadata tags via `ffprobe`.
- **Animatic Render (`POST /v1/render/animatic`)**: Concatenates ordered storyboard panels or clips at declared durations with optional audio bed and embedded AIGC metadata.
- **Comic-Drama Render (`POST /v1/render/comic`)**: Applies Ken Burns pan/zoom motion (`zoompan`), optional dialogue/caption overlay, and optional audio mix.
- **AIGC Metadata Stamp & Verify (`POST /v1/aigc/stamp`, `POST /v1/aigc/verify`)**: Non-destructively writes and verifies structured `CAMERY_AIGC_V1:` container metadata tags (never overwrites original media files).

## Security & Operational Invariants

- All input/output paths are confined under `CAMERY_MEDIA_ROOT` (rejects `..`, absolute escapes, symlink escapes, and null bytes).
- All `ffmpeg`/`ffprobe` invocations use argument arrays with `shell=False` and bounded timeouts.
- All `/v1/*` routes require `Authorization: Bearer <token>` verified in constant time against `CAMERY_MEDIA_AUTH_TOKEN`.
- If `ffmpeg`/`ffprobe` is not installed on the host, the service returns explicit `503 FFMPEG_UNAVAILABLE` rather than fabricating probe or render results.

## Local Verification

```bash
PYTHONPATH=services/media-py/src python -m unittest discover -s services/media-py/tests -v
```

## Docker Build & Test

```bash
docker build -t camery-media:phase0 services/media-py
docker run --rm camery-media:phase0 python -m unittest discover -s tests -v
```
