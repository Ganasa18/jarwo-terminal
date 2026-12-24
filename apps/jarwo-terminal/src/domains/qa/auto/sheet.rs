//! The report as a page the owner opens in a browser (laporan.html), with its
//! pictures. Everything written here may come from the page tested: it is
//! escaped, and the page itself may run no script and load nothing but pictures.

use super::check::Verdict;
use super::report::Report;
use super::walk::Outcome;

const LOOK: &str = "\
:root{color-scheme:light dark;--ink:#1b1b1f;--dim:#63636e;--line:#dcdce2;--bg:#fafafb;--card:#fff;--ok:#1c7a45;--bad:#b3261e;--wait:#7a5b00}\
@media(prefers-color-scheme:dark){:root{--ink:#ececf1;--dim:#a0a0ab;--line:#33333b;--bg:#121215;--card:#1a1a1f;--ok:#6fcf97;--bad:#ff8a80;--wait:#e6c15a}}\
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,sans-serif}\
main{max-width:980px;margin:0 auto;padding:32px 20px 64px}h1{font-size:24px;margin:0 0 6px;text-wrap:balance}h2{font-size:18px;margin:36px 0 12px}h3{font-size:16px;margin:0 0 6px}\
p{margin:0 0 6px}section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin:0 0 14px;overflow-wrap:anywhere}\
.dim{color:var(--dim)}.ok{color:var(--ok)}.bad{color:var(--bad)}.wait{color:var(--wait)}\
dl{display:grid;grid-template-columns:minmax(90px,170px) minmax(0,1fr);gap:4px 14px;margin:8px 0}dt{color:var(--dim)}dd{margin:0}\
.pics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px;margin-top:12px}.pics img{width:100%;max-height:420px;object-fit:contain;object-position:left top;border:1px solid var(--line);border-radius:6px;display:block}\
details{margin-top:10px}summary{cursor:pointer}ol,ul{margin:6px 0;padding-left:22px}table{border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:4px 16px 4px 0;text-align:left;border-bottom:1px solid var(--line)}.wide{overflow-x:auto}";

fn esc(t: &str) -> String {
    t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

fn word(o: Outcome) -> (&'static str, &'static str) {
    match o {
        Outcome::PASS => ("ok", "lulus"),
        Outcome::FAIL => ("bad", "gagal"),
        Outcome::BLOCKED => ("wait", "terhalang"),
        Outcome::INCONCLUSIVE => ("wait", "tidak pasti"),
        Outcome::TIMEOUT => ("wait", "waktu habis"),
        Outcome::CANCELLED => ("wait", "dihentikan"),
    }
}

fn pictures(files: &[String]) -> String {
    if files.is_empty() { return String::new(); }
    let all: String = files.iter().map(|f| format!("<a href=\"{0}\"><img loading=\"lazy\" src=\"{0}\" alt=\"{0}\"></a>", esc(f))).collect();
    format!("<div class=\"pics\">{all}</div>")
}

pub fn html(r: &Report) -> String {
    let all = [Outcome::PASS, Outcome::FAIL, Outcome::BLOCKED, Outcome::INCONCLUSIVE, Outcome::TIMEOUT, Outcome::CANCELLED];
    let sums: Vec<String> = all.into_iter().filter_map(|o| {
        let n = r.skenario.iter().filter(|s| s.hasil == o).count();
        (n > 0).then(|| format!("<b class=\"{}\">{n} {}</b>", word(o).0, word(o).1))
    }).collect();
    let mut b = format!("<h1>{}</h1><p class=\"dim\">{}{}</p><p>{} · {:.1} detik · {} pertanyaan ke Jev · ${:.5}</p>",
        esc(&r.tujuan), esc(&r.url), if r.versi.is_empty() { String::new() } else { format!(" · versi {}", esc(&r.versi)) }, sums.join(" · "), r.ms as f64 / 1000.0, r.terpakai.tanya, r.terpakai.biaya);
    if !r.cacat.is_empty() { b += "<h2>Cacat</h2>"; }
    for d in &r.cacat {
        let again = match d.terulang { Some(true) => "terjadi lagi", Some(false) => "tidak terjadi lagi", None => "tidak dicoba" };
        let steps: String = d.langkah.iter().map(|l| format!("<li>{}</li>", esc(l))).collect();
        b += &format!("<section><h3 class=\"bad\">{}</h3><dl><dt>Tingkat</dt><dd>{}</dd><dt>Seharusnya</dt><dd>{}</dd><dt>Terlihat</dt><dd>{}</dd><dt>Diulang, data baru</dt><dd>{again}</dd><dt>Skenario</dt><dd>{}</dd></dl><details><summary>Langkah untuk mengulang</summary><ol>{steps}</ol></details>{}</section>",
            esc(&d.judul), d.parah, esc(&d.harapan), esc(&d.terlihat), esc(&d.skenario.join(", ")), pictures(&d.bukti));
    }
    b += "<h2>Skenario</h2>";
    for s in &r.skenario {
        let (tone, said) = word(s.hasil);
        let checks: String = s.periksa.iter().map(|c| {
            let (tone, said, seen) = match &c.hasil { Verdict::Ya(t) => ("ok", "terbukti", t), Verdict::Tidak(t) => ("bad", "tidak sesuai", t), Verdict::TakTerlihat(t) => ("wait", "tidak terlihat", t) };
            format!("<li><b class=\"{tone}\">{said}</b> {} <span class=\"dim\">· seharusnya {} · {}</span></li>", esc(&c.nama), esc(&c.harapan), esc(seen))
        }).collect();
        let steps: String = s.langkah.iter().map(|d| format!("<li>{} <span class=\"dim\">· {}</span></li>", esc(&d.aksi), esc(&d.oleh))).collect();
        b += &format!("<section><h3>{} <span class=\"{tone}\">· {said}</span></h3><p class=\"dim\">{}</p><ul>{checks}</ul>", esc(&s.nama), esc(&s.pesan));
        if !s.langkah.is_empty() { b += &format!("<details><summary>{} langkah dan gambarnya</summary><ol>{steps}</ol>{}</details>", s.langkah.len(), pictures(&s.gambar)); }
        b += "</section>";
    }
    if !r.asumsi.is_empty() {
        b += &format!("<h2>Asumsi, belum dikonfirmasi</h2><ul>{}</ul>", r.asumsi.iter().map(|a| format!("<li>{}</li>", esc(a))).collect::<String>());
    }
    let times: String = r.waktu.iter().map(|(k, v)| format!("<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>", esc(k), v["n"], v["p50"], v["p95"], v["p99"])).collect();
    b += &format!("<h2>Waktu per tahap (ms)</h2><div class=\"wide\"><table><tr><th>Tahap</th><th>Jumlah</th><th>p50</th><th>p95</th><th>p99</th></tr>{times}</table></div>");
    format!("<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src file:; style-src 'unsafe-inline'\"><meta name=\"viewport\" content=\"width=device-width\"><title>{}</title><style>{LOOK}</style></head><body><main>{b}</main></body></html>\n", esc(&r.tujuan))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_page_says_is_text_never_markup() {
        assert_eq!(esc("<img src=x onerror='a()'>&\""), "&lt;img src=x onerror=&#39;a()&#39;&gt;&amp;&quot;");
        assert!(!pictures(&["a\"><script>.jpg".into()]).contains("<script>"));
    }
}
