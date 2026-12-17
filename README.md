# Gacha Radar

App cá nhân (PWA) theo dõi phiên bản, banner, event, endgame, code và nhân vật sắp ra của Genshin, ZZZ, Wuthering Waves, Identity V, Petit Planet và TFT. Có thêm phần game offline (wishlist Steam, bảng tin).

- Bản web: https://asteracynth.github.io/gacha-hub/
- Kế hoạch: [`claude/gacha-radar-web-plan.md`](claude/gacha-radar-web-plan.md)
- Bản xem trước thiết kế đã duyệt: [`design/preview-v2/`](design/preview-v2/index.html)

## Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `web/` | PWA tĩnh: `index.html`, `styles.css`, `app.js`, service worker, manifest, icon |
| `data/feed.json` | `items` (patch, banner, event, endgame, livestream), `codes`, `upcoming` |
| `data/news.json` | bảng tin chọn lọc của các game gacha (tiêu đề, tóm tắt tiếng Việt, ảnh, link gốc) |
| `data/offline.json` | giá Steam, bảng tin, gợi ý game |
| `data/prefs.json` | `starred`, `wishlist`, `newsGames`: sửa thẳng file |
| `data/health.json` | trạng thái nguồn dữ liệu của từng game |
| `data/redeemed.json` | trạng thái auto-redeem code, code phát hiện từ `hoyo-codes` (`discoveredCodes`) & điểm danh HoYoLAB (không chứa cookie/UID) |
| `data/rules/` | thu nhập để tính lượt quay, việc hằng ngày |
| `scripts/check-data.mjs` | kiểm tra dữ liệu, chạy trước mỗi lần deploy |
| `scripts/auto-redeem.py` | tự động nhập code & điểm danh HoYo (`pp`, `gi`, `zzz`, `hsr`) qua `redeem.yml`: quét code 2 lần/ngày (08:23 và 20:23 giờ VN), chỉ cài thư viện và đăng nhập khi có code mới; điểm danh 1 lần/ngày lúc 00:17 giờ VN; chạy tay từ nút **Nhập ngay** trên app |

Giờ lưu dạng ISO có múi giờ, ví dụ `2026-12-16T11:00:00+07:00`. App luôn hiển thị theo giờ Việt Nam.

## Bảng tin

- Tab **Hôm nay** có khối **Bảng tin** tổng hợp tin chọn lọc từ các nguồn crawler đã cào (HoYoLAB, thông báo trong game, Kuro Games, Riot Games): giữ PV/trailer, giới thiệu nhân vật, bản cập nhật, dev note, livestream; tự loại giveaway, khảo sát, bảo trì, lỗi kỹ thuật và hình nền.
- Bài mới được tóm tắt 1–2 câu tiếng Việt bằng Haiku (cache theo `news:<id>` trong `data/ai-cache.json`, tối đa 8 bài mới/lần chạy; bài chưa tóm tắt dùng đoạn đầu cắt gọn ở ranh giới câu/từ), ảnh nén WebP lưu ở `data/img/`.
- Bảng tin tuân theo lịch cào từng game (chỉ cập nhật game đến hạn, giữ nguyên tin của game chưa đến hạn/đang tắt), lưu tối đa 60 tin trong 30 ngày gần nhất tại `data/news.json`.
- Trên web có bộ lọc theo game (mặc định các game đang theo dõi `starred` nếu có, kèm nút **Tất cả**) và nút **Xem thêm**; bảng tin Offline (Steam) ở tab **Offline** giữ nguyên.

## Nhân vật sắp ra

