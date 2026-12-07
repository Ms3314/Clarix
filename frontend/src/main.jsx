import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Another tab signed in or out: drop this tab's cached data so it can't show the previous account's.
window.addEventListener('storage', (e) => {
  if (e.key === 'clarix_token') window.location.reload()
})
