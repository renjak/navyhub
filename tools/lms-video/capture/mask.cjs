// Init script for every capture page (ALNAV DMS LMS video). Runs in the browser before the app.
// - hides the DEMO banner, the Administration menu, admin/commander-only edit buttons and "Contoh" seed chips;
// - shows the signed-in demo account as a fictional officer (no Admin wording);
// - blurs the Komandan's real name wherever it appears (owner: "nama komandan samarkan").
module.exports = function maskInit() {
  const KOMANDAN = "Rudi Sulistiyanto, S.T., M.M.D.S.";
  const SWAP = [["KABUZEN", "Dimas Saputra"]];
  const css = `
    .dg-demo-banner{display:none!important}
    .dg-seed-chip{display:none!important}
    .dg-dash-edit{display:none!important}
    .dg-randu-chip,.dg-randu-badge,.dg-randu-tile,.dg-dash-alerts{display:none!important}
    .lms-blur{filter:blur(5px);user-select:none}
    .lms-hide{display:none!important}
    *{caret-color:transparent}
    ::-webkit-scrollbar{width:0!important;height:0!important}`;
  const addCss = () => { if (document.head && !document.getElementById("lms-mask")) { const s = document.createElement("style"); s.id = "lms-mask"; s.textContent = css; document.head.appendChild(s); } };
  const fixText = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const todo = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue; if (!t) continue;
      if (t.includes(KOMANDAN) && !(n.parentElement && n.parentElement.classList.contains("lms-blur"))) todo.push(n);
      for (const [a, b] of SWAP) if (n.nodeValue.includes(a)) n.nodeValue = n.nodeValue.split(a).join(b);
    }
    for (const n of todo) {
      const parts = n.nodeValue.split(KOMANDAN), frag = document.createDocumentFragment();
      parts.forEach((p, i) => { if (p) frag.appendChild(document.createTextNode(p)); if (i < parts.length - 1) { const s = document.createElement("span"); s.className = "lms-blur"; s.textContent = KOMANDAN; frag.appendChild(s); } });
      n.parentNode && n.parentNode.replaceChild(frag, n);
    }
    // Administration menu item + admin role label
    document.querySelectorAll("button, a").forEach(b => { if (/^\s*Administration/.test(b.textContent || "")) b.classList.add("lms-hide"); });
    document.querySelectorAll(".dg-user-text small").forEach(s => { if (/admin/i.test(s.textContent || "")) s.textContent = "Officer"; });
    document.querySelectorAll(".dg-avatar").forEach(a => { if ((a.textContent || "").trim() === "K") a.textContent = "DS"; });
    document.querySelectorAll('[role="group"] button').forEach(b => { if (/^\s*Komandan(\s|$)/.test(b.textContent || "")) b.classList.add("lms-hide"); });
    document.querySelectorAll('[aria-label^="Ubah nama & pangkat"]').forEach(b => { b.querySelectorAll("svg, .dg-user-edit").forEach(x => x.classList.add("lms-hide")); });
  };
  const run = () => { addCss(); if (document.body) fixText(document.body); };
  new MutationObserver(() => run()).observe(document, { subtree: true, childList: true, characterData: true });
  document.addEventListener("DOMContentLoaded", run);
  try { sessionStorage.setItem("alnav-intro-seen", "1"); } catch {}
};
