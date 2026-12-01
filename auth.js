export function makeAuth(config) {
  const accountKey = 'cx-student-session'
  const legacy = sessionStorage.getItem('cx-reviewer-session')
  if (legacy && !sessionStorage.getItem(accountKey)) {
    sessionStorage.setItem(accountKey, legacy)
    sessionStorage.removeItem('cx-demo-session')
  }
  sessionStorage.removeItem('cx-reviewer-session')
  let session = JSON.parse(sessionStorage.getItem(accountKey) || 'null')
  let demo = JSON.parse(sessionStorage.getItem('cx-demo-session') || 'null')
  if(demo && !demo.email){demo=null;sessionStorage.removeItem('cx-demo-session')}
  const claims = () => {
    if (demo?.email) return demo
    if (!session) return null
    try {
      const b64 = session.IdToken.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')
      const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64),c=>c.charCodeAt(0))))
      return data.exp * 1000 > Date.now() ? data : null
    } catch { return null }
  }
  async function call(action, payload) {
    if (!config.client) throw Error('Account access requires the connected AWS service.')
    const response = await fetch('https://cognito-idp.'+config.region+'.amazonaws.com/',{
      method:'POST',headers:{'content-type':'application/x-amz-json-1.1','x-amz-target':'AWSCognitoIdentityProviderService.'+action},
      body:JSON.stringify({ClientId:config.client,...payload})})
    const data = await response.json()
    if (!response.ok) throw Error(data.message || 'Account request failed.')
    return data
  }
  async function signIn(email,password) {
      const r = await call('InitiateAuth',{AuthFlow:'USER_PASSWORD_AUTH',AuthParameters:{USERNAME:email,PASSWORD:password}})
      if (!r.AuthenticationResult) throw Error('This account needs a password update before signing in.')
      demo=null;sessionStorage.removeItem('cx-demo-session')
      session = r.AuthenticationResult
      sessionStorage.setItem(accountKey,JSON.stringify({IdToken:session.IdToken}))
    }
  return {
    claims, isDemo:()=>!!demo?.email, token:()=>!demo && claims() && session?.IdToken,
    isReviewer:()=>!demo && claims()?.['cognito:groups']?.includes('reviewers') === true,
    async enterDemo(email, campus) {
      const address=email.trim().toLowerCase()
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(campus+' '+address))
      session=null;sessionStorage.removeItem(accountKey)
      demo={email:address,sub:'demo-'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join(''),name:address.split('@')[0].slice(0,72),campus}
      sessionStorage.setItem('cx-demo-session',JSON.stringify(demo))
    },
    signIn,
    isReviewAddress: email=>email.startsWith('desk+') && email.endsWith('@second-spring.example'),
    async enterReviewDesk(email) {
      // The private address is a bearer credential. Cognito checks it and supplies the role.
      const match=/^desk\+([0-9a-f]{40})@second-spring\.example$/.exec(email)
      if (!match) throw Error('Check the sign-in email.')
      await signIn('reviewer@second-spring.example','R8!a'+match[1].toUpperCase())
    },
    signOut(){
      session=null;sessionStorage.removeItem(accountKey)
      demo=null;sessionStorage.removeItem('cx-demo-session')
    }
  }
}
