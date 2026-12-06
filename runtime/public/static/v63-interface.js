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
