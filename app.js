const APP_KEY = 'queenValleyPlanner.v1';

const DEFAULT_STATE = {
  settings: {
    salary: 0,
    raiseDate: '2027-01',
    raisePct: 9,
    rent: 0,
    rentRaiseDate: '2027-11',
    rentRaisePct: 10,
    titheAmount: 8000,
    emergency: 0,
    lifeTarget: 0,
    buffer: 5000,
    payday: 27,
    reminderDay: 27
  },
  chequeBalance: 0,
  paid: {},
  lastUpdated: null
};

const fmt = new Intl.NumberFormat('en-EG', { maximumFractionDigits: 2 });
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' });
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
function loadState() {
  try {
    const raw = localStorage.getItem(APP_KEY);
    if (!raw) return clone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    delete parsed.paymentSchedule; // retire any previously imported, incorrect cheque listing
    return {
      ...clone(DEFAULT_STATE),
      ...parsed,
      settings: { ...clone(DEFAULT_STATE.settings), ...(parsed.settings || {}) },
      paid: parsed.paid || {}
    };
  } catch {
    return clone(DEFAULT_STATE);
  }
}
let state = loadState();
let tracker = null;
let trackerMatches = new Map();

function saveState() {
  state.lastUpdated = new Date().toISOString();
  localStorage.setItem(APP_KEY, JSON.stringify(state));
}

function money(n) { return `EGP ${fmt.format(Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100)}`; }
function isoDate(d) { return d.toISOString().slice(0,10); }
function localDate(y,m,d) { return new Date(y, m-1, d, 12, 0, 0); }

function buildPayments() {
  const rows = [];
  let y = 2027, m = 1;
  for (let i = 1; i <= 40; i++) {
    const amount = 60414.91;
    const due = localDate(y,m,1);
    rows.push({ id:`inst-${i}`, date:due, amount, kind:'Quarterly installment', cheque:true, order:i });
    m += 3;
    if (m > 12) { m -= 12; y += 1; }
  }
  for (let year = 2027; year <= 2031; year++) {
    rows.push({ id:`garage-${year}`, date:localDate(year,10,5), amount:50000, kind:'Garage payment', cheque:true });
  }
  rows.push({ id:'maintenance-2030', date:localDate(2030,4,4), amount:268510, kind:'Maintenance deposit', cheque:true });
  return rows.sort((a,b) => a.date - b.date || a.kind.localeCompare(b.kind));
}
// The verified physical-cheque schedule is authoritative; old imported sheets must never override it.
let PAYMENTS = buildPayments();

function isPaid(p) { return Boolean(state.paid[p.id] || trackerMatches.has(p.id)); }
function activePayments() { return PAYMENTS.filter(p => !isPaid(p)); }

function nextBundle() {
  const active = activePayments();
  if (!active.length) return null;
  const first = active[0];
  const cutoff = new Date(first.date);
  cutoff.setDate(cutoff.getDate() + 4); // reserve the Oct 1 + Oct 5 and Apr 1 + Apr 4 cheque bundles together
  const items = active.filter(p => p.date <= cutoff);
  return {
    date: first.date,
    items,
    amount: items.reduce((s,p) => s + p.amount, 0)
  };
}

function recommendedContribution(date = new Date()) {
  const ym = date.getFullYear()*100 + (date.getMonth()+1);
  if (ym === 202610) return 23334;
  if (ym >= 202611 && ym <= 202612) return 23333;
  if (ym >= 202701 && ym <= 203003) return 31600;
  if (ym >= 203004 && ym <= 203109) return 24700;
  if (ym >= 203110 && ym <= 203609) return 20500;
  return 0;
}

