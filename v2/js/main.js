/* =================================================================
   POINT D'ENTRÉE : initialisation des modules
   Chargement immédiat : onglet "Le Club" (planning, défi, statistiques, prochain événement).
   Chargement différé  : galerie, gazettes et documents (à la 1re ouverture de "Vie du Club").
   ================================================================ */
import { CONFIG } from './core/config.js';
import { $, $$, on, safeUrl } from './core/utils.js';
import { cache } from './core/cache.js';
import { initModals } from './ui/modal.js';
import { initLightbox } from './ui/lightbox.js';
import { initNav, onFirstShow } from './ui/nav.js';
import { loadPlanning, updatePlanningStatus } from './features/planning.js';
import { initEvents, loadEvents, render as renderEvents } from './features/events.js';
import { initCalendar } from './features/calendar.js';
import { initMembers, loadMembers } from './features/members.js';
import { initPuzzle } from './features/puzzle.js';
import { initContact } from './features/contact.js';
import { initHome, refreshHomeEvents } from './features/home.js';
import { loadParametres } from './core/parametres.js';
import { initLazyLoad } from './core/lazyload.js';

/* Isole chaque module : une erreur locale ne bloque pas le reste du site. */
function safeInit(label, fn) {
    try {
        const result = fn();
        if (result && typeof result.catch === 'function') {
            result.catch((error) => console.warn(`Module ${label} indisponible :`, error));
        }
    } catch (error) {
        console.warn(`Module ${label} indisponible :`, error);
    }
}

/* ---- Calendrier en panneau latéral (drawer) sur petits écrans ----
   Le balisage (#calendarDrawerTab, #calendarDrawerOverlay, #calendarDrawerClose)
   et son style vivent dans index.html et style.css ; ce module ne gère que l'état. */
function initCalendarDrawer() {
    const card = $('#calendarCard');
    const tab = $('#calendarDrawerTab');
    const overlay = $('#calendarDrawerOverlay');
    const closeButton = $('#calendarDrawerClose');
    if (!card || !tab || !overlay || !closeButton || card.dataset.drawerReady === '1') return;

    card.dataset.drawerReady = '1';
    card.classList.add('is-drawer');
    card.tabIndex = -1; /* rend la carte focusable sans toucher au HTML */

    const isOpen = () => card.classList.contains('is-open');

    /* L'état est piloté par la classe "is-open" (onglet latéral, croix, voile, Échap,
       clic sur une date) : on synchronise l'habillage à chaque changement de classe. */
    const syncUi = () => {
        const open = isOpen();
        tab.setAttribute('aria-expanded', String(open));
        tab.setAttribute('aria-label', open ? 'Fermer le calendrier' : 'Ouvrir le calendrier');
        overlay.classList.toggle('is-open', open);
        document.body.classList.toggle('calendar-drawer-open', open);
    };
    new MutationObserver(syncUi).observe(card, { attributes: true, attributeFilter: ['class'] });

    let lastFocused = null;
    const setOpen = (open, { restoreFocus = false } = {}) => {
        if (open) lastFocused = document.activeElement;
        card.classList.toggle('is-open', open);
        syncUi();
        if (open) {
            card.focus({ preventScroll: true });
        } else if (restoreFocus && lastFocused?.isConnected) {
            lastFocused.focus({ preventScroll: true });
            lastFocused = null;
        }
    };

    tab.addEventListener('click', () => setOpen(!isOpen(), { restoreFocus: true }));
    closeButton.addEventListener('click', () => setOpen(false, { restoreFocus: true }));
    overlay.addEventListener('click', () => setOpen(false, { restoreFocus: true }));

    document.addEventListener('keydown', (event) => {
        if (!isOpen()) return;
        if (event.key === 'Escape') { setOpen(false, { restoreFocus: true }); return; }
        if (event.key !== 'Tab') return;
        const focusables = $$('button, [href], input, select, textarea', card)
            .filter((el) => !el.disabled && el.getClientRects().length);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });

    on('section:show', (event) => {
        const onAgenda = event.detail.id === 'agenda';
        tab.classList.toggle('is-available', onAgenda);
        if (!onAgenda && isOpen()) setOpen(false);
    });
    tab.classList.toggle('is-available', document.querySelector('.section.active')?.id === 'agenda');

    /* Clic sur une date OU bouton "Voir l'événement" de l'info-bulle : on referme le panneau
       (calendar.js ne le fait que pour le clic direct), puis on replace la carte sous la barre. */
    on('events:focus', (event) => {
        if (window.matchMedia('(max-width: 850px)').matches && isOpen()) setOpen(false);
        const reposition = () => {
            const target = $(`#eventsGrid .event-card[data-date="${event.detail.iso}"]`);
            target?.scrollIntoView({ block: 'start', behavior: 'auto' });
        };
        requestAnimationFrame(() => {
            reposition();
            /* revealEvent() démarre un défilement "smooth" : une seconde correction l'annule. */
            setTimeout(reposition, 120);
        });
    });

    syncUi();
}

