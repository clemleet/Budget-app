/**
 * Service Worker для «Умный бюджет Pro»
 * Обеспечивает полный офлайн-режим (кэширование index.html, manifest.json и ресурсов),
 * чтобы приложение открывалось даже при полном отсутствии интернета или в авиарежиме.
 */
const CACHE_NAME = 'smart-budget-pro-cache-v3';

// Базовые локальные файлы, которые обязательно сохраняются при установке
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.png'
];

// Установка Service Worker и предварительное кэширование ядра приложения
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(CORE_ASSETS).catch((err) => {
        console.warn('[SW] Не удалось закэшировать часть файлов:', err);
      });
    })
  );
  // Активируем новую версию сразу, не дожидаясь закрытия старых вкладок
  self.skipWaiting();
});

// Активация и автоматическая очистка устаревших кэшей при обновлении версии
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Перехват сетевых запросов
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Работаем только с GET-запросами (не трогаем POST/PUT к Firebase и т.п.)
  if (request.method !== 'GET') return;

  // Пропускаем запросы к Firebase Firestore/Auth и API курсов валют НБРБ,
  // чтобы данные и курсы всегда оставались актуальными при наличии сети
  const url = request.url;
  if (
    url.includes('firestore.googleapis.com') ||
    url.includes('identitytoolkit.googleapis.com') ||
    url.includes('api.nbrb.by')
  ) {
    return;
  }

  // Стратегия для навигации по страницам (открытие index.html):
  // Сначала пробуем сеть, при отсутствии связи — мгновенно отдаём из кэша
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('./index.html', responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match('./index.html').then((cached) => {
            return cached || caches.match('./');
          });
        })
    );
    return;
  }

  // Стратегия Cache First с фоновым обновлением (Stale-While-Revalidate) для остальных ресурсов
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            (networkResponse.status === 200 || networkResponse.type === 'opaque')
          ) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});

// Поддержка мгновенной активации нового Service Worker по запросу со страницы
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});