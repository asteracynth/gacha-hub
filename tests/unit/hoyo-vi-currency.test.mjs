import test from 'node:test';
import assert from 'node:assert/strict';
import { PULL_CURRENCIES, PAID_CURRENCY_NAMES, CURRENCY_NAMES_VI } from '../../crawler/lib/currencies.mjs';
import { isPaidEvent } from '../../crawler/sources/hoyo-ann.mjs';

test('currencies.mjs exposes Vietnamese and paid currency names alongside English ones', () => {
  assert.equal(PULL_CURRENCIES.gi.currencyVi, 'Nguyên Thạch');
  assert.equal(PULL_CURRENCIES.hsr.currencyVi, 'Ngọc Ánh Sao');
  assert.equal(PULL_CURRENCIES.zzz.currencyVi, 'Film Màu');
  for (const name of ['Genesis Crystal', 'Oneiric Shard', 'Monochrome']) {
    assert.ok(PAID_CURRENCY_NAMES.includes(name), `missing paid currency ${name}`);
  }
  for (const vi of ['Ngọc Ánh Sao', 'Nguyên Thạch', 'Film Màu', 'Đá Sáng Thế', 'Mộng Ước Viễn Cổ']) {
    assert.ok(CURRENCY_NAMES_VI.includes(vi), `missing Vietnamese currency ${vi}`);
  }
});

test('isPaidEvent detects Vietnamese currency exchange phrases built from currencies.mjs', () => {
  for (const vi of ['Ngọc Ánh Sao ×100 có thể đổi lấy 1 vé rút.', 'Nguyên Thạch ×160 đổi lượt quay', 'Film Màu ×160 có thể đổi phiếu', 'Đá Sáng Thế ×300 đổi gói', 'Mộng Ước Viễn Cổ ×60 đổi vé']) {
    assert.equal(isPaidEvent('Event', '', 'Sự kiện', vi), true, `should detect paid: ${vi}`);
  }
  assert.equal(
    isPaidEvent('Combat Challenge', 'Complete stages to earn Stellar Jade ×500.', 'Thử Thách Chiến Đấu', 'Hoàn thành ải nhận Ngọc Ánh Sao ×500.'),
    false
  );
});
