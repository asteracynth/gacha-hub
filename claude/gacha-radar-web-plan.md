# Gacha Radar Web: kế hoạch chuyển từ artifact sang web app (PWA)

Bản giao việc cho phiên Claude Code. Nguồn tham khảo đều nằm trong artifact Gacha Radar hiện tại (slug `298d050f-07eb-4465-bd2f-1f910deaa402`), đọc bằng các tool claude-artifacts:

- `read_artifact`: lấy `index.html`, là giao diện hiện tại. Giữ nguyên thiết kế đã duyệt.
- `db_get` các document `feed/gacha`, `feed/offline`, `prefs/main`: dữ liệu thật, đúng schema. Dùng làm dữ liệu mẫu và để chuyển dữ liệu sang bản web.
- `list_triggers` → scheduled task "Gacha Radar – cập nhật hằng ngày": prompt của task chứa đầy đủ quy tắc nguồn tin, luật lịch và cách gộp dữ liệu. Đây là "luật nghiệp vụ" của app.

## Mục tiêu

App cá nhân cho Astera theo dõi banner, event, phiên bản, code và nhân vật sắp ra của 6 game: Genshin (gi), ZZZ (zzz), Wuthering Waves (ww), Identity V (idv), Petit Planet (pp), TFT (tft). Kèm phần Offline: giá Steam VN theo wishlist (inZOI), bảng tin Stardew Valley và Graveyard Keeper 2, gợi ý game.

Chỉ một người dùng, cài lên điện thoại như PWA. Thông báo qua Telegram. Chi phí: hosting 0đ. Phần AI dùng hạn mức gói Claude qua token OAuth. $5 API credit để dự phòng.

## Kiến trúc

```
GitHub repo (asteracynth/gacha-radar)
├─ .github/workflows/crawl.yml      cron mỗi 2–3h (UTC), chạy crawler
├─ crawler/                          Node hoặc Python, gọi nguồn chính thức → data/*.json
│   ├─ sources/hoyolab.ts            gi (gid 2), zzz (gid 8), pp (gid 10)
│   ├─ sources/kuro.ts               ww: JSON chính thức của Kuro (xem bên dưới)
│   ├─ sources/riot.ts               tft: trang lịch patch support.riotgames.com
│   ├─ sources/idv.ts                idv: identityvgame.com / idv.163.com (HTML)
│   ├─ sources/steam.ts              store.steampowered.com/api/appdetails?appids=…&cc=vn
│   ├─ ai/summarize.ts               Claude Haiku: bóc tách banner/event/code từ bài, tóm tắt tiếng Việt
│   ├─ merge.ts                      luật gộp + luật lịch dự đoán
│   └─ notify.ts                     Telegram: chỉ gửi khi có thứ mới
├─ data/feed.json, data/offline.json, data/state.json (đã báo những gì, hash bài đã xử lý)
├─ data/img/                         ảnh banner/nhân vật đã tải về (tuỳ chọn, giai đoạn 2)
└─ web/                              PWA tĩnh, đọc data/*.json → GitHub Pages
```

## Nguồn dữ liệu (chỉ nguồn chính thức, không dùng paimon.moe)

- **HoYoLAB** (gi, zzz, pp): tham khảo c3kay/hoyolab-rss-feeds (PyPI `hoyolab-rss-feeds`, hỗ trợ GENSHIN=2, ZENLESS=8, PLANET=10, có nội dung đầy đủ của bài). Lấy cả 3 loại: notices, events, info.
- **Wuthering Waves**: JSON chính thức tại hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en, hoặc dùng mirror TheLovinator1/wutheringwaves (articles_latest.xml + articles/<id>.json).
- **TFT**: support.riotgames.com/tft/events/patch-schedule-teamfighttactics và bài patch notes trên teamfighttactics.leagueoflegends.com.
- **Identity V**: không có API, phải đọc HTML trang tin. Đây là nguồn yếu nhất, nên cho phép thêm tay qua `data/manual.json`.
- **Steam**: API appdetails với cc=vn, lấy giá VND và % giảm. Tin tức qua ISteamNews/GetNewsForApp.
- **Leak và beta**: nguồn cộng đồng, gắn `src:"community"`. Không bao giờ ghi leak thành chính thức. Giai đoạn 2: Sonnet tóm tắt các bài tổng hợp từ r/Genshin_Impact_Leaks, r/ZZZ_Leaks, r/WutheringWavesLeaks.

