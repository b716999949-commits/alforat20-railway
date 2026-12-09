'use strict';(()=>{
 const q=s=>document.querySelector(s),search=q('#v63-search');if(!search)return;
 search.addEventListener('click',()=>q('#header-search').click());
 const image=q('#v6-hero-image'),art=q('.v63-hero-art');
 const sync=()=>{art.hidden=!image.hidden&&image.complete&&image.naturalWidth>0;};
 image.addEventListener('load',sync);image.addEventListener('error',()=>{image.hidden=true;art.hidden=false});new MutationObserver(sync).observe(image,{attributes:true,attributeFilter:['hidden','src']});sync();
})();

// Keyboard focus stays inside the visible dialog, and returns to its opener.
(()=>{
 const dialogs=[...document.querySelectorAll('.modal,#cart-drawer')];
 let active=null,opener=null;
 const visible=d=>!d.hidden&&d.getAttribute('aria-hidden')!=='true'&&d.getClientRects().length>0;
 const focusables=d=>[...d.querySelectorAll('a[href],button,input,select,textarea,[tabindex="0"]')].filter(x=>!x.disabled&&x.getClientRects().length>0);
 const sync=()=>{const next=dialogs.find(visible)||null;if(next===active)return;
   if(next){if(!active)opener=document.activeElement;active=next;requestAnimationFrame(()=>focusables(next)[0]?.focus());}
   else{active=null;if(opener?.isConnected)opener.focus();opener=null;}
 };
 for(const d of dialogs)new MutationObserver(sync).observe(d,{attributes:true,attributeFilter:['hidden','aria-hidden','class']});
 document.addEventListener('keydown',e=>{if(e.key!=='Tab'||!active)return;const items=focusables(active);if(!items.length){e.preventDefault();return;}const first=items[0],last=items.at(-1);if(e.shiftKey&&(document.activeElement===first||!active.contains(document.activeElement))){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||!active.contains(document.activeElement))){e.preventDefault();first.focus();}});
})();


