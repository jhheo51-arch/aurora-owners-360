import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, reduce, latest, due, blockers, sendBlockers, read, commit, KEY, validDate } from '../core.mjs';
const decide = (s, customerId = 'DEMO-A', kind = 'propose', reason = '만기와 동의를 확인했습니다.', reviewDate = '') => reduce(s, { type: 'decision', customerId, kind, reason, reviewDate });
const send = s => reduce(s, { type: 'send', customerId: 'DEMO-A', message: '희망 상담 일정을 알려 주세요.' });
const conditions = (s, customerId, consent, openIssueIds = []) => reduce(s, { type: 'conditions', customerId, consent, openIssueIds });
function storage() { const values = new Map(); return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }; }
test('가상 고객 6명, 차량 7대는 고객 단위로 묶인다', () => { const s = seed(); assert.equal(s.customers.length, 6); assert.equal(s.customers.flatMap(c => c.vehicles).length, 7); });
test('미해결 문의, 동의 거절과 미확인, 대상 기간 밖 제안을 차단한다', () => {
  for (const id of ['DEMO-B', 'DEMO-C', 'DEMO-D', 'DEMO-F']) assert.throws(() => decide(seed(), id), /제안 불가/);
});
test('만기 당일과 90일 경계는 포함하고 91일과 지난 만기는 제외한다', () => {
  const s = seed(), c = structuredClone(s.customers[0]);
  for (const [date, allowed] of [['2026-12-08', true], ['2027-03-08', true], ['2027-03-09', false], ['2026-12-07', false]]) {
    c.vehicles = [{ due: date }]; assert.equal(blockers(s, c).length === 0, allowed, date);
  }
});
test('이유와 미래 재검토일은 필수이며 달력에 없는 날짜를 거절한다', () => {
  assert.throws(() => decide(seed(), 'DEMO-A', 'propose', '  '), /이유/);
  for (const date of ['', '2026-12-08', '2026-12-07', '2027-02-30']) assert.throws(() => decide(seed(), 'DEMO-B', 'hold', '문의 해결 대기', date), /재검토일/);
  assert.equal(validDate('2027-02-30'), false);
});
test('재검토일 당일부터 다시 표시하며 날짜가 지나도 남는다', () => {
  let s = seed(); assert.equal(due(s, 'DEMO-E'), false);
  s = reduce(s, { type: 'date', date: '2026-12-15' }); assert.equal(due(s, 'DEMO-E'), true);
  s = reduce(s, { type: 'date', date: '2026-12-16' }); assert.equal(due(s, 'DEMO-E'), true);
  assert.match(latest(s, 'DEMO-E').reason, /다음 주/);
});
test('조건 변경과 새 판단 후에도 이전 이유와 스냅샷은 남는다', () => {
  let s = decide(seed(), 'DEMO-B', 'hold', '충전 문의 해결 뒤 검토', '2026-12-15');
  s = conditions(s, 'DEMO-B', 'yes'); s = decide(s, 'DEMO-B');
  const history = s.decisions.filter(d => d.customerId === 'DEMO-B');
  assert.equal(history.length, 2); assert.equal(history[0].snapshot.issues[0].open, true); assert.equal(history[1].snapshot.issues[0].open, false);
  assert.equal(history[0].reason, '충전 문의 해결 뒤 검토');
});
test('문의만 해결해도 자동 제안 또는 안내하지 않는다', () => {
  const s = conditions(decide(seed(), 'DEMO-B', 'hold', '해결 대기', '2026-12-15'), 'DEMO-B', 'yes');
  assert.equal(latest(s, 'DEMO-B').kind, 'hold'); assert.equal(s.notices.length, 0); assert.ok(sendBlockers(s, s.customers[1]).length);
});
test('판단 후 동의 철회는 발송 차단, 재동의도 재검토를 요구한다', () => {
  let s = conditions(decide(seed()), 'DEMO-A', 'no'); assert.throws(() => send(s), /거절/);
  s = conditions(s, 'DEMO-A', 'yes'); assert.throws(() => send(s), /다시 판단/);
  s = decide(s); assert.equal(send(s).notices.length, 1);
});
test('판단 후 새 미해결 문의가 있으면 모의 안내를 차단한다', () => {
  let s = decide(conditions(seed(), 'DEMO-B', 'yes'), 'DEMO-B');
  s = conditions(s, 'DEMO-B', 'yes', ['VOC-B1']);
  assert.throws(() => reduce(s, { type: 'send', customerId: 'DEMO-B', message: '안내' }), /미해결/);
});
test('두 차량의 같은 고객은 안내 1건만 저장하며 재판단 우회도 막는다', () => {
  const s = send(decide(seed())); assert.equal(s.notices.length, 1);
  assert.throws(() => send(s), /이미 모의 안내/); assert.throws(() => decide(s), /이미 모의 안내/);
});
test('제외 판단은 날짜 진행만으로 다시 제안되지 않는다', () => {
  let s = decide(seed(), 'DEMO-C', 'exclude', '연락을 원하지 않음'); s = reduce(s, { type: 'date', date: '2026-12-20' });
  assert.equal(latest(s, 'DEMO-C').kind, 'exclude'); assert.equal(due(s, 'DEMO-C'), false);
});
test('안내 시점에도 만기 창을 재검사한다', () => {
  const s = reduce(decide(seed()), { type: 'date', date: '2027-03-01' }); assert.throws(() => send(s), /0~90일/);
});
test('새로 읽은 저장 기록에도 판단과 안내 이력이 복원된다', () => {
  const db = storage(); let s = commit(db, { type: 'decision', customerId: 'DEMO-A', kind: 'propose', reason: '조건 확인' }, 0);
  s = commit(db, { type: 'send', customerId: 'DEMO-A', message: '모의 안내' }, s.revision);
  assert.deepEqual(read(db), s);
});
test('다른 탭의 오래된 저장은 기존 기록을 덮어쓰지 않는다', () => {
  const db = storage(); const action = { type: 'decision', customerId: 'DEMO-A', kind: 'propose', reason: '조건 확인' };
  commit(db, action, 0); assert.throws(() => commit(db, action, 0), /다른 탭/); assert.equal(read(db).decisions.length, 2);
});
test('손상된 저장 기록과 다른 버전은 초기화하지 않는다', () => {
  for (const raw of ['invalid', '{}', JSON.stringify({ ...seed(), version: 2 }), JSON.stringify({ ...seed(), notices: [null] })]) {
    const db = storage(); db.setItem(KEY, raw); assert.throws(() => read(db), /자동 초기화하지/); assert.equal(db.getItem(KEY), raw);
  }
});
test('저장 실패는 성공으로 처리하지 않고 원본을 보존한다', () => {
  const original = JSON.stringify(seed()); const db = { getItem: () => original, setItem: () => { throw new Error('quota'); } };
  assert.throws(() => commit(db, { type: 'date', date: '2026-12-15' }, 0), /저장하지 못했습니다/); assert.equal(db.getItem(KEY), original);
});
test('날짜를 되돌리거나 잘못된 작업을 적용하지 않는다', () => {
  assert.throws(() => reduce(seed(), { type: 'date', date: '2026-12-07' }), /현재 이후/);
  assert.throws(() => reduce(seed(), { type: 'decision', customerId: 'other' }), /고객/);
  assert.throws(() => reduce(seed(), { type: 'date', date: '2026-02-30' }), /현재 이후/);
});
