import React from 'react'
import { createRoot } from 'react-dom/client'
import { Router } from 'wouter'
import useBrowserLocation from 'wouter/use-location'
import App from './App.jsx'
import './index.css'

function useArchiveLocation(router) {
  const [pathname, navigate] = useBrowserLocation(router)
  return [pathname.replace(/\/+$/, '') || '/', navigate]
}

createRoot(document.getElementById('root')).render(
  <Router base="/colorlyst" hook={useArchiveLocation}><App /></Router>
)
