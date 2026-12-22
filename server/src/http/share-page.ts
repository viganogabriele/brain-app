const STYLE = `
:root{color-scheme:dark;--ground:#07080d;--card:#12141c;--line:#ffffff1a;--text:#eef0f6;--muted:#a3a8ba;--accent:#8ea8ff;--ink:#0a0d18;--ok:#5eead4}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px 16px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);background:radial-gradient(90% 60% at 50% -10%,#1b2347,transparent),var(--ground)}
main{width:100%;max-width:460px;background:var(--card);border:1px solid var(--line);border-radius:24px;padding:28px 24px}
[hidden]{display:none!important}
.eyebrow{margin:0 0 10px;font-size:13px;color:var(--muted)}
h1{margin:0;font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.due{display:inline-block;margin:14px 0 0;padding:4px 12px;border-radius:99px;background:#ffffff12;font-size:14px}
.notes{margin:16px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted)}
fieldset{margin:26px 0 0;padding:4px;border:0;border-radius:16px;background:#ffffff0d;display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
fieldset label{position:relative;display:grid;place-items:center;min-height:46px;border-radius:12px;font-size:15px;font-weight:500;color:var(--muted);cursor:pointer;transition:background .16s ease-out,color .16s ease-out}
fieldset input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
fieldset label:has(:checked){background:#ffffff1f;color:var(--text)}
fieldset label:has([value=Done]:checked){background:var(--ok);color:var(--ink)}
fieldset label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.field{display:block;margin-top:22px;font-size:14px;color:var(--muted)}
textarea{display:block;width:100%;margin-top:8px;padding:12px 14px;min-height:96px;resize:vertical;font:inherit;color:var(--text);background:#ffffff0a;border:1px solid var(--line);border-radius:14px}
textarea:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button{width:100%;min-height:50px;margin-top:16px;border:0;border-radius:14px;font:inherit;font-weight:600;color:var(--ink);background:var(--accent);cursor:pointer;transition:transform .12s ease-out,opacity .16s}
button:active{transform:scale(.98)}button:disabled{opacity:.45;cursor:default}
button:focus-visible{outline:2px solid var(--text);outline-offset:2px}
#message{margin:14px 0 0;min-height:1.5em;font-size:14px;color:var(--muted);text-align:center}
#message[data-tone=ok]{color:var(--ok)}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

export function sharePage(nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#07080d">
<title>A task for you</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
<p class="eyebrow" data-text="intro">A task for you</p>
<h1 id="title"></h1>
<p class="due" id="due" hidden></p>
<p class="notes" id="notes" hidden></p>
<form hidden>
<fieldset aria-label="Status">
<label><input type="radio" name="status" value="Open"><span data-text="open">To do</span></label>
<label><input type="radio" name="status" value="In progress"><span data-text="started">In progress</span></label>
<label><input type="radio" name="status" value="Done"><span data-text="done">Done</span></label>
</fieldset>
<label class="field"><span data-text="note">Message (optional)</span>
<textarea name="note" maxlength="1200"></textarea></label>
<button data-text="send">Send</button>
</form>
<p id="message" role="status"></p>
</main>
<script src="/share/app.js"></script>
</body>
</html>`;
}

/** Plain browser JavaScript: the guest never downloads the app. Italian for Italian browsers. */
export const SHARE_SCRIPT = `
const italian = navigator.language.toLowerCase().startsWith("it");
const text = italian
  ? { intro: "Un'attività per te", open: "Da fare", started: "In corso", done: "Fatto", note: "Messaggio (facoltativo)", send: "Invia", due: "Entro ", loading: "Carico…", saved: "Inviato ✓", stale: "Nel frattempo è cambiata: ricontrolla e invia di nuovo.", gone: "Questo link non è più valido. Chiedine uno nuovo a chi te l'ha mandato.", busy: "Troppe richieste. Aspetta un minuto e riprova.", offline: "Connessione assente. Riprova." }
  : { intro: "A task for you", open: "To do", started: "In progress", done: "Done", note: "Message (optional)", send: "Send", due: "Due ", loading: "Loading…", saved: "Sent ✓", stale: "It changed in the meantime: check it and send again.", gone: "This link no longer works. Ask whoever sent it for a new one.", busy: "Too many requests. Wait a minute and try again.", offline: "No connection. Try again." };
const one = (selector) => document.querySelector(selector);
const form = one("form"), message = one("#message"), send = one("button");
const key = location.hash.slice(1);
let version = 0;
document.documentElement.lang = italian ? "it" : "en";
document.title = text.intro;
for (const node of document.querySelectorAll("[data-text]")) node.textContent = text[node.dataset.text];
function say(words, tone) { message.textContent = words; message.dataset.tone = tone || ""; }
function optional(selector, words) { one(selector).textContent = words; one(selector).hidden = !words; }
function show(task, keepDraft) {
  version = task.version;
  one("#title").textContent = task.title;
  optional("#due", task.due ? text.due + new Date(task.due + "T12:00:00").toLocaleDateString(italian ? "it-IT" : "en-GB", { weekday: "long", day: "numeric", month: "long" }) : "");
  optional("#notes", task.notes);
  if (!keepDraft) form.elements.note.value = task.note;
  form.elements.status.value = task.status;
  form.hidden = false;
}
function ask(change) {
  return fetch("/share/task", { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, change }) });
}
async function run(change) {
  send.disabled = true;
  try {
    const answer = await ask(change);
    if (answer.ok) { show(await answer.json()); say(change ? text.saved : "", "ok"); return; }
    const fresh = answer.status === 409 ? await ask() : answer;
    if (fresh.ok) { show(await fresh.json(), true); say(text.stale); return; }
    if (fresh.status === 429) { say(text.busy); return; }
    form.hidden = true;
    one("#title").textContent = "";
    say(text.gone);
  } catch { say(text.offline); } finally { send.disabled = false; }
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  run({ version, status: form.elements.status.value, note: form.elements.note.value });
});
addEventListener("hashchange", () => location.reload());
say(text.loading);
run();
`;