/* Cinema V8: use live catalog photos only. No commerce or database writes. */
(()=>{
 const body=document.body,hero=document.querySelector('.hero'),visual=hero?.querySelector('.hero-visual'),banner=document.getElementById('v6-hero-image'),fallback=visual?.querySelector('.v63-hero-art');
 if(!body.classList.contains('cinema-v8')||!visual||!banner||!fallback)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let paused=false;try{paused=localStorage.getItem('furat_cinema_motion')==='off'}catch{}
 const motionOff=()=>paused||reduced.matches||body.classList.contains('v6-no-motion')||body.classList.contains('v4-reduce-motion');
 const pause=document.createElement('button');pause.type='button';pause.className='cinema-pause';hero.append(pause);
 let slides=[],index=0,timer=0,visible=true,hover=false,focused=false,start=null,serial=0;
 const photo=document.createElement('img');photo.className='cinema-art';photo.hidden=true;photo.decoding='async';photo.alt='';visual.append(photo);
 const source=document.createElement('span');source.className='cinema-source';source.hidden=true;visual.append(source);
 const controls=document.createElement('div');controls.className='cinema-controls';controls.hidden=true;controls.setAttribute('role','group');controls.setAttribute('aria-label','التنقل بين إعلانات المتجر');
 const button=(label,txt)=>{const b=document.createElement('button');b.type='button';b.setAttribute('aria-label',label);b.textContent=txt;return b;};
 const prev=button('الإعلان السابق','‹'),next=button('الإعلان التالي','›'),count=document.createElement('span');count.className='cinema-slide-count';count.setAttribute('aria-live','off');controls.append(prev,count,next);visual.append(controls);
 visual.removeAttribute('aria-hidden');for(const el of visual.querySelectorAll('.v63-orbit,.v63-pedestal,.v63-hero-art'))el.setAttribute('aria-hidden','true');
 const customBanner=()=>!banner.hidden&&banner.hasAttribute('src');
 function stop(){clearTimeout(timer);timer=0}
 function schedule(){stop();if(slides.length>1&&!motionOff()&&!document.hidden&&visible&&!hover&&!focused&&!customBanner())timer=setTimeout(()=>show(index+1),6500);}
 function syncMotion(){body.classList.toggle('cinema-motion-off',motionOff());pause.textContent=paused?'تشغيل المؤثرات':'إيقاف المؤثرات';pause.setAttribute('aria-pressed',String(paused));if(reduced.matches||body.classList.contains('v6-no-motion')||body.classList.contains('v4-reduce-motion')){pause.disabled=true;pause.textContent='المؤثرات معطلة حسب الإعدادات';}else pause.disabled=false;schedule();}
 function clearSlide(){serial++;photo.hidden=true;source.hidden=true;controls.hidden=true;fallback.style.visibility='';stop();}
 function show(n,manual=false){if(!slides.length||customBanner()){clearSlide();return;}index=(n+slides.length)%slides.length;const item=slides[index],token=++serial;const preload=new Image();preload.decoding='async';preload.onload=()=>{if(token!==serial||customBanner())return;photo.src=item.src;photo.alt='إعلان سابق: '+item.name;photo.hidden=false;fallback.style.visibility='hidden';source.textContent='من إعلانات المتجر · '+item.name;source.hidden=false;count.textContent=(index+1)+' / '+slides.length;count.setAttribute('aria-live',manual?'polite':'off');controls.hidden=slides.length<2;if(!motionOff()&&photo.animate){photo.getAnimations().filter(a=>a.id==='cinema-fade').forEach(a=>a.cancel());const a=photo.animate([{opacity:.15,transform:'scale(.96)'},{opacity:1,transform:'scale(1)'}],{duration:420,easing:'cubic-bezier(.18,.8,.24,1)'});a.id='cinema-fade';}schedule();};preload.onerror=()=>{if(token!==serial)return;slides.splice(index,1);if(slides.length)show(index);else clearSlide();};preload.src=item.src;}
 function loadSlides(){if(typeof state==='undefined'||!Array.isArray(state.products))return;const allowed=new Set(['m60-plus.webp','m45s.webp','m10i.webp','romoss-j35.webp']);slides=state.products.filter(p=>typeof p.image_url==='string'&&p.image_url.startsWith('/static/assets/products/')&&allowed.has(p.image_url.split('/').pop())).sort((a,b)=>Number(b.featured)-Number(a.featured)).map(p=>({src:p.image_url,name:String(p.name||'منتج')}));show(0);}
 prev.addEventListener('click',()=>show(index-1,true));next.addEventListener('click',()=>show(index+1,true));
 visual.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){hover=true;stop();}});visual.addEventListener('pointerleave',()=>{hover=false;schedule();});
 visual.addEventListener('focusin',()=>{focused=true;stop()});visual.addEventListener('focusout',()=>{focused=false;schedule()});
 visual.addEventListener('touchstart',e=>{const t=e.changedTouches[0];start=t?{x:t.clientX,y:t.clientY}:null},{passive:true});
 visual.addEventListener('touchend',e=>{const t=e.changedTouches[0];if(start&&t&&!customBanner()&&slides.length>1){const dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.4)show(index+(dx>0?1:-1),true);}start=null},{passive:true});
 visual.addEventListener('touchcancel',()=>{start=null},{passive:true});
 pause.addEventListener('click',()=>{paused=!paused;try{localStorage.setItem('furat_cinema_motion',paused?'off':'on')}catch{}syncMotion();});
 if('IntersectionObserver'in window)new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule()},{threshold:.15}).observe(hero);
 document.addEventListener('visibilitychange',schedule);reduced.addEventListener?.('change',syncMotion);
 new MutationObserver(()=>{if(customBanner())clearSlide();else if(slides.length&&photo.hidden)show(index);}).observe(banner,{attributes:true,attributeFilter:['hidden','src']});
 let previousMotion=motionOff();new MutationObserver(()=>{const current=motionOff();if(current!==previousMotion){previousMotion=current;syncMotion();}}).observe(body,{attributes:true,attributeFilter:['class']});
 window.addEventListener('furat:catalog-ready',loadSlides);if(typeof state!=='undefined'&&state.products?.length)loadSlides();syncMotion();
})();
