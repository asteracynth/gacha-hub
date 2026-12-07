# Gacha Radar Web — kế hoạch v2

> v2 (06/12/2026), viết lại sau buổi brainstorm với Astera. v1 vẫn xem được trong lịch sử git (commit `9e4f4d2`).
> Repo: `asteracynth/gacha-hub` (public). Artifact cũ: slug `298d050f-07eb-4465-bd2f-1f910deaa402`.

## 1. Vấn đề cần giải quyết

Bản artifact hiện tại có giao diện ổn, nhưng **chưa dùng được thật**. Lý do:

1. **Dữ liệu thiếu và sai.** Scheduled task AI không đọc được trang dựng bằng JS, nên lấy thiếu nội dung, rồi lại đi tổng hợp từ nguồn phụ.
2. **Không có ảnh.** Không tải và lưu được ảnh banner, nhân vật, event.
3. **Không có danh sách nhân vật sắp ra đầy đủ**, nên không đánh dấu sao được. Tính năng "Nhân vật chị chờ" chưa bao giờ hoạt động.

**Thước đo thành công (North Star):** Astera mở app và tin dữ liệu. Không lỡ quà, code hay banner nào vì app thiếu tin.

## 2. Việc app phải làm (theo thứ tự ưu tiên)

Khi mở app, Astera muốn biết:

- **A. Hôm nay có gì sắp hết hạn hoặc cần nhận:** event có quà, code, endgame sắp reset, nhắc việc hằng ngày/tuần.
- **B. Nhân vật mình chờ khi nào ra:** danh sách nhân vật sắp ra có ảnh; ước tính tích được bao nhiêu lượt quay tới lúc đó.
- **C. Tổng quan lịch cả tháng:** phiên bản, banner, event, endgame lặp lại, livestream.
- **D. Thông tin game:** mỗi game một trang riêng, gồm phiên bản hiện tại và kế tiếp, lịch livestream, các chế độ endgame và ngày reset, code còn hạn.

**Không làm:**
- Telegram.
- Google Calendar/.ics.
- Cập nhật 2–3 giờ một lần.

Phần Offline (giá Steam theo wishlist, tin game offline, gợi ý game) **vẫn cần**, nhưng làm ở giai đoạn sau.

## 3. Kiến trúc

```
asteracynth/gacha-hub (public)
├─ .github/workflows/
│   ├─ crawl.yml        1 lần/ngày (sáng sớm giờ VN) + các lần chạy thêm vào ngày có livestream
│   └─ pages.yml        deploy web/ + data/ lên GitHub Pages
├─ crawler/             Node + TypeScript
│   ├─ sources/         mỗi nguồn một file; trả về dữ liệu thô + trạng thái ok/lỗi
│   ├─ browser.ts       Playwright (Chromium) cho trang dựng bằng JS
│   ├─ images.ts        tải ảnh, resize/nén sang WebP → data/img/, chỉ tải ảnh mới
│   ├─ ai/extract.ts    Haiku bóc tách + tóm tắt; Sonnet chạy lại khi Haiku lỗi
│   ├─ rules/           lịch dự đoán, endgame lặp lại, lịch livestream (code tính, không dùng AI)
│   ├─ validate.ts      kiểm tra schema, ngày giờ, phase
│   ├─ merge.ts         gộp dữ liệu, giữ dữ liệu cũ khi nguồn lỗi
│   └─ health.ts        báo cáo độ phủ cho từng game → data/health.json
├─ data/
│   ├─ feed.json  upcoming.json  offline.json  health.json  state.json
│   ├─ prefs.json       starred, wishlist, newsGames (giai đoạn đầu sửa thẳng file)
│   ├─ rules/recurring.json   chu kỳ endgame, điểm danh, boss tuần của từng game
│   └─ img/             ảnh đã tối ưu
└─ web/                 PWA tĩnh (HTML/CSS/JS thuần, không cần bước build), service worker cache offline
```

**Lý do chọn crawler bằng code thay vì để agent AI tự lướt web:** Playwright đọc được trang dựng bằng JS, và code tải được ảnh vào repo. Đây đúng là 2 lỗi của bản artifact. AI chỉ còn làm phần đọc hiểu nội dung bài viết.

