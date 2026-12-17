import test from 'node:test';
import assert from 'node:assert/strict';
import { rewardsOf } from '../../crawler/sources/gameta.mjs';

test('rewardsOf parses thousands separators, decimals, plain integers and items without quantity', () => {
  const html = [
    '<span class="evri" title="Xu Vàng"><img src="a.png"><i>×10.000</i></span>',
    '<span class="evri" title="Ngọc Sao"><img src="b.png"><i>×1,200</i></span>',
    '<span class="evri" title="Vé Quay"><img src="c.png"><i>×1.5</i></span>',
    '<span class="evri" title="Điểm Sự Kiện"><img src="d.png"><i>1.5</i></span>',
    '<span class="evri" title="Đá Quý"><img src="e.png"><i>×500</i></span>',
    '<span class="evri" title="Trang phục Giới Hạn"><img src="f.png"></span>',
    '<span class="evmore">+3</span>'
  ].join('\n');

  assert.deepEqual(rewardsOf(html), {
    list: [
      'Xu Vàng ×10.000',
      'Ngọc Sao ×1,200',
      'Vé Quay ×1.5',
      'Điểm Sự Kiện ×1.5',
      'Đá Quý ×500',
      'Trang phục Giới Hạn'
    ],
    more: 3
  });
});

test('rewardsOf handles mixed thousands+decimal formats and rejects malformed numbers', () => {
  const html = [
    '<span class="evri" title="Bạc"><i>×1,200.5</i></span>',
    '<span class="evri" title="Đồng"><i>×10.000,5</i></span>',
    '<span class="evri" title="Món Lỗi"><i>×1.2.3</i></span>'
  ].join('');

  assert.deepEqual(rewardsOf(html), {
    list: [
      'Bạc ×1,200.5',
      'Đồng ×10.000,5',
      'Món Lỗi'
    ],
    more: 0
  });
});
