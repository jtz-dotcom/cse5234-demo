// Local classroom data. No method in this module sends a network request.
const storageKey = 'cx-classroom-v1'
const load = () => JSON.parse(localStorage.getItem(storageKey) || '{"listings":[],"receipts":{}}')
function mutate(change) {
  return navigator.locks.request(storageKey, () => {
    const state = load()
    const value = change(state)
    localStorage.setItem(storageKey, JSON.stringify(state))
    return value
  })
}
const demoSellers={
  'maya@example.test':['osu','demo-maya'], 'jordan@example.test':['osu','demo-jordan'],
  'alex@example.test':['osu','demo-alex'], 'sam@example.test':['umich','demo-sam']
}
function owns(student,seller){
  const alias=demoSellers[student.email]
  return student.sub===seller || (alias?.[0]===student.campus && alias[1]===seller)
}
function contactFor(seller,state){
  return state.contacts?.[seller] || Object.keys(demoSellers).find(email=>demoSellers[email][1]===seller)
}
export function remember(student){
  return mutate(state=>{state.contacts??={};state.contacts[student.sub]=student.email})
}
export const pendingListings = () => load().listings.filter(x => x.status === 'Pending')
function bookings(state,id){
  return Object.values(state.receipts).filter(r=>r.ids.includes(id))
}
function demoRow(row,state){
  const soldAt=state.sold?.[row.id]||row.sold_at
  const booked=bookings(state,row.id).length
  return {...row,booked,sold_at:soldAt,status:soldAt?'Sold':booked?'Reserved':row.status}
}
export function demoShelf(remote,campus,state=load(),signedOut=false){
  return [...state.listings.filter(x=>x.status==='Listed'),...remote].filter(x=>x.campus===campus)
    .map(x=>{const row=demoRow(x,state);if(signedOut)row.booked=Math.max(row.booked,Number(x.booked)||0);return row}).filter(x=>!x.sold_at || x.sold_at>Date.now()/1000-7*86400)
}
export function myListings(student,seeds){
  const state=load()
  return [...state.listings,...seeds].filter(x=>owns(student,x.seller)).map(row=>{
    const queue=bookings(state,row.id).map((r,i)=>({position_no:i+1,buyer_email:contactFor(r.buyer,state),
      address:row.method==='delivery'?r.address:''}))
    return {...demoRow(row,state),queue}
  })
}
export function history(student,seeds){
  const state=load(),catalog=[...state.listings,...seeds]
  return Object.values(state.receipts).filter(r=>r.buyer===student.sub).reverse().flatMap(r=>r.ids.map(id=>{
    const row=r.lines?.find(x=>x.id===id) || catalog.find(x=>x.id===id)
    if(!row)return {id,title:'Previous listing',reservation:r.id}
    return {...demoRow(row,state),reservation:r.id,position_no:bookings(state,id).findIndex(x=>x.id===r.id)+1,
      seller_email:contactFor(row.seller,state)}
  }))
}
export function markSold(student,id,seeds){
  return mutate(state=>{
    const row=[...state.listings,...seeds].find(x=>x.id===id)
    if(!row || !owns(student,row.seller) || row.status!=='Listed')throw Error('Only the seller of a listed item can mark it sold.')
    state.sold??={};state.sold[id]??=Math.floor(Date.now()/1000)
    return {status:'Sold'}
  })
}
export function submitListing(student, data) {
  return mutate(state => {
    if (data.campus !== student.campus) throw Error('Choose your demo campus first.')
    const revise = data.id && state.listings.find(x => x.id === data.id && owns(student,x.seller) && x.status === 'Changes requested')
    if (data.id && !revise) throw Error('This listing cannot be revised.')
    const listing = {...data,id:revise?.id || 'demo-'+crypto.randomUUID(),seller:student.sub,name:student.name,status:'Pending',note:''}
    if (revise) Object.assign(revise,listing)
    else state.listings.unshift(listing)
    return {id:listing.id,status:listing.status}
  })
}
export function reviewListing(data) {
  return mutate(state => {
    const row = state.listings.find(x => x.id === data.id && x.status === 'Pending')
    if (!row) throw Error('Listing has already been reviewed.')
    row.status=data.status
    row.note=data.note
    return {status:row.status}
  })
}
export function reservationQuote(total) {
  return {total,deposit:Math.floor((total*30+50)/100)}
}
export function reserve(student, data, remote) {
  return mutate(state => {
    const prior = state.receipts[data.requestId]
    if (prior && prior.buyer === student.sub) return prior
    const shelf = demoShelf(remote,student.campus,state)
    const rows = data.ids.map(id => shelf.find(x => x.id === id))
    if (data.campus !== student.campus || !rows.length || rows.some(x => !x || x.status==='Sold' || owns(student,x.seller)))
      throw Error('A listing is unavailable. Refresh your cart.')
    for(const row of rows){
      if(!contactFor(row.seller,state))throw Error('Use an AWS-backed student account to reserve this live listing.')
      const queue=bookings(state,row.id)
      if(queue.some(r=>r.buyer===student.sub))throw Error('You already reserved this item.')
      if(queue.length>=3)throw Error('Fully booked. All three reservation spots are taken.')
    }
    const quote=reservationQuote(rows.reduce((sum,row)=>sum+row.price,0))
    if(data.acceptedQuote?.total!==quote.total || data.acceptedQuote?.deposit!==quote.deposit)
      throw Error('Review the current total and confirm the simulated deposit.')
    const result={id:data.requestId,buyer:student.sub,ids:data.ids,lines:rows.map(({id,title,method,pickup,seller,name})=>({id,title,method,pickup,seller,name})),address:rows.some(x=>x.method==='delivery')?(data.address||'').trim():'',...quote}
    state.receipts[data.requestId]=result
    return result
  })
}