## 4. Nguồn dữ liệu, chia theo tầng tin cậy

| Tầng | Ghi `src` là | Nguồn | Dùng cho |
|---|---|---|---|
| 1. Chính thức | `official` | HoYoLAB (gi 2, zzz 8, pp 10), Kuro JSON (ww), Riot (tft), trang tin IDV, Steam API | phiên bản, banner, event, code, ảnh chính thức |
| 2. Cộng đồng uy tín | `wiki` | wiki Fandom của từng game (MediaWiki API: trang event, banner, code kèm hạn, ảnh), các trang tin game lớn | lấp chỗ trống, hạn code, endgame |
| 3. Leak/beta | `community` | các trang datamine và subreddit leak lớn | nhân vật sắp ra; luôn gắn nhãn "leak/beta", không bao giờ ghi thành "official" |

- Tầng 1 thắng tầng 2, tầng 2 thắng tầng 3. Mỗi item lưu `url` nguồn để mở "đọc bài gốc".
- **Bước 0 bắt buộc: kiểm tra nguồn (source spike).** Chạy thử trong Action với từng nguồn, xem có lấy được dữ liệu và ảnh không, rồi ghi lại độ phủ. Chưa chọn nguồn nào trước khi có kết quả này.

## 5. AI (giữ như v1, bỏ Telegram)

- Xác thực bằng `CLAUDE_CODE_OAUTH_TOKEN` (từ `claude setup-token`), gọi `claude -p … --model claude-haiku-5-5 --output-format json`. Phương án dự phòng: API key với $5 credit.
- Chỉ xử lý **bài mới** (so hash trong `state.json`). Mỗi prompt dưới 100K token. Giới hạn số bài mỗi lần chạy.
- AI chỉ bóc tách và tóm tắt tiếng Việt. **Ngày giờ, phase và lịch dự đoán do code tính.**
- Kiểm tra kết quả: ngày ISO hợp lệ, start < end, các phase không chồng nhau, đủ trường bắt buộc, game và kind hợp lệ. Haiku lỗi thì chạy lại bằng Sonnet. Sonnet vẫn lỗi thì bỏ qua bài và ghi vào `health.json`, hiện trong app.
- Làm eval Haiku và Sonnet trên 5–8 bài thật trước khi chốt model (giữ như v1). Astera duyệt bảng so sánh.

## 6. Luật nghiệp vụ

Giữ nguyên từ v1:
- Schema `items` / `codes` / `upcoming`.
- Mỗi event là một item riêng, có reward. Mỗi game luôn có item patch cho phiên bản hiện tại và phiên bản kế tiếp.
- Luật dự đoán:
  - gi/zzz: phiên bản 42 ngày, bắt đầu thứ Tư, 2 phase × 21 ngày.
  - ww: thường thứ Năm, 35–42 ngày; riêng bản 4.0 ra thứ Ba 22/12/2026.
  - idv: mùa 60–70 ngày.
  - tft: theo lịch patch chính thức.
  - Beta: HoYoverse bắt đầu beta đúng ngày ra phiên bản trước; Kuro bắt đầu khoảng 3–4 tuần trước phiên bản.
- Lưu giờ ISO +07:00.
- Gộp dữ liệu: giữ item cũ, thay item dự đoán bằng item chính thức khi có, bỏ item kết thúc quá 2 ngày. Nguồn lỗi thì giữ dữ liệu cũ của game đó.

Mới trong v2:
- **Endgame lặp lại** (`kind:"endgame"`): sinh tự động từ `rules/recurring.json`, gồm Spiral Abyss, Imaginarium Theater, Shiyu Defense, Deadly Assault, Tower of Adversity… Chu kỳ thật phải xác minh bằng nguồn trong bước 0. Có nhãn "lặp lại".
- **Livestream** (`kind:"livestream"`): dự đoán từ ngày ra phiên bản (khoảng cách cụ thể xác minh ở bước 0), sau đó thay bằng ngày chính thức. Vào ngày livestream, crawler chạy thêm để bắt code.
- **Code:** luôn có `expires` dạng ISO nếu nguồn có. Code livestream không có hạn rõ thì mặc định là 3 ngày, ghi `expiresGuess:true`.
- **Nhân vật sắp ra** (`upcoming`): có `img`, `element`/`role` nếu có, `status` (official/beta/leak), `version`, `src`. Khi một nhân vật lên banner, `upcoming` tự nối sang `items`.