- Thu thập nhân vật sắp ra cho các game đến hạn (`due`) từ 4 tầng nguồn, đều dùng User-Agent riêng `gacha-radar/1.0 (+https://github.com/asteracynth/gacha-hub)`, có timeout riêng, lỗi nguồn không làm hỏng lượt chạy và ghi tình trạng vào `health.leaks` trong `data/health.json`:
  1. **Chính thức** (`crawler/sources/upcoming.mjs` + `crawler/ai/official-chars.mjs`): nhận diện 2 lớp từ bài HoYoLAB/Kuro/thông báo đã cào (GI/HSR/ZZZ/WW/PP) và banner tương lai (`status:'official'`, `src:'official'`):
     - Lớp quy tắc chung: đường nhanh `TITLE_PATTERNS` (`confirmedPlayable:true`) + mẫu tổng quát `<series> | <tên>` / `<series>: <tên>` giữ biến thể `•` và chuẩn hoá biến thể nhân vật chính (`Trailblazer: Finality` → `Trailblazer • Finality`), chỉ nhận khi kèm ≥ 1 tín hiệu chống rác (cụm ≥ 3 tên khác nhau cùng series trong 72h, khớp wiki/nanoka/banner, hoặc từ khoá/tag giới thiệu nhân vật trong text) với `confirmedPlayable:false` cho tới khi có Character Preview/banner.
     - Lớp AI dự phòng (Haiku, tối đa 1 lượt/game/lần chạy, cache `offchar:<game>:<id>` trong `data/ai-cache.json`, `turns:1`, không công cụ, khối `UNTRUSTED`) cho bài official mới có dấu hiệu nhân vật chưa giải quyết ở lớp quy tắc.
     - Cùng bộ nhận diện được dùng trong `crawler/sources/news.mjs` để gắn tag `character` cho các bài này.
  2. **Wiki Fandom** (`crawler/sources/upcoming.mjs`): MediaWiki `Category:Upcoming_*` cho GI, HSR, ZZZ, WW (đều đã kiểm chứng trên Actions; HSR lấy thêm icon qua `prop=imageinfo` kèm `Referer`), lọc trang không phải nhân vật và tên đã phát hành, giữ nguyên biến thể dạng `X • Y` (`status:'beta'`, `src:'wiki'`).
  3. **nanoka.cc** (`crawler/sources/leaks.mjs`): đọc `manifest.json` + `<game>/<latest>/character.json` (GI/HSR/ZZZ/WW) lấy các id mới trong `new.character`, dùng danh sách nhân vật có ngày phát hành `< hôm nay` để lọc "đã ra"; ZZZ tự khớp mờ tên mã nội bộ với tên wiki cùng game (không khớp thì bỏ); HSR dùng ảnh `avatarshopicon/<id>.webp` (`status:'beta'`, `src:'community'`).
  4. **Telegram preview** (`crawler/sources/leaks.mjs` + `crawler/ai/leaks.mjs`): đọc ~15 bài mới nhất từ kênh cấu hình trong `TELEGRAM_CHANNELS` (hiện có `t.me/s/StarRailLeaks` cho HSR; muốn thêm kênh cho game khác chỉ cần thêm phần tử vào mảng `TELEGRAM_CHANNELS`). Chỉ bài mới chưa lưu ở `state.telegramSeen` mới gửi Haiku trong **1 lần gọi/kênh** (cache theo id bài trong `data/ai-cache.json`); chỉ hiện mục `confidence:'high'` hoặc được ≥ 2 bài/nguồn nhắc tới (`status:'leak'`, `src:'community'`).
- **Tắt nhanh nguồn leak khi nguồn hỏng**: chỉnh các cờ mặc định `true` của `LEAK_SOURCES` (`{ wiki, nanoka, telegram }`) trong `crawler/sources/leaks.mjs`, hoặc tắt từng wiki trong `WIKI_UPCOMING_CONFIG` (`crawler/sources/upcoming.mjs`) / từng kênh trong `TELEGRAM_CHANNELS`.
- `mergeUpcoming` (`crawler/merge.mjs`) gộp theo game + tên chuẩn hoá bỏ dấu/khoảng trắng/dấu gạch (vd `Xuan Quan` ↔ `Xuanquan`), tự nâng hạng `leak → beta → official` (giữ `firstSeen`, không hạ hạng), gộp mảng `sources` không trùng để web hiển thị **"N nguồn"**, và tự bỏ nhân vật đã phát hành hoặc tin quá 120 ngày không thấy lại.
- Tab **Nhân vật** gắn tag **Unofficial** cho toàn bộ tin leak/datamine (`status:'leak'` hoặc `src:'community'`), tag **Wiki** cho nguồn wiki và **Chính thức** cho nguồn chính thức; có công tắc **Ẩn/Hiện tin unofficial** (lưu `localStorage`, mặc định hiện), hiển thị nguồn + số nguồn + ngày thấy lần đầu và cảnh báo ngắn trong bảng kế hoạch tích lượt.
- Banner chạy lại (rerun) của nhân vật cũ không tính là "sắp ra".

