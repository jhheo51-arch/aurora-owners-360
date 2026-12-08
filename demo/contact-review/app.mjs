import { KEY, read, commit, labels, consentLabels, latest, notice, due, status, blockers, sendBlockers, daysLeft } from './core.mjs';
const $ = selector => document.querySelector(selector);
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let state, selected = 'DEMO-A', filter = 'all', busy = false;
const drafts = new Map();
function say(text, error = false) { $('#message').textContent = text; $('#message').className = error ? 'error' : ''; if (error) $('#message').scrollIntoView({ block: 'center' }); }
function draft(id) {
  if (!drafts.has(id)) drafts.set(id, { kind: '', reason: '', reviewDate: '', message: '', consent: null, openIssueIds: null });
  return drafts.get(id);
}
function capture() {
  const d = draft(selected);
  if ($('#decision-form')) {
    d.kind = $('#decision-form input:checked')?.value ?? '';
    d.reason = $('#reason').value;
    d.reviewDate = $('#review-date').value;
    d.message = $('#notice-message').value;
  }
}
function load() {
  try { state = read(localStorage); render(); return true; }
  catch (e) {
    state = null;
    $('#summary').replaceChildren(); $('#customers').replaceChildren();
    $('#detail').innerHTML = '<div class="panel"><h2>기록 확인이 필요합니다</h2><p>저장된 원본을 보존하고 변경 기능을 잠갔습니다. 상단에서 원본 백업을 내려받을 수 있습니다.</p></div>';
    $('#date-form').querySelectorAll('input,button').forEach(x => x.disabled = true);
    say(e.message, true); return false;
  }
}
async function mutate(action, success, after) {
  if (busy || !state) return;
  capture(); busy = true;
  try {
    if (!navigator.locks) throw new Error('이 브라우저는 안전한 동시 저장을 지원하지 않습니다. localhost에서 최신 Chrome 또는 Edge로 열어 주세요.');
    const expected = state.revision;
    state = await navigator.locks.request(KEY, () => commit(localStorage, action, expected));
    after?.(); render(); say(success);
  } catch (e) { say(e.message, true); }
  finally { busy = false; }
}
function render() {
  $('#date-form').querySelectorAll('input,button').forEach(x => x.disabled = false);
  $('#today').value = state.today; $('#today').min = state.today;
  const stats = [ ['검토 대상', state.customers.length, '고객 기준, 차량 7대'], ['재검토일 도래', state.customers.filter(c => due(state, c.id)).length, `실습 기준일 ${state.today}`], ['미해결 문의 고객', state.customers.filter(c => c.issues.some(i => i.open)).length, '상담 제안 전 해결 확인'], ['모의 안내 완료', state.notices.length, '이번 회차 고유 고객 수'] ];
  $('#summary').innerHTML = stats.map(([label, n, desc]) => `<div class="metric"><span>${label}</span><strong>${n}명</strong><span>${desc}</span></div>`).join('');
  const customers = state.customers.filter(c => filter === 'all' || filter === 'due' && due(state, c.id) || filter === 'pending' && !notice(state, c.id) || filter === 'sent' && notice(state, c.id));
  if (!customers.some(c => c.id === selected)) selected = customers[0]?.id ?? '';
  $('#customers').innerHTML = customers.length ? customers.map(c => `<button class="customer" data-customer="${c.id}" aria-pressed="${c.id === selected}"><b>${c.name}</b><small>${c.id} / 차량 ${c.vehicles.length}대 / 연락 ${consentLabels[c.consent]}</small><span class="badge ${notice(state, c.id) ? 'good' : due(state, c.id) ? 'warn' : ''}">${status(state, c)}</span></button>`).join('') : '<p class="empty">이 조건에 해당하는 고객이 없습니다. 전체 고객에서 다른 기록을 확인하세요.</p>';
  const c = state.customers.find(c => c.id === selected);
  if (!c) { $('#detail').innerHTML = '<div class="panel empty">표시할 고객이 없습니다.</div>'; return; }
  const d = draft(c.id), previous = latest(state, c.id), sent = notice(state, c.id), reasons = blockers(state, c), sendReasons = sendBlockers(state, c);
  const history = state.decisions.filter(x => x.customerId === c.id).toReversed();
  $('#detail').innerHTML = `
    <section class="panel"><div class="detail-head"><div><p class="eyebrow">${c.id} / 가상 고객</p><h2>${c.name}의 연락 검토</h2></div><span class="badge">${status(state, c)}</span></div>
    <div class="facts"><div class="fact"><span>상담 안내 연락 동의</span><b>${consentLabels[c.consent]}</b><span>거절 또는 미확인은 상담 제안 불가</span></div><div class="fact"><span>미해결 문의</span><b>${c.issues.filter(i => i.open).length}건</b><span>${c.issues.length ? c.issues.map(i => `${esc(i.title)} (${i.open ? '미해결' : '해결'})`).join('<br>') : '등록된 문의 없음'}</span></div></div>
    <div class="vehicles">${c.vehicles.map(v => `<div class="vehicle"><span><b>${v.model}</b> / ${v.id}</span><span>${v.trigger} ${v.due} / ${daysLeft(v.due, state.today) >= 0 ? `${daysLeft(v.due, state.today)}일 남음` : `${-daysLeft(v.due, state.today)}일 지남`}</span></div>`).join('')}</div>
    ${sent ? '<p class="success">이번 회차의 모의 안내가 완료되었습니다. 추가 안내는 차단됩니다.</p>' : reasons.length ? `<div class="warning"><b>지금은 상담 제안을 할 수 없습니다.</b><ul>${reasons.map(r => `<li>${r}</li>`).join('')}</ul>보류 또는 제외 판단과 이유를 남겨 주세요.</div>` : '<p class="success">현재 조건은 상담 제안이 가능합니다. 아래에서 판단과 이유를 먼저 저장하세요.</p>'}
    <details><summary>가상 조건 변경 실습</summary><form id="conditions-form" class="condition-form"><p class="muted">실제 고객 정보가 아닙니다. 조건을 바꾸면 기존 판단을 재검토해야 합니다.</p><div class="field"><label for="consent">상담 안내 연락 동의</label><select id="consent">${Object.entries(consentLabels).map(([key, label]) => `<option value="${key}" ${(d.consent ?? c.consent) === key ? 'selected' : ''}>${label}</option>`).join('')}</select></div>${c.issues.map(i => `<label class="check"><input type="checkbox" name="issue" value="${i.id}" ${(d.openIssueIds ? d.openIssueIds.includes(i.id) : i.open) ? 'checked' : ''}>미해결: ${esc(i.title)}</label>`).join('')}<button class="secondary" type="submit">가상 조건 저장</button></form></details></section>
    <section class="panel"><h3>1. 판단과 이유 저장</h3>
    ${previous ? `<div class="${due(state, c.id) ? 'warning' : 'fact'}"><b>이전 판단: ${labels[previous.kind]} / ${previous.date}</b><p>${esc(previous.reason)}</p>${previous.reviewDate ? `<p>재검토일 ${previous.reviewDate}${due(state, c.id) ? ' / 오늘 다시 확인할 대상입니다.' : ''}</p>` : ''}</div>` : '<p class="muted">아직 저장한 판단이 없습니다.</p>'}
    ${previous && previous.snapshot.revision !== c.revision ? '<p class="warning">이전 판단 후 고객 조건이 변경됐습니다. 당시 판단은 아래 이력에 보존했습니다.</p>' : ''}
    <form id="decision-form"><fieldset ${sent ? 'disabled' : ''}><div class="field"><fieldset><legend>이번 판단</legend><div class="options">${Object.entries(labels).map(([key, label]) => `<label class="option"><input type="radio" name="kind" value="${key}" ${d.kind === key ? 'checked' : ''} required>${label}</label>`).join('')}</div></fieldset></div><div class="field"><label for="reason">판단 이유 (필수)</label><textarea id="reason" maxlength="1000" required placeholder="고객 상태와 이번 판단의 이유를 구체적으로 남겨 주세요.">${esc(d.reason)}</textarea></div><div class="field" id="review-field" ${d.kind !== 'hold' ? 'hidden' : ''}><label for="review-date">재검토일 (보류 시 필수)</label><input id="review-date" type="date" value="${esc(d.reviewDate)}" min="${nextDay(state.today)}" max="2027-12-31" ${d.kind === 'hold' ? 'required' : ''}><small>날짜가 되어도 자동 안내하지 않습니다. 이전 이유를 보고 새 판단을 저장하세요.</small></div><div class="form-end"><button type="submit">판단 저장</button><span class="muted">이전 판단은 이력으로 남습니다.</span></div></fieldset></form></section>
    <section class="panel"><h3>2. 모의 안내 기록</h3><p class="muted">실제 발송은 없습니다. 차량이 여러 대여도 고객당 이번 회차 1건만 기록합니다.</p>
    ${sent ? `<div class="success"><b>${sent.date} 모의 안내 완료</b><p>${esc(sent.message)}</p><p>중복 안내가 차단되었습니다.</p></div>` : ''}
    <form id="send-form"><div class="field"><label for="notice-message">모의 안내 내용</label><textarea id="notice-message" maxlength="1000" required ${sent ? 'disabled' : ''} placeholder="가상 고객에게 안내할 상담 목적과 내용을 적어 주세요.">${esc(d.message)}</textarea></div><button type="submit" ${sendReasons.length ? 'disabled' : ''}>모의 안내 기록 저장</button>${sendReasons.length ? `<ul class="muted">${sendReasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}</form></section>
    <section class="panel"><h3>판단 이력 ${history.length}건</h3><p class="muted">저장 당시 고객 조건과 이유를 함께 보존합니다.</p>${history.length ? `<ol class="history">${history.map(h => `<li><b>${labels[h.kind]} / ${h.date}</b>${h.reviewDate ? `<p class="muted">재검토일 ${h.reviewDate}</p>` : ''}<p>${esc(h.reason)}</p><details><summary>당시 판단 근거 보기</summary><p class="muted">연락 ${consentLabels[h.snapshot.consent]}, 미해결 문의 ${h.snapshot.issues.filter(i => i.open).length}건</p>${h.snapshot.vehicles.map(v => `<p class="muted">${esc(v.model)} / ${esc(v.trigger)} ${esc(v.due)}</p>`).join('')}</details></li>`).join('')}</ol>` : '<p class="empty">첫 판단을 저장하면 이곳에서 다시 확인할 수 있습니다.</p>'}</section>`;
  syncReviewDate(d.kind);
}
function syncReviewDate(kind) {
  const hold = kind === 'hold';
  $('#review-field').hidden = !hold;
  $('#review-date').required = hold;
  $('#review-date').disabled = !hold;
}
function nextDay(date, days = 1) { return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10); }
$('#customers').addEventListener('click', e => {
  const button = e.target.closest('[data-customer]'); if (!button) return;
  capture(); selected = button.dataset.customer; render(); $('#detail').focus();
});
$('#filter').addEventListener('change', e => { capture(); filter = e.target.value; render(); });
$('#detail').addEventListener('input', capture);
$('#detail').addEventListener('change', e => {
  capture();
  if (e.target.closest('#conditions-form')) {
    const d = draft(selected); d.consent = $('#consent').value;
    d.openIssueIds = [...document.querySelectorAll('[name=issue]:checked')].map(x => x.value);
  }
  if (e.target.name === 'kind') syncReviewDate(e.target.value);
});
$('#detail').addEventListener('submit', async e => {
  e.preventDefault(); capture(); const d = draft(selected);
  if (e.target.id === 'decision-form') await mutate({ type: 'decision', customerId: selected, ...d }, '판단과 당시 근거를 저장했습니다.', () => { d.kind = ''; d.reason = ''; d.reviewDate = ''; });
  if (e.target.id === 'conditions-form') await mutate({ type: 'conditions', customerId: selected, consent: $('#consent').value, openIssueIds: [...document.querySelectorAll('[name=issue]:checked')].map(x => x.value) }, '가상 고객 조건을 저장했습니다. 안내 전 판단을 다시 확인해 주세요.', () => { d.consent = null; d.openIssueIds = null; });
  if (e.target.id === 'send-form') await mutate({ type: 'send', customerId: selected, message: d.message }, '모의 안내를 기록했습니다. 이번 회차의 같은 고객 재안내는 차단됩니다.', () => { d.message = ''; });
});
$('#date-form').addEventListener('submit', e => { e.preventDefault(); mutate({ type: 'date', date: $('#today').value }, '실습 날짜를 변경했습니다. 재검토일 도래 목록을 확인하세요.'); });
$('#advance').addEventListener('click', () => { if (state) mutate({ type: 'date', date: nextDay(state.today, 7) }, '실습 날짜를 7일 진행했습니다. 재검토일 도래 목록을 확인하세요.'); });
$('#refresh').addEventListener('click', () => { capture(); if (load()) say('최신 기록을 불러왔습니다. 작성 중인 입력은 보존했습니다.'); });
window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) say('다른 탭의 저장 기록이 변경되었습니다. 최신 기록 불러오기를 누른 뒤 다시 판단해 주세요.', true); });
$('#export').addEventListener('click', () => {
  try {
    const raw = localStorage.getItem(KEY) ?? JSON.stringify(read(localStorage));
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `aurora-contact-review-${state?.today ?? 'recovery'}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); say('저장된 기록의 백업 파일을 내려받았습니다. 작성 중인 미저장 입력은 포함되지 않습니다.');
  } catch { say('백업을 읽지 못했습니다. 브라우저 저장 권한을 확인해 주세요.', true); }
});
load();
