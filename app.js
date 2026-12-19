// Homepage application bundle. Gallery SEO sync reads the public Supabase project config from this file.

'use strict';

// ==================== CLOUD CONFIG ====================
// Create a Supabase project, then paste your project URL and PUBLISHABLE key here.
// Do NOT put a Supabase secret/service_role key in this file.
const SUPABASE_URL='https://bgteingwoenkzfublqkr.supabase.co';
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_3EPQdBg7aAUAFJ6HLH-Dog_X4TR2Fll';
const STORAGE_BUCKET='photogram';
const PHOTOS_TABLE='photos';
const COMMENTS_TABLE='photo_comments';
const SUBMISSIONS_TABLE='photo_submissions';
const SUBMISSIONS_BUCKET='photogram-submissions';
const SITE_SETTINGS_TABLE='site_settings';
const REPORTS_TABLE='photo_reports';
let userSubmissions=[];
let generatedImageFile=null;
let aiGenerationController=null;
let uploadInProgress=false;
let uploadCancelRequested=false;
let communityUploadController=null;
const CLOUD_ENABLED=!SUPABASE_URL.includes('YOUR_PROJECT') &&
                    !SUPABASE_PUBLISHABLE_KEY.includes('YOUR_SUPABASE_PUBLISHABLE_KEY');
let sbClient=null;
function initializeSupabaseClient(){
  if(!CLOUD_ENABLED)return null;
  if(!sbClient&&typeof window.supabase?.createClient==='function'){
    sbClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
  }
  return sbClient;
}
function loadSupabaseLibrary(){
  if(window.supabase?.createClient)return Promise.resolve();
  if(window.__pusoaiSupabaseLoadPromise)return window.__pusoaiSupabaseLoadPromise;
  window.__pusoaiSupabaseLoadPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
    script.async=true;
    script.crossOrigin='anonymous';
    script.onload=()=>window.supabase?.createClient?resolve():reject(new Error('Supabase library loaded without createClient.'));
    script.onerror=()=>reject(new Error('Could not load Supabase. Check your connection and refresh the page.'));
    document.head.appendChild(script);
  });
  return window.__pusoaiSupabaseLoadPromise;
}
let cloudSession=null;
let remotePhotoLoadError='';
let sharedComments=[];
let sharedCommentsLoadError='';
let sharedSettingsLoadError='';
let sharedSettingsRealtimeChannel=null;
let publicPhotosRealtimeChannel=null;

// This must match the email of the one owner account created in Supabase Auth.
// Keep this account email synchronized with the existing Supabase owner security policy.
const OWNER_EMAIL='pusoai001@gmail.com'.toLowerCase();
const KEY='photogram_v6',VIS='photogram_visitor_v2',ADMIN_SESSION='photogram_admin_v2',ADMIN_LOGIN_AT='photogram_admin_login_at';
const ADMIN_SESSION_TIMEOUT_MS=10*60*1000;
let adminAutoLogoutTimer=null;
let adminAuthListenerAttached=false;
const DEFAULT_CATS=['Nature','Travel','Cars','Bikes','Technology','Gaming','Fashion','Animals','Wallpapers','Other'];
const DEFAULT_ADSENSE_PUBLISHER='ca-pub-6380411063624039'; // Verify this publisher ID in the owner's AdSense account.
const DEFAULT_ADSENSE_SLOT='4657030846'; // PusoAI responsive display ad unit created in AdSense.
const fallbackImg='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g" x1="0" x2="1"><stop stop-color="#14b8ff"/><stop offset=".5" stop-color="#6c63ff"/><stop offset="1" stop-color="#df5cff"/></linearGradient></defs><rect width="100%" height="100%" fill="#090d18"/><circle cx="600" cy="340" r="230" fill="url(#g)" opacity=".5"/><text x="600" y="420" text-anchor="middle" fill="white" font-family="Arial" font-size="72" font-weight="700">PusoAI</text></svg>');
let data=loadData(),visitor=loadVisitor(),localPhotoBackup=loadLocalMigrationBackup(data.photos),photos=data.photos||[],categories=data.categories||DEFAULT_CATS.slice(),currentList=[],currentIndex=0,zoom=1;
let photoModalReturnFocus=null;
// Upgrade only legacy default branding in existing browser storage.
if(data.settings && ['photogramv1','PhotoGram','Photogramv1','PHOTOGRAMV1'].includes(data.settings.siteName)){
  data.settings.siteName='PusoAI';
}
// Previously seeded example images may embed the old logo in their SVG data URL.
// Update only the bundled example, leaving real user and cloud photos untouched.
for(const photo of photos){
  if(photo?.name==='photogramv1 Featured' && String(photo.src||'').startsWith('data:image/svg+xml')){
    photo.name='PusoAI Featured';
    photo.src=fallbackImg;
  }
}

// Storage can be unavailable in privacy-restricted browsers or embedded previews.
// Keep the public gallery usable even when local/session storage throws SecurityError.
function storageGet(key,scope='local'){
  try{const store=scope==='session'?window.sessionStorage:window.localStorage;return store.getItem(key)}
  catch(_error){return null}
}
function storageSet(key,value,scope='local'){
  try{const store=scope==='session'?window.sessionStorage:window.localStorage;store.setItem(key,String(value));return true}
  catch(_error){return false}
}
function storageRemove(key,scope='local'){
  try{const store=scope==='session'?window.sessionStorage:window.localStorage;store.removeItem(key);return true}
  catch(_error){return false}
}
function loadLocalMigrationBackup(fallbackPhotos=[]){
  // Preserve only legacy browser photos that are not already backed by a
  // Supabase Storage path. These stay inside the existing app cache; no second
  // copy is written, avoiding localStorage quota exhaustion from large images.
  return (Array.isArray(fallbackPhotos)?fallbackPhotos:[])
    .filter(photo=>photo&&typeof photo==='object'&&typeof photo.src==='string'&&photo.src.trim())
    .filter(photo=>!photo.storagePath&&!photo.storage_path)
    .map(photo=>({...photo,comments:Array.isArray(photo.comments)?photo.comments.slice():[]}));
}
function persistLocalMigrationBackup(items){
  localPhotoBackup=Array.isArray(items)?items.slice():[];
  data.photos=localPhotoBackup;
  try{storageSet(KEY,JSON.stringify(data));}catch(error){console.warn('Could not persist remaining local-photo migration backup:',error);}
}

function defaultData(){
  return {
    photos:[],categories:DEFAULT_CATS.slice(),
    settings:{siteName:'PusoAI',email:'pusoai001@gmail.com',hero:'Every image starts with inspiration.',adsenseEnabled:false,adsterraEnabled:false,adsensePublisher:DEFAULT_ADSENSE_PUBLISHER,adsenseSlot:DEFAULT_ADSENSE_SLOT,customCss:'',textAnimation:true,categories:DEFAULT_CATS.slice()},
    traffic:{views:0,days:{},pageViews:0,sessions:0,uniqueVisitors:0,downloadsByDay:{},likesByDay:{},photoViewsByDay:{}},
    users:[]
  };
}
function loadData(){
  try{
    const parsed=JSON.parse(storageGet(KEY));
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return defaultData();
    const defaults=defaultData();
    return {
      ...defaults,...parsed,
      photos:(Array.isArray(parsed.photos)?parsed.photos:[])
        .filter(photo=>photo&&typeof photo==='object'&&!Array.isArray(photo))
        .map(photo=>({
          ...photo,
          id:String(photo.id||uid()),
          name:String(photo.name||'Untitled Media'),
          category:String(photo.category||'Other'),
          caption:String(photo.caption||''),
          tags:String(photo.tags||''),
          src:typeof photo.src==='string'?photo.src:'',
          created:Number(photo.created)||Date.now(),
          views:Number(photo.views)||0,
          likes:Number(photo.likes)||0,
          downloads:Number(photo.downloads)||0,
          comments:Array.isArray(photo.comments)?photo.comments.filter(comment=>comment&&typeof comment==='object'):[],
          mediaType:photo.mediaType==='video'?'video':'image'
        })),
      categories:Array.isArray(parsed.categories)
        ?Array.from(new Set(parsed.categories.filter(category=>typeof category==='string'&&category.trim()).map(category=>category.trim())))
        :DEFAULT_CATS.slice(),
      settings:normalizeSiteSettings({...defaults.settings,...(parsed.settings&&typeof parsed.settings==='object'&&!Array.isArray(parsed.settings)?parsed.settings:{})}),
      traffic:{...defaults.traffic,...(parsed.traffic&&typeof parsed.traffic==='object'&&!Array.isArray(parsed.traffic)?parsed.traffic:{})},
      reports:Array.isArray(parsed.reports)?parsed.reports.filter(report=>report&&typeof report==='object'):[],
      users:Array.isArray(parsed.users)?parsed.users.filter(user=>user&&typeof user==='object'):[]
    };
  }catch(_error){return defaultData();}
}
function save(){
  // In cloud mode, do not overwrite legacy browser-only photos until the owner
  // migrates them. This protects the local library across page refreshes.
  if(CLOUD_ENABLED&&remotePhotoLoadError){
    // Keep the last known local cache unchanged while the cloud query is failing.
  }else if(CLOUD_ENABLED&&Array.isArray(localPhotoBackup)&&localPhotoBackup.length){
    data.photos=localPhotoBackup;
  }else{
    data.photos=photos;
  }
  data.categories=categories;
  if(!storageSet(KEY,JSON.stringify(data)))console.warn('Local cache is unavailable; changes may not persist in this browser.');
}

const LEGACY_CONTACT_EMAIL='photogram01@gmail.com';
function normalizeSiteSettings(value){
  const defaults=defaultData().settings;
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  const cleanText=(key,max,fallback)=>{
    const raw=source[key];
    return typeof raw==='string'?raw.slice(0,max):fallback;
  };
  const rawCategories=Array.isArray(source.categories)?source.categories:defaults.categories;
  const safeCategories=Array.from(new Set(rawCategories
    .filter(category=>typeof category==='string')
    .map(category=>category.trim().slice(0,40))
    .filter(Boolean)
    .slice(0,100)));
  const savedEmail=cleanText('email',254,defaults.email).trim();
  const contactEmail=savedEmail.toLowerCase()===LEGACY_CONTACT_EMAIL?defaults.email:savedEmail;
  return {
    siteName:cleanText('siteName',80,defaults.siteName).trim()||defaults.siteName,
    email:contactEmail,
    hero:cleanText('hero',180,defaults.hero).trim()||defaults.hero,
    adsenseEnabled:typeof source.adsenseEnabled==='boolean'?source.adsenseEnabled:false,
    adsterraEnabled:typeof source.adsterraEnabled==='boolean'?source.adsterraEnabled:false,
    adsensePublisher:cleanText('adsensePublisher',100,defaults.adsensePublisher).trim(),
    adsenseSlot:cleanText('adsenseSlot',30,defaults.adsenseSlot).trim(),
    customCss:cleanText('customCss',30000,defaults.customCss),
    textAnimation:typeof source.textAnimation==='boolean'?source.textAnimation:defaults.textAnimation,
    categories:safeCategories.length?safeCategories:DEFAULT_CATS.slice()
  };
}
function setSharedSettingsStatus(message,isError=false){
  const status=document.getElementById('siteSettingsStatus');
  if(!status)return;
  status.textContent=message;
  status.style.color=isError?'var(--danger)':'var(--muted)';
}
function sharedSettingsErrorMessage(error){
  const message=String(error?.message||error||'Unknown Supabase error');
  if(/relation .* does not exist|could not find the table|schema cache/i.test(message))return 'The Supabase site_settings table is missing. Check that the public database schema and its migrations are applied, then refresh this page.';
  if(/row.level security|permission denied|not authorized|unauthorized|403|policy/i.test(message))return 'Supabase blocked this settings request. Confirm the website owner is signed in and that site_settings has the required SELECT, INSERT and UPDATE owner policies.';
  if(/failed to fetch|networkerror|load failed/i.test(message))return 'Could not reach Supabase. Check the network and Supabase project status.';
  return message;
}
async function loadSharedSettings(){
  if(!CLOUD_ENABLED||!sbClient)return false;
  try{
    const {data:row,error}=await sbClient.from(SITE_SETTINGS_TABLE)
      .select('settings').eq('id','global').maybeSingle();
    if(error)throw error;
    if(!row||!row.settings||typeof row.settings!=='object'||Array.isArray(row.settings)){
      sharedSettingsLoadError='Shared settings have not been initialized yet. Sign in as the website owner and save any setting to create the shared settings record.';
      data.settings={...normalizeSiteSettings(data.settings),adsenseEnabled:false};
      setSharedSettingsStatus(sharedSettingsLoadError,false);
      return false;
    }
    data.settings=normalizeSiteSettings(row.settings);
    categories=data.settings.categories.slice();
    data.categories=categories.slice();
    sharedSettingsLoadError='';
    save();
    applySiteSettings();
    renderCategories();
    setSharedSettingsStatus('Connected to shared Supabase settings. Visitors see the same website settings.');
    return true;
  }catch(error){
    console.error('Shared website settings could not load:',error);
    sharedSettingsLoadError=sharedSettingsErrorMessage(error);
    data.settings={...normalizeSiteSettings(data.settings),adsenseEnabled:false};
    setSharedSettingsStatus(sharedSettingsLoadError,true);
    return false;
  }
}
function isPhotoInteractionOnlyUpdate(existing,updated){
  if(!existing||!updated)return false;
  const interactionFields=new Set(['likes','views','downloads']);
  const keys=new Set([...Object.keys(existing),...Object.keys(updated)]);
  for(const key of keys){
    if(interactionFields.has(key))continue;
    const before=JSON.stringify(existing[key]??null);
    const after=JSON.stringify(updated[key]??null);
    if(before!==after)return false;
  }
  return true;
}
function updatePhotoMetricsUI(photo){
  if(!photo)return;
  const photoId=String(photo.id);
  document.querySelectorAll('#photoGrid .photo-card').forEach(card=>{
    const thumb=card.querySelector('[data-photo-open]');
    if(!thumb||String(thumb.dataset.photoOpen)!==photoId)return;
    const viewCount=card.querySelector('.view-metric .metric-count');
    if(viewCount)viewCount.textContent=String(Number(photo.views)||0);
    const viewMetric=card.querySelector('.view-metric');
    if(viewMetric)viewMetric.setAttribute('aria-label',(Number(photo.views)||0)+' views');
  });
}

function subscribeToPublicPhotos(){
  if(!CLOUD_ENABLED||!sbClient||publicPhotosRealtimeChannel)return;
  publicPhotosRealtimeChannel=sbClient.channel('public-pusoai-gallery-live')
    .on('postgres_changes',{event:'*',schema:'public',table:PHOTOS_TABLE},payload=>{
      const eventType=String(payload?.eventType||payload?.event||'').toUpperCase();
      if(eventType==='DELETE'){
        const deletedId=String(payload?.old?.id||'');
        if(!deletedId)return;
        photos=photos.filter(photo=>String(photo.id)!==deletedId);
        if(currentList.some(photo=>String(photo.id)===deletedId)){
          currentList=currentList.filter(photo=>String(photo.id)!==deletedId);
          if(!currentList.length)closePhoto();
          else currentIndex=Math.min(currentIndex,currentList.length-1);
        }
      }else{
        const row=payload?.new;
        if(!row||row.id==null)return;
        const updated=remoteToLocalPhoto(row);
        if(typeof updated.src==='string'&&updated.src.trim()){
          const existingIndex=photos.findIndex(photo=>String(photo.id)===String(updated.id));
          if(existingIndex>=0){
            const existing=photos[existingIndex];
            /* Likes, views and downloads are frequent counter-only updates.
               Keep the existing card DOM in place instead of rebuilding the gallery. */
            if(isPhotoInteractionOnlyUpdate(existing,updated)){
              existing.likes=updated.likes;
              existing.views=updated.views;
              existing.downloads=updated.downloads;
              data.photos=photos;
              try{save()}catch(error){console.warn('Photo interaction cache update failed:',error)}
              updatePhotoMetricsUI(existing);
              try{updateStats()}catch(error){console.warn('Photo interaction stats refresh failed:',error)}
              return;
            }
            photos[existingIndex]=updated;
          }else{
            photos.push(updated);
            addPusoaiNotification('photo','New photo in the gallery','“'+(updated.name||'A new photo')+'” is now available in PusoAI.');
          }
          photos.sort((a,b)=>(Number(b.created)||0)-(Number(a.created)||0));
        }else{
          photos=photos.filter(photo=>String(photo.id)!==String(updated.id));
        }
        const openedId=currentList[currentIndex]?.id;
        currentList=photos.slice();
        if(openedId){const nextIndex=currentList.findIndex(photo=>String(photo.id)===String(openedId));if(nextIndex>=0)currentIndex=nextIndex;}
      }
      data.photos=photos;
      try{save()}catch(error){console.warn('Gallery realtime cache update failed:',error)}
      const activeChip=document.querySelector('#filterChips .chip.active');
      let activeCategory=activeChip?.dataset.cat||'All';
      let activeMode=activeChip?.dataset.mode||'latest';
      const activeSearch=document.getElementById('searchInput')?.value||'';
      renderCategories();
      let nextActive=Array.from(document.querySelectorAll('#filterChips .chip')).find(chip=>
        activeCategory!=='All'?chip.dataset.cat===activeCategory:chip.dataset.mode===activeMode
      );
      if(!nextActive&&activeCategory!=='All'){
        activeCategory='All';activeMode='latest';
        nextActive=document.querySelector('#filterChips .chip[data-mode="latest"]');
      }
      if(nextActive)nextActive.classList.add('active');
      renderGallery(activeCategory,activeSearch,activeMode);
      updateHeroFeatured();
      updateStats();
      if(isAdmin())renderAdminPhotos();
    })
    .subscribe(status=>{
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
        console.warn('Public gallery realtime is unavailable:',status);
      }
    });
}

function subscribeToSharedSettings(){
  if(!CLOUD_ENABLED||!sbClient||sharedSettingsRealtimeChannel)return;
  sharedSettingsRealtimeChannel=sbClient.channel('public-site-settings-live')
    .on('postgres_changes',{
      event:'*',schema:'public',table:SITE_SETTINGS_TABLE,filter:'id=eq.global'
    },payload=>{
      const incoming=payload?.new?.settings;
      if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))return;
      data.settings=normalizeSiteSettings(incoming);
      categories=data.settings.categories.slice();
      data.categories=categories.slice();
      save();
      applySiteSettings();
      renderCategories();
      if(isAdmin()){
        fillCatSelect();
        renderAdminCats();
      }
      setSharedSettingsStatus('Shared settings updated. This page is showing the latest website settings.');
    })
    .subscribe(status=>{
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
        console.warn('Live shared-settings updates are unavailable:',status);
        setSharedSettingsStatus('Shared settings are loaded. Live updates are unavailable; visitors may need to refresh.',true);
      }
    });
}
function loadVisitor(){
  try{
    const v=JSON.parse(storageGet(VIS))||{};
    return {likes:Array.isArray(v.likes)?v.likes:[],downloads:Number(v.downloads)||0,userId:v.userId||uid(),userName:v.userName||'Anonymous'};
  }catch(_error){return{likes:[],downloads:0,userId:uid(),userName:'Anonymous'}}
}
function saveVisitor(){return storageSet(VIS,JSON.stringify(visitor))}
function uid(){return 'p_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8)}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))}
function toast(s){const t=document.getElementById('toast');t.textContent=s;t.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>t.style.display='none',2300)}
function formatDate(n){return new Date(n).toLocaleDateString()}
function seed(){if(photos.length)return;photos=[{id:uid(),name:'PusoAI Featured',category:'Nature',caption:'A featured moment to start the gallery.',tags:'#nature #featured',src:fallbackImg,created:Date.now(),views:0,likes:0,downloads:0,featured:true,download:true,like:true,overlay:'',overlayColor:'#fff',mediaType:'image'}];save()}
if(!CLOUD_ENABLED)seed();

