/* ============================================================
   HelPConfig - Documentation : lecture plus vivante, sans 3D
   Visite du PC, barre de lecture, recherche dans le texte, mots expliqués,
   quiz et petits outils. main.js garde l'ouverture des guides.
   Rien ne tourne en boucle : la page reste légère sur un petit PC.
   ============================================================ */

import { QUIZ, MOTS } from './doc-contenu.js';

const CLE = 'helpconfig_doc_v1';
const ACCUEIL = 'accueil';
const $ = (sel, racine = document) => racine.querySelector(sel);
const $$ = (sel, racine = document) => [...racine.querySelectorAll(sel)];

/* ---------- Mémoire de lecture (reste dans le navigateur) ---------- */
function lireEtat() {
    try {
        const e = JSON.parse(localStorage.getItem(CLE) || '{}') || {};
        return {
            lus: Array.isArray(e.lus) ? e.lus : [],
            dernier: typeof e.dernier === 'string' ? e.dernier : ''
        };
    } catch { return { lus: [], dernier: '' }; }
}
const etat = lireEtat();
function garder() {
    try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch { /* stockage bloqué : la page marche quand même */ }
}

function creer(balise, classe, texte) {
    const el = document.createElement(balise);
    if (classe) el.className = classe;
    if (texte != null) el.textContent = texte;
    return el;
}
const sansAccent = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const calme = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const sections = $$('.doc-section');
const guides = $$('.doc-nav-link').map(lien => ({ id: lien.dataset.section, nom: lien.textContent.trim(), lien })).filter(g => g.id !== ACCUEIL);
const guideActif = () => sections.find(s => s.classList.contains('active'));
const ouvrir = id => { const lien = $(`.doc-nav-link[data-section="${id}"]`); if (lien) lien.click(); };

/* ---------- Accueil ---------- */
function afficherLecture() {
    for (const g of guides) {
        g.lien.classList.toggle('lu', etat.lus.includes(g.id));
    }
    const suite = $('#doc-suite');
    const dernier = guides.find(g => g.id === etat.dernier);
    if (!suite || !dernier) return;
    const nb = guides.filter(g => etat.lus.includes(g.id)).length;
    const prochain = etat.lus.includes(dernier.id) ? guides.find(g => !etat.lus.includes(g.id)) : dernier;
    suite.hidden = false;
    suite.replaceChildren(creer('span', '', prochain ? `${nb} guide${nb > 1 ? 's' : ''} lu${nb > 1 ? 's' : ''} sur ${guides.length}` : `Bravo, tu as lu les ${guides.length} guides.`));
    const lien = creer('a', '', prochain ? `Continuer : ${prochain.nom}` : 'Composer mon PC');
    lien.href = prochain ? '#' + prochain.id : '/configurateur.html';
    if (prochain) lien.addEventListener('click', e => { e.preventDefault(); ouvrir(prochain.id); });
    suite.append(lien);
}

function marquerLu(id) {
    if (!id || id === ACCUEIL || etat.lus.includes(id)) return;
    etat.lus.push(id);
    garder();
    afficherLecture();
}

function visite() {
    const info = $('#visite-info');
    if (!info) return;
    // Sans souris, toucher une pièce ouvre tout de suite son guide : la ligne d'aide ne sert à rien.
    info.hidden = matchMedia('(hover: none)').matches;
    const aide = info.textContent;
    // Sur téléphone, on zoome sur la tour : l'écran et le clavier restent dans la liste plus bas.
    const petit = matchMedia('(max-width: 700px)');
    const cadrer = () => {
        $('.visite').setAttribute('viewBox', petit.matches ? '628 -8 532 546' : '10 -8 1160 546');
        // Une pièce hors du cadre ne doit pas recevoir le clavier.
        ['ecrans', 'souris-clavier'].forEach(id => { $(`.visite-zone[data-section="${id}"]`).style.display = petit.matches ? 'none' : ''; });
    };
    petit.addEventListener('change', cadrer);
    cadrer();
    $$('.visite-zone').forEach(zone => {
        const dire = () => { info.textContent = `${zone.dataset.nom} : ${zone.dataset.texte}`; };
        zone.addEventListener('pointerenter', dire);
        zone.addEventListener('focus', dire);
        ['pointerleave', 'blur'].forEach(type => zone.addEventListener(type, () => { info.textContent = aide; }));
    });
}

