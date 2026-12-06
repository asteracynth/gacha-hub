# Eval bóc tách bằng AI (bước 3)

Chạy lúc 2026-12-06T16:49:46.207Z. Mỗi bài gửi cả chữ lẫn ảnh. Chấm từng trường so với đáp án viết tay trong `gold.json`.

| Model | Đúng | Tỉ lệ | Thời gian | Chi phí tương đương |
|---|---|---|---|---|
| Haiku 5.5 | 79/82 | 96% | 128 giây | 0.026 $ |
| Sonnet 5.5 | 85/86 | 99% | 79 giây | 0.377 $ |

## Từng bài

| Bài | Haiku 5.5 | Sonnet 5.5 |
|---|---|---|
| Event Wish "Harmonious Abundance" - Boosted Drop Rate for "W | 5/6 | 5/5 |
| Stygian Onslaught Event: Disturbance-affected Ley Line chall | 6/6 | 6/6 |
| "Frames of Fierce Splendor" Event: Photography Challenge | 0/1 | 6/6 |
| "Special Visitor" Event Details | 5/5 | 5/5 |
| "Lost in a Theatrical Dream" Event Details | 6/6 | 6/6 |
| Version 7.3 Event Calendar | 31/32 | 31/32 |
| "A Letter to Planet Tenders" Event Details | 11/11 | 11/11 |
| Upcoming Events in Wuthering Waves Version 3.8 | 15/15 | 15/15 |

## Lỗi chi tiết

### gi-ann-21980 · Haiku 5.5: 5/6 (7.3 giây)
- ✗ không bịa sự kiện: cần `0`, model trả `1`

### gi-ann-21980 · Sonnet 5.5: 5/5 (5.0 giây)


### gi-ann-21168 · Haiku 5.5: 6/6 (15.8 giây)


### gi-ann-21168 · Sonnet 5.5: 6/6 (8.1 giây)


### gi-ann-21979 · Haiku 5.5: 0/1 (14.1 giây)
- ✗ sự kiện "Frames of Fierce Splendor": cần `có`, model trả `thiếu`

### gi-ann-21979 · Sonnet 5.5: 6/6 (9.9 giây)


### zzz-ann-1361 · Haiku 5.5: 5/5 (14.2 giây)


### zzz-ann-1361 · Sonnet 5.5: 5/5 (7.5 giây)


### zzz-ann-267 · Haiku 5.5: 6/6 (12.5 giây)


### zzz-ann-267 · Sonnet 5.5: 6/6 (7.9 giây)


### gi-post-47665080 · Haiku 5.5: 31/32 (24.1 giây)
- ✗   quà Primogem: cần `có`, model trả `thiếu`

### gi-post-47665080 · Sonnet 5.5: 31/32 (11.4 giây)
- ✗   quà Primogem: cần `có`, model trả `thiếu`

### pp-post-47653349 · Haiku 5.5: 11/11 (9.8 giây)


### pp-post-47653349 · Sonnet 5.5: 11/11 (9.5 giây)


### ww-article-5813 · Haiku 5.5: 15/15 (29.9 giây)


### ww-article-5813 · Sonnet 5.5: 15/15 (20.1 giây)

