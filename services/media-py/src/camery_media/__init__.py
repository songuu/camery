"""Camery FFmpeg media probe, animatic/comic render, and AIGC metadata service."""

from .contracts import (
    AigcMetadataPayload,
    AigcVerificationResult,
    AnimaticClipSpec,
    AnimaticRenderRequest,
    ComicPanelSpec,
    ComicRenderRequest,
    MediaError,
    ProbeResult,
    resolve_confined_path,
)
from .ffmpeg import FfmpegRunner, probe_media, render_animatic, render_comic_drama
from .aigc import AIGC_COMMENT_PREFIX, stamp_aigc_metadata, verify_aigc_metadata

__all__ = [
    "AIGC_COMMENT_PREFIX",
    "AigcMetadataPayload",
    "AigcVerificationResult",
    "AnimaticClipSpec",
    "AnimaticRenderRequest",
    "ComicPanelSpec",
    "ComicRenderRequest",
    "FfmpegRunner",
    "MediaError",
    "ProbeResult",
    "probe_media",
    "render_animatic",
    "render_comic_drama",
    "resolve_confined_path",
    "stamp_aigc_metadata",
    "verify_aigc_metadata",
]
