const {
  app,
  BrowserWindow,
  ipcMain,
  protocol,
  session,
  safeStorage,
  dialog,
  shell,
} = require("electron");
const path = require("node:path");
const { readFile, writeFile, rename, rm } = require("node:fs/promises");
const { openStore } = require("./store.cjs");
const config = require("./connection.json");
const origin = "openerp://desktop";
const operations = new Set([
  "screen_pin",
  "records",
  "save",
  "remove",
  "settings",
  "save_settings",
  "backup",
  "restore",
]);
protocol.registerSchemesAsPrivileged([
  {
    scheme: "openerp",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
let store, win;
function trusted(event) {
  const frame = event.senderFrame;
  if (
    !win ||
    event.sender !== win.webContents ||
    !frame ||
    frame !== win.webContents.mainFrame ||
    !frame.url.startsWith(origin + "/")
  )
    throw Error("Untrusted request");
}
const { scryptSync, randomBytes, timingSafeEqual } = require("node:crypto");
const pins = new Map();
function checkLock(b, action, p) {
  const key = b.id + "/" + b.user_id;
  const entry = pins.get(key);
  if (action === "screen_pin") {
    if (b.industry !== "Retail" || b.role !== "owner")
      throw Error("Retail owner required.");
    if (p.mode === "status")
      return { configured: !!entry, locked: !!entry?.locked };
    if (entry && p.mode === "lock") {
      entry.locked = true;
      return true;
    }
    if (!["unlock", "set", "clear"].includes(p.mode))
      throw Error("Set a PIN first.");
    if (entry) {
      if (Date.now() < entry.wait) throw Error("Try again after 30 seconds.");
      if (
        !/^\d{6}$/.test(p.current) ||
        !timingSafeEqual(scryptSync(p.current, entry.salt, 32), entry.hash)
      ) {
        if (++entry.tries >= 5) {
          entry.wait = Date.now() + 30000;
          entry.tries = 0;
        }
        throw Error("Incorrect PIN.");
      }
      entry.tries = 0;
      entry.locked = false;
    }
    if (p.mode === "set") {
      if (!/^\d{6}$/.test(p.next)) throw Error("Enter a six-digit PIN.");
      const salt = randomBytes(16);
      pins.set(key, {
        salt,
        hash: scryptSync(p.next, salt, 32),
        tries: 0,
        wait: 0,
        locked: false,
      });
    }
    if (p.mode === "clear") pins.delete(key);
    return true;
  }
  if (entry?.locked) throw Error("Unlock your workspace first.");
}

async function entitlement(id, token) {
  if (!/^[a-f0-9-]{36}$/i.test(id) || typeof token !== "string" || !token)
    throw Error("Sign in to continue.");
  const r = await fetch(config.url + "/rest/v1/rpc/desktop_entitlement", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: {
      apikey: config.key,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ workspace: id }),
  }).catch(() => {
    throw Error("Connect to the internet to verify this workspace.");
  });
  if (!r.ok)
    throw Error(
      "Unable to verify workspace access. Refresh the plan or sign in again.",
    );
  const b = await r.json();
  if (
    !b ||
    b.id !== id ||
    b.storage_mode !== "desktop" ||
    b.status !== "active" ||
    b.access_state !== "open" ||
    !["owner", "manager", "staff"].includes(b.role)
  )
    throw Error(
      "This workspace is unavailable. Check your plan and permissions.",
    );
  return b;
}
async function recordAction(event, token, action, input) {
  trusted(event);
  if (!operations.has(action) || !input) throw Error("Unsupported request");
  const id = input.business_id;
  let b = await entitlement(id, token);
  let p = { ...input };
  const answer = checkLock(b, action, p);
  if (action === "screen_pin") return answer;
  delete p.path;
  if (action === "backup" || action === "restore") {
    if (b.role !== "owner") throw Error("Owner access required");
    if (action === "backup") {
      const result = await dialog.showSaveDialog(win, {
        title: "Save encrypted workspace backup",
        defaultPath:
          "OpenERP-" + id.slice(0, 8) + "-" + Date.now() + ".erpbackup",
        filters: [{ name: "Encrypted backup", extensions: ["erpbackup"] }],
      });
      if (result.canceled) return null;
      p = { path: result.filePath };
    } else {
      const result = await dialog.showOpenDialog(win, {
        title: "Restore a backup from this Windows account",
        properties: ["openFile"],
        filters: [{ name: "Encrypted backup", extensions: ["erpbackup"] }],
      });
      if (result.canceled) return null;
      const confirm = await dialog.showMessageBox(win, {
        type: "warning",
        message: "Replace local data for " + b.name + "?",
        detail:
          "A safety backup will be made first. Only restore a trusted file from this workspace.",
        buttons: ["Cancel", "Restore"],
        defaultId: 0,
        cancelId: 0,
      });
      if (confirm.response !== 1) return null;
      p = { path: result.filePaths[0] };
    }
    if (!p.path.toLowerCase().endsWith(".erpbackup"))
      throw Error("Select an .erpbackup file.");
    b = await entitlement(id, token);
  }
  trusted(event);
  checkLock(b, action, p);
  return store.execute(b, action, p);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win) {
      win.restore();
      win.focus();
    }
  });
  app
    .whenReady()
    .then(() => {
      session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) =>
        cb(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      protocol.handle("openerp", async (request) => {
        const url = new URL(request.url);
        if (url.host !== "desktop" || request.method !== "GET")
          return new Response(null, { status: 403 });
        const asset = url.pathname.slice(1);
        const file =
          /^assets\/[a-zA-Z0-9_.-]+$/.test(asset) ||
          ["mark.svg", "devnexes.png"].includes(asset)
            ? asset
            : "index.html";
        const type = {
          html: "text/html; charset=utf-8",
          js: "text/javascript",
          css: "text/css",
          woff2: "font/woff2",
          svg: "image/svg+xml",
          png: "image/png",
        }[file.split(".").pop()];
        if (!type) return new Response(null, { status: 404 });
        try {
          const bytes = await readFile(path.join(__dirname, "web", file));
          return new Response(bytes, {
            headers: {
              "Content-Type": type,
              "X-Content-Type-Options": "nosniff",
              "Content-Security-Policy":
                "default-src 'self'; script-src 'self'; connect-src " +
                config.url +
                "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'",
            },
          });
        } catch {
          return new Response(null, { status: 404 });
        }
      });
      store = openStore(
        path.join(app.getPath("userData"), "workspaces"),
        safeStorage,
      );
      ipcMain.handle("workspace", recordAction);
      const guest=require("./guest.cjs");
      ipcMain.handle("guest-menu",async(event,enabled,token,id)=>{
        trusted(event);
        if(enabled===null)return guest.current();
        if(!enabled){guest.stop();return ""}
        const b=await entitlement(id,token);
        if(b.role!=="owner"||b.industry!=="Restaurant")throw Error("Restaurant owner required");
        return guest.start(config.url);
      });
      app.on("before-quit",guest.stop);
      const sessionFile=path.join(app.getPath("userData"),"login.v1");
      let pending=Promise.resolve();
      ipcMain.handle("saved-session",(event,action,value)=>{
        trusted(event);
        const task=pending.then(async()=>{
          if(action==="clear"){
            await rm(sessionFile,{force:true});
            await rm(sessionFile+".tmp",{force:true});
            return null;
          }
          if(action==="read"){
            try{
              const bytes=await readFile(sessionFile);
              const {result}=await safeStorage.decryptStringAsync(bytes);
              const saved=JSON.parse(result);
              return saved.origin===config.url?saved.value:null;
            }catch(e){
              if(e.code==="ENOENT")return null;
              if(e.isTemporarilyUnavailable)throw Error("Unlock Windows and retry.");
              await rm(sessionFile,{force:true});
              return null;
            }
          }
          if(action!=="write"||typeof value!=="string"||value.length>262144)
            throw Error("Invalid session.");
          const sessionData=JSON.parse(value);
          if(!sessionData.access_token||!sessionData.refresh_token||sessionData.password)
            throw Error("Invalid session.");
          if(process.platform!=="win32"||!await safeStorage.isAsyncEncryptionAvailable())
            throw Error("Windows secure storage unavailable. Turn off Stay signed in.");
          const bytes=await safeStorage.encryptStringAsync(JSON.stringify({origin:config.url,value}));
          await writeFile(sessionFile+".tmp",bytes,{mode:0o600,flush:true});
          await rename(sessionFile+".tmp",sessionFile);
          return null;
        });
        pending=task.then(()=>{},()=>{});
        return task;
      });
      ipcMain.handle("web", (event, route) => {
        trusted(event);
        if(typeof route==="string" && route.length<6000 && route.startsWith("https://wa.me/923030111550?text=")){
          const text=new URL(route).searchParams.get("text");
          if(!text)throw Error("Missing plan details");
          return shell.openExternal("https://wa.me/923030111550?text="+encodeURIComponent(text));
        }
        if (
          ![
            "/app",
            "/register",
            "/forgot-password",
            "/onboarding",
            "/app?view=email",
          ].includes(route) && !(typeof route==="string" && /^\/[a-z0-9-]{1,63}\/menu\?table=[0-9a-f-]{36}$/.test(route))
        )
          throw Error("Unknown page");
        return shell.openExternal(config.web + route);
      });
      win = new BrowserWindow({
        width: 1360,
        height: 890,
        minWidth: 780,
        minHeight: 600,
        autoHideMenuBar: true,
        backgroundColor: "#faf9f3",
        title: "OpenERP Digital",
        icon: path.join(__dirname, "icon.ico"),
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          devTools: !app.isPackaged,
        },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      win.webContents.on("will-attach-webview", (e) => e.preventDefault());
      win.on("closed", () => {
        win = null;
      });
      return win.loadURL(origin + "/login");
    })
    .catch((e) => {
      dialog.showErrorBox("OpenERP Digital", e.message);
      app.quit();
    });
  app.on("before-quit", () => store?.close());
  app.on("window-all-closed", () => app.quit());
}