/* ---------- Barre de lecture ---------- */
const barre = creer('div', 'doc-barre');
barre.hidden = true;
barre.innerHTML = `
    <span class="doc-barre-num"></span>
    <button type="button" class="doc-barre-chap" aria-expanded="false" aria-controls="doc-chapitres"><span></span><b aria-hidden="true">▾</b></button>
    <div class="doc-chapitres" id="doc-chapitres" hidden></div>
    <div class="doc-barre-trait" aria-hidden="true"><i></i></div>`;
const btnChap = $('.doc-barre-chap', barre);
const liste = $('.doc-chapitres', barre);
const trait = $('.doc-barre-trait i', barre);
let chapitres = [];

function fermerListe() { liste.hidden = true; btnChap.setAttribute('aria-expanded', 'false'); }

function allerA(el, surligner) {
    const viser = doux => {
        const haut = el.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(barre).top) || 0) - barre.offsetHeight - 18;
        if (Math.abs(haut - scrollY) > 8) window.scrollTo({ top: Math.max(0, haut), behavior: doux ? 'smooth' : 'auto' });
    };
    // Un schéma 3D qui se charge en chemin pousse le texte : on vise à nouveau, sauf si la personne a bougé.
    const essais = [700, 1500].map(ms => setTimeout(() => viser(false), ms));
    const arreter = () => essais.forEach(clearTimeout);
    ['wheel', 'touchstart', 'keydown'].forEach(type => window.addEventListener(type, arreter, { once: true, passive: true }));
    viser(!calme());
    if (!surligner) return;
    el.classList.add('doc-ici');
    setTimeout(() => el.classList.remove('doc-ici'), 2600);
}

function suivreLecture() {
    const s = guideActif();
    if (!s || barre.hidden) return;
    const r = s.getBoundingClientRect();
    const course = r.height - innerHeight * 0.7;
    const part = course > 0 ? Math.min(1, Math.max(0, (innerHeight * 0.3 - r.top) / course)) : 1;
    trait.style.transform = `scaleX(${part.toFixed(3)})`;
    const limite = barre.getBoundingClientRect().bottom + 40;
    let ici = -1;
    chapitres.forEach((h, i) => { if (h.getBoundingClientRect().top <= limite) ici = i; });
    $('span', btnChap).textContent = ici < 0 ? 'Dans ce guide' : chapitres[ici].textContent;
    [...liste.children].forEach((b, i) => b.classList.toggle('ici', i === ici));
    if (part > 0.97 && scrollY > 200) marquerLu(s.id);
}

let attente = false;
function surDefilement() {
    if (attente) return;
    attente = true;
    requestAnimationFrame(() => { attente = false; suivreLecture(); });
}

function mesurerEntete() {
    const entete = $('.header');
    if (entete) document.documentElement.style.setProperty('--doc-haut', `${entete.offsetHeight}px`);
}

/* ---------- Mots expliqués ---------- */
const bulle = creer('div', 'doc-bulle');
bulle.id = 'doc-bulle';
bulle.setAttribute('role', 'status');
bulle.hidden = true;
let motOuvert = null;

function fermerBulle() {
    if (!motOuvert) return;
    motOuvert.setAttribute('aria-expanded', 'false');
    motOuvert = null;
    bulle.hidden = true;
}
function ouvrirBulle(bouton) {
    const memeMot = motOuvert === bouton;
    fermerBulle();
    if (memeMot) return;
    motOuvert = bouton;
    bouton.setAttribute('aria-expanded', 'true');
    const [titre, texte] = MOTS[Number(bouton.dataset.mot)];
    bulle.replaceChildren(creer('strong', '', titre), document.createTextNode(texte));
    bulle.hidden = false;
    const r = bouton.getBoundingClientRect();
    const gauche = Math.min(Math.max(12, r.left), document.documentElement.clientWidth - bulle.offsetWidth - 12);
    const dessous = r.bottom + bulle.offsetHeight + 12 < innerHeight;
    bulle.style.left = `${gauche + scrollX}px`;
    bulle.style.top = `${(dessous ? r.bottom + 8 : r.top - bulle.offsetHeight - 8) + scrollY}px`;
}

