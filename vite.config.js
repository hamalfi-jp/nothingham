import { defineConfig, normalizePath } from 'vite'
import react from '@vitejs/plugin-react'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const studioEntry = path.resolve(root,'public/studio/assets/main-Cm-r6kin.js')
const origin = 'https://nothingham.pages.dev'
const legacyRoutes = ['about','projects','contact','generative',
  ...['droplet','density','grid','spheres'].map(name => 'generative/' + name)]

function portfolioPages() {
  return {
    name: 'nothingham-pages',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || path.resolve(importer)!==studioEntry) return null
      if (/^\.\/site-[\w-]+\.js$/.test(source)) {
        return {id:'/studio/assets/'+source.slice(2),external:'absolute'}
      }
      if (/^\/[\w-]+\.js$/.test(source)) return normalizePath(path.join(root,'public',source.slice(1)))
      return null
    },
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
    async writeBundle(options,bundle) {
      const dist = options.dir
      const entry = Object.values(bundle).find(item=>item.type==='chunk' && item.isEntry && item.name==='nothingham')
      if (!entry) throw new Error('Nothingham entry was not emitted')
      const css = (await readFile(path.join(root,'public/nothingham.css'),'utf8')).replace(/\r\n?/g,'\n')
      const style = 'studio/assets/nothingham-'+createHash('sha256').update(css).digest('hex').slice(0,12)+'.css'
      await writeFile(path.join(dist,style),css)
      // The HTML always starts one complete client. Older entry URLs also
      // serve that client without mixing independently cached orbital modules.
      await writeFile(path.join(dist,'studio/assets/main-Cm-r6kin.js'),entry.code)
      const template = (await readFile(path.join(root,'index.html'),'utf8'))
        .replace('src="/studio/assets/main-Cm-r6kin.js"',`src="/${entry.fileName}" onerror="import('/studio/assets/main-Cm-r6kin.js')"`)
        .replace('href="/nothingham.css"',`href="/${style}" onerror="this.onerror=null;this.href='/nothingham.css'"`)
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
    rollupOptions: {
      input: {index:path.join(root,'colorlyst/index.html'),nothingham:studioEntry},
      output: {
        entryFileNames: chunk=>chunk.name==='nothingham'?'studio/assets/nothingham-[hash].js':'colorlyst/assets/[name]-[hash].js',
      },
    },
  },
})
