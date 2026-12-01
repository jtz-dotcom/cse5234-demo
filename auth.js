export function makeAuth(config) {
  let session = JSON.parse(sessionStorage.getItem('cx-session') || 'null')
  const claims = () => {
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
  return {
    claims, token:()=>claims() && session.IdToken,
    async signIn(email,password) {
      const r = await call('InitiateAuth',{AuthFlow:'USER_PASSWORD_AUTH',AuthParameters:{USERNAME:email,PASSWORD:password}})
      if (!r.AuthenticationResult) throw Error('This account needs a password update before signing in.')
      session = r.AuthenticationResult
      sessionStorage.setItem('cx-session',JSON.stringify({IdToken:session.IdToken}))
    },
    register:(email,password,name)=>call('SignUp',{Username:email,Password:password,UserAttributes:[{Name:'email',Value:email},{Name:'name',Value:name}]}),
    confirm:(email,code)=>call('ConfirmSignUp',{Username:email,ConfirmationCode:code}),
    signOut(){session=null;sessionStorage.removeItem('cx-session')}
  }
}