/* Images : repli (data-fallback) ou masquage (data-hide-on-error) en cas d'erreur de chargement */
function initImageFallbacks() {
    $$('img[data-fallback], img[data-hide-on-error]').forEach((img) => {
        const onError = () => {
            if (img.dataset.fallback && !img.dataset.fallbackDone) {
                img.dataset.fallbackDone = '1';
                const repli = safeUrl(img.dataset.fallback, null, { allowRelative: true });
                if (repli) img.src = repli;
            } else if (img.hasAttribute('data-hide-on-error')) {
                img.hidden = true;
            }
        };
        img.addEventListener('error', onError);
        if (img.complete && img.naturalWidth === 0) onError(); /* l'erreur est peut-être déjà survenue */
    });
}

function initNetworkStatus() {
    const banner = $('#netStatus');
    const update = () => { banner.hidden = navigator.onLine; };
    window.addEventListener('offline', update);
    window.addEventListener('online', () => {
        update();
        loadPlanning({ force: true });
        loadEvents({ force: true });
        loadMembers({ force: true });
        loadParametres({ force: true });
    });
    update();
}

function registerServiceWorker() {
    if ('serviceWorker' in navigator && ['http:', 'https:'].includes(location.protocol)) {
        navigator.serviceWorker.register('sw.js').catch((error) => console.warn('Service Worker non enregistré :', error));
    }
}

/* Chargement à la demande des modules lourds (galerie, gazettes, documents). */
function lazyModules() {
    onFirstShow('leclub', () => {
        safeInit('galerie', () => import('./features/gallery.js').then(({ initGallery }) => initGallery()));
        safeInit('gazettes', () => import('./features/gazettes.js').then(({ initGazettes }) => initGazettes()));
    });
    onFirstShow('adherents', () => {
        safeInit('documents', () => import('./features/documents.js').then(({ initDocuments }) => initDocuments()));
    });
}

function boot() {
    cache.purgeObsolete();
    $('#currentYear').textContent = new Date().getFullYear();

    safeInit('modales', initModals);
    safeInit('lightbox', initLightbox);
    safeInit('images', initImageFallbacks);
    safeInit('lazyload', initLazyLoad);
    safeInit('réseau', initNetworkStatus);
    safeInit('contact', initContact);

    /* À enregistrer AVANT initNav (qui peut ouvrir directement #leclub). */
    lazyModules();

    initNav();
    safeInit('paramètres', () => loadParametres());
    safeInit('planning', () => loadPlanning());
    safeInit('événements', initEvents);
    safeInit('calendrier', initCalendar);
    safeInit('calendrier latéral', initCalendarDrawer);
    safeInit('accueil', initHome);
    safeInit('adhérents', initMembers);
    safeInit('puzzle', initPuzzle);

    /* Un seul minuteur : statuts "en direct", compte à rebours, badges des événements */
    setInterval(() => {
        updatePlanningStatus();
        renderEvents();
        refreshHomeEvents();
    }, CONFIG.TICK_MS);

    registerServiceWorker();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