function remoteToLocalPhoto(r){
  return {
    id:r.id,
    name:r.name||'Untitled Media',
    category:r.category||'Other',
    caption:r.caption||'',
    editorialDescription:r.editorial_description||'',
    tags:r.tags||'',
    src:r.src||'',
    storagePath:r.storage_path||'',
    created:Number(r.created||Date.now()),
    views:Number(r.views||0),
    likes:Number(r.likes||0),
    downloads:Number(r.downloads||0),
    featured:!!r.featured,
    download:r.download!==false,
    like:r.like!==false,
    overlay:r.overlay||'',
    overlayColor:r.overlay_color||'#ffffff',
    mediaType:r.media_type||'image',
    comments:Array.isArray(r.comments)?r.comments:[]
  };
}
function localToRemotePhoto(p){
  return {
    id:p.id,
    name:p.name||'Untitled Media',
    category:p.category||'Other',
    caption:p.caption||'',
    editorial_description:p.editorialDescription||p.editorial_description||'',
    tags:p.tags||'',
    src:p.src||'',
    storage_path:p.storagePath||p.storage_path||null,
    created:Number(p.created||Date.now()),
    views:Number(p.views||0),
    likes:Number(p.likes||0),
    downloads:Number(p.downloads||0),
    featured:!!p.featured,
    download:p.download!==false,
    like:p.like!==false,
    overlay:p.overlay||'',
    overlay_color:p.overlayColor||'#ffffff',
    media_type:p.mediaType||'image',
    comments:Array.isArray(p.comments)?p.comments.filter(c=>!c.shared):[]
  };
}
async function fetchAllSupabaseRows(queryFactory,pageSize=500){
  if(typeof queryFactory!=='function')throw new TypeError('A Supabase query factory is required.');
  const rows=[];
  const seen=new Set();
  for(let offset=0;;offset+=pageSize){
    const {data,error}=await queryFactory().range(offset,offset+pageSize-1);
    if(error)throw error;
    const page=Array.isArray(data)?data:[];
    for(const row of page){
      const key=row&&row.id!=null?String(row.id):null;
      if(key!==null){if(seen.has(key))continue;seen.add(key);}
      rows.push(row);
    }
    if(page.length<pageSize)break;
  }
  return rows;
}
async function mapWithConcurrency(items,limit,mapper){
  const source=Array.isArray(items)?items:[];
  const output=new Array(source.length);
  let cursor=0;
  const workerCount=Math.min(Math.max(1,Number(limit)||1),source.length);
  await Promise.all(Array.from({length:workerCount},async()=>{
    while(cursor<source.length){
      const index=cursor++;
      output[index]=await mapper(source[index],index);
    }
  }));
  return output;
}
async function loadRemotePhotos(){
  if(!CLOUD_ENABLED)return true;
  if(!sbClient){
    remotePhotoLoadError='Supabase library did not load. Check your internet connection and refresh the page.';
    photos=[];
    return false;
  }
  try{
    // Supabase REST returns at most the configured row limit (often 1,000).
    // Page through the complete public gallery with a stable secondary sort.
    const rows=await fetchAllSupabaseRows(
      ()=>sbClient.from(PHOTOS_TABLE).select('*').order('created',{ascending:false}).order('id',{ascending:true}),
      500
    );
    photos=rows.map(remoteToLocalPhoto).filter(p=>typeof p.src==='string' && p.src.trim());
    data.photos=photos;
    remotePhotoLoadError='';
    try{save()}catch(storageError){console.warn('Local cache could not be saved:',storageError)}
    return true;
  }catch(error){
    console.error('Supabase photo load error:',error);
    remotePhotoLoadError=error?.message||'Could not connect to the cloud database.';
    // Preserve the cached gallery during a temporary cloud/network failure.
    data.photos=photos;
    return false;
  }
}
async function syncRemotePhoto(p){
  if(!CLOUD_ENABLED||!p)return;
  if(!sbClient)throw new Error('Supabase client is unavailable. Refresh the page and try again.');
  const payload=localToRemotePhoto(p);
  const {error}=await sbClient.from(PHOTOS_TABLE).upsert(payload,{onConflict:'id'});
  if(error)throw error;
}
function uploadErrorMessage(error,area='photo upload'){
  const raw=String(error?.message||error||'Unknown error');
  if(/bucket not found/i.test(raw))return `The Supabase Storage bucket needed for ${area} was not found. Check the configured bucket name and create or restore that bucket in Supabase Storage.`;
  if(/row.level security|permission denied|not authorized|unauthorized|403|policy/i.test(raw))return `Supabase denied this ${area}. Verify the owner session and the relevant Storage upload policies. (${raw})`;
  if(/relation .* does not exist|could not find the table|schema cache/i.test(raw))return `A required Supabase table is missing. Check the applied database migrations and refresh the Supabase schema cache. (${raw})`;
  if(/payload too large|size.*exceed|maximum file size|413/i.test(raw))return 'File exceeds the Supabase Storage size limit. Use an image under 10 MB or video under 20 MB.';
  if(/failed to fetch|networkerror|load failed/i.test(raw))return 'Network connection failed. Check internet, Supabase project status and browser extensions.';
  return raw;
}
function fileExtension(file){
  const map={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'};
  const mime=String(file?.type||'').toLowerCase().split(';')[0].trim();
  if(map[mime])return map[mime];
  const match=String(file?.name||'').match(/\.([a-z0-9]{1,8})$/i);
  const ext=match?.[1]?.toLowerCase();
  return ext&&['jpg','jpeg','png','webp','gif','avif','mp4','webm','mov'].includes(ext)?ext:'bin';
}
async function createGalleryThumbnail(file){
  if(!file||!String(file.type||'').startsWith('image/'))return null;
  // Preserve animated GIF/WebP files rather than flattening their animation.
  if(file.type==='image/gif'||file.type==='image/webp')return null;
  let source=null,objectUrl='';
  try{
    if(typeof createImageBitmap==='function')source=await createImageBitmap(file);
    else{
      const image=new Image();
      objectUrl=URL.createObjectURL(file);
      await new Promise((resolve,reject)=>{
        image.onload=resolve;
        image.onerror=()=>reject(new Error('The browser could not decode this image.'));
        image.src=objectUrl;
      });
      source=image;
    }
    const width=Number(source.width||source.naturalWidth||0);
    const height=Number(source.height||source.naturalHeight||0);
    if(!width||!height)return null;
    const scale=Math.min(1,480/Math.max(width,height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    const context=canvas.getContext('2d',{alpha:true});
    if(!context)return null;
    context.drawImage(source,0,0,canvas.width,canvas.height);
    const thumbnail=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.72));
    if(!thumbnail||thumbnail.type!=='image/webp'||thumbnail.size>=file.size*0.92)return null;
    return thumbnail;
  }catch(error){
    console.warn('PusoAI thumbnail conversion skipped; original file will be used:',error);
    return null;
  }finally{
    if(source&&typeof source.close==='function')source.close();
    if(objectUrl)URL.revokeObjectURL(objectUrl);
  }
}
async function uploadGalleryThumbnailToCloud(blob,id){
  const safeId=String(id||'photo').replace(/[^a-z0-9_-]/gi,'_').slice(0,90);
  const path='media/thumbs/'+safeId+'-'+Date.now().toString(36)+'.webp';
  const {error}=await sbClient.storage.from(STORAGE_BUCKET).upload(path,blob,{
    cacheControl:'31536000',contentType:'image/webp',upsert:false
  });
  if(error)throw new Error(uploadErrorMessage(error,'gallery thumbnail'));
  const pub=sbClient.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return {path,publicUrl:pub.data.publicUrl};
}
async function uploadToCloud(file,id){
  const thumbnailBlob=await createGalleryThumbnail(file);
  const path='media/'+id+'-'+Date.now().toString(36)+'.'+fileExtension(file);
  const {error}=await sbClient.storage.from(STORAGE_BUCKET).upload(path,file,{
    cacheControl:'31536000',
    contentType:file.type||'application/octet-stream',
    upsert:false
  });
  if(error)throw new Error(uploadErrorMessage(error,'owner gallery'));
  const pub=sbClient.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  let thumbnailPath='',thumbnailUrl='';
  if(thumbnailBlob){
    try{
      const thumbnail=await uploadGalleryThumbnailToCloud(thumbnailBlob,id);
      thumbnailPath=thumbnail.path;
      thumbnailUrl=thumbnail.publicUrl;
    }catch(error){
      // Do not block publishing when thumbnail upload is unavailable.
      console.warn('PusoAI thumbnail upload failed; keeping original as gallery image:',error);
    }
  }
  return {path,publicUrl:pub.data.publicUrl,thumbnailPath,thumbnailUrl,galleryUrl:thumbnailUrl||pub.data.publicUrl};
}
function isGalleryThumbnailUrl(url){
  return typeof url==='string'&&url.includes('/storage/v1/object/public/'+STORAGE_BUCKET+'/media/thumbs/');
}
function storagePathFromPublicUrl(url){
  if(typeof url!=='string'||!url)return '';
  const marker='/storage/v1/object/public/'+STORAGE_BUCKET+'/';
  try{
    const pathname=new URL(url,location.origin).pathname;
    const index=pathname.indexOf(marker);
    return index<0?'':decodeURIComponent(pathname.slice(index+marker.length));
  }catch(_error){return '';}
}
function originalMediaUrl(photo){
  if(!photo||!photo.src)return '';
  const path=photo.storagePath||photo.storage_path||'';
  if(isGalleryThumbnailUrl(photo.src)&&path&&sbClient){
    try{return sbClient.storage.from(STORAGE_BUCKET).getPublicUrl(path).data.publicUrl||photo.src;}
    catch(_error){return photo.src;}
  }
  return photo.src;
}
async function deleteCloudFile(path){
  if(!CLOUD_ENABLED||!path)return true;
  try{
    const {error}=await sbClient.storage.from(STORAGE_BUCKET).remove([path]);
    if(error)throw error;
    return true;
  }catch(error){
    console.warn('Cloud file delete warning:',error);
    return false;
  }
}
async function deleteCloudPhotoFiles(originalPath,galleryUrl){
  const paths=Array.from(new Set([originalPath,storagePathFromPublicUrl(galleryUrl)].filter(Boolean)));
  if(!paths.length)return true;
  try{
    const {error}=await sbClient.storage.from(STORAGE_BUCKET).remove(paths);
    if(error)throw error;
    return true;
  }catch(error){
    console.warn('Cloud photo file cleanup warning:',error);
    return false;
  }
}
async function optimizeExistingGalleryImages(){
  if(!requireAdmin())return toast('Admin sign-in is required to optimize gallery images. Please log in again.');
  if(!CLOUD_ENABLED||!sbClient)return toast('Cloud Storage is unavailable. Refresh and try again.');
  const candidates=photos.filter(photo=>
    photo&&photo.mediaType!=='video'&&(photo.storagePath||photo.storage_path)&&photo.src
  );
  const status=document.getElementById('galleryOptimizationStatus');
  if(!candidates.length){
    if(status)status.textContent='No eligible original gallery photos need optimization. Videos, animated files and non-Storage images are left unchanged.';
    return toast('No existing photos need optimization.');
  }
  if(!confirm('Create smaller WebP gallery thumbnails for '+candidates.length+' existing photos? Original Storage files will remain untouched. Fullscreen and downloads will continue using the original files.'))return;
  const button=document.getElementById('optimizeGalleryImages');
  let optimized=0,skipped=0,failed=0,stopReason='';
  if(button){button.disabled=true;button.textContent='Optimizing…';}
  try{
    for(let index=0;index<candidates.length;index++){
      if(!requireAdmin()){
        stopReason='The 10-minute owner session expired. Please log in again before continuing.';
        break;
      }
      const photo=candidates[index];
      const path=photo.storagePath||photo.storage_path;
      let uploadedThumbnail=null;
      try{
        const originalUrl=sbClient.storage.from(STORAGE_BUCKET).getPublicUrl(path).data.publicUrl;
        const response=await fetch(originalUrl,{mode:'cors'});
        if(!response.ok)throw new Error('Original image request failed with HTTP '+response.status);
        const blob=await response.blob();
        const base=String(path).split('/').pop()||('photo-'+photo.id+'.jpg');
        const file=new File([blob],base,{type:blob.type||'image/jpeg'});
        const thumbnailBlob=await createGalleryThumbnail(file);
        if(!thumbnailBlob){skipped++;continue;}
        uploadedThumbnail=await uploadGalleryThumbnailToCloud(thumbnailBlob,photo.id);
        const previousThumbnailPath=isGalleryThumbnailUrl(photo.src)?storagePathFromPublicUrl(photo.src):'';
        const {error}=await sbClient.from(PHOTOS_TABLE).update({src:uploadedThumbnail.publicUrl}).eq('id',photo.id);
        if(error)throw error;
        photo.src=uploadedThumbnail.publicUrl;
        optimized++;
        // Remove only the superseded thumbnail after the database points to the new one.
        if(previousThumbnailPath&&previousThumbnailPath!==uploadedThumbnail.path){
          try{await deleteCloudFile(previousThumbnailPath);}catch(cleanupError){console.warn('Old thumbnail cleanup deferred:',cleanupError);}
        }
      }catch(error){
        if(uploadedThumbnail?.path)await deleteCloudFile(uploadedThumbnail.path);
        failed++;
        console.warn('Existing gallery image optimization failed for '+photo.id+':',error);
        const message=String(error?.message||error||'');
        if(!requireAdmin()){
          stopReason='The owner session expired during the batch. Sign in again; unprocessed photos were left unchanged.';
          break;
        }
        if(/row.level security|supabase denied|permission denied|not authorized|unauthorized|\b403\b|jwt.*expired/i.test(message)){
          stopReason='Supabase denied a thumbnail upload. The batch was stopped to avoid repeated failures. Check the owner session and Storage permissions before retrying.';
          break;
        }
      }finally{
        if(status)status.textContent='Processing '+(index+1)+' of '+candidates.length+' · Optimized '+optimized+' · Skipped '+skipped+' · Failed '+failed;
      }
    }
    try{save()}catch(error){console.warn('Optimized gallery cache could not be saved:',error);}
    renderGallery();renderAdminPhotos();updateHeroFeatured();
    const notAttempted=Math.max(0,candidates.length-optimized-skipped-failed);
    const summary=stopReason
      ?'Stopped safely: '+optimized+' optimized, '+skipped+' skipped, '+failed+' failed, '+notAttempted+' not attempted. '+stopReason+' Original media files were preserved.'
      :'Finished: '+optimized+' optimized, '+skipped+' safely skipped, '+failed+' failed. Original files were preserved.';
    if(status)status.textContent=summary;
    toast(summary);
  }finally{
    if(button){button.disabled=false;button.textContent='Optimize Existing Gallery Images';}
  }
}
async function migrateLocalPhotos(){
  if(!CLOUD_ENABLED||!isAdmin()||!sbClient)return toast('Sign in as the website owner before migrating local photos.');
  const local=Array.isArray(localPhotoBackup)?localPhotoBackup.slice():[];
  if(!local.length)return toast('No local photos remain to migrate.');
  if(!confirm('Upload the photos currently saved in this browser to the public cloud gallery?'))return;
  const remaining=[];
  let ok=0,fail=0,skipped=0;
  const button=document.getElementById('migrateLocalPhotos');
  if(button){button.disabled=true;button.textContent='Migrating…';}
  try{
    for(const old of local){
      let uploadedPath='',uploadedGalleryUrl='';
      try{
        if(!old||!old.id||!old.src||old.src===fallbackImg){skipped++;continue;}
        const photo=remoteToLocalPhoto(localToRemotePhoto(old));
        if(typeof photo.src==='string'&&photo.src.startsWith('data:')){
          const response=await fetch(photo.src);
          if(!response.ok)throw new Error('Could not read a locally saved image.');
          const blob=await response.blob();
          const file=new File([blob],(photo.name||('media-'+photo.id))+'.'+fileExtension(blob),{type:blob.type||'application/octet-stream'});
          const uploaded=await uploadToCloud(file,photo.id);
          uploadedPath=uploaded.path;
          uploadedGalleryUrl=uploaded.galleryUrl;
          photo.src=uploaded.galleryUrl;
          photo.storagePath=uploaded.path;
        }
        await syncRemotePhoto(photo);
        ok++;
      }catch(error){
        if(uploadedPath)await deleteCloudPhotoFiles(uploadedPath,uploadedGalleryUrl);
        console.error('Local photo migration failed:',old?.id,error);
        fail++;
        remaining.push(old);
      }
    }
    persistLocalMigrationBackup(remaining);
    const loaded=await loadRemotePhotos();
    renderGallery();renderCategories();renderAdminPhotos();updateStats();updateHeroFeatured();
    if(!loaded)toast('Migration saved, but the cloud gallery could not be refreshed: '+remotePhotoLoadError);
    else toast(`Migration finished: ${ok} saved, ${fail} failed, ${skipped} skipped. ${remaining.length?'Failed items are safely kept for retry.':'Local migration backup is clear.'}`);
  }catch(error){
    console.error('Local photo migration failed:',error);
    toast('Migration stopped: '+(error?.message||'check Supabase connection and Storage permissions.'));
  }finally{
    if(button){button.disabled=false;button.textContent='Migrate Browser Photos to Cloud';}
  }
}

function renderCategories(){const ch=document.getElementById('filterChips');ch.innerHTML='<button class="chip active" data-mode="latest">Latest</button><button class="chip" data-mode="popular">Popular</button><button class="chip" data-mode="featured">Featured</button><button class="chip" data-mode="trending">Trending</button><button class="chip" data-mode="all">All</button>'+categories.map(c=>`<button class="chip" data-cat="${esc(c)}" data-mode="category">${esc(c)}</button>`).join('');ch.querySelectorAll('.chip').forEach(b=>b.onclick=()=>{ch.querySelectorAll('.chip').forEach(x=>x.classList.remove('active'));b.classList.add('active');renderGallery(b.dataset.cat||'All',document.getElementById('searchInput').value,b.dataset.mode||'all')});document.getElementById('categoryGrid').innerHTML=categories.map(c=>`<div class="category-card" data-cat="${esc(c)}"><strong>${esc(c)}</strong><span>${photos.filter(p=>p.category===c).length} photos</span></div>`).join('');document.querySelectorAll('.category-card').forEach(x=>{x.setAttribute('role','button');x.setAttribute('tabindex','0');const chooseCategory=()=>{document.querySelectorAll('.category-card').forEach(c=>{c.classList.remove('is-selected');c.setAttribute('aria-pressed','false')});x.classList.add('is-selected');x.setAttribute('aria-pressed','true');document.getElementById('searchInput').value='';const matching=Array.from(document.querySelectorAll('#filterChips .chip')).find(chip=>chip.dataset.cat===x.dataset.cat);if(matching)matching.click();else renderGallery(x.dataset.cat,'','category');location.hash='explore'};x.onclick=chooseCategory;x.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseCategory()}}})}
function photoSeoSlug(value){return String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48)||'pusoai-photo';}
function photoSeoId(value){return String(value??'').toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/-+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'item';}
function photoPublicUrl(photo){return 'https://pusoai.online/photos/'+photoSeoSlug(photo?.name)+'-'+photoSeoId(photo?.id)+'/';}
function photoAltText(photo){const name=String(photo?.name||'PusoAI photo').replace(/\s+/g,' ').trim();const category=String(photo?.category||'Photography').replace(/\s+/g,' ').trim();const context=String(photo?.editorialDescription||photo?.editorial_description||'').replace(/\s+/g,' ').trim();return (' '+name+' — '+category+'. '+(context||'Explore this '+category.toLowerCase()+' image on PusoAI.')).trim().slice(0,240);}
function score(p){return (p.likes*4)+(p.views*1)+(p.downloads*2)}
function matches(p,q){if(!q)return true;q=q.toLowerCase().trim();return [p.name,p.category,p.caption,p.editorialDescription,p.tags].join(' ').toLowerCase().includes(q)}
function renderGallery(cat='All',q='',mode='latest'){
  let arr=photos.filter(p=>(cat==='All'||p.category===cat)&&matches(p,q));
  if(mode==='featured')arr=arr.filter(p=>p.featured);
  if(mode==='popular')arr.sort((a,b)=>((b.likes||0)*4+(b.views||0))-((a.likes||0)*4+(a.views||0)));
  else if(mode==='trending')arr.sort((a,b)=>score(b)-score(a));
  else arr.sort((a,b)=>(b.created||0)-(a.created||0));
  currentList=arr.slice();
  document.getElementById('photoGrid').innerHTML=arr.length?arr.map((p,i)=>{
    const mediaSrc=typeof p.src==='string'?p.src.trim():'';
    const isSkylinePanorama=p.id==='p_skyline_clouds_20261215';
    const media=p.mediaType==='video'
      ? `<video class="gallery-media" data-src="${esc(mediaSrc)}" muted playsinline preload="metadata"></video><span class="badge" style="left:auto;right:10px">VIDEO</span>`
      : `<img class="gallery-media${isSkylinePanorama?' gallery-media-panoramic':''}" data-src="${esc(mediaSrc)}" loading="${i<4?'eager':'lazy'}" decoding="async" fetchpriority="${i<2?'high':'low'}" alt="${esc(photoAltText(p))}">`;
    return `<article class="photo-card${isSkylinePanorama?' photo-card-panoramic':''}" style="--card-delay:${Math.min(i,12)*45}ms"><div class="thumb${isSkylinePanorama?' thumb-panoramic':''}" data-photo-open="${esc(p.id)}" role="button" tabindex="0" aria-label="Open full-size photo: ${esc(p.name)}">${media}<span class="badge">${esc(p.category)}</span>${p.featured?'<span class="badge" style="left:auto;right:10px">Featured</span>':''}${p.overlay?`<span style="position:absolute;left:50%;bottom:12px;transform:translateX(-50%);color:${esc(p.overlayColor||'#fff')};font-weight:800;background:#0008;padding:6px 12px;border-radius:999px;white-space:nowrap;max-width:90%;overflow:hidden;text-overflow:ellipsis">${esc(p.overlay)}</span>`:''}</div><div class="photo-metrics" role="group" aria-label="Photo views"><span class="glass-metric view-metric" role="img" aria-label="${Number(p.views)||0} views"><span class="metric-icon" aria-hidden="true">👁</span><span class="metric-count">${Number(p.views)||0}</span></span></div><div class="card-actions" role="group" aria-label="Photo actions"><button type="button" data-act="share" data-id="${esc(p.id)}" aria-label="Share photo" title="Share">↗</button><button type="button" data-act="comment" data-id="${esc(p.id)}" aria-label="Open photo comments" title="Comments">💬</button></div><div class="photo-caption"><a href="${esc(photoPublicUrl(p))}" title="Open ${esc(p.name)} on PusoAI">${esc(p.name)}</a><span>${esc(p.category)}</span>${p.editorialDescription?`<small>${esc(String(p.editorialDescription).slice(0,112).replace(/\s+\S*$/,""))}…</small>`:""}</div></article>`
  }).join(''):(CLOUD_ENABLED&&remotePhotoLoadError&&!photos.length
    ? `<div class="empty cloud-load-error" style="grid-column:1/-1"><b>Photos could not load from cloud.</b><p style="margin:8px 0">${esc(remotePhotoLoadError)}</p><button class="primary" id="retryCloudPhotos">Retry loading photos</button></div>`
    : `<div class="empty" style="grid-column:1/-1">${photos.length===0?'No photos have been published yet. Admin can upload the first photo.':'No photos match this search or category. Try another name, category or hashtag.'}</div>`);
  // Reveal each photo only after it loads; show a readable placeholder when a URL is broken.
  document.querySelectorAll('#photoGrid .gallery-media').forEach(media=>{
    const thumb=media.closest('.thumb');
    const ready=()=>{
      media.classList.add('is-loaded');
      thumb?.classList.add('media-ready');
    };
    const failed=()=>{
      ready();
      media.classList.add('media-failed');
      thumb?.classList.add('media-error');
      if(thumb&&!thumb.querySelector('.media-error-label')){
        const label=document.createElement('div');
        label.className='media-error-label';
        label.textContent=media.tagName==='VIDEO'?'Video could not load':'Photo could not load';
        thumb.appendChild(label);
      }
    };
    const source=media.getAttribute('data-src')||'';
    if(!source){failed();return;}
    if(media.tagName==='VIDEO'){
      media.addEventListener('loadedmetadata',ready,{once:true});
      media.addEventListener('loadeddata',ready,{once:true});
      media.addEventListener('error',failed,{once:true});
      media.src=source;
      if(media.readyState>=1)ready();
    }else{
      media.addEventListener('load',ready,{once:true});
      media.addEventListener('error',failed,{once:true});
      // Register listeners before starting the request. This handles fast or
      // cached media without leaving gallery cards stuck in the dark placeholder.
      media.src=source;
      if(media.complete){if(media.naturalWidth>0)ready();else failed();}
    }
  });
  const retryBtn=document.getElementById('retryCloudPhotos');
  if(retryBtn)retryBtn.onclick=async()=>{
    retryBtn.disabled=true;retryBtn.textContent='Retrying…';
    if(!sbClient){window.location.reload();return;}
    const success=await loadRemotePhotos();
    renderGallery(document.querySelector('.chip.active')?.dataset.cat||'All',document.getElementById('searchInput').value,document.querySelector('.chip.active')?.dataset.mode||'latest');
    renderCategories();updateStats();
    if(!success)toast('Cloud load failed: '+remotePhotoLoadError);
  };
  // Tap/click the actual photo thumbnail to open the full-size viewer.
  document.querySelectorAll('#photoGrid [data-photo-open]').forEach(thumb=>{
    const open=()=>openPhoto(thumb.dataset.photoOpen);
    thumb.onclick=open;
    thumb.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}};
    thumb.style.cursor='zoom-in';
  });
  /* Capture gallery action clicks before any card/form/navigation handler.
     Like buttons must never trigger a browser default action or card navigation. */
  const photoGrid=document.getElementById('photoGrid');
  if(photoGrid&&photoGrid.dataset.actionEventsBound!=='1'){
    photoGrid.dataset.actionEventsBound='1';
    photoGrid.addEventListener('click',event=>{
      const target=event.target instanceof Element?event.target:null;
      const button=target?.closest('button[data-act]');
      if(!button||!photoGrid.contains(button))return;
      const action=button.dataset.act;
      if(!['share','comment'].includes(action))return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const photo=photos.find(item=>String(item.id)===String(button.dataset.id));
      if(!photo)return;
      if(action==='share')void sharePhoto(photo);
      else openPhoto(photo.id);
    },true);
  }
}
async function sharePhoto(p){
  const url=photoPublicUrl(p);
  if(navigator.share){try{await navigator.share({title:p.name,text:p.caption||'PusoAI photo',url});return}catch(error){if(error?.name==='AbortError')return;console.warn('Native share failed; trying clipboard:',error)}}
  try{
    if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(url);
    else{const area=document.createElement('textarea');area.value=url;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();const ok=document.execCommand('copy');area.remove();if(!ok)throw new Error('Clipboard blocked')}
    toast('Photo link copied!');
  }catch(error){console.warn('Photo link copy failed:',error);toast('Could not copy link. Use the photo Share button or check browser permissions.')}
}
function openPhoto(id){currentList=currentList.length?currentList:photos.slice();let idx=currentList.findIndex(p=>p.id===id);if(idx<0){currentList=photos.slice();idx=currentList.findIndex(p=>p.id===id)}if(idx<0){toast('This photo is no longer available.');return}currentIndex=idx;showModal()}


function sharedCommentFromRow(row){
  return {
    id:String(row.id),
    photoId:String(row.photo_id||''),
    authorId:String(row.author_id||''),
    name:String(row.name||'Anonymous'),
    text:String(row.body||''),
    date:row.created_at?new Date(row.created_at).getTime():Date.now(),
    edited:row.edited_at?new Date(row.edited_at).getTime():null,
    adminReply:String(row.admin_reply||''),
    adminRepliedAt:row.admin_replied_at?new Date(row.admin_replied_at).getTime():null,
    adminRepliedBy:String(row.admin_replied_by||''),
    shared:true
  };
}
function mergePhotoComments(p,cloudRows){
  const local=(Array.isArray(p.comments)?p.comments:[]).filter(c=>!c.shared);
  const mapped=(cloudRows||[]).map(sharedCommentFromRow);
  const seen=new Set();
  p.comments=[...local,...mapped].filter(c=>{if(seen.has(c.id))return false;seen.add(c.id);return true;});
}
async function loadSharedCommentsForPhoto(p){
  if(!CLOUD_ENABLED||!sbClient||!p)return;
  try{
    const rows=await fetchAllSupabaseRows(
      ()=>sbClient.from(COMMENTS_TABLE)
        .select('id,photo_id,author_id,name,body,created_at,edited_at,admin_reply,admin_replied_at,admin_replied_by')
        .eq('photo_id',p.id).order('created_at',{ascending:true}).order('id',{ascending:true}),
      500
    );
    sharedCommentsLoadError='';
    mergePhotoComments(p,rows||[]);
  }catch(error){
    sharedCommentsLoadError=error?.message||'Could not load cloud comments.';
    console.warn('Photo comment load failed:',error);
  }
}
function renderComments(p){
  const list=p.comments||[];
  document.getElementById('commentsList').innerHTML=list.length?list.map(c=>{
    const own=c.authorId===visitor.userId;
    // Visitors may edit only their own legacy/local comments. Deletion is admin-only.
    const canEdit=isAdmin();
    const canDelete=isAdmin();
    const editButton=canEdit?`<button class="secondary comment-edit" data-comment="${esc(c.id)}" style="padding:5px 8px;font-size:11px">Edit</button>`:'';
    const deleteButton=canDelete?`<button class="danger comment-delete" data-comment="${esc(c.id)}" style="padding:5px 8px;font-size:11px">Delete</button>`:'';
    const controls=(editButton||deleteButton)?`<div style="display:flex;gap:6px;margin-top:7px">${editButton}${deleteButton}</div>`:'';
    const reply=c.shared&&c.adminReply?`<div class="admin-comment-reply" style="margin:9px 0 2px 12px;padding:10px 12px;border-left:3px solid #6c63ff;background:var(--panel);border-radius:0 9px 9px 0"><b style="font-size:12px">PusoAI Admin replied</b><div style="margin-top:4px;white-space:pre-wrap">${esc(c.adminReply)}</div><small style="display:block;color:var(--muted);margin-top:5px">${c.adminRepliedAt?new Date(c.adminRepliedAt).toLocaleString():''}</small></div>`:'';
    return `<div style="padding:9px 0;border-bottom:1px solid var(--line)"><b>${esc(c.name||'Anonymous')}</b><small style="color:var(--muted);margin-left:7px">${new Date(c.date||Date.now()).toLocaleString()}${c.edited?' · edited':''}</small><div style="margin-top:3px;white-space:pre-wrap">${esc(c.text)}</div>${reply}${controls}</div>`;
  }).join(''):'<div style="color:var(--muted);font-size:13px">No comments yet.</div>';
  document.querySelectorAll('.comment-edit').forEach(btn=>btn.onclick=()=>editComment(currentList[currentIndex]?.id,btn.dataset.comment));
  document.querySelectorAll('.comment-delete').forEach(btn=>btn.onclick=()=>deleteComment(currentList[currentIndex]?.id,btn.dataset.comment));
}
async function addComment(){
  const p=currentList[currentIndex],input=document.getElementById('commentInput');
  if(!p||!input)return;
  const text=input.value.trim();
  const name=(document.getElementById('commentName')?.value||visitor.userName||'Anonymous').trim().slice(0,40)||'Anonymous';
  if(!text)return toast('Write a comment first.');
  if(text.length>500)return toast('Comment must be 500 characters or fewer.');
  const button=document.getElementById('commentSend');
  button.disabled=true;const originalLabel=button.textContent;button.textContent='Sending…';
  try{
    let comment={id:uid(),photoId:p.id,authorId:visitor.userId,name,text,date:Date.now(),shared:false};
    if(CLOUD_ENABLED){
      if(!sbClient)throw new Error('Cloud service is unavailable. Refresh and try again.');
      const payload={id:comment.id,photo_id:p.id,author_id:visitor.userId,name,body:text};
      const {data:row,error}=await sbClient.from(COMMENTS_TABLE)
        .insert(payload).select('id,photo_id,author_id,name,body,created_at,edited_at,admin_reply,admin_replied_at,admin_replied_by').single();
      if(error)throw new Error(error.message||'Could not save comment to the cloud.');
      comment=sharedCommentFromRow(row);
      sharedComments=[comment,...sharedComments.filter(c=>c.id!==comment.id)];
    }else{
      (p.comments||(p.comments=[])).push(comment);
    }
    if(CLOUD_ENABLED){
      p.comments=(Array.isArray(p.comments)?p.comments.filter(c=>c.id!==comment.id):[]).concat(comment);
    }
    input.value='';visitor.userName=name;document.getElementById('commentName').value=name;
    saveVisitor();save();renderComments(p);renderAdminComments();
    addPusoaiNotification('comment','Comment posted','Your comment on “'+(p.name||'a photo')+'” was posted.');
    toast(CLOUD_ENABLED?'Comment sent to PusoAI Admin':'Comment posted');
  }catch(error){
    console.error('Comment submission failed:',error);
    toast('Comment not sent: '+(error.message||'check Supabase comment-table setup'));
  }finally{
    button.disabled=false;button.textContent=originalLabel;
  }
}
async function editComment(photoId,commentId){
  const p=photos.find(x=>x.id===photoId);if(!p)return;
  const c=(p.comments||[]).find(x=>x.id===commentId);if(!c)return;
  if(c.shared){return editSharedComment(commentId);}
  if(!isAdmin())return toast('Only the website admin can edit comments.');
  const text=prompt('Edit your comment:',c.text);
  if(text===null)return;
  const clean=text.trim();
  if(!clean)return toast('Comment cannot be empty.');
  if(clean.length>500)return toast('Comment must be 500 characters or fewer.');
  c.text=clean;c.edited=Date.now();
  save();renderComments(p);renderAdminComments();toast('Comment updated');
}
async function deleteComment(photoId,commentId){
  // Enforce admin-only deletion in the UI as well as in Supabase RLS policies.
  if(!isAdmin())return toast('Only the website admin can delete comments.');
  const p=photos.find(x=>x.id===photoId);if(!p)return;
  const c=(p.comments||[]).find(x=>x.id===commentId);if(!c)return;
  if(c.shared){return deleteSharedComment(commentId);}
  if(!confirm('Delete this comment?'))return;
  p.comments=(p.comments||[]).filter(x=>x.id!==commentId);
  save();renderComments(p);await renderAdminComments();toast('Comment deleted');
}
async function editSharedComment(commentId){
  if(!isAdmin()||!CLOUD_ENABLED||!sbClient)return toast('Only the signed-in owner can edit shared comments.');
  const c=sharedComments.find(x=>String(x.id)===String(commentId))||photos.flatMap(p=>p.comments||[]).find(x=>x.shared&&String(x.id)===String(commentId));
  if(!c)return toast('Comment not found. Refresh the photo or comments inbox.');
  const text=prompt('Edit visitor comment:',c.text);if(text===null)return;
  const clean=text.trim();if(!clean)return toast('Comment cannot be empty.');
  if(clean.length>500)return toast('Comment must be 500 characters or fewer.');
  try{
    const {data:updated,error}=await sbClient.from(COMMENTS_TABLE)
      .update({body:clean,edited_at:new Date().toISOString()}).eq('id',commentId).select('id').maybeSingle();
    if(error)throw error;
    if(!updated)throw new Error('No comment row was updated. Check the comment ID and owner permissions.');
    c.text=clean;c.edited=Date.now();
    if(!sharedComments.some(x=>String(x.id)===String(commentId)))sharedComments.push(c);
    photos.forEach(p=>{const local=(p.comments||[]).find(x=>String(x.id)===String(commentId));if(local){local.text=clean;local.edited=c.edited;}});
    save();const active=photos.find(p=>p.id===currentList[currentIndex]?.id);if(active)renderComments(active);
    await renderAdminComments();toast('Visitor comment updated');
  }catch(error){console.error('Shared comment edit failed:',error);toast('Comment update failed: '+(error?.message||'check Supabase connection and permissions.'));}
}
async function deleteSharedComment(commentId){
  if(!isAdmin()||!CLOUD_ENABLED||!sbClient)return toast('Only the signed-in owner can delete shared comments.');
  const exists=sharedComments.some(c=>String(c.id)===String(commentId))||photos.some(p=>(p.comments||[]).some(c=>c.shared&&String(c.id)===String(commentId)));
  if(!exists)return toast('Comment not found. Refresh the photo or comments inbox.');
  if(!confirm('Delete this visitor comment for everyone?'))return;
  try{
    const {data:deleted,error}=await sbClient.from(COMMENTS_TABLE)
      .delete().eq('id',commentId).select('id').maybeSingle();
    if(error)throw error;
    if(!deleted)throw new Error('No comment row was deleted. Check the comment ID and owner permissions.');
    sharedComments=sharedComments.filter(c=>String(c.id)!==String(commentId));
    photos.forEach(p=>{p.comments=(p.comments||[]).filter(c=>c.id!==commentId)});
    save();const active=photos.find(p=>p.id===currentList[currentIndex]?.id);if(active)renderComments(active);
    await renderAdminComments();toast('Visitor comment deleted');
  }catch(error){console.error('Shared comment delete failed:',error);toast('Comment delete failed: '+(error?.message||'check Supabase connection and permissions.'));}
}

function showModal(){
  const p=currentList[currentIndex];if(!p)return;
  p.views=(p.views||0)+1;data.traffic.views=(data.traffic.views||0)+1;
  if(CLOUD_ENABLED&&sbClient)void syncPhotoInteraction(p,'view').then(result=>{if(typeof result?.views==='number')p.views=result.views;}).catch(err=>console.warn('Shared photo-view counter unavailable:',err));
  trackPhotoView(p.id);save();
  const photoModal=document.getElementById('photoModal');
  if(photoModal.classList.contains('hidden')){
    photoModalReturnFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    photoModal.classList.remove('hidden');
    document.getElementById('closePhoto')?.focus({preventScroll:true});
  }
  const img=document.getElementById('modalImage'),vid=document.getElementById('modalVideo');
  img.classList.remove('photo-open-anim');
  void img.offsetWidth;
  img.classList.add('photo-open-anim');
  img.onerror=null;vid.onerror=null;
  if(p.mediaType==='video'){
    img.style.display='none';vid.style.display='block';
    if(p.src){vid.src=p.src;vid.currentTime=0;vid.onerror=()=>toast('Video could not load. Check that its public Storage URL is valid.');}
    else toast('This video has no saved media URL.');
  }else{
    vid.pause();vid.removeAttribute('src');vid.load();vid.style.display='none';
    img.style.display='block';img.alt=photoAltText(p);
    const fullSizeUrl=originalMediaUrl(p);
    if(fullSizeUrl){img.src=fullSizeUrl;img.onerror=()=>toast('Photo could not load. Check that its public Storage URL is valid.');}
    else toast('This photo has no saved media URL.');
  }
  document.getElementById('modalTitle').textContent=p.name;
  const editorialDescription=String(p.editorialDescription||'').trim();const editorialNode=document.getElementById('modalEditorialDescription');if(editorialNode)editorialNode.textContent=editorialDescription||'This gallery entry does not have an additional editorial note.';
  const modalCaptionText=String(p.caption||'').trim();document.getElementById('modalCaption').textContent=modalCaptionText||'No original caption or prompt is available for this photo.';const copyCaptionButton=document.getElementById('modalCopyCaption');if(copyCaptionButton)copyCaptionButton.disabled=!modalCaptionText;
  document.getElementById('modalTags').textContent=p.tags||'';
  renderComments(p);if(CLOUD_ENABLED&&sbClient)loadSharedCommentsForPhoto(p).then(()=>{if(!document.getElementById('photoModal').classList.contains('hidden')&&currentList[currentIndex]?.id===p.id)renderComments(p)});zoom=1;applyZoom();
  document.getElementById('modalDownload').disabled=!p.download;
  document.getElementById('modalDownload').textContent=p.download?'↓ Download':'Download disabled';
  const u=photoPublicUrl(p);
  document.getElementById('shareWhatsApp').href='https://wa.me/?text='+encodeURIComponent(p.name+' '+u);
  document.getElementById('shareFacebook').href='https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(u);
  document.getElementById('shareX').href='https://twitter.com/intent/tweet?text='+encodeURIComponent(p.name)+'&url='+encodeURIComponent(u);
  document.getElementById('shareTelegram').href='https://t.me/share/url?url='+encodeURIComponent(u)+'&text='+encodeURIComponent(p.name);
  updateStats();
}