function annualIncreaseCount(date, firstIncrease) {
  if (!/^\d{4}-\d{2}$/.test(firstIncrease || '')) return 0;
  const [year, month] = firstIncrease.split('-').map(Number);
  const months = (date.getFullYear() - year) * 12 + date.getMonth() + 1 - month;
  return months < 0 ? 0 : Math.floor(months / 12) + 1;
}
function dateOf(s) {
  const t=String(s||'').trim();
  let m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if(m){const d=localDate(+m[1],+m[2],+m[3]);return d.getFullYear()===+m[1]&&d.getMonth()+1===+m[2]&&d.getDate()===+m[3]?d:null;}
  m=t.match(/^(\d{1,2})\/([0-9]{1,2})\/(\d{4})(?:\s.*)?$/);
  // The tracker uses US-format numeric dates when it does not emit ISO.
  if(m){const d=localDate(+m[3],+m[1],+m[2]);return d.getFullYear()===+m[3]&&d.getMonth()+1===+m[1]&&d.getDate()===+m[2]?d:null;}
  const v=new Date(t); return Number.isFinite(+v)?localDate(v.getFullYear(),v.getMonth()+1,v.getDate()):null;
}
function recordedSalary() {
  return tracker && tracker.salary!==null && /posted|received|confirmed/i.test(tracker.salaryStatus) && !/pending|expected|not confirmed|unconfirmed/i.test(tracker.salaryStatus) ? tracker.salary : null;
}
function recordedRent() {
  if(!tracker)return null;
  return tracker.recent.filter(t=>t.direction.toLowerCase()==='out' && t.currency.toUpperCase()==='EGP' && /^rent$/i.test(t.category) && t.amount>0 && !/pending|check|review|fail|revers|duplicate|cancel/i.test(t.status) && dateOf(t.date)).sort((a,b)=>dateOf(b.date)-dateOf(a.date))[0] || null;
}
function growFrom(date, anchor, first, pct, base) {
  if(base===null || !anchor)return null;
  const n=Math.max(0,annualIncreaseCount(date,first)-annualIncreaseCount(anchor,first));
  return base*Math.pow(1+Number(pct)/100,n);
}
function salaryFor(date) {
  const s=state.settings;
  return growFrom(date, dateOf(tracker?.start), s.raiseDate,s.raisePct,recordedSalary());
}
function rentFor(date) {
  const s=state.settings, r=recordedRent();
  return r?growFrom(date,dateOf(r.date),s.rentRaiseDate,s.rentRaisePct,r.amount):null;
}
// Reserve the rent applicable at the end of the pay cycle: the October 27
// salary therefore reserves the higher rent for November before it is due.
function rentForCycle(start) { return rentFor(cycleEnd(start)); }

// Tithe is a manually entered monthly budget amount.
function titheForSalary() {
  return Math.max(0, Number(state.settings.titheAmount) || 0);
}

// Clamp paydays such as the 31st to the last day of a shorter month.
function paydayInMonth(year, month) {
  const day = Math.min(31, Math.max(1, Math.trunc(Number(state.settings.payday) || 27)));
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}
function currentPayday(date = new Date()) {
  const actual=dateOf(tracker?.start); if(actual)return actual;
  const candidate = paydayInMonth(date.getFullYear(), date.getMonth());
  return date >= candidate ? candidate : paydayInMonth(date.getFullYear(), date.getMonth() - 1);
}
function nextPayday(start) {
  const actual=dateOf(tracker?.start), next=dateOf(tracker?.nextStart);
  if(actual && next && +start===+actual && next>actual)return next;
  return paydayInMonth(start.getFullYear(), start.getMonth() + 1);
}
function cycleEnd(start) {
  const end = nextPayday(start);
  end.setDate(end.getDate() - 1);
  return end;
}
function paymentDueInCycle(start) {
  const end = nextPayday(start);
  return PAYMENTS.filter(p => !isPaid(p) && p.date >= start && p.date < end);
}

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function daysBetween(a,b) {
  const day = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(b) - day(a)) / 86400000);
}

function updateHero() {
  const bundle = nextBundle();
  const banner = document.getElementById('criticalBanner');
  if (!bundle) {
    document.getElementById('nextDueDate').textContent = 'Plan complete';
    document.getElementById('nextDueAmount').textContent = 'EGP 0';
    document.getElementById('nextDueBreakdown').textContent = 'All scheduled obligations are marked paid.';
    document.getElementById('protectedAmount').textContent = 'EGP 0';
    document.getElementById('daysRemaining').textContent = '—';
    banner.className = 'banner hidden';
    return;
  }

  document.getElementById('nextDueDate').textContent = dateFmt.format(bundle.date);
  document.getElementById('nextDueAmount').textContent = money(bundle.amount);
  document.getElementById('nextDueBreakdown').textContent = bundle.items.map(p => `${p.kind}: ${money(p.amount)}`).join(' • ');
  const protectedAmount = bundle.amount + Number(state.settings.buffer || 0);
  document.getElementById('protectedAmount').textContent = money(protectedAmount);
  const days = daysBetween(startOfToday(), bundle.date);
  document.getElementById('daysRemaining').textContent = days >= 0 ? String(days) : `${Math.abs(days)} overdue`;

  const row=tracker?.accountRows.find(r=>/^(cib queen valley|cib salary)$/i.test(r.name));
  const bal=row?.balance??null;
  const gap=bal===null?null:protectedAmount-bal;
  const status=document.getElementById('fundingStatus'),message=document.getElementById('fundingMessage');
  document.getElementById('chequeBalance').textContent=bal===null?'Unknown':money(bal);
  document.getElementById('chequeBalanceSource').textContent=row?.asOf ? 'Recorded '+row.asOf+' • '+(row.source||'Tracker') : 'No dated balance available.';
  status.className='status-pill neutral';
  status.textContent=gap===null?'Connect / verify balance':gap>0?'Recorded shortfall':'Recorded coverage';
  message.textContent=gap===null?'No funding claim without a recorded balance.':gap>0?money(gap)+' below the protected floor at the last observation.':money(-gap)+' above the protected floor at the last observation. Keep it protected until the cheque clears.';
  banner.className='banner hidden';
  if(days<0){banner.className='banner danger';banner.textContent='Payment appears overdue. No matched clearance recorded; check CIB.';}
  else if(days<=10){banner.className='banner warning';banner.textContent=days+' day(s) until the next payment. '+(gap===null?'Verify the available balance.':gap>0?'Recorded shortfall: '+money(gap)+'. Verify the available balance.':'Last recorded balance covers the floor; verify availability before clearance.');}
}

