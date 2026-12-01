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
export const myListings = student => load().listings.filter(x => x.seller === student.sub)
export const pendingListings = () => load().listings.filter(x => x.status === 'Pending')
export function demoShelf(remote, campus, state = load()) {
  const reserved = new Set(Object.values(state.receipts).flatMap(r => r.ids))
  return [...state.listings.filter(x => x.campus === campus && x.status === 'Listed'), ...remote]
    .filter(x => !reserved.has(x.id))
}
export function submitListing(student, data) {
  return mutate(state => {
    if (data.campus !== student.campus) throw Error('Choose your demo campus first.')
    const revise = data.id && state.listings.find(x => x.id === data.id && x.seller === student.sub && x.status === 'Changes requested')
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
    if (data.campus !== student.campus || !rows.length || rows.some(x => !x || x.seller === student.sub))
      throw Error('A listing is unavailable. Refresh your cart.')
    const quote=reservationQuote(rows.reduce((sum,row)=>sum+row.price,0))
    if(data.acceptedQuote?.total!==quote.total || data.acceptedQuote?.deposit!==quote.deposit)
      throw Error('Review the current total and confirm the simulated deposit.')
    const result={id:data.requestId,buyer:student.sub,ids:data.ids,...quote}
    state.receipts[data.requestId]=result
    return result
  })
}