## 7. Thông báo (không dùng Telegram)

- **Giai đoạn đầu:** thông báo ngay trong app. Màn "Hôm nay" tự xếp thứ tự ưu tiên, và có huy hiệu "Mới từ lần mở trước".
- **Giai đoạn sau, tuỳ chọn:** Web Push. Trên iPhone, Web Push chỉ hoạt động khi đã thêm app vào màn hình chính (iOS 16.4 trở lên), và cần một máy chủ nhỏ để gửi push. Quyết định sau.

## 8. Giao diện

- Giữ tinh thần đã duyệt: tông ấm, vui, "vé gacha"; bảng màu và màu riêng của từng game; Baloo 2 + Lexend. **Thiết kế lại UX** theo các việc A–D, có bản xem trước để Astera duyệt trước khi code.
- Thêm ảnh banner và nhân vật, trang chi tiết từng game, danh sách nhân vật sắp ra kèm ảnh và nút sao, kế hoạch tích lượt quay, "Dọn quà" có nút đánh dấu "đã nhận" (lưu trên máy), và trạng thái dữ liệu theo từng game (lấy từ `health.json`).
- Nguyên tắc: mọi thay đổi thiết kế đều có bản xem trước để Astera duyệt rồi mới đưa lên bản chính.

## 9. Thứ tự làm

0. **Song song:**
   - (a) Bản xem trước giao diện mới, Astera duyệt.
   - (b) Kiểm tra nguồn: workflow chạy thử từng nguồn, lưu dữ liệu thô và báo độ phủ.
1. **Bộ khung web:** giao diện đã duyệt cùng dữ liệu mẫu (chuyển từ artifact), PWA và service worker, deploy lên GitHub Pages, kiểm tra trên điện thoại.
2. **Crawler HoYoLAB** (gi, zzz, pp): bài viết, ảnh, code, lịch livestream. Có log và `health.json`.
3. **Eval Haiku/Sonnet**, Astera chốt model. Sau đó làm phần bóc tách, kiểm tra, gộp dữ liệu.
4. **WuWa, TFT, IDV**, endgame lặp lại, danh sách nhân vật sắp ra (tầng 2–3).
5. **Tính năng mới:** kế hoạch tích lượt quay (nhiệm vụ ngày, quà event, endgame; tuỳ chọn thẻ tháng và battle pass), nhắc việc hằng ngày/tuần, Dọn quà, trang game.
6. **Offline:** Steam (giá VND), tin game offline, gợi ý game.
7. Giai đoạn sau: sửa prefs ngay trên app, Web Push.
8. Bản web chạy ổn 1 tuần thì tắt scheduled task trên claude.ai.

## 10. Việc Astera cần làm

- Chuyển repo sang public. Bật Pages: Settings → Pages → Source: GitHub Actions.
- Chạy `claude setup-token`, lưu token vào Secret `CLAUDE_CODE_OAUTH_TOKEN` (cần từ bước 3).
- Duyệt bản xem trước giao diện và bảng eval model.

## 11. Quyết định đã chốt (06/12/2026)

- Astera duyệt plan v2 và bản xem trước giao diện (`design/preview-v2/`). 5 tab ở thanh dưới là ổn.
- Kế hoạch tích lượt: app tự tính từ nhiệm vụ hằng ngày, quà event miễn phí chưa nhận và endgame (thưởng tối đa mỗi chu kỳ). Có công tắc thẻ tháng và battle pass cho từng game. Số liệu thu nhập lưu trong `data/rules/income.json` và xác minh ở bước 0.
- Không có bước nhập tay: mọi dữ liệu phải tự động từ nguồn. Không dùng `manual.json`. Nguồn nào thiếu thì báo trong trạng thái dữ liệu của game, không yêu cầu Astera bổ sung.
- Identity V: chỉ theo dõi mùa (phiên bản) và event. Không có banner (tinh hoa chạy cả mùa) và không theo dõi nhân vật.
- Ảnh: art phiên bản và banner giữ độ rộng 1280px, hiển thị đúng tỉ lệ gốc, không cắt. Ảnh nhân vật dùng splash art hoặc ảnh toàn thân trên wiki, không dùng ảnh drip có chữ.
- Văn phong: trung tính, không xưng hô ("Nhân vật đang chờ", không dùng "chị").
- Lịch Gantt luôn hiển thị 2 tháng (3 ngày trước hôm nay + 60 ngày tới), cuộn ngang, không có nút chọn khoảng thời gian.

