import {makeAuth} from './auth.js'
import * as demoStore from './demo-store.js'
const root = document.querySelector('#app')
const nav = document.querySelector('#nav')
const admin = document.body.dataset.admin === 'true'
const cfg = await fetch(new URL('config.json',import.meta.url),{cache:'no-store'}).then(r=>r.json())
const auth = makeAuth(cfg,admin)
const campuses = {osu:'Ohio State', umich:'Michigan'}
const categories = ['Dorm essentials','Electronics','Kitchen supplies','Household','Sports & transportation']
let campus = localStorage.getItem('cx-campus') || 'osu'
let listings = [], mine = [], queue = [], epoch = 0
let cart = JSON.parse(sessionStorage.getItem('cx-cart') || '{}')
let noticeTimer, nextPage='', editing=null
let query='',category='',reviewCampus=''
const E = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const money = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100)
const route = () => location.hash.slice(1) || (admin?'review':'home')
function go(path){if(location.hash.slice(1)===path)render();else location.hash=path}
function msg(s){clearTimeout(noticeTimer);document.querySelector('#status').textContent=s;noticeTimer=setTimeout(()=>document.querySelector('#status').textContent='',6500)}
function button(text,action,id='',secondary=false){return '<button class="'+(secondary?'secondary':'')+'" data-action="'+action+'" data-id="'+E(id)+'">'+E(text)+'</button>'}
function link(path,text){return '<a href="#'+E(path)+'">'+E(text)+'</a>'}
function options(values,current){return values.map(v=>'<option '+(v===current?'selected':'')+'>'+E(v)+'</option>').join('')}
function avatar(x){if(typeof x.photo==='string' && /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(x.photo))return '<img class="avatar" alt="" src="'+E(x.photo)+'">';const photo=Number.isInteger(x.portrait) && x.portrait>=0 && x.portrait<=2
return '<span aria-hidden="true" class="avatar '+(photo?'portrait':'')+'" style="background-position:'+((x.portrait||0)*50)+'% center">'+(photo?'':E(x.name.slice(0,1)))+'</span>'}
const pickup = x => x.method==='meetup'?x.pickup:'Consignment · '+x.pickup
const ids = () => cart[campus] || []
function saveCart(values){cart[campus]=values;sessionStorage.setItem('cx-cart',JSON.stringify(cart));sessionStorage.removeItem('cx-request')}
async function api(path,data,secure=true){
  if(!admin && auth.isDemo()){
    const student=auth.claims()
    if(path==='/mine')return demoStore.myListings(student)
    if(path==='/listings' && data)return demoStore.submitListing(student,data)
    if(path==='/reservations'){
      const remote=await fetchApi('/listings?campus='+student.campus,null,false)
      return demoStore.reserve(student,data,remote)
    }
  }
  if(admin && path==='/review'){
    if(data?.id?.startsWith('demo-')){
      await fetchApi('/review',null,true)
      return demoStore.reviewListing(data)
    }
    const result=await fetchApi(path,data,secure)
    return data?result:[...demoStore.pendingListings(),...result]
  }
  return fetchApi(path,data,secure)
}
async function fetchApi(path,data,secure){
  if(!cfg.api)throw Error('The AWS marketplace is not connected yet.')
  const headers={}
  if(secure){if(!auth.token())throw Error('Please sign in.');headers.Authorization='Bearer '+auth.token()}
  if(data)headers['Content-Type']='application/json'
  const r=await fetch(cfg.api+path,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined})
  const out=await r.json()
  if(secure && r.status===401){auth.signOut();nextPage=route();go('account')}
  if(!r.ok)throw Error(out.error || out.message || 'Request failed.')
  return out
}
function header(){
  document.body.dataset.campus=campus
  nav.innerHTML='<nav><a class="brand" href="#'+(admin?'review':'home')+'"><b>CE</b> Campus Exchange</a>'+
    (admin?'Review desk':link('browse','Browse listings')+link('sell','Sell an item')+link('mine','My listings')+link('cart','Cart ('+ids().length+')')+link('home',campuses[campus]))+
    (auth.claims()?button('Sign out','logout','',true):link('account','Sign in'))+'</nav>'
}
function productDetails(x){
  return (x.brand_model?'<p class="model">'+E(x.brand_model)+'</p>':'')+
    (x.specs?'<p class="specs">'+E(x.specs)+'</p>':'')
}
let samples
async function catalogRows(){
  const rows=cfg.api?await api('/listings?campus='+campus,null,false):null
  if(rows && rows.every(x=>Object.hasOwn(x,'image_file')))return rows
  // Older API deployments provide availability and prices but omit sample product details.
  samples ??= await fetch(new URL('demo.json',import.meta.url)).then(r=>{
    if(!r.ok)throw Error('Could not load sample product details.')
    return r.json()
  })
  if(!rows)return samples
  return rows.map(x=>{
    const seed=samples.find(s=>s.id===x.id && s.seller===x.seller && s.campus===x.campus)
    if(!seed || Object.hasOwn(x,'image_file'))return x
    return {...x,image_file:seed.image_file,brand_model:seed.brand_model,specs:seed.specs,
      description:x.description==='Available for campus pickup during move-out.'?seed.description:x.description}
  })
}
function card(x){
  const file=x.image_file
  const image=file && /^[a-z0-9-]+\.jpg$/.test(file)
    ? '<img class="item-image" loading="lazy" width="800" height="600" src="'+new URL('items/'+file,import.meta.url).href+'" alt="'+E([x.brand_model,x.title].filter(Boolean).join(' — '))+'">' : ''
  return '<article class="card">'+image+'<div class="line"><span class="eyebrow">'+E(x.category)+'</span><strong class="price">'+money(x.price)+'</strong></div>'+
    '<h3>'+E(x.title)+'</h3>'+productDetails(x)+'<p class="seller-note">'+E(x.description)+'</p><small>'+E(x.item_condition)+' · '+E(pickup(x))+
    '</small><a class="seller" href="#seller/'+encodeURIComponent(x.seller)+'">'+avatar(x)+E(x.name)+'</a>'+button(ids().includes(x.id)?'View cart':'Add to cart','add',x.id,true)+'</article>'
}
function grid(rows){
  if(!rows.length)return '<p class="panel">No listings match this selection.</p>'
  const credit=rows.some(x=>x.image_file)?'<p class="image-credit"><small>Sample listing photos are AI-generated.</small></p>':''
  return '<div class="grid">'+rows.map(card).join('')+'</div>'+credit
}
function shelf(){return grid(listings.filter(x=>(!category || x.category===category) && [x.title,x.name,x.brand_model,x.specs].join(' ').toLowerCase().includes(query.toLowerCase())))}
function account(){
const liveForm='<form id="live-account"><label>Email<input type="email" name="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></form>'
if(admin)return '<h1>Reviewer sign in</h1>'+liveForm
return '<h1>Enter the student demo</h1><form id="account"><label>Test email<input type="email" name="email" placeholder="alex@example.test" maxlength="254" required></label><small>Use a made-up address. Demo activity stays in this browser.</small><label>Campus<select name="campus">'+Object.entries(campuses).map(([k,v])=>'<option value="'+k+'" '+(k===campus?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button>Enter marketplace</button></form><details><summary>Use an existing AWS-backed marketplace account</summary>'+liveForm+'</details>'
}
function sellForm(){
const saved=JSON.parse(sessionStorage.getItem('cx-draft')||'null');const x=editing||(saved?.campus===campus?saved:{})
return '<h1>'+ (editing?'Revise your listing':'Sell an item')+'</h1><form id="sell"><span class="eyebrow">'+campuses[campus]+'</span><label>Seller profile photo (optional)<input name="portraitFile" type="file" accept="image/jpeg,image/png,image/webp"></label><label>Item title<input required maxlength="100" name="title" value="'+E(x.title)+'"></label><div class="row"><label>Asking price ($)<input required type="number" min="0" max="100000" step=".01" name="price" value="'+(editing?x.price/100:E(x.price||''))+'"></label><label>Category<select name="category">'+options(categories,x.category)+'</select></label><label>Condition<select name="item_condition">'+options(['Like new','Good','Fair'],x.item_condition||'Good')+'</select></label></div><label>Brand and model (optional)<input name="brand_model" maxlength="100" value="'+E(x.brand_model)+'" placeholder="e.g. Dell P2419H"></label><label>Specifications (optional)<input name="specs" maxlength="240" value="'+E(x.specs)+'" placeholder="Size, capacity or connections"></label><label>Description<textarea placeholder="What did you use it for? Include wear, missing parts and what comes with it."  required maxlength="1000" name="description">'+E(x.description)+'</textarea></label><label>Exchange method<select name="method"><option value="meetup">Free campus meetup</option><option value="consignment" '+(x.method==='consignment'?'selected':'')+'>Request consignment</option></select></label><small>For consignment, a reviewer must confirm the storage period, location and fee with you before accepting the item.</small><label>Preferred pickup area<input required maxlength="80" name="pickup" value="'+E(x.pickup)+'" placeholder="Campus area or public meeting point"></label><button>Submit for review</button></form>'
}
function groups(rows){
 const groups=new Map()
 for(const x of rows){const k=JSON.stringify([x.seller,x.method,x.pickup]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x)}
 return [...groups.values()]
}
function basket(review){
 const selected=ids().map(id=>listings.find(x=>x.id===id)).filter(Boolean)
 const stale=ids().filter(id=>!selected.some(x=>x.id===id))
 return '<h1>'+(review?'Review your reservation':'Your cart')+'</h1>'+stale.map(id=>'<div class="notice">Item no longer available. '+button('Remove','remove',id,true)+'</div>').join('')+
 groups(selected).map(rows=>{const x=rows[0];const more=listings.filter(i=>i.seller===x.seller && i.method===x.method && i.pickup===x.pickup && !ids().includes(i.id)).slice(0,2)
 return '<section class="panel"><div class="row">'+avatar(x)+'<h2>'+E(x.name)+'</h2></div><p>'+E(pickup(x))+'</p>'+rows.map(i=>'<div class="line pickup"><strong>'+E(i.title)+'</strong><span>'+money(i.price)+' '+(review?'':button('Remove','remove',i.id,true))+'</span></div>').join('')+
 (!review&&more.length?'<div class="summary"><strong>Also available from '+E(x.name.split(' ')[0])+'</strong><p>Pick up these items together.</p>'+more.map(i=>'<div class="line pickup">'+E(i.title)+' · '+money(i.price)+button('Add','add',i.id,true)+'</div>').join('')+'</div>':'')+'</section>'}).join('')+
 (selected.length?'<div class="line"><strong>Total '+money(selected.reduce((a,x)=>a+x.price,0))+'</strong>'+(!stale.length?button(review?'Confirm reservation':'Checkout',review?'reserve':'checkout'):'')+'</div>':'<p>Your cart is empty. '+link('browse','Browse listings')+'</p>')
}
async function render(){
 const seq=++epoch,p=route(),me=auth.claims();header()
 const guarded=['mine','review','confirm']
 if(guarded.includes(p)&&!me){nextPage=p;root.innerHTML=account();return}
 try{
 let page=''
 if(p==='home')page='<section class="hero"><span class="eyebrow">Student marketplace</span><h1>Moving in or moving out?</h1><p>Buy from students on your campus. Sell what you can’t take with you.</p></section><h2>Choose your campus</h2><div class="grid">'+[['osu','Ohio State University','Columbus, Ohio','ohio'],['umich','University of Michigan','Ann Arbor, Michigan','michigan']].map(([key,name,city,cls])=>'<button class="school '+cls+'" data-action="campus" data-id="'+key+'"><strong>'+name+'</strong>'+city+' →</button>').join('')+'</div>'
 else if(p==='account')page=account()
 else if(p==='sell')page=sellForm()
 else if(p==='mine'){
 const rows=await api('/mine');if(seq!==epoch)return;mine=rows
 page='<h1>My listings</h1>'+rows.map(x=>'<article class="panel"><div class="line"><h3>'+E(x.title)+'</h3><span class="pill">'+E(x.status)+'</span></div><p>'+E(x.note||'')+'</p>'+(x.status==='Changes requested'?button('Revise listing','revise',x.id):'')+'</article>').join('')+(!rows.length?'No submissions yet. '+link('sell','Sell an item'):'')
 }else if(p==='review'&&admin){
 const rows=await api('/review');if(seq!==epoch)return;queue=rows
 const filtered=rows.filter(x=>!reviewCampus||x.campus===reviewCampus)
 page='<h1>Pending review</h1><label>Campus<select id="reviewCampus"><option value="">Both campuses</option>'+Object.entries(campuses).map(([k,v])=>'<option value="'+k+'" '+(k===reviewCampus?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+filtered.map(x=>'<article class="panel"><span class="eyebrow">'+campuses[x.campus]+' · '+(x.id.startsWith('demo-')?'Browser demo · ':'')+E(x.category)+'</span><h2>'+E(x.title)+' · '+money(x.price)+'</h2>'+productDetails(x)+'<p>'+E(x.description)+'</p><p>'+E(x.name)+' · '+E(x.item_condition)+' · '+E(pickup(x))+'</p><div class="row">'+button('Approve & publish','approve',x.id)+button('Request changes','changes',x.id,true)+'</div></article>').join('')+(!filtered.length?'<p>No listings awaiting review.</p>':'')
 }else if(p==='receipt'){
 const r=JSON.parse(sessionStorage.getItem('cx-receipt')||'null')
 page=r?'<div class="hero"><span class="eyebrow">Reservation confirmed</span><h1>Your pickup is reserved.</h1><strong>'+r.items+' items · '+r.pickups+' pickup'+(r.pickups===1?'':'s')+'</strong><p>Confirmation '+E(r.id)+'</p><p>Total '+money(r.total)+'</p></div>'+link('browse','Continue browsing'):'No recent reservation.'
 }else{
 const rows=await catalogRows()
 if(seq!==epoch)return
 const remote=rows.filter(x=>x.campus===campus)
 listings=!admin&&(auth.isDemo()||!me)?demoStore.demoShelf(remote,campus):remote
 if(p==='cart'||p==='confirm')page=basket(p==='confirm')
 else if(p.startsWith('seller/')){const items=listings.filter(x=>x.seller===decodeURIComponent(p.slice(7)));page=link('browse','← Browse listings')+'<div class="hero">'+(items.length?avatar(items[0])+'<h1>'+E(items[0].name)+'’s listings</h1>':'<h1>Seller listings</h1>')+'<p>'+campuses[campus]+' · '+items.length+' available</p></div>'+grid(items)}
 else page='<section class="hero"><span class="eyebrow">'+campuses[campus]+' campus market</span><h1>Browse listings</h1><p>Secondhand finds from students near you.</p></section><div class="row filters"><input id="search" aria-label="Search listings" placeholder="Search items, brands or sellers" value="'+E(query)+'"><select id="category" aria-label="Category"><option value="">All categories</option>'+options(categories,category)+'</select></div><div id="shelf">'+shelf()+'</div>'
 }
 if(seq===epoch)root.innerHTML=(!cfg.api?'<div class="notice">Catalog preview · Account and transaction services are awaiting AWS deployment.</div>':'')+page
 }catch(err){if(seq===epoch){root.innerHTML='<section class="panel"><h2>Unable to load this page</h2><p>'+E(err.message)+'</p>'+button('Try again','retry')+'</section>'}}
}
document.addEventListener('input',e=>{if(e.target.id==='search'||e.target.id==='category'){if(e.target.id==='search')query=e.target.value;else category=e.target.value;document.querySelector('#shelf').innerHTML=shelf()}})
document.addEventListener('change',e=>{if(e.target.id==='reviewCampus'){reviewCampus=e.target.value;render()}})
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return
 const id=b.dataset.id,a=b.dataset.action
 try{
 if(a==='campus'){if(auth.isDemo()&&auth.claims().campus!==id)auth.signOut();campus=id;localStorage.setItem('cx-campus',id);editing=null;query='';category='';go('browse')}
 if(a==='logout'){auth.signOut();sessionStorage.removeItem('cx-receipt');editing=null;go(admin?'review':'home')}
 if(a==='retry')render()
 if(a==='add'){if(ids().includes(id))go('cart');else{saveCart([...ids(),id]);await render();msg('Added to cart.')}}
 if(a==='remove'){saveCart(ids().filter(i=>i!==id));render()}
 if(a==='checkout')go('confirm')
 if(a==='revise'){editing=mine.find(x=>x.id===id);campus=editing.campus;go('sell')}
 if(a==='approve'||a==='changes'){const note=a==='changes'?prompt('What should the student change?'):'';if(a==='changes'&&!note?.trim())return;b.disabled=true;await api('/review',{id,status:a==='approve'?'Listed':'Changes requested',note});await render();msg('Review saved.')}
 if(a==='reserve'){b.disabled=true;const requestId=sessionStorage.getItem('cx-request')||crypto.randomUUID();sessionStorage.setItem('cx-request',requestId)
 const result=await api('/reservations',{campus,ids:ids(),requestId});const selected=listings.filter(x=>ids().includes(x.id))
 sessionStorage.setItem('cx-receipt',JSON.stringify({...result,items:selected.length,pickups:groups(selected).length}));saveCart([]);go('receipt')}
 }catch(err){msg(err.message)}finally{b.disabled=false}
})
async function thumbnail(file){
 if(file.size>8000000)throw Error('Choose a portrait smaller than 8 MB.')
 const img=await createImageBitmap(file)
 try{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=72
   const side=Math.min(img.width,img.height)
   canvas.getContext('2d').drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,72,72)
   return canvas.toDataURL('image/webp',0.65)
 }finally{img.close()}
}
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f));const b=f.querySelector('button');b.disabled=true
 try{
 if(f.id==='sell'){
 const file=d.portraitFile;delete d.portraitFile
 if(!auth.claims()){msg('Sign in before submitting your listing.');nextPage='sell';sessionStorage.setItem('cx-draft',JSON.stringify({...d,campus}));go('account');return}
 const photo=file?.size?await thumbnail(file):null
 await api('/listings',{...d,photo,campus,id:editing?.id,price:Math.round(Number(d.price)*100)});editing=null;sessionStorage.removeItem('cx-draft');go('mine');msg('Submitted for review.')
 }else{
   const email=d.email.trim()
   if(f.id==='live-account')await auth.signIn(email,d.password)
   else{await auth.enterDemo(email,d.campus);campus=d.campus;localStorage.setItem('cx-campus',campus)}
   const dest=nextPage||(admin?'review':'browse');nextPage='';go(dest)
 }
 }catch(err){msg(err.message)}finally{b.disabled=false}
})
window.addEventListener('hashchange',render)
render()
