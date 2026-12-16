#!/usr/bin/env python3
"""Đăng nhập HoYoLAB MỘT LẦN trên máy của bạn để lấy stoken, rồi lưu vào secret HOYO_COOKIES.

Vì sao: cookie copy từ trình duyệt (cookie_token_v2) chỉ sống vài ngày. stoken sống rất lâu (đến khi đổi
mật khẩu hoặc đăng xuất mọi thiết bị) và dùng được để tự tạo cookie_token mới mỗi lần nhập code.

Cách chạy (trên máy tính của bạn, KHÔNG chạy trên GitHub Actions; chỉ cần file này, không cần clone repo):
    py -m pip install "genshin[auth]"      (macOS/Linux: python3 -m pip install "genshin[auth]")
    py hoyolab-login.py

Bảo mật:
- Mật khẩu hiện dạng dấu * khi gõ, chỉ gửi tới HoYoLAB, không lưu, không ghi file.
- Nếu máy có GitHub CLI (gh) đã đăng nhập: cookie được ghi thẳng vào secret của repo, không in ra màn hình.
  Nếu không có gh: cookie được in ra một lần để bạn dán vào trang Secrets; đừng dán ở đâu khác.
- Không file nào được tạo trong thư mục repo. Repo này public: tuyệt đối không commit cookie.
"""
from __future__ import annotations

import asyncio
import getpass
import shutil
import subprocess
import sys

REPO = "asteracynth/gacha-hub"
INSTALL_HINT = 'Cài thư viện rồi chạy lại: py -m pip install "genshin[auth]"'


def read_password(prompt: str) -> str:
    """Read a password showing one * per character (Backspace works)."""
    try:
        import msvcrt  # Windows
    except ImportError:
        msvcrt = None
    if msvcrt is None:
        try:
            import termios
            import tty
        except ImportError:
            return getpass.getpass(prompt)
        if not sys.stdin.isatty():
            return getpass.getpass(prompt)
        fd = sys.stdin.fileno()
        old = termios.tcgetattr(fd)
        read_char = lambda: sys.stdin.read(1)  # noqa: E731
        tty.setraw(fd)
    else:
        read_char = msvcrt.getwch
    sys.stdout.write(prompt)
    sys.stdout.flush()
    chars: list[str] = []
    try:
        while True:
            ch = read_char()
            if ch in ("\r", "\n"):
                break
            if ch == "\x03":
                raise KeyboardInterrupt
            if ch in ("\x00", "\xe0"):  # arrow / function keys on Windows: skip the second code
                read_char()
                continue
            if ch in ("\b", "\x7f"):
                if chars:
                    chars.pop()
                    sys.stdout.write("\b \b")
                    sys.stdout.flush()
                continue
            if ch < " ":
                continue
            chars.append(ch)
            sys.stdout.write("*")
            sys.stdout.flush()
    finally:
        if msvcrt is None:
            termios.tcsetattr(fd, termios.TCSADRAIN, old)
        sys.stdout.write("\r\n")
        sys.stdout.flush()
    return "".join(chars)
SECRET = "HOYO_COOKIES"


async def main() -> int:
    try:
        import genshin
    except ImportError:
        print("Chưa có thư viện genshin. " + INSTALL_HINT)
        return 1
    try:
        import rsa  # noqa: F401  (genshin needs it to encrypt the password for login)
    except ImportError:
        print("Thiếu thư viện đăng nhập (rsa). " + INSTALL_HINT)
        return 1

    print("Đăng nhập HoYoLAB (tài khoản quốc tế). Mật khẩu hiện dạng dấu * khi gõ.")
    account = input("Email hoặc tên đăng nhập HoYoLAB: ").strip()
    password = read_password("Mật khẩu: ")
    if not account or not password:
        print("Thiếu email hoặc mật khẩu.")
        return 1

    client = genshin.Client(region=genshin.Region.OVERSEAS)
    print("Đang đăng nhập… Nếu HoYoLAB đòi captcha, trình duyệt sẽ mở một trang để bạn giải.")
    print("Nếu HoYoLAB gửi mã về email, hãy nhập mã khi được hỏi.")
    try:
        result = await client.login_with_app_password(account, password)
    except Exception as exc:  # message of HoYoLAB, never the password
        if isinstance(exc, ImportError):
            print(f"Thiếu thư viện: {exc.name or exc}. " + INSTALL_HINT)
            return 1
        print(f"Đăng nhập không thành công: {type(exc).__name__}: {getattr(exc, 'msg', '') or exc}")
        return 1
    finally:
        password = ""  # drop it as soon as it is no longer needed

    login = result.to_dict()  # stoken, ltuid_v2, ltmid_v2, account_id_v2, account_mid_v2
    # the long-lived stoken mints the short-lived tokens: check it works right now
    try:
        fresh = await genshin.fetch_cookie_with_stoken_v2({"stoken": login["stoken"], "mid": login["ltmid_v2"]}, token_types=[2, 4])
    except Exception as exc:
        print(f"Không tạo được cookie từ stoken: {type(exc).__name__}")
        return 1
    cookies = {**login, **fresh}
    cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items())

    # quick check: the account's games are visible with these cookies (only a count is shown)
    try:
        accounts = await genshin.Client(cookie_str).get_game_accounts()
        print(f"Đăng nhập được: tìm thấy {len(accounts)} tài khoản game.")
    except Exception as exc:
        print(f"Cảnh báo: chưa đọc được danh sách tài khoản game ({type(exc).__name__}). Vẫn lưu cookie.")

    if shutil.which("gh"):
        answer = input(f"Lưu thẳng vào secret {SECRET} của {REPO} bằng GitHub CLI? [Y/n] ").strip().lower()
        if answer in ("", "y", "yes", "c", "co", "có"):
            proc = subprocess.run(["gh", "secret", "set", SECRET, "--repo", REPO], input=cookie_str, text=True, capture_output=True)
            if proc.returncode == 0:
                print(f"Đã lưu vào secret {SECRET}. Không cần làm gì thêm.")
                return 0
            print(f"gh không lưu được secret: {proc.stderr.strip()[:200]}")

    print("\nDán NGUYÊN dòng dưới đây vào secret HOYO_COOKIES tại")
    print(f"https://github.com/{REPO}/settings/secrets/actions")
    print("Đừng dán vào chat, issue, commit hay bất kỳ đâu khác.\n")
    print(cookie_str)
    print("\n(Đóng cửa sổ terminal sau khi dán xong.)")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
