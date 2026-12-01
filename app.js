import {makeAuth} from './auth.js'
import * as demoStore from './demo-store.js'
const root = document.querySelector('#app')
const nav = document.querySelector('#nav')
const reviewEntry = document.body.dataset.admin === 'true'
const cfg = await fetch(new URL('config.json',import.meta.url),{cache:'no-store'}).then(r=>r.json())
const auth = makeAuth(cfg,reviewEntry)
let admin = auth.isReviewer()
const campuses = {osu:'Ohio State', umich:'Michigan'}
const categories = ['Dorm essentials','Electronics','Kitchen supplies','Household','Sports & transportation']
const schools = {
  osu:{name:'The Ohio State University',city:'Columbus, Ohio',color:'#ba0c2f'},
  umich:{name:'University of Michigan',city:'Ann Arbor, Michigan',color:'#00274c'}
}
let campus = localStorage.getItem('cx-campus') === 'umich' ? 'umich' : 'osu'
function campusEmblem(school){
  // Campus illustrations use the tall, beveled Ohio O and the wide, slab-footed Michigan M.
  const ohio = school === 'osu'
  const viewBox = ohio ? '0 0 90 116' : '0 0 176 118'
  const letter = ohio
    ? '<path fill="#fff" stroke="#a7b1b7" stroke-width="2" fill-rule="evenodd" d="M24 5H66L85 24V92L66 111H24L5 92V24ZM33 30L28 35V81L33 86H57L62 81V35L57 30Z"/>' +
      '<path fill="currentColor" fill-rule="evenodd" d="M25 9H65L81 25V91L65 107H25L9 91V25ZM31 26L24 33V83L31 90H59L66 83V33L59 26Z"/>'
    : '<path fill="currentColor" d="M5 6H56L88 46L120 6H171V25H160V92H171V112H108V92H119V52L88 90L57 52V92H68V112H5V92H16V25H5Z"/>'
  return '<svg class="campus-emblem" viewBox="'+viewBox+'" aria-hidden="true" focusable="false">'+letter+'</svg>'
}
const brandMark='<svg class="brand-mark" aria-hidden="true" viewBox="0 0 48 48" fill="none"><path d="M8 25C7 15 15 7 26 8c-1 10-6 18-18 17Z" fill="currentColor"/><path d="M17 36c-1-11 8-22 25-22-1 18-11 25-25 22Z" fill="currentColor"/><path d="M8 41c6-8 15-15 27-22" stroke="var(--nav-bg)" stroke-width="2.5" stroke-linecap="round"/><path d="m9 41 8-8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>'
let listings = [], mine = [], queue = [], epoch = 0
let cart = JSON.parse(sessionStorage.getItem('cx-cart') || '{}')
let expiryTimer, noticeTimer, nextPage='', editing=null
let query='',category='',reviewCampus=''
const E = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const money = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100)
const route = () => location.hash.slice(1) || (admin || reviewEntry?'review':'home')
function go(path){if(location.hash.slice(1)===path)render();else location.hash=path}
function msg(s){clearTimeout(noticeTimer);document.querySelector('#status').textContent=s;noticeTimer=setTimeout(()=>document.querySelector('#status').textContent='',6500)}
function button(text,action,id='',secondary=false){return '<button class="'+(secondary?'secondary':'')+'" data-action="'+action+'" data-id="'+E(id)+'">'+E(text)+'</button>'}
function link(path,text){return '<a href="#'+E(path)+'">'+E(text)+'</a>'}
function options(values,current){return values.map(v=>'<option '+(v===current?'selected':'')+'>'+E(v)+'</option>').join('')}
function avatar(x){if(typeof x.photo==='string' && /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(x.photo))return '<img class="avatar" alt="" src="'+E(x.photo)+'">';const photo=Number.isInteger(x.portrait) && x.portrait>=0 && x.portrait<=2
return '<span aria-hidden="true" class="avatar '+(photo?'portrait':'')+'" style="background-position:'+((x.portrait||0)*50)+'% center">'+(photo?'':E(x.name.slice(0,1)))+'</span>'}
const pickup = x => x.method==='consignment'?'Consignment · '+x.pickup:x.pickup
const handoff = x => x.method==='delivery'?'Delivery only':x.method==='consignment'?'Consignment pickup':'Meetup only'
const badge = x => '<span class="handoff">'+handoff(x)+'</span>'
const blocked = x => x.status==='Sold'?'Sold out.':Number(x.booked)>=3?'Fully booked. All three reservation spots are taken.':''
function stamps(x){
 if(x.status==='Sold')return '<span class="stamp sold-stamp">Sold out</span>'
 const count=Math.min(3,Number(x.booked)||0)
 return Array.from({length:count},(_,i)=>'<span class="stamp">Reserved '+(i+1)+'/3</span>').join('')
}
function emailLink(email){
 return email?'<a href="mailto:'+E(encodeURIComponent(email))+'">'+E(email)+'</a>':'Email unavailable for this earlier reservation'
}
const ids = () => cart[campus] || []
function saveCart(values){cart[campus]=values;sessionStorage.setItem('cx-cart',JSON.stringify(cart));sessionStorage.removeItem('cx-request')}
async function api(path,data,secure=true){
  if(!admin && auth.isDemo()){
    const student=auth.claims()
    if(path==='/mine')return demoStore.myListings(student,await seedRows())
    if(path==='/sold')return demoStore.markSold(student,data.id,await seedRows())
    if(path==='/reservations' && !data)return demoStore.history(student,await seedRows())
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
function chooseCampus(value){
  if(!Object.hasOwn(schools,value))return
  if(auth.isDemo() && auth.claims().campus!==value)auth.signOut()
  campus=value
  localStorage.setItem('cx-campus',value)
  editing=null
  query=''
  category=''
}
function campusPicker(){
  const choices=Object.entries(schools).map(([id,school])=>'<option value="'+id+'" '+(campus===id?'selected':'')+'>'+school.name+'</option>')
  return '<label class="campus-picker"><span>Choose your campus</span><select id="campus-picker">'+choices.join('')+'</select></label>'
}
function header(){
  document.body.dataset.campus=campus
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',schools[campus].color)
  nav.innerHTML='<nav><a class="brand" href="#'+(admin?'review':'home')+'">'+brandMark+'Second Spring</a>'+
    (admin?'<span>Review desk</span>':campusPicker()+'<div class="nav-links">'+link('browse','Browse')+link('sell','Sell an item')+link('mine','Selling')+link('buying','Buying')+link('cart','Cart ('+ids().length+')')+'</div>')+
    (auth.claims()?button('Sign out','logout','',true):link('account','Sign in'))+'</nav>'
}
function productDetails(x){
  return (x.brand_model?'<p class="model">'+E(x.brand_model)+'</p>':'')+
    (x.specs?'<p class="specs">'+E(x.specs)+'</p>':'')
}
let samples
async function seedRows(){
  samples ??= await fetch(new URL('demo.json',import.meta.url)).then(r=>{
    if(!r.ok)throw Error('Could not load sample product details.')
    return r.json()
  })
  return samples
}
async function catalogRows(){
  const rows=cfg.api?await api('/listings?campus='+campus,null,false):null
  if(rows && rows.every(x=>Object.hasOwn(x,'image_file')))return rows
  // Older API deployments provide availability and prices but omit sample product details.
  await seedRows()
  if(!rows)return samples
  return rows.map(x=>{
    const seed=samples.find(s=>s.id===x.id && s.seller===x.seller && s.campus===x.campus)
    if(!seed || Object.hasOwn(x,'image_file'))return x
    return {...x,image_file:seed.image_file,brand_model:seed.brand_model,specs:seed.specs,
      description:x.description==='Available for campus pickup during move-out.'?seed.description:x.description}
  })
}
const photoShapes={'fan.jpg':'tall','lamp.jpg':'square','rack.jpg':'original','monitor.jpg':'wide','printer.jpg':'wide','bins.jpg':'wide','bicycle.jpg':'wide','containers.jpg':'wide'}
function itemPhoto(x,preview){
  if(!x.image_file || !/^[a-z0-9-]+\.jpg$/.test(x.image_file))return ''
  const shape=preview?(photoShapes[x.image_file]||'original'):'original'
  return '<img class="item-image '+shape+'" loading="'+(preview?'lazy':'eager')+'" src="'+new URL('items/'+x.image_file,import.meta.url).href+'" alt="'+(preview?'':E([x.brand_model,x.title].filter(Boolean).join(' — ')))+'">'
}
function sellerLink(x){
  return '<a class="seller" href="#seller/'+encodeURIComponent(x.seller)+'">'+avatar(x)+'<span>'+E(x.name)+'</span></a>'
}
function card(x){
  const path='item/'+campus+'/'+encodeURIComponent(x.id)
  return '<article class="card '+(x.status==='Sold'?'sold':'')+'"><a class="item-link" href="#'+path+'"><div class="listing-photo">'+itemPhoto(x,true)+'<div class="stamps">'+stamps(x)+'</div></div><h3>'+E(x.title)+'</h3></a><div class="listing-meta">'+sellerLink(x)+badge(x)+'</div></article>'
}
function itemPage(x){
  const back=link('browse','← Browse listings')
  if(!x)return back+'<h1>Listing unavailable</h1><p>This item is no longer on the shelf.</p>'
  const photo=itemPhoto(x,false)
  return back+'<article class="item-detail '+(x.status==='Sold'?'sold':'')+'">'+(photo?'<figure>'+photo+'<figcaption>AI-generated sample photo</figcaption></figure>':'')+
    '<div class="detail-info"><span class="eyebrow">'+E(x.category)+'</span><h1>'+E(x.title)+'</h1><strong class="detail-price">'+money(x.price)+'</strong>'+
    sellerLink(x)+' '+badge(x)+'<div class="detail-stamps">'+stamps(x)+'</div>'+productDetails(x)+'<h2>Seller’s note</h2><p>'+E(x.description)+'</p><dl><dt>Condition</dt><dd>'+E(x.item_condition)+'</dd><dt>Pickup</dt><dd>'+E(pickup(x))+'</dd></dl>'+
    (blocked(x)?'<p class="notice" role="status">'+blocked(x)+'</p>':button(ids().includes(x.id)?'View cart':'Add to cart','add',x.id))+'</div></article>'
}
const narrowShelf=window.matchMedia('(max-width:870px)')
function grid(rows){
  if(!rows.length)return '<p class="panel">No listings match this selection.</p>'
  const credit=rows.some(x=>x.image_file)?'<p class="image-credit"><small>Sample listing photos are AI-generated.</small></p>':''
  const count=Math.min(rows.length,narrowShelf.matches?2:3)
  const columns=Array.from({length:count},(_,i)=>'<div class="listing-column">'+rows.filter((_,j)=>j%count===i).map(card).join('')+'</div>')
  return '<div class="grid" style="--columns:'+count+'">'+columns.join('')+'</div>'+credit
}
function shelf(){return grid(listings.filter(x=>(!category || x.category===category) && [x.title,x.name,x.brand_model,x.specs].join(' ').toLowerCase().includes(query.toLowerCase())))}
function account(){
const liveForm='<form id="live-account"><label>Email<input type="email" name="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></form>'
if(reviewEntry)return '<h1>Reviewer sign in</h1>'+liveForm
return '<h1>Sign in</h1><div class="account-options"><section><h2>Marketplace account</h2><p>Sign in as a student or listing reviewer.</p>'+liveForm+'</section><section><h2>Student demo</h2><form id="account"><label>Test email<input type="email" name="email" placeholder="alex@example.test" maxlength="254" required></label><small>Use a made-up address. Demo activity stays in this browser. To try the seller dashboard, use maya@example.test at Ohio State or sam@example.test at Michigan.</small><label>Campus<select name="campus">'+Object.entries(campuses).map(([k,v])=>'<option value="'+k+'" '+(k===campus?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button>Enter marketplace</button></form></section></div>'
}
function sellForm(){
const saved=JSON.parse(sessionStorage.getItem('cx-draft')||'null');const x=editing||(saved?.campus===campus?saved:{})
return '<h1>'+ (editing?'Revise your listing':'Sell an item')+'</h1><form id="sell"><span class="eyebrow">'+campuses[campus]+'</span><label>Seller profile photo (optional)<input name="portraitFile" type="file" accept="image/jpeg,image/png,image/webp"></label><label>Item title<input required maxlength="100" name="title" value="'+E(x.title)+'"></label><div class="row"><label>Asking price ($)<input required type="number" min="0" max="100000" step=".01" name="price" value="'+(editing?x.price/100:E(x.price||''))+'"></label><label>Category<select name="category">'+options(categories,x.category)+'</select></label><label>Condition<select name="item_condition">'+options(['Like new','Good','Fair'],x.item_condition||'Good')+'</select></label></div><label>Brand and model (optional)<input name="brand_model" maxlength="100" value="'+E(x.brand_model)+'" placeholder="e.g. Dell P2419H"></label><label>Specifications (optional)<input name="specs" maxlength="240" value="'+E(x.specs)+'" placeholder="Size, capacity or connections"></label><label>Description<textarea placeholder="What did you use it for? Include wear, missing parts and what comes with it."  required maxlength="1000" name="description">'+E(x.description)+'</textarea></label><label>Exchange method<select name="method"><option value="meetup">In-person meetup only</option><option value="delivery" '+(x.method==='delivery'?'selected':'')+'>Doorstep delivery only</option><option value="consignment" '+(x.method==='consignment'?'selected':'')+'>Request consignment</option></select></label><small>For consignment, a reviewer must confirm the storage period, location and fee with you before accepting the item.</small><label>Pickup or delivery area<input required maxlength="80" name="pickup" value="'+E(x.pickup)+'" placeholder="Campus area or public meeting point"></label><button>Submit for review</button></form>'
}
function groups(rows){
 const groups=new Map()
 for(const x of rows){const k=JSON.stringify([x.seller,x.method,x.pickup]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x)}
 return [...groups.values()]
}
function paymentBreakdown(total,deposit,confirmed=false){
 const row=(label,cents)=>'<div class="line"><span>'+label+'</span><strong>'+money(cents)+'</strong></div>'
 return '<section class="payment-breakdown"><h2>Reservation payment</h2>'+
   row('Item total',total)+row(confirmed?'Simulated deposit recorded':'Simulated deposit now (30%)',deposit)+
   row('Balance at pickup',total-deposit)+'<small>Classroom simulation. No money changes hands.</small></section>'
}
function paymentForm(confirmButton,delivery){
 return '<form id="payment" autocomplete="off"><h2>Demo payment card</h2><label>Cardholder name<input name="cardholder" required value="Alex Student" maxlength="70"></label>'+
 '<label>Test card number<input readonly value="4242 4242 4242 4242"></label><div class="row"><label>Expiry<input readonly value="12/39"></label><label>Security code<input readonly value="123"></label></div>'+
 (delivery?'<label>Delivery address (optional)<input name="address" maxlength="180" placeholder="Use a fictional campus address"></label><small>Shared with the seller of delivery items.</small>':'')+
 '<p>Each item has three reservation spots. Deposit confirmation sets your place in line. You and the seller can then see each other’s sign-in email.</p>'+confirmButton+'</form>'
}
function buyerPage(rows){
 return '<h1>My reservations</h1>'+(!rows.length?'<p>You haven’t reserved an item yet.</p>':'')+rows.map(x=>
 '<article class="panel"><span class="eyebrow">Buying</span><h2>'+E(x.title)+'</h2>'+badge(x)+'<p>'+queueLabel(x)+'</p><p>Seller: '+E(x.name||'')+' · '+emailLink(x.seller_email)+'</p><small>Reservation '+E(x.reservation)+'</small></article>').join('')
}
function queueLabel(x){
 if(x.status==='Sold')return x.position_no===1?'Sold out · first in line':'Sold out · queue closed'
 return 'Your position: '+E(x.position_no||'—')+' of 3'
}
function sellingPage(rows){
 return '<h1>Seller dashboard</h1>'+(!rows.length?'<p>No listings yet. '+link('sell','Sell an item')+'</p>':'')+rows.map(x=>
 '<article class="panel"><span class="eyebrow">Selling · '+E(x.name)+'</span><div class="line"><h2>'+E(x.title)+'</h2><span class="pill">'+E(x.status)+'</span></div>'+badge(x)+
 (x.note?'<p>'+E(x.note)+'</p>':'')+(x.queue?.length?'<h3>Reservation queue</h3><ol>'+x.queue.map(q=>'<li>'+emailLink(q.buyer_email)+(q.address?' · '+E(q.address):'')+'</li>').join('')+'</ol>':'<p>No reservations.</p>')+
 (['Listed','Reserved'].includes(x.status)?button('Mark as sold','sold',x.id,true):x.status==='Changes requested'?button('Revise listing','revise',x.id):'')+'</article>').join('')
}
function basket(review){
 const selected=ids().map(id=>listings.find(x=>x.id===id)).filter(x=>x && !blocked(x))
 const quote=demoStore.reservationQuote(selected.reduce((sum,x)=>sum+x.price,0))
 const confirmButton='<button data-action="reserve" data-total="'+quote.total+'" data-deposit="'+quote.deposit+'">'+
   (quote.deposit?'Confirm '+money(quote.deposit)+' demo deposit &amp; reserve':'Reserve with no deposit due')+'</button>'
 const stale=ids().filter(id=>!selected.some(x=>x.id===id))
 return '<h1>'+(review?'Review your reservation':'Your cart')+'</h1>'+stale.map(id=>'<div class="notice">'+E((listings.find(x=>x.id===id)?.title||'Item')+' — '+(blocked(listings.find(x=>x.id===id)||{})||'No longer available.'))+' '+button('Remove','remove',id,true)+'</div>').join('')+
 groups(selected).map(rows=>{const x=rows[0];const more=listings.filter(i=>i.seller===x.seller && i.method===x.method && i.pickup===x.pickup && !ids().includes(i.id) && !blocked(i)).slice(0,2)
 return '<section class="panel"><div class="row">'+avatar(x)+'<h2>'+E(x.name)+'</h2></div><p>'+E(pickup(x))+'</p>'+rows.map(i=>'<div class="line pickup"><strong>'+E(i.title)+'</strong>'+badge(i)+'<small>'+Number(i.booked||0)+' of 3 spots taken</small><span>'+money(i.price)+' '+(review?'':button('Remove','remove',i.id,true))+'</span></div>').join('')+
 (!review&&more.length?'<div class="summary"><strong>Also available from '+E(x.name.split(' ')[0])+'</strong><p>Pick up these items together.</p>'+more.map(i=>'<div class="line pickup">'+E(i.title)+' · '+money(i.price)+button('Add','add',i.id,true)+'</div>').join('')+'</div>':'')+'</section>'}).join('')+
 (selected.length?paymentBreakdown(quote.total,quote.deposit)+(!stale.length?(review?paymentForm(confirmButton,selected.some(x=>x.method==='delivery')):button('Checkout','checkout')):''):'<p>Your cart is empty. '+link('browse','Browse listings')+'</p>')
}
async function render(){
 clearTimeout(expiryTimer)
 admin=auth.isReviewer()
 const seq=++epoch,p=route()
 if(admin && p!=='review'){location.replace('#review');return}
 const itemRoute=/^item\/(osu|umich)\/([^/]+)$/.exec(p)
 if(itemRoute && itemRoute[1]!==campus)chooseCampus(itemRoute[1])
 const me=auth.claims()
 header()
 if(!admin && (reviewEntry || p==='review')){
   root.innerHTML=me?'<h1>Reviewer access required</h1><p>Sign out to use a reviewer account.</p>':account()
   return
 }
 const guarded=['mine','buying','review','confirm']
 if(guarded.includes(p)&&!me){nextPage=p;root.innerHTML=account();return}
 try{
 let page=''
 if(p==='account')page=account()
 else if(p==='sell')page=sellForm()
 else if(p==='mine'){
 const rows=await api('/mine');if(seq!==epoch)return;mine=rows
 page=sellingPage(rows)
 }else if(p==='buying'){
 const rows=await api('/reservations');if(seq!==epoch)return;page=buyerPage(rows)
 }else if(p==='review'&&admin){
 const rows=await api('/review');if(seq!==epoch)return;queue=rows
 const filtered=rows.filter(x=>!reviewCampus||x.campus===reviewCampus)
 page='<h1>Pending review</h1><label>Campus<select id="reviewCampus"><option value="">Both campuses</option>'+Object.entries(campuses).map(([k,v])=>'<option value="'+k+'" '+(k===reviewCampus?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+filtered.map(x=>'<article class="panel"><span class="eyebrow">'+campuses[x.campus]+' · '+(x.id.startsWith('demo-')?'Browser demo · ':'')+E(x.category)+'</span><h2>'+E(x.title)+' · '+money(x.price)+'</h2>'+productDetails(x)+'<p>'+E(x.description)+'</p><p>'+E(x.name)+' · '+E(x.item_condition)+' · '+E(pickup(x))+'</p><div class="row">'+button('Approve & publish','approve',x.id)+button('Request changes','changes',x.id,true)+'</div></article>').join('')+(!filtered.length?'<p>No listings awaiting review.</p>':'')
 }else if(p==='receipt'){
 const r=JSON.parse(sessionStorage.getItem('cx-receipt')||'null')
 page=r?'<div class="hero"><span class="eyebrow">Reservation confirmed</span><h1>Your place is reserved.</h1><strong>'+r.items+(r.items===1?' item · ':' items · ')+r.pickups+' pickup'+(r.pickups===1?'':'s')+'</strong><p>Confirmation '+E(r.id)+'</p></div>'+(Number.isInteger(r.deposit)?paymentBreakdown(r.total,r.deposit,true):'<p>Total '+money(r.total)+'</p>')+link('buying','View my reservations')+' · '+link('browse','Continue browsing'):'No recent reservation.'
 }else{
 const rows=await catalogRows()
 if(seq!==epoch)return
 const remote=rows.filter(x=>x.campus===campus)
 listings=!admin&&(auth.isDemo()||!me)?demoStore.demoShelf(remote,campus,undefined,!me):remote
 const expires=listings.filter(x=>x.status==='Sold' && x.sold_at).map(x=>(Number(x.sold_at)+7*86400)*1000)
 if(expires.length && p!=='confirm')expiryTimer=setTimeout(render,Math.max(1000,Math.min(...expires)-Date.now()+500))
 if(p==='cart'||p==='confirm')page=basket(p==='confirm')
 else if(p.startsWith('item/'))page=itemPage(itemRoute && listings.find(x=>x.id===decodeURIComponent(itemRoute[2])))
 else if(p.startsWith('seller/')){const items=listings.filter(x=>x.seller===decodeURIComponent(p.slice(7)));page=link('browse','← Browse listings')+'<div class="hero">'+(items.length?avatar(items[0])+'<h1>'+E(items[0].name)+'’s listings</h1>':'<h1>Seller listings</h1>')+'<p>'+campuses[campus]+' · '+items.length+' available</p></div>'+grid(items)}
 else page='<section class="market-head"><div><span class="eyebrow">'+schools[campus].city+'</span><h1>'+campuses[campus]+' market</h1><p>Secondhand finds from students on your campus.</p></div>'+campusEmblem(campus)+'</section><div class="row filters"><input id="search" aria-label="Search listings" placeholder="Search items, brands or sellers" value="'+E(query)+'"><select id="category" aria-label="Category"><option value="">All categories</option>'+options(categories,category)+'</select></div><div id="shelf">'+shelf()+'</div>'
 }
 if(seq===epoch)root.innerHTML=(!cfg.api?'<div class="notice">Catalog preview · Account and transaction services are awaiting AWS deployment.</div>':'')+page
 }catch(err){if(seq===epoch){root.innerHTML='<section class="panel"><h2>Unable to load this page</h2><p>'+E(err.message)+'</p>'+button('Try again','retry')+'</section>'}}
}
document.addEventListener('input',e=>{if(e.target.id==='search'||e.target.id==='category'){if(e.target.id==='search')query=e.target.value;else category=e.target.value;document.querySelector('#shelf').innerHTML=shelf()}})
document.addEventListener('change',e=>{if(e.target.id==='campus-picker'){chooseCampus(e.target.value);go('browse')}else if(e.target.id==='reviewCampus'){reviewCampus=e.target.value;render()}})
document.addEventListener('click',async e=>{
 const target=e.target.closest('.item-link')
 if(target){const id=decodeURIComponent(target.hash.split('/').pop());const reason=blocked(listings.find(x=>x.id===id)||{});if(reason)msg(reason)}
 const b=e.target.closest('[data-action]');if(!b)return
 const id=b.dataset.id,a=b.dataset.action
 try{
 if(a==='logout'){auth.signOut();sessionStorage.removeItem('cx-receipt');sessionStorage.removeItem('cx-cart');sessionStorage.removeItem('cx-request');cart={};nextPage='';editing=null;queue=[];reviewCampus='';go(admin||reviewEntry?'account':'home')}
 if(a==='retry')render()
 if(a==='sold' && confirm('Mark this item as sold? Reservations will close and the listing will leave the shelf after seven days.')){b.disabled=true;await api('/sold',{campus,id});await render();msg('Marked as sold.')}
 if(a==='add'){const reason=blocked(listings.find(x=>x.id===id)||{});if(reason)throw Error(reason);if(ids().includes(id))go('cart');else{saveCart([...ids(),id]);await render();msg('Added to cart.')}}
 if(a==='remove'){saveCart(ids().filter(i=>i!==id));render()}
 if(a==='checkout')go('confirm')
 if(a==='revise'){editing=mine.find(x=>x.id===id);campus=editing.campus;go('sell')}
 if(a==='approve'||a==='changes'){const note=a==='changes'?prompt('What should the student change?'):'';if(a==='changes'&&!note?.trim())return;b.disabled=true;await api('/review',{id,status:a==='approve'?'Listed':'Changes requested',note});await render();msg('Review saved.')}
 if(a==='reserve'){e.preventDefault();const form=b.closest('form');if(!form.reportValidity())return;b.disabled=true;const requestId=sessionStorage.getItem('cx-request')||crypto.randomUUID();sessionStorage.setItem('cx-request',requestId)
 const acceptedQuote={total:Number(b.dataset.total),deposit:Number(b.dataset.deposit)}
 const result=await api('/reservations',{campus,ids:ids(),requestId,acceptedQuote,address:form.elements.address?.value.trim()||''});const selected=listings.filter(x=>ids().includes(x.id))
 sessionStorage.setItem('cx-receipt',JSON.stringify({...result,items:selected.length,pickups:groups(selected).length}));saveCart([]);go('receipt')}
 }catch(err){if(a==='reserve')await render();msg(err.message)}finally{b.disabled=false}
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
 if(f.id==='payment'){b.disabled=false;b.click();return}
 if(f.id==='sell'){
 const file=d.portraitFile;delete d.portraitFile
 if(!auth.claims()){msg('Sign in before submitting your listing.');nextPage='sell';sessionStorage.setItem('cx-draft',JSON.stringify({...d,campus}));go('account');return}
 const photo=file?.size?await thumbnail(file):null
 await api('/listings',{...d,photo,campus,id:editing?.id,price:Math.round(Number(d.price)*100)});editing=null;sessionStorage.removeItem('cx-draft');go('mine');msg('Submitted for review.')
 }else{
   const email=d.email.trim()
   if(f.id==='live-account'){
     await auth.signIn(email,d.password)
     if(!admin && auth.claims()?.['cognito:groups']?.includes('demo-sellers'))chooseCampus(email.toLowerCase()==='sam@example.test'?'umich':'osu')
   }
   else{await auth.enterDemo(email,d.campus);await demoStore.remember(auth.claims());campus=d.campus;localStorage.setItem('cx-campus',campus)}
   const dest=auth.isReviewer() || reviewEntry?'review':nextPage||'browse';nextPage='';go(dest)
 }
 }catch(err){msg(err.message)}finally{b.disabled=false}
})
narrowShelf.addEventListener('change',()=>{if(document.querySelector('.grid'))render()})
window.addEventListener('storage',e=>{if(e.key==='cx-classroom-v1' && !['confirm','sell','account'].includes(route()))render()})
window.addEventListener('focus',()=>{if(['browse','home','mine','buying'].includes(route()))render()})
window.addEventListener('hashchange',()=>{window.scrollTo(0,0);render()})
render()