async function togglePhotoFullscreen(){
  const view=document.querySelector('#photoModal .photo-view');
  const btn=document.getElementById('fullscreenPhoto');
  if(!view||!btn)return;
  const isNativeFull=()=>document.fullscreenElement===view||document.webkitFullscreenElement===view;
  if(isNativeFull()){
    try{
      if(document.exitFullscreen)await document.exitFullscreen();
      else if(document.webkitExitFullscreen)document.webkitExitFullscreen();
    }catch(error){console.warn('Exit full screen failed:',error)}
    return;
  }
  if(view.classList.contains('fullscreen-fallback')){
    view.classList.remove('fullscreen-fallback');
    syncFullscreenButton();
    return;
  }
  try{
    if(view.requestFullscreen)await view.requestFullscreen();
    else if(view.webkitRequestFullscreen)view.webkitRequestFullscreen();
    else throw new Error('Fullscreen API unavailable');
  }catch(error){
    // Fallback for browsers that do not permit native fullscreen.
    view.classList.add('fullscreen-fallback');
    syncFullscreenButton();
  }
}
function syncFullscreenButton(){
  const view=document.querySelector('#photoModal .photo-view');
  const btn=document.getElementById('fullscreenPhoto');
  if(!view||!btn)return;
  const full=document.fullscreenElement===view||document.webkitFullscreenElement===view||view.classList.contains('fullscreen-fallback');
  btn.textContent=full?'×':'⛶';
  btn.title=full?'Exit full screen':'View full screen';
  btn.setAttribute('aria-label',full?'Exit full screen':'View photo full screen');
}
function closePhoto(){
  const view=document.querySelector('#photoModal .photo-view');
  if(view?.classList.contains('fullscreen-fallback'))view.classList.remove('fullscreen-fallback');
  if(document.fullscreenElement===view){
    try{const result=document.exitFullscreen?.();result?.catch?.(()=>{});}catch(error){console.warn('Fullscreen cleanup failed:',error)}
  }else if(document.webkitFullscreenElement===view){
    try{document.webkitExitFullscreen?.();}catch(error){console.warn('Fullscreen cleanup failed:',error)}
  }
  syncFullscreenButton();
  const v=document.getElementById('modalVideo');v.pause();v.removeAttribute('src');v.load();document.getElementById('photoModal').classList.add('hidden');
  const returnFocus=photoModalReturnFocus;photoModalReturnFocus=null;
  if(returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
}
function applyZoom(){document.getElementById('modalImage').style.transform='scale('+zoom+')'}
async function reportCurrent(){
  const p=currentList[currentIndex];
  if(!p)return;
  const message=String(prompt('Why are you reporting this photo?','Copyright, spam or inappropriate content')||'').trim();
  if(!message)return;
  if(message.length<3||message.length>500)return toast('Please enter a report between 3 and 500 characters.');
  if(CLOUD_ENABLED){
    if(!sbClient)return toast('Reports cannot be sent because Supabase is unavailable. Please try again later.');
    try{
      const {error}=await sbClient.from(REPORTS_TABLE).insert({
        id:uid(),photo_id:String(p.id),reporter_id:String(visitor.userId||'anonymous').slice(0,100),reason:message
      });
      if(error)throw error;
      toast('Report sent to the site owner for review.');
      if(isAdmin())void renderReports();
    }catch(error){
      console.error('Photo report submission failed:',error);
      toast('Report was not sent: '+(error?.message||'check the Supabase photo_reports setup.'));
    }
    return;
  }
  (data.reports||(data.reports=[])).push({id:uid(),photoId:p.id,type:'Photo report',message,date:Date.now(),status:'open'});
  save();updateStats();void renderReports();toast('Report saved in this browser only.');
}
async function downloadPhoto(){
  const p=currentList[currentIndex];
  if(!p?.download)return toast('Download is disabled by admin.');
  if(!p.src)return toast('This media has no file URL.');
  const sourceUrl=originalMediaUrl(p);
  const ext=p.mediaType==='video'?(String(sourceUrl).match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i)?.[1]||'mp4'):(String(sourceUrl).match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i)?.[1]||'jpg');
  const filename=(p.name||'pusoai-media').replace(/[^a-z0-9_-]+/gi,'-')+'.'+ext;
  try{
    let href=sourceUrl, objectUrl='';
    if(!/^(data:|blob:)/i.test(sourceUrl)){
      const response=await fetch(sourceUrl,{mode:'cors'});
      if(!response.ok)throw new Error('HTTP '+response.status);
      objectUrl=URL.createObjectURL(await response.blob());href=objectUrl;
    }
    const a=document.createElement('a');a.href=href;a.download=filename;a.rel='noopener';document.body.appendChild(a);a.click();a.remove();
    if(objectUrl)setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
    p.downloads=(p.downloads||0)+1;visitor.downloads++;trackDownload(p.id);saveVisitor();save();
    if(CLOUD_ENABLED&&sbClient){try{const result=await syncPhotoInteraction(p,'download');if(typeof result?.downloads==='number')p.downloads=result.downloads;}
      catch(err){console.warn('Shared download counter unavailable:',err);showAnalyticsSetupHint();}}
    updateStats();toast('Download started');
  }catch(error){
    console.warn('Download failed:',error);
    const opened=window.open(sourceUrl,'_blank','noopener,noreferrer');
    toast(opened?'Opened media in a new tab; use the browser download option.':'Download blocked by browser. Open the media link directly.');
  }
}
function dayKey(){return new Date().toISOString().slice(0,10)}
function analyticsConsentGranted(){return window.PusoAICookieConsent?.canUseAnalytics?.()===true;}
function ensureAnalytics(){
  data.traffic=data.traffic||{views:0,days:{},pageViews:0,sessions:0,uniqueVisitors:0,downloadsByDay:{},likesByDay:{},photoViewsByDay:{}};
  Object.assign(data.traffic,{days:data.traffic.days||{},downloadsByDay:data.traffic.downloadsByDay||{},likesByDay:data.traffic.likesByDay||{},photoViewsByDay:data.traffic.photoViewsByDay||{}});
  data.users=data.users||[];
}
function trackVisit(){
  if(!analyticsConsentGranted())return;
  ensureAnalytics();
  const d=dayKey();
  data.traffic.pageViews=(data.traffic.pageViews||0)+1;
  recordVisitorEvent('page_view');
  // Count a browser session once; page refreshes within the same tab are not new sessions.
  if(!storageGet('pg_session_counted','session')){
    data.traffic.sessions=(data.traffic.sessions||0)+1;
    storageSet('pg_session_counted','1','session');
  }
  data.traffic.days[d]=(data.traffic.days[d]||0)+1;
  let vid=storageGet('pg_visitor_id')||'';
  if(!vid){vid=uid();storageSet('pg_visitor_id',vid);data.traffic.uniqueVisitors=(data.traffic.uniqueVisitors||0)+1;}
  const u=data.users.find(x=>x.id===vid);
  if(u){u.lastSeen=Date.now();u.visits=(u.visits||0)+1;}else data.users.push({id:vid,firstSeen:Date.now(),lastSeen:Date.now(),visits:1});
  save();
}
function trackPhotoView(photoId){
  if(!analyticsConsentGranted())return;
  recordVisitorEvent('photo_view',photoId);
  ensureAnalytics(); const d=dayKey();
  data.traffic.photoViewsByDay[d]=(data.traffic.photoViewsByDay[d]||0)+1; save();
}
function trackDownload(photoId){
  if(!analyticsConsentGranted())return;
  recordVisitorEvent('download',photoId);
  ensureAnalytics(); const d=dayKey();
  data.traffic.downloadsByDay[d]=(data.traffic.downloadsByDay[d]||0)+1; save();
}
function trackLike(photoId){
  if(!analyticsConsentGranted())return;
  recordVisitorEvent('like',photoId);
  ensureAnalytics(); const d=dayKey();
  data.traffic.likesByDay[d]=(data.traffic.likesByDay[d]||0)+1; save();
}
let analyticsData=null,analyticsMode='pending',analyticsError='',analyticsLastLoaded=0,analyticsDays=30,analyticsMetric='pageViews';
let analyticsRealtimeChannel=null,analyticsRefreshInterval=null,analyticsRefreshDebounceTimer=null,analyticsFetchInFlight=false,analyticsRefreshQueued=false,analyticsRealtimeState='inactive';
function analyticsUUID(){
  if(typeof crypto!=='undefined'&&crypto.randomUUID)return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.floor(Math.random()*16);return(c==='x'?r:(r&3|8)).toString(16)});
}
function analyticsIdentity(){
  let id=null,session=null;
  const validUuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  try{
    id=localStorage.getItem('pg_analytics_visitor_uuid');
    if(!validUuid(id)){id=analyticsUUID();localStorage.setItem('pg_analytics_visitor_uuid',id);}
    session=sessionStorage.getItem('pg_analytics_session_uuid');
    if(!validUuid(session)){session=analyticsUUID();sessionStorage.setItem('pg_analytics_session_uuid',session);}
  }catch(e){id=analyticsUUID();session=analyticsUUID();}
  return {visitor_id:id,session_id:session};
}
function recordVisitorEvent(type,photoId=null){
  if(!analyticsConsentGranted()||!CLOUD_ENABLED||!sbClient||isAdmin()||!['page_view','photo_view','download','like'].includes(type))return;
  // Anonymous inserts only; visitor events are never readable to public users (see SQL RLS).
  const identity=analyticsIdentity();
  void sbClient.from('visitor_events').insert({event_type:type,visitor_id:identity.visitor_id,session_id:identity.session_id,photo_id:photoId?String(photoId).slice(0,100):null})
    .then(({error})=>{if(error&&!recordVisitorEvent.warned){console.warn('Visitor analytics setup required:',error.message);recordVisitorEvent.warned=true}})
    .catch(error=>{if(!recordVisitorEvent.warned){console.warn('Visitor analytics unavailable:',error);recordVisitorEvent.warned=true}});
}
async function syncPhotoInteraction(photo,action){
  if(!analyticsConsentGranted()||!CLOUD_ENABLED||!sbClient)return null;
  const {data:counts,error}=await sbClient.rpc('pg_photo_interaction',{p_photo_id:String(photo.id),p_visitor_id:analyticsIdentity().visitor_id,p_action:action});
  if(error)throw error;
  return counts;
}
function showAnalyticsSetupHint(){if(isAdmin()&&analyticsMode!=='ready'){const el=document.getElementById('analyticsStatus');if(el)el.textContent='Shared analytics are unavailable. Check visitor_events access and the pg_analytics_dashboard function in Supabase.';}}
function fmtAnalytics(value){return Number(value||0).toLocaleString()}
function normalizeAnalyticsData(raw){
  const empty={pageViews:0,photoViews:0,downloads:0,likes:0,uniqueVisitors:0,sessions:0,today:0};
  const summary=Object.assign({},empty,raw?.summary||{});
  const daily=Array.isArray(raw?.daily)?raw.daily.map(x=>({day:String(x.day||''),pageViews:Number(x.pageViews)||0,photoViews:Number(x.photoViews)||0,downloads:Number(x.downloads)||0,likes:Number(x.likes)||0})):[];
  return {summary,daily,top:Array.isArray(raw?.top)?raw.top:[],recent:Array.isArray(raw?.recent)?raw.recent:[]};
}
async function fetchTrafficAnalytics(force=false){
  if(!isAdmin()||!sbClient)return;
  if(analyticsFetchInFlight){if(force)analyticsRefreshQueued=true;return;}
  if(!force&&analyticsMode==='ready'&&analyticsLastLoaded&&Date.now()-analyticsLastLoaded<30000){renderAnalyticsDashboard();return;}
  analyticsFetchInFlight=true;
  analyticsMode='loading';renderAnalyticsDashboard();
  try{
    const {data:result,error}=await sbClient.rpc('pg_analytics_dashboard',{p_days:analyticsDays});
    if(error)throw error;
    analyticsData=normalizeAnalyticsData(result);analyticsMode='ready';analyticsError='';analyticsLastLoaded=Date.now();
  }catch(error){analyticsMode='unavailable';analyticsError=error?.message||'Could not load traffic data';console.warn('Admin traffic analytics:',error);}
  finally{
    analyticsFetchInFlight=false;
    renderAnalyticsDashboard();
    if(analyticsRefreshQueued){
      analyticsRefreshQueued=false;
      if(isAnalyticsTrafficViewActive())scheduleAnalyticsTrafficRefresh();
    }
  }
}
function isAnalyticsTrafficViewActive(){
  const panel=document.getElementById('adminPanel');
  if(!panel?.classList.contains('open')||!isAdmin()||document.visibilityState==='hidden')return false;
  return ['tab-dashboard','tab-users'].some(id=>{
    const tab=document.getElementById(id);
    return tab&&!tab.classList.contains('hidden');
  });
}
function scheduleAnalyticsTrafficRefresh(){
  if(!isAdmin())return;
  if(analyticsRefreshDebounceTimer!==null)clearTimeout(analyticsRefreshDebounceTimer);
  analyticsRefreshDebounceTimer=setTimeout(()=>{
    analyticsRefreshDebounceTimer=null;
    if(isAnalyticsTrafficViewActive())void fetchTrafficAnalytics(true);
  },600);
}
function startAnalyticsTrafficLiveUpdates(){
  if(!isAdmin()||!sbClient)return;
  if(analyticsRefreshInterval===null){
    analyticsRefreshInterval=setInterval(()=>{
      if(isAnalyticsTrafficViewActive())void fetchTrafficAnalytics(true);
    },15000);
  }
  if(analyticsRealtimeChannel)return;
  analyticsRealtimeState='connecting';
  renderAnalyticsDashboard();
  analyticsRealtimeChannel=sbClient.channel('pusoai-visitor-analytics-live')
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'visitor_events'},payload=>{
      if(!isAdmin())return;
      console.debug('PusoAI traffic event received:',payload?.new?.event_type||'visitor event');
      scheduleAnalyticsTrafficRefresh();
    })
    .subscribe(status=>{
      if(status==='SUBSCRIBED'){
        analyticsRealtimeState='connected';
        renderAnalyticsDashboard();
        scheduleAnalyticsTrafficRefresh();
      }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){
        analyticsRealtimeState='fallback';
        console.warn('Traffic Realtime unavailable; 15-second refresh remains active:',status);
        renderAnalyticsDashboard();
      }
    });
}
function stopAnalyticsTrafficLiveUpdates(){
  if(analyticsRefreshInterval!==null){clearInterval(analyticsRefreshInterval);analyticsRefreshInterval=null;}
  if(analyticsRefreshDebounceTimer!==null){clearTimeout(analyticsRefreshDebounceTimer);analyticsRefreshDebounceTimer=null;}
  const channel=analyticsRealtimeChannel;
  analyticsRealtimeChannel=null;
  analyticsRealtimeState='inactive';
  if(channel&&sbClient){void sbClient.removeChannel(channel).catch(error=>console.warn('Could not close traffic Realtime channel:',error));}
}
function localAnalyticsFallback(){
  ensureAnalytics();const t=data.traffic||{};
  const dates=Array.from({length:analyticsDays},(_,i)=>{const dt=new Date();dt.setUTCDate(dt.getUTCDate()-analyticsDays+1+i);return dt.toISOString().slice(0,10)});
  const daily=dates.map(day=>({day,pageViews:t.days?.[day]||0,photoViews:t.photoViewsByDay?.[day]||0,downloads:t.downloadsByDay?.[day]||0,likes:t.likesByDay?.[day]||0}));
  return {summary:{uniqueVisitors:t.uniqueVisitors||0,pageViews:t.pageViews||0,photoViews:t.views||0,sessions:t.sessions||0,today:t.days?.[dayKey()]||0},daily,top:[],recent:[]};
}
function renderTrafficSvg(daily,metric){
  const values=daily.map(x=>Math.max(0,Number(x[metric])||0));
  if(!values.length)return '<div class="empty">No data to chart.</div>';
  const width=800,height=285,left=36,right=14,top=16,bottom=43,plotW=width-left-right,plotH=height-top-bottom,max=Math.max(1,...values);
  const xs=values.map((_,i)=>left+(values.length===1?plotW/2:i/(values.length-1)*plotW));
  const ys=values.map(v=>top+plotH-v/max*plotH);
  const line=xs.map((x,i)=>(i?'L':'M')+x.toFixed(1)+' '+ys[i].toFixed(1)).join(' ');
  const area=line+' L'+xs[xs.length-1].toFixed(1)+' '+(top+plotH)+' L'+xs[0].toFixed(1)+' '+(top+plotH)+' Z';
  const grid=[0,.25,.5,.75,1].map(f=>{const y=top+plotH*(1-f);return '<line x1="'+left+'" y1="'+y+'" x2="'+(width-right)+'" y2="'+y+'" stroke="#34425a" stroke-dasharray="3 7"/><text x="'+(left-8)+'" y="'+(y+4)+'" font-size="11" text-anchor="end" fill="#8598b7">'+Math.round(max*f)+'</text>'}).join('');
  const labels=[0,Math.floor((daily.length-1)/4),Math.floor((daily.length-1)/2),Math.floor((daily.length-1)*.75),daily.length-1].filter((v,i,a)=>a.indexOf(v)===i).map(i=>'<text x="'+xs[i].toFixed(1)+'" y="'+(height-13)+'" text-anchor="middle" fill="#95a7c7" font-size="11">'+esc(String(daily[i].day).slice(5))+'</text>').join('');
  const points=values.map((v,i)=>'<circle cx="'+xs[i].toFixed(1)+'" cy="'+ys[i].toFixed(1)+'" r="'+(i===values.length-1?'5':'3')+'" fill="#b7aaff" stroke="#111a2c" stroke-width="2"><title>'+esc(daily[i].day)+': '+v+'</title></circle>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" class="traffic-svg" viewBox="0 0 800 285" role="img" aria-label="Daily '+esc(metric)+' from '+esc(daily[0].day)+' to '+esc(daily[daily.length-1].day)+'"><defs><linearGradient id="pgChartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7568ff" stop-opacity=".38"/><stop offset="1" stop-color="#7568ff" stop-opacity=".015"/></linearGradient></defs>'+grid+'<path d="'+area+'" fill="url(#pgChartFill)"/><path d="'+line+'" fill="none" stroke="#9687ff" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>'+points+labels+'</svg>';
}
function renderAnalyticsDashboard(){
  const remote=analyticsMode==='ready'||(analyticsMode==='loading'&&!!analyticsData);
  const payload=remote?analyticsData:localAnalyticsFallback();const s=payload.summary;
  const realtimeLabel=analyticsRealtimeState==='connected'?' · Realtime connected':analyticsRealtimeState==='connecting'?' · Realtime connecting (15s backup)':' · 15s auto-refresh';
  const statusMsg=remote?(analyticsMode==='loading'?'Updating Supabase data':'Live Supabase data')+realtimeLabel:analyticsMode==='loading'?'Updating traffic…':'Local browser data only — shared analytics are unavailable';
  for(const id of ['analyticsStatus','usersTrafficStatus']){const el=document.getElementById(id);if(!el)continue;el.textContent=statusMsg;el.classList.remove('ready','error');if(remote)el.classList.add('ready');else if(analyticsMode==='unavailable')el.classList.add('error');el.title=analyticsError||(analyticsLastLoaded?'Last updated '+new Date(analyticsLastLoaded).toLocaleString():'Waiting for the first cloud refresh');}
  for(const [id,value] of Object.entries({dVisitors:s.uniqueVisitors,dPageViews:s.pageViews,dSessions:s.sessions,dToday:s.today,uVisitors:s.uniqueVisitors,uPageViews:s.pageViews,uPhotoViews:s.photoViews,uSessions:s.sessions})){
    const el=document.getElementById(id);if(el)el.textContent=fmtAnalytics(value);
  }
  const svg=renderTrafficSvg(payload.daily,analyticsMetric);
  document.getElementById('trafficChart').innerHTML=svg;
  document.getElementById('usersTrafficChart').innerHTML=svg;
  document.getElementById('trafficSummary').innerHTML='<span><i class="chart-dot"></i>'+esc(document.getElementById('analyticsMetric')?.selectedOptions[0]?.textContent||'Page views')+'</span><span>'+analyticsDays+' days · '+(remote?'shared UTC traffic · live refresh':'local preview')+'</span>';
  document.getElementById('dashboardTrafficDetails').textContent=remote?'Updated '+(analyticsLastLoaded?new Date(analyticsLastLoaded).toLocaleTimeString():'just now')+'. New visitor events refresh this dashboard automatically; a 15-second backup refresh runs while it is open.':'Local values are estimates from this browser; other devices will not appear until SQL setup is complete.';
  const dates=payload.daily.slice().reverse();
  document.getElementById('trafficTable').innerHTML=dates.length?dates.map(d=>'<tr><td>'+esc(d.day)+'</td><td>'+fmtAnalytics(d.pageViews)+'</td><td>'+fmtAnalytics(d.photoViews)+'</td><td>'+fmtAnalytics(d.downloads)+'</td><td>'+fmtAnalytics(d.likes)+'</td></tr>').join(''):'<tr><td colspan="5">No activity recorded yet.</td></tr>';
  const media=payload.top.slice(0,6);
  document.getElementById('topMediaList').innerHTML=media.length?media.map((row,i)=>{const photo=photos.find(p=>String(p.id)===String(row.photo_id));return '<div class="traffic-preview"><span><b style="font-size:13px">#'+(i+1)+' '+esc(photo?.name||'Photo')+'</b><small>'+esc(String(row.photo_id||''))+'</small></span><b>'+fmtAnalytics(row.views)+'</b></div>'}).join(''):'<div class="empty">No shared photo views yet.</div>';
  document.getElementById('userActivityList').innerHTML=remote?(payload.recent.length?payload.recent.map(row=>'<div class="report"><b>'+esc(String(row.event_type||'').replaceAll('_',' '))+'</b> · '+(row.photo_id?esc(photos.find(p=>p.id===row.photo_id)?.name||'Photo'):'Website')+'<br><small>'+esc(new Date(row.created_at).toLocaleString())+'</small></div>').join(''):'<div class="empty">No visitor events yet.</div>'):'<div class="empty">Recent cross-device activity becomes available after Supabase traffic SQL setup.</div>';
}
function renderUsersTraffic(){renderAnalyticsDashboard()}
function updateStats(){document.getElementById('sPhotos').textContent=photos.length;document.getElementById('sViews').textContent=photos.reduce((a,p)=>a+(p.views||0),0);document.getElementById('sLikes').textContent=photos.reduce((a,p)=>a+(p.likes||0),0);document.getElementById('sDownloads').textContent=photos.reduce((a,p)=>a+(p.downloads||0),0);document.getElementById('sReports').textContent=CLOUD_ENABLED?'—':(data.reports||[]).length;
}

function setupFeaturedPhotoOpen(){
  const card=document.querySelector('.hero-card');
  if(!card||card.dataset.openBound==='1')return;
  card.dataset.openBound='1';
  card.tabIndex=0;
  card.setAttribute('role','button');
  card.setAttribute('aria-label','Open featured photo full size');
  const openFeatured=()=>{
    const p=photos.find(x=>x.featured&&x.mediaType!=='video')||photos.find(x=>x.mediaType!=='video')||photos[0];
    if(!p)return toast('No photo is available yet.');
    openPhoto(p.id);
  };
  card.addEventListener('click',openFeatured);
  card.addEventListener('keydown',event=>{
    if(event.key==='Enter'||event.key===' '){event.preventDefault();openFeatured();}
  });
}

function updateHeroFeatured(){
  // Keep one consistent main hero image for visitors: featured photo first, then another available photo.
  const hero=photos.find(p=>p.featured&&p.mediaType!=='video') || photos.find(p=>p.mediaType!=='video') || photos[0];
  const heroImage=document.getElementById('heroImage');
  const heroCaption=document.getElementById('heroCaption');
  if(!heroImage||!heroCaption)return;
  const nextSrc=(hero&&hero.mediaType!=='video'&&hero.src)||fallbackImg;
  if(heroImage.getAttribute('src')!==nextSrc){
    heroImage.classList.remove('hero-loaded');
    heroImage.onload=()=>heroImage.classList.add('hero-loaded');
    heroImage.onerror=()=>{
      heroImage.onerror=null;
      heroImage.src=fallbackImg;
    };
    heroImage.src=nextSrc;
  }
  heroImage.alt=hero?photoAltText(hero):'Featured photo on PusoAI';
  heroCaption.textContent=hero?.name||'Featured on PusoAI';
  if(heroImage.complete&&heroImage.naturalWidth>0)heroImage.classList.add('hero-loaded');
}


function setupUserUpload(){
  const form=document.getElementById('userPhotoForm');
  const fileInput=document.getElementById('userPhotoFile');
  if(!form||!fileInput)return;
  const generateButton=document.getElementById('generateAiImage');
  const retryButton=document.getElementById('retryAiGeneration');
  if(generateButton&&generateButton.dataset.aiGenerateBound!=='1'){
    generateButton.dataset.aiGenerateBound='1';
    generateButton.addEventListener('click',event=>{
      event.preventDefault();
      if(!generateButton.disabled)void generateAiImage();
    });
  }
  if(retryButton&&retryButton.dataset.aiRetryBound!=='1'){
    retryButton.dataset.aiRetryBound='1';
    retryButton.addEventListener('click',event=>{
      event.preventDefault();
      if(!retryButton.disabled)void generateAiImage();
    });
  }
  const preview=document.getElementById('userPhotoPreview');
  const status=document.getElementById('userPhotoStatus');
  const cancelGenerationBtn=document.getElementById('cancelAiGeneration');
  const downloadBtn=document.getElementById('downloadGeneratedAiImage');
  const cancelUploadBtn=document.getElementById('cancelPhotoUpload');
  const cancelSelectedBtn=document.getElementById('cancelSelectedPhoto');
  const previewTools=document.getElementById('pgLivePreviewTools');
  const syncPreviewTools=()=>{const hasPreview=!!(preview&&preview.style.display!=='none'&&preview.getAttribute('src'));if(previewTools)previewTools.hidden=!hasPreview;const clearPreviewBtn=document.getElementById('pgPreviewClear');if(clearPreviewBtn)clearPreviewBtn.hidden=!hasPreview;};
  const previewZoomBtn=document.getElementById('pgPreviewZoom');
  const previewFullscreenBtn=document.getElementById('pgPreviewFullscreen');
  const previewDownloadBtn=document.getElementById('pgPreviewDownload');
  const previewShareBtn=document.getElementById('pgPreviewShare');
  const openPreviewImage=()=>{if(!preview||!preview.getAttribute('src'))return;const modal=document.getElementById('pgPreviewImageModal'),fullImage=document.getElementById('pgPreviewImageModalImg');if(!modal||!fullImage)return;fullImage.src=preview.currentSrc||preview.src;modal.hidden=false;document.body.classList.add('pg-preview-modal-open');document.getElementById('pgPreviewImageModalClose')?.focus();};const closePreviewImage=()=>{const modal=document.getElementById('pgPreviewImageModal');if(!modal)return;modal.hidden=true;document.body.classList.remove('pg-preview-modal-open');};previewZoomBtn?.addEventListener('click',openPreviewImage);preview?.addEventListener('click',openPreviewImage);document.addEventListener('click',(event)=>{const closeBtn=event.target?.closest?.('#pgPreviewImageModalClose');if(closeBtn){event.preventDefault();event.stopPropagation();closePreviewImage();return;}if(event.target?.id==='pgPreviewImageModal')closePreviewImage();},true);document.getElementById('pgPreviewImageModalClose')?.addEventListener('pointerup',(event)=>{event.preventDefault();event.stopPropagation();closePreviewImage();},{passive:false});document.addEventListener('keydown',(event)=>{if(event.key==='Escape')closePreviewImage();});preview?.setAttribute('title','Click to open image full screen');
  previewFullscreenBtn?.addEventListener('click',async()=>{const stage=document.getElementById('pgPreviewStage');if(!stage)return;
    /* On phones, show the dedicated full-screen image viewer instead of relying on
       browser Fullscreen API support, which varies across mobile browsers. */
    if(window.matchMedia('(max-width:700px)').matches){openPreviewImage();return;}
    try{if(document.fullscreenElement===stage){await document.exitFullscreen();}else if(stage.requestFullscreen){await stage.requestFullscreen();}else{openPreviewImage();}}
    catch(error){openPreviewImage();}
  });
  previewDownloadBtn?.addEventListener('click',()=>{if(generatedImageFile){downloadGeneratedAiImage();return;}const file=fileInput.files?.[0];if(!file){status.textContent='No preview image is available to download yet.';return;}const url=URL.createObjectURL(file);const a=document.createElement('a');a.href=url;a.download=file.name||'pusoai-reference-image';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);status.textContent='Reference image download started.';});
  previewShareBtn?.addEventListener('click',async()=>{const file=generatedImageFile||fileInput.files?.[0];try{if(file&&navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){await navigator.share({title:'PusoAI image',files:[file]});}else if(navigator.share){await navigator.share({title:'PusoAI Live Preview',text:'View my image on PusoAI',url:location.href});}else if(navigator.clipboard){await navigator.clipboard.writeText(location.href);status.textContent='PusoAI page link copied. To share the image file, download it first.';}else{status.textContent='Sharing is not supported by this browser. Download the image to share it.';}}catch(error){if(error?.name!=='AbortError')status.textContent='Could not share from this browser. Download the image and share it manually.';}});
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)document.getElementById('pgPreviewStage')?.classList.remove('preview-fullscreen-fallback');});
  const modeHint=document.getElementById('aiModeHint');
  const userAgent=String(navigator.userAgent||'');
  const isAppleTablet=navigator.platform==='MacIntel'&&Number(navigator.maxTouchPoints||0)>1;
  const isMobileOrTablet=/Android|iPhone|iPad|iPod/i.test(userAgent)||isAppleTablet;
  if(isMobileOrTablet)document.documentElement.classList.add('pg-mobile-tablet');

  const cameraDialog=document.getElementById('pgCameraDialog');
  const cameraVideo=document.getElementById('pgCameraVideo');
  const cameraCanvas=document.getElementById('pgCameraCanvas');
  const cameraStatus=document.getElementById('pgCameraStatus');
  const cameraCaptureBtn=document.getElementById('pgCameraCapture');
  const cameraRetakeBtn=document.getElementById('pgCameraRetake');
  const cameraUseBtn=document.getElementById('pgCameraUse');
  const cameraToggleBtn=document.getElementById('pgCameraToggle');
  const cameraToggleLabel=document.getElementById('pgCameraToggleLabel');
  const cameraSwitch=document.querySelector('.pg-camera-switch');
  let cameraStream=null,cameraPhotoBlob=null,cameraRequestId=0,cameraFacingMode='environment';

  const updateCameraChoice=()=>{
    const nextFacing=cameraFacingMode==='environment'?'front':'back';
    if(cameraToggleLabel)cameraToggleLabel.textContent='Switch Camera';
    if(cameraToggleBtn){
      cameraToggleBtn.setAttribute('aria-label','Switch to '+nextFacing+' camera');
      cameraToggleBtn.setAttribute('title','Switch to '+nextFacing+' camera');
    }
  };
  const stopCameraStream=()=>{
    if(cameraStream){cameraStream.getTracks().forEach(track=>track.stop());cameraStream=null;}
    if(cameraVideo)cameraVideo.srcObject=null;
  };
  const isConstraintError=error=>['OverconstrainedError','NotFoundError','ConstraintNotSatisfiedError','TypeError'].includes(error?.name);
  const findOtherCameraDevice=async(facingMode)=>{
    try{
      const devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='videoinput'&&device.deviceId);
      if(devices.length<2)return null;
      const currentId=cameraStream?.getVideoTracks?.()[0]?.getSettings?.().deviceId||'';
      const labelPattern=facingMode==='environment'?/back|rear|environment|world|outward/i:/front|user|facetime|selfie/i;
      const named=devices.find(device=>device.deviceId!==currentId&&labelPattern.test(device.label||''));
      if(named)return named.deviceId;
      const currentIndex=devices.findIndex(device=>device.deviceId===currentId);
      if(currentIndex>=0)return devices[(currentIndex+1)%devices.length]?.deviceId||null;
      return devices.find(device=>device.deviceId!==currentId)?.deviceId||null;
    }catch(_error){return null;}
  };
  const requestCameraStream=async(facingMode,strict,targetDeviceId)=>{
    const videoBase={width:{ideal:1920},height:{ideal:1080}};
    if(strict&&targetDeviceId){
      try{
        return await navigator.mediaDevices.getUserMedia({
          audio:false,video:{...videoBase,deviceId:{exact:targetDeviceId}}
        });
      }catch(error){if(!isConstraintError(error))throw error;}
    }
    try{
      return await navigator.mediaDevices.getUserMedia({
        audio:false,video:{...videoBase,facingMode:{exact:facingMode}}
      });
    }catch(error){
      if(!isConstraintError(error))throw error;
      try{
        return await navigator.mediaDevices.getUserMedia({
          audio:false,video:{...videoBase,facingMode:{ideal:facingMode}}
        });
      }catch(idealError){
        if(strict)throw idealError;
        return await navigator.mediaDevices.getUserMedia({audio:false,video:true});
      }
    }
  };
  const closeCamera=()=>{
    cameraRequestId++;stopCameraStream();
    if(cameraDialog)cameraDialog.hidden=true;
    document.body.classList.remove('pg-camera-open');
    if(cameraVideo)cameraVideo.hidden=false;
    if(cameraCanvas)cameraCanvas.hidden=true;
    cameraPhotoBlob=null;
    if(cameraCaptureBtn){cameraCaptureBtn.hidden=false;cameraCaptureBtn.disabled=false;}
    if(cameraRetakeBtn)cameraRetakeBtn.hidden=true;
    if(cameraUseBtn)cameraUseBtn.hidden=true;
    if(cameraSwitch)cameraSwitch.hidden=false;
    if(cameraToggleBtn)cameraToggleBtn.disabled=false;
  };
  const startCamera=async(facingMode,strict=false)=>{
    if(!navigator.mediaDevices?.getUserMedia){
      cameraStatus.textContent='Live camera is unavailable in this browser. Please choose a photo from Gallery.';
      if(cameraCaptureBtn)cameraCaptureBtn.disabled=true;
      return false;
    }
    const requestId=++cameraRequestId;
    const previousFacingMode=cameraFacingMode;
    const previousStream=cameraStream;
    const previousSettings=previousStream?.getVideoTracks?.()[0]?.getSettings?.()||{};
    if(cameraCaptureBtn)cameraCaptureBtn.disabled=true;
    if(cameraToggleBtn)cameraToggleBtn.disabled=true;
    cameraStatus.textContent=facingMode==='user'?'Opening front camera…':'Opening back camera…';

    let targetDeviceId=null;
    if(strict)targetDeviceId=await findOtherCameraDevice(facingMode);
    if(requestId!==cameraRequestId||cameraDialog.hidden){
      if(cameraToggleBtn)cameraToggleBtn.disabled=false;
      return false;
    }

    // Stop the current lens before opening the other one; several mobile browsers
    // keep the camera hardware locked until the previous MediaStream is stopped.
    stopCameraStream();
    let nextStream=null;
    try{
      nextStream=await requestCameraStream(facingMode,strict,targetDeviceId);
      if(requestId!==cameraRequestId||cameraDialog.hidden){
        nextStream.getTracks().forEach(track=>track.stop());
        if(cameraToggleBtn)cameraToggleBtn.disabled=false;
        return false;
      }

      const nextTrack=nextStream.getVideoTracks?.()[0];
      const nextSettings=nextTrack?.getSettings?.()||{};
      const actualFacing=nextSettings.facingMode==='user'||nextSettings.facingMode==='environment'
        ?nextSettings.facingMode:facingMode;
      const sameDevice=Boolean(strict&&previousSettings.deviceId&&nextSettings.deviceId&&previousSettings.deviceId===nextSettings.deviceId);
      const wrongFacing=Boolean(strict&&nextSettings.facingMode&&nextSettings.facingMode!==facingMode);
      if(sameDevice||wrongFacing){
        nextStream.getTracks().forEach(track=>track.stop());
        nextStream=null;
        throw new Error('The other camera was not available. The previous camera will be restored.');
      }

      cameraStream=nextStream;
      cameraFacingMode=actualFacing;
      updateCameraChoice();
      cameraVideo.hidden=false;
      if(cameraCanvas)cameraCanvas.hidden=true;
      cameraVideo.srcObject=nextStream;
      try{await cameraVideo.play();}catch(_playError){}
      if(previousStream&&previousStream!==nextStream)previousStream.getTracks().forEach(track=>track.stop());
      if(cameraCaptureBtn)cameraCaptureBtn.disabled=false;
      if(cameraToggleBtn)cameraToggleBtn.disabled=false;
      cameraStatus.textContent=(cameraFacingMode==='user'?'Front':'Back')+' camera is ready. Tap “Take photo” when you are ready.';
      return true;
    }catch(error){
      if(nextStream&&nextStream!==cameraStream)nextStream.getTracks().forEach(track=>track.stop());
      if(requestId!==cameraRequestId){
        if(cameraToggleBtn)cameraToggleBtn.disabled=false;
        return false;
      }

      // Re-open the previously selected lens if the requested camera could not start.
      let restoredStream=null;
      if(previousStream){
        try{
          if(previousSettings.deviceId){
            restoredStream=await navigator.mediaDevices.getUserMedia({
              audio:false,video:{deviceId:{exact:previousSettings.deviceId}}
            });
          }
        }catch(_restoreDeviceError){}
        if(!restoredStream){
          try{
            restoredStream=await navigator.mediaDevices.getUserMedia({
              audio:false,video:{facingMode:{ideal:previousFacingMode}}
            });
          }catch(_restoreFacingError){}
        }
        if(restoredStream&&requestId===cameraRequestId&&!cameraDialog.hidden){
          cameraStream=restoredStream;
          cameraFacingMode=previousFacingMode;
          cameraVideo.srcObject=restoredStream;
          cameraVideo.hidden=false;
          try{await cameraVideo.play();}catch(_restorePlayError){}
        }else if(restoredStream){
          restoredStream.getTracks().forEach(track=>track.stop());
        }
      }

      cameraFacingMode=previousFacingMode;
      updateCameraChoice();
      if(cameraCaptureBtn)cameraCaptureBtn.disabled=!cameraStream;
      if(cameraToggleBtn)cameraToggleBtn.disabled=false;

      if(strict&&cameraStream){
        cameraStatus.textContent='Could not switch cameras. Your previous camera is still active. Try again or use Gallery.';
      }else{
        const message=location.protocol!=='https:'&&location.hostname!=='localhost'
          ?'Camera access requires HTTPS. Open PusoAI using https://pusoai.online/.'
          :error?.name==='NotAllowedError'||error?.name==='PermissionDeniedError'
            ?'Camera permission was blocked. In your browser or device settings, allow camera access for pusoai.online, then reload the page.'
            :error?.name==='NotFoundError'
              ?'No usable camera was found. Choose a photo from Gallery instead.'
              :error?.name==='NotReadableError'||error?.name==='AbortError'
                ?'The camera may be in use by another app. Close other camera apps and try again.'
                :error?.name==='SecurityError'
                  ?'Your browser blocked camera access. Check site permissions and open PusoAI over HTTPS.'
                  :error?.message||'Could not open this camera. Check browser camera permission or choose a photo from Gallery.';
        cameraStatus.textContent=message;
      }
      return false;
    }
  };
  const openCamera=async()=>{
    if(!cameraDialog||!cameraVideo||!cameraStatus)return;
    cameraPhotoBlob=null;cameraFacingMode='environment';updateCameraChoice();
    cameraVideo.hidden=false;if(cameraCanvas)cameraCanvas.hidden=true;
    if(cameraCaptureBtn){cameraCaptureBtn.hidden=false;cameraCaptureBtn.disabled=false;}
    if(cameraRetakeBtn)cameraRetakeBtn.hidden=true;
    if(cameraUseBtn)cameraUseBtn.hidden=true;
    if(cameraSwitch)cameraSwitch.hidden=false;
    cameraDialog.hidden=false;document.body.classList.add('pg-camera-open');
    await startCamera('environment',false);
  };
  cameraToggleBtn?.addEventListener('click',()=>{
    if(cameraPhotoBlob||!cameraDialog||cameraDialog.hidden||cameraToggleBtn.disabled)return;
    const nextFacing=cameraFacingMode==='environment'?'user':'environment';
    startCamera(nextFacing,true);
  });
  document.getElementById('pgOpenCamera')?.addEventListener('click',openCamera);
  document.getElementById('pgOpenGallery')?.addEventListener('click',()=>fileInput.click());
  document.getElementById('pgCameraClose')?.addEventListener('click',closeCamera);
  cameraDialog?.addEventListener('click',event=>{if(event.target===cameraDialog)closeCamera();});
  cameraCaptureBtn?.addEventListener('click',()=>{
    if(!cameraVideo?.videoWidth||!cameraCanvas)return;
    const scale=Math.min(1,2560/Math.max(cameraVideo.videoWidth,cameraVideo.videoHeight));
    cameraCanvas.width=Math.max(1,Math.round(cameraVideo.videoWidth*scale));cameraCanvas.height=Math.max(1,Math.round(cameraVideo.videoHeight*scale));
    const context=cameraCanvas.getContext('2d');if(!context){cameraStatus.textContent='Could not capture this photo. Please try again.';return;}
    context.drawImage(cameraVideo,0,0,cameraCanvas.width,cameraCanvas.height);
    cameraCanvas.toBlob(blob=>{
      if(!blob){cameraStatus.textContent='Could not prepare this photo. Please try again.';return;}
      cameraPhotoBlob=blob;cameraVideo.hidden=true;cameraCanvas.hidden=false;cameraCaptureBtn.hidden=true;cameraRetakeBtn.hidden=false;cameraUseBtn.hidden=false;if(cameraSwitch)cameraSwitch.hidden=true;cameraStatus.textContent='Photo captured. Retake it or use this photo as your reference.';
    },'image/jpeg',0.9);
  });
  cameraRetakeBtn?.addEventListener('click',()=>{cameraPhotoBlob=null;cameraCanvas.hidden=true;cameraVideo.hidden=false;cameraCaptureBtn.hidden=false;cameraRetakeBtn.hidden=true;cameraUseBtn.hidden=true;if(cameraSwitch)cameraSwitch.hidden=false;cameraStatus.textContent=(cameraFacingMode==='user'?'Front':'Back')+' camera is ready. Tap “Take photo” when you are ready.';});
  cameraUseBtn?.addEventListener('click',()=>{
    if(!cameraPhotoBlob)return;
    try{
      const file=new File([cameraPhotoBlob],'pusoai-camera-'+Date.now()+'.jpg',{type:'image/jpeg',lastModified:Date.now()});
      if(typeof DataTransfer==='undefined')throw new Error('File selection is not supported in this browser.');
      const transfer=new DataTransfer();transfer.items.add(file);fileInput.files=transfer.files;
      closeCamera();fileInput.dispatchEvent(new Event('change',{bubbles:true}));
      status.textContent='Camera photo selected. Write your prompt and click Generate / Edit With AI.';
    }catch(error){cameraStatus.textContent='Could not attach the captured photo. Please choose it from Gallery instead.';}
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&cameraDialog&&!cameraDialog.hidden)closeCamera();});
  window.addEventListener('pagehide',stopCameraStream);
  const clearSelectedPhoto=()=>{
    if(uploadInProgress){status.textContent='An upload is running. Use “Cancel Upload” to stop it safely.';return;}
    fileInput.value='';generatedImageFile=null;
    if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);
    preview.removeAttribute('src');preview.style.display='none';preview.classList.remove('preview-zoomed');syncPreviewTools();
    if(downloadBtn)downloadBtn.style.display='none';
    if(modeHint)modeHint.textContent='Text-only AI mode: no reference photo selected.';
    status.textContent='Selected photo canceled. You can choose another photo.';
  };
  cancelSelectedBtn?.addEventListener('click',clearSelectedPhoto);document.getElementById('pgPreviewClear')?.addEventListener('click',clearSelectedPhoto);
  fileInput.addEventListener('change',()=>{
    const file=fileInput.files?.[0];
    generatedImageFile=null;
    if(downloadBtn)downloadBtn.style.display='none';
    if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);
    if(!file){preview.removeAttribute('src');preview.style.display='none';if(modeHint)modeHint.textContent='Text-only AI mode: no reference photo selected.';return;}
    if(!file.type.startsWith('image/')){fileInput.value='';preview.style.display='none';status.textContent='Please choose an image file.';return;}
    if(file.size>10*1024*1024){fileInput.value='';preview.style.display='none';status.textContent='Image is larger than 10 MB. Please choose a smaller file.';return;}
    const reader=new FileReader();
    reader.onload=()=>{preview.src=String(reader.result||'');preview.style.display='block';syncPreviewTools();};
    reader.onerror=()=>{preview.style.display='none';syncPreviewTools();status.textContent='Could not preview this image.';};
    reader.readAsDataURL(file);if(modeHint)modeHint.textContent='Reference photo selected: AI will use your prompt to edit this image.';status.textContent='Reference ready. Write an edit prompt and click Generate / Edit With AI.';
  });
  form.addEventListener('reset',()=>{
    if(aiGenerationController)aiGenerationController.abort();
    hideAiGenerationOverlay();
    const errorPanel=document.getElementById('aiGenerationError');
    if(errorPanel)errorPanel.hidden=true;
    setTimeout(()=>{
      generatedImageFile=null;
      if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);
      preview.removeAttribute('src');preview.style.display='none';preview.classList.remove('preview-zoomed');syncPreviewTools();status.textContent='';
      if(downloadBtn)downloadBtn.style.display='none';
      if(modeHint)modeHint.textContent='Text-only AI mode: no reference photo selected.';
      if(cancelGenerationBtn){cancelGenerationBtn.style.display='none';cancelGenerationBtn.disabled=false;}
    },0);
  });
  const aspectOptions=document.getElementById('pgAspectOptions');
  aspectOptions?.addEventListener('click',event=>{
    const button=event.target.closest('button[data-ratio]');
    if(!button||!aspectOptions.contains(button))return;
    aspectOptions.querySelectorAll('button[data-ratio]').forEach(option=>{
      const selected=option===button;
      option.classList.toggle('active',selected);
      option.setAttribute('aria-pressed',selected?'true':'false');
    });
  });
  document.getElementById('aiGenCancel')?.addEventListener('click',()=>cancelGenerationBtn?.click());
  cancelGenerationBtn?.addEventListener('click',()=>{
    if(aiGenerationController){
      cancelGenerationBtn.disabled=true;
      status.textContent='Canceling AI image generation…';
      aiGenerationController.abort();
    }
  });
  downloadBtn?.addEventListener('click',downloadGeneratedAiImage);
  cancelUploadBtn?.addEventListener('click',()=>{
    if(!uploadInProgress||!communityUploadController)return;
    uploadCancelRequested=true;
    cancelUploadBtn.disabled=true;
    status.textContent='Canceling upload…';
    communityUploadController.abort();
  });
  form.addEventListener('submit',event=>event.preventDefault());
}
function downloadGeneratedAiImage(){
  const status=document.getElementById('userPhotoStatus');
  if(!generatedImageFile){status.textContent='Generate an AI image first to download it.';return;}
  const url=URL.createObjectURL(generatedImageFile);
  const link=document.createElement('a');
  link.href=url;
  link.download=generatedImageFile.name||`pusoai-ai-${Date.now()}.png`;
  document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
  status.textContent='AI image download started.';
}
function restorePusoAiHistory(file,prompt){
  if(!(file instanceof Blob))return;
  const preview=document.getElementById('userPhotoPreview');if(!preview)return;
  if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);
  const restoredFile=new File([file], 'pusoai-history-'+Date.now()+'.'+(file.type==='image/jpeg'?'jpg':file.type==='image/webp'?'webp':'png'), {type:file.type||'image/png'});
  preview.src=URL.createObjectURL(restoredFile);preview.style.display='block';preview.classList.remove('preview-zoomed');const tools=document.getElementById('pgLivePreviewTools');if(tools)tools.hidden=false;generatedImageFile=restoredFile;
  const download=document.getElementById('downloadGeneratedAiImage');if(download)download.style.display='inline-flex';
  const promptInput=document.getElementById('userPhotoPrompt');if(promptInput){promptInput.value=String(prompt||'');promptInput.dispatchEvent(new Event('input',{bubbles:true}));}
  const status=document.getElementById('userPhotoStatus');if(status)status.textContent='Restored a previous result from this browser session. You can download it.';
}
window.restorePusoAiHistory=restorePusoAiHistory;