function displayAmount(n){return n===null?'Unknown':money(n);}
function updateMetrics() {
  const now=currentPayday(), salary=recordedSalary(), contribution=recommendedContribution(now), rent=rentForCycle(now);
  const life=salary===null||rent===null?null:salary-rent-contribution-Number(state.settings.emergency||0)-titheForSalary();
  document.getElementById('payCycle').textContent=tracker?tracker.start+' → '+(tracker.nextStart||'next salary notice'):'Connect Google to see actual pay cycle';
  document.getElementById('nextPayday').textContent=tracker?'Salary status: '+tracker.salaryStatus:'Future forecast dates are provisional.';
  document.getElementById('monthlySave').textContent=money(contribution);
  document.getElementById('monthlySaveNote').textContent='Savings target, not spending or a transfer instruction.';
  document.getElementById('lifeMoney').textContent=displayAmount(life);
  document.getElementById('salaryUsed').textContent=displayAmount(salary);
  document.getElementById('salaryNote').textContent=tracker?.salaryStatus||'No verified salary loaded';
  const r=recordedRent();
  document.getElementById('forecastSource').textContent='Salary: '+displayAmount(salary)+'; latest recorded rent: '+(r?money(r.amount)+' ('+r.date+')':'unknown')+'. Tithe target and other reserves are future assumptions. No live data is saved to the device.';
}

function monthIterator(start, count) {
  const out = [];
  let d = start;
  for (let i=0; i<count; i++) {
    out.push(new Date(d));
    d = nextPayday(d);
  }
  return out;
}

function renderMonthlyTable() {
  const tbody = document.getElementById('monthlyTableBody');
  tbody.innerHTML = '';
  for (const d of monthIterator(currentPayday(), 12)) {
    const salary = salaryFor(d);
    const rent = rentForCycle(d);
    const apt = recommendedContribution(d);
    const emergency = Number(state.settings.emergency || 0);
    const tithe = titheForSalary(salary);
    const life = salary===null||rent===null?null:salary - rent - apt - emergency - tithe;
    const dues = paymentDueInCycle(d);
    const dueText = dues.length ? dues.map(p => `${p.kind} ${money(p.amount)}`).join(' + ') : '—';
    const tr = document.createElement('tr');
    const cls = life===null?'':life < 0 ? 'life-bad' : life < Number(state.settings.lifeTarget) ? 'life-tight' : 'life-good';
    tr.innerHTML = `
      <td><strong>${dateFmt.format(d)}</strong><br><small>through ${dateFmt.format(cycleEnd(d))}</small></td>
      <td>${displayAmount(salary)}</td>
      <td>${displayAmount(rent)}</td>
      <td>${money(apt)}</td>
      <td>${money(emergency)}</td>
      <td>${money(tithe)}</td>
      <td class="${cls}">${displayAmount(life)}</td>
      <td>${dueText}</td>`;
    tbody.appendChild(tr);
  }
}