// Un mot est expliqué à sa première apparition dans chaque guide.
function expliquerMots(section) {
    if (section.dataset.mots) return;
    section.dataset.mots = '1';
    const restants = MOTS.map(([, , motif], i) => ({ i, re: new RegExp(`(?<![\\p{L}\\d])(?:${motif})(?![\\p{L}\\d])`, 'u') }));
    const blocs = $$(':scope > p, :scope > ul > li, :scope > ol > li, :scope > table td', section);
    for (const bloc of blocs) {
        const marche = document.createTreeWalker(bloc, NodeFilter.SHOW_TEXT);
        const textes = [];
        while (marche.nextNode()) {
            if (!marche.currentNode.parentElement.closest('a, button, code, strong, label')) textes.push(marche.currentNode);
        }
        for (const depart of textes) {
            let noeud = depart;
            while (noeud) {
                let premier = null;
                for (const mot of restants) {
                    const m = mot.re.exec(noeud.data);
                    if (m && (!premier || m.index < premier.m.index)) premier = { mot, m };
                }
                if (!premier) break;
                restants.splice(restants.indexOf(premier.mot), 1);
                const milieu = noeud.splitText(premier.m.index);
                const suite = milieu.splitText(premier.m[0].length);
                const bouton = creer('button', 'doc-mot', milieu.data);
                bouton.type = 'button';
                bouton.dataset.mot = premier.mot.i;
                bouton.setAttribute('aria-expanded', 'false');
                bouton.setAttribute('aria-controls', 'doc-bulle');
                milieu.replaceWith(bouton);
                noeud = suite;
            }
        }
    }
}

/* ---------- Quiz ---------- */
function ajouterQuiz(section) {
    const questions = QUIZ[section.id];
    if (!questions || $('.doc-quiz', section)) return;
    // Fermé au départ : le quiz reste un petit plus, il ne charge pas la page.
    const boite = creer('details', 'doc-plus doc-quiz');
    boite.append(creer('summary', '', `Petit quiz (${questions.length} questions)`));
    const corps = creer('div');
    boite.append(corps);
    section.insertBefore(boite, $('.doc-pager', section));
    let rang = 0, justes = 0;

    const question = focus => {
        const [texte, choix, bon, pourquoi] = questions[rang];
        const zone = creer('div', 'doc-quiz-choix');
        const reponse = creer('p', 'doc-quiz-reponse');
        reponse.setAttribute('role', 'status');
        corps.replaceChildren(creer('p', 'doc-quiz-question', `${rang + 1}/${questions.length} · ${texte}`), zone, reponse);
        const boutons = choix.map((c, i) => {
            const b = creer('button', '', c);
            b.type = 'button';
            b.addEventListener('click', () => {
                if (i === bon) justes++;
                boutons.forEach(x => { x.disabled = true; });
                boutons[bon].classList.add('juste');
                if (i !== bon) b.classList.add('faux');
                reponse.textContent = (i === bon ? 'Oui. ' : 'Non. ') + pourquoi;
                rang++;
                const fin = rang === questions.length;
                const suite = creer('button', 'doc-quiz-suite', fin ? 'Voir mon score' : 'Question suivante');
                suite.type = 'button';
                suite.addEventListener('click', () => (fin ? score() : question(true)));
                corps.append(suite);
                suite.focus({ preventScroll: true });
            });
            return b;
        });
        zone.append(...boutons);
        if (focus) boutons[0].focus({ preventScroll: true });
    };
    const score = () => {
        marquerLu(section.id);
        const refaire = creer('button', '', 'Recommencer');
        refaire.type = 'button';
        refaire.addEventListener('click', () => { rang = 0; justes = 0; question(true); });
        const total = questions.length;
        corps.replaceChildren(creer('p', 'doc-quiz-question', `${justes} bonne${justes > 1 ? 's' : ''} réponse${justes > 1 ? 's' : ''} sur ${total}`), creer('p', 'doc-quiz-reponse', justes === total ? 'Tu peux passer au guide suivant.' : 'Relis les passages concernés, puis réessaie.'), refaire);
        refaire.focus({ preventScroll: true });
    };
    question(false);
}

