/* =========================================================
   AREA AMMINISTRATIVA - SESSIONE E AREA OPERATORE

   Questo file viene caricato DOPO admin.js e ne usa le funzioni
   (API, headersAutorizzazione, modificaDefunto, eseguiLogout).

   Contiene:
   1. Gestione della sessione: disconnessione automatica dopo
      60 minuti di inattivita' (admin e operatore).
   2. Area operatore: ultimi inserimenti, ricerca, schede.
   ========================================================= */

"use strict";

// =========================================================
// 1. GESTIONE SESSIONE
// =========================================================

// Deve coincidere con DURATA_SESSIONE_MS del Worker.
const DURATA_INATTIVITA_MS = 60 * 60 * 1000;

// Ogni quanto avvisare il server che l'utente e' ancora attivo.
const INTERVALLO_RINNOVO_MS = 5 * 60 * 1000;

// Durata massima assoluta: 8 ore dal login (verificata anche dal server).
const DURATA_MASSIMA_MS = 8 * 60 * 60 * 1000;

const CHIAVE_ATTIVITA = "ultima_attivita";
const CHIAVE_INIZIO = "inizio_sessione";
const CHIAVE_SCADUTA = "sessione_scaduta";

let gestioneSessioneAttiva = false;
let ultimoRinnovo = Date.now();
let attivitaDopoRinnovo = false;
let ultimaScritturaAttivita = 0;

function leggiUltimaAttivita() {
    const valore = Number(
        sessionStorage.getItem(CHIAVE_ATTIVITA)
    );

    return Number.isFinite(valore) && valore > 0
        ? valore
        : 0;
}

function segnaAttivita() {
    const adesso = Date.now();

    attivitaDopoRinnovo = true;

    // Scrive al massimo una volta ogni 5 secondi.
    if (adesso - ultimaScritturaAttivita < 5000) {
        return;
    }

    ultimaScritturaAttivita = adesso;

    try {
        sessionStorage.setItem(
            CHIAVE_ATTIVITA,
            String(adesso)
        );
    } catch (errore) {
        // sessionStorage non disponibile: si usa solo il server.
    }
}

function terminaSessioneLocale(messaggio) {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("ruolo");
    sessionStorage.removeItem(CHIAVE_ATTIVITA);
    sessionStorage.removeItem(CHIAVE_INIZIO);

    if (messaggio) {
        sessionStorage.setItem(CHIAVE_SCADUTA, messaggio);
    }
}

function scadiSessione(messaggio) {
    const token = sessionStorage.getItem("token");

    // Chiusura anche sul server (senza attendere la risposta).
    if (token) {
        try {
            fetch(`${API}/api/admin/logout`, {
                method: "POST",
                headers: { "Authorization": `Bearer ${token}` },
                keepalive: true
            }).catch(function () {});
        } catch (errore) {
            // ignorato
        }
    }

    terminaSessioneLocale(messaggio);
    location.reload();
}

function controllaInattivita() {
    if (!sessionStorage.getItem("token")) {
        return;
    }

    const inizio = Number(sessionStorage.getItem(CHIAVE_INIZIO));

    if (
        inizio &&
        Date.now() - inizio > DURATA_MASSIMA_MS
    ) {
        scadiSessione(
            "Sessione scaduta (durata massima 8 ore). " +
            "Effettua di nuovo l'accesso."
        );
        return;
    }

    const ultima = leggiUltimaAttivita();

    if (
        ultima &&
        Date.now() - ultima > DURATA_INATTIVITA_MS
    ) {
        scadiSessione(
            "Sessione scaduta per inattività (oltre 1 ora). " +
            "Effettua di nuovo l'accesso."
        );
    }
}

