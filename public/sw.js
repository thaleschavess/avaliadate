// Service worker do AvaliaDate (app instalável / PWA).
// Cache SÓ dos arquivos estáticos da interface. Respostas de /api/ e fotos
// de /uploads/ nunca são cacheadas: dado de usuário sempre vem da rede.
// Ao mudar a interface, suba a versão (v2, v3...) para limpar o cache antigo;
// mesmo sem subir, os arquivos são atualizados em segundo plano a cada visita.
'use strict';

const CACHE = 'avaliadate-v2';
// Arquivos com ?v=<versão> têm cache forte/imutável no servidor; ao mudar
// css/js/ícones, suba a versão aqui, no index.html e no manifest juntos.
const ESTATICOS = [
  '/',
  '/index.html',
  '/style.css?v=2',
  '/app.js?v=2',
  '/manifest.webmanifest',
  '/icon-192.png?v=2',
  '/icon-512.png?v=2',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ESTATICOS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(nomes => Promise.all(nomes.filter(n => n !== CACHE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Só GET da própria origem entra no cache. API e uploads: rede direto,
  // sem guardar nada (dado de usuário nunca fica no aparelho via cache).
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  // Navegação: rede primeiro (pega a versão nova), cache só se estiver offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(resposta => {
          const copia = resposta.clone();
          caches.open(CACHE).then(cache => cache.put('/', copia));
          return resposta;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Estáticos da interface: responde do cache na hora e atualiza em
  // segundo plano, para ninguém ficar preso numa versão velha.
  const chave = url.pathname + url.search;
  if (ESTATICOS.includes(chave)) {
    event.respondWith(
      caches.open(CACHE).then(async cache => {
        const guardado = await cache.match(chave);
        const daRede = fetch(event.request)
          .then(resposta => {
            if (resposta.ok) cache.put(chave, resposta.clone());
            return resposta;
          })
          .catch(() => guardado);
        return guardado || daRede;
      })
    );
  }
});
