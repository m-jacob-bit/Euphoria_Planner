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

const fmt = new Intl.NumberFormat('en-EG', { maximumFractionDigits: 0 });
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' });
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
function loadState() {
  try {
    const raw = localStorage.getItem(APP_KEY);
    if (!raw) return clone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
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

function saveState() {
  state.lastUpdated = new Date().toISOString();
  localStorage.setItem(APP_KEY, JSON.stringify(state));
}

function money(n) { return `EGP ${fmt.format(Math.round(Number(n || 0)))}`; }
function isoDate(d) { return d.toISOString().slice(0,10); }
function localDate(y,m,d) { return new Date(y, m-1, d, 12, 0, 0); }

function buildPayments() {
  const rows = [];
  let y = 2027, m = 1;
  for (let i = 1; i <= 40; i++) {
    const amount = i === 1 ? 60415 : i === 40 ? 60451 : 60414;
    const due = localDate(y,m,i === 1 ? 1 : 5);
    rows.push({ id:`inst-${i}`, date:due, amount, kind:'Quarterly installment', cheque:true, order:i });
    m += 3;
    if (m > 12) { m -= 12; y += 1; }
  }
  for (let year = 2027; year <= 2031; year++) {
    rows.push({ id:`garage-${year}`, date:localDate(year,10,5), amount:50000, kind:'Garage payment', cheque:false });
  }
  rows.push({ id:'maintenance-2030', date:localDate(2030,4,4), amount:268510, kind:'Maintenance deposit', cheque:false });
  return rows.sort((a,b) => a.date - b.date || a.kind.localeCompare(b.kind));
}
const SCHEDULE_SOURCE = 'queen-valley-payment-schedule';
const KIND_LABELS = {installment: 'Quarterly installment', garage: 'Garage payment', maintenance: 'Maintenance deposit'};

function readSchedule(raw) {
  if (raw?.type !== SCHEDULE_SOURCE || raw.version !== 1 || !Array.isArray(raw.payments) ||
      raw.payments.length !== 46 || typeof raw.source !== 'string' || raw.source.length > 120) throw new Error('Invalid schedule');
  const ids = new Set(), orders = new Set(), calendarIds = new Set();
  const payments = raw.payments.map(p => {
    const match = /^(20[0-9]{2})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.exec(p?.date);
    if (!match || !/^(inst|garage|maintenance|extra)-[0-9]+$/.test(p.id) || typeof p.id !== 'string' ||
        ids.has(p.id) || !Object.hasOwn(KIND_LABELS,p.kind) || !Number.isSafeInteger(p.amount) || p.amount < 1) throw new Error('Invalid payment');
    const date = localDate(+match[1],+match[2],+match[3]);
    if (date.getMonth()+1 !== +match[2] || date.getDate() !== +match[3]) throw new Error('Invalid date');
    if (p.kind === 'installment') {
      if (!Number.isInteger(p.order) || p.order < 1 || p.order > 40 || orders.has(p.order) ||
          !Number.isInteger(p.calendar) || p.calendar < 1 || p.calendar > 40 || calendarIds.has(p.calendar)) throw new Error('Invalid installment');
      orders.add(p.order); calendarIds.add(p.calendar);
    }
    ids.add(p.id);
    return {id:p.id,date,amount:p.amount,kind:KIND_LABELS[p.kind],cheque:p.kind === 'installment',order:p.order, exportId:p.kind === 'installment' ? 'inst-'+p.calendar : p.id};
  });
  if (orders.size !== 40 || payments.filter(p => p.kind === KIND_LABELS.garage).length !== 5 ||
      payments.filter(p => p.kind === KIND_LABELS.maintenance).length !== 1) throw new Error('Incomplete schedule');
  return payments.sort((a,b) => a.date - b.date || a.kind.localeCompare(b.kind) || (a.order || 0)-(b.order || 0));
}

function buildCurrentSchedule() {
  // Older backups have no imported schedule.
  if (!state.paymentSchedule) return buildPayments();
  try { return readSchedule(state.paymentSchedule); } catch { return buildPayments(); }
}
let PAYMENTS = buildCurrentSchedule();

async function importSchedule(file) {
  const message = document.getElementById('scheduleSource');
  try {
    if (file.size > 256000) throw new Error('File too large');
    const schedule = JSON.parse(await file.text());
    readSchedule(schedule);
    const saved = {...state,paymentSchedule:schedule,lastUpdated:new Date().toISOString()};
    localStorage.setItem(APP_KEY,JSON.stringify(saved));
    state = saved;
    renderAll();
  } catch {
    message.textContent = 'Could not import that schedule. Your current schedule was not replaced.';
  }
}

function isPaid(p) { return Boolean(state.paid[p.id]); }
function activePayments() { return PAYMENTS.filter(p => !isPaid(p)); }

function nextBundle() {
  const active = activePayments();
  if (!active.length) return null;
  const first = active[0];
  const cutoff = new Date(first.date);
  cutoff.setDate(cutoff.getDate() + (PAYMENTS.some(p => p.exportId) ? 4 : 1)); // group nearby dues in the imported schedule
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
function salaryFor(date) {
  const s = state.settings;
  return Number(s.salary) * Math.pow(1 + Number(s.raisePct) / 100, annualIncreaseCount(date, s.raiseDate));
}
function rentFor(date) {
  const s = state.settings;
  return Number(s.rent) * Math.pow(1 + Number(s.rentRaisePct) / 100, annualIncreaseCount(date, s.rentRaiseDate));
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
  const candidate = paydayInMonth(date.getFullYear(), date.getMonth());
  return date >= candidate ? candidate : paydayInMonth(date.getFullYear(), date.getMonth() - 1);
}
function nextPayday(start) {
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

  const balanceInput = document.getElementById('chequeBalance');
  balanceInput.value = state.chequeBalance || '';
  const status = document.getElementById('fundingStatus');
  const message = document.getElementById('fundingMessage');
  const bal = Number(state.chequeBalance || 0);
  const gap = protectedAmount - bal;

  if (!state.lastUpdated && bal === 0) {
    status.className = 'status-pill neutral';
    status.textContent = 'Enter your balance';
    message.textContent = 'Use CIB’s “Available to Use” figure, not a remembered balance.';
  } else if (gap <= 0) {
    status.className = 'status-pill good';
    status.textContent = 'FUNDED';
    message.textContent = `${money(Math.abs(gap))} above the protected floor. Leave the protected amount untouched until the payment clears.`;
  } else {
    status.className = 'status-pill bad';
    status.textContent = 'SHORTFALL';
    message.textContent = `Add ${money(gap)} to reach the protected floor for the next payment bundle.`;
  }

  banner.className = 'banner hidden';
  if (days < 0) {
    banner.className = 'banner danger';
    banner.textContent = `Payment appears overdue and is not marked paid. Check CIB immediately and confirm whether the cheque/payment cleared.`;
  } else if (days <= 10 && gap > 0) {
    banner.className = 'banner danger';
    banner.textContent = `${days} day${days===1?'':'s'} left and the cheque account is short by ${money(gap)}. Fix this now.`;
  } else if (days <= 10) {
    banner.className = 'banner warning';
    banner.textContent = `${days} day${days===1?'':'s'} until the next payment. The account is funded; do not spend below ${money(protectedAmount)} until it clears.`;
  }
}

function updateMetrics() {
  const now = currentPayday();
  document.getElementById('payCycle').textContent = `${dateFmt.format(now)} – ${dateFmt.format(cycleEnd(now))}`;
  document.getElementById('nextPayday').textContent = `Next payday: ${dateFmt.format(nextPayday(now))}. Budget amounts cover this whole pay cycle, not a live spending balance.`;
  const salary = salaryFor(now);
  const contribution = recommendedContribution(now);
  const tithe = titheForSalary(salary);
  const life = salary - rentForCycle(now) - contribution - Number(state.settings.emergency) - tithe;
  document.getElementById('monthlyTithe').textContent = money(tithe);
  document.getElementById('titheNote').textContent = 'Your manually entered monthly amount. Change it in Settings.';
  document.getElementById('monthlySave').textContent = money(contribution);
  document.getElementById('monthlySaveNote').textContent = contribution ? 'Reserve this from the salary received on ' + dateFmt.format(now) + '.' : 'No planned contribution for this month.';
  document.getElementById('lifeMoney').textContent = money(life);
  document.getElementById('salaryUsed').textContent = money(salary);
  document.getElementById('monthlyRent').textContent = money(rentForCycle(now));
  const raiseDateLabel = state.settings.raiseDate ? new Date(`${state.settings.raiseDate}-01T12:00:00`) : null;
  document.getElementById('salaryNote').textContent = now < raiseDateLabel
    ? `${state.settings.raisePct}% annual raises assumed from ${monthFmt.format(raiseDateLabel)}.`
    : `Includes ${annualIncreaseCount(now, state.settings.raiseDate)} annual ${state.settings.raisePct}% raise(s).`;
}

function monthIterator(start, count) {
  const out = [];
  let d = paydayInMonth(start.getFullYear(), start.getMonth());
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
    const life = salary - rent - apt - emergency - tithe;
    const dues = paymentDueInCycle(d);
    const dueText = dues.length ? dues.map(p => `${p.kind} ${money(p.amount)}`).join(' + ') : '—';
    const tr = document.createElement('tr');
    const cls = life < 0 ? 'life-bad' : life < Number(state.settings.lifeTarget) ? 'life-tight' : 'life-good';
    tr.innerHTML = `
      <td><strong>${dateFmt.format(d)}</strong><br><small>through ${dateFmt.format(cycleEnd(d))}</small></td>
      <td>${money(salary)}</td>
      <td>${money(rent)}</td>
      <td>${money(apt)}</td>
      <td>${money(emergency)}</td>
      <td>${money(tithe)}</td>
      <td class="${cls}">${money(life)}</td>
      <td>${dueText}</td>`;
    tbody.appendChild(tr);
  }
}

function renderPayments() {
  const list = document.getElementById('paymentList');
  list.innerHTML = '';
  const today = startOfToday();
  for (const p of PAYMENTS) {
    const paid = isPaid(p);
    const row = document.createElement('div');
    row.className = `payment-row ${paid ? 'paid' : ''} ${!paid && p.date < today ? 'overdue' : ''}`;
    row.innerHTML = `
      <div><strong>${dateFmt.format(p.date)}</strong></div>
      <div><div class="payment-kind">${p.kind}</div><div class="subtle">${p.cheque ? `Signed cheque #${p.order}` : 'Property obligation'}</div></div>
      <div class="payment-amount">${money(p.amount)}</div>
      <button class="button ${paid ? 'secondary' : 'primary'}" data-payment-id="${p.id}">${paid ? 'Undo paid' : 'Mark paid'}</button>`;
    list.appendChild(row);
  }
  list.querySelectorAll('[data-payment-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.paymentId;
      if (state.paid[id]) delete state.paid[id]; else state.paid[id] = new Date().toISOString();
      saveState();
      renderAll();
    });
  });
}

function fillSettingsForm() {
  const s = state.settings;
  document.getElementById('salaryInput').value = s.salary;
  document.getElementById('raiseDateInput').value = s.raiseDate;
  document.getElementById('raisePctInput').value = s.raisePct;
  document.getElementById('rentInput').value = s.rent;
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
    salary: Number(document.getElementById('salaryInput').value || 0),
    raiseDate: document.getElementById('raiseDateInput').value || '2027-01',
    raisePct: Number(document.getElementById('raisePctInput').value || 0),
    rent: Number(document.getElementById('rentInput').value || 0),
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
    state = { ...clone(DEFAULT_STATE), ...parsed, settings: { ...clone(DEFAULT_STATE.settings), ...(parsed.settings || {}) }, paid: parsed.paid || {} };
    saveState();
    renderAll();
    alert('Backup restored.');
  } catch (e) {
    alert('Could not restore that backup file.');
  }
}

function renderAll() {
  PAYMENTS = buildCurrentSchedule();
  document.getElementById('scheduleSource').textContent = PAYMENTS.some(p => p.exportId)
    ? 'Imported schedule: ' + state.paymentSchedule.source
    : 'Original schedule. Import the latest cheque schedule to replace it on this device.';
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
document.getElementById('markFundedBtn').addEventListener('click', () => {
  state.chequeBalance = Number(document.getElementById('chequeBalance').value || 0);
  saveState(); renderAll();
});
document.getElementById('chequeBalance').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('markFundedBtn').click(); });
document.getElementById('exportCalendarBtn').addEventListener('click', exportCalendar);
document.getElementById('exportDataBtn').addEventListener('click', exportData);
document.getElementById('importDataInput').addEventListener('change', e => { if (e.target.files?.[0]) importData(e.target.files[0]); e.target.value=''; });

document.getElementById('scheduleInput').addEventListener('change', e => {
  if (e.target.files?.[0]) importSchedule(e.target.files[0]);
  e.target.value = '';
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

renderAll();
