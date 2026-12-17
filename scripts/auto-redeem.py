#!/usr/bin/env python3
"""Auto-redeem HoYoverse gift codes and claim HoYoLAB daily check-in for Gacha Radar."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
import urllib.request
import warnings
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
REDEEMED_PATH = DATA_DIR / "redeemed.json"
FEED_PATH = DATA_DIR / "feed.json"

VN_TZ = timezone(timedelta(hours=7))
UTC8_TZ = timezone(timedelta(hours=8))

GAME_CONFIG: dict[str, dict[str, str]] = {
    "pp": {
        "name": "Petit Planet",
        "gpy_attr": "PETIT_PLANET",
        "hoyo_codes_param": "hyg",
        "redeem_url": "https://planet.hoyoverse.com/en-us/redeem",
    },
    "gi": {
        "name": "Genshin Impact",
        "gpy_attr": "GENSHIN",
        "hoyo_codes_param": "genshin",
        "redeem_url": "https://genshin.hoyoverse.com/en/gift",
    },
    "zzz": {
        "name": "Zenless Zone Zero",
        "gpy_attr": "ZZZ",
        "hoyo_codes_param": "nap",
        "redeem_url": "https://zenless.hoyoverse.com/redemption",
    },
    "hsr": {
        "name": "Honkai: Star Rail",
        "gpy_attr": "STARRAIL",
        "hoyo_codes_param": "hkrpg",
        "redeem_url": "https://hsr.hoyoverse.com/gift",
    },
}

TERMINAL_STATUSES = {
    "claimed",
    "already_claimed",
    "expired",
    "invalid",
    "region_locked",
    "in_game_only",
}

REDEEM_DELAY_SEC = 6.0
COOLDOWN_RETRY_SEC = 10.0
PRUNE_DAYS = 180


def now_vn() -> datetime:
    return datetime.now(VN_TZ)


def iso_vn(dt: datetime | None = None) -> str:
    d = (dt or now_vn()).astimezone(VN_TZ)
    return d.replace(microsecond=0).isoformat()


def today_utc8() -> str:
    return datetime.now(UTC8_TZ).strftime("%Y-%m-%d")


def load_json(path: Path, fallback: dict[str, Any]) -> dict[str, Any]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return fallback


def save_json(path: Path, data: dict[str, Any]) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def clean_reward(raw: str | None) -> str:
    s = re.sub(r"\s+", " ", str(raw or "").replace("\u00a0", " ")).strip()
    if not s:
        return ""
    if "*" in s and (";" in s or re.match(r"^[^,;]+\*\s*[\d,]+", s)):
        parts = []
        for part in s.split(";"):
            if "*" not in part:
                p = part.strip()
                if p:
                    parts.append(p)
                continue
            name, qty = part.split("*", 1)
            name = name.strip()
            qty = qty.strip()
            if name:
                parts.append(f"{name} ×{qty}" if qty else name)
        return ", ".join(parts)
    return s


def fetch_hoyo_codes(game: str) -> list[dict[str, str]] | None:
    param = GAME_CONFIG[game]["hoyo_codes_param"]
    url = f"https://hoyo-codes.seria.moe/codes?game={param}"
    req = urllib.request.Request(url, headers={"User-Agent": "gacha-radar-redeem/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        print(f"[WARN] Failed to fetch hoyo-codes for {game}: {exc}")
        return None

    if not isinstance(payload, dict) or not isinstance(payload.get("codes"), list):
        print(f"[WARN] Unexpected hoyo-codes payload for {game}")
        return None

    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in payload["codes"]:
        if not isinstance(item, dict) or not item.get("code"):
            continue
        status = item.get("status")
        if status and status != "OK":
            continue
        code = str(item["code"]).strip().upper()
        if not code or code in seen:
            continue
        seen.add(code)
        out.append({"code": code, "reward": clean_reward(item.get("rewards"))})
    return out


def collect_codes(
    games: list[str],
    feed: dict[str, Any],
    manual_code: str | None,
) -> tuple[dict[str, list[str]], dict[str, list[dict[str, str]] | None]]:
    now_dt = datetime.now(timezone.utc)
    by_game: dict[str, list[str]] = {g: [] for g in games}
    hoyo_fetched: dict[str, list[dict[str, str]] | None] = {}

    if manual_code:
        norm = manual_code.strip().upper()
        for g in games:
            by_game[g] = [norm]
        return by_game, hoyo_fetched

    for g in games:
        codes_set: list[str] = []
        seen: set[str] = set()

        fetched = fetch_hoyo_codes(g)
        hoyo_fetched[g] = fetched
        for entry in (fetched or []):
            c = entry["code"]
            if c not in seen:
                seen.add(c)
                codes_set.append(c)

        for fc in feed.get("codes") or []:
            if fc.get("game") != g or not fc.get("code"):
                continue
            exp = fc.get("expires")
            if exp:
                try:
                    exp_dt = datetime.fromisoformat(exp.replace("Z", "+00:00"))
                    if exp_dt <= now_dt:
                        continue
                except ValueError:
                    pass
            c = str(fc["code"]).strip().upper()
            if c and c not in seen:
                seen.add(c)
                codes_set.append(c)

        by_game[g] = codes_set

    return by_game, hoyo_fetched


def sync_discovered_codes(
    redeemed: dict[str, Any],
    hoyo_fetched: dict[str, list[dict[str, str]] | None],
) -> bool:
    old_list = redeemed.get("discoveredCodes")
    if not isinstance(old_list, list):
        old_list = []

    existing_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    for c in old_list:
        if isinstance(c, dict) and c.get("game") and c.get("code"):
            existing_by_key[(c["game"], str(c["code"]).strip().upper())] = c

    # Replace a game's entries whenever hoyo-codes succeeded (entries is a list,
    # even if empty -> previously discovered codes have expired). When fetch failed
    # (entries is None), keep previously discovered codes for that game intact.
    fetched_games = {g for g, entries in hoyo_fetched.items() if isinstance(entries, list)}
    if not fetched_games:
        return False

    new_list: list[dict[str, Any]] = [
        c
        for c in old_list
        if isinstance(c, dict) and c.get("game") not in fetched_games
    ]
    added_at = iso_vn()

    for game, entries in hoyo_fetched.items():
        if game not in fetched_games or not entries:
            continue
        redeem_url = GAME_CONFIG[game]["redeem_url"]
        for entry in entries:
            key = (game, entry["code"])
            prev = existing_by_key.get(key)
            new_list.append(
                {
                    "game": game,
                    "code": entry["code"],
                    "reward": entry["reward"] or (prev.get("reward", "") if prev else ""),
                    "expires": None,
                    "expiresNote": "Kiểm tra tự động (hoyo-codes)",
                    "found": None,
                    "src": "community",
                    "url": redeem_url,
                    "addedAt": (prev.get("addedAt") if prev and prev.get("addedAt") else added_at),
                }
            )

    if new_list == old_list:
        return False
    redeemed["discoveredCodes"] = new_list
    return True


def parse_cookie_map(raw: str, games: list[str]) -> dict[str, str]:
    s = raw.strip()
    if not s:
        return {}
    if s.startswith("{"):
        try:
            obj = json.loads(s)
        except json.JSONDecodeError as exc:
            raise ValueError(f"HOYO_COOKIES is invalid JSON: {exc}") from exc
        if not isinstance(obj, dict):
            raise ValueError("HOYO_COOKIES JSON must be an object")
        default_cookie = str(obj.get("default") or "").strip()
        return {
            g: str(obj.get(g) or default_cookie).strip()
            for g in games
            if str(obj.get(g) or default_cookie).strip()
        }
    return {g: s for g in games}


def parse_uid_overrides(raw: str) -> dict[str, int]:
    s = raw.strip()
    if not s:
        return {}
    try:
        obj = json.loads(s)
        return {
            str(k): int(v)
            for k, v in obj.items()
            if v is not None and str(v).strip()
        }
    except Exception as exc:
        print(f"[WARN] Ignoring invalid HOYO_UIDS: {exc}")
        return {}


def parse_cookie_str(cookie_str: str) -> dict[str, str]:
    parsed: dict[str, str] = {}
    for part in cookie_str.split(";"):
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k = k.strip()
        v = v.strip()
        if k:
            parsed[k] = v
    return parsed


def format_cookie_dict(cookies: dict[str, str]) -> str:
    return "; ".join(f"{k}={v}" for k, v in cookies.items())


async def maybe_refresh_cookie(genshin: Any, cookie_str: str) -> str:
    """Mint fresh ltoken_v2 + cookie_token_v2 from the long-lived stoken (from scripts/hoyolab-login.py).

    cookie_token_v2 lives only a few days; with an stoken in HOYO_COOKIES it is renewed on every run,
    so the secret never needs updating until the password changes. Only stoken and mid are sent.
    """
    parsed = parse_cookie_str(cookie_str)
    stoken = parsed.get("stoken") or parsed.get("stoken_v2")
    mid = parsed.get("mid") or parsed.get("ltmid_v2") or parsed.get("account_mid_v2")
    if not stoken or not mid:
        return cookie_str
    try:
        new_cookies = await genshin.fetch_cookie_with_stoken_v2({"stoken": stoken, "mid": mid}, token_types=[2, 4])
    except Exception as exc:
        print(f"[WARN] stoken refresh failed: {type(exc).__name__}")
        return cookie_str
    if not new_cookies:
        return cookie_str
    for value in new_cookies.values():
        # new tokens are not GitHub secrets: hide them from the run log in case anything ever prints them
        if os.environ.get("GITHUB_ACTIONS") and value:
            print(f"::add-mask::{value}")
    parsed.update({str(k): str(v) for k, v in new_cookies.items()})
    return format_cookie_dict(parsed)


def prune_old_codes(codes_map: dict[str, Any]) -> bool:
    cutoff = datetime.now(timezone.utc) - timedelta(days=PRUNE_DAYS)
    to_delete: list[str] = []
    for k, entry in codes_map.items():
        at_str = entry.get("at") if isinstance(entry, dict) else None
        if not at_str:
            continue
        try:
            at_dt = datetime.fromisoformat(at_str.replace("Z", "+00:00"))
            if at_dt < cutoff:
                to_delete.append(k)
        except ValueError:
            continue
    for k in to_delete:
        del codes_map[k]
    return len(to_delete) > 0


async def run_live(
    games: list[str],
    codes_by_game: dict[str, list[str]],
    cookie_map: dict[str, str],
    uid_overrides: dict[str, int],
    redeemed: dict[str, Any],
    *,
    run_daily: bool,
    force_manual: bool,
) -> tuple[list[str], bool]:
    import genshin
    import genshin.errors as gerr

    warnings.filterwarnings("ignore", message="Failed to recognize server")

    summary_lines: list[str] = []
    changed = False

    codes_store = redeemed.setdefault("codes", {})
    daily_store = redeemed.setdefault("daily", {})

    refreshed_cache: dict[str, str] = {}
    clients_by_cookie: dict[str, Any] = {}
    accounts_by_cookie: dict[str, dict[Any, tuple[int, str | None]]] = {}
    cookie_expired = False

    async def get_client_and_uids(
        raw_cookie: str, *, force_refresh: bool = False
    ) -> tuple[Any, dict[Any, tuple[int, str | None]]]:
        if force_refresh or raw_cookie not in refreshed_cache:
            refreshed_cache[raw_cookie] = await maybe_refresh_cookie(genshin, raw_cookie)
            clients_by_cookie.pop(raw_cookie, None)
            accounts_by_cookie.pop(raw_cookie, None)

        eff_cookie = refreshed_cache[raw_cookie]
        if raw_cookie not in clients_by_cookie:
            client = genshin.Client(eff_cookie, lang="vi-vn")  # tên phần thưởng điểm danh bằng tiếng Việt
            clients_by_cookie[raw_cookie] = client
            uid_map: dict[Any, tuple[int, str | None]] = {}
            try:
                accs = await client.get_game_accounts()
                best_level: dict[Any, int] = {}
                for acc in accs:
                    lvl = getattr(acc, "level", 0) or 0
                    if acc.game not in best_level or lvl > best_level[acc.game]:
                        best_level[acc.game] = lvl
                        uid_map[acc.game] = (int(acc.uid), getattr(acc, "server", None) or None)
            except gerr.InvalidCookies:
                raise
            except Exception as exc:
                print(f"[WARN] Could not auto-discover UIDs: {type(exc).__name__}")
            accounts_by_cookie[raw_cookie] = uid_map

        return clients_by_cookie[raw_cookie], accounts_by_cookie[raw_cookie]

    # Validate / refresh cookie upfront and check daily + codes per game.
    today = today_utc8()
    did_redeem_call = False

    for game in games:
        if cookie_expired:
            break

        raw_cookie = cookie_map.get(game, "")
        if not raw_cookie:
            summary_lines.append(f"- **{GAME_CONFIG[game]['name']} (`{game}`)**: Chưa có cookie")
            continue

        gpy_game = getattr(genshin.Game, GAME_CONFIG[game]["gpy_attr"])

        try:
            client, uid_map = await get_client_and_uids(raw_cookie)
        except gerr.InvalidCookies:
            try:
                client, uid_map = await get_client_and_uids(raw_cookie, force_refresh=True)
            except gerr.InvalidCookies:
                cookie_expired = True
                if redeemed.get("cookieStatus") != "expired":
                    redeemed["cookieStatus"] = "expired"
                    changed = True
                summary_lines.append("- **Cookie HoYoLAB hết hạn** (`InvalidCookies`)")
                break

        if redeemed.get("cookieStatus") != "ok":
            redeemed["cookieStatus"] = "ok"
            changed = True

        # 1. Daily check-in
        if run_daily:
            prev_daily = daily_store.get(game) or {}
            if prev_daily.get("date") == today and prev_daily.get("status") == "claimed":
                summary_lines.append(f"- **{game.upper()} Điểm danh**: Đã điểm danh hôm nay")
            else:
                daily_status = "error"
                reward_str = ""
                for attempt in range(2):
                    try:
                        reward = await client.claim_daily_reward(game=gpy_game)
                        r_name = getattr(reward, "name", "") if reward else ""
                        r_amt = getattr(reward, "amount", None) if reward else None
                        reward_str = f"{r_name} ×{r_amt}" if (r_name and r_amt) else r_name
                        daily_status = "claimed"
                        break
                    except gerr.AlreadyClaimed:
                        daily_status = "claimed"
                        reward_str = prev_daily.get("reward") or ""
                        break
                    except gerr.DailyGeetestTriggered:
                        daily_status = "geetest"
                        break
                    except gerr.AccountNotFound:
                        daily_status = "no_account"
                        break
                    except gerr.InvalidCookies:
                        if attempt == 0:
                            try:
                                client, uid_map = await get_client_and_uids(raw_cookie, force_refresh=True)
                                continue
                            except gerr.InvalidCookies:
                                pass
                        cookie_expired = True
                        redeemed["cookieStatus"] = "expired"
                        changed = True
                        summary_lines.append("- **Cookie HoYoLAB hết hạn** khi điểm danh")
                        break
                    except Exception as exc:
                        print(f"[WARN] Daily check-in failed for {game}: {type(exc).__name__}")
                        daily_status = "error"
                        break

                if cookie_expired:
                    break

                new_daily = {
                    "date": today,
                    "status": daily_status,
                    "reward": reward_str,
                    "at": iso_vn(),
                }
                if prev_daily.get("date") != today or prev_daily.get("status") != daily_status:
                    daily_store[game] = new_daily
                    changed = True
                summary_lines.append(
                    f"- **{game.upper()} Điểm danh**: `{daily_status}`"
                    + (f" ({reward_str})" if reward_str else "")
                )

        # 2. Code redemption
        auto_uid, auto_region = uid_map.get(gpy_game, (None, None))
        uid = uid_overrides.get(game) or auto_uid
        region = None if uid_overrides.get(game) else auto_region
        if not uid:
            summary_lines.append(f"- **{game.upper()} Code**: Không tìm thấy tài khoản game")
            continue

        game_codes = codes_by_game.get(game) or []
        code_cookie_bad = False
        for code in game_codes:
            key = f"{game}:{code}"
            existing = codes_store.get(key)
            if not force_manual and isinstance(existing, dict) and existing.get("status") in TERMINAL_STATUSES:
                continue

            if did_redeem_call:
                await asyncio.sleep(REDEEM_DELAY_SEC)
            did_redeem_call = True

            status: str | None = None
            for attempt in range(2):
                try:
                    await client.redeem_code(code, game=gpy_game, uid=uid, region=region)
                    status = "claimed"
                    break
                except gerr.RedemptionClaimed:
                    status = "already_claimed"
                    break
                except gerr.RedemptionCooldown:
                    if attempt == 0:
                        await asyncio.sleep(COOLDOWN_RETRY_SEC)
                        continue
                    status = None
                    summary_lines.append(f"- `{game}:{code}`: `cooldown` (sẽ thử lại)")
                    break
                except gerr.RedemptionRegionLock:
                    status = "region_locked"
                    break
                except gerr.RedemptionException as exc:
                    msg = str(exc).lower()
                    if any(w in msg for w in ("region", "server", "area")):
                        status = "region_locked"
                    else:
                        status = "expired"
                    break
                except gerr.InvalidCookies:
                    if attempt == 0:
                        try:
                            client, uid_map = await get_client_and_uids(raw_cookie, force_refresh=True)
                            ref_uid, ref_region = uid_map.get(gpy_game, (None, None))
                            if not uid_overrides.get(game):
                                uid = ref_uid or uid
                                region = ref_region or region
                            continue
                        except gerr.InvalidCookies:
                            pass
                    # the code cookie is refused for this game: its other codes wait, the next games are still tried
                    code_cookie_bad = True
                    if redeemed.get("cookieStatus") != "expired":
                        redeemed["cookieStatus"] = "expired"
                        changed = True
                    summary_lines.append(f"- **{game.upper()} Code**: cookie nhập code (cookie_token_v2) bị từ chối, cần cập nhật HOYO_COOKIES")
                    break
                except gerr.GenshinException as exc:
                    if getattr(exc, "retcode", None) == -2024:
                        status = "in_game_only"
                    else:
                        print(f"[WARN] Redeem error for {key}: retcode={getattr(exc, 'retcode', '?')}")
                    break
                except Exception as exc:
                    print(f"[WARN] Unexpected redeem error for {key}: {type(exc).__name__}")
                    break

            if code_cookie_bad:
                break

            if status is not None:
                codes_store[key] = {
                    "game": game,
                    "code": code,
                    "status": status,
                    "at": iso_vn(),
                }
                changed = True
                summary_lines.append(f"- `{game}:{code}`: `{status}`")

    if prune_old_codes(codes_store):
        changed = True

    if changed:
        redeemed["updatedAt"] = iso_vn()

    return summary_lines, changed


def write_summary(lines: list[str]) -> None:
    text = "## Auto-Redeem & Daily Check-in\n" + ("\n".join(lines) if lines else "- Không có thay đổi mới.")
    print(text)
    summary_file = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_file:
        with open(summary_file, "a", encoding="utf-8") as fh:
            fh.write(text + "\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="HoYoverse auto code claimer & daily check-in")
    parser.add_argument("--games", default="pp,gi,zzz,hsr", help="Comma-separated game keys (pp,gi,zzz,hsr)")
    parser.add_argument("--code", default="", help="Optional single code to redeem manually")
    parser.add_argument("--no-daily", action="store_true", help="Skip daily check-in")
    parser.add_argument("--no-codes", action="store_true", help="Only the daily check-in, no code scan")
    parser.add_argument("--check-new", action="store_true", help="Only scan: write new=true/false to GITHUB_OUTPUT, no login")
    parser.add_argument(
        "--sync-codes",
        "--sync-feed",
        dest="sync_codes",
        action="store_true",
        help="Store active hoyo-codes in data/redeemed.json (discoveredCodes) without writing data/feed.json",
    )
    parser.add_argument("--dry-run", action="store_true", help="Fetch codes and show planned actions without redeeming")
    args = parser.parse_args()

    games = [g.strip().lower() for g in args.games.split(",") if g.strip()]
    invalid = [g for g in games if g not in GAME_CONFIG]
    if invalid:
        print(f"[ERROR] Unsupported games: {', '.join(invalid)}", file=sys.stderr)
        return 1

    manual_code = args.code.strip().upper() or None
    redeemed = load_json(
        REDEEMED_PATH,
        {"updatedAt": None, "cookieStatus": "unconfigured", "daily": {}, "codes": {}},
    )
    feed = load_json(FEED_PATH, {"updatedAt": iso_vn(), "items": [], "codes": [], "upcoming": []})

    if args.no_codes:
        codes_by_game, hoyo_fetched = {g: [] for g in games}, {}
    else:
        codes_by_game, hoyo_fetched = collect_codes(games, feed, manual_code)

    if args.dry_run:
        lines = ["### Dry-run (không gọi API HoYo, không ghi file)"]
        codes_store = redeemed.get("codes") or {}
        for g in games:
            pending = [
                c
                for c in codes_by_game[g]
                if manual_code or (codes_store.get(f"{g}:{c}", {}).get("status") not in TERMINAL_STATUSES)
            ]
            lines.append(
                f"- **{GAME_CONFIG[g]['name']} (`{g}`)**: {len(codes_by_game[g])} code hoạt động, "
                f"{len(pending)} code sẽ thử ({', '.join(pending[:10]) or 'không có'})"
            )
        lines.append(f"- **Điểm danh hằng ngày**: {'Bỏ qua (--no-daily)' if args.no_daily else 'Bật'}")
        write_summary(lines)
        return 0

    if args.sync_codes and hoyo_fetched:
        if sync_discovered_codes(redeemed, hoyo_fetched):
            redeemed["updatedAt"] = iso_vn()
            save_json(REDEEMED_PATH, redeemed)

    if args.check_new:
        # cheap scan (standard library only): is there a code nobody has tried yet?
        store = redeemed.get("codes") or {}
        pending = [
            f"{g}:{c}"
            for g in games
            for c in codes_by_game[g]
            if (store.get(f"{g}:{c}") or {}).get("status") not in TERMINAL_STATUSES
        ]
        write_summary(
            [f"- Có {len(pending)} code mới cần thử: {', '.join(pending[:10])}"] if pending else ["- Không có code mới, bỏ qua bước nhập."]
        )
        out = os.environ.get("GITHUB_OUTPUT")
        if out:
            with open(out, "a", encoding="utf-8") as fh:
                fh.write(f"new={'true' if pending else 'false'}\n")
        return 0

    raw_cookies = os.environ.get("HOYO_COOKIES", "").strip()
    if not raw_cookies:
        redeemed_changed = False
        if redeemed.get("cookieStatus") != "unconfigured":
            redeemed["cookieStatus"] = "unconfigured"
            redeemed["updatedAt"] = iso_vn()
            redeemed_changed = True
        if redeemed_changed:
            save_json(REDEEMED_PATH, redeemed)
        write_summary(["- Chưa cấu hình secret `HOYO_COOKIES` — bỏ qua bước đăng nhập HoYoLAB."])
        return 0

    try:
        cookie_map = parse_cookie_map(raw_cookies, games)
    except ValueError as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        redeemed["cookieStatus"] = "error"
        redeemed["updatedAt"] = iso_vn()
        save_json(REDEEMED_PATH, redeemed)
        return 1

    uid_overrides = parse_uid_overrides(os.environ.get("HOYO_UIDS", ""))

    lines, redeemed_changed = asyncio.run(
        run_live(
            games,
            codes_by_game,
            cookie_map,
            uid_overrides,
            redeemed,
            run_daily=not args.no_daily,
            force_manual=bool(manual_code),
        )
    )

    if redeemed_changed:
        save_json(REDEEMED_PATH, redeemed)

    write_summary(lines)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
