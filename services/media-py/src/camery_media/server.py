"""Authenticated HTTP server exposing Camery FFmpeg media operations."""

from __future__ import annotations

import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from typing import Any

from .aigc import stamp_aigc_metadata, verify_aigc_metadata
from .contracts import (
    AigcMetadataPayload,
    AnimaticRenderRequest,
    ComicRenderRequest,
    MediaError,
    SHA256_RE,
)
from .ffmpeg import FfmpegRunner, probe_media, render_animatic, render_comic_drama

MAX_BODY_BYTES = 262_144


def create_media_server(
    *,
    host: str,
    port: int,
    runner: FfmpegRunner,
    auth_token: str,
) -> ThreadingHTTPServer:
    """Create a ThreadingHTTPServer bound to the supplied FfmpegRunner and bearer token."""
    if not auth_token or len(auth_token) < 16:
        raise ValueError("CAMERY_MEDIA_AUTH_TOKEN must be at least 16 characters")

    class MediaRequestHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:  # noqa: A002
            return

        def _send_json(self, status: int, body: dict[str, Any]) -> None:
            encoded = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(encoded)

        def _require_auth(self) -> bool:
            header = self.headers.get("Authorization", "")
            prefix = "Bearer "
            if not header.startswith(prefix):
                self._send_json(401, {"code": "UNAUTHENTICATED", "message": "Bearer token required"})
                return False
            supplied = header[len(prefix) :]
            if not hmac.compare_digest(supplied, auth_token):
                self._send_json(401, {"code": "UNAUTHENTICATED", "message": "Invalid bearer token"})
                return False
            return True

        def _read_json(self) -> dict[str, Any]:
            raw_len = self.headers.get("Content-Length")
            try:
                length = int(raw_len) if raw_len is not None else 0
            except ValueError as exc:
                raise MediaError("INVALID_INPUT", "Invalid Content-Length header", 400) from exc
            if length <= 0 or length > MAX_BODY_BYTES:
                raise MediaError("INPUT_LIMIT", f"Request body must be 1..{MAX_BODY_BYTES} bytes", 413 if length > MAX_BODY_BYTES else 400)
            raw = self.rfile.read(length)
            try:
                parsed = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise MediaError("INVALID_INPUT", "Body must be valid UTF-8 JSON", 400) from exc
            if not isinstance(parsed, dict):
                raise MediaError("INVALID_INPUT", "JSON root must be an object", 400)
            return parsed

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/health":
                self._send_json(200, {"status": "ok", **runner.binaries_status()})
                return
            self._send_json(404, {"code": "NOT_FOUND", "message": "Route not found"})

        def do_POST(self) -> None:  # noqa: N802
            if not self._require_auth():
                return
            try:
                payload = self._read_json()
                if self.path == "/v1/probe":
                    path = payload.get("path")
                    if not isinstance(path, str):
                        raise MediaError("INVALID_INPUT", "path must be a string", 400)
                    result = probe_media(runner, path)
                    self._send_json(200, {"data": result.to_dict()})
                    return

                if self.path == "/v1/render/animatic":
                    req = AnimaticRenderRequest.from_dict(payload)
                    result = render_animatic(runner, req)
                    self._send_json(200, {"data": result})
                    return

                if self.path == "/v1/render/comic":
                    req = ComicRenderRequest.from_dict(payload)
                    result = render_comic_drama(runner, req)
                    self._send_json(200, {"data": result})
                    return

                if self.path == "/v1/aigc/stamp":
                    in_path = payload.get("inputPath")
                    out_path = payload.get("outputPath")
                    if not isinstance(in_path, str) or not isinstance(out_path, str):
                        raise MediaError("INVALID_INPUT", "inputPath and outputPath are required", 400)
                    aigc = AigcMetadataPayload.from_dict(payload.get("aigc") or {})
                    result = stamp_aigc_metadata(runner, in_path, out_path, aigc)
                    self._send_json(200, {"data": result})
                    return

                if self.path == "/v1/aigc/verify":
                    path = payload.get("path")
                    if not isinstance(path, str):
                        raise MediaError("INVALID_INPUT", "path must be a string", 400)
                    expected = payload.get("expectedSourceDigest")
                    if expected is not None and (not isinstance(expected, str) or not SHA256_RE.match(expected)):
                        raise MediaError("INVALID_INPUT", "expectedSourceDigest must be a 64-hex SHA-256", 400)
                    probed = probe_media(runner, path)
                    verified = verify_aigc_metadata(probed, expected_source_digest=expected)
                    self._send_json(200, {"data": verified.to_dict()})
                    return

                self._send_json(404, {"code": "NOT_FOUND", "message": "Route not found"})
            except MediaError as exc:
                self._send_json(exc.status, {"code": exc.code, "message": exc.message})
            except Exception:
                self._send_json(500, {"code": "INTERNAL_ERROR", "message": "Unexpected media service failure"})

    return ThreadingHTTPServer((host, port), MediaRequestHandler)


def main() -> None:
    host = os.environ.get("CAMERY_MEDIA_HOST", "127.0.0.1")
    port = int(os.environ.get("CAMERY_MEDIA_PORT", "8090"))
    media_root = Path(os.environ.get("CAMERY_MEDIA_ROOT", "./data/media")).resolve()
    media_root.mkdir(parents=True, exist_ok=True)
    auth_token = os.environ.get("CAMERY_MEDIA_AUTH_TOKEN", "")
    runner = FfmpegRunner(media_root=media_root)
    server = create_media_server(host=host, port=port, runner=runner, auth_token=auth_token)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
