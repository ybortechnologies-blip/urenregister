(function(){
  'use strict';
  var KEY='uren-data', BKEY='uren-backups';
  var $ = function(id){ return document.getElementById(id); };
  var eur = new Intl.NumberFormat('nl-BE',{style:'currency',currency:'EUR'});
  var MONTHS = ['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
  var DAYS = ['zondag','maandag','dinsdag','woensdag','donderdag','vrijdag','zaterdag'];
  var MOMENT_LBL = {start:'begin dag',mid:'tussendoor',end:'einde dag'};
  var PIN = '<svg class="pin" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
  var state=null, editingId=null, confirmId=null, momentTouched=false, autoField=null, autoMsg='';

  // ---------- opslag op het toestel ----------
  function load(){
    try{ var s=localStorage.getItem(KEY); if(s) return Promise.resolve(JSON.parse(s)); }catch(e){}
    return fetch('seed.json',{cache:'no-store'}).then(function(r){ return r.ok?r.json():null; }).catch(function(){ return null; });
  }
  function blank(){ return {rates:{drive:25,site:45},vat:{on:false,pct:21},freeDrive:30,entries:[],biz:{name:'',street:'',city:'',phone:'',email:'',kbo:'',iban:'',bic:'',cName:'',cStreet:'',cCity:'',cVat:'',term:30,nextNo:new Date().getFullYear()+'-001'},running:null,locOn:true}; }
  function fix(s){
    s=s||blank();
    if(s.freeDrive==null) s.freeDrive=30;
    if(s.locOn==null) s.locOn=true;
    s.vat={on:false,pct:21};
    if(!s.biz) s.biz=blank().biz;
    if(!Array.isArray(s.entries)) s.entries=[];
    s.entries.forEach(function(e){ if(e.time && !e.from) e.from=e.time; delete e.time; });
    var seen={}; s.entries.slice().sort(function(a,b){ return a.date<b.date?-1:a.date>b.date?1:(a.id<b.id?-1:1); }).forEach(function(e){ if(e.start===undefined) e.start=!seen[e.date]; if(e.start) seen[e.date]=true; if(!e.moment) e.moment=e.start?'start':'end'; e.start=(e.moment==='start'); });
    return s;
  }
  function persist(){
    var json=JSON.stringify(state);
    localStorage.setItem(KEY, json);
    // dagelijkse reservekopie op het toestel (laatste 10 dagen)
    try{
      var b=JSON.parse(localStorage.getItem(BKEY)||'{}'), d=todayStr(); b[d]=json;
      Object.keys(b).sort().reverse().slice(10).forEach(function(k){ delete b[k]; });
      localStorage.setItem(BKEY, JSON.stringify(b));
    }catch(e){}
    $('savedAt').textContent='Bewaard '+nowHM();
    syncSoon();
  }

  // ---------- automatisch naar Google Drive (via eigen Apps Script) ----------
  var SKEY='uren-sync', syncTimer=null, syncBusy=false;
  function syncCfg(){ try{ return JSON.parse(localStorage.getItem(SKEY)||'{}')||{}; }catch(e){ return {}; } }
  function syncSet(c){ try{ localStorage.setItem(SKEY, JSON.stringify(c)); }catch(e){} syncShow(); }
  function syncShow(msg, kind){
    var c=syncCfg(), b=$('syncBadge'), t=$('syncAt'); if(!b) return;
    if(!c.url){ b.textContent='niet gekoppeld'; b.className='sync-badge'; t.textContent=''; }
    else if(c.dirty){ b.textContent='wacht op versturen'; b.className='sync-badge warn'; t.textContent='· Drive …'; }
    else { b.textContent='✓ '+(c.last||''); b.className='sync-badge ok'; t.textContent=c.last?'· Drive ✓ '+c.last:''; }
    $('syncOff').hidden=!c.url;
    if(msg!=null){ var s=$('syncStatus'); s.textContent=msg; s.className='status'+(kind?' '+kind:''); }
  }
  function syncSoon(){ var c=syncCfg(); if(!c.url) return; if(!c.dirty){ c.dirty=true; syncSet(c); } clearTimeout(syncTimer); syncTimer=setTimeout(syncNow, 4000); }
  function syncNow(manual){
    var c=syncCfg(); if(!c.url || syncBusy) return Promise.resolve(false);
    if(!navigator.onLine){ if(manual) syncShow('Geen internet. Ik verstuur het zodra je weer online bent.','warn'); return Promise.resolve(false); }
    syncBusy=true;
    var body=JSON.stringify(Object.assign({}, state, {_sent:new Date().toISOString()}));
    function done(ok, msg){
      syncBusy=false; var c2=syncCfg();
      if(ok){ c2.dirty=false; c2.last=nowHM()+' '+shortDate(todayStr()); syncSet(c2); syncShow(manual?msg:null, 'ok'); }
      else { syncShow(manual?msg:null, 'warn'); }
      return ok;
    }
    return fetch(c.url,{method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:body, redirect:'follow'})
      .then(function(r){ return r.text(); })
      .then(function(t){ var j=null; try{ j=JSON.parse(t); }catch(e){}
        if(j && j.ok) return done(true, 'Verstuurd naar Google Drive ('+j.bonnen+' bonnen).');
        return done(false, 'Google gaf een fout terug'+(j&&j.fout?': '+j.fout:'. Kijk of de koppel-link klopt en of de toegang op "Iedereen" staat.'));
      })
      .catch(function(){
        // sommige browsers lezen het antwoord van Google niet: dan blind versturen
        return fetch(c.url,{method:'POST', mode:'no-cors', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:body})
          .then(function(){ return done(true, 'Verstuurd naar Google Drive.'); }, function(){ return done(false, 'Versturen lukte niet. Ik probeer het later opnieuw.'); });
      });
  }
  window.addEventListener('online', function(){ if(syncCfg().dirty) syncNow(); });
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState==='visible' && syncCfg().dirty) syncNow(); });
  function save(okMsg){
    try{ persist(); render(); showImport(); status(okMsg||'Opgeslagen','ok'); }
    catch(e){ render(); status('Opslaan mislukt: het geheugen van de browser is vol of geblokkeerd.','warn'); }
  }
  if(navigator.storage && navigator.storage.persist){ try{ navigator.storage.persist(); }catch(e){} }

  // ---------- hulpfuncties ----------
  function pad(n){ return (n<10?'0':'')+n; }
  function ymd(d){ return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }
  function toDate(ds){ return new Date(ds+'T12:00:00'); }
  function todayStr(){ return ymd(new Date()); }
  function addDays(ds,n){ var d=toDate(ds); d.setDate(d.getDate()+n); return ymd(d); }
  function dayName(ds){ if(!/^\d{4}-\d{2}-\d{2}$/.test(ds||'')) return ''; var d=toDate(ds); return DAYS[d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()]; }
  function shortDate(ds){ var d=toDate(ds); return d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3); }
  function dayTag(ds){ var diff=Math.round((toDate(todayStr())-toDate(ds))/86400000); return diff===0?'vandaag':diff===1?'gisteren':diff===-1?'morgen':''; }
  function weekInfo(ds){
    var d=toDate(ds), dow=(d.getDay()+6)%7, mon=addDays(ds,-dow);
    var thu=toDate(addDays(mon,3)), jan4=new Date(thu.getFullYear(),0,4,12), jdow=(jan4.getDay()+6)%7;
    var w1=new Date(jan4); w1.setDate(jan4.getDate()-jdow);
    return {mon:mon, sun:addDays(mon,6), week:1+Math.round((toDate(mon)-w1)/604800000)};
  }
  function span(e){ return e.from&&e.to ? e.from+' – '+e.to : e.from ? 'vanaf '+e.from : e.to ? 'tot '+e.to : ''; }
  function spanMin(f,t){ if(!f||!t) return 0; var a=+f.slice(0,2)*60+ +f.slice(3,5), b=+t.slice(0,2)*60+ +t.slice(3,5); if(b<a) b+=1440; return b-a; }
  function parseMin(v){
    v=String(v||'').trim().toLowerCase().replace(/\s+/g,'');
    if(!v) return 0;
    var m=v.match(/^(\d{1,2})u(?:(\d{1,2})(?:min)?)?$/);
    if(!m) return NaN;
    var mm=m[2]?+m[2]:0; if(mm>59) return NaN;
    return (+m[1])*60+mm;
  }
  function parseNum(v){ var n=parseFloat(String(v).replace(',','.')); return isFinite(n)?n:NaN; }
  function fmtH(min){ var h=Math.floor(min/60), m=min%60; return h+'u'+(m?pad(m):''); }
  function cents(x){ return Math.round(x*100)/100; }
  function amt(e, bd){ return cents(bd/60*state.rates.drive + e.site/60*state.rates.site); }
  function el(tag, cls, text){ var x=document.createElement(tag); if(cls) x.className=cls; if(text!=null) x.textContent=text; return x; }
  function nowHM(){ var d=new Date(); return pad(d.getHours())+':'+pad(d.getMinutes()); }
  function mapUrl(lat,lon){ return 'https://www.openstreetmap.org/?mlat='+lat+'&mlon='+lon+'#map=18/'+lat+'/'+lon; }

  function isFreeMoment(mo){ return mo==='start' || mo==='end'; }
  function billMap(){
    var m={}, used={};
    state.entries.slice().sort(function(a,b){ return a.date<b.date?-1:a.date>b.date?1:(a.id<b.id?-1:1); }).forEach(function(e){
      if(!isFreeMoment(e.moment)){ m[e.id]=e.drive; return; }
      var k=e.date+'|'+e.moment, u=used[k]||0, f=Math.min(Math.max(0,state.freeDrive-u), e.drive);
      used[k]=u+f; m[e.id]=e.drive-f;
    });
    return m;
  }
  function freeLeft(date, excludeId, mo){
    if(!isFreeMoment(mo)) return 0;
    var u=0; state.entries.forEach(function(e){ if(e.date===date && e.moment===mo && e.id!==excludeId) u+=e.drive; });
    return Math.max(0, state.freeDrive-u);
  }
  function sumRange(a, b, bm){ var s=0; state.entries.forEach(function(e){ if(e.date>=a && e.date<=b) s+=amt(e, bm[e.id]); }); return cents(s); }

  // ---------- weergave ----------
  var view='day', anchor=todayStr();
  try{ var sv=JSON.parse(localStorage.getItem('uren-view')||'null'); if(sv && /^(day|week|month)$/.test(sv.view)) view=sv.view; }catch(e){}
  function remember(){ try{ localStorage.setItem('uren-view', JSON.stringify({view:view})); }catch(e){} }
  function range(){
    if(view==='day') return [anchor, anchor];
    if(view==='week'){ var w=weekInfo(anchor); return [w.mon, w.sun]; }
    return [anchor.slice(0,7)+'-01', anchor.slice(0,7)+'-31'];
  }
  function setView(v, a){ view=v; if(a) anchor=a; remember(); confirmId=null; render(); }
  function shift(k){
    if(view==='day') anchor=addDays(anchor,k);
    else if(view==='week') anchor=addDays(anchor,7*k);
    else { var y=+anchor.slice(0,4), mo=+anchor.slice(5,7)-1+k; y+=Math.floor(mo/12); mo=((mo%12)+12)%12; var key=y+'-'+pad(mo+1); anchor = todayStr().slice(0,7)===key ? todayStr() : key+'-01'; }
    confirmId=null; render();
  }
  function periodLabel(){
    if(view==='day') return dayName(anchor);
    if(view==='week') return 'week '+weekInfo(anchor).week;
    return MONTHS[+anchor.slice(5,7)-1]+' '+anchor.slice(0,4);
  }
  function periodEntries(){
    var r=range();
    return state.entries.filter(function(e){ return e.date>=r[0] && e.date<=r[1]; }).sort(function(a,b){
      if(a.date!==b.date){ var asc=a.date<b.date?-1:1; return view==='month' ? -asc : asc; }
      var ta=a.from||'99:99', tb=b.from||'99:99'; return ta<tb?-1:ta>tb?1:(a.id<b.id?-1:1);
    });
  }
  function totals(list, bm){
    var d=0,db=0,s=0; list.forEach(function(e){ d+=e.drive; db+=bm[e.id]; s+=e.site; });
    var dE=cents(db/60*state.rates.drive), sE=cents(s/60*state.rates.site), ex=cents(dE+sE);
    return {d:d,db:db,s:s,dE:dE,sE:sE,ex:ex,vat:0,inc:ex};
  }

  function render(){
    var bm=billMap(), list=periodEntries(), t=totals(list, bm), r=range(), today=todayStr();
    ['day','week','month'].forEach(function(v){ $('v'+v.charAt(0).toUpperCase()+v.slice(1)).setAttribute('aria-pressed', String(view===v)); });
    var title=$('navTitle'); title.textContent='';
    if(view==='day'){
      title.textContent=dayName(anchor); var tg=dayTag(anchor); if(tg) title.appendChild(el('span','tag',tg));
      $('navSub').textContent='week '+weekInfo(anchor).week;
    } else if(view==='week'){
      var w=weekInfo(anchor); title.textContent='Week '+w.week;
      if(w.mon<=today && today<=w.sun) title.appendChild(el('span','tag','deze week'));
      $('navSub').textContent='maandag '+shortDate(w.mon)+' – zondag '+shortDate(w.sun);
    } else { title.textContent=MONTHS[+anchor.slice(5,7)-1]+' '+anchor.slice(0,4); $('navSub').textContent=''; }
    $('pickDate').value=anchor;

    $('weekStrip').hidden = view!=='week';
    var strip=$('strip'); strip.textContent='';
    if(view==='week'){
      for(var i=0;i<7;i++){ (function(ds){
        var s=sumRange(ds, ds, bm), b=el('button','dbtn'+(s?' has':'')+(ds===today?' today':''));
        b.setAttribute('aria-label', dayName(ds)+(s?', '+eur.format(s):', geen bonnen'));
        b.appendChild(el('span','dn',DAYS[toDate(ds).getDay()].slice(0,2)));
        b.appendChild(el('span','dd',String(toDate(ds).getDate())));
        b.appendChild(el('span','da num', s ? '€'+Math.round(s) : '–'));
        b.onclick=function(){ setView('day', ds); };
        strip.appendChild(b);
      })(addDays(r[0], i)); }
    }
    $('monthWeeks').hidden = view!=='month';
    var wl=$('weeks'); wl.textContent='';
    if(view==='month'){
      var curW=weekInfo(today).mon, mon=weekInfo(r[0]).mon, last=r[0].slice(0,7);
      while(mon.slice(0,7)<=last){ (function(m){
        var w=weekInfo(m), s=sumRange(w.mon, w.sun, bm), b=el('button','wk'+(m===curW?' now':''));
        b.appendChild(el('span','wn','Week '+w.week)); b.appendChild(el('span','wd num',shortDate(w.mon)+' – '+shortDate(w.sun)));
        b.appendChild(el('span','wa num',eur.format(s))); b.appendChild(el('span','chev','›'));
        b.onclick=function(){ setView('week', m); };
        wl.appendChild(b);
      })(mon); mon=addDays(mon,7); }
    }

    var lbl=periodLabel();
    $('sumTitle').textContent='Totaal '+lbl;
    $('sumSub').textContent = view==='day' ? 'Alles van deze dag samen.' : view==='week' ? 'Alles van maandag tot zondag samen.' : 'Alle bonnen van deze maand samen.';
    $('sDriveH').textContent=fmtH(t.db);
    $('sDriveE').textContent=eur.format(t.dE)+(t.d!==t.db ? ' · '+fmtH(t.d)+' gereden' : ' · '+eur.format(state.rates.drive)+'/u');
    $('sSiteH').textContent=fmtH(t.s);
    $('sSiteE').textContent=eur.format(t.sE)+' · '+eur.format(state.rates.site)+'/u';
    $('tInc').textContent=eur.format(t.inc);
    renderRun();
    $('invBtn').textContent='Factuur van '+(view==='day'?'deze dag':view==='week'?'deze week':'deze maand')+' maken (PDF)';
    $('invBtn').disabled=!list.length;
    var miss=missing(), ih=$('invHint');
    if(!list.length){ ih.textContent='Geen bonnen in deze periode.'; ih.className='inv-hint'; }
    else if(miss.length){ ih.textContent='Nog niet ingevuld: '+miss.join(', ')+'. Je krijgt nu een CONCEPT-factuur.'; ih.className='inv-hint warn'; }
    else { ih.textContent='Wordt factuur '+state.biz.nextNo+' voor '+periodText()+'.'; ih.className='inv-hint'; }

    $('listTitle').textContent='Bonnen van '+lbl;
    $('listSub').textContent = list.length ? list.length+(list.length===1?' bon':' bonnen')+(view==='day'?'':', per dag.') : '';
    var box=$('list'); box.textContent=''; box.className='list'+(view==='day'?' single':'');
    if(!list.length) box.appendChild(el('div','empty', view==='day' ? 'Nog geen bonnen op deze dag.' : 'Nog geen bonnen in deze periode.'));
    var lastDate=null, dayBox=box;
    list.forEach(function(e){
      if(view!=='day' && e.date!==lastDate){
        lastDate=e.date; dayBox=el('div','day');
        var hd=el('button','day-head');
        var nm=el('span','day-name',dayName(e.date)); var tg=dayTag(e.date); if(tg) nm.appendChild(el('span','tag',tg));
        var tt=el('span','day-tot num'); tt.appendChild(el('small',null,'dagtotaal')); tt.appendChild(document.createTextNode(eur.format(sumRange(e.date,e.date,bm))));
        hd.appendChild(nm); hd.appendChild(tt);
        hd.onclick=(function(ds){ return function(){ setView('day', ds); window.scrollTo({top:0,behavior:'smooth'}); }; })(e.date);
        dayBox.appendChild(hd); box.appendChild(dayBox);
      }
      var it=el('div','item'), mid=el('div'); mid.style.minWidth='0';
      var pl=el('div','place'); if(span(e)) pl.appendChild(el('span','time',span(e)));
      pl.appendChild(document.createTextNode(e.place||'Geen werf ingevuld'));
      var ch=el('div','chips num');
      if(e.drive){ ch.appendChild(el('span','chip m',MOMENT_LBL[e.moment]||'')); ch.appendChild(el('span','chip d','onderweg '+fmtH(e.drive)+(bm[e.id]!==e.drive?' → '+fmtH(bm[e.id])+' aangerekend':''))); }
      if(e.site) ch.appendChild(el('span','chip s','locatie '+fmtH(e.site)));
      mid.appendChild(pl); mid.appendChild(ch);
      if(e.addr){ var ad=el('div','addr'); ad.appendChild(document.createTextNode(e.addr)); if(isFinite(e.lat)&&isFinite(e.lon)&&e.lat!=null){ var ma=el('a',null,'kaart'); ma.href=mapUrl(e.lat,e.lon); ma.target='_blank'; ma.rel='noopener'; ad.appendChild(ma); } mid.appendChild(ad); }
      if(e.note) mid.appendChild(el('div','note',e.note));
      var right=el('div','amt num'); right.appendChild(document.createTextNode(eur.format(amt(e, bm[e.id]))));
      var acts=el('div','item-acts');
      if(confirmId===e.id){
        var yes=el('button','del','Ja, verwijder'); yes.onclick=function(){ state.entries=state.entries.filter(function(x){return x.id!==e.id;}); confirmId=null; save('Bon verwijderd'); };
        var no=el('button',null,'Nee'); no.onclick=function(){ confirmId=null; render(); };
        acts.appendChild(yes); acts.appendChild(no);
      } else {
        var ed=el('button',null,'Wijzig'); ed.onclick=function(){ startEdit(e); };
        var del=el('button','del','Wis'); del.onclick=function(){ confirmId=e.id; render(); };
        acts.appendChild(ed); acts.appendChild(del);
      }
      right.appendChild(acts);
      it.appendChild(mid); it.appendChild(right); dayBox.appendChild(it);
    });

    $('rDrive').value=String(state.rates.drive).replace('.',',');
    $('rSite').value=String(state.rates.site).replace('.',',');
    $('rFree').value=String(state.freeDrive);
    $('locOn').checked=!!state.locOn;
    $('mStartSub').textContent=$('mEndSub').textContent = state.freeDrive ? 'eerste '+state.freeDrive+' min niet aangerekend' : 'telt volledig mee';
    if(!editingId && !$('fDrive').value && !$('fSite').value){ $('fDate').value = view==='day' ? anchor : (r[0]<=today && today<=r[1] ? today : r[0]); if(!momentTouched) setMoment(defaultMoment($('fDate').value)); }
    preview();
  }

  // ---------- formulier ----------
  function defaultMoment(date){ return state.entries.some(function(e){ return e.date===date && e.start && e.id!==editingId; }) ? 'end' : 'start'; }
  function setMoment(m){ $('mStart').checked=(m==='start'); $('mMid').checked=(m==='mid'); $('mEnd').checked=(m==='end'); }
  function getMoment(){ return $('mMid').checked?'mid':$('mEnd').checked?'end':'start'; }
  function autoFill(src){
    if(src===autoField) autoField=null;
    autoMsg='';
    var dur=spanMin($('fFrom').value,$('fTo').value); if(!dur) return;
    var dv=$('fDrive').value.trim(), sv=$('fSite').value.trim(), target=autoField;
    if(!target){ if(dv && !sv) target='site'; else if(sv && !dv) target='drive'; }
    if(!target) return;
    var known=parseMin(target==='site'?dv:sv); if(isNaN(known)) return;
    var rest=dur-known;
    if(rest<0){ autoMsg='Let op: dat is meer dan de '+fmtH(dur)+' tussen begin en einde.'; return; }
    $(target==='site'?'fSite':'fDrive').value=fmtH(rest); autoField=target;
    autoMsg = target==='site' ? 'Uren op locatie automatisch ingevuld: '+fmtH(rest)+'.' : 'Uren onderweg automatisch ingevuld: '+fmtH(rest)+'.';
  }
  function preview(){
    var dv=$('fDate').value, tg=dv?dayTag(dv):'';
    $('fDateFull').textContent=dayName(dv)+(tg?' ('+tg+')':'');
    var d=parseMin($('fDrive').value), s=parseMin($('fSite').value), dur=spanMin($('fFrom').value,$('fTo').value);
    $('fDur').textContent = dur ? 'Van begin tot einde: '+fmtH(dur)+(autoMsg?'. '+autoMsg:'') : '';
    if(isNaN(d)||isNaN(s)){ $('preview').textContent='Schrijf de uren zoals 1u30 of 1u37 (minuten van 0 tot 59).'; return; }
    if(!d && !s){ $('preview').textContent=''; return; }
    var bd=Math.max(0, d-Math.min(d, freeLeft(dv, editingId, getMoment())));
    $('preview').textContent=(d!==bd?'Onderweg aangerekend: '+fmtH(bd)+'. ':'')+'Bedrag: '+eur.format(amt({site:s}, bd));
  }
  function resetForm(){
    editingId=null; momentTouched=false; autoField=null; autoMsg='';
    $('fDate').value = view==='day' ? anchor : todayStr();
    ['fFrom','fTo','fPlace','fAddr','fDrive','fSite','fNote'].forEach(function(id){ $(id).value=''; });
    setMoment(defaultMoment($('fDate').value));
    $('formTitle').textContent='Nieuwe bon invullen'; $('formSub').textContent='Vul in wat je deed en tik op Opslaan.';
    $('saveBtn').textContent='Opslaan'; $('cancelBtn').hidden=true;
    preview();
  }
  function startEdit(e){
    editingId=e.id; momentTouched=true; autoField=null; autoMsg='';
    $('fDate').value=e.date; $('fFrom').value=e.from||''; $('fTo').value=e.to||''; $('fPlace').value=e.place||''; $('fNote').value=e.note||''; $('fAddr').value=e.addr||'';
    $('fDrive').value=e.drive?fmtH(e.drive):''; $('fSite').value=e.site?fmtH(e.site):'';
    setMoment(e.moment||(e.start?'start':'end'));
    $('formTitle').textContent='Bon wijzigen'; $('formSub').textContent='Pas aan wat niet klopt en tik op Wijziging opslaan.';
    $('saveBtn').textContent='Wijziging opslaan'; $('cancelBtn').hidden=false;
    preview();
    $('formPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }
  function status(msg, kind){ ['status','status2','status3','status4'].forEach(function(id){ var s=$(id); s.textContent=msg||''; s.className='status'+(kind?' '+kind:''); }); }

  $('form').addEventListener('submit', function(ev){
    ev.preventDefault();
    var date=$('fDate').value, d=parseMin($('fDrive').value), s=parseMin($('fSite').value);
    if(!date){ status('Kies een datum.','warn'); return; }
    if(isNaN(d)||isNaN(s)){ status('Schrijf de uren zoals 1u30 of 1u37.','warn'); return; }
    if(!d && !s){ status('Vul uren onderweg of op locatie in.','warn'); return; }
    var mo=getMoment(), old=editingId?state.entries.filter(function(x){ return x.id===editingId; })[0]:null;
    var entry={id:editingId||('e'+Date.now().toString(36)), date:date, from:$('fFrom').value||'', to:$('fTo').value||'', place:$('fPlace').value.trim(), drive:d, site:s, note:$('fNote').value.trim(), moment:mo, start:mo==='start'};
    var fa=$('fAddr').value.trim();
    if(fa){ entry.addr=fa; if(old && old.addr===fa && old.lat!=null){ entry.lat=old.lat; entry.lon=old.lon; } }
    if(editingId) state.entries=state.entries.map(function(x){ return x.id===editingId?entry:x; }); else state.entries.push(entry);
    var msg=editingId?'Wijziging opgeslagen':'Bon opgeslagen';
    var r=range(); if(date<r[0]||date>r[1]){ view='day'; anchor=date; remember(); }
    editingId=null; $('fDrive').value=''; $('fSite').value='';
    resetForm(); save(msg);
  });
  $('fDrive').addEventListener('input', function(){ autoFill('drive'); preview(); });
  $('fSite').addEventListener('input', function(){ autoFill('site'); preview(); });
  ['fFrom','fTo'].forEach(function(id){ $(id).addEventListener('input', function(){ autoFill('time'); preview(); }); $(id).addEventListener('change', function(){ autoFill('time'); preview(); }); });
  $('fDate').addEventListener('input', function(){ if(!editingId && !momentTouched && $('fDate').value) setMoment(defaultMoment($('fDate').value)); preview(); });
  ['mStart','mMid','mEnd'].forEach(function(id){ $(id).addEventListener('change', function(){ momentTouched=true; preview(); }); });
  $('cancelBtn').onclick=resetForm;
  $('vDay').onclick=function(){ setView('day'); };
  $('vWeek').onclick=function(){ setView('week'); };
  $('vMonth').onclick=function(){ setView('month'); };
  $('prev').onclick=function(){ shift(-1); };
  $('next').onclick=function(){ shift(1); };
  $('goToday').onclick=function(){ anchor=todayStr(); confirmId=null; render(); };
  $('pickDate').addEventListener('change', function(){ var v=$('pickDate').value; if(v){ anchor=v; confirmId=null; render(); } });
  $('addBtn').onclick=function(){ resetForm(); $('formPanel').scrollIntoView({behavior:'smooth',block:'start'}); };
  $('saveRates').onclick=function(){
    var rd=parseNum($('rDrive').value), rs=parseNum($('rSite').value), fr=parseInt($('rFree').value,10);
    if(isNaN(rd)||isNaN(rs)||rd<0||rs<0){ status('Vul geldige tarieven in.','warn'); return; }
    if(isNaN(fr)||fr<0) fr=0;
    state.freeDrive=fr; state.rates={drive:rd,site:rs}; state.locOn=$('locOn').checked;
    save('Instellingen bewaard');
  };

  $('syncSave').onclick=function(){
    var u=$('syncUrl').value.trim();
    if(!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(u)){ syncShow('Plak de Web-app-URL die begint met https://script.google.com/macros/s/','warn'); return; }
    var c=syncCfg(); c.url=u; c.dirty=true; syncSet(c); syncShow('Bezig met versturen…');
    syncNow(true);
  };
  $('syncOff').onclick=function(){ syncSet({}); $('syncUrl').value=''; syncShow('Ontkoppeld. Er wordt niets meer naar Drive gestuurd.'); };

  // ---------- bestanden aanbieden (deel-menu op iPhone, anders download) ----------
  function offerFile(blob, name){
    try{
      var f=new File([blob], name, {type:blob.type});
      if(navigator.canShare && navigator.canShare({files:[f]})) return navigator.share({files:[f], title:name}).then(function(){ return true; }, function(err){ if(err && err.name==='AbortError') return false; return dl(); });
    }catch(e){}
    return Promise.resolve(dl());
    function dl(){ var u=URL.createObjectURL(blob), a=document.createElement('a'); a.href=u; a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(u); }, 4000); return true; }
  }

  // ---------- export ----------
  function sortedPeriod(){ return periodEntries().slice().sort(function(a,b){ return a.date<b.date?-1:a.date>b.date?1:((a.from||'99')<(b.from||'99')?-1:1); }); }
  function overviewText(){
    var bm=billMap(), list=sortedPeriod(), t=totals(list, bm), r=range();
    var head = view==='day' ? 'Prestaties '+dayName(anchor) : view==='week' ? 'Prestaties week '+weekInfo(anchor).week+' ('+shortDate(r[0])+' – '+shortDate(r[1])+')' : 'Prestaties '+periodLabel();
    var lines=[head,''];
    list.forEach(function(e){
      var d=toDate(e.date);
      lines.push(DAYS[d.getDay()].slice(0,2)+' '+pad(d.getDate())+'/'+pad(d.getMonth()+1)+(span(e)?' '+span(e):'')+'  '+(e.place||'-')+(e.addr?' ('+e.addr+')':'')+'  onderweg '+fmtH(e.drive)+(bm[e.id]!==e.drive?' (aangerekend '+fmtH(bm[e.id])+')':'')+', locatie '+fmtH(e.site)+'  '+eur.format(amt(e, bm[e.id]))+(e.note?'  ['+e.note+']':''));
    });
    lines.push('');
    lines.push('Onderweg: '+fmtH(t.db)+' x '+eur.format(state.rates.drive)+' = '+eur.format(t.dE));
    lines.push('Op locatie: '+fmtH(t.s)+' x '+eur.format(state.rates.site)+' = '+eur.format(t.sE));
    if(state.freeDrive) lines.push('(eerste '+state.freeDrive+' min. van de rit aan het begin en aan het einde van de dag niet aangerekend)');
    lines.push('Totaal: '+eur.format(t.ex));
    return lines.join('\n');
  }
  $('copyBtn').onclick=function(){
    try{ navigator.clipboard.writeText(overviewText()).then(function(){ status('Overzicht van '+periodLabel()+' gekopieerd','ok'); }, function(){ status('Kopiëren lukte niet.','warn'); }); }
    catch(e){ status('Kopiëren lukte niet.','warn'); }
  };
  $('csvBtn').onclick=function(){
    var bm=billMap(), rows=[['Datum','Begin','Einde','Werf/klant','Adres','Uren onderweg','Uren onderweg aangerekend','Moment rit','Uren op locatie','Bedrag','Notitie']];
    sortedPeriod().forEach(function(e){
      rows.push([e.date,e.from||'',e.to||'',e.place||'',e.addr||'',(e.drive/60).toFixed(2).replace('.',','),(bm[e.id]/60).toFixed(2).replace('.',','),e.drive?(MOMENT_LBL[e.moment]||''):'',(e.site/60).toFixed(2).replace('.',','),amt(e,bm[e.id]).toFixed(2).replace('.',','),e.note||'']);
    });
    var csv=rows.map(function(r){ return r.map(function(c){ return '"'+String(c).replace(/"/g,'""')+'"'; }).join(';'); }).join('\r\n');
    var r=range(), name = view==='day' ? r[0] : view==='week' ? 'week-'+weekInfo(anchor).week : anchor.slice(0,7);
    offerFile(new Blob(['﻿'+csv],{type:'text/csv'}), 'uren-'+name+'.csv');
  };

  // ---------- factuur (PDF) ----------
  var BIZ_IDS={name:'bName',street:'bStreet',city:'bCity',phone:'bPhone',email:'bEmail',kbo:'bKbo',iban:'bIban',bic:'bBic',cName:'cName',cStreet:'cStreet',cCity:'cCity',cVat:'cVat',term:'bTerm',nextNo:'bNext'};
  var REQUIRED=[['name','je naam'],['street','je straat'],['city','je postcode en gemeente'],['kbo','je ondernemingsnummer'],['iban','je IBAN'],['cName','naam klant'],['cStreet','adres klant'],['cCity','gemeente klant'],['cVat','btw-nummer klant']];
  function bv(k){ return String(state.biz[k]==null?'':state.biz[k]).trim(); }
  function missing(){ return REQUIRED.filter(function(f){ return !bv(f[0]); }).map(function(f){ return f[1]; }); }
  function fillBiz(){ Object.keys(BIZ_IDS).forEach(function(k){ $(BIZ_IDS[k]).value = state.biz[k]==null?'':String(state.biz[k]); }); }
  function readBiz(){
    Object.keys(BIZ_IDS).forEach(function(k){ state.biz[k]=$(BIZ_IDS[k]).value.trim(); });
    var tm=parseInt(state.biz.term,10); state.biz.term = isNaN(tm)||tm<0 ? 30 : tm;
    if(!state.biz.nextNo) state.biz.nextNo=new Date().getFullYear()+'-001';
  }
  function nextNumber(no){ var m=String(no).match(/^(.*?)(\d+)$/); if(!m) return no+'-2'; var n=String(+m[2]+1); while(n.length<m[2].length) n='0'+n; return m[1]+n; }
  function money(x){ var p=Math.abs(x).toFixed(2).split('.'); return (x<0?'-':'')+'€ '+p[0].replace(/\B(?=(\d{3})+(?!\d))/g,'.')+','+p[1]; }
  function dmy(ds){ var d=toDate(ds); return pad(d.getDate())+'/'+pad(d.getMonth()+1)+'/'+d.getFullYear(); }
  function hdec(min){ return (min/60).toFixed(2).replace('.',','); }
  function lastOfMonth(ds){ var d=toDate(ds); return ymd(new Date(d.getFullYear(), d.getMonth()+1, 0, 12)); }
  function periodText(){
    if(view==='day') return DAYS[toDate(anchor).getDay()]+' '+dmy(anchor);
    if(view==='week'){ var w=weekInfo(anchor); return 'week '+w.week+' ('+dmy(w.mon)+' – '+dmy(w.sun)+')'; }
    var f=anchor.slice(0,7)+'-01'; return MONTHS[+anchor.slice(5,7)-1]+' '+anchor.slice(0,4)+' ('+dmy(f)+' – '+dmy(lastOfMonth(f))+')';
  }
  var jspdfP=null;
  function loadJsPDF(){
    if(window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if(!jspdfP) jspdfP=new Promise(function(res,rej){
      var sc=document.createElement('script'); sc.src='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      sc.onload=function(){ window.jspdf&&window.jspdf.jsPDF ? res(window.jspdf.jsPDF) : (jspdfP=null, rej()); };
      sc.onerror=function(){ jspdfP=null; rej(); };
      document.head.appendChild(sc);
    });
    return jspdfP;
  }
  var VERLEGD='Verlegging van heffing. Bij gebrek aan schriftelijke betwisting binnen een termijn van één maand na de ontvangst van de factuur, wordt de klant geacht te erkennen dat hij een belastingplichtige is gehouden tot de indiening van periodieke aangiften. Als die voorwaarde niet vervuld is, is de klant ten aanzien van die voorwaarde aansprakelijk voor de betaling van de verschuldigde belasting, interesten en geldboeten.';
  function buildInvoice(J){
    var bm=billMap(), list=sortedPeriod(), t=totals(list, bm), concept=missing().length>0, no=concept?'CONCEPT':bv('nextNo');
    var today=todayStr(), due=addDays(today, +state.biz.term||0);
    var doc=new J({unit:'mm', format:'a4'}), L=18, R=192, y=22;
    var INK=[22,33,44], MUT=[93,107,120], LINE=[213,220,227];
    function T(s,x,yy,o){ doc.text(String(s),x,yy,o||{}); }
    function font(st,sz,c){ doc.setFont('helvetica',st); doc.setFontSize(sz); doc.setTextColor.apply(doc,c||INK); }
    function ph(k,label){ return bv(k)||'['+label+']'; }
    font('bold',22); T(concept?'CONCEPT':'FACTUUR', R, y, {align:'right'});
    font('bold',13); T(ph('name','naam'), L, y);
    font('normal',10);
    var yl=y+6;
    [ph('street','straat en nummer'), ph('city','postcode en gemeente'), bv('phone')?'Tel. '+bv('phone'):'', bv('email'),
     'Ondernemingsnr. '+ph('kbo','ondernemingsnummer'), 'IBAN '+ph('iban','IBAN')+(bv('bic')?'  ·  BIC '+bv('bic'):'')]
      .filter(function(x){ return x; }).forEach(function(l){ T(l, L, yl); yl+=5; });
    var ym=y+10;
    [['Factuurnummer', no], ['Factuurdatum', dmy(today)], ['Vervaldatum', dmy(due)], ['Periode', periodText()]].forEach(function(r){
      font('normal',9,MUT); T(r[0], 112, ym); font('bold',10); T(r[1], R, ym, {align:'right'}); ym+=5.5;
    });
    y=Math.max(yl, ym)+8;
    font('bold',9,MUT); T('FACTUUR AAN', L, y); y+=5.5;
    font('bold',11); T(ph('cName','naam klant'), L, y); y+=5.5;
    font('normal',10);
    [ph('cStreet','adres klant'), ph('cCity','postcode en gemeente klant'), 'Btw-nr. '+ph('cVat','btw-nummer klant')].forEach(function(l){ T(l, L, y); y+=5; });
    y+=8;
    function thead(cols){ doc.setFillColor(238,241,244); doc.rect(L, y-5, R-L, 7.5, 'F'); font('bold',9,MUT); cols.forEach(function(c){ T(c[0], c[1], y, c[2]?{align:'right'}:{}); }); y+=8; }
    thead([['OMSCHRIJVING',L+2],['UREN',128,1],['PRIJS / UUR',158,1],['BEDRAG',R-2,1]]);
    function line(title, sub, min, rate, amount){
      font('bold',10); T(title, L+2, y);
      font('normal',10); T(fmtH(min)+'  ('+hdec(min)+' u)', 128, y, {align:'right'}); T(money(rate), 158, y, {align:'right'}); T(money(amount), R-2, y, {align:'right'});
      if(sub){ font('normal',8,MUT); var sl=doc.splitTextToSize(sub, 85); sl.forEach(function(s,i){ T(s, L+2, y+4.2+i*3.6); }); y+=sl.length*3.6; }
      y+=6; doc.setDrawColor.apply(doc,LINE); doc.setLineWidth(.2); doc.line(L, y-2, R, y-2); y+=4;
    }
    var subD=(t.d!==t.db?'Gereden: '+fmtH(t.d)+'. ':'')+(state.freeDrive?'Eerste '+state.freeDrive+' min. van de rit aan het begin en aan het einde van de dag niet aangerekend.':'');
    if(t.db) line('Verplaatsingsuren', subD, t.db, state.rates.drive, t.dE);
    if(t.s) line('Werkuren op locatie', '', t.s, state.rates.site, t.sE);
    y+=2;
    function tot(lbl, v, big){ font(big?'bold':'normal', big?12:10, big?INK:MUT); T(lbl, 120, y); font('bold', big?12:10); T(v, R-2, y, {align:'right'}); y+=big?7:5.5; }
    tot('Totaal excl. btw', money(t.ex));
    tot('Btw', 'verlegd');
    doc.setDrawColor.apply(doc,INK); doc.setLineWidth(.4); doc.line(120, y-3.5, R, y-3.5); y+=2;
    tot('Te betalen', money(t.inc), true);
    y+=6; font('normal',10);
    doc.splitTextToSize('Gelieve '+money(t.inc)+' te betalen vóór '+dmy(due)+' op rekening '+ph('iban','IBAN')+(bv('bic')?' (BIC '+bv('bic')+')':'')+', met vermelding van factuurnummer '+no+'.', R-L).forEach(function(s){ T(s, L, y); y+=5; });
    y+=2; font('normal',8,MUT); doc.splitTextToSize(VERLEGD, R-L).forEach(function(s){ T(s, L, y); y+=3.6; });
    y+=10;
    function detailHead(){ font('bold',12); T('Overzicht prestaties', L, y); y+=7; thead([['DATUM',L+2],['TIJD',L+22],['OMSCHRIJVING',L+50],['ONDERWEG*',150,1],['LOCATIE',168,1],['BEDRAG',R-2,1]]); }
    if(y>250){ doc.addPage(); y=22; }
    detailHead();
    list.forEach(function(e){
      var desc=[e.place, e.addr, e.note].filter(function(x){ return x; }).join(' – ') || '-';
      font('normal',9); var dl=doc.splitTextToSize(desc, 60), h=Math.max(1, dl.length)*4+3;
      if(y+h>282){ doc.addPage(); y=22; detailHead(); }
      var d=toDate(e.date); font('normal',9);
      T(DAYS[d.getDay()].slice(0,2)+' '+pad(d.getDate())+'/'+pad(d.getMonth()+1), L+2, y);
      T(e.from&&e.to ? e.from+'–'+e.to : (e.from||e.to||''), L+22, y);
      dl.forEach(function(s,i){ T(s, L+50, y+i*4); });
      T(bm[e.id]?fmtH(bm[e.id]):'-', 150, y, {align:'right'}); T(e.site?fmtH(e.site):'-', 168, y, {align:'right'}); T(money(amt(e, bm[e.id])), R-2, y, {align:'right'});
      y+=h-3; doc.setDrawColor.apply(doc,LINE); doc.setLineWidth(.2); doc.line(L, y-1, R, y-1); y+=4;
    });
    font('normal',8,MUT); T('* Onderweg = aangerekende verplaatsingsuren.', L, y+1);
    var n=doc.getNumberOfPages();
    for(var i=1;i<=n;i++){ doc.setPage(i); font('normal',8,MUT); T(ph('name','naam')+'  ·  factuur '+no, L, 290); T('Pagina '+i+' / '+n, R, 290, {align:'right'}); }
    var r=range(), nm = view==='day' ? r[0] : view==='week' ? anchor.slice(0,4)+'-week-'+weekInfo(anchor).week : anchor.slice(0,7);
    return {doc:doc, no:no, concept:concept, filename:'Factuur '+(concept?'CONCEPT':no)+' '+nm+'.pdf'};
  }
  $('invBtn').onclick=function(){
    readBiz();
    if(!periodEntries().length){ status('Geen bonnen in deze periode.','warn'); return; }
    var ib=$('invBtn'); ib.disabled=true; status('Factuur maken…');
    loadJsPDF().then(function(J){
      var out=buildInvoice(J);
      return offerFile(out.doc.output('blob'), out.filename).then(function(done){
        if(!done){ status('Factuur geannuleerd.',''); return; }
        if(out.concept){ status('Concept-factuur klaar. Vul je factuurgegevens aan voor een echte factuur.','ok'); return; }
        var used=out.no; state.biz.nextNo=nextNumber(state.biz.nextNo); fillBiz();
        save('Factuur '+used+' klaar. Volgende factuur wordt '+state.biz.nextNo+'.');
      });
    }, function(){ status('Het PDF-onderdeel kon niet laden. Controleer je internet.','warn'); })
    .then(function(){ ib.disabled=!periodEntries().length; }, function(){ ib.disabled=false; });
  };
  $('saveBiz').onclick=function(){ readBiz(); save('Factuurgegevens bewaard'); };

  // ---------- back-up ----------
  $('backupBtn').onclick=function(){
    var blob=new Blob([JSON.stringify(state,null,1)],{type:'application/json'});
    offerFile(blob, 'urenregister-backup-'+todayStr()+'.json').then(function(done){ if(done) status('Back-up klaar. Bewaar hem in je Google Drive.','ok'); });
  };
  $('restoreFile').addEventListener('change', function(){
    var f=this.files && this.files[0]; if(!f) return;
    var rd=new FileReader();
    rd.onload=function(){
      try{
        var s=JSON.parse(rd.result);
        if(!s || !Array.isArray(s.entries)) throw new Error();
        state=fix(s); fillBiz(); save('Back-up teruggezet: '+state.entries.length+' bonnen.');
      }catch(e){ status('Dit bestand is geen geldige back-up.','warn'); }
    };
    rd.readAsText(f); this.value='';
  });

  // ---------- locatie ----------
  var locBusy=false;
  function gps(){
    return new Promise(function(res){
      if(!('geolocation' in navigator)) return res({err:'Deze browser kan geen locatie bepalen.'});
      navigator.geolocation.getCurrentPosition(function(p){ res({lat:p.coords.latitude, lon:p.coords.longitude, acc:p.coords.accuracy}); }, function(e){
        res({err: e.code===1 ? 'Locatie geweigerd. Zet ze aan in je iPhone-instellingen → Chrome (of Safari) → Locatie → "Bij gebruik van app". Tik daarna op "Locatie ophalen".' : e.code===3 ? 'Locatie zoeken duurde te lang.' : 'Locatie niet gevonden.'});
      }, {enableHighAccuracy:true, timeout:15000, maximumAge:30000});
    });
  }
  function lookup(lat, lon){
    var u='https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=nl&lat='+lat+'&lon='+lon;
    var ctl=('AbortController' in window)?new AbortController():null, to=setTimeout(function(){ if(ctl) ctl.abort(); }, 8000);
    return fetch(u, ctl?{signal:ctl.signal}:{}).then(function(r){ clearTimeout(to); return r.ok?r.json():null; }).then(function(j){
      if(!j) return null;
      var a=j.address||{}, street=[a.road||a.pedestrian||a.footway||a.square||'', a.house_number||''].join(' ').trim();
      var town=a.city||a.town||a.village||a.municipality||a.suburb||'';
      var addr=[street, [a.postcode||'', town].join(' ').trim()].filter(function(x){ return x; }).join(', ');
      var poi = j.name && j.name!==a.road ? j.name : '';
      return {addr:addr||j.display_name||'', poi:poi};
    }).catch(function(){ clearTimeout(to); return null; });
  }
  function getLocation(){
    return gps().then(function(p){
      if(p.err) return p;
      var lat=+p.lat.toFixed(6), lon=+p.lon.toFixed(6);
      return lookup(lat, lon).then(function(g){
        return {lat:lat, lon:lon, addr:(g&&g.addr)||(lat.toFixed(5)+', '+lon.toFixed(5)), poi:(g&&g.poi)||''};
      });
    });
  }
  function fetchLocInto(r){
    locBusy=true; renderRun(); status('Locatie ophalen…');
    return getLocation().then(function(l){
      locBusy=false;
      if(!l.err && state.running===r){
        r.addr=l.addr; r.lat=l.lat; r.lon=l.lon;
        if(!r.place && !$('rPlace').value.trim() && l.poi){ r.place=l.poi; $('rPlace').value=l.poi; }
      }
      return l;
    });
  }
  function arriveSave(msg){
    var r=state.running; afterAct();
    if(!state.locOn) return save(msg);
    save(msg); // tijd meteen bewaren, adres volgt
    return fetchLocInto(r).then(function(l){ save(l.err ? msg+' '+l.err : msg+' Locatie: '+r.addr); if(l.err) status(msg+' '+l.err,'warn'); });
  }
  $('runLocBtn').onclick=function(){
    var r=state.running; if(!r || phase()!=='site' || locBusy) return;
    fetchLocInto(r).then(function(l){ if(l.err){ status(l.err,'warn'); renderRun(); return; } save('Locatie opgeslagen: '+r.addr); });
  };

  // ---------- start/stop ----------
  var runTimeTouched=false, cancelArm=false;
  function actTime(){ return roundQ($('runTime').value || nowHM()); }
  function runMoment(date){ return state.entries.some(function(e){ return e.date===date && e.moment==='start'; }) ? 'mid' : 'start'; }
  function lastMark(){ var r=state.running; return r.arrive||r.from; }
  function phase(){ var r=state.running; return !r ? 'idle' : r.arrive ? 'site' : 'drive'; }
  function startRun(t, mo, date){ state.running={date:date||todayStr(), from:t, arrive:'', moment:mo, place:'', note:''}; $('rPlace').value=''; $('rNote').value=''; }
  function closeRun(t){
    var r=state.running, drive, site;
    if(r.arrive){ drive=spanMin(r.from, r.arrive); site=spanMin(r.arrive, t); } else { drive=spanMin(r.from, t); site=0; }
    var e={id:'e'+Date.now().toString(36), date:r.date, from:r.from, to:t, place:$('rPlace').value.trim(), drive:drive, site:site, note:$('rNote').value.trim(), moment:r.moment, start:r.moment==='start'};
    if(r.addr){ e.addr=r.addr; e.lat=r.lat; e.lon=r.lon; }
    state.running=null;
    if(drive||site) state.entries.push(e);
    return e;
  }
  function okTime(t){
    var r=state.running;
    if(r && r.date===todayStr() && t<lastMark()){ status('Die tijd ligt vóór '+lastMark()+'. Kies een latere tijd.','warn'); return false; }
    return true;
  }
  function bonMsg(e){ return 'Bon '+e.from+' – '+e.to+' opgeslagen ('+(e.drive?'onderweg '+fmtH(e.drive):'')+(e.drive&&e.site?', ':'')+(e.site?'locatie '+fmtH(e.site):'')+').'; }
  function afterAct(){ runTimeTouched=false; cancelArm=false; $('runTime').value=nowHM(); view='day'; anchor=(state.running&&state.running.date)||anchor; remember(); }
  function renderRun(){
    var r=state.running, ph=phase(), today=todayStr();
    $('runLive').hidden = ph==='idle'; $('runFields').hidden = ph==='idle';
    $('runLive').className='run-live '+(ph==='site'?'s':'d');
    if(ph==='idle'){
      $('runSub').textContent='Tik op Vertrokken als je vertrekt. Daarna is het telkens één tik.';
      $('runMain').textContent='Vertrokken'; $('runAlt').hidden=true;
    } else {
      var other = r.date!==today ? 'Gestart op '+dayName(r.date)+'. Vergeten te stoppen? Zet de juiste tijd en tik op klaar. ' : '';
      if(ph==='drive'){
        $('runState').textContent=(r.moment==='end'?'Naar huis':'Onderweg')+' sinds '+r.from;
        $('runSub').textContent=other+(r.moment==='start'?'Eerste rit van de dag.':r.moment==='end'?'Laatste rit van de dag.':'Rit tussendoor.');
        if(r.moment==='end'){ $('runMain').textContent='Thuis aangekomen'; $('runAlt').textContent='Toch aangekomen op een werf'; }
        else { $('runMain').textContent='Aangekomen op locatie'; $('runAlt').textContent='Klaar, geen werk (thuis)'; }
        $('runAlt').hidden=false;
      } else {
        $('runState').textContent='Op locatie sinds '+r.arrive;
        $('runSub').textContent=other+'Vertrokken om '+r.from+', '+fmtH(spanMin(r.from, r.arrive))+' onderweg.';
        $('runMain').textContent='Vertrek naar volgende werf'; $('runAlt').textContent='Klaar, naar huis'; $('runAlt').hidden=false;
      }
      if(document.activeElement!==$('rPlace')) $('rPlace').value=r.place||'';
      if(document.activeElement!==$('rNote')) $('rNote').value=r.note||'';
    }
    var lb=$('rLoc'); lb.hidden = ph!=='site';
    if(ph==='site'){
      lb.innerHTML=PIN; var sp=el('span');
      if(r.addr){ sp.textContent=r.addr; } else { sp.className='muted'; sp.textContent = locBusy ? 'Locatie ophalen…' : 'Geen locatie opgeslagen.'; }
      lb.appendChild(sp);
    }
    $('runLocBtn').hidden = ph!=='site' || locBusy;
    $('runLocBtn').textContent = r && r.addr ? 'Locatie opnieuw ophalen' : 'Locatie ophalen';
    $('runStop').hidden = ph!=='site';
    $('runCancel').hidden = ph==='idle';
    $('runCancel').textContent = cancelArm ? 'Zeker? Tik nog eens om te wissen' : 'Annuleren';
    if(!runTimeTouched) $('runTime').value=nowHM();
    tickRun();
  }
  function runningAmt(){
    var r=state.running; if(!r) return {amt:0};
    var now=nowHM(), live=r.date===todayStr();
    var dEnd=r.arrive || (live && now>=r.from ? now : r.from);
    var drive=spanMin(r.from, dEnd), site = r.arrive && live && now>=r.arrive ? spanMin(r.arrive, now) : 0;
    var bd=Math.max(0, drive-Math.min(drive, freeLeft(r.date, null, r.moment)));
    return {amt:amt({site:site}, bd)};
  }
  function tickEarn(){
    var today=todayStr(), r=state.running, done=sumRange(today, today, billMap());
    $('earnAmt').textContent=eur.format(cents(done+(r && r.date===today ? runningAmt().amt : 0)));
    renderToday();
  }
  var todayOpen=false;
  function renderToday(){
    var box=$('todayList'); box.hidden=!todayOpen;
    $('todayBtn').textContent = todayOpen ? 'Verberg overzicht van vandaag' : 'Wat heb ik vandaag gedaan?';
    $('todayBtn').setAttribute('aria-expanded', String(todayOpen));
    if(!todayOpen) return;
    var today=todayStr(), bm=billMap(), r=state.running;
    var list=state.entries.filter(function(e){ return e.date===today; }).sort(function(a,b){ var ta=a.from||'99:99', tb=b.from||'99:99'; return ta<tb?-1:ta>tb?1:(a.id<b.id?-1:1); });
    box.textContent='';
    function row(time, what, sub, money, live){
      var rw=el('div','tl-row'+(live?' live':''));
      rw.appendChild(el('span','tl-time',time));
      var w=el('span','tl-what',what); if(sub) w.appendChild(el('span','tl-sub',sub)); rw.appendChild(w);
      rw.appendChild(el('span','tl-amt num',money)); box.appendChild(rw);
    }
    list.forEach(function(e){
      var parts=[]; if(e.drive) parts.push('onderweg '+fmtH(e.drive)); if(e.site) parts.push('locatie '+fmtH(e.site)); if(e.addr) parts.push(e.addr); if(e.note) parts.push(e.note);
      row(span(e)||'–', e.place||'Geen werf ingevuld', parts.join(' · '), eur.format(amt(e, bm[e.id])), false);
    });
    if(r && r.date===today){
      var ph=phase(), sub = ph==='site' ? 'op locatie sinds '+r.arrive+(r.addr?' · '+r.addr:'') : (r.moment==='end'?'naar huis':'onderweg')+' sinds '+r.from;
      row(r.from+' – nu', r.place||$('rPlace').value||'Bezig', sub, eur.format(runningAmt().amt), true);
    }
    if(!box.childNodes.length) box.appendChild(el('div','tl-empty','Vandaag nog niets gedaan.'));
  }
  $('todayBtn').onclick=function(){ todayOpen=!todayOpen; renderToday(); };
  function tickRun(){
    var r=state.running;
    if(!runTimeTouched) $('runTime').value=nowHM();
    if(r) $('runClock').textContent = r.date===todayStr() && nowHM()>=lastMark() ? fmtH(spanMin(lastMark(), nowHM())) : '';
    tickEarn();
  }
  $('runTime').addEventListener('input', function(){ runTimeTouched=true; });
  ['rPlace','rNote'].forEach(function(id){
    $(id).addEventListener('input', function(){ if(state.running) state.running[id==='rPlace'?'place':'note']=$(id).value; });
    $(id).addEventListener('change', function(){ if(state.running){ try{ persist(); }catch(e){} } });
  });
  function roundQ(t){ var m=+t.slice(0,2)*60+ +t.slice(3,5); m=Math.round(m/15)*15; if(m>=1440) m=1439; return pad(Math.floor(m/60))+':'+pad(m%60); }
  function qMark(t){ var q=roundQ(t), lm=lastMark(); return q<lm ? lm : q; }
  $('runMain').onclick=function(){
    var t=actTime(), ph=phase(), r=state.running, msg;
    if(ph==='idle'){ startRun(t, runMoment(todayStr())); msg='Vertrokken om '+t+'.'; }
    else { if(!okTime(t)) return;
      if(ph==='drive' && r.moment!=='end'){ t=qMark(t); r.arrive=t; return arriveSave('Aangekomen om '+t+'.'); }
      else if(ph==='drive'){ msg=bonMsg(closeRun(t))+' Einde van de dag.'; }
      else { t=qMark(t); var e=closeRun(t); startRun(t, 'mid', e.date); msg=bonMsg(e)+' Onderweg naar de volgende werf.'; }
    }
    afterAct(); save(msg);
  };
  $('runAlt').onclick=function(){
    var t=actTime(), ph=phase(), r=state.running, msg;
    if(!r || !okTime(t)) return;
    if(ph==='drive' && r.moment==='end'){ t=qMark(t); r.arrive=t; return arriveSave('Aangekomen om '+t+'.'); }
    else if(ph==='drive'){ msg=bonMsg(closeRun(t)); }
    else { t=qMark(t); var e=closeRun(t); startRun(t, 'end', e.date); msg=bonMsg(e)+' Rit naar huis gestart.'; }
    afterAct(); save(msg);
  };
  $('runStop').onclick=function(){ var t=actTime(); if(!state.running || !okTime(t)) return; if(phase()==='site') t=qMark(t); var m=bonMsg(closeRun(t)); afterAct(); save(m); };
  $('runCancel').onclick=function(){
    if(!cancelArm){ cancelArm=true; renderRun(); return; }
    state.running=null; afterAct(); save('Lopende bon gewist.');
  };

  // ---------- eenmalig de oude bonnen inladen (versleuteld bestand + code) ----------
  function b64(s){ var b=atob(s), u=new Uint8Array(b.length); for(var i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return u; }
  function showImport(){ $('importPanel').hidden = !(state && !state.importedOld && state.entries.length<20); }
  $('impBtn').onclick=function(){
    var code=$('impCode').value.trim().toUpperCase().replace(/\s+/g,''), st=$('impStatus');
    if(!code){ st.textContent='Typ eerst de code.'; st.className='status warn'; return; }
    if(!(window.crypto && crypto.subtle)){ st.textContent='Dit toestel kan het bestand niet openen.'; st.className='status warn'; return; }
    st.textContent='Bezig met inladen…'; st.className='status';
    fetch('import.enc.json',{cache:'no-store'}).then(function(r){ if(!r.ok) throw new Error('nofile'); return r.json(); }).then(function(f){
      return crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']).then(function(k){
        return crypto.subtle.deriveKey({name:'PBKDF2', salt:b64(f.salt), iterations:f.iter, hash:'SHA-256'}, k, {name:'AES-GCM', length:256}, false, ['decrypt']);
      }).then(function(key){ return crypto.subtle.decrypt({name:'AES-GCM', iv:b64(f.iv)}, key, b64(f.ct)); });
    }).then(function(buf){
      var s=JSON.parse(new TextDecoder().decode(buf));
      if(!s || !Array.isArray(s.entries)) throw new Error('bad');
      s.importedOld=true; state=fix(s); fillBiz(); save('Ingeladen: '+state.entries.length+' bonnen.'); showImport();
      status('Je oude bonnen zijn ingeladen: '+state.entries.length+' bonnen.','ok');
    }).catch(function(e){
      st.textContent = e && e.message==='nofile' ? 'Het importbestand is niet (meer) beschikbaar.' : 'Die code klopt niet. Controleer hem en probeer opnieuw.';
      st.className='status warn';
    });
  };

  // ---------- start ----------
  load().then(function(s){
    state=fix(s);
    fillBiz(); resetForm(); render(); showImport();
    $('syncUrl').value=syncCfg().url||''; syncShow(); if(syncCfg().dirty) syncNow();
    try{ if(!localStorage.getItem(KEY)) persist(); }catch(e){}
    setInterval(tickRun, 5000);
    document.addEventListener('visibilitychange', function(){ if(!document.hidden) render(); });
  });
  if('serviceWorker' in navigator && location.protocol==='https:'){ navigator.serviceWorker.register('sw.js').catch(function(){}); }
})();
