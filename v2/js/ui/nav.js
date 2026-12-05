/* =================================================================
   NAVIGATION ENTRE SECTIONS
   - liens partageables (#agenda), bouton Retour du navigateur,
     menu mobile, liens avec ancre (data-goto="rejoindre#planning"),
     chargement différé des sections (événement "section:show").
   ================================================================ */
import { $, $$, emit, on, prefersReducedMotion } from '../core/utils.js';
import { updateSeo } from './seo.js';

const visited = new Set();
/* Anciennes adresses (version 1 du site) : redirigées vers les nouvelles rubriques */
const LEGACY = { club: 'accueil', decouvrir: 'rejoindre', evenements: 'agenda', resultats: 'adherents', vie: 'leclub' };

const closeMenu = () => {
    $('#mainNav')?.classList.remove('is-open');
    $('#menuToggle')?.setAttribute('aria-expanded', 'false');
};

export function showSection(id, { updateHash = true, focus = true, scroll = true } = {}) {
    const target = document.getElementById(id);
    if (!target || !target.classList.contains('section')) return false;

    $$('.section').forEach((section) => section.classList.toggle('active', section === target));
    $$('#mainNav [data-section]').forEach((lien) => {
        const active = lien.dataset.section === id;
        lien.classList.toggle('active', active);
        if (active) lien.setAttribute('aria-current', 'page'); else lien.removeAttribute('aria-current');
    });
    updateSeo(id);
    closeMenu();

    if (updateHash && location.hash !== `#${id}`) history.pushState(null, '', `#${id}`);

    /* Si la barre du haut est "collée", remonter au début du contenu.
       Désactivé pour un lien vers une sous-ancre (voir fromHash). */
    if (scroll) {
        const bar = $('.topbar');
        const top = $('.container').getBoundingClientRect().top + window.scrollY - bar.offsetHeight - 8;
        if (window.scrollY > top) window.scrollTo({ top: Math.max(top, 0), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    if (focus) target.focus({ preventScroll: true });

    const first = !visited.has(id);
    visited.add(id);
    emit('section:show', { id, first });
    return true;
}

/* Exécute une fonction à la première ouverture d'une section (chargement différé). */
export function onFirstShow(id, callback) {
    on('section:show', (event) => {
        if (event.detail.id === id && event.detail.first) callback();
    });
}

export function initNav() {
    const toggle = $('#menuToggle');
    toggle?.addEventListener('click', () => {
        const open = $('#mainNav').classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
    });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });
    document.addEventListener('click', (event) => { if (!event.target.closest('.topbar')) closeMenu(); });

    document.addEventListener('click', (event) => {
        const navButton = event.target.closest('#mainNav [data-section]');
        if (navButton) { event.preventDefault(); showSection(navButton.dataset.section); return; }
        const link = event.target.closest('[data-goto]');
        if (link) {
            event.preventDefault();
            const [id, anchor] = link.dataset.goto.split('#');
            const cible = anchor ? document.getElementById(anchor) : null;
            showSection(id, { scroll: !cible });
            if (cible) revealAnchor(cible);
        }
    });

    /* Une ancre peut viser une sous-partie (#planning, #galerie) : on ouvre
       la rubrique parent, puis on place l'ancre sous la barre du haut en
       corrigeant une fois le contenu différé chargé. Annulé si le visiteur agit. */
    const revealAnchor = (element) => {
        if (!element) return;
        const types = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
        let cancelled = false;
        let observer = null;
        let timer = 0;
        const stop = () => {
            cancelled = true;
            observer?.disconnect();
            observer = null;
            clearTimeout(timer);
            types.forEach((type) => window.removeEventListener(type, stop));
        };
        const align = (behavior) => {
            if (!cancelled && element.isConnected) element.scrollIntoView({ behavior, block: 'start' });
        };
        types.forEach((type) => window.addEventListener(type, stop, { once: true, passive: true }));
        align(prefersReducedMotion() ? 'auto' : 'smooth');

        /* Les photos et le planning arrivent après coup et déplacent l'ancre : on la replace
           tant que la page change de hauteur, pendant 3 s au plus, et on s'arrête dès que
           le visiteur fait défiler la page lui-même. */
        let lastHeight = document.documentElement.scrollHeight;
        if ('ResizeObserver' in window) {
            observer = new ResizeObserver(() => {
                const height = document.documentElement.scrollHeight;
                if (height === lastHeight) return;
                lastHeight = height;
                align('auto');
            });
            observer.observe(document.body);
        }
        timer = setTimeout(stop, 3000);
    };

    const fromHash = () => {
        let raw = '';
        try { raw = decodeURIComponent(location.hash.slice(1)); }
        catch { raw = location.hash.slice(1); }
        const cible = LEGACY[raw] ?? raw;
        if (!cible) return false;
        const element = document.getElementById(cible);
        if (!element) return false;
        const section = element.classList.contains('section') ? element : element.closest('.section');
        if (!section) return false;
        const isSection = element === section;
        const ouvert = showSection(section.id, { updateHash: false, focus: false, scroll: isSection });
        if (ouvert && !isSection) revealAnchor(element);
        return ouvert;
    };
    window.addEventListener('popstate', () => { if (!fromHash()) showSection('accueil', { updateHash: false, focus: false }); });
    window.addEventListener('hashchange', fromHash);

    if (!fromHash()) showSection('accueil', { updateHash: false, focus: false });
}
