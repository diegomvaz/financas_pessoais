// Cliente da API do backend. Toda escrita vai como JSON (exigido pelo servidor)
// e toda chamada leva o perfil ativo no cabeçalho X-Profile.
export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

let currentProfile = null
export const setProfile = (id) => { currentProfile = id }

async function request(method, path, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' }
  if (currentProfile) opts.headers['X-Profile'] = currentProfile
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body ?? {})
  }
  const res = await fetch(path, opts)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || res.statusText, res.status)
  return data
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
  del: (path, body) => request('DELETE', path, body),
}
