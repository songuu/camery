"""Unit, HTTP API, and optional real-FFmpeg end-to-end tests for camery_media."""

from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

from camery_media.aigc import stamp_aigc_metadata, verify_aigc_metadata
from camery_media.contracts import (
    AigcMetadataPayload,
    AnimaticRenderRequest,
    ComicRenderRequest,
    MediaError,
    resolve_confined_path,
)
from camery_media.ffmpeg import (
    FfmpegRunner,
    build_animatic_command,
    build_comic_command,
    encode_aigc_comment,
    probe_media,
    render_animatic,
    render_comic_drama,
)
from camery_media.server import create_media_server


SAMPLE_DIGEST = "a" * 64


def sample_aigc(source_digest: str = SAMPLE_DIGEST) -> AigcMetadataPayload:
    return AigcMetadataPayload(
        label="AI_GENERATED",
        producer="camery-studio",
        content_id="ep_01_cut_v1",
        source_digest=source_digest,
        recorded_at="2026-12-08T10:30:00.000Z",
        declaration_only=True,
    )


class TestContractsAndPathConfinement(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "clips").mkdir()
        (self.root / "clips" / "shot1.png").write_bytes(b"\x89PNG\r\n\x1a\n")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_rejects_traversal_absolute_and_null_paths(self) -> None:
        for bad in ["../outside.mp4", "/etc/passwd", "clips/../../escape.png", "bad\x00.png", "", "   "]:
            with self.assertRaises(MediaError) as ctx:
                resolve_confined_path(self.root, bad)
            self.assertEqual(ctx.exception.code, "INVALID_PATH")

    def test_resolves_valid_confined_path_and_checks_existence(self) -> None:
        ok = resolve_confined_path(self.root, "clips/shot1.png", must_exist=True)
        self.assertEqual(ok, (self.root / "clips" / "shot1.png").resolve())
        with self.assertRaises(MediaError) as ctx:
            resolve_confined_path(self.root, "clips/missing.png", must_exist=True)
        self.assertEqual(ctx.exception.status, 404)

    def test_validates_animatic_and_comic_contracts(self) -> None:
        with self.assertRaises(MediaError):
            AnimaticRenderRequest.from_dict({"clips": [], "outputPath": "out.mp4"})
        with self.assertRaises(MediaError):
            ComicRenderRequest.from_dict(
                {"panels": [{"imagePath": "a.png", "durationSeconds": 2.0, "motion": "spin"}], "outputPath": "out.mp4"}
            )
        with self.assertRaises(MediaError):
            AigcMetadataPayload.from_dict(
                {"label": "AI", "producer": "camery", "contentId": "ep1", "sourceDigest": "not-hex", "recordedAt": "2026-12-08T00:00:00.000Z"}
            )


class TestFfmpegWrappersAndAigc(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "in").mkdir()
        (self.root / "in" / "p1.png").write_bytes(b"fake-png-1")
        (self.root / "in" / "p2.png").write_bytes(b"fake-png-2")
        (self.root / "in" / "voice.wav").write_bytes(b"fake-wav")
        (self.root / "in" / "subs.srt").write_text("1\n00:00:00,000 --> 00:00:02,000\nHello\n", encoding="utf-8")
        (self.root / "in" / "raw.mp4").write_bytes(b"fake-mp4")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_probe_media_parses_ffprobe_json_and_verifies_aigc(self) -> None:
        comment = encode_aigc_comment(sample_aigc())
        ffprobe_json = json.dumps(
            {
                "format": {
                    "format_name": "mov,mp4,m4a,3gp,3g2,mj2",
                    "duration": "6.500",
                    "size": "123456",
                    "bit_rate": "152000",
                    "tags": {"comment": comment},
                },
                "streams": [
                    {"codec_type": "video", "codec_name": "h264", "width": 1280, "height": 720, "avg_frame_rate": "24/1"},
                    {"codec_type": "audio", "codec_name": "aac"},
                ],
            }
        )
        seen_args: list[list[str]] = []

        def fake_exec(args: list[str], _timeout: float) -> tuple[int, str, str]:
            seen_args.append(list(args))
            return 0, ffprobe_json, ""

        runner = FfmpegRunner(media_root=self.root, executor=fake_exec)
        probed = probe_media(runner, "in/raw.mp4")
        self.assertEqual(probed.duration_seconds, 6.5)
        self.assertEqual(probed.video_codec, "h264")
        self.assertEqual(probed.audio_codec, "aac")
        self.assertEqual(probed.width, 1280)
        self.assertEqual(probed.fps, 24.0)
        self.assertTrue(probed.has_audio)
        self.assertEqual(seen_args[0][0], "ffprobe")

        ok = verify_aigc_metadata(probed, expected_source_digest=SAMPLE_DIGEST)
        self.assertTrue(ok.valid)
        self.assertTrue(ok.present)
        self.assertEqual(ok.payload, sample_aigc())

        mismatch = verify_aigc_metadata(probed, expected_source_digest="b" * 64)
        self.assertFalse(mismatch.valid)
        self.assertTrue(mismatch.present)

    def test_builds_animatic_and_comic_commands_and_stamps_non_destructively(self) -> None:
        recorded: list[list[str]] = []

        def fake_exec(args: list[str], _timeout: float) -> tuple[int, str, str]:
            recorded.append(list(args))
            Path(args[-1]).write_bytes(b"rendered-mp4")
            return 0, "", ""

        runner = FfmpegRunner(media_root=self.root, executor=fake_exec)

        anim_req = AnimaticRenderRequest.from_dict(
            {
                "clips": [
                    {"path": "in/p1.png", "durationSeconds": 2.5, "kind": "image"},
                    {"path": "in/p2.png", "durationSeconds": 3.0, "kind": "image"},
                ],
                "audioPath": "in/voice.wav",
                "outputPath": "out/animatic.mp4",
                "aigc": sample_aigc().to_dict(),
            }
        )
        anim_args, _ = build_animatic_command(runner, anim_req)
        self.assertIn("-filter_complex", anim_args)
        self.assertTrue(any(arg.startswith("comment=CAMERY_AIGC_V1:") for arg in anim_args))
        anim_res = render_animatic(runner, anim_req)
        self.assertTrue(anim_res["exists"])
        self.assertEqual(anim_res["plannedDurationSeconds"], 5.5)

        comic_req = ComicRenderRequest.from_dict(
            {
                "panels": [
                    {"imagePath": "in/p1.png", "durationSeconds": 2.0, "motion": "zoom_in"},
                    {"imagePath": "in/p2.png", "durationSeconds": 2.0, "motion": "pan_right"},
                ],
                "subtitlePath": "in/subs.srt",
                "outputPath": "out/comic.mp4",
            }
        )
        comic_args, _ = build_comic_command(runner, comic_req)
        self.assertIn("zoompan=", " ".join(comic_args))
        self.assertIn("subtitles=", " ".join(comic_args))
        comic_res = render_comic_drama(runner, comic_req)
        self.assertTrue(comic_res["exists"])

        # Non-destructive stamping forbids overwriting original input
        with self.assertRaises(MediaError):
            stamp_aigc_metadata(runner, "in/raw.mp4", "in/raw.mp4", sample_aigc())

        stamped = stamp_aigc_metadata(runner, "in/raw.mp4", "out/raw_aigc.mp4", sample_aigc())
        self.assertTrue(stamped["exists"])
        self.assertEqual(len(recorded), 3)


