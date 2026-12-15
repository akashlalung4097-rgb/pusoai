/* PusoAI cookie consent. Essential browser storage is always enabled; optional advertising requires consent. */
(function(){
  'use strict';
  const KEY='pusoai_cookie_consent_v1';
  const read=()=>{try{const value=JSON.parse(localStorage.getItem(KEY)||'null');return value&&value.version===1?value:null;}catch(_){return null;}};
  const write=value=>{
    const preferences={version:1,essential:true,analytics:!!value.analytics,advertising:!!value.advertising,updatedAt:new Date().toISOString()};
    try{localStorage.setItem(KEY,JSON.stringify(preferences));}catch(error){console.warn('Cookie preference could not be saved:',error);}
    if(!preferences.analytics){
      try{
        localStorage.removeItem('pg_analytics_visitor_uuid');
        localStorage.removeItem('pg_visitor_id');
        sessionStorage.removeItem('pg_analytics_session_uuid');
        sessionStorage.removeItem('pg_session_counted');
      }catch(error){console.warn('Analytics identifiers could not be cleared:',error);}
    }
  };
  const api={
    getPreferences:read,
    canUseAdvertising:()=>read()?.advertising===true,
    canUseAnalytics:()=>read()?.analytics===true,
    open:()=>show(true)
  };
  window.PusoAICookieConsent=api;
  let panel;
  function show(force){
    if(!panel)return;
    const saved=read();
    if(saved&&!force){panel.hidden=true;return;}
    panel.hidden=false;
    panel.querySelector('[data-cookie-view="summary"]').hidden=!!(force&&saved);
    panel.querySelector('[data-cookie-view="preferences"]').hidden=!(force&&saved);
    panel.querySelector('#pusoaiCookieAnalytics').checked=!!saved?.analytics;
    panel.querySelector('#pusoaiCookieAdvertising').checked=!!saved?.advertising;
  }
  function closeWith(value){const previous=read();write(value);panel.hidden=true;window.dispatchEvent(new CustomEvent('pusoai:cookie-consent-changed',{detail:{...read(),previous}}));}
  function build(){
    if(document.getElementById('pusoaiCookieConsent'))return;
    panel=document.createElement('section');
    panel.id='pusoaiCookieConsent';panel.className='pusoai-cookie-backdrop';panel.hidden=true;
    panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','pusoaiCookieTitle');
    panel.innerHTML=`
      <div class="pusoai-cookie-card">
        <div class="pusoai-cookie-kicker">PusoAI · Privacy choices</div>
        <h2 id="pusoaiCookieTitle">Manage your cookie preferences</h2>
        <div data-cookie-view="summary">
          <p>We use essential browser storage to keep the website working. With your permission, optional cookies or similar technologies may be used for analytics and advertising, including Google AdSense.</p>
          <p>Choose “Accept all” to allow optional categories, or “Reject optional” to keep them off. You can change your choice anytime in Cookie Preferences.</p>
          <div class="pusoai-cookie-actions">
            <button type="button" class="pusoai-cookie-secondary" data-cookie-action="reject">Reject optional</button>
            <button type="button" class="pusoai-cookie-secondary" data-cookie-action="preferences">Customize</button>
            <button type="button" class="pusoai-cookie-primary" data-cookie-action="accept">Accept all</button>
          </div>
        </div>
        <div data-cookie-view="preferences" hidden>
          <p>Essential storage is always active because it is needed for basic website operation.</p>
          <label class="pusoai-cookie-choice"><span><b>Essential</b><small>Security, core functionality and remembering your consent.</small></span><input type="checkbox" checked disabled></label>
          <label class="pusoai-cookie-choice"><span><b>Analytics</b><small>Optional measurement to understand site usage.</small></span><input id="pusoaiCookieAnalytics" type="checkbox"></label>
          <label class="pusoai-cookie-choice"><span><b>Advertising</b><small>Optional advertising technologies, including Google AdSense.</small></span><input id="pusoaiCookieAdvertising" type="checkbox"></label>
          <div class="pusoai-cookie-actions">
            <button type="button" class="pusoai-cookie-secondary" data-cookie-action="reject">Reject optional</button>
            <button type="button" class="pusoai-cookie-secondary" data-cookie-action="cancel">Cancel</button>
            <button type="button" class="pusoai-cookie-primary" data-cookie-action="save">Save my choices</button>
          </div>
        </div>
        <p class="pusoai-cookie-foot">Read our <a href="/cookie-policy.html">Cookie Policy</a> and <a href="/privacy-policy.html">Privacy Policy</a>.</p>
      </div>`;
    document.body.appendChild(panel);
    panel.addEventListener('keydown',event=>{if(event.key==='Escape'){panel.hidden=true;}});
    panel.addEventListener('click',event=>{
      if(event.target===panel){panel.hidden=true;return;}
      const action=event.target.closest('[data-cookie-action]')?.dataset.cookieAction;
      if(!action)return;
      if(action==='accept')closeWith({analytics:true,advertising:true});
      if(action==='reject')closeWith({analytics:false,advertising:false});
      if(action==='preferences'){panel.querySelector('[data-cookie-view="summary"]').hidden=true;panel.querySelector('[data-cookie-view="preferences"]').hidden=false;}
      if(action==='save')closeWith({analytics:panel.querySelector('#pusoaiCookieAnalytics').checked,advertising:panel.querySelector('#pusoaiCookieAdvertising').checked});
      if(action==='cancel')panel.hidden=true;
    });
    document.getElementById('pusoaiCookieSettingsLink')?.addEventListener('click',()=>show(true));
    show(false);
  }
  const css=document.createElement('style');
  css.textContent=`
    .pusoai-cookie-backdrop{position:fixed;inset:0;z-index:10050;display:grid;place-items:end center;padding:18px;background:rgba(2,5,15,.68);backdrop-filter:blur(8px)}
    .pusoai-cookie-backdrop[hidden]{display:none}
    .pusoai-cookie-card{width:min(620px,100%);max-height:min(88vh,760px);overflow:auto;padding:24px;border:1px solid rgba(125,145,220,.32);border-radius:22px;background:linear-gradient(145deg,#171b31,#090f20);color:#edf1ff;box-shadow:0 24px 90px #0009}
    .pusoai-cookie-kicker{color:#83cfff;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
    .pusoai-cookie-card h2{margin:9px 0 10px;font-size:clamp(22px,5vw,29px);color:#fff}
    .pusoai-cookie-card p{color:#c1c9dc;line-height:1.65;font-size:14px}
    .pusoai-cookie-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:18px}
    .pusoai-cookie-actions button{flex:1 1 145px;min-height:44px;padding:10px 14px;border-radius:12px;font-weight:750;cursor:pointer}
    .pusoai-cookie-primary{border:0;color:#fff;background:linear-gradient(100deg,#6857f5,#168edb)}
    .pusoai-cookie-secondary{border:1px solid #536080;background:#ffffff0a;color:#edf1ff}
    .pusoai-cookie-choice{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-bottom:1px solid #ffffff18}
    .pusoai-cookie-choice span{display:grid;gap:3px}.pusoai-cookie-choice small{color:#aeb8cf;line-height:1.45}
    .pusoai-cookie-choice input{width:20px;height:20px;accent-color:#7c70ff}
    .pusoai-cookie-foot{margin-bottom:0!important;font-size:12px!important}.pusoai-cookie-foot a{color:#80d6ff}
    .footer-cookie-settings{border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;padding:0}

    /* Light mode: use a bright card and dark, high-contrast text. */
    body.light .pusoai-cookie-card{
      background:linear-gradient(145deg,#ffffff,#f4f7ff);
      color:#172033;
      border-color:#cbd5e8;
      box-shadow:0 24px 70px rgba(22,34,66,.22);
    }
    body.light .pusoai-cookie-kicker{color:#3154b8}
    body.light .pusoai-cookie-card h2{color:#111827}
    body.light .pusoai-cookie-card p{color:#344054}
    body.light .pusoai-cookie-choice{border-bottom-color:#dce3f0}
    body.light .pusoai-cookie-choice b{color:#172033}
    body.light .pusoai-cookie-choice small{color:#4b5870}
    body.light .pusoai-cookie-secondary{
      color:#172033;
      background:#eef2fb;
      border-color:#bcc8df;
    }
    body.light .pusoai-cookie-secondary:hover{background:#e2e9f8;border-color:#8ea1c8}
    body.light .pusoai-cookie-foot{color:#46536b}
    body.light .pusoai-cookie-foot a{color:#174fb5;text-decoration:underline}
    @media(max-width:560px){
      .pusoai-cookie-backdrop{
        padding:8px;
        background:rgba(2,5,15,.56);
        -webkit-backdrop-filter:none;
        backdrop-filter:none;
      }
      .pusoai-cookie-card{
        width:100%;
        max-height:min(72vh,560px);
        overflow-y:auto;
        overscroll-behavior:contain;
        padding:14px;
        border-radius:15px;
        box-shadow:0 12px 36px rgba(0,0,0,.28);
      }
      .pusoai-cookie-kicker{font-size:10px}
      .pusoai-cookie-card h2{margin:6px 0 8px;font-size:20px;line-height:1.25}
      .pusoai-cookie-card p{margin:7px 0;font-size:12px;line-height:1.45}
      .pusoai-cookie-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:11px}
      .pusoai-cookie-actions button{min-width:0;min-height:38px;padding:8px 9px;font-size:12px;border-radius:9px}
      .pusoai-cookie-actions button:last-child{grid-column:1/-1}
      .pusoai-cookie-foot{font-size:11px!important}
    }
  `;
  document.head.appendChild(css);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',build,{once:true});else build();
})();