## 12. Tiến độ

- **Bước 1 xong (06/12/2026):**
  - `web/` là PWA dựng từ bản xem trước đã duyệt, đọc dữ liệu từ `data/*.json`.
  - Service worker: giao diện ưu tiên lấy từ cache; dữ liệu ưu tiên lấy từ mạng, mất mạng thì dùng bản đã lưu.
  - `data/` chứa dữ liệu chuyển từ artifact. Endgame và livestream đang là mẫu (`src:"sample"`).
  - `scripts/check-data.mjs` kiểm tra dữ liệu trước mỗi lần deploy.
  - `pages.yml` tự deploy lên GitHub Pages.
  - Trạng thái riêng của máy (đã nhận, đã nhập code, điểm danh, sao, lượt quay, thẻ tháng/battle pass) lưu trong localStorage.
- **Bước 0b xong (06/12/2026):** 31/35 nguồn truy cập được, báo cáo ở `reports/source-spike/report.md`. Nguồn đã chốt:
  - gi, zzz: API thông báo trong game (có giờ bắt đầu/kết thúc, ảnh banner; giờ theo server UTC+8) + bài HoYoLAB.
  - pp: bài HoYoLAB (ngày event nằm trong nội dung, cần AI ở bước 3).
  - ww: JSON chính thức của Kuro (nội dung đầy đủ, chưa thấy trường ảnh).
  - tft: trang tin game-updates của Riot (trang patch schedule cũ đã 404).
  - idv: wiki Identity V; thử thêm trang chính thức ở bước 5. Không nhập tay.
  - Nhân vật sắp ra: wiki (tầng 2), tải ảnh kèm Referer. hakush.in không kết nối được, Reddit chặn Actions.
  - Steam: appdetails `cc=vn` trả giá VND.
- **Bước 2 xong (06/12/2026):** `crawler/` (Node), workflow `crawl.yml` chạy 05:17 giờ VN mỗi ngày rồi tự deploy.
  - gi, zzz: API thông báo trong game. Giờ thật lấy từ đoạn "Duration" trong nội dung bài (giờ server UTC+8); giờ trong danh sách đổi theo trường `timezone` mà API trả về.
  - pp: bài HoYoLAB, đọc nội dung từ `structured_content` (Quill delta).
  - Code: wiki gi/zzz, có hạn (UTC). Code cũ không rõ hạn quá 120 ngày thì bỏ.
  - Steam: giá VND và tin chính thức.
  - Ảnh chính thức được tải một lần, nén WebP 720px vào `data/img/` (~1 MB).
  - Bỏ qua: Miliastra Wonderland, creator contest, kênh cố định, thông báo tổng "Limited-Time Channels" của ZZZ.
  - Còn thiếu (để bước 3 lo bằng AI): phần thưởng của nhiều event (nằm trong bảng/ảnh), banner ZZZ, tiêu đề tiếng Việt, event chỉ có ngày bắt đầu.
- **Sửa sau góp ý 06/12:**
  - Lịch: nhãn được đo độ rộng và nằm gọn trong thanh, dài quá thì có "…"; vạch hôm nay nằm sau thanh; dấu livestream nằm đè lên thanh phiên bản.
  - Banner ZZZ đọc từ thông báo "Limited-Time Channels" (bản 3.4: Sunbringer, Robin, 2 kênh vũ khí chạy cả phiên bản). Danh sách banner chính thức thay mọi banner cũ trùng thời gian.
  - Ảnh nhân vật sắp ra và ảnh banner không kèm art lấy từ wiki (có Referer).
  - Art phiên bản lấy từ banner thông báo cập nhật hoặc ảnh bìa bài HoYoLAB của phiên bản đó, hiện ở đầu trang Game.