## Dùng AI ở đâu (Claude Haiku 5.5, `claude-haiku-5-5`)

- **Xác thực: dùng hạn mức gói Claude của Astera, không dùng API key trả theo lượng.** Chạy `claude setup-token` trên máy để tạo token OAuth có hạn 1 năm, lưu vào GitHub Secrets `CLAUDE_CODE_OAUTH_TOKEN`. Trong Action, cài Claude Code CLI rồi gọi `claude -p "<prompt>" --model claude-haiku-5-5 --output-format json` (hoặc dùng Agent SDK với cùng token). Không đặt đồng thời `ANTHROPIC_API_KEY`. Phương án dự phòng: API key với $5 credit.
- Lượt chạy trong Action ăn chung hạn mức với lúc Astera chat. Vì vậy chỉ gọi AI khi có bài mới, dùng Haiku, và giới hạn số bài mỗi lần chạy.
- Chỉ gọi với bài **mới**, so hash trong state.json để không xử lý lại.
- Việc của Haiku:
  - Từ nội dung bài, trích xuất JSON có cấu trúc: banner (featured, fourStar, weapon, phase, start, end), event (title, reward, start, end), code.
  - Viết title và summary tiếng Việt cho bảng tin.
- Giữ mỗi prompt dưới 100K token: Haiku 5.5 tính giá gấp 5 lần khi prompt vượt mức này.
- Dùng structured output hoặc tool để ép JSON đúng schema. Validate trước khi gộp.

### Đảm bảo chất lượng (Astera đã duyệt)

1. **Ngày giờ và luật lịch dự đoán do code tính, không giao cho AI.** Code đổi múi giờ, tính phase 21 ngày, độ dài version và các mục dự đoán. AI chỉ trả về chuỗi ngày đúng như trong bài.
2. **Haiku chỉ bóc tách và tóm tắt. Code kiểm tra kết quả trước khi lưu:**
   - ngày ISO hợp lệ và start < end;
   - các phase banner không chồng nhau;
   - đủ các trường bắt buộc (featured với banner, reward với event);
   - game và kind đúng giá trị cho phép.
   Haiku trả lỗi thì gọi lại đúng bài đó bằng Sonnet (`claude-sonnet-5-5`). Sonnet vẫn lỗi thì bỏ qua bài, ghi vào log và báo qua Telegram.
3. **Leak, beta và nhân vật sắp ra dùng Sonnet**, chạy 1–2 lần/tuần trong workflow riêng `leaks.yml`. Gắn `src:"community"`, status là "beta" hoặc "leak". Không bao giờ ghi thành "official".
4. **Test trước khi chốt model.** Làm script `crawler/eval/` lấy 5–8 bài thật: thông báo banner Genshin 7.3, overview event ZZZ 3.4, thông báo Convene WuWa, bài Starsea Call của Petit Planet, maintenance IDV. Cho Haiku và Sonnet cùng chạy, so với đáp án viết tay. Haiku sai ở trường quan trọng (tên, ngày, phần thưởng) thì dùng Sonnet cho phần bóc tách. Gửi bảng so sánh cho Astera xem trước khi chốt.

## Luật nghiệp vụ (giữ nguyên từ bản artifact)

- Có đủ schema `items` / `codes` / `upcoming` như feed mẫu.
- Mỗi event là một item riêng, có reward. Mỗi game luôn có item patch cho phiên bản hiện tại và phiên bản kế tiếp.
- Luật lịch dự đoán (đánh dấu `predicted:true` cho tới khi có thông báo chính thức):
  - Genshin/ZZZ: phiên bản 42 ngày, bắt đầu thứ Tư, 2 phase × 21 ngày.
  - WuWa: thường thứ Năm, 35–42 ngày. Riêng bản 4.0 ra thứ Ba 22/12/2026.
  - IDV: mùa kéo dài 60–70 ngày.
  - TFT: theo lịch patch chính thức.
  - Beta: HoYoverse bắt đầu beta đúng ngày ra phiên bản trước; Kuro bắt đầu beta khoảng 3–4 tuần trước phiên bản.
