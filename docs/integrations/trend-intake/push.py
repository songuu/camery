#!/usr/bin/env python3
"""Python 3 stdlib client; the caller must deploy the HTTP intake entry separately."""
import argparse
import http.client
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

MAX_BYTES = 8_388_608
MAX_RECEIPT_BYTES = 33_554_432
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}")
HASH = re.compile(r"[a-f0-9]{64}")
SIGNAL = re.compile(r"signal_[a-f0-9]{64}")
ITEM = re.compile(r"item_[a-f0-9]{64}")
STATUSES = ("accepted", "duplicate", "rejected")


class PushError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Do not forward a token or a batch to a different endpoint.
        return None


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        raise PushError("参数无效；使用 --help 查看用法。")


def parse_arguments():
    parser = Arguments(description="Deploy the intake endpoint separately; default dryRun=true.", allow_abbrev=False)
    parser.add_argument("--file", required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--commit", action="store_true")
    parser.add_argument("--attempts", type=int, choices=range(1, 6), default=3, metavar="1..5")
    parser.add_argument("--timeout", type=int, choices=range(1, 3601), default=30, metavar="SECONDS")
    options = parser.parse_args()
    try:
        endpoint = urllib.parse.urlsplit(options.endpoint)
        if endpoint.scheme not in ("http", "https") or not endpoint.hostname or endpoint.username is not None or endpoint.password is not None or "#" in options.endpoint or any(ord(char) <= 32 for char in options.endpoint):
            raise ValueError()
        endpoint.port
    except ValueError:
        raise PushError("endpoint 必须为无内嵌凭据、无 fragment 的完整 HTTP(S) URL。") from None
    return options


def reject_constant(_value):
    raise ValueError()


def load_json(data):
    return json.loads(data.decode("utf-8-sig", errors="strict"), parse_constant=reject_constant)


def frozen_request(options):
    try:
        with open(options.file, "rb") as source:
            data = source.read(MAX_BYTES + 1)
    except OSError:
        raise PushError("无法读取输入文件。") from None
    if len(data) > MAX_BYTES:
        raise PushError("输入文件超过 8MiB。")
    try:
        body = load_json(data)
    except (ValueError, UnicodeError, RecursionError):
        raise PushError("文件必须为合法 UTF-8 JSON，可带单个 BOM。") from None
    if not isinstance(body, dict) or set(body) - {"schema", "collectorId", "idempotencyKey", "dryRun", "items"} or body.get("schema") != "camery.trend-signal/v1" or not isinstance(body.get("collectorId"), str) or not ID.fullmatch(body["collectorId"]) or not isinstance(body.get("idempotencyKey"), str) or not ID.fullmatch(body["idempotencyKey"]) or not isinstance(body.get("items"), list) or not 1 <= len(body["items"]) <= 500 or ("dryRun" in body and type(body["dryRun"]) is not bool):
        raise PushError("批次信封或 1..500 条 items 不符合协议。")
    # Freeze once. Rejected rows and the original idempotency key remain in every retry.
    body["dryRun"] = not options.commit
    try:
        # Keep lone surrogate escapes as invalid row data for the server's per-item result, without discarding valid rows.
        frozen = json.dumps(body, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8", errors="backslashreplace")
    except (ValueError, UnicodeError, RecursionError):
        raise PushError("无法冻结提交内容。") from None
    if len(frozen) > MAX_BYTES:
        raise PushError("序列化请求超过 8MiB。")
    return frozen, body


def exact_keys(value, keys):
    return isinstance(value, dict) and set(value) == set(keys)


def utf16_length(value):
    return len(value.encode("utf-16-le", errors="surrogatepass")) // 2


def count(value):
    # JSON Schema integer permits values such as 1.0; bool is not a numeric count.
    return type(value) in (int, float) and 0 <= value <= 500 and value == int(value)


def timestamp(value):
    if not isinstance(value, str) or len(value) > 64:
        return False
    match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|([+-])(\d{2}):(\d{2}))", value, flags=re.ASCII)
    if not match:
        return False
    year, month, day, hour, minute = map(int, match.group(1, 2, 3, 4, 5))
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    days = (31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
    return 1 <= month <= 12 and 1 <= day <= days[month - 1] and hour < 24 and minute < 60 and int(match.group(6) or 0) < 60 and int(match.group(8) or 0) < 24 and int(match.group(9) or 0) < 60


def checked_receipt(value, request):
    if not exact_keys(value, ("schema", "tenantId", "collectorId", "idempotencyKey", "requestHash", "receivedAt", "dryRun", "replayed", "counts", "items")):
        return False
    if value["schema"] != "camery.trend-intake-receipt/v1" or not isinstance(value["tenantId"], str) or not ID.fullmatch(value["tenantId"]) or value["collectorId"] != request["collectorId"] or value["idempotencyKey"] != request["idempotencyKey"] or type(value["dryRun"]) is not bool or value["dryRun"] != request["dryRun"] or type(value["replayed"]) is not bool or not isinstance(value["requestHash"], str) or not HASH.fullmatch(value["requestHash"]) or not timestamp(value["receivedAt"]):
        return False
    if not exact_keys(value["counts"], STATUSES) or any(not count(value["counts"][status]) for status in STATUSES) or not isinstance(value["items"], list) or len(value["items"]) != len(request["items"]):
        return False
    counts = dict.fromkeys(STATUSES, 0)
    for index, item in enumerate(value["items"]):
        if not exact_keys(item, ("index", "status", "signalId", "itemId", "reasons")) or not count(item["index"]) or item["index"] != index or item["status"] not in STATUSES or not isinstance(item["reasons"], list):
            return False
        if item["status"] == "rejected":
            if item["signalId"] is not None or item["itemId"] is not None or not 1 <= len(item["reasons"]) <= 32:
                return False
            for reason in item["reasons"]:
                if not exact_keys(reason, ("path", "code", "message")) or not isinstance(reason["path"], str) or utf16_length(reason["path"]) > 1000 or reason["code"] not in ("INVALID_FIELD", "PLATFORM_NOT_ALLOWED", "IDENTITY_CONFLICT") or not isinstance(reason["message"], str) or not 1 <= utf16_length(reason["message"]) <= 300:
                    return False
        elif not isinstance(item["signalId"], str) or not SIGNAL.fullmatch(item["signalId"]) or not isinstance(item["itemId"], str) or not ITEM.fullmatch(item["itemId"]) or item["reasons"]:
            return False
        counts[item["status"]] += 1
    return counts == value["counts"]


def send(options, frozen, body):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    token = os.environ.get("CAMERY_INTAKE_TOKEN")
    if token:
        if any(char in token for char in ("\r", "\n", "\0")):
            raise PushError("环境令牌格式无效。")
        headers["Authorization"] = "Bearer " + token
    opener = urllib.request.build_opener(NoRedirect())
    for attempt in range(1, options.attempts + 1):
        try:
            # New transport request, identical frozen bytes, collector and key.
            request = urllib.request.Request(options.endpoint, data=frozen, headers=headers, method="POST")
            with opener.open(request, timeout=options.timeout) as response:
                if not 200 <= response.status < 300:
                    raise PushError("未取得可确认回执，停止自动重试。")
                data = response.read(MAX_RECEIPT_BYTES + 1)
                if len(data) > MAX_RECEIPT_BYTES:
                    raise ValueError()
                receipt = load_json(data)
                if not checked_receipt(receipt, body):
                    raise ValueError()
            # A complete partial receipt is final: never automatically resubmit only its accepted rows.
            sys.stdout.write(json.dumps(receipt, ensure_ascii=True, allow_nan=False, separators=(",", ":")) + "\n")
            return 2 if receipt["counts"]["rejected"] else 0
        except urllib.error.HTTPError as error:
            status = error.code
            error.close()
            if status not in (408, 429) and not 500 <= status <= 599:
                raise PushError("HTTP %d；未取得可确认回执，停止自动重试。" % status) from None
        except (urllib.error.URLError, OSError, TimeoutError, ValueError, UnicodeError, RecursionError, http.client.HTTPException):
            pass
        if attempt < options.attempts:
            sys.stderr.write("第 %d 次未取得可确认回执；退避后使用相同请求重试。\n" % attempt)
            time.sleep(min(8, 2 ** (attempt - 1)))
    raise PushError("重试耗尽，提交结果无法确认。")


def main():
    try:
        options = parse_arguments()
        frozen, body = frozen_request(options)
        return send(options, frozen, body)
    except PushError as error:
        sys.stderr.write(str(error) + " 保留原文件及原幂等键，后续以相同内容重放；不要丢弃已接受行。\n")
        return 1
    except Exception:
        sys.stderr.write("提交失败。保留原文件及原幂等键，后续以相同内容重放；不要丢弃已接受行。\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