- **Tên tiếng Việt chính thức (06/12):** gi/zzz lấy tên từ API thông báo `lang=vi` (cùng `ann_id` với bản tiếng Anh; cấu trúc vẫn đọc từ bản tiếng Anh). pp ghép bài tiếng Anh (lấy ngày) với bài tiếng Việt cùng giờ đăng (lấy tên). Tên tiếng Anh giữ trong `titleEn`.
- **Lịch:** hàng ngày tháng dính ở đầu màn hình khi kéo xuống; tên thanh dài trượt theo khi kéo ngang.
- **Token AI:** `CLAUDE_CODE_OAUTH_TOKEN` đã có và gọi được Haiku 5.5 trong Actions (workflow `check.yml`).
- **Bước 3 (07/12/2026):** eval trên 8 bài thật (`reports/eval/report.md`): Haiku 96%, Sonnet 99%, đúng như nhau ở ngày giờ và số lượng quà; Haiku rẻ hơn ~14 lần. **Chốt: Haiku chính, Sonnet dự phòng.**
  - Phát hiện: thông báo trong game chỉ có icon quà, không có số lượng. Số Nguyên Thạch/Astrite lấy từ ảnh "Version X.Y Event Calendar" (HoYoLAB) và ảnh "Upcoming Events" (Kuro).
  - Hạn chế lỗi của Haiku: prompt chặt; Haiku chạy 2 lần độc lập, phải qua kiểm tra và khớp nhau ở tên, ngày, tiền tệ; không khớp thì Sonnet làm trọng tài; Sonnet cũng lỗi thì bỏ ảnh và báo trong `health.json`. Năm và giờ do code tính. Kết quả lưu theo mã băm ảnh (`data/ai-cache.json`), tối đa 4 ảnh mới mỗi lần chạy.
  - AI chỉ bổ sung: số lượng quà cho event đã có, và event chưa công bố (event bản sau). Tên tiếng Việt và giờ chính xác từ thông báo luôn thay mục do AI đọc.
- **Bước 5 (07/12/2026):**
  - WuWa (Kuro JSON, không có bản tiếng Việt nên tên giữ tiếng Anh): phiên bản từ "Patch Notes" và "Version Preview"; banner từ thông báo "Featured Convene" (chia theo câu "During the event, 5-Star …", vì tiêu đề một số phần nằm trong ảnh); event từ trang "Upcoming Events" (AI).
  - TFT: patch notes trên trang TFT + lịch patch năm của Riot (patch sau là dự đoán số).
  - Identity V: mùa ("Season N") và event ("Category:<năm> Events", trường `date=`) từ wiki. Trang tin chính thức không đọc được.
  - Endgame: chỉ Genshin, theo luật đã xác nhận (Abyss ngày 16, Theater ngày 1, 04:00 giờ server). ZZZ/WuWa chưa có nguồn ghi ngày mốc nên không hiển thị thay vì đoán.
  - Livestream: giờ chính thức từ bài "Special Program" trên HoYoLAB; chưa có thì dự đoán (gi/zzz 12 ngày, WuWa 8 ngày trước phiên bản).
  - Dữ liệu mẫu (`src:"sample"`) đã gỡ hết.
- **Hoàn thiện (07/12/2026):**
  - Offline: wishlist có ảnh, giá VND, ngưỡng giảm giá; bảng tin Steam; gợi ý game hằng tuần (Haiku đề xuất theo `prefs.taste`, Steam kiểm chứng, game không có trên Steam bị loại).
  - Sửa cài đặt trên app: GitHub token fine-grained lưu trên máy; wishlist, ngưỡng, game theo dõi tin, nhân vật đang chờ ghi vào `data/prefs.json`, mọi máy và crawler dùng chung.
  - Web Push: app đăng ký và lưu vào `data/push.json`; crawler gửi một thông báo tổng hợp mỗi sáng, mỗi tin chỉ báo một lần, chỉ đánh dấu khi đã gửi được. Cần secret `VAPID_PRIVATE_KEY`.
  - Kiểm thử: `tests/e2e.cjs` (25 bài, giả lập GitHub API) đều đạt.
- **Còn lại:** chạy song song 1 tuần rồi tắt scheduled task cũ trên claude.ai; tìm nguồn có ngày mốc cho endgame ZZZ/WuWa.
