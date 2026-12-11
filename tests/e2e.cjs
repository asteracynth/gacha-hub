// End-to-end test of the PWA with a mocked GitHub API.
// Run: node scripts/check-data.mjs && mkdir -p _site && cp -r web/. _site/ && cp -r data _site/data && python3 -m http.server -d _site 8765 &
//      BASE=http://localhost:8765 node tests/e2e.cjs
const {chromium}=require("playwright");
const BASE=process.env.BASE||"http://localhost:8765";
(async()=>{
const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:412,height:915},timezoneId:'Asia/Ho_Chi_Minh'});const p=await ctx.newPage();
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts|ERR_|status of 4/.test(m.text()))errs.push(m.text())});
// fake GitHub: a prefs file in memory
const dispatched=[];
let prefs={starred:[],wishlist:[{name:'inZOI',threshold:30}],newsGames:['Stardew Valley','Graveyard Keeper 2'],taste:'x'},push={subscriptions:[]},sha=1,puts=[];
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64');
await ctx.route('https://api.github.com/**',async r=>{const u=r.request().url(),m=r.request().method();
 if(/\/repos\/asteracynth\/gacha-hub$/.test(u))return r.fulfill({json:{permissions:{push:true}}});
 // redeem workflow: dispatch accepted, the run is already finished, the result file is read back
 if(/redeem\.yml\/dispatches$/.test(u)){dispatched.push(JSON.parse(r.request().postData()));return r.fulfill({status:204,body:''})}
 if(/redeem\.yml\/runs/.test(u))return r.fulfill({json:{workflow_runs:[{status:'completed',conclusion:'success',created_at:new Date().toISOString()}]}});
 if(/contents\/data\/redeemed\.json/.test(u))return r.fulfill({json:{content:enc({updatedAt:null,cookieStatus:'ok',daily:{gi:{date:'2000-01-01',status:'claimed'}},codes:{}})}});
 const isPush=false;
 if(m==='GET')return r.fulfill({json:{content:enc(isPush?push:prefs),sha:String(sha)}});
 if(m==='PUT'){const body=JSON.parse(r.request().postData());const d=JSON.parse(Buffer.from(body.content,'base64').toString());if(isPush)push=d;else prefs=d;sha++;puts.push(body.message);return r.fulfill({json:{content:{sha:String(sha)}}})}
 r.fulfill({status:404,json:{}})});