// A reference photo must reach the image-to-image model as actual image bytes.
// FLUX.2 Klein requires a reference smaller than 512x512. Convert locally to JPEG
// to avoid shipping the original 10 MB photo to Supabase/Cloudflare.
async function prepareAiReferenceImage(file){
  if(!file || !file.type.startsWith('image/'))throw new Error('Choose an image file (JPG, PNG, WebP, GIF or AVIF).');
  if(file.size>10*1024*1024)throw new Error('Reference image must be 10 MB or smaller.');
  let bitmap=null, img=null, objectUrl=null;
  try{
    if(typeof createImageBitmap==='function'){
      try{bitmap=await createImageBitmap(file);}catch(_err){}
    }
    if(!bitmap){
      objectUrl=URL.createObjectURL(file);img=new Image();img.src=objectUrl;
      await img.decode();
    }
    const source=bitmap||img;
    const w=bitmap?bitmap.width:img.naturalWidth;
    const h=bitmap?bitmap.height:img.naturalHeight;
    if(!w||!h||w*h>90000000)throw new Error('Image is too large or cannot be decoded. Try a smaller JPG or PNG.');
    const scale=Math.min(1,480/Math.max(w,h));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('This browser does not support image conversion.');
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not prepare reference photo.')),'image/jpeg',0.84));
    const dataUrl=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Could not read the reference photo.'));reader.readAsDataURL(jpeg);
    });
    const image_b64=dataUrl.split(',')[1]||'';
    if(!image_b64)throw new Error('Image conversion returned no data.');
    const aspect=w/h;
    const outputWidth=aspect>1.12?1024:aspect<0.89?768:1024;
    const outputHeight=aspect>1.12?768:aspect<0.89?1024:1024;
    return {image_b64,outputWidth,outputHeight};
  }finally{
    if(bitmap)bitmap.close();
    if(objectUrl)URL.revokeObjectURL(objectUrl);
  }
}
let aiGenerationOverlayHideTimer=null;
const AI_GENERATION_TIMEOUT_MS=120000;
function updateAiGenerationOverlay({title,detail,progress=null,indeterminate=false,success=false}={}){
  const overlay=document.getElementById('aiGenerationOverlay');
  const titleEl=document.getElementById('aiGenTitle');
  const detailEl=document.getElementById('aiGenDetail');
  const percentEl=document.getElementById('aiGenPercent');
  const bar=document.getElementById('aiGenProgressBar');
  const track=document.getElementById('aiGenProgressTrack');
  const label=document.getElementById('aiGenProgressLabel');
  const footnote=document.getElementById('aiGenFootnote');
  const progressFootnote=document.getElementById('aiGenProgressFootnote');
  if(!overlay)return;
  if(aiGenerationOverlayHideTimer){clearTimeout(aiGenerationOverlayHideTimer);aiGenerationOverlayHideTimer=null;}
  overlay.classList.remove('hidden');
  moveAdsterraGenerationBanner(true);
  overlay.classList.toggle('is-success',!!success);
  document.body.classList.add('ai-gen-lock');
  if(titleEl&&title)titleEl.textContent=title;
  if(detailEl&&detail)detailEl.textContent=detail;
  if(track){
    track.classList.toggle('is-indeterminate',!!indeterminate);
    if(progress!==null&&!indeterminate){track.setAttribute('aria-valuenow',String(progress));track.removeAttribute('aria-valuetext');}
    else{track.removeAttribute('aria-valuenow');track.setAttribute('aria-valuetext','Waiting for the AI service response');}
  }
  if(bar)bar.style.width=indeterminate?'42%':`${Math.max(0,Math.min(100,Number(progress)||0))}%`;
  if(percentEl)percentEl.textContent=indeterminate?'—':`${Math.max(0,Math.min(100,Number(progress)||0))}%`;
  if(label)label.textContent=indeterminate?'API STATUS':'Progress';
  const progressMessage=indeterminate?'The AI service is working. The current API does not provide real intermediate percentages.':'Progress reaches 100% only after a successful API response.';
  if(progressFootnote)progressFootnote.textContent=progressMessage;
  else if(footnote)footnote.textContent=progressMessage;
}
function hideAiGenerationOverlay(){
  const overlay=document.getElementById('aiGenerationOverlay');
  if(aiGenerationOverlayHideTimer){clearTimeout(aiGenerationOverlayHideTimer);aiGenerationOverlayHideTimer=null;}
  overlay?.classList.add('hidden');
  moveAdsterraGenerationBanner(false);
  overlay?.classList.remove('is-success');
  document.body.classList.remove('ai-gen-lock');
}
function showAiGenerationError(message){
  const panel=document.getElementById('aiGenerationError');
  const text=document.getElementById('aiGenerationErrorText');
  if(text)text.textContent=message;
  if(panel)panel.hidden=false;
}
function aiGenerationStageTitle(progress){
  if(progress<=25)return 'AI is understanding your image idea...';
  if(progress<=50)return 'Your image sketch is being prepared...';
  if(progress<=75)return 'AI is generating your image...';
  return 'Finalizing your image...';
}
// Optional Server-Sent Events support: if the deployed Edge Function later emits
// real progress events, display them. The currently configured JSON endpoint still
// works unchanged and uses an indeterminate bar until its completed image arrives.
async function readAiGenerationResponse(response,onProgress){
  const contentType=String(response.headers.get('content-type')||'').toLowerCase();
  if(!contentType.includes('text/event-stream'))return await response.json().catch(()=>({}));
  if(!response.body?.getReader)throw new Error('The AI service opened a progress stream that this browser cannot read.');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let buffer='';
  let completed=null;
  let streamError='';
  const consumeFrame=frame=>{
    const payloadText=frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n');
    if(!payloadText||payloadText==='[DONE]')return;
    let payload;
    try{payload=JSON.parse(payloadText);}catch(_error){return;}
    const reported=Number(payload.progress??payload.percent);
    if(Number.isFinite(reported))onProgress?.(Math.max(0,Math.min(99,Math.floor(reported))));
    if(payload.error)streamError=String(payload.error);
    if(payload.b64_json)completed=payload;
  };
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    buffer+=decoder.decode(value,{stream:true});
    const frames=buffer.split(/\r?\n\r?\n/);
    buffer=frames.pop()||'';
    frames.forEach(consumeFrame);
    if(completed) { try{await reader.cancel();}catch(_error){} break; }
  }
  buffer+=decoder.decode();
  if(buffer.trim())consumeFrame(buffer);
  if(completed)return completed;
  throw new Error(streamError||'The AI progress stream ended before an image was returned.');
}
async function generateAiImage(){
  const basePromptText=document.getElementById('userPhotoPrompt')?.value.trim()||'';
  const styleValue=document.getElementById('pgStyleSelect')?.value||'none';
  const selectedRatio=document.querySelector('#pgAspectOptions .pg-ratio-btn[aria-pressed="true"]')?.dataset.ratio||'4:5';
  const ratioSettings={
    '1:1':{width:1024,height:1024,guidance:'Compose the image in a balanced square 1:1 frame.'},
    '4:5':{width:1024,height:1280,guidance:'Compose the image in a vertical portrait 4:5 frame.'},
    '3:2':{width:1536,height:1024,guidance:'Compose the image in a landscape 3:2 frame.'},
    '16:9':{width:1792,height:1008,guidance:'Compose the image in a wide cinematic 16:9 frame.'}
  };
  const ratioSetting=ratioSettings[selectedRatio]||ratioSettings['4:5'];
  const styles={cinematic:'Cinematic lighting, rich atmosphere and polished film-still composition.',photorealistic:'Photorealistic detail, natural materials, realistic lighting and textures.','digital-art':'Refined digital art with expressive color and intentional composition.',anime:'High-quality anime illustration, clean linework and expressive lighting.',illustration:'Editorial illustration with refined shapes and balanced color.',minimal:'Minimal composition, restrained palette and clean negative space.','3d':'Polished 3D render, realistic materials and soft global illumination.'};
  const promptText=[basePromptText,styles[styleValue]||'',ratioSetting.guidance].filter(Boolean).join(' ');
  const btn=document.getElementById('generateAiImage');
  const fileInput=document.getElementById('userPhotoFile');
  const preview=document.getElementById('userPhotoPreview');
  const status=document.getElementById('userPhotoStatus');
  const cancelBtn=document.getElementById('cancelAiGeneration');
  const downloadBtn=document.getElementById('downloadGeneratedAiImage');
  const modeHint=document.getElementById('aiModeHint');
  const errorPanel=document.getElementById('aiGenerationError');
  const selectedReference=fileInput?.files?.[0]||null;
  if(!CLOUD_ENABLED){
    const message='AI image generation is not configured. Check the Supabase project URL and publishable key.';
    status.textContent=message;
    showAiGenerationError(message);
    return;
  }
  if(basePromptText.length<5||basePromptText.length>1500){
    status.textContent='Enter a prompt between 5 and 1,500 characters.';
    document.getElementById('userPhotoPrompt')?.focus();
    return;
  }
  if(aiGenerationController){
    status.textContent='AI image generation is already running.';
    return;
  }
  if(!sbClient){
    const connectingLabel=btn?.textContent||'Generate image';
    if(btn){btn.disabled=true;btn.textContent='Connecting…';}
    status.textContent='Connecting to the AI service…';
    try{
      await loadSupabaseLibrary();
      initializeSupabaseClient();
      if(!sbClient)throw new Error('Supabase client could not be initialized. Please refresh and try again.');
    }catch(connectionError){
      const message=connectionError?.message||'Could not connect to the AI service. Check your internet connection and refresh.';
      status.textContent='AI service connection failed: '+message;
      showAiGenerationError(message);
      return;
    }finally{
      if(btn){btn.disabled=false;btn.textContent=connectingLabel;}
    }
  }
  // Never allow a previous result to be submitted after a new generation fails.
  // Keep the selected reference preview visible; only clear a previous generated result.
  generatedImageFile=null;
  if(!selectedReference&&preview){
    if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);
    preview.removeAttribute('src');
    preview.style.display='none';
  }
  const controller=new AbortController();
  aiGenerationController=controller;
  let timeoutId=null;
  let timedOut=false;
  let succeeded=false;
  let generatedObjectUrl='';
  const oldLabel=btn?.textContent||'✨ Generate / Edit With AI';
  if(errorPanel)errorPanel.hidden=true;
  if(btn){btn.disabled=true;btn.textContent='Generating…';}
  if(cancelBtn){cancelBtn.style.display='inline-flex';cancelBtn.disabled=false;}
  if(downloadBtn)downloadBtn.style.display='none';
  if(fileInput)fileInput.disabled=true;
  status.textContent=selectedReference?'Preparing your reference photo for AI editing…':'Preparing your AI image request…';
  updateAiGenerationOverlay({title:'AI is understanding your image idea...',detail:'Your prompt and image request are being prepared.',progress:0});
  timeoutId=setTimeout(()=>{timedOut=true;controller.abort();},AI_GENERATION_TIMEOUT_MS);
  try{
    const reference=selectedReference?await prepareAiReferenceImage(selectedReference):null;
    if(controller.signal.aborted){if(timedOut)throw new Error('AI image generation timed out after 120 seconds. Please retry.');throw new DOMException('AI image generation canceled.','AbortError');}
    // The deployed Edge Function returns one completed image payload (b64_json),
    // not incremental progress events. Keep the visual bar indeterminate while
    // that real request is pending instead of inventing percentage milestones.
    updateAiGenerationOverlay({title:'AI is generating your image...',detail:'Your image is taking shape. Please keep this window open.',indeterminate:true});
    status.textContent='Your image is being created. Please wait…';
    // Publishable keys are not JWTs: send them as apikey, never as Bearer tokens.
    // The public Edge Function validates Origin and enforces a server-side quota.
    const clientId=visitor.userId||'anonymous';
    let response;
    try{
      response=await fetch(`${SUPABASE_URL}/functions/v1/generate-image`,{
        method:'POST',
        headers:{'Content-Type':'application/json','apikey':SUPABASE_PUBLISHABLE_KEY},
        body:JSON.stringify({...(reference||{}),prompt:promptText,clientId,outputWidth:ratioSetting.width,outputHeight:ratioSetting.height}),
        signal:controller.signal
      });
    }catch(fetchError){
      if(timedOut)throw new Error('AI image generation timed out after 120 seconds. The API did not return a result. Please retry.');
      throw fetchError;
    }
    if(!response.ok){
      const errorData=await response.json().catch(()=>({}));
      const rawError=String(errorData?.error||`AI service HTTP ${response.status}.`);
      const safetyBlocked=errorData?.code==='CONTENT_POLICY_BLOCKED'||
        /input prompt contains nsfw content|content.?policy|safety.?filter|moderation.*blocked/i.test(rawError);
      const geminiQuotaExceeded=/gemini.{0,80}(quota|rate.?limit|http 429)|(?:quota|rate.?limit).{0,80}gemini|you exceeded your current quota|resource_exhausted/i.test(rawError);
      const friendlyError=safetyBlocked
        ? 'Cloudflare blocked this prompt with its content-safety filter. Please rewrite it as a safe, non-explicit image description. The safety filter cannot be bypassed.'
        : geminiQuotaExceeded
          ? 'Google Gemini backup is temporarily unavailable because its API quota or rate limit has been reached. Check Google AI Studio → Usage & Billing, then wait for the quota reset or enable billing if appropriate.'
          : rawError;
      const hint=response.status===404?' Deploy the Supabase Edge Function named generate-image.':
        response.status===401?' Check the Edge Function authorization and publishable key.':
        response.status===503&&!errorData?.error?' Check the Supabase Edge Function secrets and deployment.':'';
      const resetHint=response.status===429&&errorData?.reset_at
        ? ' Reset: '+new Date(errorData.reset_at).toLocaleString()+'.':'';
      throw new Error(friendlyError+resetHint+hint);
    }
    const data=await readAiGenerationResponse(response,progress=>{
      if(controller.signal.aborted){if(timedOut)throw new Error('AI image generation timed out after 120 seconds. Please retry.');throw new DOMException('AI image generation canceled.','AbortError');}
      updateAiGenerationOverlay({title:aiGenerationStageTitle(progress),detail:'A real progress update was received from the AI API.',progress});
    });
    if(timedOut)throw new Error('AI image generation timed out after 120 seconds. Please retry.');
    if(controller.signal.aborted)throw new DOMException('AI image generation canceled.','AbortError');
    if(!data?.b64_json)throw new Error(data?.error||'The AI service returned no image. Please try a different prompt.');
    const binary=atob(data.b64_json);
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    const mimeType=String(data.mime_type||'image/png').toLowerCase();
    if(!mimeType.startsWith('image/'))throw new Error('The AI service returned an unsupported file type. Please retry.');
    const blob=new Blob([bytes],{type:mimeType});
    if(!blob.size)throw new Error('The AI service returned an empty image. Please retry.');
    if(blob.size>10*1024*1024)throw new Error('The generated image is larger than 10 MB. Please try again.');
    const outputFile=new File([blob],`pusoai-ai-${Date.now()}.${mimeType==='image/jpeg'?'jpg':mimeType==='image/webp'?'webp':'png'}`,{type:mimeType});
    if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);
    generatedObjectUrl=URL.createObjectURL(outputFile);
    preview.src=generatedObjectUrl;
    preview.style.display='block';preview.classList.remove('preview-zoomed');const previewTools=document.getElementById('pgLivePreviewTools');if(previewTools)previewTools.hidden=false;
    try{
      if(typeof preview.decode==='function')await preview.decode();
      else await new Promise((resolve,reject)=>{
        preview.onload=()=>resolve();
        preview.onerror=()=>reject(new Error('Image preview could not be decoded.'));
      });
    }catch(_decodeError){
      throw new Error('The AI service returned image data that could not be opened. Please retry.');
    }
    if(timedOut)throw new Error('AI image generation timed out after 120 seconds. Please retry.');
    if(controller.signal.aborted)throw new DOMException('AI image generation canceled.','AbortError');
    generatedImageFile=outputFile;
    window.PusoAIStudioHistory?.record(outputFile,basePromptText);
    fileInput.value='';
    if(downloadBtn)downloadBtn.style.display='inline-flex';
    if(modeHint)modeHint.textContent='AI result ready. You can download it.';
    status.textContent=reference?'Your reference photo was edited successfully. Download the result when ready.':'Your image was generated successfully. Download it when ready.';
    succeeded=true;
    addPusoaiNotification('ai','AI image ready','Your generated image is ready to view and download.');
    updateAiGenerationOverlay({title:'Your image is ready!',detail:'The AI API returned an image successfully. Your generated image is displayed below.',progress:100,success:true});
    aiGenerationOverlayHideTimer=setTimeout(hideAiGenerationOverlay,1050);
  }catch(error){
    hideAiGenerationOverlay();
    // A timed-out, canceled, or invalid image must never remain downloadable or submittable.
    generatedImageFile=null;
    if(generatedObjectUrl){
      if(preview?.src===generatedObjectUrl){preview.removeAttribute('src');preview.style.display='none';const previewTools=document.getElementById('pgLivePreviewTools');if(previewTools)previewTools.hidden=true;}
      URL.revokeObjectURL(generatedObjectUrl);
      generatedObjectUrl='';
    }
    if(downloadBtn)downloadBtn.style.display='none';
    if(timedOut){
      const message='AI image generation timed out after 120 seconds. The API did not return a completed image. Please retry.';
      status.textContent='AI image generation failed: '+message;
      showAiGenerationError(message);
    }else if(error?.name==='AbortError'){
      addPusoaiNotification('error','AI generation canceled','Your image generation request was canceled.');
      status.textContent='AI image generation canceled.';
      if(errorPanel)errorPanel.hidden=true;
    }else{
      const message=error?.message||'Please check the AI service setup and try again.';
      addPusoaiNotification('error','AI generation failed',message);
      console.error('AI image generation failed:',error);
      status.textContent='AI image generation failed: '+message;
      showAiGenerationError(message);
    }
  }finally{
    if(timeoutId)clearTimeout(timeoutId);
    if(aiGenerationController===controller)aiGenerationController=null;
    if(btn){btn.disabled=false;btn.textContent=oldLabel;}
    if(fileInput)fileInput.disabled=false;
    if(cancelBtn){cancelBtn.style.display='none';cancelBtn.disabled=false;}
    if(!succeeded)document.body.classList.remove('ai-gen-lock');
  }
}