function renderPayments() {
  const list = document.getElementById('paymentList');
  list.innerHTML = '';
  const today = startOfToday();
  for (const p of PAYMENTS) {
    const paid = isPaid(p), matched=trackerMatches.has(p.id);
    const possible=!paid&&tracker?.recent.some(t=>isPossibleCheque(p,t));
    const row = document.createElement('div');
    row.className = `payment-row ${paid ? 'paid' : ''} ${!paid && p.date < today ? 'overdue' : ''}`;
    row.innerHTML = `
      <div><strong>${dateFmt.format(p.date)}</strong></div>
      <div><div class="payment-kind">${p.kind}</div><div class="subtle">${p.kind === 'Quarterly installment' ? `Signed cheque · installment ${p.order} of 40` : 'Signed cheque · verify actual clearance'}${possible?' · Possible matching debit: verify':''}</div></div>
      <div class="payment-amount">${money(p.amount)}</div>
      ${matched?'<span class="status-pill good">Matched cheque debit</span>':`<button class="button ${paid?'secondary':'primary'}" data-payment-id="${p.id}">${paid?'Undo confirmed':'Confirm cleared'}</button>`}`;
    list.appendChild(row);
  }
  list.querySelectorAll('[data-payment-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.paymentId;
      if (state.paid[id]) delete state.paid[id]; else { if(!confirm('Confirm this exact payment has cleared your bank account?'))return; state.paid[id] = new Date().toISOString(); }
      saveState();
      renderAll();
    });
  });
}

function fillSettingsForm() {
  const s = state.settings;
  document.getElementById('raiseDateInput').value = s.raiseDate;
  document.getElementById('raisePctInput').value = s.raisePct;
  document.getElementById('rentRaiseDateInput').value = s.rentRaiseDate;
  document.getElementById('rentRaisePctInput').value = s.rentRaisePct;
  document.getElementById('titheAmountInput').value = s.titheAmount;
  document.getElementById('emergencyInput').value = s.emergency;
  document.getElementById('lifeTargetInput').value = s.lifeTarget;
  document.getElementById('bufferInput').value = s.buffer;
  document.getElementById('paydayInput').value = s.payday;
}

