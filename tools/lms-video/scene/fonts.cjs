// Builds @font-face CSS (data URIs) for the app's Google fonts from @fontsource packages (latin + latin-ext).
const fs = require("fs"), path = require("path");
const NM = process.env.FONTS_NM || path.join(__dirname, "fonts", "node_modules"); // npm i --prefix scene/fonts @fontsource/dm-sans @fontsource/manrope
const b64 = f => fs.readFileSync(f).toString("base64");
function face(family, file, weight, extra = "") {
  return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;${extra}src:url(data:font/woff2;base64,${b64(file)}) format('woff2')}`;
}
function build() {
  const out = [];
  const add = (family, pkg, slug, weights) => {
    for (const w of weights) for (const sub of ["latin", "latin-ext"]) {
      const f = path.join(NM, pkg, "files", `${slug}-${sub}-${w}-normal.woff2`);
      if (fs.existsSync(f)) out.push(face(family, f, w));
    }
  };
  add("DM Sans", "@fontsource/dm-sans", "dm-sans", [400, 500, 600, 700, 800]);
  add("Manrope", "@fontsource/manrope", "manrope", [400, 500, 600, 700, 800]);
  add("Inter", "@fontsource/inter", "inter", [400, 500, 600, 700, 800, 900]);
  for (const sub of ["latin", "latin-ext"]) {
    const f = path.join(NM, "@fontsource-variable/saira", "files", `saira-${sub}-wdth-normal.woff2`);
    if (fs.existsSync(f)) out.push(face("Saira", f, "100 900", "font-stretch:50% 125%;"));
  }
  return out.join("\n");
}
module.exports = { build };
