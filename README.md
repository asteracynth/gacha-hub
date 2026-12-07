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
| `data/offline.json` | giá Steam, bảng tin, gợi ý game |
| `data/prefs.json` | `starred`, `wishlist`, `newsGames`: sửa thẳng file |
| `data/health.json` | trạng thái nguồn dữ liệu của từng game |
| `data/rules/` | thu nhập để tính lượt quay, việc hằng ngày |
| `scripts/check-data.mjs` | kiểm tra dữ liệu, chạy trước mỗi lần deploy |

Giờ lưu dạng ISO có múi giờ, ví dụ `2026-12-16T11:00:00+07:00`. App luôn hiển thị theo giờ Việt Nam.

## Chạy thử trên máy

```sh
node scripts/check-data.mjs
mkdir -p _site && cp -r web/. _site/ && cp -r data _site/data
python3 -m http.server -d _site 8000   # mở http://localhost:8000
```

## Cài đặt trên app

Tab Game hoặc Offline → **Cài đặt**:
- **GitHub token** (fine-grained, chỉ repo `gacha-hub`, Contents: Read and write) để sửa wishlist, ngưỡng giảm giá, game theo dõi tin và nhân vật đang chờ ngay trên app. Thay đổi ghi vào `data/prefs.json`, mọi máy và crawler dùng chung. Token chỉ lưu trên máy.
- **Thông báo**: bật Web Push cho máy đang dùng (mã đăng ký lưu ở `data/push.json`). Mỗi sáng sau 05:17, nếu có tin mới, máy nhận một thông báo tổng hợp.

## Secrets của repo

| Secret | Dùng cho |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | AI đọc ảnh lịch event, gợi ý game (từ `claude setup-token`) |
| `VAPID_PRIVATE_KEY` | ký thông báo đẩy |

Biến (Settings → Secrets and variables → Actions → **Variables**): `VAPID_PUBLIC_KEY`, khoá công khai đi cùng. Tạo cặp khoá trên máy: `npx web-push generate-vapid-keys`. Crawler ghi khoá công khai ra `data/vapid.json` cho app.

## Kiểm thử

```sh
node scripts/check-data.mjs
mkdir -p _site && cp -r web/. _site/ && cp -r data _site/data && python3 -m http.server -d _site 8765 &
BASE=http://localhost:8765 node tests/e2e.cjs   # cần Playwright
```

## Deploy

Mỗi lần push lên `main` có thay đổi trong `web/` hoặc `data/`, workflow `pages.yml` sẽ kiểm tra dữ liệu rồi deploy lên GitHub Pages. Lần đầu cần bật: Settings → Pages → Source: **GitHub Actions**.

Cài lên điện thoại: mở link bằng Safari (iPhone) hoặc Chrome (Android), chọn **Thêm vào Màn hình chính**.