function createCommunityUploadAbortError(){
  const error=new Error('Community photo upload canceled.');
  error.name='AbortError';
  return error;
}
async function uploadCommunitySubmissionFile(file,path,signal,onProgress){
  if(!sbClient)throw new Error('Supabase is unavailable. Refresh and try again.');
  const {data:authData,error:authError}=await sbClient.auth.getSession();
  if(authError)throw authError;
  if(signal?.aborted)throw createCommunityUploadAbortError();
  const accessToken=authData?.session?.access_token||SUPABASE_PUBLISHABLE_KEY;
  const encodedPath=String(path).split('/').map(part=>encodeURIComponent(part)).join('/');
  const url=SUPABASE_URL.replace(/\/$/,'')+'/storage/v1/object/'+
    encodeURIComponent(SUBMISSIONS_BUCKET)+'/'+encodedPath;
  return await new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    let settled=false;
    let abortHandler=null;
    const cleanup=()=>{
      if(signal&&abortHandler)signal.removeEventListener('abort',abortHandler);
    };
    const finish=(callback,value)=>{
      if(settled)return;
      settled=true;
      cleanup();
      callback(value);
    };
    xhr.open('POST',url,true);
    xhr.setRequestHeader('apikey',SUPABASE_PUBLISHABLE_KEY);
    xhr.setRequestHeader('Authorization','Bearer '+accessToken);
    xhr.setRequestHeader('cache-control','max-age=3600');
    xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');
    xhr.setRequestHeader('x-upsert','false');
    xhr.upload.addEventListener('progress',event=>{
      if(event.lengthComputable&&typeof onProgress==='function'){
        onProgress(Math.max(0,Math.min(100,Math.round(event.loaded/event.total*100))));
      }
    });
    xhr.addEventListener('load',()=>{
      let result={};
      try{result=JSON.parse(xhr.responseText||'{}')}catch(_error){}
      if(xhr.status>=200&&xhr.status<300){
        finish(resolve,result);
      }else{
        const message=String(result?.message||result?.error||result?.statusText||'Storage upload failed with HTTP '+xhr.status+'.');
        finish(reject,new Error(message));
      }
    });
    xhr.addEventListener('error',()=>finish(reject,new Error('Network error while uploading your photo. Check your connection and try again.')));
    xhr.addEventListener('abort',()=>finish(reject,createCommunityUploadAbortError()));
    if(signal){
      abortHandler=()=>xhr.abort();
      signal.addEventListener('abort',abortHandler,{once:true});
      if(signal.aborted){
        finish(reject,createCommunityUploadAbortError());
        return;
      }
    }
    xhr.send(file);
  });
}

async function submitUserPhoto(event){
  event.preventDefault();
  const file=generatedImageFile||document.getElementById('userPhotoFile')?.files?.[0];
  const promptText=document.getElementById('userPhotoPrompt')?.value.trim()||'';
  const btn=document.getElementById('submitUserPhoto');
  const status=document.getElementById('userPhotoStatus');
  const cancelBtn=document.getElementById('cancelPhotoUpload');
  const clearBtn=document.getElementById('resetUserPhoto');
  if(uploadInProgress)return;
  if(!CLOUD_ENABLED||!sbClient){status.textContent='Cloud uploads are not configured. Please try again later or contact the site owner.';return;}
  if(!file){status.textContent='Please choose a photo first.';return;}
  if(!file.type.startsWith('image/')){status.textContent='Only image files are accepted.';return;}
  if(file.size>10*1024*1024){status.textContent='Image must be 10 MB or smaller.';return;}
  if(promptText.length<5||promptText.length>1500){status.textContent='Please enter a prompt/description between 5 and 1,500 characters.';return;}

  const controller=new AbortController();
  communityUploadController=controller;
  uploadInProgress=true;
  uploadCancelRequested=false;
  btn.disabled=true;
  const oldLabel=btn.textContent;
  btn.textContent='Submitting…';
  if(cancelBtn){cancelBtn.style.display='inline-flex';cancelBtn.disabled=false;}
  if(clearBtn)clearBtn.disabled=true;
  status.textContent='Uploading your photo securely…';

  const id=uid();
  const path='submissions/'+id+'.'+fileExtension(file);
  let fileUploaded=false;
  let rowCreated=false;
  try{
    await uploadCommunitySubmissionFile(file,path,controller.signal,percent=>{
      if(!uploadCancelRequested)status.textContent='Uploading your photo securely… '+percent+'%';
    });
    fileUploaded=true;

    if(uploadCancelRequested||controller.signal.aborted){
      status.textContent='Upload canceled before review submission. Checking private-file cleanup…';
      try{
        const {error:cleanupError}=await sbClient.storage.from(SUBMISSIONS_BUCKET).remove([path]);
        if(cleanupError)throw cleanupError;
        status.textContent='Upload canceled. The private file was cleaned up; no review submission was created.';
      }catch(cleanupError){
        console.warn('Canceled community upload cleanup may need owner attention:',cleanupError);
        status.textContent='Upload canceled. No review submission was created, but the owner may need to remove the completed private file.';
      }
      return;
    }

    // The file transfer is complete. Hide Cancel while the short review-row insert runs.
    if(cancelBtn){cancelBtn.style.display='none';cancelBtn.disabled=true;}
    status.textContent='Photo uploaded. Adding it to the owner review queue…';
    const payload={id,submitter_name:'Anonymous',prompt:promptText,storage_path:path,created:Date.now(),status:'pending',media_type:'image'};
    const {error:rowError}=await sbClient.from(SUBMISSIONS_TABLE).insert(payload);
    if(rowError)throw new Error(uploadErrorMessage(rowError,'community submission'));
    rowCreated=true;
    document.getElementById('userPhotoForm').reset();
    setTimeout(()=>{if(!uploadInProgress)status.textContent='Thank you! Your photo and prompt were submitted for owner review. It will appear in the public gallery only if approved.';},0);
    toast('Photo submitted for review');
  }catch(error){
    const canceled=uploadCancelRequested||controller.signal.aborted||error?.name==='AbortError';
    console.error('Public photo submission failed:',error);
    if(rowCreated){
      try{await sbClient.from(SUBMISSIONS_TABLE).delete().eq('id',id);}
      catch(cleanupError){console.warn('Could not remove submission row after upload failure:',cleanupError);}
    }
    let privateFileCleanupFailed=false;
    // Try cleanup after cancellation too: the server may have completed the object
    // just before the browser received the abort event. Anonymous DELETE may be denied.
    if(fileUploaded||canceled){
      try{
        const {error:cleanupError}=await sbClient.storage.from(SUBMISSIONS_BUCKET).remove([path]);
        if(cleanupError)throw cleanupError;
      }catch(cleanupError){
        privateFileCleanupFailed=true;
        console.warn('Could not confirm private submission-file cleanup:',cleanupError);
      }
    }
    if(canceled){
      status.textContent=privateFileCleanupFailed
        ?'Upload canceled. No review submission was created; the owner may need to remove a completed private file.'
        :'Upload canceled. The transfer was stopped and no review submission was created.';
    }else{
      status.textContent='Submission failed: '+uploadErrorMessage(error,'community submission');
    }
  }finally{
    if(communityUploadController===controller)communityUploadController=null;
    uploadInProgress=false;
    uploadCancelRequested=false;
    if(cancelBtn){cancelBtn.style.display='none';cancelBtn.disabled=false;}
    if(clearBtn)clearBtn.disabled=false;
    btn.disabled=false;
    btn.textContent=oldLabel;
  }
}


const PUSOAI_NOTIFICATIONS_KEY='pusoai_notifications_v1';
const PUSOAI_NOTIFICATION_RETENTION_MS=5*24*60*60*1000;
const PUSOAI_NOTIFICATION_MAX_ITEMS=5;
let pusoaiNotifications=[];
function prunePusoaiNotifications(){
  const cutoff=Date.now()-PUSOAI_NOTIFICATION_RETENTION_MS;
  const previousCount=pusoaiNotifications.length;
  pusoaiNotifications=pusoaiNotifications.filter(item=>{
    const createdAt=Number(item&&item.createdAt);
    return Number.isFinite(createdAt)&&createdAt>cutoff;
  }).slice(0,PUSOAI_NOTIFICATION_MAX_ITEMS);
  return pusoaiNotifications.length!==previousCount;
}
function loadPusoaiNotifications(){
  try{
    const saved=JSON.parse(storageGet(PUSOAI_NOTIFICATIONS_KEY)||storageGet(PUSOAI_NOTIFICATIONS_KEY,'session')||'[]');
    pusoaiNotifications=Array.isArray(saved)?saved:[];
  }catch(_error){pusoaiNotifications=[];}
  prunePusoaiNotifications();
  savePusoaiNotifications();
}
function savePusoaiNotifications(){
  prunePusoaiNotifications();
  const serialized=JSON.stringify(pusoaiNotifications.slice(0,PUSOAI_NOTIFICATION_MAX_ITEMS));
  // Fall back to tab-session storage when local storage is blocked or full.
  // This keeps the bell functional without pretending that private-mode data
  // will sync to other tabs or devices.
  if(!storageSet(PUSOAI_NOTIFICATIONS_KEY,serialized)){
    storageSet(PUSOAI_NOTIFICATIONS_KEY,serialized,'session');
  }else{
    storageRemove(PUSOAI_NOTIFICATIONS_KEY,'session');
  }
}
function renderPusoaiNotifications(){
  if(prunePusoaiNotifications())savePusoaiNotifications();
  const list=document.getElementById('pgNotificationList'),badge=document.getElementById('pgNotificationCount');
  if(!list||!badge)return;
  const unread=pusoaiNotifications.filter(item=>!item.read).length;
  badge.textContent=unread>99?'99+':String(unread);badge.classList.toggle('visible',unread>0);
  badge.setAttribute('aria-label',unread+' unread notifications');
  if(!pusoaiNotifications.length){list.innerHTML='<div class="pg-notification-empty">🔔<br><br>You’re all caught up.<br>New activity will appear here.</div>';return;}
  const icons={ai:'✨',error:'⚠️',photo:'🖼️',like:'❤️',comment:'💬',update:'📢'};
  list.innerHTML=pusoaiNotifications.map(item=>'<article class="pg-notification-item '+(item.read?'':'unread')+'" data-notice-id="'+esc(item.id)+'" role="button" tabindex="0"><span class="pg-notification-symbol">'+(icons[item.type]||'🔔')+'</span><div class="pg-notification-copy"><b>'+esc(item.title)+'</b><span>'+esc(item.message)+'</span><time>'+esc(new Date(item.createdAt).toLocaleString())+'</time></div></article>').join('');
  list.querySelectorAll('[data-notice-id]').forEach(el=>{const open=()=>{const item=pusoaiNotifications.find(x=>x.id===el.dataset.noticeId);if(item&&!item.read){item.read=true;savePusoaiNotifications();renderPusoaiNotifications();}};el.addEventListener('click',open);el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});});
}
function addPusoaiNotification(type,title,message,options={}){
  const item={id:'notice_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7),type,title,message:String(message||'').slice(0,220),createdAt:Date.now(),read:false};
  pusoaiNotifications.unshift(item);pusoaiNotifications=pusoaiNotifications.slice(0,PUSOAI_NOTIFICATION_MAX_ITEMS);savePusoaiNotifications();renderPusoaiNotifications();
  if(options.browserAlert&&'Notification'in window&&Notification.permission==='granted'){try{new Notification(title,{body:item.message,icon:'/favicon.ico'});}catch(_error){}}
}
function setupPusoaiNotificationCenter(){
  const bell=document.getElementById('pgNotifications');
  const panel=document.getElementById('pgNotificationPanel');
  const list=document.getElementById('pgNotificationList');
  const readAllButton=document.getElementById('pgNotificationReadAll');
  const closeButton=document.getElementById('pgNotificationClose');
  if(!bell||!panel||!list)return;

  // Move the panel out of the sticky header. Backdrop-filter on the header
  // creates a containing/stacking context that can trap fixed popovers.
  if(panel.parentElement!==document.body)document.body.appendChild(panel);
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','PusoAI notifications');

  const normalizeItems=value=>{
    if(!Array.isArray(value))return [];
    return value.filter(item=>item&&typeof item==='object'
      &&typeof item.id==='string'&&item.id.length>0
      &&Number.isFinite(Number(item.createdAt))
      &&typeof item.title==='string'&&typeof item.message==='string')
      .map(item=>({
        id:item.id.slice(0,100),
        type:String(item.type||'update').slice(0,30),
        title:item.title.slice(0,100),
        message:item.message.slice(0,220),
        createdAt:Number(item.createdAt),
        read:item.read===true
      }));
  };

  const syncFromStorage=raw=>{
    let parsed=[];
    try{parsed=JSON.parse(raw||'[]');}
    catch(_error){parsed=[];}
    const normalized=normalizeItems(parsed);
    const changed=JSON.stringify(parsed)!==JSON.stringify(normalized);
    pusoaiNotifications=normalized;
    const expired=prunePusoaiNotifications();
    if(changed||expired)savePusoaiNotifications();
    renderPusoaiNotifications();
  };

  try{
    syncFromStorage(storageGet(PUSOAI_NOTIFICATIONS_KEY)||storageGet(PUSOAI_NOTIFICATIONS_KEY,'session')||'[]');
  }catch(error){console.error('PusoAI notification initial load error:',error);}

  if(document.documentElement.dataset.pusoaiNoticeExpiryTimer!=='ready'){
    document.documentElement.dataset.pusoaiNoticeExpiryTimer='ready';
    window.setInterval(()=>{
      if(prunePusoaiNotifications()){
        savePusoaiNotifications();
        try{renderPusoaiNotifications();}
        catch(error){console.error('PusoAI notification expiry error:',error);}
      }
    },60*1000);
  }

  if(bell.dataset.notificationBound==='ready')return;
  bell.dataset.notificationBound='ready';

  const closePanel=({returnFocus=false}={})=>{
    panel.hidden=true;
    panel.setAttribute('hidden','');
    bell.setAttribute('aria-expanded','false');
    if(returnFocus)bell.focus({preventScroll:true});
  };
  const openPanel=()=>{
    panel.hidden=false;
    panel.removeAttribute('hidden');
    bell.setAttribute('aria-expanded','true');
    renderPusoaiNotifications();
  };
  const togglePanel=()=>{
    if(panel.hidden)openPanel();
    else closePanel();
  };

  // Bind the click directly to the actual button. Do not depend on document
  // capture delegation; SVG icon taps and mobile touch-generated clicks bubble
  // to this native button listener consistently.
  bell.addEventListener('click',event=>{
    event.preventDefault();
    togglePanel();
  });
  closeButton?.addEventListener('click',event=>{
    event.preventDefault();
    closePanel({returnFocus:true});
  });
  readAllButton?.addEventListener('click',event=>{
    event.preventDefault();
    pusoaiNotifications.forEach(item=>{item.read=true;});
    savePusoaiNotifications();
    renderPusoaiNotifications();
  });

  list.addEventListener('click',event=>{
    const target=event.target instanceof Element?event.target:null;
    const row=target?.closest('[data-notice-id]');
    if(!row)return;
    const item=pusoaiNotifications.find(entry=>entry.id===row.dataset.noticeId);
    if(!item||item.read)return;
    item.read=true;
    savePusoaiNotifications();
    renderPusoaiNotifications();
  });
  list.addEventListener('keydown',event=>{
    if(event.key!=='Enter'&&event.key!==' ')return;
    const target=event.target instanceof Element?event.target:null;
    const row=target?.closest('[data-notice-id]');
    if(!row)return;
    event.preventDefault();
    const item=pusoaiNotifications.find(entry=>entry.id===row.dataset.noticeId);
    if(!item||item.read)return;
    item.read=true;
    savePusoaiNotifications();
    renderPusoaiNotifications();
  });

  // Close only when a click lands outside both the bell and the portaled panel.
  document.addEventListener('click',event=>{
    const target=event.target;
    if(target&&typeof target.nodeType==='number'
      &&(bell.contains(target)||panel.contains(target)))return;
    closePanel();
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!panel.hidden)closePanel({returnFocus:true});
  });

  // Keep separate tabs in the same browser in sync through localStorage events.
  window.addEventListener('storage',event=>{
    if(event.key!==PUSOAI_NOTIFICATIONS_KEY&&event.key!==null)return;
    syncFromStorage(event.newValue);
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'){
      syncFromStorage(storageGet(PUSOAI_NOTIFICATIONS_KEY)||storageGet(PUSOAI_NOTIFICATIONS_KEY,'session')||'[]');
    }
  });
}

function setupPublic(){setupPusoaiNotificationCenter();document.getElementById('searchBtn').onclick=()=>{const latest=document.querySelector('#filterChips .chip[data-mode="latest"]');if(latest)latest.click();else renderGallery('All',document.getElementById('searchInput').value,'latest')};document.getElementById('searchInput').oninput=e=>renderGallery(document.querySelector('.chip.active')?.dataset.cat||'All',e.target.value,document.querySelector('.chip.active')?.dataset.mode||'latest');document.getElementById('heroSearch').onclick=()=>{document.getElementById('searchInput').focus();location.hash='explore'};document.getElementById('mobileSearch').onclick=()=>{location.hash='explore';setTimeout(()=>document.getElementById('searchInput').focus(),100)};document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>location.hash=b.dataset.nav);const themeBtn=document.getElementById('themeBtn');const syncThemeButton=()=>{const isLight=document.body.classList.contains('light');themeBtn.textContent=isLight?'☾':'☀';themeBtn.title=isLight?'Switch to dark mode':'Switch to light mode';themeBtn.setAttribute('aria-label',themeBtn.title)};themeBtn.onclick=()=>{document.body.classList.toggle('light');storageSet('pg_theme',document.body.classList.contains('light')?'light':'dark');syncThemeButton()};// Keep PusoAI's dark-blue appearance as the first-visit default. Respect an explicit saved light preference.
if(storageGet('pg_theme')==='light')document.body.classList.add('light');else document.body.classList.remove('light');syncThemeButton();document.getElementById('closePhoto').onclick=closePhoto;document.getElementById('photoModal').onclick=e=>{if(e.target.id==='photoModal')closePhoto()};
const submissionPreviewModal=document.getElementById('submissionPreviewModal');
const closeSubmissionPreview=()=>{submissionPreviewModal?.classList.add('hidden');const image=document.getElementById('submissionPreviewImage');if(image)image.removeAttribute('src')};
document.getElementById('closeSubmissionPreview')?.addEventListener('click',closeSubmissionPreview);
submissionPreviewModal?.addEventListener('click',e=>{if(e.target===submissionPreviewModal)closeSubmissionPreview()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&submissionPreviewModal&&!submissionPreviewModal.classList.contains('hidden'))closeSubmissionPreview()});document.getElementById('prevPhoto').onclick=()=>{currentIndex=(currentIndex-1+currentList.length)%currentList.length;showModal()};document.getElementById('nextPhoto').onclick=()=>{currentIndex=(currentIndex+1)%currentList.length;showModal()};document.getElementById('modalShare').onclick=()=>document.getElementById('shareMenu').classList.toggle('hidden');document.getElementById('modalCopy').onclick=async()=>{const p=currentList[currentIndex];if(!p)return;const url=location.href.split('#')[0]+'#photo='+encodeURIComponent(p.id);try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(url);else{const a=document.createElement('textarea');a.value=url;a.style.position='fixed';a.style.opacity='0';document.body.appendChild(a);a.select();const ok=document.execCommand('copy');a.remove();if(!ok)throw new Error('Clipboard unavailable')}toast('Link copied!')}catch(e){toast('Could not copy link. Check browser permission.')}};document.getElementById('modalCopyCaption').onclick=async()=>{
  const button=document.getElementById('modalCopyCaption');
  const captionElement=document.getElementById('modalCaption');
  // Copy the exact full text shown in the caption box, including line breaks.
  const caption=String(captionElement?.textContent??'').replace(/\r\n/g,'\n');
  if(!caption.trim())return toast('No caption available to copy.');
  const originalLabel=button.textContent;
  button.disabled=true;
  try{
    let copied=false;
    if(navigator.clipboard?.writeText&&window.isSecureContext){
      try{
        await navigator.clipboard.writeText(caption);
        copied=true;
      }catch(clipboardError){
        console.warn('Clipboard API failed; trying full-text selection fallback:',clipboardError);
      }
    }
    if(!copied){
      const area=document.createElement('textarea');
      area.value=caption;
      area.readOnly=true;
      area.setAttribute('aria-hidden','true');
      area.style.position='fixed';
      area.style.left='-9999px';
      area.style.top='0';
      area.style.width='1px';
      area.style.height='1px';
      area.style.opacity='0';
      try{
        document.body.appendChild(area);
        area.focus({preventScroll:true});
        area.select();
        area.setSelectionRange(0,area.value.length);
        copied=document.execCommand('copy');
      }finally{
        area.remove();
      }
    }
    if(!copied)throw new Error('Clipboard unavailable');
    button.textContent='Copied!';
    toast('Full caption copied ('+caption.length+' characters).');
  }catch(error){
    console.warn('Full caption copy failed:',error);
    toast('Could not copy the full caption. Check browser permission and try again.');
  }finally{
    button.disabled=false;
    window.setTimeout(()=>{button.textContent=originalLabel;},1600);
  }
};document.getElementById('fullscreenPhoto').onclick=togglePhotoFullscreen;document.addEventListener('fullscreenchange',syncFullscreenButton);document.addEventListener('webkitfullscreenchange',syncFullscreenButton);document.getElementById('modalDownload').onclick=downloadPhoto;document.getElementById('modalReport').onclick=reportCurrent;document.getElementById('commentName').value=visitor.userName||'Anonymous';document.getElementById('commentName').onchange=e=>{visitor.userName=e.target.value.trim().slice(0,40)||'Anonymous';saveVisitor()};document.getElementById('commentSend').onclick=addComment;document.getElementById('commentInput').onkeydown=e=>{if(e.key==='Enter')addComment()};const adminBtn=document.getElementById('adminOpen');const updateOwnerAdminVisibility=()=>{const ownerRoute=location.hash.toLowerCase()==='#owner';const owner=isAdmin();adminBtn.style.display=owner&&ownerRoute?'inline-block':'none';const loginModal=document.getElementById('login');if(owner)loginModal.classList.remove('open');else if(ownerRoute)loginModal.classList.add('open');else loginModal.classList.remove('open')};updateOwnerAdminVisibility();window.addEventListener('hashchange',updateOwnerAdminVisibility);adminBtn.onclick=()=>{if(isAdmin())openAdmin();else document.getElementById('login').classList.add('open')};document.getElementById('loginCancel').onclick=()=>{document.getElementById('login').classList.remove('open');if(location.hash.toLowerCase()==='#owner')history.replaceState(history.state,'',location.pathname+location.search);adminBtn.style.display='none'};document.getElementById('loginSubmit').onclick=login;document.getElementById('adminPass').onkeydown=e=>{if(e.key==='Enter')login()};document.getElementById('showPassword').onclick=()=>{const i=document.getElementById('adminPass');const b=document.getElementById('showPassword');const show=i.type==='password';i.type=show?'text':'password';b.textContent=show?'Hide':'Show'};document.addEventListener('keydown',e=>{if(e.key==='Escape'){closePhoto();document.getElementById('login').classList.remove('open')}})}
async function login(){
  const u=document.getElementById('adminUser').value.trim().toLowerCase();
  const password=document.getElementById('adminPass').value;
  const err=document.getElementById('loginError');
  err.textContent='';
  if(!CLOUD_ENABLED||!sbClient){err.textContent='Cloud admin login is not configured. Check the Supabase URL, publishable key, and internet connection.';return;}
  if(!u||!password){err.textContent='Enter owner email and password.';return;}
  try{
    const {data:authData,error}=await sbClient.auth.signInWithPassword({email:u,password});
    if(error){err.textContent=error.message||'Login failed.';return;}
    const signedInEmail=String(authData?.user?.email||authData?.session?.user?.email||'').toLowerCase();
    if(signedInEmail!==OWNER_EMAIL){
      await sbClient.auth.signOut();
      cloudSession=null;
      err.textContent='This account is not the configured website owner account.';
      return;
    }
    cloudSession=authData.session;
    // Start a fixed 10-minute owner session. Refreshing the page does not extend it.
    storageSet(ADMIN_LOGIN_AT,String(Date.now()),'session');
    scheduleAdminAutoLogout();
    window.dispatchEvent(new Event('hashchange'));
    document.getElementById('login').classList.remove('open');
    openAdmin();
  }catch(error){
    console.error('Admin login failed:',error);
    err.textContent='Login could not complete. Check your internet connection and Supabase Auth settings.';
  }
}

