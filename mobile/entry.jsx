// Entry point for the bundled iOS build (Capacitor).
//
// The website mounts App.jsx through Next.js (src/app/AppClient.jsx). The iOS
// app has no Next.js server, so this file mounts the same App.jsx into a plain
// HTML shell. Vite (vite.config.mobile.js) bundles this into cap-shell/, which
// Capacitor ships inside the native app as local files. See IOS_PLAN.md #5.
import { createRoot } from 'react-dom/client'
import '../src/styles/index.css'
import App from '../src/App.jsx'
import { Purchases } from '@revenuecat/purchases-capacitor'
import { App as CapApp } from '@capacitor/app'
import { setRevenueCatSDK, initRevenueCat } from '../src/utils/revenuecat.js'

// Static import avoids a dynamic import at runtime — WKWebView + capacitor://
// scheme hangs on dynamic chunk fetches. Inject the SDK before init.
setRevenueCatSDK(Purchases)

// Widget deep links (astrodig://current). Registered before React mounts:
// warm opens dispatch the event App.jsx listens for; a cold launch stashes
// the target on window for App.jsx to pick up on mount.
function handleDeeplink(url) {
  if (!url?.startsWith('astrodig://')) return
  const target = url.replace('astrodig://', '').split(/[/?#]/)[0]
  window.__astrodigDeeplink = target
  window.dispatchEvent(new CustomEvent('astrodig:deeplink', { detail: { target } }))
}
CapApp.addListener('appUrlOpen', ({ url }) => handleDeeplink(url))
CapApp.getLaunchUrl().then(res => handleDeeplink(res?.url)).catch(() => {})

createRoot(document.getElementById('root')).render(<App />)

initRevenueCat().catch(() => {})