async function rinnovaSessione() {
    if (!sessionStorage.getItem("token")) {
        return;
    }

    if (!attivitaDopoRinnovo) {
        return;
    }

    if (Date.now() - ultimoRinnovo < INTERVALLO_RINNOVO_MS) {
        return;
    }

    ultimoRinnovo = Date.now();
    attivitaDopoRinnovo = false;

    try {
        // Una risposta 401 viene gestita dal controllo globale
        // sui fetch (vedi piu' sotto).
        await fetch(`${API}/api/admin/sessione`, {
            headers: headersAutorizzazione()
        });
    } catch (errore) {
        // Rete assente: si riprovera' al prossimo ciclo.
        attivitaDopoRinnovo = true;
    }
}

function avviaGestioneSessione() {
    if (gestioneSessioneAttiva) {
        return;
    }

    gestioneSessioneAttiva = true;
    ultimoRinnovo = Date.now();

    if (!sessionStorage.getItem(CHIAVE_INIZIO)) {
        sessionStorage.setItem(CHIAVE_INIZIO, String(Date.now()));
    }

    if (!leggiUltimaAttivita()) {
        sessionStorage.setItem(
            CHIAVE_ATTIVITA,
            String(Date.now())
        );
    }

    [
        "pointerdown",
        "keydown",
        "input",
        "change",
        "touchstart",
        "wheel"
    ].forEach(function (nome) {
        document.addEventListener(
            nome,
            segnaAttivita,
            { passive: true, capture: true }
        );
    });

    window.addEventListener(
        "scroll",
        segnaAttivita,
        { passive: true }
    );

    setInterval(function () {
        controllaInattivita();
        rinnovaSessione();
    }, 30 * 1000);

    // Dopo la sospensione del computer o del telefono
    // i timer possono essere fermi: si controlla al ritorno.
    document.addEventListener(
        "visibilitychange",
        function () {
            if (document.visibilityState === "visible") {
                controllaInattivita();
            }
        }
    );

    controllaInattivita();
}

// Se il server risponde "non autorizzato" (sessione scaduta o
// chiusa), si torna subito alla schermata di accesso.
(function proteggiFetch() {
    const fetchOriginale = window.fetch.bind(window);

    window.fetch = async function (risorsa, opzioni) {
        const risposta = await fetchOriginale(risorsa, opzioni);

        try {
            const indirizzo =
                typeof risorsa === "string"
                    ? risorsa
                    : (risorsa && risorsa.url) || "";

            if (
                risposta.status === 401 &&
                indirizzo.includes("/api/admin/") &&
                !indirizzo.includes("/api/admin/login") &&
                !indirizzo.includes("/api/admin/logout") &&
                sessionStorage.getItem("token")
            ) {
                terminaSessioneLocale(
                    "La sessione è scaduta. " +
                    "Effettua di nuovo l'accesso."
                );
                location.reload();

                // Blocca il codice che ha fatto la richiesta
                // (evita messaggi d'errore prima del ricaricamento).
                return new Promise(function () {});
            }
        } catch (errore) {
            // ignorato
        }

        return risposta;
    };
})();

window.addEventListener("DOMContentLoaded", function () {
    // Messaggio dopo una disconnessione automatica
    const messaggioScaduta =
        sessionStorage.getItem(CHIAVE_SCADUTA);

    if (messaggioScaduta) {
        sessionStorage.removeItem(CHIAVE_SCADUTA);

        const zonaMessaggio =
            document.getElementById("login-messaggio");

        if (zonaMessaggio) {
            zonaMessaggio.textContent = messaggioScaduta;
        }
    }

    // Sessione gia' aperta (pagina ricaricata)
    if (
        sessionStorage.getItem("token") &&
        sessionStorage.getItem("ruolo")
    ) {
        avviaGestioneSessione();

        if (sessionStorage.getItem("ruolo") === "operatore") {
            avviaAreaOperatore();
        }
    }
});


// =========================================================
// 2. AREA OPERATORE
// =========================================================

let areaOperatoreAvviata = false;
let timerRicerca = null;
let richiestaRicerca = 0;