const ok=(name,cond)=>console.log((cond?'ĐẠT ':'LỖI ')+name);
const tabs=['today','calendar','chars','games','offline'];
for(const t of tabs){await p.goto(BASE+'/#'+t);await p.waitForTimeout(700);ok(`tab ${t} hiển thị, không tràn ngang`,await p.evaluate(()=>document.documentElement.scrollWidth<=412)&&(await p.textContent('main')).length>200);}
// no token: editing hidden
await p.goto(BASE+'/#offline');await p.waitForTimeout(500);
ok('chưa có token: hiện lời nhắc, ẩn nút sửa',(await p.locator('.offline-note').count())===1&&(await p.locator('#wadd').count())===0);
// settings: save token
await p.click('[data-settings]');await p.fill('#tok','github_pat_test');await p.click('[data-toksave]');await p.waitForTimeout(400);
ok('lưu token và kiểm tra quyền',(await p.textContent('#tokmsg')).includes('dùng được'));
await p.click('[data-close]');await p.waitForTimeout(300);
// wishlist add
await p.fill('#waddn','Hades II');await p.click('#wadd button');await p.waitForTimeout(600);
ok('thêm wishlist ghi vào prefs.json',prefs.wishlist.some(w=>w.name==='Hades II'));
ok('màn hình hiện thông báo đã lưu',(await p.textContent('main')).includes('Đã thêm Hades II'));
// threshold
await p.selectOption('#th0','50');await p.waitForTimeout(600);
ok('đổi ngưỡng giảm giá inZOI thành 50%',prefs.wishlist.find(w=>w.name==='inZOI').threshold===50);
// remove
await p.click('[data-wrm="1"]');await p.waitForTimeout(600);
ok('bỏ Hades II khỏi wishlist',!prefs.wishlist.some(w=>w.name==='Hades II'));
// news games
await p.click('[data-nrm="0"]');await p.waitForTimeout(600);
ok('bỏ theo dõi tin Stardew Valley',!prefs.newsGames.includes('Stardew Valley'));
await p.click('[data-nadd]');await p.fill('#nadd','Hollow Knight: Silksong');await p.click('[data-naddok]');await p.waitForTimeout(600);
ok('thêm theo dõi tin game mới',prefs.newsGames.includes('Hollow Knight: Silksong'));
// banners and game page
await p.goto(BASE+'/#chars');await p.waitForTimeout(500);await p.click('[data-ctab=live]');await p.waitForTimeout(300);
ok('banner đang chạy hiện trọn ảnh hoặc ảnh nhân vật',(await p.locator('.bcard').count())>0);
await p.goto(BASE+'/#games');await p.waitForTimeout(500);
ok('trang game có biểu tượng chọn game và danh sách sự kiện',(await p.locator('.gi').count())===7&&(await p.locator('.evr').count())>0);
// star a character -> shared prefs
await p.goto(BASE+'/#chars');await p.waitForTimeout(700);
await p.click('[data-ctab=soon]');await p.waitForTimeout(300);
const first=await p.locator('.ch .nm').first().textContent();
await p.locator('[data-star]').first().click();await p.waitForTimeout(700);
ok(`theo dõi "${first}" ghi vào prefs.starred`,prefs.starred.includes(first.trim()));
await p.goto(BASE+'/#today');await p.waitForTimeout(700);
ok('nhân vật hiện ở "Nhân vật đang chờ"',(await p.locator('.wait').count())>=1);
await p.locator('.wait').first().click();await p.waitForTimeout(400);
ok('bảng kế hoạch tích lượt mở, có ước tính',(await p.textContent('#plb')).includes('lượt'));
await p.click('[data-spend^="gi:card"]').catch(()=>{});await p.waitForTimeout(300);
await p.locator('#sheet [data-star]').click();await p.waitForTimeout(700);
ok('bỏ theo dõi xoá khỏi prefs.starred',!prefs.starred.includes(first.trim()));
// calendar sticky header + label follow
await p.goto(BASE+'/#calendar');await p.waitForTimeout(800);
await p.evaluate(()=>{window.scrollBy(0,1200);const g=document.getElementById('gw');g.scrollLeft=400;g.dispatchEvent(new Event('scroll'))});await p.waitForTimeout(300);
ok('hàng ngày tháng dính trên cùng khi kéo xuống',await p.evaluate(()=>Math.abs(document.querySelector('.thwrap').getBoundingClientRect().top)<2));
ok('hàng ngày tháng chạy theo khi kéo ngang',await p.evaluate(()=>document.getElementById('th').style.transform.includes('-400')));
// calendar: every bar keeps its name inside
ok('tên event nằm ngay trên thanh, chữ không tràn khỏi lịch',(await p.locator('.gl2').count())>0&&await p.evaluate(()=>[...document.querySelectorAll('.gl2')].every(l=>l.scrollWidth<=l.clientWidth+1)));
ok('ảnh trên thanh phủ kín thanh, ghép cặp chia đều',await p.evaluate(()=>[...document.querySelectorAll('.gb2.art')].every(b=>{const s=[...b.querySelectorAll('.seg')];const w=s.reduce((a,x)=>a+x.getBoundingClientRect().width,0);return Math.abs(w-b.getBoundingClientRect().width)<2})));
// item sheet
await p.locator('.gl2').first().click();await p.waitForTimeout(300);
ok('chạm thanh lịch mở chi tiết',await p.evaluate(()=>document.getElementById('dlg').open));
await p.click('[data-close]');
// daily check, claim, copy
await p.goto(BASE+'/#today');await p.waitForTimeout(600);
ok('đồng hồ reset ngày chạy',/^\d\d:\d\d:\d\d$/.test(await p.textContent('#rclock')));
const open0=await p.locator('section > .codes .cc').count(),used0=await p.locator('.usedc .cc').count();
ok('điểm danh hiện thẻ riêng cho từng game, có phần thưởng',(await p.locator('.stamps .st').count())>=1&&(await p.locator('.stamps .st .rw').first().textContent()).length>2);
ok('code khác server nằm ở mục riêng, không tính là cần nhập',(await p.locator('.usedc summary').allTextContents()).some(t=>/Không dùng được/.test(t)));
if(open0){await p.locator('section > .codes [data-used]').first().click();await p.waitForTimeout(200);
ok('code đã nhập chuyển xuống mục gấp lại',(await p.locator('.usedc .cc').count())===used0+1&&(await p.locator('section > .codes .cc').count())===open0-1);}
ok('mã code dài không bị bẻ giữa chữ',await p.evaluate(()=>[...document.querySelectorAll('.cc .code')].every(e=>e.getBoundingClientRect().height<40)));
// run now from the app: dispatch, progress, result read back
await p.click('[data-redeem-open]');await p.waitForTimeout(300);
ok('hộp thoại nhập code mở',await p.evaluate(()=>document.getElementById('dlg').open));
await p.click('[data-redeem-run]');await p.waitForTimeout(7500);
ok('gửi lệnh chạy cho cả 4 game, có điểm danh',dispatched.length===1&&dispatched[0].inputs.games==='pp,gi,zzz,hsr'&&dispatched[0].inputs.run_daily==='true');
ok('thanh tiến trình báo xong và nạp lại kết quả',(await p.textContent('#rdprog')).includes('Đã cập nhật'));
await p.fill('#rdc','test123');await p.selectOption('#rdg','zzz');await p.click('[data-redeem-one]');await p.waitForTimeout(400);
ok('nhập riêng một code: chỉ code đó, không điểm danh',dispatched.length===2&&dispatched[1].inputs.code==='TEST123'&&dispatched[1].inputs.games==='zzz'&&dispatched[1].inputs.run_daily==='false');
await p.click('[data-close]');
if(await p.locator('[data-claim]').count()){await p.locator('[data-claim]').first().click();await p.waitForTimeout(200);ok('đánh dấu đã nhận quà',(await p.locator('.ticket.done').count())>=1);}
// offline mode
await p.reload();await p.waitForTimeout(800);await ctx.setOffline(true);await p.goto(BASE+'/#today').catch(()=>{});await p.waitForTimeout(800);
ok('mất mạng vẫn mở được app với dữ liệu đã lưu',(await p.textContent('body')).includes('Hôm nay'));
await ctx.setOffline(false);
console.log('Ghi lên GitHub:',puts.length,'lần');console.log('Lỗi JS:',errs.length?errs:'không có');
await b.close();})();
