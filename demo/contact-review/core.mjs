export const KEY = 'aurora-contact-review-v1';
export const ROUND = '2026-12-repurchase-demo';
export const START = '2026-12-08';
export const labels = { propose: '상담 제안', hold: '보류', exclude: '제외' };
export const consentLabels = { yes: '동의', no: '거절', unknown: '미확인' };
const copy = value => JSON.parse(JSON.stringify(value));
export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function daysLeft(date, today) { return Math.round((Date.parse(date) - Date.parse(today)) / 86400000); }
export function seed() {
  const vehicle = (id, model, due, trigger = '금융 만기') => ({ id, model, due, trigger });
  const customer = (id, consent, vehicles, issues = []) => ({ id, name: `가상 고객 ${id.slice(-1)}`, consent, revision: 0, vehicles, issues });
  const state = { version: 1, round: ROUND, revision: 0, today: START, customers: [
    customer('DEMO-A', 'yes', [vehicle('CAR-A1', 'E5', '2027-01-08'), vehicle('CAR-A2', '시티로', '2027-02-08', '보증 만료')]),
    customer('DEMO-B', 'yes', [vehicle('CAR-B1', '노스라이트', '2026-12-28')], [{ id: 'VOC-B1', title: '충전 오류 조치 결과 확인 요청', open: true }]),
    customer('DEMO-C', 'no', [vehicle('CAR-C1', 'E5', '2027-01-15')]),
    customer('DEMO-D', 'unknown', [vehicle('CAR-D1', 'GT', '2027-02-01')]),
    customer('DEMO-E', 'yes', [vehicle('CAR-E1', '시티로', '2027-01-20')]),
    customer('DEMO-F', 'yes', [vehicle('CAR-F1', 'E5', '2027-04-01')])
  ], decisions: [], notices: [] };
  state.decisions.push({ id: 'decision-1', customerId: 'DEMO-E', kind: 'hold', reason: '고객이 다음 주에 일정 확인 후 상담을 원한다는 가상 상황입니다.', reviewDate: '2026-12-15', date: '2026-12-07', snapshot: copy(state.customers[4]) });
  return state;
}
export function validate(s) {
  const fail = () => { throw new Error('저장 기록을 읽을 수 없습니다. 기존 기록을 덮어쓰지 않습니다. 원본 백업을 내려받아 확인해 주세요.'); };
  if (!s || s.version !== 1 || s.round !== ROUND || !Number.isInteger(s.revision) || s.revision < 0 || !validDate(s.today) || s.today < START || !Array.isArray(s.customers) || s.customers.length !== 6 || !Array.isArray(s.decisions) || !Array.isArray(s.notices)) fail();
  const expected = seed().customers;
  for (const base of expected) {
    const c = s.customers.find(x => x.id === base.id);
    if (!c || c.name !== base.name || !['yes', 'no', 'unknown'].includes(c.consent) || !Number.isInteger(c.revision) || c.revision < 0 || JSON.stringify(c.vehicles) !== JSON.stringify(base.vehicles) || !Array.isArray(c.issues) || c.issues.length !== base.issues.length) fail();
    if (c.issues.some((x, i) => x.id !== base.issues[i].id || x.title !== base.issues[i].title || typeof x.open !== 'boolean')) fail();
  }
  const ids = new Set();
  for (const d of s.decisions) {
    if (!d || ids.has(d.id) || typeof d.id !== 'string' || !expected.some(c => c.id === d.customerId) || !labels[d.kind] || typeof d.reason !== 'string' || !d.reason.trim() || d.reason.length > 1000 || !validDate(d.date) || d.date > s.today || (d.kind === 'hold' ? !validDate(d.reviewDate) || d.reviewDate <= d.date : d.reviewDate !== '') || !d.snapshot || d.snapshot.id !== d.customerId || !Number.isInteger(d.snapshot.revision) || !Array.isArray(d.snapshot.vehicles) || !Array.isArray(d.snapshot.issues) || !consentLabels[d.snapshot.consent]) fail();
    ids.add(d.id);
  }
  const contacted = new Set();
  for (const n of s.notices) {
    const d = s.decisions.find(x => x.id === n.decisionId && x.customerId === n.customerId && x.kind === 'propose');
    if (!n || !d || contacted.has(n.customerId) || n.round !== ROUND || !validDate(n.date) || n.date > s.today || n.date < d.date || typeof n.message !== 'string' || !n.message.trim() || n.message.length > 1000) fail();
    contacted.add(n.customerId);
  }
  return s;
}
export function read(storage) {
  let raw;
  try { raw = storage.getItem(KEY); } catch { throw new Error('브라우저 저장소에 접근할 수 없습니다. 저장 권한을 확인해 주세요.'); }
  if (raw === null) return seed();
  try { return validate(JSON.parse(raw)); } catch { throw new Error('저장 기록이 손상되었거나 다른 버전입니다. 원본 백업 후 확인이 필요합니다. 자동 초기화하지 않습니다.'); }
}
export const latest = (s, id) => s.decisions.filter(d => d.customerId === id).at(-1);
export const notice = (s, id) => s.notices.find(n => n.customerId === id);
export function blockers(s, c) {
  const reasons = [];
  if (c.consent !== 'yes') reasons.push(c.consent === 'no' ? '연락 동의 거절' : '연락 동의 미확인');
  if (c.issues.some(i => i.open)) reasons.push('미해결 문의가 남아 있음');
  if (!c.vehicles.some(v => { const d = daysLeft(v.due, s.today); return d >= 0 && d <= 90; })) reasons.push('만기 또는 보증 만료 0~90일 대상 없음');
  return reasons;
}
export function due(s, id) { const d = latest(s, id); return d?.kind === 'hold' && d.reviewDate <= s.today && !notice(s, id); }
export function status(s, c) {
  if (notice(s, c.id)) return '모의 안내 완료';
  const d = latest(s, c.id);
  if (d && d.snapshot.revision !== c.revision) return '조건 변경, 재검토';
  if (due(s, c.id)) return '재검토일 도래';
  return d ? labels[d.kind] : '판단 대기';
}
export function sendBlockers(s, c) {
  const reasons = blockers(s, c);
  if (notice(s, c.id)) reasons.unshift('이번 회차에 이미 모의 안내한 고객입니다. 차량이 달라도 재안내하지 않습니다.');
  const d = latest(s, c.id);
  if (!d || d.kind !== 'propose') reasons.push('상담 제안 판단을 먼저 저장해 주세요.');
  else if (d.snapshot.revision !== c.revision) reasons.push('고객 조건이 바뀌었습니다. 다시 판단해 주세요.');
  return reasons;
}
export function reduce(state, action) {
  validate(state);
  const s = copy(state);
  const c = s.customers.find(x => x.id === action.customerId);
  if (action.type !== 'date' && !c) throw new Error('고객을 찾을 수 없습니다.');
  if (action.type === 'date') {
    if (!validDate(action.date) || action.date < s.today || action.date > '2027-12-31') throw new Error('실습 날짜는 현재 이후부터 2027-12-31까지 선택해 주세요.');
    s.today = action.date;
  } else if (action.type === 'conditions') {
    if (!consentLabels[action.consent] || !Array.isArray(action.openIssueIds) || action.openIssueIds.some(id => !c.issues.some(i => i.id === id))) throw new Error('고객 조건을 확인해 주세요.');
    const changed = c.consent !== action.consent || c.issues.some(i => i.open !== action.openIssueIds.includes(i.id));
    c.consent = action.consent;
    c.issues.forEach(i => { i.open = action.openIssueIds.includes(i.id); });
    if (changed) c.revision += 1;
  } else if (action.type === 'decision') {
    const reason = action.reason?.trim();
    if (!labels[action.kind] || !reason || reason.length > 1000) throw new Error('판단과 이유를 입력해 주세요. 이유는 1,000자까지 저장합니다.');
    if (notice(s, c.id)) throw new Error('이미 모의 안내한 고객입니다. 이번 회차의 판단은 추가하지 않습니다.');
    if (action.kind === 'propose' && blockers(s, c).length) throw new Error('상담 제안 불가: ' + blockers(s, c).join(', '));
    if (action.kind === 'hold' && (!validDate(action.reviewDate) || action.reviewDate <= s.today || action.reviewDate > '2027-12-31')) throw new Error('보류 시 현재 날짜 이후의 재검토일을 입력해 주세요. (2027-12-31까지)');
    s.decisions.push({ id: `decision-${s.decisions.length + 1}`, customerId: c.id, kind: action.kind, reason, reviewDate: action.kind === 'hold' ? action.reviewDate : '', date: s.today, snapshot: copy(c) });
  } else if (action.type === 'send') {
    const reasons = sendBlockers(s, c);
    if (reasons.length) throw new Error(reasons.join(' / '));
    const message = action.message?.trim();
    if (!message || message.length > 1000) throw new Error('모의 안내 내용을 1,000자 이내로 입력해 주세요.');
    s.notices.push({ customerId: c.id, round: ROUND, date: s.today, decisionId: latest(s, c.id).id, message });
  } else throw new Error('지원하지 않는 작업입니다.');
  s.revision += 1;
  return validate(s);
}
// Called inside a browser Web Lock. Read latest state again to prevent two tabs overwriting history.
export function commit(storage, action, expectedRevision) {
  const current = read(storage);
  if (current.revision !== expectedRevision) throw new Error('다른 탭에서 기록이 변경되었습니다. 입력은 보존했습니다. 최신 기록을 불러온 뒤 다시 확인해 주세요.');
  const next = reduce(current, action);
  try { storage.setItem(KEY, JSON.stringify(next)); } catch { throw new Error('저장하지 못했습니다. 입력은 보존했습니다. 저장 공간과 브라우저 권한을 확인해 주세요.'); }
  return next;
}
