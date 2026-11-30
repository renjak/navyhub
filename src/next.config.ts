import type {NextConfig} from "next";

const securityHeaders = [
  { key: "X-DNS-Prefetch-Control", value: "on" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=()" },
  /* Baseline CSP that cannot break Next.js bootstrap scripts, three.js or the pdf.js worker (no script-src yet):
     no plugins, no <base> hijack, no framing, forms only to this origin. A nonce-based script-src is a later step. */
  { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" },
];

const FILE_CSP = "sandbox; default-src 'none'";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      /* Dokumen arsip demo (unggahan pengunjung dan contoh statis): CSP lebih ketat menggantikan CSP global
         (aturan yang lebih akhir menimpa kunci yang sama). Tidak ada skrip atau sumber daya lain yang boleh dimuat. */
      { source: "/api/demo/file/:path*", headers: [{ key: "Content-Security-Policy", value: FILE_CSP }] },
      { source: "/demo-docs/:path*", headers: [{ key: "Content-Security-Policy", value: FILE_CSP }] },
    ];
  },
};

export default nextConfig;
