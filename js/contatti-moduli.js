/* =========================================================
   MODULI DI CONTATTO
   - controlla i campi prima dell'invio
   - limita le fotografie (tipo e dimensione)
   - mostra il messaggio di conferma dopo l'invio
   ========================================================= */

(function () {
    "use strict";

    // FormSubmit accetta al massimo 10 MB complessivi: restiamo sotto.
    const LIMITE_TOTALE_BYTE = 8 * 1024 * 1024;
    const MAX_FOTO = 3;
    const TIPI_FOTO = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

    function mostraErrore(modulo, testo, campo) {
        const zona = modulo.querySelector(".errore-modulo");

        modulo.querySelectorAll(".campo-non-valido").forEach(function (el) {
            el.classList.remove("campo-non-valido");
        });

        if (campo) {
            campo.classList.add("campo-non-valido");
            campo.focus();
        }

        zona.textContent = testo;
        zona.hidden = false;
        zona.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function emailValida(valore) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valore);
    }

    function controllaModulo(modulo) {
        const nome = modulo.querySelector('[name="nome"]');
        const email = modulo.querySelector('[name="email"]');
        const messaggio = modulo.querySelector('[name="messaggio"]');
        const consenso = modulo.querySelector('[name="privacy"]');
        const oggetto = modulo.querySelector('[name="argomento"]');
        const foto = modulo.querySelector('input[type="file"]');
        const defunto = modulo.querySelector('[name="defunto"]');

        if (!nome.value.trim()) {
            return mostraErrore(modulo, "Scrivi il tuo nome e cognome.", nome), false;
        }

        if (!email.value.trim() || !emailValida(email.value.trim())) {
            return mostraErrore(modulo, "Scrivi un indirizzo email valido, per poterti rispondere.", email), false;
        }

        if (defunto && !defunto.value.trim()) {
            return mostraErrore(modulo, "Indica il nome del defunto (e, se lo conosci, l'ID).", defunto), false;
        }

        if (oggetto && !oggetto.value) {
            return mostraErrore(modulo, "Scegli l'argomento della segnalazione.", oggetto), false;
        }

        if (messaggio && messaggio.required && !messaggio.value.trim()) {
            return mostraErrore(modulo, "Scrivi il testo del messaggio.", messaggio), false;
        }

        if (foto) {
            const file = Array.from(foto.files);

            if (!file.length) {
                return mostraErrore(modulo, "Allega almeno una fotografia.", foto), false;
            }

            if (file.length > MAX_FOTO) {
                return mostraErrore(modulo, "Puoi allegare al massimo " + MAX_FOTO + " fotografie.", foto), false;
            }

            const nonFoto = file.find(function (f) {
                return !(TIPI_FOTO.includes(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
            });

            if (nonFoto) {
                return mostraErrore(modulo, "Il file \"" + nonFoto.name + "\" non è una fotografia (sono accettati JPG, PNG, WEBP, HEIC).", foto), false;
            }

            const totale = file.reduce(function (somma, f) { return somma + f.size; }, 0);

            if (totale > LIMITE_TOTALE_BYTE) {
                return mostraErrore(modulo, "Le fotografie sono troppo pesanti (massimo 8 MB in tutto). Riduci le dimensioni o inviane meno.", foto), false;
            }
        }

        if (!consenso.checked) {
            return mostraErrore(modulo, "Per inviare il messaggio devi confermare di aver letto l'informativa privacy.", consenso), false;
        }

        return true;
    }

    // L'invio avviene in un riquadro nascosto (iframe): la pagina non cambia.
    // Se il servizio accetta il messaggio, ci riporta alla nostra pagina
    // "inviato.html" (stesso sito, quindi leggibile): e' il segnale di successo.
    const riquadro = document.getElementById("invio-nascosto");
    const zonaErrore = document.getElementById("errore-invio");
    const ATTESA_MASSIMA_MS = 60 * 1000;

    let moduloInInvio = null;
    let timerAttesa = null;
    let primoCaricamentoIgnorato = false;

    function ripristinaPulsante(modulo) {
        const pulsante = modulo.querySelector('button[type="submit"]');
        pulsante.disabled = false;
        pulsante.textContent = pulsante.dataset.testo;
    }

    function inviatoConSuccesso(modulo) {
        const tipo = modulo.id === "modulo-foto" ? "foto" : "segnalazione";
        const conferma = document.getElementById("conferma-" + tipo);

        zonaErrore.hidden = true;
        modulo.reset();
        modulo.hidden = true;
        conferma.hidden = false;
        conferma.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function mostraAvviso(modulo, testo) {
        ripristinaPulsante(modulo);

        zonaErrore.textContent = testo;
        zonaErrore.hidden = false;
        zonaErrore.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    const RICORDA_INDIRIZZI =
        " In caso di dubbio scrivi direttamente a bianchi.tullio@gmail.com " +
        "o raffaele.marturano@gmail.com.";

    // Dopo la prima risposta del servizio si aspetta ancora un po':
    // il servizio puo' riportarci al nostro sito qualche secondo dopo.
    const ATTESA_REDIRECT_MS = 12 * 1000;

    function chiudiInvio(modulo, esito) {
        clearTimeout(timerAttesa);
        clearTimeout(timerRedirect);
        moduloInInvio = null;

        if (esito === "ok") {
            inviatoConSuccesso(modulo);
        } else if (esito === "offline") {
            mostraAvviso(modulo, "Sembra che il dispositivo non sia collegato a Internet. Riprova quando la connessione torna." + RICORDA_INDIRIZZI);
        } else if (esito === "lungo") {
            mostraAvviso(modulo, "L'invio sta impiegando troppo tempo e non è stato confermato." + RICORDA_INDIRIZZI);
        } else {
            mostraAvviso(modulo, "Il servizio ha risposto, ma non riesco a verificare che il messaggio sia stato registrato." + RICORDA_INDIRIZZI);
        }
    }

    let timerRedirect = null;

    if (riquadro) {
        riquadro.addEventListener("load", function () {
            // Il primo caricamento e' il riquadro vuoto iniziale
            if (!moduloInInvio) {
                return;
            }

            const modulo = moduloInInvio;
            let tornatiAlSito = false;

            try {
                tornatiAlSito =
                    riquadro.contentWindow.location.pathname.endsWith("/inviato.html");
            } catch (errore) {
                // Pagina di un altro sito (risposta del servizio): non leggibile
                tornatiAlSito = false;
            }

            if (tornatiAlSito) {
                chiudiInvio(modulo, "ok");
                return;
            }

            // Risposta del servizio: si attende l'eventuale ritorno al nostro sito
            clearTimeout(timerRedirect);

            timerRedirect = setTimeout(function () {
                if (moduloInInvio === modulo) {
                    chiudiInvio(modulo, navigator.onLine ? "incerto" : "offline");
                }
            }, ATTESA_REDIRECT_MS);
        });
    }

    document.querySelectorAll("form.modulo-contatto").forEach(function (modulo) {
        const pulsante = modulo.querySelector('button[type="submit"]');
        pulsante.dataset.testo = pulsante.textContent;

        modulo.addEventListener("submit", function (evento) {
            const zona = modulo.querySelector(".errore-modulo");
            zona.hidden = true;
            zonaErrore.hidden = true;

            // Campo trappola compilato: e' un programma automatico
            const trappola = modulo.querySelector('[name="_honey"]');

            if (trappola && trappola.value) {
                evento.preventDefault();
                return;
            }

            if (!controllaModulo(modulo)) {
                evento.preventDefault();
                return;
            }

            if (moduloInInvio) {
                evento.preventDefault();
                return;
            }

            // Indirizzo di ritorno sempre uguale a quello da cui si sta inviando
            // (con o senza "www"), cosi' il riquadro resta leggibile.
            const ritorno = modulo.querySelector('[name="_next"]');

            if (ritorno) {
                ritorno.value = new URL("inviato.html", window.location.href).href;
            }

            moduloInInvio = modulo;
            pulsante.disabled = true;
            pulsante.textContent = "Invio in corso...";

            timerAttesa = setTimeout(function () {
                if (moduloInInvio === modulo) {
                    chiudiInvio(modulo, "lungo");
                }
            }, ATTESA_MASSIMA_MS);
        });
    });

    // Conferma dopo l'invio (il servizio ci riporta qui con ?inviato=...)
    const parametri = new URLSearchParams(window.location.search);
    const inviato = parametri.get("inviato");

    if (inviato === "foto" || inviato === "segnalazione") {
        const conferma = document.getElementById("conferma-" + inviato);

        if (conferma) {
            conferma.hidden = false;
            conferma.scrollIntoView({ block: "center" });
        }

        history.replaceState(null, "", window.location.pathname);
    }
})();
