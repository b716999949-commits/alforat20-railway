'use strict';
(()=>{
const q=s=>document.querySelector(s),qa=s=>Array.from(document.querySelectorAll(s));
const nav=q('#unified-nav'),search=q('#unified-search'),sidebar=q('#sidebar'),toggle=q('#sidebar-toggle'),login=q('#login-screen'),app=q('#admin-app');
const baseButtons=new Map(qa('#unified-nav [data-section]').filter(b=>!b.hidden).map(b=>[b.dataset.section,b]));
const groups=[
 ['الرئيسية',[['dashboard','نظرة عامة','dashboard'],['ops-overview','متابعة العمليات','chart']]],
 ['المبيعات والطلبات',[['orders','طلبات العملاء','receipt'],['ops-pos','الكاشير — المحل','barcode'],['branch-sale','الكاشير — الفروع','bag'],['ops-shipping','الشحن والمدفوعات','truck'],['sales','التكاليف والخصومات','chart'],['branch-reports','التقارير والطباعة','file']]],
 ['المنتجات والمخزون',[['products','المنتجات والأسعار','package'],['ops-products','الصور والضمان والباركود','smartphone'],['import','استيراد المنتجات','upload'],['branch-stock','الفروع وتوزيع المخزون','building'],['ops-inventory','المشتريات والموردون والمصروفات','package'],['branch-serial','الأجهزة والأرقام التسلسلية','smartphone']]],
 ['العملاء والخدمات',[['customers','حسابات العملاء','users'],['loyalty','ولاء العملاء','gift'],['ops-support','خدمة العملاء','headphones'],['branch-repair','الصيانة','wrench']]],
 ['الحسابات والتسويق',[['branch-money','الحسابات والذمم','chart'],['facebook','إعلانات فيسبوك','facebook'],['videos','مكتبة الفيديوهات','video'],['ops-campaign','الحملات والتقييمات','megaphone'],['branch-marketing','الباقات والعروض والنسخ','gift']]],
 ['الإعدادات والأمان',[['settings','هوية المتجر والتواصل','settings'],['studio','الألوان والمظهر','palette'],['ops-design','ترتيب الأقسام والسياسات','grid'],['branch-design','إعدادات الهاتف والواجهة','smartphone'],['ops-security','الموظفون والصلاحيات والأمان','shield'],['backup','النسخ الاحتياطي','database'],['github','تطوير المتجر','code']]]
];
const maxTabs={'branch-sale':'sale','branch-reports':'reports','branch-stock':'branches','branch-serial':'serial','branch-repair':'repair','branch-money':'money','branch-marketing':'marketing','branch-design':'design'};
let role=null,ownerReady=false,allowed=new Set(),active='',loadingOwner=false;
const all=new Map(groups.flatMap(g=>g[1]).map(x=>[x[0],x]));
const buttons=new Map();
function isAllowed(key){return role==='owner'&&ownerReady&&(baseButtons.has(key)||key in maxTabs)||key.startsWith('ops-')&&!!role&&allowed.has(key.slice(4));}
function makeIcon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','ui61-icon');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href','/static/assets/icons-v61.svg?v=70#'+name);svg.append(use);const span=document.createElement('span');span.className='side-icon';span.append(svg);return span;}
function buildNav(){nav.replaceChildren();buttons.clear();for(const [label,items] of groups){const group=document.createElement('section');group.className='unified-nav-group';const h=document.createElement('h2');h.textContent=label;group.append(h);for(const [key,title,icon] of items){if(!isAllowed(key))continue;const b=baseButtons.get(key)||document.createElement('button');b.type='button';b.className='side-link';b.dataset.unifiedKey=key;if(!baseButtons.has(key)){b.replaceChildren(makeIcon(icon),document.createTextNode(title));}b.onclick=()=>navigate(key);buttons.set(key,b);group.append(b);}if(group.children.length>1)nav.append(group);}filterNav();mark();}
function filterNav(){const term=search.value.trim().toLowerCase();for(const group of nav.children){let count=0;for(const b of group.querySelectorAll('button')){b.hidden=!!term&&!b.textContent.toLowerCase().includes(term);if(!b.hidden)count++;}group.hidden=!count;}}
function mark(){for(const [key,b] of buttons){b.classList.toggle('active',key===active);if(key===active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}}
function closeMenu(){sidebar.classList.remove('open');toggle.setAttribute('aria-expanded','false');}
function showOnly(id){for(const s of qa('.admin-content > .admin-section'))s.classList.toggle('active',s.id===id);}
function writeHash(key){if(location.hash!=='#'+key)history.pushState(null,'','#'+key);}
function navigate(key,updateHash=true){if(!all.has(key)||!isAllowed(key))return;const previous=active;active=key;if(baseButtons.has(key)){go(key);}else{const module=key.startsWith('ops-')?'pro':'max';showOnly('section-unified-'+module);q('#page-title').textContent=all.get(key)[1];if(module==='pro'){window.FuratPro.select(key.slice(4));if(previous&&!previous.startsWith('ops-'))void window.FuratPro.load();}else{void window.FuratMax.select(maxTabs[key]);}window.scrollTo({top:0,behavior:'auto'});}mark();closeMenu();if(updateHash)writeHash(key);}
function route(){if(!role)return;const key=location.hash.slice(1);const target=all.has(key)&&isAllowed(key)?key:(role==='owner'&&ownerReady?'dashboard':'ops-overview');if(target!==active)navigate(target,false);}
search.addEventListener('input',filterNav);toggle.setAttribute('aria-controls','sidebar');toggle.setAttribute('aria-expanded','false');toggle.addEventListener('click',()=>toggle.setAttribute('aria-expanded',String(sidebar.classList.contains('open'))));
document.addEventListener('click',e=>{if(sidebar.classList.contains('open')&&!sidebar.contains(e.target)&&!toggle.contains(e.target))closeMenu();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&sidebar.classList.contains('open')){closeMenu();toggle.focus();}});
window.addEventListener('hashchange',route);
window.addEventListener('popstate',route);
window.addEventListener('furat:base-nav',e=>{if(role!=='owner'||!ownerReady||!baseButtons.has(e.detail))return;active=e.detail;mark();writeHash(active);closeMenu();});
const check=q('#session-check'),checkMessage=q('#session-message'),retry=q('#session-retry'),ownerForm=q('#owner-login');
let checking=false,roleGeneration=0;
function pending(message='جارٍ التحقق من جلسة الإدارة…'){login.hidden=true;app.hidden=true;check.hidden=false;checkMessage.textContent=message;retry.hidden=true;}
function failed(message){pending(message);retry.hidden=false;}
function resetRole(){role=null;ownerReady=false;allowed=new Set();active='';buttons.clear();nav.replaceChildren();q('#unified-role').textContent='';}
async function recheck(){if(checking||loadingOwner)return;checking=true;if(!role)pending();try{await window.FuratPro.load();}finally{checking=false;}}
retry.onclick=()=>recheck();
window.addEventListener('furat:session-recheck',()=>{if(ownerReady&&!checking&&!loadingOwner)void recheck();});
window.addEventListener('furat:unified-error',e=>{if(!role||app.hidden){failed('تعذر تحميل بيانات الإدارة. أعد المحاولة دون تسجيل الدخول من جديد.');}else{notice(e.detail||'تعذر تحديث البيانات');}});
window.addEventListener('furat:unified-role',async e=>{
 const detail=e.detail;if(loadingOwner&&detail?.role==='owner')return;const seq=++roleGeneration;
 if(!detail){if(role){pending('انتهت الجلسة، جارٍ التحقق…');location.replace('/admin');return;}resetRole();showLogin();q('#pro-login').hidden=false;return;}
 if(!['owner','seller','accountant','manager'].includes(detail.role)){failed('تعذر تحديد صلاحية الحساب.');return;}
 const first=!role||role!==detail.role||app.hidden;
 if(role&&role!==detail.role){pending('تم تغيير الحساب، جارٍ إعادة فتح الإدارة…');location.replace('/admin');return;}
 role=detail.role;allowed=new Set(detail.tabs||[]);q('#unified-role').textContent=detail.label||'فريق المتجر';
 if(role==='owner'&&!ownerReady){if(loadingOwner)return;loadingOwner=true;pending('تم التحقق من الجلسة، جارٍ تحميل لوحة الإدارة…');try{await authenticate();if(seq!==roleGeneration)return;ownerReady=true;}catch(err){if(seq!==roleGeneration)return;resetRole();if(err.status===401){showLogin();q('#pro-login').hidden=false;q('#login-error').hidden=false;q('#login-error').textContent='انتهت الجلسة. سجّل الدخول مرة أخرى.';}else failed('تعذر تحميل بيانات الإدارة. أعد المحاولة؛ لم يتم تسجيل خروجك.');return;}finally{loadingOwner=false;}}
 if(first||!buttons.size){buildNav();active='';route();showApp();}
 else if(active&&!isAllowed(active)){buildNav();active='';route();}
});
ownerForm.addEventListener('submit',async e=>{e.preventDefault();const btn=ownerForm.querySelector('button'),error=q('#login-error');btn.disabled=true;error.hidden=true;
 try{const data=Object.fromEntries(new FormData(ownerForm));const res=await fetch('/api/auth/owner',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const out=await res.json();if(!res.ok)throw Error(out.detail||'تعذر تسجيل الدخول');ownerForm.reset();pending('تم تسجيل الدخول، جارٍ فتح لوحة الإدارة…');await recheck();}
 catch(err){showLogin();error.hidden=false;error.textContent=err.message;}finally{btn.disabled=false;}
});
window.addEventListener('pageshow',e=>{if(e.persisted)void recheck();});
q('#logout').onclick=async()=>{try{q('#logout').disabled=true;if(role==='owner'){await window.FuratPro.logout().catch(()=>{});await signOut();}else{await window.FuratPro.logout();location.replace('/');}}catch(e){alert('تعذّر تسجيل الخروج. حاول مرة أخرى.');}finally{q('#logout').disabled=false;}};
document.addEventListener('DOMContentLoaded',()=>{void recheck();},{once:true});
})();
