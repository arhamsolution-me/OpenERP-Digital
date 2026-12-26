import fs from "node:fs";
import path from "node:path";
import { build, loadEnv } from "vite";
import { build as pack, Platform, Arch } from "electron-builder";
import sharp from "sharp";
import pngToIco from "png-to-ico";
const out = path.resolve(".local/windows-app"),
  web = path.join(out, "web");
const env = loadEnv("staging", process.cwd());
const url = env.VITE_SUPABASE_URL,
  key = env.VITE_SUPABASE_ANON_KEY;
const portal = process.env.ERP_WEB_ORIGIN || "http://127.0.0.1:5182";
if (
  !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ||
  !key ||
  (!key.startsWith("sb_publishable_") &&
    JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role !== "anon")
)
  throw Error("Missing public Supabase configuration");
if (
  new URL(portal).origin !== portal ||
  (!portal.startsWith("https://") && portal !== "http://127.0.0.1:5182")
)
  throw Error("Invalid web origin");
fs.mkdirSync(out, { recursive: true });
await build({
  define: {"import.meta.env.VITE_MENU_ORIGIN": JSON.stringify(portal)},
  mode: "staging",
  publicDir: false,
  build: { outDir: web, emptyOutDir: true },
});
await build({mode:"staging",publicDir:false,build:{outDir:path.join(out,"guest"),emptyOutDir:true,rollupOptions:{input:path.resolve("guest.html")}}});
for (const file of ["main.cjs", "preload.cjs", "store.cjs","guest.cjs"])
  fs.copyFileSync("desktop/" + file, path.join(out, file));
fs.copyFileSync("public/mark.svg", path.join(web, "mark.svg"));
fs.writeFileSync(
  path.join(out, "connection.json"),
  JSON.stringify({ url, key, web: portal }),
);
const version = JSON.parse(fs.readFileSync("package.json")).version;
fs.writeFileSync(
  path.join(out, "package.json"),
  JSON.stringify({
    name: "openerp-digital",
    productName: "OpenERP Digital",
    description: "OpenERP Digital for Windows",
    author: "Devnexes Digital Solutions",
    version,
    main: "main.cjs",
  }),
);
const icon = path.join(out, "icon.ico");
const png = await sharp("public/mark.svg", { density: 720 })
  .resize(256, 256)
  .png()
  .toBuffer();
fs.writeFileSync(icon, await pngToIco(png));
if (!process.argv.includes("--prepare")) {
  const name = "OpenERP-Digital-Setup.exe";
  fs.mkdirSync(path.join(out, "node_modules"), { recursive: true });
  const release = path.resolve(".local/windows-release");
  await pack({
    targets: Platform.WINDOWS.createTarget(["nsis"], Arch.x64),
    publish: "never",
    config: {
      publish: [{ provider: "generic", url: portal + "/downloads/" }],
      appId: "com.devnexes.openerpdigital",
      productName: "OpenERP Digital",
      directories: { app: out, output: release },
      electronVersion: JSON.parse(
        fs.readFileSync("node_modules/electron/package.json"),
      ).version,
      electronDist: path.resolve("node_modules/electron/dist"),
      npmRebuild: false,
      asar: true,
      files: [
        "!node_modules/**/*",
        "main.cjs",
        "store.cjs",
        "preload.cjs",
        "web/**/*",
        "guest/**/*",
        "guest.cjs",
        "icon.ico",
        "connection.json",
      ],
      win: { icon },
      nsis: {
        artifactName: name,
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        allowToChangeInstallationDirectory: true,
        createDesktopShortcut: true,
        installerIcon: icon,
        uninstallerIcon: icon,
        deleteAppDataOnUninstall: false,
      },
    },
  });
  fs.mkdirSync("public/downloads", { recursive: true });
  fs.copyFileSync(path.join(release, name), "public/downloads/" + name);
}

