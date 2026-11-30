import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const origin = 'https://nothingham.pages.dev'
const legacyRoutes = ['about','projects','contact','generative',
  ...['droplet','density','grid','spheres'].map(name => 'generative/' + name)]

function portfolioPages() {
  return {
    name: 'nothingham-pages',
    async configureServer(server) {
      const source = await readFile(path.join(root,'index.html'),'utf8')
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url, origin)
        if (/^\/colorlyst(?:\/|$)/.test(url.pathname) && !path.extname(url.pathname)) {
          req.url = '/colorlyst/index.html' + url.search
        } else if (['/', '/portfolio', '/about', '/contacts', '/privacy'].includes(url.pathname) ||
                   /^\/work\/[a-z0-9-]+\/?$/.test(url.pathname)) {
          res.setHeader('Content-Type','text/html; charset=utf-8')
          res.end(source)
          return
        }
        next()
      })
    },
    async writeBundle(options) {
      const dist = options.dir
      const template = await readFile(path.join(root,'index.html'),'utf8')
      const archive = await readFile(path.join(dist,'colorlyst/index.html'),'utf8')
      const routes = new Map([['', 'Nothingham — Color in Motion'], ['portfolio','Portfolio — Nothingham'],
        ['about','About — Nothingham'],['contacts','Contacts — Nothingham'],['privacy','Privacy — Nothingham']])
      for (const article of template.matchAll(/<article\b[^>]*data-case="([a-z0-9-]+)"[^>]*data-title="([^"]+)"/g)) {
        routes.set('work/' + article[1], article[2])
      }
      if (routes.size <= 5) throw new Error('Portfolio contains no work entries')
      async function page(route, html) {
        const folder = path.join(dist,route)
        await mkdir(folder,{recursive:true})
        await writeFile(path.join(folder,'index.html'),html)
      }
      for (const [route,title] of routes) {
        const url = origin + '/' + route
        const image = route.startsWith('work/') ? origin+'/projects/'+route.slice(5)+'/cover.webp' : origin+'/studio/og-en.jpg'
        let html = template.replace(/<title>[^<]*<\/title>/,'<title>'+title+'</title>')
        html=html.replace(/<link\b[^>]*rel="canonical"[^>]*>/,'<link rel="canonical" href="'+url+'">')
        for (const [property,value] of [['og:title',title],['og:url',url],['og:image',image],['twitter:image',image]]) {
          const attribute = property==='twitter:image'?'name':'property'
          html=html.replace(new RegExp('<meta\\b[^>]*'+attribute+'="'+property+'"[^>]*>'),'<meta '+attribute+'="'+property+'" content="'+value+'">')
        }
        await page(route,html)
      }
      for (const route of legacyRoutes) await page('colorlyst/'+route,archive)
    },
  }
}

export default defineConfig({
  plugins: [react(),portfolioPages()],
  build: {
    assetsDir: 'colorlyst/assets',
    rollupOptions: { input: path.join(root,'colorlyst/index.html') },
  },
})
