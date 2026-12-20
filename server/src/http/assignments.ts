import Database from "better-sqlite3";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

const tokenHash = (key: string) => createHash("sha256").update(key).digest("hex");

const update = z.object({
  status: z.enum(["Open", "In progress", "Done"]),
  note: z.string().trim().max(1200),
  version: z.int().positive(),
});

const guest = z.object({ key: z.string().regex(/^[a-f0-9]{64}$/), change: update.optional() });

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    project: z.string().min(1).max(1024),
    person: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(500),
  }),
  z.object({ action: z.enum(["renew", "revoke", "delete"]), id: z.uuid() }),
]);

export function assignments(path: string) {
  const db = new Database(path);
  db.exec(`CREATE TABLE IF NOT EXISTS assignments(
 id TEXT PRIMARY KEY, project TEXT NOT NULL, person TEXT NOT NULL,title TEXT NOT NULL,
 status TEXT DEFAULT 'Open',note TEXT DEFAULT '',version INTEGER DEFAULT 1,
 updated INTEGER NOT NULL, secret TEXT UNIQUE,expires INTEGER)`);
  const visible = "title,status,note,version,updated";

  return {
    close: () => db.close(),
    owner(app: Hono) {
      app.get("/api/assignments", (c) =>
        c.req.query("private") === "1"
          ? c.json(
              db
                .prepare(
                  "SELECT id,project,person,expires," +
                    visible +
                    " FROM assignments ORDER BY updated DESC",
                )
                .all(),
            )
          : c.body(null, 403),
      );
      app.post("/api/assignments", async (c) => {
        if (c.req.query("private") !== "1") return c.body(null, 403);
        const parsed = command.safeParse(await c.req.json().catch(() => null));

        if (!parsed.success) return c.body(null, 400);
        const v = parsed.data;

        if (v.action === "delete" || v.action === "revoke") {
          db.prepare(
            v.action === "delete"
              ? "DELETE FROM assignments WHERE id=?"
              : "UPDATE assignments SET secret=NULL,expires=NULL WHERE id=?",
          ).run(v.id);

          return c.json({ ok: true });
        }

        const key = randomBytes(32).toString("hex");

        const now = Date.now(),
          expires = now + 30 * 86400000;

        const result =
          v.action === "create"
            ? db
                .prepare(
                  "INSERT INTO assignments(id,project,person,title,updated,secret,expires) VALUES(?,?,?,?,?,?,?)",
                )
                .run(randomUUID(), v.project, v.person, v.title, now, tokenHash(key), expires)
            : db
                .prepare("UPDATE assignments SET secret=?,expires=? WHERE id=?")
                .run(tokenHash(key), expires, v.id);

        return result.changes ? c.json({ key }) : c.body(null, 404);
      });
    },
    publicRoutes(app: Hono) {
      app.get("/share", (c) => {
        c.header("Cache-Control", "no-store");

        return c.html(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shared task · Brain</title>
 <style nonce="${c.get("secureHeadersNonce")}">body{font:16px system-ui;background:#10141e;color:#eef2ff;margin:8vh auto;padding:20px;max-width:480px}main{background:#1c2332;border:1px solid #394154;border-radius:22px;padding:24px}h1{font-size:24px;overflow-wrap:anywhere}small{color:#acbcff}select,textarea,button{display:block;width:100%;box-sizing:border-box;font:inherit;border:1px solid #566078;border-radius:10px;padding:12px;margin:8px 0 20px;background:#10141e;color:inherit}button{background:#becaff;color:#111830;font-weight:600;cursor:pointer}</style>
 <main><small>BRAIN · SHARED TASK</small><h1></h1><form hidden><label>Status<select><option>Open</option><option>In progress</option><option>Done</option></select></label><label>Update for the owner<textarea rows="4" maxlength="1200"></textarea></label><button>Save update</button></form><p role="status">Loading…</p></main><script src="/share/app.js"></script></html>`);
      });
      app.get("/share/app.js", (c) =>
        c.body(
          `
 const el=s=>document.querySelector(s), form=el('form'), msg=el('p'), key=location.hash.slice(1);
 let version;
 async function send(change){
 el('button').disabled=true;
 try{
 const r=await fetch('/share/task',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,change})});
 if(!r.ok){form.hidden=true;msg.textContent=r.status===409?'Task changed. Reload before editing.':'Invalid or expired link.';return}
 const task=await r.json();
 el('h1').textContent=task.title; el('select').value=task.status;el('textarea').value=task.note;version=task.version;
 form.hidden=false;msg.textContent=change?'Saved · '+new Date(task.updated).toLocaleString():'Anyone with this link can update this task.';
 }catch{msg.textContent='Connection failed. Please retry.'}finally{el('button').disabled=false}
 }
 form.onsubmit=e=>{e.preventDefault();send({version,status:el('select').value,note:el('textarea').value})};
 window.onhashchange=()=>location.reload();
 send();
 `,
          200,
          { "Content-Type": "application/javascript" },
        ),
      );
      app.post("/share/task", bodyLimit({ maxSize: 16384 }), async (c) => {
        c.header("Cache-Control", "no-store");
        const parsed = guest.safeParse(await c.req.json().catch(() => null));

        if (!parsed.success) return c.body(null, 404);
        const { key, change } = parsed.data;

        const hash = tokenHash(key),
          now = Date.now();

        const where = " WHERE secret=? AND expires>?";
        const row = db.prepare("SELECT " + visible + " FROM assignments" + where).get(hash, now);

        if (!row) return c.body(null, 404);

        if (!change) return c.json(row);

        const saved = db
          .prepare(
            "UPDATE assignments SET status=?,note=?,updated=?,version=version+1" +
              where +
              " AND version=? RETURNING " +
              visible,
          )
          .get(change.status, change.note, now, hash, now, change.version);

        return saved ? c.json(saved) : c.body(null, 409);
      });
    },
  };
}
