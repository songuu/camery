"""Safe FFmpeg/FFprobe subprocess execution for probe, animatic, and comic-drama rendering."""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import shutil
import subprocess
from typing import Callable, Sequence

from .contracts import (
    AigcMetadataPayload,
    AnimaticRenderRequest,
    ComicRenderRequest,
    MediaError,
    ProbeResult,
    resolve_confined_path,
)

AIGC_COMMENT_PREFIX = "CAMERY_AIGC_V1:"

CommandExecutor = Callable[[Sequence[str], float], tuple[int, str, str]]


def encode_aigc_comment(payload: AigcMetadataPayload) -> str:
    """Serialize AIGC metadata payload into a canonical container comment tag."""
    return AIGC_COMMENT_PREFIX + json.dumps(payload.to_dict(), sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def _default_executor(args: Sequence[str], timeout_seconds: float) -> tuple[int, str, str]:
    try:
        completed = subprocess.run(
            list(args),
            shell=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout_seconds,
            check=False,
        )
        return completed.returncode, completed.stdout, completed.stderr
    except FileNotFoundError as exc:
        raise MediaError("FFMPEG_UNAVAILABLE", f"Required binary not found: {args[0]}", 503) from exc
    except subprocess.TimeoutExpired as exc:
        raise MediaError("TIMEOUT", "Media processing command timed out", 504) from exc


@dataclass(frozen=True)
class FfmpegRunner:
    media_root: Path
    ffmpeg_bin: str = "ffmpeg"
    ffprobe_bin: str = "ffprobe"
    timeout_seconds: float = 120.0
    executor: CommandExecutor = _default_executor

    def binaries_status(self) -> dict[str, bool]:
        return {
            "ffmpegAvailable": shutil.which(self.ffmpeg_bin) is not None,
            "ffprobeAvailable": shutil.which(self.ffprobe_bin) is not None,
        }

    def run(self, args: Sequence[str]) -> tuple[int, str, str]:
        return self.executor(args, self.timeout_seconds)


def _parse_fps(rate_text: str | None) -> float | None:
    if not rate_text or rate_text == "0/0":
        return None
    if "/" in rate_text:
        num_s, den_s = rate_text.split("/", 1)
        try:
            num, den = float(num_s), float(den_s)
            return round(num / den, 4) if den > 0 else None
        except ValueError:
            return None
    try:
        return round(float(rate_text), 4)
    except ValueError:
        return None


def probe_media(runner: FfmpegRunner, relative_path: str) -> ProbeResult:
    """Inspect a confined media file using ffprobe without modifying it."""
    target = resolve_confined_path(runner.media_root, relative_path, must_exist=True)
    args = [
        runner.ffprobe_bin,
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(target),
    ]
    code, stdout, stderr = runner.run(args)
    if code != 0:
        raise MediaError("PROBE_FAILED", f"ffprobe failed: {stderr.strip()[:240]}", 422)
    try:
        data = json.loads(stdout)
    except json.JSONDecodeError as exc:
        raise MediaError("PROBE_FAILED", "ffprobe returned invalid JSON", 502) from exc

    fmt = data.get("format") or {}
    streams = data.get("streams") or []
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    duration_raw = fmt.get("duration") or (video_stream.get("duration") if video_stream else None)
    duration = float(duration_raw) if duration_raw is not None else None
    size_bytes = int(fmt.get("size") or target.stat().st_size)
    bit_rate = int(fmt["bit_rate"]) if fmt.get("bit_rate") is not None else None
    raw_tags = fmt.get("tags") or {}
    tags = {str(k).lower(): str(v) for k, v in raw_tags.items()}

    return ProbeResult(
        path=relative_path,
        format_name=str(fmt.get("format_name") or "unknown"),
        duration_seconds=duration,
        size_bytes=size_bytes,
        bit_rate=bit_rate,
        video_codec=str(video_stream["codec_name"]) if video_stream and video_stream.get("codec_name") else None,
        audio_codec=str(audio_stream["codec_name"]) if audio_stream and audio_stream.get("codec_name") else None,
        width=int(video_stream["width"]) if video_stream and video_stream.get("width") is not None else None,
        height=int(video_stream["height"]) if video_stream and video_stream.get("height") is not None else None,
        fps=_parse_fps(video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate")) if video_stream else None,
        has_audio=audio_stream is not None,
        tags=tags,
    )


def build_animatic_command(runner: FfmpegRunner, request: AnimaticRenderRequest) -> tuple[list[str], Path]:
    """Construct a safe FFmpeg argument vector for animatic rendering."""
    output_path = resolve_confined_path(runner.media_root, request.output_path, must_exist=False)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    args: list[str] = [runner.ffmpeg_bin, "-y", "-v", "error"]
    filter_parts: list[str] = []
    concat_inputs: list[str] = []

    for index, clip in enumerate(request.clips):
        clip_path = resolve_confined_path(runner.media_root, clip.path, must_exist=True)
        if clip.kind == "image":
            args.extend(["-loop", "1", "-t", f"{clip.duration_seconds:.3f}", "-i", str(clip_path)])
        else:
            args.extend(["-t", f"{clip.duration_seconds:.3f}", "-i", str(clip_path)])
        filter_parts.append(
            f"[{index}:v]scale={request.width}:{request.height}:force_original_aspect_ratio=decrease,"
            f"pad={request.width}:{request.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={request.fps},format=yuv420p[v{index}]"
        )
        concat_inputs.append(f"[v{index}]")

    audio_index: int | None = None
    if request.audio_path is not None:
        audio_file = resolve_confined_path(runner.media_root, request.audio_path, must_exist=True)
        audio_index = len(request.clips)
        args.extend(["-i", str(audio_file)])

    filter_parts.append(f"{''.join(concat_inputs)}concat=n={len(request.clips)}:v=1:a=0[vout]")
    args.extend(["-filter_complex", ";".join(filter_parts), "-map", "[vout]"])

    if audio_index is not None:
        args.extend(["-map", f"{audio_index}:a:0", "-c:a", "aac", "-shortest"])
    else:
        args.extend(["-an"])

    args.extend(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart+use_metadata_tags"])
    if request.aigc is not None:
        args.extend(["-metadata", f"comment={encode_aigc_comment(request.aigc)}"])
    args.append(str(output_path))
    return args, output_path


def render_animatic(runner: FfmpegRunner, request: AnimaticRenderRequest) -> dict[str, object]:
    """Execute animatic rendering and return measured metadata if output is written."""
    args, output_path = build_animatic_command(runner, request)
    code, _stdout, stderr = runner.run(args)
    if code != 0:
        raise MediaError("RENDER_FAILED", f"ffmpeg animatic failed: {stderr.strip()[:240]}", 502)
    return {
        "outputPath": request.output_path,
        "exists": output_path.is_file(),
        "clipCount": len(request.clips),
        "plannedDurationSeconds": round(sum(c.duration_seconds for c in request.clips), 3),
        "aigcStamped": request.aigc is not None,
    }


def _zoompan_expr(motion: str, frames: int, width: int, height: int, fps: int) -> str:
    if motion == "zoom_in":
        z_expr = f"min(zoom+0.0015,1.15)"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    elif motion == "zoom_out":
        z_expr = f"if(eq(on,1),1.15,max(zoom-0.0015,1.0))"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    elif motion == "pan_left":
        z_expr = "1.1"
        x_expr = f"(iw-iw/zoom)*(1-on/{max(frames, 1)})"
        y_expr = "ih/2-(ih/zoom/2)"
    elif motion == "pan_right":
        z_expr = "1.1"
        x_expr = f"(iw-iw/zoom)*(on/{max(frames, 1)})"
        y_expr = "ih/2-(ih/zoom/2)"
    else:
        z_expr = "1.0"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    return f"zoompan=z='{z_expr}':x='{x_expr}':y='{y_expr}':d={frames}:s={width}x{height}:fps={fps}"


def build_comic_command(runner: FfmpegRunner, request: ComicRenderRequest) -> tuple[list[str], Path]:
    """Construct a safe FFmpeg argument vector for comic-drama Ken Burns rendering."""
    output_path = resolve_confined_path(runner.media_root, request.output_path, must_exist=False)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    args: list[str] = [runner.ffmpeg_bin, "-y", "-v", "error"]
    filter_parts: list[str] = []
    concat_inputs: list[str] = []

    for index, panel in enumerate(request.panels):
        panel_path = resolve_confined_path(runner.media_root, panel.image_path, must_exist=True)
        frames = max(1, int(round(panel.duration_seconds * request.fps)))
        args.extend(["-i", str(panel_path)])
        zp = _zoompan_expr(panel.motion, frames, request.width, request.height, request.fps)
        filter_parts.append(
            f"[{index}:v]scale={request.width}:{request.height}:force_original_aspect_ratio=increase,"
            f"crop={request.width}:{request.height},{zp},setsar=1,format=yuv420p[p{index}]"
        )
        concat_inputs.append(f"[p{index}]")

    audio_index: int | None = None
    if request.audio_path is not None:
        audio_file = resolve_confined_path(runner.media_root, request.audio_path, must_exist=True)
        audio_index = len(request.panels)
        args.extend(["-i", str(audio_file)])

    final_label = "[vout]"
    if request.subtitle_path is not None:
        sub_file = resolve_confined_path(runner.media_root, request.subtitle_path, must_exist=True)
        escaped_sub = str(sub_file).replace("\\", "/").replace(":", "\\:")
        filter_parts.append(f"{''.join(concat_inputs)}concat=n={len(request.panels)}:v=1:a=0[vconcat]")
        filter_parts.append(f"[vconcat]subtitles='{escaped_sub}'[vout]")
    else:
        filter_parts.append(f"{''.join(concat_inputs)}concat=n={len(request.panels)}:v=1:a=0{final_label}")

    args.extend(["-filter_complex", ";".join(filter_parts), "-map", final_label])

    if audio_index is not None:
        args.extend(["-map", f"{audio_index}:a:0", "-c:a", "aac", "-shortest"])
    else:
        args.extend(["-an"])

    args.extend(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart+use_metadata_tags"])
    if request.aigc is not None:
        args.extend(["-metadata", f"comment={encode_aigc_comment(request.aigc)}"])
    args.append(str(output_path))
    return args, output_path


def render_comic_drama(runner: FfmpegRunner, request: ComicRenderRequest) -> dict[str, object]:
    """Execute comic-drama Ken Burns rendering."""
    args, output_path = build_comic_command(runner, request)
    code, _stdout, stderr = runner.run(args)
    if code != 0:
        raise MediaError("RENDER_FAILED", f"ffmpeg comic render failed: {stderr.strip()[:240]}", 502)
    return {
        "outputPath": request.output_path,
        "exists": output_path.is_file(),
        "panelCount": len(request.panels),
        "plannedDurationSeconds": round(sum(p.duration_seconds for p in request.panels), 3),
        "aigcStamped": request.aigc is not None,
    }
