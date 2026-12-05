/* Live discovery: Wikisource + OpenAlex, with a five-day offline reserve.
   No Project Gutenberg dependency. Only identifiable authors enter the live text pool. */
(function(global){
'use strict';
const TYPES=['ESSAY','SHORT STORY','ARTICLE'],QUEUE_KEY='dailyReader.queue.v2',MAX_DAYS=5;
const norm=s=>String(s||'').normalize('NFKD').toLowerCase();
const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0};
function shuffle(items,seed){const a=items.slice();let x=seed>>>0;for(let i=a.length-1;i>0;i--){x=(Math.imul(x,1664525)+1013904223)>>>0;const j=x%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
async function requestJSON(url){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),14000);
 try{const r=await fetch(url,{headers:{Accept:'application/json'},signal:controller.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}
 finally{clearTimeout(timer)}
}
const EN_AUTHORS=['francis bacon','jane austen','charles lamb','william hazlitt','joseph addison','richard steele','charles dickens','oscar wilde','edgar allan poe','mark twain','virginia woolf','h h munro','saki','rudyard kipling','g k chesterton','lewis carroll','j m barrie','jerome k jerome','thomas hardy','elizabeth gaskell','george eliot','robert louis stevenson','joseph conrad','e m forster','george bernard shaw','william makepeace thackeray','ralph waldo emerson','henry david thoreau','john ruskin','thomas babington macaulay','washington irving','nathaniel hawthorne','ambrose bierce','kate chopin','mary shelley','herman melville','walt whitman','andrew lang','oliver wendell holmes','john galsworthy'];
const HI_AUTHORS=['मुंशी प्रेमचंद','प्रेमचंद','चंद्रधर शर्मा गुलेरी','चन्द्रधर शर्मा गुलेरी','जयशंकर प्रसाद','महादेवी वर्मा','सुभद्रा कुमारी चौहान','यशपाल','भगवतीचरण वर्मा','रामधारी सिंह दिनकर','हरिशंकर परसाई'];
function authorFromCategories(categories,lang){
 const names=(categories||[]).map(c=>String(c.title||'').replace(/^Category:/,''));
 const candidates=names.filter(n=>/^(works by|लेखक|रचनाएँ|रचनाएं|साहित्यकार)/i.test(n));
 const all=candidates.join(' | ');
 const list=lang==='hi'?HI_AUTHORS:EN_AUTHORS;
 return list.find(name=>norm(all).includes(norm(name)))||'';
}
function wikisourceQueries(type,lang){
 if(lang==='hi')return ['कहानी','लघु कथा','कथा'];
 return type==='ESSAY'?['essay','essays','literary criticism']:['short story','short stories','tale'];
}
function categoryAccepts(categories,type,lang){
 const s=norm((categories||[]).map(c=>c.title).join(' '));
 if(lang==='hi')return /(कहानी|कथा|गद्य)/.test(s);
 return type==='ESSAY'?/(essay|essays|literary criticism|prose)/.test(s):/(short stor|short fiction|tales|fiction)/.test(s);
}
function titleAccepts(title,type,lang){
 const s=norm(title);
 if(lang==='hi')return s.length>1&&!/(मुखपृष्ठ|अनुक्रमणिका|श्रेणी|लेखक)/.test(s);
 return type==='ESSAY'?/(essay|on |of |the art of|thoughts on|notes on)/.test(s):!/(index|author:|category:|portal:)/.test(s);
}
function cleanExtract(text){
 return String(text||'').replace(/<[^>]*>/g,' ').replace(/\[edit\]/gi,'').replace(/\s+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
async function wikisourceSearch(type,lang,seen){
 const host=lang==='hi'?'https://hi.wikisource.org':'https://en.wikisource.org';
 const queries=wikisourceQueries(type,lang),searches=await Promise.allSettled(queries.map(q=>{
  const p=new URLSearchParams({action:'query',list:'search',srsearch:q,srnamespace:'0',srlimit:'20',format:'json',origin:'*'});
  return requestJSON(host+'/w/api.php?'+p.toString());
 }));
 const titles=[...new Set(searches.flatMap(x=>x.status==='fulfilled'?(x.value.query?.search||[]).map(y=>y.title):[]))].slice(0,30);
 if(!titles.length)return [];
 const pages=await requestJSON(host+'/w/api.php?'+new URLSearchParams({action:'query',prop:'extracts|categories|info',titles:titles.join('|'),explaintext:'1',exsectionformat:'plain',cllimit:'50',inprop:'url',format:'json',origin:'*'}));
 const out=[];
 for(const page of Object.values(pages.query?.pages||{})){
  const id='ws-'+lang+'-'+page.pageid,author=authorFromCategories(page.categories,lang),extract=cleanExtract(page.extract);
  if(!page.pageid||seen.has(id)||!author||!extract||extract.length<700||!categoryAccepts(page.categories,type,lang)||!titleAccepts(page.title,type,lang))continue;
  const categories=(page.categories||[]).map(c=>c.title.replace(/^Category:/,''));
  const isHindi=lang==='hi';
  out.push({
   id,type,title:page.title,author,year:'',minutes:Math.max(6,Math.min(25,Math.round(extract.split(/\s+/).length/180))),
   summary:isHindi?'मूल हिंदी पाठ — Wikisource से प्राप्त।':'Full text retrieved from the Wikisource edition.',
   source:isHindi?'हिन्दी विकिस्रोत':'Wikisource',origin:isHindi?'हिन्दी विकिस्रोत पर उपलब्ध मूल हिंदी पाठ। लेखक की पहचान स्रोत की श्रेणियों से की गई है।':'English-language Wikisource text. Author identity is matched against the source categories and the reader’s verified author list.',
   url:page.fullurl||host+'/wiki/'+encodeURIComponent(page.title.replace(/ /g,'_')),text:extract,externalOnly:false,fullWork:true,
   sourceLanguage:isHindi?'Hindi':'English',displayLanguage:isHindi?'Hindi':'English',translationStatus:'original',language:isHindi?'Hindi':'English',hindiOriginal:isHindi,
   region:isHindi?'South Asia · India':'Not yet classified',tradition:isHindi?'Hindi literary tradition':'English-language literary tradition',
   period:'Publication period not verified',form:type==='ESSAY'?'Essay':'Short story',genres:categories.slice(0,5),themes:categories.slice(0,6),
   perspectives:[],editorialScore:4.1,verified:true,eligible:true,sourceUrl:page.fullurl||host,
   rightsStatus:'Check the source page and the underlying edition’s rights before reuse.',bio:'',bioUrl:page.fullurl||host,
   sourcePageId:page.pageid
  });
 }
 return shuffle(out,hash(type+lang+Date.now()));
}
async function openAlexSearch(seen){
 const terms=['literature literary criticism essays','folklore oral tradition mythology','philosophy ethics cultural history'];
 const pages=await Promise.allSettled(terms.map(term=>requestJSON('https://api.openalex.org/works?search='+encodeURIComponent(term)+'&filter=type:article,open_access.is_oa:true,language:en&per-page=50&select=id,title,authorships,publication_year,language,open_access,primary_location,primary_topic,topics')));
 const map=new Map();
 for(const p of pages)if(p.status==='fulfilled')for(const w of p.value.results||[]){
  const id='oa-'+String(w.id||'').split('/').pop(),title=String(w.title||''),topic=norm([title,...(w.topics||[]).map(t=>t.display_name),w.primary_topic?.display_name].join(' '));
  if(!id||id==='oa-'||seen.has(id)||map.has(id)||w.language!=='en'||!w.open_access?.is_oa||!w.primary_location?.landing_page_url)continue;
  if(!/(literatur|literary|folklore|oral tradition|myth|philosoph|ethic|culture|anthropolog|language|humanit|religion|narrative|poetry|fiction|translation|history|art)/.test(topic))continue;
  const authors=(w.authorships||[]).slice(0,4).map(a=>a.author?.display_name).filter(Boolean);if(!authors.length)continue;
  map.set(id,{id,type:'ARTICLE',title,author:authors.join(', '),year:String(w.publication_year||'Year not recorded'),minutes:15,
   summary:'Open-access humanities research article discovered live through OpenAlex.',source:w.primary_location.source?.display_name||'OpenAlex indexed source',
   origin:'English-language open-access research article. OpenAlex supplies discovery metadata; the publisher page is the reading destination.',
   url:w.primary_location.landing_page_url,externalOnly:true,sourceLanguage:'English',displayLanguage:'English',translationStatus:'unverified',language:'English',
   region:'Not yet classified',tradition:'Contemporary humanities scholarship',period:String(w.publication_year||'Contemporary'),form:'Research article',
   genres:['humanities research'],themes:(w.topics||[]).slice(0,5).map(t=>t.display_name).filter(Boolean),perspectives:['researcher'],
   editorialScore:3.7,verified:true,sourceUrl:w.primary_location.landing_page_url,eligible:true,
   rightsStatus:'Open-access status is recorded by OpenAlex; check the source-specific licence before reproducing.',bio:'',bioUrl:w.primary_location.landing_page_url});
 }
 return shuffle([...map.values()],hash('openalex'+Date.now()));
}
function fingerprint(work){return norm(String(work?.title||'')+'|'+String(work?.author||'')).replace(/[^a-z0-9\u0900-\u097f]+/g,' ').trim()}
function seenIds(history,occupied){
 const ids=new Set(),fingerprints=new Set();
 for(const h of history||[]){const x=h.reading||h,id=h.id||x.id;if(id)ids.add(id);const fp=fingerprint(x);if(fp&&fp!=='|')fingerprints.add(fp)}
 for(const group of occupied||[])for(const w of group||[])if(w?.id){ids.add(w.id);const fp=fingerprint(w);if(fp)fingerprints.add(fp)}
 ids.fingerprints=fingerprints;return ids;
}
function uniquePool(items,seen,type){
 const map=new Map(),fingerprints=seen.fingerprints||new Set();
 for(const w of items||[]){
  if(!w||w.type!==type||!w.id||seen.has(w.id)||map.has(w.id)||!global.DailyReaderEngine?.validWork(w))continue;
  const fp=fingerprint(w);if(!fp||fingerprints.has(fp))continue;fingerprints.add(fp);map.set(w.id,w);
 }
 return [...map.values()];
}
function buildQueue(pools,limit=MAX_DAYS){
 const lists={};for(const t of TYPES)lists[t]=pools[t].slice();const queue=[];
 for(let day=0;day<limit;day++){if(TYPES.some(t=>!lists[t].length))break;const edition=TYPES.map(t=>lists[t].shift());if(new Set(edition.map(w=>w.id)).size===3)queue.push(edition)}
 return queue;
}
async function discover(history,occupied){
 const seen=seenIds(history,occupied);
 const results=await Promise.allSettled([
  wikisourceSearch('ESSAY','en',seen),wikisourceSearch('SHORT STORY','en',seen),wikisourceSearch('SHORT STORY','hi',seen),openAlexSearch(seen)
 ]);
 const essays=results[0].status==='fulfilled'?results[0].value:[];
 const englishStories=results[1].status==='fulfilled'?results[1].value:[];
 const hindiStories=results[2].status==='fulfilled'?results[2].value:[];
 const articles=results[3].status==='fulfilled'?results[3].value:[];
 const curated=[...(global.DAILY_READER_CATALOGUE||[]),...(global.DAILY_READER_STATIC||[])].filter(w=>!/gutenberg\.org/i.test(String(w.url||'')+' '+String(w.source||''))).map(w=>({...w,verified:true,sourceUrl:w.sourceUrl||w.url}));
 const pools={
  ESSAY:uniquePool(essays.concat(curated),seen,'ESSAY'),
  'SHORT STORY':uniquePool(englishStories.concat(hindiStories,curated),seen,'SHORT STORY'),
  ARTICLE:uniquePool(articles.concat(curated),seen,'ARTICLE')
 };
 const queue=buildQueue(pools,MAX_DAYS);
 return {queue,diagnostics:{sources:{wikisourceEssay:results[0].status==='fulfilled'?1:0,wikisourceEnglishStory:results[1].status==='fulfilled'?1:0,wikisourceHindiStory:results[2].status==='fulfilled'?1:0,openalex:results[3].status==='fulfilled'?1:0},candidateCounts:Object.fromEntries(TYPES.map(t=>[t,pools[t].length])),daysPrepared:queue.length,offlineTarget:MAX_DAYS,live:true}};
}
function validEdition(day){return Array.isArray(day)&&day.length===3&&day[0]?.type==='ESSAY'&&day[1]?.type==='SHORT STORY'&&day[2]?.type==='ARTICLE'&&new Set(day.map(w=>w?.id)).size===3&&day.every(w=>global.DailyReaderEngine?.validWork(w))}
function cleanQueue(queue){const used=new Set(),out=[];for(const day of queue||[]){if(!validEdition(day)||day.some(w=>used.has(w.id)))continue;day.forEach(w=>used.add(w.id));out.push(day);if(out.length===MAX_DAYS)break}return out}
function loadQueue(){try{return cleanQueue(JSON.parse(localStorage.getItem(QUEUE_KEY)||'[]'))}catch(e){return []}}
function saveQueue(q){try{localStorage.setItem(QUEUE_KEY,JSON.stringify(cleanQueue(q)));return true}catch(e){return false}}
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open('daily-reader-content-v2',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('works'))req.result.createObjectStore('works',{keyPath:'id'})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function getCachedText(id){let db;try{db=await openDb();return await new Promise((resolve,reject)=>{const r=db.transaction('works','readonly').objectStore('works').get(id);r.onsuccess=()=>resolve(r.result?.text||null);r.onerror=()=>reject(r.error)})}catch(e){return null}finally{db?.close()}}
async function cacheText(work){
 if(!work?.id)return false;if(work.text)return true;const cached=await getCachedText(work.id);if(cached){work.text=cached;work.externalOnly=false;return true}
 if(!work.textUrl)return false;let db;
 try{db=await openDb();const response=await fetch(work.textUrl);if(!response.ok)throw new Error('Text source returned '+response.status);const raw=await response.text();const clean=String(raw).trim();if(clean.length<500)throw new Error('Text source did not return a complete readable work');
 await new Promise((resolve,reject)=>{const tx=db.transaction('works','readwrite');tx.objectStore('works').put({id:work.id,text:clean,savedAt:Date.now(),sourceUrl:work.url});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});
 work.text=clean;work.externalOnly=false;return true;
 }catch(e){work.externalOnly=true;work.cacheError=String(e);return false}finally{db?.close()}
}
global.DailyReaderDiscovery={discover,loadQueue,saveQueue,cacheText,getCachedText,seenIds,buildQueue,cleanQueue};
})(window);