class TestHttpMediaServer(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "clip.mp4").write_bytes(b"mp4-bytes")
        self.token = "test-media-bearer-token-12345678"
        comment = encode_aigc_comment(sample_aigc())

        def fake_exec(args: list[str], _timeout: float) -> tuple[int, str, str]:
            if args[0] == "ffprobe":
                return (
                    0,
                    json.dumps(
                        {
                            "format": {"format_name": "mp4", "duration": "4.0", "size": "9", "tags": {"comment": comment}},
                            "streams": [{"codec_type": "video", "codec_name": "h264", "width": 640, "height": 360, "avg_frame_rate": "24/1"}],
                        }
                    ),
                    "",
                )
            Path(args[-1]).write_bytes(b"out-bytes")
            return 0, "", ""

        runner = FfmpegRunner(media_root=self.root, executor=fake_exec)
        self.server = create_media_server(host="127.0.0.1", port=0, runner=runner, auth_token=self.token)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body: dict | None = None, auth: bool = True) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"} if data is not None else {}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def test_health_auth_probe_and_aigc_verify(self) -> None:
        status, health = self._req("GET", "/health", auth=False)
        self.assertEqual(status, 200)
        self.assertEqual(health["status"], "ok")

        unauth_status, _ = self._req("POST", "/v1/probe", {"path": "clip.mp4"}, auth=False)
        self.assertEqual(unauth_status, 401)

        bad_path_status, bad_body = self._req("POST", "/v1/probe", {"path": "../secret.mp4"})
        self.assertEqual(bad_path_status, 400)
        self.assertEqual(bad_body["code"], "INVALID_PATH")

        probe_status, probe_body = self._req("POST", "/v1/probe", {"path": "clip.mp4"})
        self.assertEqual(probe_status, 200)
        self.assertEqual(probe_body["data"]["durationSeconds"], 4.0)

        verify_status, verify_body = self._req(
            "POST", "/v1/aigc/verify", {"path": "clip.mp4", "expectedSourceDigest": SAMPLE_DIGEST}
        )
        self.assertEqual(verify_status, 200)
        self.assertTrue(verify_body["data"]["valid"])

        stamp_status, stamp_body = self._req(
            "POST",
            "/v1/aigc/stamp",
            {"inputPath": "clip.mp4", "outputPath": "stamped/clip.mp4", "aigc": sample_aigc().to_dict()},
        )
        self.assertEqual(stamp_status, 200)
        self.assertTrue(stamp_body["data"]["exists"])


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "Host ffmpeg/ffprobe not installed")
class TestRealFfmpegEndToEnd(unittest.TestCase):
    def test_real_ffmpeg_synth_stamp_probe_and_verify(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw_mp4 = root / "synthetic.mp4"
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=c=blue:s=320x240:d=1:r=24",
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    str(raw_mp4),
                ],
                check=True,
                capture_output=True,
            )
            runner = FfmpegRunner(media_root=root)
            stamp_aigc_metadata(runner, "synthetic.mp4", "stamped.mp4", sample_aigc())
            probed = probe_media(runner, "stamped.mp4")
            self.assertEqual(probed.width, 320)
            self.assertEqual(probed.height, 240)
            verified = verify_aigc_metadata(probed, expected_source_digest=SAMPLE_DIGEST)
            self.assertTrue(verified.valid)


if __name__ == "__main__":
    unittest.main()