let pusoaiAdminCssPromise=null;
let adminOpenAttempt=0;
function ensurePusoaiAdminCss(){
  const existing=document.getElementById('pusoai-admin-ui-css');
  if(existing?.dataset.loaded==='true')return Promise.resolve();
  if(pusoaiAdminCssPromise)return pusoaiAdminCssPromise;
  pusoaiAdminCssPromise=new Promise((resolve,reject)=>{
    const link=document.createElement('link');
    link.id='pusoai-admin-ui-css';
    link.rel='stylesheet';
    link.href='/admin-bundle.css?v=20261129-admin-bundle-v1';
    link.onload=()=>{link.dataset.loaded='true';resolve()};
    link.onerror=()=>{
      link.remove();
      reject(new Error('The admin stylesheet could not be loaded.'));
    };
    document.head.appendChild(link);
  }).catch(error=>{
    pusoaiAdminCssPromise=null;
    throw error;
  });
  return pusoaiAdminCssPromise;
}
function openAdmin(){
  if(!requireAdmin())return document.getElementById('login').classList.add('open');
  const attempt=++adminOpenAttempt;
  const panel=document.getElementById('adminPanel');
  panel.setAttribute('aria-busy','true');
  void ensurePusoaiAdminCss().then(()=>{
    if(attempt!==adminOpenAttempt)return;
    panel.removeAttribute('aria-busy');
    if(!requireAdmin())return;
    panel.classList.add('open');
    startAnalyticsTrafficLiveUpdates();
    populateAdmin();
    void fetchTrafficAnalytics(true);
  }).catch(error=>{
    if(attempt!==adminOpenAttempt)return;
    panel.removeAttribute('aria-busy');
    console.error('Admin stylesheet load failed:',error);
    toast('Admin panel could not load its styles. Please refresh and try again.');
  });
}
function closeAdmin(){
  adminOpenAttempt++;
  const panel=document.getElementById('adminPanel');
  panel.removeAttribute('aria-busy');
  panel.classList.remove('open');
  stopAnalyticsTrafficLiveUpdates();
}
function clearAdminAutoLogoutTimer(){if(adminAutoLogoutTimer!==null){clearTimeout(adminAutoLogoutTimer);adminAutoLogoutTimer=null;}}
function scheduleAdminAutoLogout(){
  clearAdminAutoLogoutTimer();
  if(!isAdmin())return;
  const now=Date.now();
  let loginAt=Number(storageGet(ADMIN_LOGIN_AT,'session')||0);
  // For an existing authenticated owner session during the first visit after this update,
  // start the 10-minute timer now. Thereafter reloads preserve the original login time.
  if(!Number.isFinite(loginAt)||loginAt<=0||loginAt>now+5000){loginAt=now;storageSet(ADMIN_LOGIN_AT,String(loginAt),'session');}
  const remaining=ADMIN_SESSION_TIMEOUT_MS-(now-loginAt);
  if(remaining<=0){void expireAdminSession();return;}
  adminAutoLogoutTimer=setTimeout(()=>{adminAutoLogoutTimer=null;void expireAdminSession();},remaining);
}
async function expireAdminSession(){
  clearAdminAutoLogoutTimer();
  storageRemove(ADMIN_LOGIN_AT,'session');
  storageRemove(ADMIN_SESSION,'session');
  try{if(CLOUD_ENABLED&&sbClient)await sbClient.auth.signOut();}catch(error){console.warn('Automatic admin sign-out failed:',error);}
  cloudSession=null;
  closeAdmin();
  // Keep the #owner route so the expired session can immediately be re-authenticated.
  window.dispatchEvent(new Event('hashchange'));
  if(location.hash.toLowerCase()==='#owner')document.getElementById('login')?.classList.add('open');
  toast('Admin session expired after 10 minutes. Please log in again.');
}
function isAdmin(){
  if(!(CLOUD_ENABLED&&sbClient&&cloudSession&&String(cloudSession.user?.email||'').toLowerCase()===OWNER_EMAIL))return false;
  let loginAt=Number(storageGet(ADMIN_LOGIN_AT,'session')||0);
  if(!Number.isFinite(loginAt)||loginAt<=0||loginAt>Date.now()+5000){
    loginAt=Date.now();
    storageSet(ADMIN_LOGIN_AT,String(loginAt),'session');
  }
  if(Date.now()-loginAt>=ADMIN_SESSION_TIMEOUT_MS){
    if(!isAdmin.expiring){
      isAdmin.expiring=true;
      void expireAdminSession().finally(()=>{isAdmin.expiring=false;});
    }
    return false;
  }
  return true;
}
function requireAdmin(){return isAdmin()}
function populateAdmin(){updateStats();renderAnalyticsDashboard()}
function populateAdminSettingsForm(){const s=normalizeSiteSettings(data.settings);document.getElementById('siteName').value=s.siteName;document.getElementById('siteEmail').value=s.email;document.getElementById('siteHero').value=s.hero;document.getElementById('adsenseEnabled').checked=s.adsenseEnabled;document.getElementById('adsterraEnabled').checked=s.adsterraEnabled;document.getElementById('adsensePublisher').value=s.adsensePublisher;document.getElementById('adsenseSlot').value=s.adsenseSlot;document.getElementById('customCss').value=s.customCss;document.getElementById('textAnimation').checked=s.textAnimation;if(sharedSettingsLoadError)setSharedSettingsStatus(sharedSettingsLoadError,true);else setSharedSettingsStatus('Settings are synchronized with Supabase. Changes are shared with visitors.')}
function populateAdminTab(tab){if(!requireAdmin())return;switch(tab){case'dashboard':updateStats();renderAnalyticsDashboard();void fetchTrafficAnalytics(true);break;case'upload':fillCatSelect();break;case'photos':renderAdminPhotos();break;case'categories':renderAdminCats();break;case'reports':void renderReports();break;case'comments':void renderAdminComments();break;case'submissions':void renderUserSubmissions();break;case'users':renderUsersTraffic();void fetchTrafficAnalytics(true);break;case'settings':populateAdminSettingsForm();void refreshApiStatusMonitor();break;case'cloudflare-ai':break;}}
function fillCatSelect(){document.getElementById('photoCategory').innerHTML=categories.map(c=>`<option>${esc(c)}</option>`).join('')}
function clearPhotoEditPreview(){
  const box=document.getElementById('photoEditCurrent');
  const preview=document.getElementById('photoEditCurrentPreview');
  if(preview)preview.replaceChildren();
  if(box)box.hidden=true;
  const title=document.getElementById('photoEditCurrentTitle');
  const type=document.getElementById('photoEditCurrentType');
  const hint=document.getElementById('photoEditCurrentHint');
  if(title)title.textContent='Current media';
  if(type)type.textContent='';
  if(hint)hint.textContent='No new file selected. The existing media will be kept when you save.';
}
function showPhotoEditPreview(photo){
  const box=document.getElementById('photoEditCurrent');
  const preview=document.getElementById('photoEditCurrentPreview');
  const title=document.getElementById('photoEditCurrentTitle');
  const type=document.getElementById('photoEditCurrentType');
  const hint=document.getElementById('photoEditCurrentHint');
  if(!box||!preview)return;
  preview.replaceChildren();
  if(photo?.src){
    const media=photo.mediaType==='video'?document.createElement('video'):document.createElement('img');
    media.src=photo.src;
    media.alt=photo.name||'Current photo';
    if(media.tagName==='VIDEO'){media.controls=true;media.playsInline=true;media.preload='metadata';}
    else{media.loading='eager';media.decoding='async';}
    preview.appendChild(media);
  }else{
    const empty=document.createElement('span');
    empty.textContent='Current media preview is unavailable';
    preview.appendChild(empty);
  }
  if(title)title.textContent='Editing: '+(photo.name||'Untitled media');
  if(type)type.textContent=String(photo.mediaType||'image').toUpperCase();
  if(hint)hint.textContent='Existing media is kept as-is. Choose a new file above only when you want to replace it.';
  box.hidden=false;
}
function clearForm(){
  ['photoName','photoCaption','photoTags','photoOverlayText','editingId'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  const nameField=document.getElementById('photoName');if(nameField)delete nameField.dataset.autoGenerated;
  const file=document.getElementById('photoFile');if(file)file.value='';
  const category=document.getElementById('photoCategory');if(category&&category.options.length)category.selectedIndex=0;
  document.getElementById('photoDownload').checked=true;
  document.getElementById('photoFeatured').checked=false;
  document.getElementById('savePhoto').textContent='Upload Photo';
  const cancel=document.getElementById('cancelPhotoEdit');if(cancel)cancel.hidden=true;
  clearPhotoEditPreview();
}
function suggestAdminPhotoName(file=null,photo=null){
  const category=document.getElementById('photoCategory')?.value||photo?.category||'Other';
  const caption=document.getElementById('photoCaption')?.value||photo?.caption||'';
  const tags=document.getElementById('photoTags')?.value||photo?.tags||'';
  const mediaType=file?.type?.startsWith('video/')?'video':(photo?.mediaType||'image');
  const generator=window.PusoAIPhotoNameGenerator;
  if(generator&&typeof generator.generate==='function'){
    return generator.generate({fileName:file?.name||'',category,caption,tags,mediaType});
  }
  const fallback=category&&category!=='Other'?category:'Creative';
  return fallback+' '+(mediaType==='video'?'Video':'Photo');
}
function refreshAutoAdminPhotoName(){
  const nameField=document.getElementById('photoName');
  if(!nameField||nameField.dataset.autoGenerated!=='true')return;
  const file=document.getElementById('photoFile')?.files?.[0]||null;
  nameField.value=suggestAdminPhotoName(file);
}
function readFile(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file)})}
async function savePhoto(){
  if(!requireAdmin())return;
  if(CLOUD_ENABLED&&!sbClient)return toast('Cloud client unavailable. Refresh the page and try again.');
  const id=String(document.getElementById('editingId').value||'').trim();
  let p=id?photos.find(x=>String(x.id)===id):null;
  const f=document.getElementById('photoFile').files[0];
  const adminStatus=document.getElementById('adminUploadStatus');
  const saveButton=document.getElementById('savePhoto');
  if(id&&!p&&CLOUD_ENABLED&&sbClient){
    try{
      const {data:row,error}=await sbClient.from(PHOTOS_TABLE).select('*').eq('id',id).maybeSingle();
      if(error)throw error;
      if(row){p=remoteToLocalPhoto(row);photos=[p,...photos.filter(item=>String(item.id)!==id)];}
    }catch(error){
      const message=uploadErrorMessage(error,'photo edit');
      if(adminStatus)adminStatus.textContent='Could not load the selected photo: '+message;
      toast('Photo edit could not be opened: '+message);
      return;
    }
  }
  const isNew=!id;
  if(id&&!p){
    const message='The selected photo could not be found. Refresh All Photos and open Edit again. No new photo was created.';
    if(adminStatus)adminStatus.textContent=message;
    toast(message);
    return;
  }
  if(isNew&&!f)return toast('Choose a photo or video first.');
  if(f && f.type && !(f.type.startsWith('image/')||f.type.startsWith('video/')))return toast('Please choose an image or video file.');
  if(f && !f.size)return toast('The selected file is empty. Choose another file.');
  if(f && f.size > (f.type.startsWith('video/') ? 20 : 10)*1024*1024){
    const msg='File too large. Image max 10 MB; video max 20 MB.';
    if(adminStatus)adminStatus.textContent=msg;
    return toast(msg);
  }
  if(f && !['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime'].includes(f.type)){
    return toast('File type not supported. Choose JPG, PNG, WebP, GIF, AVIF, MP4, WebM or MOV.');
  }
  if(adminStatus)adminStatus.textContent=f?'Uploading '+f.name+' to Supabase Storage…':'Saving photo changes…';
  if(saveButton)saveButton.disabled=true;
  if(isNew){p={id:uid(),created:Date.now(),views:0,likes:0,downloads:0,comments:[]};photos.unshift(p)}
  const original=isNew?null:{...p,comments:Array.isArray(p.comments)?p.comments.slice():[]};
  const oldStoragePath=p.storagePath||p.storage_path||'';
  let newStoragePath='',newGalleryUrl='';
  let oldStorageCleanupFailed=false;
  let previouslyFeatured=[];
  try{
    if(f){
      if(CLOUD_ENABLED){
        const uploaded=await uploadToCloud(f,p.id);
        p.src=uploaded.galleryUrl;
        p.storagePath=uploaded.path;
        newStoragePath=uploaded.path;
        newGalleryUrl=uploaded.galleryUrl;
      }else{
        p.src=await readFile(f);
        p.storagePath='';
      }
      p.mediaType=f.type.startsWith('video/')?'video':'image';
    }
    p.mediaType=p.mediaType||'image';
    const nameField=document.getElementById('photoName');
    const enteredName=String(nameField?.value||'').trim();
    const generator=window.PusoAIPhotoNameGenerator;
    const genericName=generator&&typeof generator.isGeneric==='function'&&generator.isGeneric(enteredName);
    const shouldAutoName=!enteredName||nameField?.dataset.autoGenerated==='true'||genericName;
    p.category=document.getElementById('photoCategory').value||p.category||'Other';
    p.caption=document.getElementById('photoCaption').value.trim();
    p.tags=document.getElementById('photoTags').value.trim();
    p.name=shouldAutoName?suggestAdminPhotoName(f,p):enteredName;
    if(!p.name)p.name='Creative '+(p.mediaType==='video'?'Video':'Photo');
    if(nameField)nameField.value=p.name;
    p.overlay=document.getElementById('photoOverlayText').value.trim();
    p.overlayColor=p.overlayColor||'#ffffff';
    p.download=document.getElementById('photoDownload').checked;
    p.like=false;
    const makeFeatured=document.getElementById('photoFeatured').checked;
    // Only one photo should be the main featured hero at a time. Keep a rollback list
    // so a failed database write does not leave the cloud with multiple changed flags.
    if(makeFeatured){
      previouslyFeatured=photos.filter(other=>other.id!==p.id&&other.featured).map(other=>({id:other.id,featured:true}));
      for(const other of photos){if(other.id!==p.id&&other.featured)other.featured=false;}
    }
    p.featured=makeFeatured;
    if(CLOUD_ENABLED)await syncRemotePhoto(p);
    if(CLOUD_ENABLED&&makeFeatured){
      for(const previous of previouslyFeatured){
        const other=photos.find(item=>item.id===previous.id);
        if(other)await syncRemotePhoto(other);
      }
    }
    if(CLOUD_ENABLED&&oldStoragePath&&newStoragePath&&oldStoragePath!==newStoragePath){
      oldStorageCleanupFailed=!(await deleteCloudPhotoFiles(oldStoragePath,original?.src));
    }
    try{save()}catch(cacheError){console.warn('Local cache save failed:',cacheError)}
    clearForm();renderGallery();renderCategories();renderAdminPhotos();updateStats();updateHeroFeatured();
    if(adminStatus)adminStatus.textContent=oldStorageCleanupFailed
      ?'Media saved, but the previous Storage file could not be removed. Check Supabase Storage permissions.'
      :(isNew?'Upload successful! Your photo is now in the public gallery.':'Photo updated successfully.');
    toast(oldStorageCleanupFailed?'Media saved, but the old file remains in Storage.':'Media saved successfully');
  }catch(err){
    console.error('Photo upload/save failed:',err);
    if(newStoragePath)await deleteCloudPhotoFiles(newStoragePath,newGalleryUrl);
    if(makeArray(previouslyFeatured).length){
      for(const previous of previouslyFeatured){const other=photos.find(item=>item.id===previous.id);if(other)other.featured=true;}
    }
    if(CLOUD_ENABLED&&sbClient){
      if(isNew){try{await sbClient.from(PHOTOS_TABLE).delete().eq('id',p.id)}catch(rollbackError){console.warn('Failed to roll back new photo row:',rollbackError)}}
      else if(original){Object.assign(p,original);try{await syncRemotePhoto(p)}catch(rollbackError){console.warn('Failed to restore photo row:',rollbackError)}}
      for(const previous of previouslyFeatured){const other=photos.find(item=>item.id===previous.id);if(other){try{await syncRemotePhoto(other)}catch(rollbackError){console.warn('Failed to restore featured flag:',rollbackError)}}}
    }
    if(isNew)photos=photos.filter(x=>x.id!==p.id);
    else if(original)Object.assign(p,original);
    try{save()}catch(cacheError){console.warn(cacheError)}
    const friendly=uploadErrorMessage(err,'owner gallery');
    if(adminStatus)adminStatus.textContent='Upload failed: '+friendly;
    toast('Upload failed: '+friendly);
  }finally{
    if(saveButton)saveButton.disabled=false;
  }
}
function makeArray(value){return Array.isArray(value)?value:[]}

async function editPhoto(id){
  if(!requireAdmin())return toast('Admin sign-in is required to edit photos.');
  const photoId=String(id??'').trim();
  if(!photoId)return toast('Photo ID is missing.');
  let photo=photos.find(item=>String(item.id)===photoId);
  if(!photo&&CLOUD_ENABLED&&sbClient){
    try{
      const {data:row,error}=await sbClient.from(PHOTOS_TABLE).select('*').eq('id',photoId).maybeSingle();
      if(error)throw error;
      if(row){
        photo=remoteToLocalPhoto(row);
        photos=[photo,...photos.filter(item=>String(item.id)!==photoId)];
      }
    }catch(error){
      const message=uploadErrorMessage(error,'photo edit');
      document.getElementById('adminUploadStatus').textContent='Could not load photo: '+message;
      return toast('Could not open photo for editing: '+message);
    }
  }
  if(!photo)return toast('Photo not found. Refresh All Photos and try again.');
  const uploadTab=document.querySelector('.menu button[data-tab="upload"]');
  if(uploadTab)uploadTab.click();
  fillCatSelect();
  const categorySelect=document.getElementById('photoCategory');
  if(photo.category&&!Array.from(categorySelect.options).some(option=>option.value===photo.category)){
    const option=document.createElement('option');
    option.value=photo.category;option.textContent=photo.category;
    categorySelect.appendChild(option);
  }
  document.getElementById('editingId').value=photoId;
  const photoNameField=document.getElementById('photoName');
  photoNameField.value=photo.name||'';
  const photoNameGenerator=window.PusoAIPhotoNameGenerator;
  if(photoNameGenerator&&typeof photoNameGenerator.isGeneric==='function'&&photoNameGenerator.isGeneric(photoNameField.value)){
    photoNameField.dataset.autoGenerated='true';
  }else{
    delete photoNameField.dataset.autoGenerated;
  }
  categorySelect.value=photo.category||'Other';
  document.getElementById('photoCaption').value=photo.caption||'';
  document.getElementById('photoTags').value=photo.tags||'';
  document.getElementById('photoOverlayText').value=photo.overlay||'';
  document.getElementById('photoDownload').checked=photo.download!==false;
  document.getElementById('photoFeatured').checked=!!photo.featured;
  document.getElementById('savePhoto').textContent='Save Changes';
  document.getElementById('photoFile').value='';
  const cancel=document.getElementById('cancelPhotoEdit');if(cancel)cancel.hidden=false;
  showPhotoEditPreview(photo);
  const status=document.getElementById('adminUploadStatus');
  if(status)status.textContent='Editing existing '+String(photo.mediaType||'image').toUpperCase()+'. A new file is optional; without one the current media will be kept.';
  document.getElementById('photoName').focus();
}
async function deletePhoto(id){
  if(!requireAdmin())return;
  if(!confirm('Delete this photo/video and all its comments?'))return;
  const p=photos.find(x=>x.id===id);
  let storageCleanupFailed=false;
  try{
    if(CLOUD_ENABLED){
      if(!sbClient)throw new Error('Cloud client unavailable. Refresh the page and try again.');
      // The setup SQL defines ON DELETE CASCADE for comments, reports and likes.
      // Delete the parent row once so related data is removed atomically by PostgreSQL.
      const {data:deletedRow,error}=await sbClient.from(PHOTOS_TABLE)
        .delete().eq('id',id).select('id').maybeSingle();
      if(error)throw error;
      if(!deletedRow)throw new Error('No photo row was deleted. Check the photo ID and owner permissions.');
      const storagePath=p?.storagePath||p?.storage_path||'';
      if(storagePath&&!await deleteCloudPhotoFiles(storagePath,p?.src))storageCleanupFailed=true;
    }
    photos=photos.filter(item=>item.id!==id);
    sharedComments=sharedComments.filter(comment=>comment.photoId!==String(id));
    visitor.likes=visitor.likes.filter(x=>x!==id);
    if(currentList.some(x=>x.id===id))closePhoto();
    save();saveVisitor();renderGallery();renderCategories();renderAdminPhotos();await renderAdminComments();updateStats();updateHeroFeatured();
    toast(storageCleanupFailed?'Photo/video removed from the gallery, but its Storage file could not be deleted. Check Supabase Storage permissions.':'Photo/video and its comments deleted');
  }catch(error){
    console.error('Photo delete failed:',error);
    toast('Delete failed: '+(error?.message||'Check Supabase permissions and try again.'));
  }
}

function populateAdminPhotoFilters(){
  const select=document.getElementById('adminPhotoCategoryFilter');
  if(!select)return;
  const current=select.value;
  const available=Array.from(new Set([
    ...categories,
    ...photos.map(photo=>String(photo.category||'Other').trim()).filter(Boolean)
  ])).sort((a,b)=>a.localeCompare(b));
  select.innerHTML='<option value="">All categories</option>'+available.map(category=>'<option value="'+esc(category)+'">'+esc(category)+'</option>').join('');
  select.value=available.includes(current)?current:'';
}
function renderAdminPhotos(){
  const box=document.getElementById('adminPhotoList');
  if(!box)return;
  populateAdminPhotoFilters();
  const q=(document.getElementById('adminPhotoSearch')?.value||'').trim().toLowerCase();
  const type=document.getElementById('adminPhotoTypeFilter')?.value||'all';
  const category=document.getElementById('adminPhotoCategoryFilter')?.value||'';
  const sort=document.getElementById('adminPhotoSort')?.value||'newest';

  const totalPhotos=photos.filter(photo=>photo.mediaType!=='video').length;
  const totalVideos=photos.filter(photo=>photo.mediaType==='video').length;
  const totalFeatured=photos.filter(photo=>!!photo.featured).length;
  const setCount=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=String(value);};
  setCount('adminPhotoTotalCount',photos.length);
  setCount('adminPhotoImageCount',totalPhotos);
  setCount('adminPhotoVideoCount',totalVideos);
  setCount('adminPhotoFeaturedCount',totalFeatured);

  const list=photos.filter(photo=>{
    const searchable=[photo.name,photo.category,photo.tags,photo.caption].join(' ').toLowerCase();
    if(q&&!searchable.includes(q))return false;
    if(type!=='all'&&(photo.mediaType||'image')!==type)return false;
    if(category&&String(photo.category||'Other')!==category)return false;
    return true;
  }).slice();

  const number=(value)=>Number(value)||0;
  list.sort((a,b)=>{
    if(sort==='oldest')return number(a.created)-number(b.created);
    if(sort==='views')return number(b.views)-number(a.views);
    if(sort==='likes')return number(b.likes)-number(a.likes);
    if(sort==='downloads')return number(b.downloads)-number(a.downloads);
    if(sort==='featured')return Number(!!b.featured)-Number(!!a.featured)||number(b.created)-number(a.created);
    return number(b.created)-number(a.created);
  });

  const resultCount=document.getElementById('adminPhotoResultCount');
  if(resultCount)resultCount.textContent='Showing '+list.length+' of '+photos.length+' media items';
  box.innerHTML=list.length?list.map(photo=>{
    const src=typeof photo.src==='string'?esc(photo.src):'';
    const isVideo=photo.mediaType==='video';
    const thumb=isVideo
      ? '<video src="'+src+'" muted playsinline preload="metadata" aria-label="'+esc(photo.name||'Video preview')+'"></video>'
      : '<img src="'+src+'" alt="'+esc(photo.name||'Photo preview')+'" loading="lazy">';
    const featured=photo.featured?'<span class="admin-photo-badge">Featured</span>':'';
    const date=photo.created?new Date(number(photo.created)).toLocaleDateString():'';
    return '<article class="admin-photo-card"><div class="admin-photo-thumb">'+thumb+'</div><div class="admin-photo-copy"><div class="admin-photo-title-row"><b class="admin-photo-title">'+esc(photo.name||'Untitled media')+'</b>'+featured+'</div><div class="admin-photo-meta"><span>'+(isVideo?'VIDEO':'PHOTO')+'</span><span>'+esc(photo.category||'Other')+'</span><span>♥ '+number(photo.likes)+'</span><span>👁 '+number(photo.views)+'</span><span>↓ '+number(photo.downloads)+'</span><span>💬 '+(Array.isArray(photo.comments)?photo.comments.length:0)+'</span></div><div class="admin-photo-date">'+esc(date)+'</div></div><div class="admin-photo-card-actions"><button type="button" class="secondary" data-admin-photo-action="edit" data-photo-id="'+esc(photo.id)+'">Edit</button><button type="button" class="danger" data-admin-photo-action="delete" data-photo-id="'+esc(photo.id)+'">Delete</button></div></article>';
  }).join(''):'<div class="admin-photo-empty"><b>No media found</b><p>Try changing the search, category or media-type filters.</p><button type="button" class="secondary" data-admin-quick-tab="upload">＋ Add media</button></div>';

  box.querySelectorAll('img,video').forEach(media=>{
    media.addEventListener('error',()=>{media.style.opacity='.35';media.title='Media could not load. Check the public Storage URL.'},{once:true});
  });
  box.querySelectorAll('[data-admin-photo-action]').forEach(button=>button.addEventListener('click',()=>{
    if(!requireAdmin())return;
    const id=button.dataset.photoId;
    if(button.dataset.adminPhotoAction==='edit')void editPhoto(id);
    else if(button.dataset.adminPhotoAction==='delete')void deletePhoto(id);
  }));
  box.querySelectorAll('[data-admin-quick-tab]').forEach(button=>button.addEventListener('click',()=>{
    const tab=document.querySelector('.menu button[data-tab="'+button.dataset.adminQuickTab+'"]');
    tab?.click();
  }));
}

async function persistSharedCategories(){
  if(!CLOUD_ENABLED){data.categories=categories.slice();save();return true;}
  if(!sbClient||!isAdmin())throw new Error('Only the signed-in owner can publish shared categories.');
  const nextSettings=normalizeSiteSettings({...data.settings,categories:categories.slice()});
  const {data:row,error}=await sbClient.from(SITE_SETTINGS_TABLE).upsert({
    id:'global',settings:nextSettings,updated_at:new Date().toISOString()
  },{onConflict:'id'}).select('settings').single();
  if(error)throw error;
  data.settings=normalizeSiteSettings(row?.settings||nextSettings);
  categories=data.settings.categories.slice();
  data.categories=categories.slice();
  save();
  subscribeToSharedSettings();
  return true;
}
function renderAdminCats(){
  const box=document.getElementById('adminCategories');
  if(!box)return;
  box.innerHTML=categories.map((c,i)=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)"><span>${esc(c)}</span>${DEFAULT_CATS.includes(c)?'':'<button type="button" class="danger" data-remove-category="'+i+'">Remove</button>'}</div>`).join('');
  box.querySelectorAll('[data-remove-category]').forEach(button=>button.addEventListener('click',()=>void removeCategory(Number(button.dataset.removeCategory))));
}
async function removeCategory(i){
  if(!requireAdmin())return toast('Only the signed-in owner can manage categories.');
  const c=categories[i];if(!c)return;
  if(photos.some(p=>p.category===c))return toast('Move the photos/videos in this category first, then remove it.');
  if(!confirm('Remove category '+c+'?'))return;
  const previous=categories.slice();
  categories.splice(i,1);renderAdminCats();
  try{await persistSharedCategories();fillCatSelect();renderCategories();renderAdminCats();toast('Category removed for all visitors');}
  catch(error){categories=previous;data.categories=previous.slice();renderAdminCats();toast('Category was not removed: '+sharedSettingsErrorMessage(error));}
}
async function addCategory(){
  if(!requireAdmin())return toast('Only the signed-in owner can manage categories.');
  const input=document.getElementById('newCategory');
  const c=String(input?.value||'').trim().slice(0,40);
  if(!c)return toast('Enter a category name.');
  if(categories.length>=100)return toast('The category limit is 100.');
  if(categories.some(x=>x.toLowerCase()===c.toLowerCase()))return toast('Category already exists');
  const previous=categories.slice();
  categories.push(c);renderAdminCats();
  try{
    await persistSharedCategories();
    if(input)input.value='';
    fillCatSelect();renderCategories();renderAdminCats();toast('Category added for all visitors');
  }catch(error){
    categories=previous;data.categories=previous.slice();renderAdminCats();
    toast('Category was not added: '+sharedSettingsErrorMessage(error));
  }
}
async function renderAdminComments(){
  const box=document.getElementById('adminCommentList');
  if(!box)return;
  let cloudStatus='';
  if(CLOUD_ENABLED&&isAdmin()){
    if(!sbClient){
      cloudStatus='<div class="empty">Supabase did not load. Refresh this page and try again.</div>';
    }else{
      box.innerHTML='<div class="empty">Loading visitor comments…</div>';
      try{
        const rows=await fetchAllSupabaseRows(
          ()=>sbClient.from(COMMENTS_TABLE)
            .select('id,photo_id,author_id,name,body,created_at,edited_at,admin_reply,admin_replied_at,admin_replied_by')
            .order('created_at',{ascending:false}).order('id',{ascending:false}),
          500
        );
        sharedComments=(rows||[]).map(sharedCommentFromRow);
      }catch(error){
        sharedCommentsLoadError=error?.message||'Cloud comment inbox could not load.';
        sharedComments=[];
        cloudStatus='<div class="empty">Cloud comment inbox is not ready. Check that the comments SQL ran in this Supabase project and refresh the schema cache. <small>'+esc(sharedCommentsLoadError)+'</small></div>';
      }
    }
  }
  const legacyRows=[];
  photos.forEach(p=>(p.comments||[]).filter(c=>!c.shared).forEach(c=>legacyRows.push({p,c})));
  legacyRows.sort((a,b)=>(b.c.date||0)-(a.c.date||0));
  const localHtml=legacyRows.map(({p,c})=>`<div class="report"><b>${esc(c.name||'Anonymous')}</b> · <span style="color:var(--muted)">${esc(p.name)}</span><div style="margin-top:5px;white-space:pre-wrap">${esc(c.text)}</div><small>${new Date(c.date||Date.now()).toLocaleString()} · Browser-local comment</small><div class="admin-actions" style="margin-top:8px"><button type="button" class="secondary" data-legacy-comment-action="edit" data-photo-id="${esc(p.id)}" data-comment-id="${esc(c.id)}">Edit</button><button type="button" class="danger" data-legacy-comment-action="delete" data-photo-id="${esc(p.id)}" data-comment-id="${esc(c.id)}">Delete</button></div></div>`).join('');
  const cloudHtml=sharedComments.map(c=>{
    const p=photos.find(x=>x.id===c.photoId);
    const safeId=esc(c.id);
    const replied=c.adminReply?`<div style="margin-top:10px;padding:10px 12px;border-left:3px solid #6c63ff;background:var(--panel);border-radius:0 9px 9px 0"><b>Current admin reply</b><div style="white-space:pre-wrap;margin-top:4px">${esc(c.adminReply)}</div><small style="color:var(--muted)">${c.adminRepliedAt?new Date(c.adminRepliedAt).toLocaleString():''}</small></div>`:'';
    return `<div class="report"><b>${esc(c.name||'Anonymous')}</b> · <span style="color:var(--muted)">${esc(p?.name||'Photo ID: '+c.photoId)}</span><div style="margin-top:5px;white-space:pre-wrap">${esc(c.text)}</div><small>${new Date(c.date||Date.now()).toLocaleString()} · Shared visitor comment${c.edited?' · edited':''}</small>${replied}<div style="margin-top:12px"><label for="admin-reply-${safeId}" style="display:block;margin-bottom:5px;font-weight:600">Reply to this visitor</label><textarea id="admin-reply-${safeId}" data-admin-reply-input="${safeId}" maxlength="1000" rows="3" placeholder="Write a reply from PusoAI Admin..." style="width:100%;resize:vertical">${esc(c.adminReply||'')}</textarea><div class="admin-actions" style="margin-top:8px"><button class="primary" data-admin-reply-button="${safeId}">${c.adminReply?'Update Reply':'Send Reply'}</button><button type="button" class="secondary" data-shared-comment-action="edit" data-comment-id="${safeId}">Edit Comment</button><button type="button" class="danger" data-shared-comment-action="delete" data-comment-id="${safeId}">Delete Comment</button></div></div></div>`;
  }).join('');
  const hasRows=legacyRows.length||sharedComments.length;
  box.innerHTML=cloudStatus+(hasRows?cloudHtml+localHtml:(cloudStatus?'':'<div class="empty">No visitor comments received yet.</div>'));
  box.querySelectorAll('[data-admin-reply-button]').forEach(button=>{
    button.addEventListener('click',()=>replySharedComment(button.dataset.adminReplyButton));
  });
  box.querySelectorAll('[data-legacy-comment-action]').forEach(button=>button.addEventListener('click',()=>{
    if(!requireAdmin())return;
    const photoId=button.dataset.photoId,commentId=button.dataset.commentId;
    if(button.dataset.legacyCommentAction==='edit')void editComment(photoId,commentId);
    else if(button.dataset.legacyCommentAction==='delete')void deleteComment(photoId,commentId);
  }));
  box.querySelectorAll('[data-shared-comment-action]').forEach(button=>button.addEventListener('click',()=>{
    if(!requireAdmin())return;
    const commentId=button.dataset.commentId;
    if(button.dataset.sharedCommentAction==='edit')void editSharedComment(commentId);
    else if(button.dataset.sharedCommentAction==='delete')void deleteSharedComment(commentId);
  }));
}
async function replySharedComment(commentId){
  if(!isAdmin()||!CLOUD_ENABLED||!sbClient)return toast('Only the signed-in website owner can reply to visitor comments.');
  const input=document.getElementById('admin-reply-'+String(commentId));
  if(!input)return toast('Reply box not found. Refresh the Comments inbox.');
  const reply=String(input.value||'').trim();
  if(!reply)return toast('Write an admin reply first.');
  if(reply.length>1000)return toast('Reply must be 1,000 characters or fewer.');
  const button=Array.from(document.querySelectorAll('[data-admin-reply-button]')).find(el=>el.dataset.adminReplyButton===String(commentId));
  if(button){button.disabled=true;button.textContent='Saving reply…';}
  try{
    const {data:row,error}=await sbClient.from(COMMENTS_TABLE)
      .update({admin_reply:reply,admin_replied_at:new Date().toISOString(),admin_replied_by:OWNER_EMAIL})
      .eq('id',commentId)
      .select('id,photo_id,author_id,name,body,created_at,edited_at,admin_reply,admin_replied_at,admin_replied_by')
      .single();
    if(error)throw new Error(error.message||'Could not save the admin reply.');
    const updated=sharedCommentFromRow(row);
    sharedComments=sharedComments.map(c=>c.id===commentId?updated:c);
    photos.forEach(p=>{p.comments=(p.comments||[]).map(c=>c.id===commentId?{...c,...updated}:c)});
    const active=photos.find(p=>p.id===currentList[currentIndex]?.id);
    if(active && !document.getElementById('photoModal').classList.contains('hidden'))renderComments(active);
    await renderAdminComments();
    toast('Admin reply saved and shown with the visitor comment.');
  }catch(error){
    console.error('Admin comment reply failed:',error);
    toast('Could not save admin reply: '+(error?.message||'check comment SQL setup and owner permissions.'));
    if(button){button.disabled=false;button.textContent='Try Again';}
  }
}