function creaElemento(tag, classe, testo) {
    const elemento = document.createElement(tag);

    if (classe) {
        elemento.className = classe;
    }

    if (testo !== undefined && testo !== null) {
        elemento.textContent = testo;
    }

    return elemento;
}

function creaSchedaDefunto(defunto) {
    const scheda = creaElemento("article", "operatore-scheda-defunto");

    // Intestazione: ID + stato
    const testa = creaElemento("div", "operatore-scheda-testa");

    testa.appendChild(
        creaElemento("span", "operatore-id", "ID " + defunto.id)
    );

    testa.appendChild(
        creaElemento(
            "span",
            defunto.pubblicato
                ? "operatore-badge pubblicato"
                : "operatore-badge nascosto",
            defunto.pubblicato ? "Pubblicato" : "Non pubblicato"
        )
    );

    scheda.appendChild(testa);

    // Nome
    scheda.appendChild(
        creaElemento(
            "h4",
            "operatore-nome",
            defunto.cognome_nome || "(senza nome)"
        )
    );

    // Anni
    const anni = [defunto.anno_nascita, defunto.anno_decesso]
        .map(function (anno) { return anno || "?"; })
        .join(" – ");

    scheda.appendChild(
        creaElemento("p", "operatore-dettaglio", anni)
    );

    // Posizione
    const posizione = [];

    if (defunto.posizione_loculo) {
        posizione.push("Loculo " + defunto.posizione_loculo);
    }

    if (defunto.zona) {
        posizione.push(defunto.zona);
    }

    if (defunto.via) {
        posizione.push(defunto.via);
    }

    scheda.appendChild(
        creaElemento(
            "p",
            "operatore-dettaglio",
            posizione.length
                ? posizione.join(" · ")
                : "Posizione non indicata"
        )
    );

    scheda.appendChild(
        creaElemento(
            "p",
            "operatore-dettaglio operatore-foto-stato",
            defunto.foto ? "Con fotografia" : "Senza fotografia"
        )
    );

    // Azione
    const pulsante = creaElemento(
        "button",
        "operatore-apri",
        "Apri scheda"
    );

    pulsante.type = "button";

    pulsante.addEventListener("click", function () {
        modificaDefunto(defunto.id);
    });

    scheda.appendChild(pulsante);

    return scheda;
}

function mostraElenco(contenitore, defunti, messaggioVuoto) {
    contenitore.replaceChildren();

    if (!defunti.length) {
        contenitore.appendChild(
            creaElemento("p", "operatore-vuoto", messaggioVuoto)
        );
        return;
    }

    defunti.forEach(function (defunto) {
        contenitore.appendChild(creaSchedaDefunto(defunto));
    });
}

function mostraErroreElenco(contenitore, messaggio) {
    contenitore.replaceChildren(
        creaElemento("p", "operatore-errore", messaggio)
    );
}

async function caricaUltimiInserimenti() {
    const contenitore = document.getElementById("elenco-ultimi");

    if (!contenitore) {
        return;
    }

    try {
        const risposta = await fetch(
            `${API}/api/admin/defunti/ultimi`,
            { headers: headersAutorizzazione() }
        );

        const dati = await risposta.json();

        if (!risposta.ok) {
            mostraErroreElenco(
                contenitore,
                dati.errore || "Errore durante il caricamento."
            );
            return;
        }

        mostraElenco(
            contenitore,
            dati,
            "Non ci sono ancora inserimenti."
        );
    } catch (errore) {
        console.error(errore);
        mostraErroreElenco(
            contenitore,
            "Errore di collegamento con il server."
        );
    }
}

let paginaRicerca = 1;

