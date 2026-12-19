import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// A session that expired (or was signed out elsewhere) sends every API call back to the sign-in page.
const fetch0 = window.fetch
window.fetch = async (...args) => {
  const r = await fetch0(...args)
  if (r.status === 401 && String(args[0]).startsWith('/api/')) location.replace('/login')
  return r
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