/* ---------- Recherche dans le texte ---------- */
function recherche() {
    const champ = $('#doc-search-input');
    const note = $('#doc-search-note');
    if (!champ || !note) return;
    const zone = creer('div', 'doc-trouve');
    zone.hidden = true;
    note.after(zone);
    let index = null;
    const indexer = () => guides.flatMap(g => {
        const s = document.getElementById(g.id);
        let chapitre = '';
        return $$('h3, h4, p, li, tr, figcaption', s).flatMap(el => {
            if (el.closest('.doc-quiz, .doc-plus, .doc-pager, [data-widget], [data-outil], .fig3d')) return [];
            const texte = el.textContent.replace(/\s+/g, ' ').trim();
            if (el.tagName === 'H3') chapitre = texte;
            if (!texte) return [];
            return [{ g, el, chapitre, texte, plat: sansAccent(texte), poids: /^H[34]$/.test(el.tagName) ? 0 : el.tagName === 'FIGCAPTION' ? 2 : 1 }];
        });
    });
    const chercher = () => {
        const mots = sansAccent(champ.value).split(/\s+/).filter(m => m.length > 1);
        if (!mots.length) { zone.hidden = true; zone.replaceChildren(); return; }
        index = index || indexer();
        const trouves = index.filter(x => mots.every(m => x.plat.includes(m)))
            .sort((a, b) => a.poids - b.poids).slice(0, 6);
        zone.replaceChildren(...trouves.map(x => {
            const b = creer('button');
            b.type = 'button';
            b.append(creer('b', '', x.chapitre && x.chapitre !== x.texte ? `${x.g.nom} › ${x.chapitre}` : x.g.nom));
            // Sans accents, le texte garde presque toujours la même longueur : on vérifie avant de surligner.
            const pos = x.plat.length === x.texte.length ? x.plat.indexOf(mots[0]) : -1;
            const debut = Math.max(0, pos - 35);
            if (pos < 0) b.append(x.texte.slice(0, 95) + (x.texte.length > 95 ? '…' : ''));
            else b.append((debut ? '…' : '') + x.texte.slice(debut, pos), creer('mark', '', x.texte.slice(pos, pos + mots[0].length)), x.texte.slice(pos + mots[0].length, pos + 65) + (x.texte.length > pos + 65 ? '…' : ''));
            b.addEventListener('click', () => {
                saut = true;
                ouvrir(x.g.id);
                requestAnimationFrame(() => requestAnimationFrame(() => { allerA(x.el, true); saut = false; }));
            });
            return b;
        }));
        zone.hidden = !trouves.length;
    };
    champ.addEventListener('input', chercher);
    // Entrée ouvre le premier passage, flèche bas descend dans la liste.
    champ.parentElement.addEventListener('keydown', e => {
        const premier = zone.hidden ? null : zone.firstElementChild;
        if (e.key === 'Escape') { setTimeout(chercher, 0); return; }
        if (!premier || (e.key !== 'Enter' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter') premier.click(); else premier.focus();
    }, true);
    zone.addEventListener('keydown', e => {
        const ici = document.activeElement;
        if (e.key === 'ArrowDown' && ici.nextElementSibling) { e.preventDefault(); ici.nextElementSibling.focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); (ici.previousElementSibling || champ).focus(); }
    });
}

/* ---------- Petits outils ---------- */
const OUTILS = {
    comparaison(el) {
        // Estimation large (5 à 10 %), arrondie à 10 € : le vrai écart change selon la boutique.
        const arrondi = n => Math.round(n / 10) * 10;
        const euros = n => Math.round(n).toLocaleString('fr-FR') + ' €';
        el.innerHTML = `
            <label class="comparo-budget"><span>Même budget pour les deux PC : <b></b></span><input type="range" min="800" max="3000" step="50" value="1500"></label>
            <div class="comparo">
                <div class="comparo-pc">
                    <h4>PC pré-monté</h4>
                    <div class="comparo-barre" aria-hidden="true"><i style="width:92%"></i></div>
                    <p class="comparo-prix" data-p="a"></p>
                    <ul>
                        <li><strong>Montage :</strong> déjà fait.</li>
                        <li><strong>Pièces :</strong> le modèle exact n'est pas toujours indiqué.</li>
                        <li><strong>Garantie :</strong> une seule, avec un seul contact.</li>
                        <li><strong>Panne :</strong> tu renvoies tout le PC.</li>
                    </ul>
                </div>
                <div class="comparo-pc">
                    <h4>PC monté soi-même</h4>
                    <div class="comparo-barre" aria-hidden="true"><i style="width:100%"></i></div>
                    <p class="comparo-prix" data-p="b"></p>
                    <ul>
                        <li><strong>Montage :</strong> à faire toi-même.</li>
                        <li><strong>Pièces :</strong> tu choisis chaque modèle.</li>
                        <li><strong>Garantie :</strong> une par pièce, parfois plus longue.</li>
                        <li><strong>Panne :</strong> tu renvoies une seule pièce, mais tu dois la trouver.</li>
                    </ul>
                </div>
            </div>
            `;
        const calcul = () => {
            const budget = +$('input', el).value;
            $('.comparo-budget b', el).textContent = euros(budget);
            $('[data-p="a"]', el).textContent = `Marge : environ ${arrondi(budget * 0.05)} à ${arrondi(budget * 0.1)} €`;
            $('[data-p="b"]', el).textContent = 'Tout le budget va dans les pièces';
        };
        el.addEventListener('input', calcul);
        calcul();
    },

    latence(el) {
        const kit = (n, vitesse, cl) => `
            <label>Kit ${n} : fréquence <select data-v="${n}">${[3200, 3600, 4800, 5200, 5600, 6000, 6400, 7200, 8000].map(v => `<option${v === vitesse ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
            <label><span>Kit ${n} : <b>CL${cl}</b></span><input type="range" min="14" max="52" value="${cl}" data-cl="${n}"></label>`;
        el.innerHTML = `<div class="outil-champs">${kit('A', 6000, 30)}${kit('B', 5600, 46)}</div><div class="outil-lignes"></div><p class="outil-resultat" role="status"></p>`;
        const calcul = () => {
            const ns = ['A', 'B'].map(n => {
                const cl = $(`[data-cl="${n}"]`, el);
                $('b', cl.parentElement).textContent = 'CL' + cl.value;
                return cl.value * 2000 / $(`[data-v="${n}"]`, el).value;
            });
            const dit = v => v.toFixed(1).replace('.', ',') + ' ns';
            $('.outil-lignes', el).innerHTML = ns.map((v, i) => `<div class="outil-ligne"><span>Kit ${'AB'[i]} : <b>${dit(v)}</b></span><div class="outil-jauge"><i style="width:${Math.min(100, v / 25 * 100).toFixed(0)}%"></i></div></div>`).join('');
            const ecart = Math.abs(ns[0] - ns[1]);
            $('.outil-resultat', el).textContent = ecart < 0.5 ? 'Les deux kits répondent presque aussi vite. Prends le moins cher.' : `Le kit ${ns[0] < ns[1] ? 'A' : 'B'} répond plus vite de ${dit(ecart)}. En jeu, l'écart reste souvent petit.`;
        };
        el.addEventListener('input', calcul);
        calcul();
    },

    place(el) {
        const lignes = [['Carte graphique', 'longueur', 304, 360], ['Ventirad', 'hauteur', 155, 165]];
        el.innerHTML = '<div class="outil-champs">' + lignes.map((l, i) => `
            <label>${l[0]} : ${l[1]} en mm <input type="number" inputmode="numeric" min="0" max="600" value="${l[2]}" data-p="${i}"></label>
            <label>Boîtier : ${l[1]} maximale en mm <input type="number" inputmode="numeric" min="0" max="600" value="${l[3]}" data-m="${i}"></label>`).join('') + '</div><div class="outil-lignes"></div><p class="outil-resultat" role="status"></p>';
        const calcul = () => {
            const marges = lignes.map((l, i) => ({ nom: l[0], p: +$(`[data-p="${i}"]`, el).value || 0, m: +$(`[data-m="${i}"]`, el).value || 0 }));
            const res = $('.outil-resultat', el);
            res.className = 'outil-resultat';
            if (marges.some(x => !x.p || !x.m)) { $('.outil-lignes', el).replaceChildren(); res.textContent = 'Remplis les quatre cases.'; return; }
            $('.outil-lignes', el).innerHTML = marges.map(x => {
                const max = Math.max(x.p, x.m) * 1.1;
                return `<div class="outil-ligne"><span>${x.nom}</span><div class="outil-jauge"><i class="${x.p > x.m ? 'non' : ''}" style="width:${x.p / max * 100}%"></i><u style="left:${x.m / max * 100}%"></u></div></div>`;
            }).join('');
            const non = marges.filter(x => x.p > x.m);
            const serre = marges.filter(x => x.p <= x.m && x.m - x.p < 5);
            if (non.length) { res.classList.add('non'); res.textContent = non.map(x => `${x.nom} : ça ne rentre pas, il manque ${x.p - x.m} mm.`).join(' '); }
            else if (serre.length) { res.classList.add('juste'); res.textContent = serre.map(x => `${x.nom} : ça rentre, mais il reste seulement ${x.m - x.p} mm.`).join(' '); }
            else res.textContent = 'Ça rentre. ' + marges.map(x => `${x.nom} : ${x.m - x.p} mm de marge.`).join(' ');
        };
        el.addEventListener('input', calcul);
        calcul();
    },

    // La personne choisit la fréquence de son écran : une page web ne peut pas la lire de façon sûre.
    // Le navigateur anime les carrés lui-même (element.animate) : c'est fluide même si la page est occupée.
    hz(el) {
        const choix = [60, 75, 120, 144, 165, 240];
        el.innerHTML = `<label>Fréquence de ton écran <select>${choix.map(h => `<option value="${h}">${h} Hz</option>`).join('')}</select></label>`
            + [30, 60, 0].map(f => `<div class="outil-ligne"><span></span><div class="hz-piste"><i data-f="${f}"></i></div></div>`).join('')
            + '<div class="outil-boutons"><button type="button" class="principal">Lancer l\'animation</button></div><p class="outil-resultat" role="status"></p>';
        const bouton = $('button', el), res = $('.outil-resultat', el), liste = $('select', el);
        const lignes = $$('.outil-ligne', el).map(l => ({ l, nom: $('span', l), i: $('i', l), f: +$('i', l).dataset.f, pas: 1 }));
        let animations = [], essai = 0;
        const arreter = () => {
            essai++;
            animations.forEach(a => a.cancel());
            animations = [];
            bouton.disabled = false;
        };
        const regler = () => {
            arreter();
            const hz = +liste.value;
            for (const c of lignes) {
                // Une image sur 2, 3, 4... : chaque ligne garde un rythme régulier.
                c.pas = c.f ? Math.round(hz / c.f) : 1;
                c.l.style.display = c.f && c.pas === 1 ? 'none' : '';
                c.nom.textContent = c.f ? `${Math.round(hz / c.pas)} images/s` : `Ton écran : ${hz} images/s`;
            }
            res.textContent = 'Suis un carré des yeux : plus il y a d\'images, plus son mouvement est net.';
        };
        // Rythme de la page pendant l'animation : les intervalles les plus courts, sans les images perdues.
        const rythme = temps => {
            const ecarts = temps.slice(1).map((t, i) => t - temps[i]).filter(e => e > 1).sort((a, b) => a - b);
            const court = ecarts[Math.floor(ecarts.length * 0.1)];
            const bons = ecarts.filter(e => e < court * 1.3);
            return Math.round(1000 * bons.length / bons.reduce((n, e) => n + e, 0));
        };
        bouton.addEventListener('click', () => {
            regler();
            const hz = +liste.value, moi = essai;
            bouton.disabled = true;
            const large = $('.hz-piste', lignes[2].l).clientWidth - 30;
            // Même durée pour toutes les lignes, avec un nombre entier d'images dans chacune.
            const bloc = lignes[0].pas * lignes[1].pas;
            const images = Math.round(hz * 1.4 / bloc) * bloc;
            animations = lignes.map(c => c.i.animate(
                [{ transform: 'translateX(0)' }, { transform: `translateX(${large}px)` }],
                {
                    duration: images / hz * 1000, iterations: 5, direction: 'alternate',
                    easing: c.pas > 1 ? `steps(${images / c.pas}, end)` : 'linear',
                    // Une demi-image d'avance : le saut ne tombe jamais pile entre deux images de l'écran.
                    delay: c.pas > 1 ? -500 / hz : 0
                }));
            const temps = [];
            const suivre = t => {
                if (moi !== essai) return;
                temps.push(t);
                if (el.offsetParent && t - temps[0] < images / hz * 5000) { requestAnimationFrame(suivre); return; }
                arreter();
                bouton.textContent = 'Relancer';
                const page = temps.length > 20 ? rythme(temps) : 0;
                res.textContent = page && page < hz * 0.8
                    ? `Le navigateur limite cette page à environ ${page} images par seconde en ce moment. Les lignes peuvent donc se ressembler. Cela arrive avec l'économie d'énergie ou un PC occupé.`
                    : 'Plus il y a d\'images, plus le carré reste net quand tu le suis des yeux.';
            };
            requestAnimationFrame(suivre);
        });
        liste.addEventListener('change', regler);
        regler();
    },

    souris(el) {
        el.innerHTML = `<div class="outil-champs">
            <label><span>Longueur de ta main : <b></b></span><input type="range" min="15" max="22" step="0.5" value="18"></label>
            <label>Ta prise en main <select><option value="palm">Paume posée (palm)</option><option value="claw">Doigts arqués (claw)</option><option value="fingertip">Bout des doigts (fingertip)</option></select></label></div>
            <p class="outil-resultat" role="status"></p>`;
        const calcul = () => {
            const cm = +$('input', el).value, prise = $('select', el).value;
            $('b', el).textContent = String(cm).replace('.', ',') + ' cm';
            const taille = cm < 17 ? 'petite, moins de 115 mm de long' : cm <= 19 ? 'moyenne, environ 115 à 125 mm de long' : 'grande, plus de 125 mm de long';
            const forme = { palm: 'Cherche un dos haut et arrondi, pour soutenir la paume.', claw: 'Cherche une bosse plutôt vers l\'arrière.', fingertip: 'Cherche une souris légère et symétrique. Tu peux aussi prendre une taille en dessous.' }[prise];
            $('.outil-resultat', el).textContent = `Pour ta main, commence par une souris ${taille}. ${forme}`;
        };
        el.addEventListener('input', calcul);
        calcul();
    },

    clavier(el) {
        // Blocs d'un clavier complet, en largeurs de touche : [bloc, x, y, largeur]
        const touches = [];
        const rangee = (bloc, y, x, tailles) => tailles.forEach(l => { touches.push([bloc, x, y, l]); x += l; });
        const un = n => Array(n).fill(1);
        rangee('f', 0, 0, [1]);
        [2, 6.5, 11].forEach(x => rangee('f', 0, x, un(4)));
        rangee('base', 1.3, 0, [...un(13), 2]);
        rangee('base', 2.3, 0, [1.5, ...un(12), 1.5]);
        rangee('base', 3.3, 0, [1.75, ...un(11), 2.25]);
        rangee('base', 4.3, 0, [2.25, ...un(10), 2.75]);
        rangee('base', 5.3, 0, [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]);
        rangee('nav', 0, 15.3, un(3));
        rangee('nav', 1.3, 15.3, un(3));
        rangee('nav', 2.3, 15.3, un(3));
        rangee('fleches', 4.3, 16.3, [1]);
        rangee('fleches', 5.3, 15.3, un(3));
        for (let y = 1.3; y < 6; y++) rangee('pave', y, 18.6, un(4));
        const formats = {
            '60 %': [['base'], 'Le plus petit : ni flèches, ni touches F, ni pavé numérique. On y accède avec la touche Fn.'],
            '65 %': [['base', 'fleches'], 'Le 60 % avec les flèches et quelques touches en plus.'],
            '75 %': [['base', 'fleches', 'f'], 'Touches F et flèches, toutes serrées. Un bon compromis.'],
            'TKL': [['base', 'fleches', 'f', 'nav'], 'Un clavier complet sans pavé numérique. Plus de place pour la souris.'],
            '100 %': [['base', 'fleches', 'f', 'nav', 'pave'], 'Tout est là, avec le pavé numérique. Pratique pour taper des chiffres.']
        };
        el.innerHTML = `<div class="outil-boutons">${Object.keys(formats).map(f => `<button type="button" aria-pressed="false">${f}</button>`).join('')}</div>
            <svg class="clavier" viewBox="0 0 22.6 6.3" aria-hidden="true">${touches.map(([b, x, y, l]) => `<rect data-b="${b}" x="${(x + 0.05).toFixed(2)}" y="${y + 0.05}" width="${(l - 0.1).toFixed(2)}" height="0.9" rx="0.14"/>`).join('')}</svg>
            <p class="outil-resultat" role="status"></p>`;
        const choisir = nom => {
            const [blocs, texte] = formats[nom];
            $$('button', el).forEach(b => b.setAttribute('aria-pressed', String(b.textContent === nom)));
            $$('rect', el).forEach(r => r.classList.toggle('absent', !blocs.includes(r.dataset.b)));
            $('.outil-resultat', el).textContent = `${nom} : ${texte}`;
        };
        el.addEventListener('click', e => { if (e.target.closest('button')) choisir(e.target.textContent); });
        choisir('TKL');
    }
};

/* ---------- Changement de guide ---------- */
let affiche = '';
let saut = false;
function surGuide(premier) {
    const s = guideActif();
    if (!s || s.id === affiche) return;
    affiche = s.id;
    fermerBulle();
    fermerListe();
    const rang = guides.findIndex(g => g.id === s.id);
    barre.hidden = rang < 0;
    if (rang < 0) afficherLecture();
    else {
        etat.dernier = s.id;
        garder();
        ajouterQuiz(s);
        expliquerMots(s);
        chapitres = $$('h3', s).filter(h => !h.closest('.doc-figure'));
        liste.replaceChildren(...chapitres.map(h => {
            const b = creer('button', '', h.textContent);
            b.type = 'button';
            b.addEventListener('click', () => { fermerListe(); allerA(h); });
            return b;
        }));
        $('.doc-barre-num', barre).textContent = `${rang + 1}/${guides.length}`;
    }
    // Sur ordinateur, main.js laisse la page où elle était : on repart du haut du guide.
    if (!premier && !saut && innerWidth > 1024) window.scrollTo({ top: 0, behavior: 'auto' });
    // Sur petit écran, le sommaire glisse jusqu'au guide ouvert.
    const lien = $('.doc-nav-link.active'), nav = $('.doc-nav');
    if (lien && nav && innerWidth <= 1024) nav.scrollLeft = lien.offsetLeft - nav.offsetLeft - 20;
    suivreLecture();
}

function demarrer() {
    const contenu = $('.doc-content');
    if (!contenu || !guides.length) return;
    contenu.prepend(barre);
    document.body.append(bulle);
    mesurerEntete();
    visite();
    recherche();
    $$('[data-outil]').forEach(el => {
        const outil = OUTILS[el.dataset.outil];
        if (!outil) return;
        el.classList.add('outil');
        outil(el);
    });
    afficherLecture();

    btnChap.addEventListener('click', () => {
        const ouvert = !liste.hidden;
        liste.hidden = ouvert;
        btnChap.setAttribute('aria-expanded', String(!ouvert));
    });
    document.addEventListener('click', e => {
        const mot = e.target.closest('.doc-mot');
        if (mot) { ouvrirBulle(mot); return; }
        if (!e.target.closest('.doc-bulle')) fermerBulle();
        if (!e.target.closest('.doc-barre')) fermerListe();
    });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        if (motOuvert) { const m = motOuvert; fermerBulle(); m.focus({ preventScroll: true }); }
        else if (!liste.hidden) { fermerListe(); btnChap.focus({ preventScroll: true }); }
    });
    window.addEventListener('scroll', surDefilement, { passive: true });
    window.addEventListener('resize', () => { mesurerEntete(); fermerBulle(); surDefilement(); }, { passive: true });

    // main.js change la classe « active » : on suit ce changement, quel que soit le lien utilisé.
    const guetteur = new MutationObserver(() => surGuide(false));
    sections.forEach(s => guetteur.observe(s, { attributes: true, attributeFilter: ['class'] }));
    surGuide(true);
}

// main.js ouvre le guide demandé dans l'adresse au chargement : on passe juste après lui.
if (document.readyState === 'complete') demarrer();
else document.addEventListener('DOMContentLoaded', () => setTimeout(demarrer, 0));