- Múi giờ: lưu ISO +07:00. Giờ server UTC+8 thì trừ 1 tiếng.
- Gộp dữ liệu: giữ item cũ, cập nhật item xác nhận lại, thay item dự đoán bằng item chính thức khi có. Bỏ item đã kết thúc quá 2 ngày. Nguồn của game nào lỗi thì giữ nguyên dữ liệu cũ của game đó.

## Thông báo Telegram (chỉ gửi khi có thứ mới)

- Event có quà miễn phí hết hạn trong 48h.
- Banner có nhân vật trong danh sách starred mở trong 3 ngày tới.
- Code mới.
- Game trong wishlist giảm từ ngưỡng trở lên (mặc định 30%). Nếu không game nào đạt ngưỡng nhưng có game đang sale, báo game giảm sâu nhất kèm "và N game khác".
- Tin offline lớn.
- Nhân vật mới được xác nhận, có trong beta, bị leak, hoặc có ngày ra phiên bản mới.
- Khi crawler lỗi: báo game nào lỗi.

Cách lập bot: tạo qua @BotFather để lấy token, rồi lấy chat_id. Lưu vào GitHub Secrets `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`.

## Giao diện (PWA)

- Port nguyên giao diện Gacha Radar hiện tại:
  - 4 tab: Hôm nay, Lịch, Banner, Offline.
  - Lịch Gantt cuộn ngang: hiển thị 14, 30 (mặc định) hoặc 60 ngày, xếp làn, các banner liên tiếp nằm cùng dòng, dòng banner đứng trước dòng event.
  - Mục "Nhân vật sắp ra" có nhãn trạng thái.
  - Bảng màu và màu riêng của từng game giữ như cũ.
- Thay `window.claude.use('db')` bằng `fetch('data/feed.json')`, có cache offline bằng service worker.
- Mới so với bản artifact: **hiện ảnh banner và nhân vật chính thức**. Đây là thứ artifact không làm được.
- Lưu cài đặt cá nhân (starred, wishlist, newsGames) trong `data/prefs.json` để crawler cũng đọc được. Sửa trên điện thoại bằng một form gửi qua GitHub API, hoặc sửa thẳng file. Giai đoạn 1 sửa file là đủ.
- Theo nguyên tắc của Astera: thay đổi thiết kế phải làm bản xem trước để chị duyệt rồi mới đưa lên bản chính.

## Thứ tự làm

1. Tạo repo, copy giao diện hiện tại vào `web/` cùng feed mẫu. Deploy lên GitHub Pages, kiểm tra trên điện thoại.
2. Viết crawler HoYoLAB (gi, zzz, pp) và Steam. Action chạy được, có ghi log.
3. Chạy eval Haiku và Sonnet (mục "Đảm bảo chất lượng" ở trên), Astera chốt model. Sau đó thêm phần bóc tách và tóm tắt, kiểm tra kết quả, gọi Sonnet khi Haiku lỗi, rồi gộp vào feed.json.
4. Gửi thông báo Telegram.
5. Thêm WuWa, TFT, IDV.
6. Giai đoạn 2: ảnh, leak và beta, sửa prefs ngay trên app.
7. Khi bản web chạy ổn định 1 tuần thì tắt scheduled task Gacha Radar trên claude.ai.

## Việc Astera cần tự làm

- Tạo bot Telegram qua @BotFather, lấy token và chat_id.
- Chạy `claude setup-token` trên máy (đăng nhập bằng tài khoản gói Claude), copy token vào GitHub Secrets `CLAUDE_CODE_OAUTH_TOKEN`. Token có hạn 1 năm.
- Bật GitHub Pages cho repo.