function creaPaginazione(pagina, haAltre) {
    const barra = creaElemento("div", "operatore-paginazione");

    const precedente = creaElemento("button", "operatore-pagina", "← Precedente");
    precedente.type = "button";
    precedente.disabled = pagina <= 1;
    precedente.addEventListener("click", function () {
        eseguiRicerca(pagina - 1);
    });

    const indicatore = creaElemento("span", "operatore-pagina-numero", "Pagina " + pagina);

    const successiva = creaElemento("button", "operatore-pagina", "Successiva →");
    successiva.type = "button";
    successiva.disabled = !haAltre;
    successiva.addEventListener("click", function () {
        eseguiRicerca(pagina + 1);
    });

    barra.append(precedente, indicatore, successiva);

    return barra;
}

async function eseguiRicerca(pagina) {
    const campo = document.getElementById("operatore-cerca-testo");
    const contenitore = document.getElementById("elenco-ricerca");

    if (!campo || !contenitore) {
        return;
    }

    const testo = campo.value.trim();

    if (!testo) {
        contenitore.replaceChildren();
        return;
    }

    paginaRicerca = pagina || 1;

    // Se nel frattempo parte un'altra ricerca, questa risposta
    // viene scartata.
    const numeroRichiesta = ++richiestaRicerca;

    try {
        const risposta = await fetch(
            `${API}/api/admin/defunti/cerca?q=${encodeURIComponent(testo)}&pagina=${paginaRicerca}`,
            { headers: headersAutorizzazione() }
        );

        const dati = await risposta.json();

        if (numeroRichiesta !== richiestaRicerca) {
            return;
        }

        if (!risposta.ok) {
            mostraErroreElenco(
                contenitore,
                dati.errore || "Errore durante la ricerca."
            );
            return;
        }

        mostraElenco(
            contenitore,
            dati.risultati,
            "Nessun nominativo trovato."
        );

        if (dati.pagina > 1 || dati.ha_altre) {
            contenitore.appendChild(
                creaPaginazione(dati.pagina, dati.ha_altre)
            );
        }
    } catch (errore) {
        if (numeroRichiesta !== richiestaRicerca) {
            return;
        }

        console.error(errore);
        mostraErroreElenco(
            contenitore,
            "Errore di collegamento con il server."
        );
    }
}

function mostraPannelloOperatore(idPannello) {
    document
        .querySelectorAll(".operatore-pannello")
        .forEach(function (pannello) {
            pannello.hidden = pannello.id !== idPannello;
        });

    document
        .querySelectorAll(".operatore-scheda")
        .forEach(function (scheda) {
            scheda.classList.toggle(
                "attiva",
                scheda.dataset.pannello === idPannello
            );
        });

    if (idPannello === "pannello-ultimi") {
        caricaUltimiInserimenti();
    }

    if (idPannello === "pannello-cerca") {
        const campo = document.getElementById("operatore-cerca-testo");

        if (campo) {
            campo.focus();
        }
    }
}

// Richiamata dopo ogni salvataggio o inserimento.
async function aggiornaElenchiOperatore() {
    await caricaUltimiInserimenti();

    const campo = document.getElementById("operatore-cerca-testo");

    if (campo && campo.value.trim()) {
        await eseguiRicerca(paginaRicerca);
    }
}

function avviaAreaOperatore() {
    if (areaOperatoreAvviata) {
        return;
    }

    areaOperatoreAvviata = true;

    document
        .querySelectorAll(".operatore-scheda")
        .forEach(function (scheda) {
            scheda.addEventListener("click", function () {
                mostraPannelloOperatore(scheda.dataset.pannello);
            });
        });

    const campo = document.getElementById("operatore-cerca-testo");

    if (campo) {
        campo.addEventListener("input", function () {
            clearTimeout(timerRicerca);
            timerRicerca = setTimeout(function () { eseguiRicerca(1); }, 300);
        });

        campo.addEventListener("keydown", function (evento) {
            if (evento.key === "Enter") {
                clearTimeout(timerRicerca);
                eseguiRicerca(1);
            }
        });
    }

    mostraPannelloOperatore("pannello-ultimi");
}
