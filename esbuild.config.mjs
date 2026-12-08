import esbuild from "esbuild";
import { readdirSync, readFileSync, writeFileSync } from "fs";
import process from "process";
import { AWS_NODE_PACKAGES, NODE_BUILTINS, nodeSubbundle } from "./esbuild-node-subbundle.mjs";

const prod = process.argv[2] === "production";

// 옵시디언은 플러그인 폴더의 styles.css 한 파일만 읽는다. 원본은 src/styles/ 에 나눠 두고
// 파일 이름 순서대로 그대로 이어 붙인다. CSS 는 뒤의 규칙이 앞을 덮으므로 번호가 곧 적용 순서다.
const STYLES_DIR = "src/styles";
const styleParts = readdirSync(STYLES_DIR).filter((name) => name.endsWith(".css")).sort();
if (styleParts.length === 0) throw new Error(`${STYLES_DIR} 에 CSS 파일이 없습니다`);
writeFileSync("styles.css", styleParts.map((name) => readFileSync(`${STYLES_DIR}/${name}`, "utf8")).join("\n"));

esbuild.build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...NODE_BUILTINS,
  ],
  format: "cjs",
  target: "chrome106",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  minify: prod,
  plugins: [nodeSubbundle(AWS_NODE_PACKAGES)],
}).catch(() => process.exit(1));
