import { readFileSync } from "fs";
import { mkdir, rm, cp } from "fs/promises";

const metadata = JSON.parse(readFileSync("./metadata.json", "utf-8"));
const UUID = metadata.uuid;
const DIST = `./dist/${UUID}`;
const INSTALL_DIR = `${process.env.HOME}/.local/share/gnome-shell/extensions/${UUID}`;

console.log(`🔨 Building ${metadata.name}...`);

// Limpar dist
await rm("./dist", { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

// Build TypeScript
console.log("📦 Transpiling TypeScript...");
const result = await Bun.build({
  entrypoints: ["./src/extension.ts"],
  outdir: DIST,
  target: "browser",
  format: "esm",
  splitting: false,
  minify: false,
  sourcemap: "inline",
  naming: "[dir]/[name].js",
  external: [
    "gi://*",
    "resource://*",
  ],
});

if (!result.success) {
  console.error("❌ Build failed:", result.logs);
  process.exit(1);
}

// Copiar metadata.json
await Bun.write(`${DIST}/metadata.json`, await Bun.file("./metadata.json").text());

// Copiar stylesheet.css se existir
try {
  await Bun.write(`${DIST}/stylesheet.css`, await Bun.file("./stylesheet.css").text());
  console.log("✅ Copied stylesheet.css");
} catch {}

// Copiar schemas se existir
try {
  await cp("./schemas", `${DIST}/schemas`, { recursive: true });
  console.log("✅ Copied schemas/");
} catch {}

// Copiar prefs.js se existir
try {
  const prefsResult = await Bun.build({
    entrypoints: ["./src/prefs.ts"],
    outdir: DIST,
    target: "browser",
    format: "esm",
    naming: "[dir]/[name].js",
    external: [
      "gi://*",
      "resource://*",
    ],
  });
  if (prefsResult.success) {
    console.log("✅ Built prefs.js");
  }
} catch {}

console.log(`✅ Build completo em ${DIST}`);

// Instalar localmente
console.log(`📥 Installing to ${INSTALL_DIR}...`);
await rm(INSTALL_DIR, { recursive: true, force: true });
await cp(DIST, INSTALL_DIR, { recursive: true });
console.log("✅ Extensão instalada!");

console.log("\n🔄 Para recarregar o GNOME Shell:");
console.log("   X11:     Alt+F2 → r → Enter");
console.log("   Wayland: Saia e entre novamente");
console.log("\nOu execute: bun reload");