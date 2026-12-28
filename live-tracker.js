'use strict';
/* Google Sheets read-only. Financial data and bearer tokens are never written to storage,
   URLs, service-worker caches, analytics or GitHub. Only nonsecret connection settings
   are retained locally. No raw bank SMS ranges are requested. */
(() => {
const SCOPE='https://www.googleapis.com/auth/spreadsheets.readonly';
const KEY='queenValleyPlanner.liveSettings.v1';
// Public application identifier, not a credential/secret. No spreadsheet ID is shipped.
const DEFAULT_CLIENT_ID='44303339651-95ao48vpha56vb0qerd5c79o02stssl5.apps.googleusercontent.com';
const RANGES=["'Pay cycle'!A1:B35","Summary!A17:B39","Balances!A1:D15","'Card statements'!A1:H100","'Balance review'!A3:J50","Transactions!A1:L","Transactions!Q1:S","'Pay cycle'!A38:B55"];
const val=(s)=>String(s??'').trim();
const normalized=s=>val(s).toLowerCase();
function amount(s){const n=val(s).replace(/,/g,'');return /^-?\d+(?:\.\d+)?$/.test(n)&&Number.isFinite(Number(n))?Number(n):null;}
function rowMap(rows){return new Map(rows.filter(r=>r[0]).map(r=>[normalized(r[0]),r[1]]));}
function parseSnapshot(valueRanges){
  if(!Array.isArray(valueRanges)||valueRanges.length!==RANGES.length)throw Error('Tracker response did not contain the expected tabs.');
  const [cycle,summary,balances,cards,review,transactions,extra,cashFlow]=valueRanges.map(x=>x.values||[]);
  const c=rowMap(cycle),s=rowMap(summary),f=rowMap(cashFlow);
  const start=val(c.get('current cycle starts')), net=amount(c.get('net recorded spending'));
  if(!start||net===null||normalized(balances[0]?.[0])!=='account'||normalized(transactions[0]?.[0])!=='date')throw Error('This spreadsheet does not match the current expense tracker.');
  const categoryHeader=cycle.findIndex(r=>normalized(r[0])==='category');
  if(categoryHeader<0)throw Error('Pay-cycle categories are missing.');
  let categories=cycle.slice(categoryHeader+1).filter(r=>r[0]&&amount(r[1])!==null).map(r=>[val(r[0]),amount(r[1])]);
  const accountRows=balances.filter(r=>r[0]&&['cib','cib queen valley','bdc','nbe','cib credit card','bdc credit card'].includes(normalized(r[0]))).map(r=>({name:val(r[0]),balance:amount(r[1]),asOf:val(r[2]),source:val(r[3]),credit:/credit card/i.test(r[0])}));
  const statements=cards.slice(1).filter(r=>r[1]&&r[4]!==''&&amount(r[4])!==null).map(r=>({bank:val(r[1]),ending:val(r[2]),month:val(r[3]),due:amount(r[4]),minimum:amount(r[5]),deadline:val(r[6]),status:val(r[7])}));
  const gaps=review.slice(1).filter(r=>r[0]&&amount(r[7])!==null&&Math.abs(amount(r[7]))>.005).map(r=>({date:val(r[0]),account:val(r[1]),gap:amount(r[7]),explanation:val(r[9])}));
  const ids=new Set();const recent=[];
  for(let i=1;i<transactions.length;i++){
    const r=transactions[i];if(!r[0]||!r[11]||ids.has(r[11]))continue;ids.add(r[11]);
    if(amount(r[5])===null)continue;
    recent.push({date:val(r[0]),bank:val(r[2]),type:val(r[3]),direction:val(r[4]),amount:amount(r[5]),currency:val(r[6]),merchant:val(r[7]),category:val(r[8]),status:val(r[10]),account:val(extra[i]?.[0]),fee:amount(extra[i]?.[1])});
  }
  const flow={gross:amount(f.get('actual gross spending')),cardSpend:amount(f.get('credit card purchases')),noncard:amount(f.get('non-card spending and fees')),repayments:amount(f.get('credit card repayments')),loans:amount(f.get('loans issued')),pending:amount(f.get('unclassified outgoing')),outflow:amount(f.get('recorded cash-account outflow')),verifiedCash:amount(f.get('everyday cib last verified balance')),estimatedCash:amount(f.get('everyday cib expected balance')),cibReserve:amount(f.get('cib latest statement reserve')),bdcReserve:amount(f.get('bdc latest statement reserve')),rentDate:val(f.get('assumed rent due date')),rentReserve:amount(f.get('projected remaining rent')),afterReserves:amount(f.get('projected cash after known reserves')),cibUsed:amount(f.get('cib used credit at last observation')),bdcUsed:amount(f.get('bdc used credit at last observation')),debt:val(f.get('current card debt'))};
  return {flow,start,net,gross:amount(c.get('gross recorded spending')),reimbursements:amount(c.get('reimbursements')),pending:amount(c.get('pending classification (outgoing)')),salary:amount(c.get('opening salary / expected salary')),salaryStatus:val(c.get('salary status')),nextStart:val(c.get('next scheduled start')),categories, accountRows, statements,gaps,recent, flags:amount(s.get('balance reconciliation flags')), reviewCount:amount(s.get('rows to review (all months)')),monthNet:amount(s.get('net recorded spending')),syncedAt:new Date().toISOString()};
}
if(typeof module!=='undefined')module.exports={parseSnapshot,amount,RANGES};
if(typeof document==='undefined')return;
const $=id=>document.getElementById(id);
const panel=$('liveTracker');if(!panel)return;
const status=$('liveStatus'),dataBox=$('liveData'),connect=$('liveConnect'),refresh=$('liveRefresh'),disconnect=$('liveDisconnect'),settings=$('liveConfig');
let config={},token='',expiration=0,latest=null,busy=false,tokenClient=null;
try{config=JSON.parse(localStorage.getItem(KEY))||{};}catch{}
$('liveClientId').value=config.clientId||DEFAULT_CLIENT_ID;
$('liveSheetId').value=config.sheetId||'';
const money=n=>n===null?'Unknown':'EGP '+new Intl.NumberFormat('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const time=s=>s?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',dateStyle:'medium',timeStyle:'short'}).format(new Date(s))+' Cairo time':'Unknown';
function setStatus(s){status.textContent=s;}
function buttons(){connect.disabled=busy;refresh.disabled=busy||!token;disconnect.disabled=busy||!token&&!latest;}
function getConfig(){const c=val($('liveClientId').value);let id=val($('liveSheetId').value);const found=id.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/);if(found)id=found[1];if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(c)||!/^[A-Za-z0-9_-]{20,100}$/.test(id))throw Error('Enter a valid Google OAuth client ID and the tracker URL or spreadsheet ID.');return{clientId:c,sheetId:id};}
function makeRow(text,sub,value){const li=document.createElement('li'),left=document.createElement('span'),label=document.createElement('strong'),small=document.createElement('small'),right=document.createElement('strong');label.textContent=text;small.textContent=sub;small.style.display='block';left.append(label,small);right.textContent=value;li.append(left,right);return li;}
function rows(id,items){const list=$(id);list.replaceChildren(...items);}
function render(d){latest=d;dataBox.hidden=false;
  $('liveCycleStart').textContent='Actual cycle starts: '+d.start+' • '+d.salaryStatus;
  $('liveSpend').textContent=money(d.net);$('livePending').textContent=money(d.pending);
  $('liveCalendarSpend').textContent=money(d.monthNet);
  $('liveFlags').textContent=d.flags===null?'Unknown':String(d.flags);
  $('liveReviewCount').textContent=d.reviewCount===null?'Unknown':String(d.reviewCount);
  $('liveTimestamp').textContent='Fetched '+time(d.syncedAt)+'. Balances below are the latest recorded observations, not direct bank feeds.';
  const f=d.flow;
  $('liveExpectedCash').textContent=money(f.estimatedCash);
  $('liveCashOutflow').textContent=money(f.outflow);
  $('liveAfterReserves').textContent=money(f.afterReserves);
  const everyday=d.accountRows.find(x=>normalized(x.name)==='cib');
  $('liveExpectedCashNote').textContent=everyday?.asOf?'Estimated from balance observed '+everyday.asOf+' plus recorded movements.':'No dated cash balance available.';
  rows('liveCashFlow',[makeRow('Actual gross expenses','Card and non-card expenses; net spending is shown above',money(f.gross)),makeRow('Card purchases','Already included in actual spending',money(f.cardSpend)),makeRow('Non-card spending and fees','Included in actual spending',money(f.noncard)),makeRow('Card repayments','Cash outflow, not new spending',money(f.repayments)),makeRow('Loans issued','Cash lent, not new spending',money(f.loans)),makeRow('Pending outflows','Requires classification',money(f.pending)),makeRow('Recorded cash-account outflow','Excludes transfers between your own cash accounts',money(f.outflow))]);
  rows('liveReserves',[makeRow('Projected remaining rent',f.rentDate?'Assumed due '+f.rentDate+'; based on past rent and recorded payments':'Due date not known',money(f.rentReserve)),makeRow('CIB latest statement reserve','Zero if marked paid; otherwise reserve latest statement until verified',money(f.cibReserve)),makeRow('BDC latest statement reserve','Zero if marked paid; otherwise reserve latest statement until verified',money(f.bdcReserve)),makeRow('Cash after these reserves','Before unbilled card debt, other bills and commitments; not a spending allowance',money(f.afterReserves))]);
  rows('liveLiability',[makeRow('Current total card debt','Exact billed and unbilled debt requires bank confirmation',f.debt||'Unknown'),makeRow('CIB used credit at last observation','Estimate only; may include pending holds',money(f.cibUsed)),makeRow('BDC used credit at last observation','Estimate only; may include pending holds',money(f.bdcUsed))]);
  rows('liveCategories',d.categories.filter(x=>x[1]!==0).sort((a,b)=>b[1]-a[1]).map(([n,a])=>makeRow(n,'',money(a))));
  rows('liveCash',d.accountRows.filter(x=>!x.credit&&!/^(cib queen valley|cib salary)$/i.test(x.name)).map(x=>makeRow(x.name==='CIB'?'CIB Everyday':x.name,x.asOf?x.asOf+' • '+x.source:x.source||'Not verified',money(x.balance))));
  rows('liveCredit',d.accountRows.filter(x=>x.credit).map(x=>makeRow(x.name,'Available credit only • '+(x.asOf||'No observation date'),money(x.balance))));
  rows('liveStatements',d.statements.map(x=>makeRow(x.bank+' '+x.ending+' • '+x.month,normalized(x.status)==='paid'?'Paid • statement deadline '+(x.deadline||'unknown'):'Statement deadline '+(x.deadline||'unknown')+' | Minimum '+money(x.minimum)+' | '+(x.status||'Status not confirmed'),money(x.due))));
  rows('liveGaps',d.gaps.map(x=>makeRow(x.account+' • '+x.date,x.explanation||'Unexplained movement',money(x.gap))));
  if(!d.gaps.length)$('liveGaps').append(makeRow('No gaps in recent rows','',''));
  renderTransactions();
  window.dispatchEvent(new CustomEvent('tracker-data',{detail:d}));
}
function renderTransactions(){if(!latest)return;const q=normalized($('liveSearch').value);const rs=latest.recent.filter(x=>!q||[x.date,x.merchant,x.category,x.account,x.type,x.status].some(v=>normalized(v).includes(q)));
  rows('liveTransactions',rs.slice(0,100).map(x=>makeRow(x.merchant||x.type,x.date+' • '+[x.account||x.bank,x.category,x.status,x.fee?('Fee '+money(x.fee)):''].filter(Boolean).join(' • '),(x.direction==='Out'?'-':x.direction==='In'?'+':'')+x.currency+' '+new Intl.NumberFormat('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2}).format(x.amount))));
  if(!rs.length)$('liveTransactions').append(makeRow('No matching transactions','',''));
}
function clearLive(){token='';expiration=0;latest=null;dataBox.hidden=true;['liveCycleStart','liveSpend','livePending','liveCalendarSpend','liveFlags','liveReviewCount','liveTimestamp','liveExpectedCash','liveExpectedCashNote','liveCashOutflow','liveAfterReserves'].forEach(id=>$(id).textContent='');$('liveSearch').value='';['liveCategories','liveCash','liveCredit','liveStatements','liveGaps','liveTransactions','liveCashFlow','liveReserves','liveLiability'].forEach(id=>$(id).replaceChildren());buttons();window.dispatchEvent(new CustomEvent('tracker-data',{detail:null}));}
async function fetchLive(){if(busy||!token)return;if(Date.now()>=expiration){clearLive();setStatus('Google session expired. Reconnect to refresh.');return;}
  busy=true;buttons();setStatus('Refreshing private tracker…');
  try{
    const url=new URL('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(config.sheetId)+'/values:batchGet');RANGES.forEach(r=>url.searchParams.append('ranges',r));url.searchParams.set('valueRenderOption','FORMATTED_VALUE');
    const res=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(res.status===401){clearLive();throw Error('Google session expired. Reconnect to refresh.');}
    if(res.status===403)throw Error('Google denied access. Check authorization, the Sheets API and spreadsheet permissions.');
    if(!res.ok)throw Error('Could not read the tracker (HTTP '+res.status+'). Check the spreadsheet URL and try again.');
    const payload=await res.json();render(parseSnapshot(payload.valueRanges));setStatus('Connected • read-only. No changes made to your tracker.');
  }catch(e){if(latest)clearLive();setStatus((e.message||'Refresh failed.')+' Live figures are hidden until refreshed.');}
  finally{busy=false;buttons();}
}
connect.addEventListener('click',()=>{
  if(busy)return;try{const next=getConfig();if(next.sheetId!==config.sheetId||next.clientId!==config.clientId)clearLive();config=next;
    localStorage.setItem(KEY,JSON.stringify(config));
    if(!window.google?.accounts?.oauth2)throw Error('Google sign-in is not loaded. Check the internet connection and reload this app.');
    tokenClient=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope:SCOPE,include_granted_scopes:false,callback:r=>{
      if(r.error){setStatus('Google authorization was not completed. Try connecting again.');return;}
      if(!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE)){setStatus('Read-only Sheets permission was not granted.');return;}
      token=r.access_token;expiration=Date.now()+Math.max(0,Number(r.expires_in||0)-30)*1000;buttons();fetchLive();
    },error_callback:()=>setStatus('Google sign-in could not open or was closed. Try in Safari if the home-screen app blocks the popup.')});
    setStatus('Waiting for Google consent…');tokenClient.requestAccessToken({prompt:''});
  }catch(e){setStatus(e.message);}
});
refresh.addEventListener('click',fetchLive);
disconnect.addEventListener('click',()=>{const old=token;clearLive();if(old&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(old,()=>{});setStatus('Disconnected locally. You can also revoke app access in your Google Account permissions.');});
$('liveSearch').addEventListener('input',renderTransactions);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)fetchLive();});
window.addEventListener('pageshow',()=>{if(token)fetchLive();});
setInterval(()=>{if(!document.hidden&&token)fetchLive();},120000);
settings.open=!config.clientId||!config.sheetId;
buttons();
})();