function communitySubmissionDate(value){
  if(value==null||value==='')return 'Date unavailable';
  const asNumber=Number(value);
  const date=Number.isFinite(asNumber)&&String(value).trim()!==''?new Date(asNumber):new Date(value);
  return Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString();
}
function communitySubmissionStatus(value){
  const status=String(value||'pending').toLowerCase();
  return ['pending','approved','rejected'].includes(status)?status:'pending';
}
async function renderUserSubmissions(){
  const box=document.getElementById('userSubmissionList');
  if(!box)return;
  if(!requireAdmin()){box.innerHTML='<div class="empty">Owner login required to review community submissions.</div>';return;}
  if(!CLOUD_ENABLED){box.innerHTML='<div class="empty">Community submissions require the Supabase cloud service.</div>';return;}
  if(!sbClient){box.innerHTML='<div class="empty">Supabase is unavailable. Refresh the page and try again.</div>';return;}
  box.innerHTML='<div class="empty">Loading visitor submissions…</div>';
  const refreshButton=document.getElementById('refreshUserSubmissions');
  if(refreshButton)refreshButton.disabled=true;
  try{
    const rows=await fetchAllSupabaseRows(
      ()=>sbClient.from(SUBMISSIONS_TABLE).select('id,submitter_name,prompt,storage_path,created,status,media_type,approved_photo_id').order('created',{ascending:false}).order('id',{ascending:false}),
      500
    );
    userSubmissions=(rows||[]).slice().sort((a,b)=>{
      const ap=communitySubmissionStatus(a.status)==='pending'?1:0;
      const bp=communitySubmissionStatus(b.status)==='pending'?1:0;
      if(ap!==bp)return bp-ap;
      return (Number(b.created)||0)-(Number(a.created)||0);
    });
    const pending=userSubmissions.filter(row=>communitySubmissionStatus(row.status)==='pending').length;
    const approved=userSubmissions.filter(row=>communitySubmissionStatus(row.status)==='approved').length;
    const rejected=userSubmissions.filter(row=>communitySubmissionStatus(row.status)==='rejected').length;
    const summary='<div class="submission-review-summary"><div class="submission-review-stat"><b>'+pending+'</b><span>Pending review</span></div><div class="submission-review-stat"><b>'+approved+'</b><span>Approved</span></div><div class="submission-review-stat"><b>'+rejected+'</b><span>Rejected</span></div></div>';
    if(!userSubmissions.length){box.innerHTML=summary+'<div class="empty">No visitor photo submissions yet. New uploads will appear here for review.</div>';return;}
    const approvedPhotoIds=[...new Set(userSubmissions
      .filter(row=>communitySubmissionStatus(row.status)==='approved'&&row.approved_photo_id)
      .map(row=>String(row.approved_photo_id)))];
    const approvedPhotoById=new Map();
    if(approvedPhotoIds.length){
      const {data:approvedRows,error:approvedRowsError}=await sbClient.from(PHOTOS_TABLE)
        .select('id,src').in('id',approvedPhotoIds);
      if(approvedRowsError)console.warn('Could not load published submission previews:',approvedRowsError);
      else (approvedRows||[]).forEach(photo=>approvedPhotoById.set(String(photo.id),photo));
    }
    const previewUrls=await mapWithConcurrency(userSubmissions,4,async row=>{
      const status=communitySubmissionStatus(row.status);
      // Approved uploads move into the public gallery; their private source
      // objects are removed. Read the gallery URL instead of signing old paths.
      if(status==='approved'){
        const published=approvedPhotoById.get(String(row.approved_photo_id||''));
        return published?.src||'';
      }
      // Rejected submissions may have been cleaned up. Only pending uploads
      // need a private signed URL for the owner review screen.
      if(status!=='pending')return '';
      const path=String(row.storage_path||'');
      if(!path)return '';
      try{
        const {data,error}=await sbClient.storage.from(SUBMISSIONS_BUCKET).createSignedUrl(path,900);
        if(error)throw error;
        return data?.signedUrl||'';
      }catch(error){console.warn('Pending submission preview URL unavailable:',row.id,error);return '';}
    });
    const cards=userSubmissions.map((row,index)=>{
      const status=communitySubmissionStatus(row.status);
      const id=String(row.id||'');
      const prompt=String(row.prompt||'').trim();
      const name=String(row.submitter_name||'Anonymous').trim()||'Anonymous';
      const date=communitySubmissionDate(row.created);
      const preview=previewUrls[index];
      const previewHtml=preview
        ?'<div class="community-submission-preview"><img data-submission-preview src="'+esc(preview)+'" alt="Visitor submission preview" loading="lazy"></div>'
        :'<div class="community-submission-preview"><div class="community-submission-no-preview">'+(status==='rejected'?'Rejected submission · private upload is not retained.':status==='approved'?'Published photo preview is not available in the current gallery cache.':'Pending photo preview unavailable. Check the private submission Storage bucket and owner permissions.')+'</div></div>';
      const actions=status==='pending'
        ?'<div class="community-submission-actions"><button type="button" class="primary" data-submission-action="approve" data-submission-id="'+esc(id)+'">✓ Approve &amp; Publish</button><button type="button" class="danger" data-submission-action="reject" data-submission-id="'+esc(id)+'">Reject</button></div>'
        :'<div class="community-submission-actions"><button type="button" class="secondary" disabled>'+(status==='approved'?'Published to gallery':'Rejected · Not public')+'</button></div>';
      return '<article class="community-submission-card">'+previewHtml+'<div class="community-submission-body"><div class="community-submission-top"><b>'+esc(name)+'</b><span class="community-submission-state '+status+'">'+esc(status)+'</span></div><div class="community-submission-prompt">'+(prompt?esc(prompt):'<span style="color:var(--muted)">No prompt provided.</span>')+'</div><div class="community-submission-meta">Submitted: '+esc(date)+'<br>Submission ID: '+esc(id)+'</div>'+actions+'</div></article>';
    }).join('');
    box.innerHTML=summary+'<div class="submission-review-grid">'+cards+'</div>';
    box.querySelectorAll('[data-submission-action]').forEach(button=>button.addEventListener('click',()=>{
      const id=button.dataset.submissionId;
      if(button.dataset.submissionAction==='approve')void approveCommunitySubmission(id,button);
      else if(button.dataset.submissionAction==='reject')void rejectCommunitySubmission(id,button);
    }));
    box.querySelectorAll('[data-submission-preview]').forEach(img=>img.addEventListener('error',()=>{
      const preview=img.closest('.community-submission-preview');
      if(preview)preview.innerHTML='<div class="community-submission-no-preview">Private photo preview unavailable.</div>';
    }));
  }catch(error){
    console.error('Could not load community submissions:',error);
    box.innerHTML='<div class="empty">Could not load submissions: '+esc(error?.message||'check photo_submissions table, private bucket and owner permissions')+'</div>';
  }finally{
    if(refreshButton)refreshButton.disabled=false;
  }
}
async function approveCommunitySubmission(id,button){
  if(!requireAdmin())return toast('Only the signed-in website owner can approve submissions.');
  if(!CLOUD_ENABLED||!sbClient)return toast('Supabase is unavailable. Refresh and try again.');
  const cached=userSubmissions.find(row=>String(row.id)===String(id));
  if(!cached)return toast('Submission not found. Refresh the review queue.');
  if(communitySubmissionStatus(cached.status)!=='pending')return toast('This submission has already been reviewed.');
  if(!confirm('Approve this visitor photo and publish it to the public PusoAI gallery?'))return;
  const card=button?.closest('.community-submission-card');
  card?.querySelectorAll('button').forEach(item=>item.disabled=true);
  const oldLabel=button?.textContent||'✓ Approve & Publish';
  if(button)button.textContent='Publishing…';
  let uploaded=null;
  let photoSaved=false;
  try{
    const {data:row,error:rowError}=await sbClient.from(SUBMISSIONS_TABLE).select('*').eq('id',id).single();
    if(rowError)throw rowError;
    if(communitySubmissionStatus(row.status)!=='pending')throw new Error('This submission is no longer pending review.');
    const privatePath=String(row.storage_path||'');
    if(!privatePath.startsWith('submissions/'))throw new Error('The private submission file path is missing or invalid.');
    const {data:alreadyPublished,error:lookupError}=await sbClient.from(PHOTOS_TABLE).select('id').eq('id',row.id).maybeSingle();
    if(lookupError)throw lookupError;
    let photo=photos.find(item=>String(item.id)===String(row.id));
    if(!alreadyPublished){
      const {data:fileBlob,error:downloadError}=await sbClient.storage.from(SUBMISSIONS_BUCKET).download(privatePath);
      if(downloadError)throw new Error(uploadErrorMessage(downloadError,'private community submission'));
      if(!fileBlob||!fileBlob.size)throw new Error('The submitted photo file is empty or unavailable.');
      const mime=String(fileBlob.type||'image/jpeg').toLowerCase();
      if(!mime.startsWith('image/'))throw new Error('Only image submissions can be published to the gallery.');
      const fileName=privatePath.split('/').pop()||('community-'+String(row.id)+'.jpg');
      const file=new File([fileBlob],fileName,{type:mime});
      uploaded=await uploadToCloud(file,String(row.id));
      const prompt=String(row.prompt||'').trim().slice(0,1500);
      const defaultName=(prompt.replace(/\s+/g,' ').trim().slice(0,80)||'Community Photo');
      photo={
        id:String(row.id),name:defaultName,category:categories.includes('Other')?'Other':(categories[0]||'Other'),
        caption:prompt,tags:'#community #visitor-submission',src:uploaded.galleryUrl,
        storagePath:uploaded.path,created:Number(row.created)||Date.now(),views:0,likes:0,downloads:0,
        featured:false,download:true,like:true,overlay:'',overlayColor:'#ffffff',mediaType:'image',comments:[]
      };
      try{
        await syncRemotePhoto(photo);
        photoSaved=true;
      }catch(error){
        if(uploaded?.path)await deleteCloudPhotoFiles(uploaded.path,uploaded.galleryUrl);
        throw error;
      }
      photos=[photo,...photos.filter(item=>String(item.id)!==String(photo.id))];
    }else if(!photo){
      await loadRemotePhotos();
      photo=photos.find(item=>String(item.id)===String(row.id))||null;
    }
    const {error:statusError}=await sbClient.from(SUBMISSIONS_TABLE).update({status:'approved'}).eq('id',id);
    if(statusError)throw new Error('The photo may already be in the public gallery, but its review status could not be updated: '+statusError.message);
    row.status='approved';
    const submissionIndex=userSubmissions.findIndex(item=>String(item.id)===String(id));
    if(submissionIndex>=0)userSubmissions[submissionIndex]={...userSubmissions[submissionIndex],status:'approved'};
    try{
      const {error:cleanupError}=await sbClient.storage.from(SUBMISSIONS_BUCKET).remove([privatePath]);
      if(cleanupError)console.warn('Approved submission private-file cleanup failed:',cleanupError);
    }catch(cleanupError){console.warn('Approved submission private-file cleanup failed:',cleanupError);}
    try{save()}catch(cacheError){console.warn('Could not save public gallery cache:',cacheError);}
    renderGallery();renderCategories();renderAdminPhotos();updateStats();updateHeroFeatured();
    await renderUserSubmissions();
    addPusoaiNotification('photo','Community photo published','A visitor photo has been approved and added to the public gallery.');
    toast('Submission approved and published to the public gallery.');
  }catch(error){
    console.error('Community submission approval failed:',error);
    if(uploaded?.path&&!photoSaved)await deleteCloudPhotoFiles(uploaded.path,uploaded.galleryUrl);
    toast('Could not publish submission: '+(error?.message||'check Supabase table and Storage policies.'));
    if(button){button.disabled=false;button.textContent=oldLabel;}
    card?.querySelectorAll('button').forEach(item=>item.disabled=false);
  }
}
async function rejectCommunitySubmission(id,button){
  if(!requireAdmin())return toast('Only the signed-in website owner can reject submissions.');
  if(!CLOUD_ENABLED||!sbClient)return toast('Supabase is unavailable. Refresh and try again.');
  const row=userSubmissions.find(item=>String(item.id)===String(id));
  if(!row)return toast('Submission not found. Refresh the review queue.');
  if(communitySubmissionStatus(row.status)!=='pending')return toast('This submission has already been reviewed.');
  if(!confirm('Reject this submission? It will remain private and will not be published to the gallery.'))return;
  const card=button?.closest('.community-submission-card');
  card?.querySelectorAll('button').forEach(item=>item.disabled=true);
  try{
    const {error}=await sbClient.from(SUBMISSIONS_TABLE).update({status:'rejected'}).eq('id',id);
    if(error)throw error;
    row.status='rejected';
    await renderUserSubmissions();
    toast('Submission rejected. It was not published.');
  }catch(error){
    console.error('Community submission rejection failed:',error);
    toast('Could not reject submission: '+(error?.message||'check owner permissions.'));
    card?.querySelectorAll('button').forEach(item=>item.disabled=false);
  }
}

