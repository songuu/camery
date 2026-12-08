"""AIGC implicit metadata stamping and verification for rendered media files."""

from __future__ import annotations

import json

from .contracts import (
    AigcMetadataPayload,
    AigcVerificationResult,
    MediaError,
    ProbeResult,
    resolve_confined_path,
)
from .ffmpeg import AIGC_COMMENT_PREFIX, FfmpegRunner, encode_aigc_comment


def stamp_aigc_metadata(
    runner: FfmpegRunner,
    input_path: str,
    output_path: str,
    payload: AigcMetadataPayload,
) -> dict[str, object]:
    """Non-destructively remux media with embedded CAMERY_AIGC_V1 metadata."""
    src = resolve_confined_path(runner.media_root, input_path, must_exist=True)
    dst = resolve_confined_path(runner.media_root, output_path, must_exist=False)
    if src == dst:
        raise MediaError("INVALID_INPUT", "outputPath must differ from inputPath; original media is never overwritten", 400)
    dst.parent.mkdir(parents=True, exist_ok=True)
    comment = encode_aigc_comment(payload)
    args = [
        runner.ffmpeg_bin,
        "-y",
        "-v",
        "error",
        "-i",
        str(src),
        "-c",
        "copy",
        "-movflags",
        "use_metadata_tags",
        "-metadata",
        f"comment={comment}",
        str(dst),
    ]
    code, _stdout, stderr = runner.run(args)
    if code != 0:
        raise MediaError("STAMP_FAILED", f"ffmpeg metadata stamp failed: {stderr.strip()[:240]}", 502)
    return {
        "inputPath": input_path,
        "outputPath": output_path,
        "commentTag": comment,
        "exists": dst.is_file(),
    }


def verify_aigc_metadata(
    probe: ProbeResult,
    *,
    expected_source_digest: str | None = None,
) -> AigcVerificationResult:
    """Verify embedded CAMERY_AIGC_V1 container metadata from an ffprobe result."""
    comment = probe.tags.get("comment")
    if not comment or not comment.startswith(AIGC_COMMENT_PREFIX):
        return AigcVerificationResult(
            valid=False,
            present=False,
            reason="Missing CAMERY_AIGC_V1 metadata comment tag",
            payload=None,
        )
    raw_json = comment[len(AIGC_COMMENT_PREFIX) :]
    try:
        parsed_obj = json.loads(raw_json)
        payload = AigcMetadataPayload.from_dict(parsed_obj)
    except (json.JSONDecodeError, MediaError) as exc:
        return AigcVerificationResult(
            valid=False,
            present=True,
            reason=f"Malformed CAMERY_AIGC_V1 metadata payload: {exc}",
            payload=None,
        )
    if expected_source_digest is not None and payload.source_digest != expected_source_digest:
        return AigcVerificationResult(
            valid=False,
            present=True,
            reason="AIGC sourceDigest does not match expected sourceDigest",
            payload=payload,
        )
    return AigcVerificationResult(
        valid=True,
        present=True,
        reason="Verified CAMERY_AIGC_V1 metadata payload",
        payload=payload,
    )
