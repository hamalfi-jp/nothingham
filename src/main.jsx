import React from 'react'
import { createRoot } from 'react-dom/client'
import { Router } from 'wouter'
import App from './App.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(<Router base="/colorlyst"><App /></Router>)