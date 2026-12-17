import test from 'node:test';
import assert from 'node:assert/strict';
import { isPaidEvent, rewardOf } from '../../crawler/sources/hoyo-ann.mjs';

test('isPaidEvent flags outfit gacha, first-draw-free, paid currency exchange and shop events', () => {
  const paidCases = [
    // Real HSR outfit gacha (Vietnamese)
    [
      'Cosmic Aesthetics: Phantasia Showstage',
      '',
      'Chi Tiết Sự Kiện Rút Thời Trang "Mỹ Học Vũ Trụ - Sân Khấu Huyễn Lạc"',
      'Lần rút đầu tiên sẽ miễn phí, các lần rút sau cần tiêu hao "Thư Mời Thời Trang", số lượng tiêu hao sẽ tăng dần theo số lần rút. Ngọc Ánh Sao*100 có thể đổi Thư Mời Thời Trang*1. Tiêu hao tối đa Thư Mời Thời Trang*87.'
    ],
    // Real HSR outfit gacha (English)
    [
      'Cosmic Aesthetics: Phantasia Showstage',
      'The first draw is free. Subsequent draws will consume Fashion Invitations, and the number of Fashion Invitations consumed increases with each draw. Stellar Jade ×100 can be exchanged for Fashion Invitation ×1.',
      '',
      ''
    ],
    // Generic first-pull-free gacha wheel
    [
      'Starlight Wardrobe Event',
      'The first pull is free, while additional pulls require Wardrobe Tickets.',
      '',
      ''
    ],
    // Direct spending of pull currency per draw
    [
      'Lucky Accessory Wheel',
      'Spend 160 Polychromes per draw to obtain limited accessories.',
      '',
      ''
    ],
    // Purchasing draw tickets/invitations
    [
      'Festive Prize Wheel',
      'Players can purchase Event Invitations from the shop to draw rewards.',
      '',
      ''
    ],
    // Consuming pull tickets to participate
    [
      'Special Draw Campaign',
      'Use Star Rail Special Passes to draw limited cosmetics.',
      '',
      ''
    ],
    // Shop bundles, top-up and battle pass
    ['Adventurer\'s Booster Bundles', 'Limited-time 10% discount, purchase limit 3.', '', ''],
    ['Top-Up Bonus Event', 'Top up during the event to claim bonus rewards.', '', ''],
    ['Version 4.7 "Nameless Honor" Update', 'Unlock Nameless Glory to immediately receive Stellar Jade ×680.', '', '']
  ];

  for (const [title, text, viTitle, viText] of paidCases) {
    assert.equal(isPaidEvent(title, text, viTitle, viText), true, `expected paid for: ${title}`);
  }
});

test('isPaidEvent does not flag genuine free gameplay, login or web events', () => {
  const freeCases = [
    [
      'Where Kristall Roots Run Deep: Complete the Exploration Missions',
      'Complete the Exploration Missions Within the Specified Duration to Obtain an Additional Reward of Primogems ×400.',
      'Nơi Tinh Thạch Mọc Lên Như Rừng',
      'Hoàn thành nhiệm vụ thám hiểm trong thời gian quy định sẽ nhận được phần thưởng thêm: Nguyên Thạch ×400.'
    ],
    [
      'Gift of Odyssey',
      'Log in for 7 days during the event period to claim Star Rail Special Pass ×10.',
      'Món Quà Phiêu Lưu',
      'Đăng nhập tích lũy 7 ngày để nhận Vé Tinh Cầu Đặc Biệt*10.'
    ],
    [
      'Web Event "Winter Nears Its End" Now Online',
      'Complete daily missions to obtain Primogems ×20 and Supply Tickets. Use Supply Tickets to enter the prize draw for in-game items.',
      'Sự Kiện Web "Băng Giá Sắp Tan"',
      'Hoàn thành nhiệm vụ để nhận Nguyên Thạch và Phiếu Tiếp Tế. Phiếu Tiếp Tế dùng để quay thưởng nhận nhiều phần quà.'
    ],
    [
      'Stellar Shimmer',
      'Clear all combat stages to earn Stellar Jade ×500 and Tracks of Destiny ×1.',
      'Ánh Sao Rực Rỡ',
      'Vượt ải khiêu chiến để nhận Ngọc Ánh Sao và nguyên liệu.'
    ],
    [
      'Realm of the Strange',
      'During the event, successfully challenge Cavern of Corrosion to receive double Relic rewards.',
      'Vương Quốc Di Vật',
      'Khi khiêu chiến và vượt ải Hang Động Xâm Thực, có thể nhận thưởng x2.'
    ]
  ];

  for (const [title, text, viTitle, viText] of freeCases) {
    assert.equal(isPaidEvent(title, text, viTitle, viText), false, `expected free for: ${title}`);
  }
});

test('rewardOf skips currency costs/exchanges and extracts actual rewards', () => {
  assert.equal(rewardOf('Stellar Jade ×100 can be exchanged for Fashion Invitation ×1.'), '');
  assert.equal(rewardOf('Spend Primogems ×160 to draw once from the outfit pool.'), '');
  assert.equal(rewardOf('Costs Polychromes ×160 per pull.'), '');
  assert.equal(rewardOf('Duplicate purchases will have Stellar Jade ×680 refunded.'), '');

  assert.equal(rewardOf('Complete missions to obtain Primogems ×400.'), 'Primogem ×400');
  assert.equal(
    rewardOf('Log in for 7 days to claim Star Rail Special Passes ×10 and Stellar Jades ×300.'),
    'Star Rail Special Pass ×10, Stellar Jade ×300'
  );
});