## Chạy thử trên máy

```sh
node scripts/check-data.mjs
mkdir -p _site && cp -r web/. _site/ && cp -r data _site/data
python3 -m http.server -d _site 8000   # mở http://localhost:8000
```

## Cài đặt trên app

Mục **Cài đặt** (`#settings`) nằm cố định trên thanh điều hướng (sidebar bên trái trên desktop, thanh tab dưới cùng trên điện thoại), chia thành 3 nhóm:
- **Hiển thị**: công tắc **Hiện tin unofficial** cho tab Nhân vật (lưu `localStorage` trên từng máy; khi đang ẩn, tab Nhân vật hiện dòng nhắc kèm liên kết sang Cài đặt).
- **Lịch cập nhật từng game**: chọn tần suất cào riêng cho từng game và Steam (**Tắt**, **12 giờ**, **Hằng ngày**, **3 ngày**, **Hằng tuần**), lưu ở `crawl` trong `data/prefs.json` (mặc định bật, 24 giờ). Các ô chọn luôn chọn được; nếu chưa có token, app báo rõ cần nhập GitHub token và cuộn xuống ô token.
  - Workflow `crawl.yml` kiểm tra hạn 2 lần/ngày (05:17 và 17:17 giờ VN) trước khi cài thư viện; game tắt hoặc chưa tới hạn được bỏ qua và giữ nguyên dữ liệu cũ, giúp tiết kiệm thời gian Actions và quota AI.
  - Khi cần chạy tay từ tab Actions (`workflow_dispatch`), có thể bật `force` (ép cào hết game đang bật) hoặc nhập `only` (vd `gi,hsr,steam`) để ép cào riêng vài game.
- **GitHub token** (fine-grained, chỉ repo `gacha-hub`, Contents: Read and write; thêm Actions: Read and write nếu muốn dùng nút **Nhập code ngay**) để sửa wishlist, lịch cập nhật, ngưỡng giảm giá, game theo dõi tin, nhân vật đang chờ và kích hoạt nhập code ngay trên app. Thay đổi ghi vào `data/prefs.json`, mọi máy và crawler dùng chung. Token chỉ lưu trên máy.

## Secrets của repo

| Secret | Dùng cho |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | AI đọc ảnh lịch event, gợi ý game (từ `claude setup-token`) |
| `HOYO_COOKIES` | Cookie HoYoLAB có `stoken` (sống lâu, tự tạo lại `cookie_token_v2` mỗi lần chạy). Lấy **một lần** trên máy của bạn: tải riêng file `scripts/hoyolab-login.py` (không cần clone), `py -m pip install "genshin[auth]"` rồi `py hoyolab-login.py` (nhập email, mật khẩu hiện dấu \*, giải captcha hoặc mã email nếu được hỏi); script ghi thẳng vào secret bằng `gh`, hoặc in chuỗi một lần để dán vào trang Secrets. Chỉ cần làm lại khi đổi mật khẩu hoặc đăng xuất mọi thiết bị. Cookie copy từ DevTools vẫn dùng được nhưng hết hạn sau vài ngày. **Repo này public: không bao giờ commit hay dán cookie ở đâu ngoài trang Secrets.** |
| `HOYO_UIDS` | *(Tuỳ chọn)* JSON `{"pp": 123, "gi": 456, "zzz": 789}` nếu muốn ép UID thay vì tự nhận diện |


## Kiểm thử

```sh
node --test 'tests/unit/*.test.mjs'
node scripts/check-data.mjs
mkdir -p _site && cp -r web/. _site/ && cp -r data _site/data && python3 -m http.server -d _site 8765 &
BASE=http://localhost:8765 node tests/e2e.cjs   # cần Playwright
```

## Deploy

Mỗi lần push lên `main` có thay đổi trong `web/` hoặc `data/`, workflow `pages.yml` sẽ kiểm tra dữ liệu rồi deploy lên GitHub Pages. Lần đầu cần bật: Settings → Pages → Source: **GitHub Actions**.

Cài lên điện thoại: mở link bằng Safari (iPhone) hoặc Chrome (Android), chọn **Thêm vào Màn hình chính**.
