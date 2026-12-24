// Rewards an official notice states in words. Texts are trimmed from real notices (December 2026).
import { test } from 'node:test';
import { carry } from '../../crawler/merge.mjs';
import assert from 'node:assert/strict';
import { statedReward } from '../../crawler/sources/event-rewards.mjs';
import { rewardOf, isPaidEvent } from '../../crawler/sources/hoyo-ann.mjs';
import { buildIdvOfficial } from '../../crawler/sources/idv-official.mjs';

test('currency amount written before the name (HSR Discord check-in)', () => {
  assert.equal(rewardOf('Important Reminder: Trailblazers who link their accounts for the first time will also receive an extra 30 Stellar Jades.'), 'Stellar Jade ×30');
});
test('Boopon is a ZZZ pull ticket', () => {
  assert.equal(rewardOf('During the "\'En-Nah\' Into Your Lap" event, players can log in for a total of 7 days to obtain Boopon ×10!'), 'Boopon ×10');
});
test('amounts tied to a purchase are not rewards', () => {
  assert.equal(rewardOf('Players who purchase the pack will receive 300 Polychromes.'), '');
  assert.equal(rewardOf('Top up once to get an extra 60 Stellar Jades.'), '');
  assert.equal(statedReward('Purchase Gnostic Chorus to obtain rewards, including Intertwined Fate and more.'), '');
  assert.equal(statedReward('REJECT’s exclusive Pet [RIRI] is now available in the Shop. Visitors can purchase it with Echoes.'), '');
});

test('named quest rewards in quotes (Genshin)', () => {
  assert.equal(statedReward('Complete "Palace Maid\'s Discipline" to obtain special quest rewards: "A Small Gift for Danica" and the Recipe "Berry Crumble Roll."'),
    'A Small Gift for Danica, Berry Crumble Roll');
});
test('the one named item before "and other rewards" (Star Rail)', () => {
  assert.equal(statedReward('Accept a commission from Astra Yao and find lost friends! Complete the Crisis Bounty to obtain the Trailblaze Fashion - Headwear "Awesome Jawsome" and other rewards!'),
    'Awesome Jawsome');
});
test('lists after "rewards, including" and a bracketed item (Identity V)', () => {
  assert.equal(statedReward('Complete daily check-ins and story chapters, and collect Wish Fruit to earn generous rewards, including your choice of one of two B-rarity Christmas Costumes, Event Portrait, Event Portrait Frame, Event Graffiti, and more!'),
    'one of two B-rarity Christmas Costumes, Event Portrait, Event Portrait Frame');
  assert.equal(statedReward('Complete event tasks to claim rewards, including [A-rarity Furniture] Singing Cactus, [B-rarity Furniture] Reindeer Balloon, [Graffiti] Wish Magic, Intimacy Points, Fragments, and more!'),
    'Singing Cactus, Reindeer Balloon, Wish Magic');
  assert.equal(statedReward('Share the event poster for the first time to receive [Graffiti] Let\'s Slide.'), 'Let\'s Slide');
});
test('pull currency comes first in a list', () => {
  assert.equal(statedReward('Take part to earn rewards, including Hero\'s Wit, Mora, and Primogems.'), 'Primogem, Hero\'s Wit, Mora');
});
test('vague or image-only texts give nothing', () => {
  for (const t of [
    '● Complete stage challenges to obtain the corresponding rewards.',
    'Accumulating commemorative ticket stubs will unlock corresponding rewards.',
    'Complete event tasks to get exclusive Character Day rewards!',
    'you can automatically claim the trial stage rewards on the stage clear screen.',
    '■ Event Rewards\nLimited-Time Rewards\nPermanent Rewards',
    'Complete missions to earn rich rewards, including various materials and more!'
  ]) assert.equal(statedReward(t), '', t);
});
test('paid events stay paid', () => {
  assert.equal(isPaidEvent("Adventurer's Booster Bundles", 'Bundle Price: Now 10% off!'), true);
});

test('Identity V items carry the stated reward and are not marked as giving pulls', () => {
  const html = 'Dear Visitors<p>Share Poster</p><p>Share the event poster for the first time to receive [Graffiti] Let\'s Slide.</p><p>Event Period: November 26, 2026 (after maintenance) - December 26, 2026, 23:59</p>';
  const { items } = buildIdvOfficial([{ url: 'u', date: '2026-11-26', html }], new Date('2026-12-24T00:00:00Z'));
  assert.equal(items[0].reward, 'Let\'s Slide');
  assert.equal(items[0].free, false);
});

test('carry: a stored reward with amounts is kept over item names, but not over newer amounts', () => {
  const old = { id: 'hsr-ann-1', reward: 'Stellar Jade ×500', free: true };
  const named = { id: 'hsr-ann-1', reward: 'Awesome Jawsome', free: false };
  carry(named, old);
  assert.deepEqual([named.reward, named.free], ['Stellar Jade ×500', true]);
  const newer = { id: 'hsr-ann-1', reward: 'Stellar Jade ×600', free: true };
  carry(newer, old);
  assert.equal(newer.reward, 'Stellar Jade ×600');
});

test('paid, spending and contest sentences give no reward; later quotes are not items; spending Boopon is not paid', () => {
  assert.equal(rewardOf('Spend 30 Stellar Jades to receive 1 Intertwined Fate.'), '');
  assert.equal(statedReward('Spend 30 Stellar Jades to receive rewards, including "Mystery Box".'), '');
  assert.equal(statedReward('After purchasing the bundle, log in. You can claim rewards: "Item A".'), '');
  assert.equal(statedReward('Top-ranking players will obtain rewards: "Golden Frame".'), '');
  assert.equal(statedReward('Complete it to obtain rewards: "Item A", "Item B." Then clear "Stage 2" for points.'), 'Item A, Item B');
  assert.equal(isPaidEvent('Bangboo Party', 'Log in to get gifts. Use Boopon to draw on the Bangboo channel.'), false);
});