function saveSettingsFromForm() {
  state.settings = {
    ...state.settings,
    raiseDate: document.getElementById('raiseDateInput').value || '2027-01',
    raisePct: Number(document.getElementById('raisePctInput').value || 0),
    rentRaiseDate: document.getElementById('rentRaiseDateInput').value || '2027-11',
    rentRaisePct: Math.max(0, Number(document.getElementById('rentRaisePctInput').value) || 0),
    titheAmount: Math.max(0, Number(document.getElementById('titheAmountInput').value) || 0),
    emergency: Number(document.getElementById('emergencyInput').value || 0),
    lifeTarget: Number(document.getElementById('lifeTargetInput').value || 0),
    buffer: Number(document.getElementById('bufferInput').value || 0),
    payday: Math.min(31, Math.max(1, Math.trunc(Number(document.getElementById('paydayInput').value) || 27))),
    reminderDay: state.settings.reminderDay
  };
  saveState();
  renderAll();
}

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function icsDate(d, hour=9, minute=0) {
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  const h = String(hour).padStart(2,'0');
  const min = String(minute).padStart(2,'0');
  return `${y}${m}${day}T${h}${min}00`;
}
function icsEscape(s) { return String(s).replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;'); }

function exportCalendar() {
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Queen Valley Planner//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Queen Valley Apartment'];

  // Monthly saving reminders through Sep 2036.
  let d = paydayInMonth(2026,9);
  const end = new Date(2036,9,1);
  while (d <= end) {
    const target = recommendedContribution(d);
    if (target > 0) {
      lines.push('BEGIN:VEVENT',
        `UID:qv-save-${d.getFullYear()}-${d.getMonth()+1}@planner`,
        `DTSTART;TZID=Africa/Cairo:${icsDate(d,9,0)}`,
        `DTEND;TZID=Africa/Cairo:${icsDate(new Date(d.getTime()+30*60000),9,30)}`,
        `SUMMARY:${icsEscape(`Queen Valley: save ${money(target)}`)}`,
        `DESCRIPTION:${icsEscape('Move the planned apartment saving into the protected Queen Valley/cheque-clearing setup. Treat it as already spent.')}`,
        'BEGIN:VALARM','TRIGGER:-PT30M','ACTION:DISPLAY',`DESCRIPTION:${icsEscape(`Save ${money(target)} for Queen Valley`)}`,'END:VALARM',
        'END:VEVENT');
    }
    d = nextPayday(d);
  }

  // Payment events with 10-day, 3-day and 1-day alarms.
  for (const p of PAYMENTS) {
    const title = `${p.kind}: ${money(p.amount)}`;
    lines.push('BEGIN:VEVENT',
      `UID:qv-${p.exportId || p.id}@planner`,
      `DTSTART;TZID=Africa/Cairo:${icsDate(p.date,9,0)}`,
      `DTEND;TZID=Africa/Cairo:${icsDate(new Date(p.date.getTime()+30*60000),9,30)}`,
      `SUMMARY:${icsEscape(title)}`,
      `DESCRIPTION:${icsEscape('Ensure the required amount remains in the CIB cheque-clearing account until the cheque/payment has actually cleared.')}`,
      'BEGIN:VALARM','TRIGGER:-P10D','ACTION:DISPLAY',`DESCRIPTION:${icsEscape(`10-day funding check: ${title}`)}`,'END:VALARM',
      'BEGIN:VALARM','TRIGGER:-P3D','ACTION:DISPLAY',`DESCRIPTION:${icsEscape(`Final funding check: ${title}`)}`,'END:VALARM',
      'BEGIN:VALARM','TRIGGER:-P1D','ACTION:DISPLAY',`DESCRIPTION:${icsEscape(`Do not spend below the protected amount: ${title}`)}`,'END:VALARM',
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  download('queen-valley-calendar.ics', lines.join('\r\n'), 'text/calendar;charset=utf-8');
}

function exportData() {
  download(`queen-valley-backup-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(state,null,2), 'application/json');
}

async function importData(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !parsed.settings) throw new Error('Invalid backup');
    delete parsed.paymentSchedule; // an old backup must not restore superseded cheque dates
    state = { ...clone(DEFAULT_STATE), ...parsed, settings: { ...clone(DEFAULT_STATE.settings), ...(parsed.settings || {}) }, paid: parsed.paid || {} };
    saveState();
    renderAll();
    alert('Backup restored.');
  } catch (e) {
    alert('Could not restore that backup file.');
  }
}

function isPossibleCheque(p,t) {
  const day=dateOf(t.date);
  return /^(cib queen valley|cib salary)$/i.test(t.account) && /^out$/i.test(t.direction) && /^egp$/i.test(t.currency) && !/transfer|repayment|reversal|failed|cancel|declined/i.test([t.type,t.status].join(' ')) && day && daysBetween(p.date,day)>=0 && daysBetween(p.date,day)<=14 && Math.round(t.amount*100)===Math.round(p.amount*100);
}
function matchClearedPayments(payments, txs) {
  const eligible=txs.filter(t=>/^(cib queen valley|cib salary)$/i.test(t.account) && /^out$/i.test(t.direction) && /^egp$/i.test(t.currency) && /cheque|\bcheck (?:cleared|debit|payment)\b|شيك/i.test([t.type,t.merchant,t.category].join(' ')) && /^(confirmed|ok|posted|matched|reconciled|completed|recorded|auto)$/i.test(t.status));
  const matches=new Map();
  const candidates=isPossibleCheque;
  for(const p of payments){const rows=eligible.filter(t=>candidates(p,t));if(rows.length===1 && payments.filter(q=>candidates(q,rows[0])).length===1)matches.set(p.id,rows[0]);}
  return matches;
}
window.addEventListener('tracker-data',e=>{tracker=e.detail||null;trackerMatches=tracker?matchClearedPayments(PAYMENTS,tracker.recent):new Map();renderAll();});
function renderAll() {
  PAYMENTS = buildPayments();
  document.getElementById('scheduleSource').textContent = 'Verified physical-cheque schedule: 40 quarterly installments on the 1st, garage on October 5, maintenance provisionally April 4, 2030 (confirm the physical cheque date).';
  updateHero();
  updateMetrics();
  renderMonthlyTable();
  renderPayments();
}

// Events
const settingsDialog = document.getElementById('settingsDialog');
document.getElementById('settingsBtn').addEventListener('click', () => { fillSettingsForm(); settingsDialog.showModal(); });
document.getElementById('saveSettingsBtn').addEventListener('click', (e) => { e.preventDefault(); saveSettingsFromForm(); settingsDialog.close(); });
document.getElementById('resetBtn').addEventListener('click', () => {
  if (confirm('Reset all local Queen Valley planner data on this device?')) {
    state = clone(DEFAULT_STATE); saveState(); fillSettingsForm(); renderAll(); settingsDialog.close();
  }
});
document.getElementById('exportCalendarBtn').addEventListener('click', exportCalendar);
document.getElementById('exportDataBtn').addEventListener('click', exportData);
document.getElementById('importDataInput').addEventListener('change', e => { if (e.target.files?.[0]) importData(e.target.files[0]); e.target.value=''; });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(() => {}));
}

renderAll();
