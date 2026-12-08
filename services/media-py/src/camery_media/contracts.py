"""Strict bounded contracts and path confinement for Camery media jobs."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
import re
from typing import Any

SHA256_RE = re.compile(r"^[a-f0-9]{64}$")
SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")
MAX_CLIPS = 500
MAX_DURATION_SECONDS = 3600.0
MIN_DURATION_SECONDS = 0.04


class MediaError(Exception):
    """Typed operational error with explicit HTTP status mapping."""

    def __init__(self, code: str, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def resolve_confined_path(media_root: Path, relative_path: str, *, must_exist: bool = False) -> Path:
    """Resolve a caller-supplied relative path strictly inside media_root."""
    if not isinstance(relative_path, str) or not relative_path.strip() or "\x00" in relative_path:
        raise MediaError("INVALID_PATH", "Path must be a non-empty relative string without null bytes", 400)
    if len(relative_path) > 512:
        raise MediaError("INVALID_PATH", "Path exceeds 512 characters", 400)
    raw = Path(relative_path)
    if raw.is_absolute() or raw.drive:
        raise MediaError("INVALID_PATH", "Absolute paths are forbidden", 400)
    if ".." in raw.parts:
        raise MediaError("INVALID_PATH", "Parent directory traversal is forbidden", 400)

    root = media_root.resolve()
    candidate = (root / raw).resolve()
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise MediaError("INVALID_PATH", "Resolved path escapes media root", 400) from exc

    if must_exist and not candidate.is_file():
        raise MediaError("NOT_FOUND", f"Media file not found: {relative_path}", 404)
    return candidate


def _require_str(value: Any, name: str, max_len: int = 256) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > max_len or "\x00" in value:
        raise MediaError("INVALID_INPUT", f"Invalid {name}", 400)
    return value


def _require_positive_float(value: Any, name: str, min_v: float = MIN_DURATION_SECONDS, max_v: float = MAX_DURATION_SECONDS) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise MediaError("INVALID_INPUT", f"{name} must be a number", 400)
    number = float(value)
    if number < min_v or number > max_v:
        raise MediaError("INVALID_INPUT", f"{name} out of bounds [{min_v}, {max_v}]", 400)
    return number


def _require_int_range(value: Any, name: str, min_v: int, max_v: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < min_v or value > max_v:
        raise MediaError("INVALID_INPUT", f"{name} must be an integer in [{min_v}, {max_v}]", 400)
    return value


@dataclass(frozen=True)
class AigcMetadataPayload:
    label: str
    producer: str
    content_id: str
    source_digest: str
    recorded_at: str
    declaration_only: bool = True

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "AigcMetadataPayload":
        if not isinstance(data, dict):
            raise MediaError("INVALID_INPUT", "aigc metadata must be an object", 400)
        label = _require_str(data.get("label"), "aigc.label", 128)
        producer = _require_str(data.get("producer"), "aigc.producer", 128)
        content_id = _require_str(data.get("contentId"), "aigc.contentId", 128)
        if not SAFE_ID_RE.match(content_id):
            raise MediaError("INVALID_INPUT", "aigc.contentId has invalid characters", 400)
        source_digest = _require_str(data.get("sourceDigest"), "aigc.sourceDigest", 64)
        if not SHA256_RE.match(source_digest):
            raise MediaError("INVALID_INPUT", "aigc.sourceDigest must be a 64-hex SHA-256", 400)
        recorded_at = _require_str(data.get("recordedAt"), "aigc.recordedAt", 64)
        declaration_only = bool(data.get("declarationOnly", True))
        return cls(
            label=label,
            producer=producer,
            content_id=content_id,
            source_digest=source_digest,
            recorded_at=recorded_at,
            declaration_only=declaration_only,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "producer": self.producer,
            "contentId": self.content_id,
            "sourceDigest": self.source_digest,
            "recordedAt": self.recorded_at,
            "declarationOnly": self.declaration_only,
        }


@dataclass(frozen=True)
class ProbeResult:
    path: str
    format_name: str
    duration_seconds: float | None
    size_bytes: int
    bit_rate: int | None
    video_codec: str | None
    audio_codec: str | None
    width: int | None
    height: int | None
    fps: float | None
    has_audio: bool
    tags: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "path": self.path,
            "formatName": self.format_name,
            "durationSeconds": self.duration_seconds,
            "sizeBytes": self.size_bytes,
            "bitRate": self.bit_rate,
            "videoCodec": self.video_codec,
            "audioCodec": self.audio_codec,
            "width": self.width,
            "height": self.height,
            "fps": self.fps,
            "hasAudio": self.has_audio,
            "tags": dict(self.tags),
        }


@dataclass(frozen=True)
class AnimaticClipSpec:
    path: str
    duration_seconds: float
    kind: str = "image"

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "AnimaticClipSpec":
        if not isinstance(data, dict):
            raise MediaError("INVALID_INPUT", "clip must be an object", 400)
        kind = data.get("kind", "image")
        if kind not in ("image", "video"):
            raise MediaError("INVALID_INPUT", "clip.kind must be 'image' or 'video'", 400)
        return cls(
            path=_require_str(data.get("path"), "clip.path", 512),
            duration_seconds=_require_positive_float(data.get("durationSeconds"), "clip.durationSeconds"),
            kind=kind,
        )


@dataclass(frozen=True)
class AnimaticRenderRequest:
    clips: tuple[AnimaticClipSpec, ...]
    output_path: str
    width: int = 1280
    height: int = 720
    fps: int = 24
    audio_path: str | None = None
    aigc: AigcMetadataPayload | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "AnimaticRenderRequest":
        if not isinstance(data, dict):
            raise MediaError("INVALID_INPUT", "request body must be an object", 400)
        raw_clips = data.get("clips")
        if not isinstance(raw_clips, list) or not (1 <= len(raw_clips) <= MAX_CLIPS):
            raise MediaError("INVALID_INPUT", f"clips must contain 1..{MAX_CLIPS} entries", 400)
        clips = tuple(AnimaticClipSpec.from_dict(item) for item in raw_clips)
        total = sum(c.duration_seconds for c in clips)
        if total > MAX_DURATION_SECONDS:
            raise MediaError("INVALID_INPUT", "total animatic duration exceeds limit", 400)
        audio_raw = data.get("audioPath")
        audio_path = _require_str(audio_raw, "audioPath", 512) if audio_raw is not None else None
        aigc_raw = data.get("aigc")
        aigc = AigcMetadataPayload.from_dict(aigc_raw) if aigc_raw is not None else None
        return cls(
            clips=clips,
            output_path=_require_str(data.get("outputPath"), "outputPath", 512),
            width=_require_int_range(data.get("width", 1280), "width", 128, 3840),
            height=_require_int_range(data.get("height", 720), "height", 128, 2160),
            fps=_require_int_range(data.get("fps", 24), "fps", 1, 60),
            audio_path=audio_path,
            aigc=aigc,
        )


@dataclass(frozen=True)
class ComicPanelSpec:
    image_path: str
    duration_seconds: float
    motion: str = "zoom_in"
    caption: str | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ComicPanelSpec":
        if not isinstance(data, dict):
            raise MediaError("INVALID_INPUT", "panel must be an object", 400)
        motion = data.get("motion", "zoom_in")
        if motion not in ("static", "zoom_in", "zoom_out", "pan_left", "pan_right"):
            raise MediaError("INVALID_INPUT", "panel.motion invalid", 400)
        caption_raw = data.get("caption")
        caption = _require_str(caption_raw, "panel.caption", 500) if caption_raw is not None else None
        return cls(
            image_path=_require_str(data.get("imagePath"), "panel.imagePath", 512),
            duration_seconds=_require_positive_float(data.get("durationSeconds"), "panel.durationSeconds"),
            motion=motion,
            caption=caption,
        )


@dataclass(frozen=True)
class ComicRenderRequest:
    panels: tuple[ComicPanelSpec, ...]
    output_path: str
    width: int = 1080
    height: int = 1920
    fps: int = 24
    audio_path: str | None = None
    subtitle_path: str | None = None
    aigc: AigcMetadataPayload | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ComicRenderRequest":
        if not isinstance(data, dict):
            raise MediaError("INVALID_INPUT", "request body must be an object", 400)
        raw_panels = data.get("panels")
        if not isinstance(raw_panels, list) or not (1 <= len(raw_panels) <= MAX_CLIPS):
            raise MediaError("INVALID_INPUT", f"panels must contain 1..{MAX_CLIPS} entries", 400)
        panels = tuple(ComicPanelSpec.from_dict(item) for item in raw_panels)
        audio_raw = data.get("audioPath")
        audio_path = _require_str(audio_raw, "audioPath", 512) if audio_raw is not None else None
        sub_raw = data.get("subtitlePath")
        subtitle_path = _require_str(sub_raw, "subtitlePath", 512) if sub_raw is not None else None
        aigc_raw = data.get("aigc")
        aigc = AigcMetadataPayload.from_dict(aigc_raw) if aigc_raw is not None else None
        return cls(
            panels=panels,
            output_path=_require_str(data.get("outputPath"), "outputPath", 512),
            width=_require_int_range(data.get("width", 1080), "width", 128, 3840),
            height=_require_int_range(data.get("height", 1920), "height", 128, 2160),
            fps=_require_int_range(data.get("fps", 24), "fps", 1, 60),
            audio_path=audio_path,
            subtitle_path=subtitle_path,
            aigc=aigc,
        )


@dataclass(frozen=True)
class AigcVerificationResult:
    valid: bool
    present: bool
    reason: str
    payload: AigcMetadataPayload | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "present": self.present,
            "reason": self.reason,
            "payload": self.payload.to_dict() if self.payload else None,
        }