async function renderReports(){
  const box=document.getElementById('reportList');
  if(!box)return;
  if(CLOUD_ENABLED){
    if(!isAdmin()){box.innerHTML='<div class="empty">Owner login required to view reports.</div>';return;}
    if(!sbClient){box.innerHTML='<div class="empty">Supabase is unavailable. Refresh and try again.</div>';return;}
    box.innerHTML='<div class="empty">Loading reports…</div>';
    try{
      const reports=await fetchAllSupabaseRows(
        ()=>sbClient.from(REPORTS_TABLE)
          .select('id,photo_id,reporter_id,reason,status,created_at')
          .order('created_at',{ascending:false}).order('id',{ascending:false}),
        500
      );
      const reportCount=document.getElementById('sReports');
      if(reportCount)reportCount.textContent=String(reports.length);
      if(!reports.length){box.innerHTML='<div class="empty">No visitor reports.</div>';return;}
      box.innerHTML=reports.map(row=>{
        const status=['open','reviewed','dismissed'].includes(row.status)?row.status:'open';
        const date=row.created_at?new Date(row.created_at).toLocaleString():'Date unavailable';
        const photo=photos.find(item=>String(item.id)===String(row.photo_id));
        return `<article class="report"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${esc(photo?.name||'Reported photo')}</b><small>${esc(status.toUpperCase())}</small></div><div style="margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere">${esc(row.reason||'')}</div><small>Photo ID: ${esc(row.photo_id||'—')} · ${esc(date)}</small><div class="admin-actions" style="margin-top:10px"><button type="button" class="secondary" data-report-status="reviewed" data-report-id="${esc(row.id)}" ${status==='reviewed'?'disabled':''}>Mark reviewed</button><button type="button" class="danger" data-report-status="dismissed" data-report-id="${esc(row.id)}" ${status==='dismissed'?'disabled':''}>Dismiss</button></div></article>`;
      }).join('');
      box.querySelectorAll('[data-report-status]').forEach(button=>button.addEventListener('click',()=>{
        void updatePhotoReportStatus(button.dataset.reportId,button.dataset.reportStatus,button);
      }));
    }catch(error){
      console.error('Could not load visitor reports:',error);
      box.innerHTML='<div class="empty">Could not load reports: '+esc(error?.message||'check photo_reports table and owner permissions')+'</div>';
    }
    return;
  }
  const local=data.reports||[];
  box.innerHTML=local.length?local.map(row=>`<div class="report"><b>${esc(row.type||'Photo report')}</b><div>${esc(row.message||'')}</div><small>${new Date(Number(row.date)||Date.now()).toLocaleString()}</small></div>`).join(''):'<div class="empty">No reports.</div>';
}
async function updatePhotoReportStatus(id,status,button){
  if(!requireAdmin())return toast('Only the signed-in owner can update reports.');
  if(!['reviewed','dismissed'].includes(status))return toast('Invalid report status.');
  if(!sbClient)return toast('Supabase is unavailable.');
  if(button)button.disabled=true;
  try{
    const {data:updated,error}=await sbClient.from(REPORTS_TABLE)
      .update({status}).eq('id',id).select('id').maybeSingle();
    if(error)throw error;
    if(!updated)throw new Error('No report row was updated. Check the report ID and owner permissions.');
    toast(status==='reviewed'?'Report marked as reviewed.':'Report dismissed.');
    await renderReports();
  }catch(error){
    console.error('Report status update failed:',error);
    toast('Could not update report: '+(error?.message||'check owner permissions.'));
    if(button)button.disabled=false;
  }
}
function applyTextAnimation(){document.body.classList.toggle('reduce-motion',data.settings?.textAnimation===false)}
function gmailComposeUrl(email){return 'https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(String(email||'pusoai001@gmail.com').trim())}
function updateEmailLinks(email){const clean=String(email||'pusoai001@gmail.com').trim()||'pusoai001@gmail.com';const url=gmailComposeUrl(clean);document.querySelectorAll('a.gmail-link').forEach(a=>{a.href=url;a.setAttribute('aria-label','Compose email to '+clean);a.target='_blank';a.rel='noopener noreferrer';a.querySelectorAll('.gmail-address').forEach(label=>label.textContent=clean);});document.querySelectorAll('a[href^="mailto:"]').forEach(a=>{a.href=url;a.setAttribute('aria-label','Compose email to '+clean);});const label=document.getElementById('contactEmailText');if(label)label.textContent=clean;}
async function invokeCloudflareWorkersAiKeyManager(action,credentials){
  if(!CLOUD_ENABLED||!sbClient)throw new Error('Supabase is not configured.');
  if(!isAdmin())throw new Error('Only the configured website owner can manage Cloudflare Workers AI.');
  const body={action,...(credentials||{})};
  const {data,error}=await sbClient.functions.invoke('manage-cloudflare-workers-ai-key',{body});
  if(error){
    let message=error.message||'The Cloudflare key service could not complete the request.';
    try{const detail=await error.context?.json?.();if(detail?.error)message=detail.error;}catch{}
    throw new Error(message);
  }
  if(data?.error)throw new Error(data.error);
  return data||{};
}
async function saveCloudflareWorkersAiKey(){
  const accountInput=document.getElementById('cloudflareAccountId');
  const tokenInput=document.getElementById('cloudflareApiToken');
  const status=document.getElementById('cloudflareWorkersAiStatus');
  const button=document.getElementById('saveCloudflareWorkersAiKey');
  const accountId=String(accountInput?.value||'').trim();
  const apiToken=String(tokenInput?.value||'').trim();
  if(!/^[a-f0-9]{32}$/i.test(accountId)){status.textContent='Enter a valid 32-character Cloudflare Account ID.';return;}
  if(apiToken.length<20||apiToken.length>1000){status.textContent='Enter your Cloudflare Workers AI API token.';return;}
  button.disabled=true;button.textContent='Saving securely…';status.textContent='Sending Cloudflare credentials to the owner-only backend…';
  try{
    await invokeCloudflareWorkersAiKeyManager('save',{accountId,apiToken});
    tokenInput.value='';
    status.textContent='Cloudflare Workers AI settings saved securely. The image generator will use Cloudflare Workers AI.';
    toast('Cloudflare Workers AI settings saved');
  }catch(error){status.textContent='Could not save Cloudflare settings: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;button.textContent='Save Cloudflare Settings Securely';}
}
async function checkCloudflareWorkersAiStatus(){
  const status=document.getElementById('cloudflareWorkersAiStatus');
  const button=document.getElementById('checkCloudflareWorkersAiStatus');
  button.disabled=true;status.textContent='Checking Cloudflare settings…';
  try{
    const data=await invokeCloudflareWorkersAiKeyManager('status');
    status.textContent=data.configured?'Cloudflare configured. AI image generation and reference-photo editing are available.':'Cloudflare Workers AI is not configured yet. Enter your Account ID and API token above.';
  }catch(error){status.textContent='Could not check Cloudflare status: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;}
}
async function removeCloudflareWorkersAiKey(){
  if(!confirm('Remove saved Cloudflare credentials? AI generation stops unless you also configured Cloudflare credentials in Edge Function Secrets.'))return;
  const status=document.getElementById('cloudflareWorkersAiStatus');
  const button=document.getElementById('removeCloudflareWorkersAiKey');
  button.disabled=true;status.textContent='Removing Cloudflare settings…';
  try{
    await invokeCloudflareWorkersAiKeyManager('remove');
    document.getElementById('cloudflareAccountId').value='';
    document.getElementById('cloudflareApiToken').value='';
    status.textContent='Saved Cloudflare Workers AI settings have been removed.';
    toast('Cloudflare Workers AI settings removed');
  }catch(error){status.textContent='Could not remove Cloudflare settings: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;}
}

async function invokeGeminiApiKeyManager(action,apiKey){
  if(!CLOUD_ENABLED||!sbClient)throw new Error('Supabase is not configured.');
  if(!isAdmin())throw new Error('Only the configured website owner can manage Google Gemini.');
  const body={action};
  if(typeof apiKey==='string')body.apiKey=apiKey;
  const {data,error}=await sbClient.functions.invoke('manage-google-gemini-key',{body});
  if(error){
    let message=error.message||'The Gemini key service could not complete the request.';
    try{const detail=await error.context?.json?.();if(detail?.error)message=detail.error;}catch{}
    throw new Error(message);
  }
  if(data?.error)throw new Error(data.error);
  return data||{};
}
async function saveGeminiApiKey(){
  const input=document.getElementById('geminiApiKey');
  const status=document.getElementById('geminiApiKeyStatus');
  const button=document.getElementById('saveGeminiApiKey');
  const key=String(input?.value||'').trim();
  if(key.length<20||key.length>500){status.textContent='Paste a valid Google Gemini API key first.';return;}
  button.disabled=true;button.textContent='Verifying & saving…';status.textContent='Verifying the key with Google, then encrypting it in Supabase…';
  try{
    await invokeGeminiApiKeyManager('save',key);
    input.value='';
    status.textContent='Google Gemini API key verified and saved securely. It is available as the backup image provider.';
    toast('Gemini API key saved securely');
  }catch(error){status.textContent='Could not save Gemini key: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;button.textContent='Save Gemini Key Securely';}
}
async function checkGeminiApiKeyStatus(){
  const status=document.getElementById('geminiApiKeyStatus');
  const button=document.getElementById('checkGeminiApiKeyStatus');
  button.disabled=true;status.textContent='Checking saved Gemini configuration…';
  try{
    const data=await invokeGeminiApiKeyManager('status');
    status.textContent=data.configured?'Connected · Google Gemini key is saved securely on the server.':'Not connected · No Gemini API key is saved yet.';
  }catch(error){status.textContent='Could not check Gemini status: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;}
}
async function testGeminiApi(){
  const status=document.getElementById('geminiApiKeyStatus');
  const button=document.getElementById('testGeminiApi');
  button.disabled=true;status.textContent='Testing connection with Google Gemini…';
  try{
    const data=await invokeGeminiApiKeyManager('test');
    status.textContent=data.ok
      ? 'Connected · Gemini API test successful'+(data.modelCount!=null?' ('+data.modelCount+' models available).':'.')
      : 'Not connected · Gemini API test did not succeed.';
    if(data.ok)toast('Google Gemini API connection successful');
  }catch(error){
    status.textContent='Gemini API test failed: '+(error?.message||'check the saved API key and Google AI Studio access.');
  }finally{button.disabled=false;}
}
async function removeGeminiApiKey(){
  if(!confirm('Remove the saved Google Gemini API key? Gemini backup generation will stop. Cloudflare Workers AI will remain unchanged.'))return;
  const status=document.getElementById('geminiApiKeyStatus');
  const button=document.getElementById('removeGeminiApiKey');
  button.disabled=true;status.textContent='Removing saved Gemini key…';
  try{
    await invokeGeminiApiKeyManager('remove');
    document.getElementById('geminiApiKey').value='';
    status.textContent='Saved Gemini API key has been removed. Cloudflare Workers AI is unchanged.';
    toast('Gemini API key removed');
  }catch(error){status.textContent='Could not remove Gemini key: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;}
}

async function invokeAiKeyManager(action,apiKey){
  if(!CLOUD_ENABLED||!sbClient)throw new Error('Supabase is not configured.');
  if(!isAdmin())throw new Error('Only the configured website owner can manage the AI API key.');
  const body={action};
  if(typeof apiKey==='string')body.apiKey=apiKey;
  const {data,error}=await sbClient.functions.invoke('manage-openai-key',{body});
  if(error){
    let message=error.message||'The secure API-key service could not complete the request.';
    try{const detail=await error.context?.json?.();if(detail?.error)message=detail.error;}catch{}
    throw new Error(message);
  }
  if(data?.error)throw new Error(data.error);
  return data||{};
}
async function saveOpenAiApiKey(){
  const input=document.getElementById('ownerOpenAiApiKey');
  const status=document.getElementById('aiApiKeyStatus');
  const button=document.getElementById('saveOpenAiApiKey');
  const key=String(input?.value||'').trim();
  if(!key){status.textContent='Paste your OpenAI API key first.';return;}
  if(!key.startsWith('sk-')||key.length<20){status.textContent='That does not look like a valid OpenAI API key. Check the key and try again.';return;}
  button.disabled=true;button.textContent='Saving securely…';status.textContent='Sending the key securely to the owner-only backend…';
  try{
    await invokeAiKeyManager('save',key);
    input.value='';
    status.textContent='OpenAI API key saved securely. You can now test Generate AI Image on the upload form.';
    toast('AI API key saved securely');
  }catch(error){
    status.textContent='Could not save API key: '+(error?.message||'check Supabase Edge Function setup.');
  }finally{button.disabled=false;button.textContent='Save API Key Securely';}
}
async function checkOpenAiApiKeyStatus(){
  const status=document.getElementById('aiApiKeyStatus');
  const button=document.getElementById('checkOpenAiApiKeyStatus');
  button.disabled=true;status.textContent='Checking secure key status…';
  try{
    const data=await invokeAiKeyManager('status');
    status.textContent=data.configured?'An OpenAI API key is saved securely on the server.':'No OpenAI API key has been saved yet. Paste one above and choose Save API Key Securely.';
  }catch(error){status.textContent='Could not check key status: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;}
}
async function removeOpenAiApiKey(){
  if(!confirm('Remove the saved OpenAI API key? AI image generation will stop until another key is saved.'))return;
  const status=document.getElementById('aiApiKeyStatus');
  const button=document.getElementById('removeOpenAiApiKey');
  button.disabled=true;status.textContent='Removing saved key…';
  try{
    await invokeAiKeyManager('remove');
    document.getElementById('ownerOpenAiApiKey').value='';
    status.textContent='Saved OpenAI API key has been removed.';
    toast('AI API key removed');
  }catch(error){status.textContent='Could not remove API key: '+(error?.message||'check Supabase Edge Function setup.');}
  finally{button.disabled=false;}
}

async function refreshApiStatusMonitor(){
  if(!requireAdmin())return;
  const button=document.getElementById('refreshApiStatusMonitor');
  const rows=document.getElementById('apiStatusRows');
  const summary=document.getElementById('apiStatusSummary');
  if(!rows||!summary)return;
  if(button){button.disabled=true;button.textContent='Checking…';}
  summary.textContent='Checking secure provider configuration…';
  rows.replaceChildren();
  for(let i=1;i<=100;i++){
    const name=i===1?'OpenAI':i===2?'Cloudflare Workers AI':'Reserved API slot';
    const card=document.createElement('div');
    card.id='apiStatusRow'+i;
    card.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--panel2);min-width:0';
    const label=document.createElement('span');
    label.style.cssText='font-size:13px;font-weight:650;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    label.textContent='API '+i+' · '+name;
    const badge=document.createElement('span');
    badge.id='apiStatusBadge'+i;
    badge.style.cssText='font-size:11px;padding:5px 8px;border-radius:999px;background:#64748b22;color:var(--muted);white-space:nowrap';
    badge.textContent=i<=2?'Checking…':'Not configured';
    card.append(label,badge);rows.append(card);
  }
  const results=await Promise.allSettled([invokeAiKeyManager('status'),invokeCloudflareWorkersAiKeyManager('status')]);
  if(!requireAdmin()){summary.textContent='Owner session expired. Sign in again.';if(button){button.disabled=false;button.textContent='↻ Refresh API Status';}return;}
  const getStatus=(number,result)=>{
    if(result.status==='fulfilled'){
      return {state:result.value?.configured?'configured':'not-configured',detail:number===1?'OpenAI key presence checked securely':'Cloudflare credentials presence checked securely'};
    }
    const message=String(result.reason?.message||'Secure status check failed');
    // Some deployed key managers report an empty secret as an error instead of
    // returning { configured:false }. Treat only explicit missing-key responses
    // as Not configured; keep network/auth/function failures visible as failures.
    const missingKey=/(not configured|no (?:saved )?(?:api )?key|missing (?:api )?key|secret.*not found|key.*not found|empty (?:api )?key)/i.test(message);
    return {state:missingKey?'not-configured':'failed',detail:message};
  };
  const apply=(number,result)=>{
    const badge=document.getElementById('apiStatusBadge'+number);
    if(!badge)return;
    const status=getStatus(number,result);
    if(status.state==='configured'){
      badge.textContent='Configured';badge.style.background='#16a34a22';badge.style.color='#22c55e';
    }else if(status.state==='not-configured'){
      badge.textContent='Not configured';badge.style.background='#64748b22';badge.style.color='var(--muted)';
    }else{
      badge.textContent='Check failed';badge.style.background='#ef444422';badge.style.color='#ef7777';
    }
    badge.title=status.detail;
  };
  const statuses=[getStatus(1,results[0]),getStatus(2,results[1])];
  apply(1,results[0]);apply(2,results[1]);
  const configured=statuses.filter(x=>x.state==='configured').length;
  const notConfigured=statuses.filter(x=>x.state==='not-configured').length;
  const failed=statuses.filter(x=>x.state==='failed').length;
  summary.textContent=configured+' configured · '+notConfigured+' not configured · '+failed+' check failed · 98 reserved';
  if(button){button.disabled=false;button.textContent='↻ Refresh API Status';}
}

const ADSENSE_PUBLISHER_PATTERN=/^ca-pub-\d{16}$/;
const ADSENSE_SLOT_PATTERN=/^\d{6,20}$/;
let adsenseLoaderPromise=null;
let adsenseActivePublisher='';
let adsenseLoadFailed=false;
function setAdSenseStatus(message,isError=false){
  const el=document.getElementById('adsenseStatus');
  if(!el)return;
  el.textContent=message;
  el.style.color=isError?'var(--danger)':'var(--muted)';
}
function loadAdSenseLibrary(publisher){
  if(!ADSENSE_PUBLISHER_PATTERN.test(publisher))return Promise.reject(new Error('Publisher ID format is invalid. Expected ca-pub- followed by 16 digits.'));
  const existing=document.getElementById('pusoai-adsense-loader');
  if(existing){
    const existingPublisher=existing.dataset.publisher||'';
    if(existingPublisher!==publisher)return Promise.reject(new Error('Publisher ID changed. Refresh this page to load the new publisher ID.'));
    if(existing.dataset.loaded==='true')return Promise.resolve();
    if(adsenseLoaderPromise)return adsenseLoaderPromise;
    if(existing.dataset.failed==='true')existing.remove();
    else return new Promise((resolve,reject)=>{
      existing.addEventListener('load',()=>{existing.dataset.loaded='true';resolve()},{once:true});
      existing.addEventListener('error',()=>reject(new Error('Google AdSense script could not load. Check the network, ad blocker, and publisher ID.')),{once:true});
    });
  }
  adsenseActivePublisher=publisher;
  adsenseLoaderPromise=new Promise((resolve,reject)=>{
    // Let the first viewport paint before third-party advertising JavaScript runs.
    // Ads remain enabled; only their library startup is moved out of the critical path.
    window.setTimeout(()=>{
      const script=document.createElement('script');
      script.id='pusoai-adsense-loader';
      script.async=true;
      script.crossOrigin='anonymous';
      script.dataset.publisher=publisher;
      script.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client='+encodeURIComponent(publisher);
      script.onload=()=>{script.dataset.loaded='true';adsenseLoadFailed=false;resolve()};
      script.onerror=()=>{script.dataset.failed='true';adsenseLoadFailed=true;reject(new Error('Google AdSense script failed to load. Check connection, browser extensions, and account status.'))};
      document.head.appendChild(script);
    },1200);
  }).finally(()=>{if(adsenseLoadFailed)adsenseLoaderPromise=null});
  return adsenseLoaderPromise;
}
async function applyAdSenseSettings(settings=data.settings||{}){
  const section=document.getElementById('pusoaiAdSection');
  const host=document.getElementById('pusoaiAdUnitHost');
  // Fail closed: a stale browser cache must not activate ads when the shared
  // owner-controlled settings did not load successfully from Supabase.
  const consentAllowsAds=window.PusoAICookieConsent?.canUseAdvertising?.()===true;
  const enabled=settings.adsenseEnabled===true&&CLOUD_ENABLED&&!!sbClient&&!sharedSettingsLoadError&&consentAllowsAds;
  const publisher=String(settings.adsensePublisher||'').trim();
  const slot=String(settings.adsenseSlot||'').trim();
  if(!enabled){
    section?.classList.add('hidden');
    if(host)host.replaceChildren();
    const message=!consentAllowsAds
      ?'Optional advertising is paused until the visitor accepts advertising cookies.'
      :(settings.adsenseEnabled===true?'AdSense is paused until shared Supabase settings load successfully.':'AdSense is disabled. Refresh the public page after saving to stop any previously injected Auto ads.');
    setAdSenseStatus(message);
    return;
  }
  if(!ADSENSE_PUBLISHER_PATTERN.test(publisher)){
    section?.classList.add('hidden');
    setAdSenseStatus('Enter a valid Publisher ID (ca-pub- followed by 16 digits).',true);
    return;
  }
  if(slot&&!ADSENSE_SLOT_PATTERN.test(slot)){
    section?.classList.add('hidden');
    setAdSenseStatus('The ad slot must contain 6–20 digits. Copy the slot ID from your AdSense display ad unit.',true);
    return;
  }
  try{
    await loadAdSenseLibrary(publisher);
    if(!slot){
      section?.classList.add('hidden');
      setAdSenseStatus('Publisher script loaded. Auto ads can appear if Auto ads are enabled for this approved site in your AdSense account.');
      return;
    }
    if(!host||!section)throw new Error('The ad placement container is missing from this page.');
    let ins=host.querySelector('ins.adsbygoogle');
    if(ins&&ins.dataset.adSlot!==slot){
      host.replaceChildren();
      ins=null;
    }
    if(!ins){
      ins=document.createElement('ins');
      ins.className='adsbygoogle';
      ins.style.display='block';
      ins.dataset.adClient=publisher;
      ins.dataset.adSlot=slot;
      ins.setAttribute('data-ad-client',publisher);
      ins.setAttribute('data-ad-slot',slot);
      ins.setAttribute('data-ad-format','auto');
      ins.setAttribute('data-full-width-responsive','true');
      host.appendChild(ins);
    }
    section.classList.remove('hidden');
    if(ins.dataset.pusoaiPushed!=='true'){
      (window.adsbygoogle=window.adsbygoogle||[]).push({});
      ins.dataset.pusoaiPushed='true';
    }
    setAdSenseStatus('Responsive display ad unit configured. Ad delivery still depends on site approval, ad availability, and Google policy checks.');
  }catch(error){
    console.error('AdSense setup error:',error);
    section?.classList.add('hidden');
    setAdSenseStatus(error?.message||'AdSense could not be initialized.',true);
  }
}

const ADSTERRA_UNITS={
  native:{kind:'native',src:'https://bicea.org/21/9fe061cca668247221b81121ee23b70d',container:'container-9fe061cca668247221b81121ee23b70d'},
  banner300:{kind:'iframe',key:'62e8490fe0e32885d75ba15d9cabb7ba',width:300,height:250,src:'https://bicea.org/22/62e8490fe0e32885d75ba15d9cabb7ba'},
  banner728:{kind:'iframe',key:'1a2a93fc9efd084a5b8917f1528b6458',width:728,height:90,src:'https://bicea.org/22/1a2a93fc9efd084a5b8917f1528b6458'},
  banner320:{kind:'iframe',key:'aa9db3feb1f19fd13fc48bd2365afd47',width:320,height:50,src:'https://bicea.org/22/aa9db3feb1f19fd13fc48bd2365afd47'}
};
let adsterraLoadPromise=null;
let adsterraGenerationBannerOrigin=null;
function moveAdsterraGenerationBanner(show){
  const host=document.getElementById('pusoaiAdsterra320Host');
  const slot=document.getElementById('aiGenerationAdSlot');
  if(!host||!slot)return;
  if(show){
    if(!adsterraGenerationBannerOrigin)adsterraGenerationBannerOrigin={parent:host.parentNode,next:host.nextSibling};
    // Show the placement as soon as generation starts. Adsterra may inject its iframe
    // asynchronously after the loader script's onload event, so never wait for iframe detection.
    slot.hidden=false;
    if(host.parentNode!==slot)slot.appendChild(host);
    return;
  }
  if(adsterraGenerationBannerOrigin?.parent){
    const {parent,next}=adsterraGenerationBannerOrigin;
    parent.insertBefore(host,next&&next.parentNode===parent?next:null);
    adsterraGenerationBannerOrigin=null;
  }
  slot.hidden=true;
}
function setAdsterraStatus(message,isError=false){
  const status=document.getElementById('adsterraStatus');
  if(status){status.textContent=message;status.style.color=isError?'var(--danger)':'var(--muted)';}
}
function loadAdsterraUnit(unit,host){
  if(!host||host.dataset.loaded==='true')return Promise.resolve();
  if(host.dataset.loading==='true')return Promise.resolve();
  host.dataset.loading='true';
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.async=unit.kind==='native';
    script.setAttribute('data-cfasync','false');
    script.src=unit.src;
    script.onload=()=>{host.dataset.loaded='true';host.dataset.loading='false';if(host.id==='pusoaiAdsterra320Host'&&!document.getElementById('aiGenerationOverlay')?.classList.contains('hidden'))moveAdsterraGenerationBanner(true);resolve();};
    script.onerror=()=>{host.dataset.loading='false';reject(new Error('An Adsterra ad script could not load. Check the network or content blocker.'));};
    if(unit.kind==='native'){
      const container=document.createElement('div');
      container.id=unit.container;
      host.replaceChildren(script,container);
      return;
    }
    const container=document.createElement('div');
    container.id='pusoai-adsterra-'+unit.key;
    container.style.width=unit.width+'px';
    container.style.height=unit.height+'px';
    host.replaceChildren(container);
    window.atOptions={key:unit.key,format:'iframe',height:unit.height,width:unit.width,params:{}};
    host.appendChild(script);
  });
}
async function applyAdsterraSettings(settings=data.settings||{}){
  const section=document.getElementById('pusoaiAdsterraSection');
  const consentAllowsAds=window.PusoAICookieConsent?.canUseAdvertising?.()===true;
  const enabled=settings.adsterraEnabled===true&&CLOUD_ENABLED&&!!sbClient&&!sharedSettingsLoadError&&consentAllowsAds;
  if(!enabled){
    section?.classList.add('hidden');
    ['pusoaiAdsterraNativeHost','pusoaiAdsterra300Host','pusoaiAdsterra728Host','pusoaiAdsterra320Host'].forEach(id=>{
      const host=document.getElementById(id);
      if(host){host.replaceChildren();host.dataset.loaded='false';host.dataset.loading='false';}
    });
    adsterraLoadPromise=null;
    setAdsterraStatus(!consentAllowsAds?'Adsterra is paused until the visitor allows advertising cookies.':(settings.adsterraEnabled===true?'Adsterra is paused until shared Supabase settings load successfully.':'Adsterra is disabled.'));
    return;
  }
  if(adsterraLoadPromise)return adsterraLoadPromise;
  adsterraLoadPromise=(async()=>{
    const nativeHost=document.getElementById('pusoaiAdsterraNativeHost');
    const h300=document.getElementById('pusoaiAdsterra300Host');
    const h728=document.getElementById('pusoaiAdsterra728Host');
    const h320=document.getElementById('pusoaiAdsterra320Host');
    if(!nativeHost||!h300||!h728||!h320)throw new Error('Adsterra placement containers are missing.');
    section?.classList.remove('hidden');
    // Load the generation-popup banner first so unrelated ad-unit failures cannot block it.
    await loadAdsterraUnit(ADSTERRA_UNITS.banner320,h320);
    // Other placements are independent; a failure in one must not stop the generation banner.
    const optionalUnits=[
      [ADSTERRA_UNITS.native,nativeHost],
      [ADSTERRA_UNITS.banner300,h300],
      [ADSTERRA_UNITS.banner728,h728]
    ];
    const optionalResults=await Promise.allSettled(optionalUnits.map(([unit,host])=>loadAdsterraUnit(unit,host)));
    const failedOptional=optionalResults.filter(result=>result.status==='rejected').length;
    setAdsterraStatus(failedOptional
      ? 'Generation banner loaded; '+failedOptional+' other Adsterra placement(s) could not load.'
      : 'Adsterra units initialized. Actual ad display depends on Adsterra delivery and visitor ad-blocking settings.');
  })().catch(error=>{
    console.error('Adsterra setup error:',error);
    section?.classList.add('hidden');
    setAdsterraStatus(error?.message||'Adsterra could not be initialized.',true);
    adsterraLoadPromise=null;
  });
  return adsterraLoadPromise;
}

window.addEventListener('pusoai:cookie-consent-changed',event=>{
  applyAdSenseSettings(data.settings||{});
  applyAdsterraSettings(data.settings||{});
  if(event.detail?.analytics===true&&event.detail?.previous?.analytics!==true)trackVisit();
  // Reload only when a visitor withdraws advertising consent, so previously
  // loaded AdSense code is not kept active in the current page session.
  if(event.detail?.previous?.advertising===true&&event.detail?.advertising===false)window.location.reload();
});

function applySiteSettings(){
  const settings=data.settings||{};
  const siteName=String(settings.siteName||'PusoAI').trim()||'PusoAI';
  const heroText=String(settings.hero||'Every image starts with inspiration.').trim()||'Every image starts with inspiration.';
  const seoTitle=siteName+' | AI Image Generator & Creative Photo Gallery';
  document.title=seoTitle;
  const headerBrand=document.querySelector('.pg-top-brand > span:last-child');
  if(headerBrand)headerBrand.textContent=siteName;
  const footerBrand=document.querySelector('footer .brand');
  if(footerBrand)footerBrand.textContent=siteName;
  const heroHeading=document.getElementById('pg-hero-title');
  if(heroHeading)heroHeading.textContent=heroText;
  const headerLink=document.querySelector('.pg-top-brand');
  if(headerLink){headerLink.setAttribute('aria-label',siteName+' Home');}
  const ogTitle=document.querySelector('meta[property="og:title"]');
  if(ogTitle)ogTitle.content=seoTitle;
  const twitterTitle=document.querySelector('meta[name="twitter:title"]');
  if(twitterTitle)twitterTitle.content=seoTitle;
  let customStyle=document.getElementById('ownerCustomStyles');
  if(settings.customCss){
    if(!customStyle){customStyle=document.createElement('style');customStyle.id='ownerCustomStyles';document.head.appendChild(customStyle);}
    customStyle.textContent=String(settings.customCss);
  }else if(customStyle){customStyle.remove();}
  updateEmailLinks(settings.email||'pusoai001@gmail.com');
  applyTextAnimation();
  void applyAdSenseSettings(settings);
  void applyAdsterraSettings(settings);
}
function setAdminSettingStatus(id,message,isError=false){
  const el=document.getElementById(id);
  if(!el)return;
  el.textContent=message;
  el.classList.toggle('error',!!isError);
}
async function saveSharedSettingsPatch(patch,options={}){
  if(!requireAdmin()){
    const message='Only the signed-in owner can save website settings.';
    if(options.statusId)setAdminSettingStatus(options.statusId,message,true);
    return false;
  }
  if(!sbClient){
    const message='Supabase is unavailable. Refresh the page and try again.';
    if(options.statusId)setAdminSettingStatus(options.statusId,message,true);
    toast(message);
    return false;
  }
  const button=options.buttonId?document.getElementById(options.buttonId):null;
  const oldLabel=button?.textContent||'';
  if(button){button.disabled=true;button.textContent='Saving…';}
  if(options.statusId)setAdminSettingStatus(options.statusId,'Saving this setting to Supabase…');
  setSharedSettingsStatus('Saving '+(options.label||'setting')+' for all visitors…');
  try{
    /* Read the latest shared row first, then merge only this button's field.
       This prevents an unsaved value in another input from overwriting live settings. */
    const {data:currentRow,error:readError}=await sbClient.from(SITE_SETTINGS_TABLE)
      .select('settings').eq('id','global').maybeSingle();
    if(readError)throw readError;
    const current=normalizeSiteSettings(currentRow?.settings||data.settings);
    const nextSettings=normalizeSiteSettings({...current,...patch});
    const {data:row,error}=await sbClient.from(SITE_SETTINGS_TABLE).upsert({
      id:'global',settings:nextSettings,updated_at:new Date().toISOString()
    },{onConflict:'id'}).select('settings').single();
    if(error)throw error;
    data.settings=normalizeSiteSettings(row?.settings||nextSettings);
    categories=data.settings.categories.slice();
    data.categories=categories.slice();
    save();
    sharedSettingsLoadError='';
    applySiteSettings();
    subscribeToSharedSettings();
    const message=(options.label||'Setting')+' saved successfully. Visitors will see the update.';
    if(options.statusId)setAdminSettingStatus(options.statusId,message);
    setSharedSettingsStatus(message);
    toast(message);
    return true;
  }catch(error){
    console.error('Individual website setting save failed:',options.label||'setting',error);
    const message=sharedSettingsErrorMessage(error);
    if(options.statusId)setAdminSettingStatus(options.statusId,'Save failed: '+message,true);
    setSharedSettingsStatus('Save failed: '+message,true);
    toast('Could not save '+(options.label||'setting')+': '+message);
    return false;
  }finally{
    if(button){button.disabled=false;button.textContent=oldLabel;}
  }
}
async function saveAdminSettingField(key,inputId,buttonId,statusId,label){
  const input=document.getElementById(inputId);
  if(!input)return false;
  let value=input.type==='checkbox'?input.checked:String(input.value??'').trim();
  if(key==='siteName'&&!value){
    setAdminSettingStatus(statusId,'Site name cannot be empty.',true);return toast('Enter a site name.');
  }
  if(key==='email'&&value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)){
    setAdminSettingStatus(statusId,'Enter a valid email address.',true);return toast('Please check the contact email address.');
  }
  if(key==='hero'&&!value){
    setAdminSettingStatus(statusId,'Hero title cannot be empty.',true);return toast('Enter a hero title.');
  }
  if(key==='adsensePublisher'&&!ADSENSE_PUBLISHER_PATTERN.test(value)){
    setAdminSettingStatus(statusId,'Use ca-pub- followed by exactly 16 digits.',true);return toast('Please check the AdSense Publisher ID.');
  }
  if(key==='adsenseSlot'&&value&&!ADSENSE_SLOT_PATTERN.test(value)){
    setAdminSettingStatus(statusId,'Slot ID must contain 6–20 digits, or be left empty.',true);return toast('Please check the AdSense slot ID.');
  }
  if(key==='adsenseEnabled'&&value){
    const saved=normalizeSiteSettings(data.settings);
    if(!ADSENSE_PUBLISHER_PATTERN.test(saved.adsensePublisher)){
      setAdminSettingStatus(statusId,'Save a valid Publisher ID first.',true);return toast('Save the AdSense Publisher ID first.');
    }
    if(saved.adsenseSlot&&!ADSENSE_SLOT_PATTERN.test(saved.adsenseSlot)){
      setAdminSettingStatus(statusId,'Save a valid ad slot ID first, or clear it.',true);return toast('Please fix the AdSense slot ID first.');
    }
  }
  if(key==='customCss'&&value.length>30000){
    setAdminSettingStatus(statusId,'Custom CSS is too long (maximum 30,000 characters).',true);return toast('Custom CSS is too long.');
  }
  return saveSharedSettingsPatch({[key]:value},{
    buttonId,statusId,label,
  });
}
function tabs(){document.querySelectorAll('.menu button').forEach(b=>b.onclick=()=>{if(!requireAdmin())return;const tabName=b.dataset.tab;document.querySelectorAll('.menu button').forEach(x=>x.classList.remove('active'));b.classList.add('active');document.querySelectorAll('.tab').forEach(x=>x.classList.add('hidden'));const tab=document.getElementById('tab-'+tabName);if(!tab)return;tab.classList.remove('hidden');document.getElementById('adminTitle').textContent=b.textContent.trim();populateAdminTab(tabName)})}
function subscribeToAdminAuth(){
  if(!CLOUD_ENABLED||!sbClient||adminAuthListenerAttached)return;
  // bootAdmin() runs before the Supabase SDK is lazy-loaded. Attach exactly once
  // after initializeSupabaseClient() has created the client.
  adminAuthListenerAttached=true;
  sbClient.auth.onAuthStateChange((event,session)=>{
    const email=String(session?.user?.email||'').toLowerCase();
    cloudSession=(session&&email===OWNER_EMAIL)?session:null;
    if(cloudSession){
      // Keep the original 10-minute deadline across token refresh events.
      if(event==='SIGNED_IN'&&!storageGet(ADMIN_LOGIN_AT,'session'))storageSet(ADMIN_LOGIN_AT,String(Date.now()),'session');
      scheduleAdminAutoLogout();
    }else{
      clearAdminAutoLogoutTimer();
      storageRemove(ADMIN_LOGIN_AT,'session');
      closeAdmin();
    }
    // Also refresh the private owner route if another tab signs in or out.
    window.dispatchEvent(new Event('hashchange'));
  });
}
function bootAdmin(){
  document.getElementById('adminClose').onclick=closeAdmin;
  document.getElementById('adminLogoutMobile').onclick=()=>document.getElementById('adminLogout').click();
  document.getElementById('analyticsPeriod').onchange=e=>{analyticsDays=Number(e.target.value)||30;void fetchTrafficAnalytics(true)};
  document.getElementById('analyticsMetric').onchange=e=>{analyticsMetric=e.target.value;renderAnalyticsDashboard()};
  document.getElementById('refreshDashboard').onclick=()=>{void loadRemotePhotos().then(ok=>{if(ok){renderGallery();updateStats();updateHeroFeatured();}});void fetchTrafficAnalytics(true)};
  const refreshUsersTrafficButton=document.getElementById('refreshUsersTraffic');
  if(refreshUsersTrafficButton)refreshUsersTrafficButton.onclick=()=>void fetchTrafficAnalytics(true);
  document.getElementById('adminToday').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric',year:'numeric'});
  document.getElementById('adminLogout').onclick=async()=>{
    clearAdminAutoLogoutTimer();
    storageRemove(ADMIN_LOGIN_AT,'session');
    // Leave the private owner route on manual logout so the login dialog does not reopen.
    if(location.hash.toLowerCase()==='#owner')history.replaceState(history.state,'',location.pathname+location.search);
    try{if(CLOUD_ENABLED&&sbClient)await sbClient.auth.signOut();}
    catch(error){console.warn('Manual admin sign-out failed:',error);}
    storageRemove(ADMIN_SESSION,'session');cloudSession=null;closeAdmin();window.dispatchEvent(new Event('hashchange'));toast('Logged out');
  };
  document.getElementById('savePhoto').onclick=event=>{event.preventDefault();void savePhoto();};
  document.getElementById('clearPhotoForm').onclick=event=>{event.preventDefault();clearForm();const status=document.getElementById('adminUploadStatus');if(status)status.textContent='Form cleared. Choose a file to upload a new photo.';};
  document.getElementById('cancelPhotoEdit').onclick=()=>{clearForm();const status=document.getElementById('adminUploadStatus');if(status)status.textContent='Edit canceled. No photo changes were saved.';};
  const photoNameInput=document.getElementById('photoName');
  photoNameInput.addEventListener('input',()=>{delete photoNameInput.dataset.autoGenerated;});
  ['photoCaption','photoTags'].forEach(id=>{
    document.getElementById(id)?.addEventListener('input',refreshAutoAdminPhotoName);
  });
  document.getElementById('photoCategory').addEventListener('change',refreshAutoAdminPhotoName);
  document.getElementById('photoFile').addEventListener('change',event=>{
    const selected=event.target.files?.[0];
    const editing=!!document.getElementById('editingId').value;
    const hint=document.getElementById('photoEditCurrentHint');
    const status=document.getElementById('adminUploadStatus');
    if(selected&&photoNameInput&&(!photoNameInput.value.trim()||photoNameInput.dataset.autoGenerated==='true')){
      photoNameInput.value=suggestAdminPhotoName(selected);
      photoNameInput.dataset.autoGenerated='true';
    }
    if(selected&&editing){
      if(hint)hint.textContent='New file selected: '+selected.name+'. The existing media will be replaced only after you save.';
      if(status)status.textContent='Ready to replace the current media with '+selected.name+'. The suggested photo name can be reviewed before saving.';
    }else if(selected&&status){
      status.textContent='Ready to upload '+selected.name+'. Auto photo name: '+(photoNameInput?.value||'Creative Photo')+'.';
    }
  });
  document.getElementById('optimizeGalleryImages').onclick=optimizeExistingGalleryImages;
  document.getElementById('adminPhotoSearch').oninput=renderAdminPhotos;
  ['adminPhotoTypeFilter','adminPhotoCategoryFilter','adminPhotoSort'].forEach(id=>{
    const control=document.getElementById(id);
    if(control)control.addEventListener('change',renderAdminPhotos);
  });
  document.getElementById('refreshAdminPhotos').onclick=async event=>{
    const button=event.currentTarget;
    button.disabled=true;button.textContent='Refreshing…';
    try{
      if(CLOUD_ENABLED){
        const success=await loadRemotePhotos();
        if(!success)throw new Error(remotePhotoLoadError||'Could not refresh the gallery.');
      }
      renderAdminPhotos();updateStats();
      toast('Gallery list refreshed.');
    }catch(error){
      toast('Refresh failed: '+(error?.message||'Check Supabase connection.'));
    }finally{
      button.disabled=false;button.textContent='↻ Refresh';
    }
  };
  document.querySelectorAll('[data-admin-quick-tab]').forEach(button=>button.addEventListener('click',()=>{
    const tab=document.querySelector('.menu button[data-tab="'+button.dataset.adminQuickTab+'"]');
    tab?.click();
  }));
  document.getElementById('addCategory').onclick=addCategory;
  document.getElementById('saveSiteName').onclick=()=>void saveAdminSettingField('siteName','siteName','saveSiteName','siteNameSaveStatus','Site name');
  document.getElementById('saveContactEmail').onclick=()=>void saveAdminSettingField('email','siteEmail','saveContactEmail','contactEmailSaveStatus','Contact email');
  document.getElementById('saveHeroTitle').onclick=()=>void saveAdminSettingField('hero','siteHero','saveHeroTitle','heroTitleSaveStatus','Hero title');
  document.getElementById('saveAdSenseEnabled').onclick=()=>void saveAdminSettingField('adsenseEnabled','adsenseEnabled','saveAdSenseEnabled','adsenseEnabledSaveStatus','AdSense status');
  document.getElementById('saveAdsterraEnabled').onclick=()=>void saveAdminSettingField('adsterraEnabled','adsterraEnabled','saveAdsterraEnabled','adsterraEnabledSaveStatus','Adsterra status');
  document.getElementById('saveAdSensePublisher').onclick=()=>void saveAdminSettingField('adsensePublisher','adsensePublisher','saveAdSensePublisher','adsensePublisherSaveStatus','AdSense Publisher ID');
  document.getElementById('saveAdSenseSlot').onclick=()=>void saveAdminSettingField('adsenseSlot','adsenseSlot','saveAdSenseSlot','adsenseSlotSaveStatus','AdSense display slot ID');
  document.getElementById('saveCustomCss').onclick=()=>void saveAdminSettingField('customCss','customCss','saveCustomCss','customCssSaveStatus','Custom CSS');
  document.getElementById('saveTextAnimation').onclick=()=>void saveAdminSettingField('textAnimation','textAnimation','saveTextAnimation','textAnimationSaveStatus','Text animation');
  document.getElementById('saveOpenAiApiKey').onclick=saveOpenAiApiKey;
  document.getElementById('saveCloudflareWorkersAiKey').onclick=saveCloudflareWorkersAiKey;
  document.getElementById('saveGeminiApiKey').onclick=saveGeminiApiKey;
  document.getElementById('checkGeminiApiKeyStatus').onclick=checkGeminiApiKeyStatus;
  document.getElementById('removeGeminiApiKey').onclick=removeGeminiApiKey;
  document.getElementById('checkCloudflareWorkersAiStatus').onclick=checkCloudflareWorkersAiStatus;
  document.getElementById('removeCloudflareWorkersAiKey').onclick=removeCloudflareWorkersAiKey;
  document.getElementById('checkOpenAiApiKeyStatus').onclick=checkOpenAiApiKeyStatus;
  document.getElementById('removeOpenAiApiKey').onclick=removeOpenAiApiKey;
  const migrateBtn=document.getElementById('migrateLocalPhotos');
  if(migrateBtn)migrateBtn.onclick=migrateLocalPhotos;
  const refreshInboxBtn=document.getElementById('refreshCommentInbox');
  if(refreshInboxBtn)refreshInboxBtn.onclick=()=>renderAdminComments();
  const refreshReportsBtn=document.getElementById('refreshReports');
  if(refreshReportsBtn)refreshReportsBtn.onclick=()=>void renderReports();
  const refreshSubsBtn=document.getElementById('refreshUserSubmissions');
  if(refreshSubsBtn)refreshSubsBtn.onclick=()=>renderUserSubmissions();
  tabs();
  subscribeToAdminAuth();
}
function showGalleryLoading(){
  const grid=document.getElementById('photoGrid');
  if(!grid)return;
  grid.innerHTML=Array.from({length:8},()=>'<article class="photo-card skeleton-card" aria-label="Loading photo"><div class="thumb"></div></article>').join('');
}
async function initializeCloudData(){
  if(!CLOUD_ENABLED)return;
  if(!sbClient){
    remotePhotoLoadError=remotePhotoLoadError||'Supabase is unavailable. Showing the cached gallery where available.';
    renderGallery();
    return;
  }
  const restoreOwnerSession=(async()=>{
    try{
      const sessionResult=await sbClient.auth.getSession();
      const session=sessionResult.data?.session||null;
      const email=String(session?.user?.email||'').toLowerCase();
      if(session&&email===OWNER_EMAIL){
        cloudSession=session;
        scheduleAdminAutoLogout();
      }else{
        cloudSession=null;
        if(session)await sbClient.auth.signOut();
      }
    }catch(error){
      cloudSession=null;
      console.error('Supabase session restore error:',error);
    }
  })();
  // Public photos, shared settings and owner-session restoration happen together.
  await Promise.allSettled([loadRemotePhotos(),loadSharedSettings(),restoreOwnerSession]);
  photos.forEach(photo=>{
    photo.comments=Array.isArray(photo.comments)?photo.comments:[];
    photo.mediaType=photo.mediaType||'image';
    photo.like=photo.like!==false;
    photo.download=photo.download!==false;
  });
  try{save()}catch(cacheError){console.warn('Cloud gallery cache save failed:',cacheError)}
  subscribeToPublicPhotos();
  subscribeToSharedSettings();
  renderCategories();
  renderGallery();
  updateHeroFeatured();
  if(location.hash.toLowerCase()==='#owner'&&isAdmin()){
    document.getElementById('login')?.classList.remove('open');
    openAdmin();
  }
}
async function bootApp(){
  // Render cached/static content and attach controls before waiting for cloud requests.
  photos.forEach(photo=>{
    photo.comments=Array.isArray(photo.comments)?photo.comments:[];
    photo.mediaType=photo.mediaType||'image';
    photo.like=photo.like!==false;
    photo.download=photo.download!==false;
  });
  if(!CLOUD_ENABLED&&!photos.length)seed();
  if(CLOUD_ENABLED)sharedSettingsLoadError='Shared settings are loading; AdSense is temporarily paused.';
  try{save()}catch(cacheError){console.warn('Local cache save failed:',cacheError)}
  ensureAnalytics();
  trackVisit();
  setupPublic();
  setupUserUpload();
  setupFeaturedPhotoOpen();
  bootAdmin();
  applyTextAnimation();
  renderCategories();
  if(CLOUD_ENABLED&&!photos.length)showGalleryLoading();
  else renderGallery();
  updateHeroFeatured();
  applySiteSettings();
  if(location.hash.toLowerCase()==='#owner'&&isAdmin()){
    document.getElementById('login')?.classList.remove('open');
    openAdmin();
  }
  if(location.hash.startsWith('#photo=')){
    let id='';
    try{id=decodeURIComponent(location.hash.slice(7));}catch(_error){id=location.hash.slice(7);}
    if(id)setTimeout(()=>openPhoto(id),200);
  }
}
async function startPusoAI(){
  // Start rendering and attach all public controls before loading external SDKs.
  await bootApp();
  if(!CLOUD_ENABLED)return;
  try{
    await loadSupabaseLibrary();
    initializeSupabaseClient();
    subscribeToAdminAuth();
    await initializeCloudData();
    // bootApp() runs before the Supabase SDK loads; record this initial page view
    // now that the client and owner session are ready.
    recordVisitorEvent('page_view');
  }catch(error){
    remotePhotoLoadError=error?.message||'Supabase could not be loaded.';
    console.error('Supabase lazy-load failed:',error);
    renderGallery();
  }
}
window.editPhoto=editPhoto;window.deletePhoto=deletePhoto;window.removeCategory=removeCategory;window.editComment=editComment;window.deleteComment=deleteComment;window.replySharedComment=replySharedComment;
startPusoAI();
