// A JWT is three base64url parts: header.payload.signature. This view reads the first two; it can't check the
// signature (that needs the key, which it never sees).

function part(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(bytes))
}

const TIMES = new Set(['exp', 'iat', 'nbf', 'auth_time'])
const NAMES = { iss: 'Issuer', sub: 'Subject', aud: 'Audience', exp: 'Ends', iat: 'Issued', nbf: 'Not before', jti: 'Id', alg: 'Algorithm', typ: 'Type', kid: 'Key id' }

function show(k, v) {
  if (TIMES.has(k) && typeof v === 'number') return new Date(v * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC')
  return typeof v === 'string' ? v : JSON.stringify(v)
}

function list(obj) {
  const dl = document.createElement('dl')
  for (const [k, v] of Object.entries(obj)) {
    const dt = document.createElement('dt')
    dt.textContent = NAMES[k] ?? k
    dt.title = k
    const dd = document.createElement('dd')
    dd.textContent = show(k, v)
    dl.append(dt, dd)
  }
  return dl
}

function ago(ms) {
  const m = Math.round(Math.abs(ms) / 60000)
  if (m < 60) return `${m} min`
  const h = Math.round(m / 60)
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`
}

keytrail.onValue(({ value }) => {
  const parts = String(value ?? '').trim().split('.')
  if (parts.length !== 3) return keytrail.show.problem('This isn’t a JSON Web Token: it should be three parts joined by dots.')
  let header, payload
  try {
    header = part(parts[0])
    payload = part(parts[1])
  } catch {
    return keytrail.show.problem('The token’s parts aren’t readable JSON, so it may be cut short or not a JWT.')
  }
  const root = document.getElementById('kt-root')
  root.textContent = ''
  if (typeof payload.exp === 'number') {
    const left = payload.exp * 1000 - Date.now()
    const p = document.createElement('p')
    p.className = left < 0 ? 'when ended' : 'when'
    p.textContent = left < 0 ? `Ended ${ago(left)} ago.` : `Ends in ${ago(left)}.`
    root.append(p)
  }
  const h1 = document.createElement('h3')
  h1.textContent = 'Claims'
  const h2 = document.createElement('h3')
  h2.textContent = 'Header'
  const copy = document.createElement('button')
  copy.textContent = 'Copy claims as JSON'
  copy.onclick = () => keytrail.copy(JSON.stringify(payload, null, 2))
  root.append(h1, list(payload), h2, list(header), copy)
})
