import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

const root = process.cwd();
const distDir = resolve(root, "dist");

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

const shared = {
  entryPoints: [resolve(root, "src/index.ts")],
  bundle: true,
  minify: true,
  target: ["es2020"],
  legalComments: "none",
  treeShaking: true
};

await Promise.all([
  build({
    ...shared,
    format: "esm",
    outfile: resolve(distDir, "index.mjs")
  }),
  build({
    ...shared,
    format: "cjs",
    outfile: resolve(distDir, "index.cjs")
  })
]);

const tscBin = resolve(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsc.cmd" : "tsc"
);

execFileSync(tscBin, ["--emitDeclarationOnly", "--outDir", "dist"], {
  cwd: root,
  stdio: "inherit"
});

copyFileSync(resolve(distDir, "index.d.ts"), resolve(distDir, "index.d.cts"));

for (const file of ["index.mjs", "index.cjs"]) {
  const buf = readFileSync(resolve(distDir, file));
  const gz = gzipSync(buf, { level: 9 }).length;
  const br = brotliCompressSync(buf).length;
  console.log(
    `${file}: raw=${buf.length} B | gzip=${(gz / 1024).toFixed(2)} KB | brotli=${(br / 1024).toFixed(2)} KB`
  );
}
