'use strict';
// Imported files stay on this device. Never keep raw SMS, notes, or merchant text.
const EXPENSE_STORAGE = 'queenValleyPlanner.expenses.v1';
const EXPENSE_FILE = 'queen-valley-expense-snapshot-v1';
const cairoDay = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts().map(x=>[x.type,x.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
};
const expNorm = v => String(v ?? '').trim().toLowerCase();
function expenseDate(value) {
  let s = String(value ?? '').trim();
  let m = s.match(/^(\d{4})-(\d\d)-(\d\d)(?:[ T].*)?$/);
  if (!m) {
    const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/);
    if (us) m = [s,us[3],us[1].padStart(2,'0'),us[2].padStart(2,'0')];
  }
  if (!m) return '';
  const key = m.slice(1,4).join('-');
  const d = new Date(key+'T12:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0,10)===key ? key : '';
}
function expenseLocalKey(d) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function expenseNumber(value) {
  const s = String(value ?? '').trim().replace(/^EGP\s*/i,'').replace(/\s*EGP$/i,'').replace(/,/g,'');
  return /^-?\d+(?:\.\d+)?$/.test(s) && Number.isFinite(Number(s)) ? Math.round(Number(s)*100) : null;
}
function expenseCSV(text) {
  text = text.replace(/^\uFEFF/,'');
  const data=[]; let row=[],field='',quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"'){
      if(quoted && text[i+1]==='"'){field+='"';i++;}
      else if(quoted || field==='') quoted=!quoted;
      else field+=c;
    }else if(!quoted && c===','){row.push(field);field='';}
    else if(!quoted && (c==='\n'||c==='\r')){
      row.push(field);data.push(row);row=[];field='';
      if(c==='\r'&&text[i+1]==='\n')i++;
    }else field+=c;
  }
  if(quoted) throw new Error('The CSV ended inside a quoted field.');
  if(row.length||field) {row.push(field);data.push(row);}
  return data;
}
function expenseState() {
  try {return JSON.parse(localStorage.getItem(EXPENSE_STORAGE))||{};} catch{return {};}
}
function expenseSkip(t) {
  return /^(own transfer|internal transfer|card payment|credit card payment|credit card repayment|rent|tithe|emergency saving|emergency savings|queen valley|apartment|apartment savings|property payment|property installment)$/.test(t);
}
function expenseRollup(rows) {
  const groups=new Map(), ids=new Set();
  let ignored=0;
  for(const raw of rows) {
    const [date,type,direction,amount,currency,category,status,id]=raw;
    const day=expenseDate(date), cents=expenseNumber(amount);
    const cls=expNorm(category), kind=expNorm(type), dir=expNorm(direction), st=expNorm(status);
    if(dir!=='out')continue;
    if(id && ids.has(id))continue;
    if(id)ids.add(id);
    if(!day||cents===null||cents<=0||expNorm(currency)!=='egp'||/^(failed|declined|reversed|cancelled|canceled|void|pending|duplicate)$/.test(st)){ignored++;continue;}
    if(expenseSkip(cls)||expenseSkip(kind))continue;
    let tag=(String(category||'').trim()||'Uncategorized').slice(0,65), review=false;
    if(st==='check' || /transfer/.test(kind)&&(!cls||/^(transfers?|uncategorized|other)$/.test(cls)) || /withdrawal|cash advance/.test(kind) || !cls || cls==='uncategorized'){
      tag='Needs review';review=true;
    }
    const k=JSON.stringify([day,tag,review]);
    groups.set(k,(groups.get(k)||0)+cents);
  }
  return {daily:Array.from(groups,([key,cents])=>[...JSON.parse(key),cents]),ignored};
}
function unpackExpenseCSV(input,state) {
  const [keys=[],...body]=expenseCSV(input);
  const index=name=>keys.findIndex(x=>expNorm(x)===name);
  if(['date','type','direction','amount','currency','category'].every(x=>index(x)>=0)){
    const cols=['date','type','direction','amount','currency','category','status','id'].map(index);
    const {daily,ignored}=expenseRollup(body.map(r=>cols.map(i=>r[i])));
    return {...state,daily,ignored,expensesImportedAt:new Date().toISOString()};
  }
  if(['account','balance (egp)','last updated','source','type'].every(x=>index(x)>=0)){
    const row=body.find(r=>expNorm(r[index('account')])==='cib'&&expNorm(r[index('type')])==='bank account (debit)');
    if(!row||expenseNumber(row[index('balance (egp)')])===null||!expenseDate(row[index('last updated')]))throw new Error('No dated CIB everyday debit-account balance was found.');
    return {...state,balance:{cents:expenseNumber(row[index('balance (egp)')]),asOf:String(row[index('last updated')]).slice(0,32),source:String(row[index('source')]||'').slice(0,20)}};
  }
  throw new Error('Choose a CSV from the Transactions or Balances tab of your tracker.');
}
function unpackExpenseSnapshot(raw) {
  if(raw?.format!==EXPENSE_FILE||!Array.isArray(raw.daily)||raw.daily.length>20000)throw new Error('This is not a Queen Valley expense snapshot.');
  if(raw.daily.some(x=>!Array.isArray(x)||x.length!==4||expenseDate(x[0])!==x[0]||typeof x[1]!=='string'||x[1].length>65||typeof x[2]!=='boolean'||!Number.isSafeInteger(x[3])||x[3]<=0))throw new Error('This snapshot contains invalid expense totals.');
  const b=raw.balance;
  if(b&&(!Number.isSafeInteger(b.cents)||!expenseDate(b.asOf)))throw new Error('This snapshot contains an invalid balance.');
  return {daily:raw.daily,ignored:Number(raw.ignored)||0,expensesImportedAt:new Date(raw.expensesImportedAt).toISOString(),balance:b?{cents:b.cents,asOf:String(b.asOf).slice(0,32),source:String(b.source||'').slice(0,20)}:null};
}
function expenseRender() {
  const box=document.querySelector('#everydayExpenses');
  if(!box)return;
  const data=expenseState();
  const today=cairoDay(), d=new Date(today+'T12:00:00'), start=currentPayday(d), stop=nextPayday(start);
  const lo=expenseLocalKey(start), hi=expenseLocalKey(stop);
  const dateBox=box.querySelector('#expensesCycle');
  dateBox.textContent=dateFmt.format(start)+' – '+dateFmt.format(cycleEnd(start));
  const groups=new Map();let spent=0,review=0;
  for (const [day,tag,needsReview,cents] of data.daily||[]) {
    if(day<lo||day>=hi||day>today)continue;
    if(needsReview){review+=cents;continue;}
    spent+=cents;groups.set(tag,(groups.get(tag)||0)+cents);
  }
  const epoch=new Date(data.expensesImportedAt);
  const synced=Number.isFinite(+epoch);
  const balance=data.balance;
  const cash=new Intl.NumberFormat('en-EG',{maximumFractionDigits:2,minimumFractionDigits:2});
  const egp=amount=>'EGP '+cash.format(amount/100);
  box.querySelector('#expensesSpent').textContent=synced?egp(spent):'—';
  box.querySelector('#expensesReview').textContent=synced?egp(review):'—';
  box.querySelector('#expensesBalance').textContent=balance?egp(balance.cents):'—';
  const asOf=box.querySelector('#expensesBalanceAsOf');
  asOf.textContent=balance?'CIB snapshot: '+balance.asOf+(balance.source?' · '+balance.source:'')+'. Not a live balance.':'No CIB everyday balance imported.';
  box.querySelector('#expenseSource').textContent=synced?'Snapshot saved '+new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}).format(epoch)+' Cairo time. Reimport to refresh.':'Import the snapshot or a CSV to see your expenses.';
  const rows=box.querySelector('#expensesCategories');
  rows.replaceChildren();
  for(const [tag,amount] of [...groups].sort((a,b)=>b[1]-a[1])){
    const li=document.createElement('li'),label=document.createElement('span'),value=document.createElement('strong');
    label.textContent=tag;value.textContent=egp(amount);li.append(label,value);rows.append(li);
  }
  box.querySelector('#expensesCategoryDetail').hidden=!rows.childElementCount;
  box.querySelector('#clearExpenseData').hidden=!synced&&!balance;
}
if(typeof document!=='undefined'){
  const input=document.querySelector('#expenseImport');
  const message=document.querySelector('#expenseImportMessage');
  input.addEventListener('change',async()=>{
    try{
      const file=input.files?.[0]; if(!file)return;
      if(file.size>8000000)throw new Error('Choose a tracker export smaller than 8 MB.');
      const text=(await file.text()).replace(/^\uFEFF/,'').trimStart();
      const data=text.startsWith('{')?unpackExpenseSnapshot(JSON.parse(text)):unpackExpenseCSV(text,expenseState());
      localStorage.setItem(EXPENSE_STORAGE,JSON.stringify(data));
      expenseRender();message.textContent='Imported on this device.';
    }catch(e){message.textContent=e instanceof SyntaxError?'This file isn’t a valid expense export.':e.message||'Could not import this file.';}
    finally{input.value='';}
  });
  document.querySelector('#clearExpenseData').addEventListener('click',()=>{
    if(!confirm('Remove the imported expense data from this device?'))return;
    localStorage.removeItem(EXPENSE_STORAGE);expenseRender();message.textContent='Local expenses removed.';
  });
  document.querySelector('#settingsDialog').addEventListener('close',()=>expenseRender());
  window.addEventListener('pageshow',expenseRender);
  expenseRender();
}
if(typeof module!=='undefined') module.exports={expenseRollup,expenseCSV,expenseDate,unpackExpenseCSV,EXPENSE_FILE};
