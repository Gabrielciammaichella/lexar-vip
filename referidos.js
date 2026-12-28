(function () {
  var REF_KEY = "lexar_ref";
  var REF_TTL = 30 * 24 * 60 * 60 * 1000;
  var fmt = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });

  function normalizar(v) { return String(v || "").trim().toUpperCase(); }
  function valido(c) { return /^[A-Z0-9]{6,12}$/.test(c); }

  function capturar() {
    var raw = new URLSearchParams(location.search).get("ref");
    if (!raw) return;
    var c = normalizar(raw);
    if (!valido(c)) return;
    try { localStorage.setItem(REF_KEY, JSON.stringify({ c: c, exp: Date.now() + REF_TTL })); } catch (e) {}
  }
  function leer() {
    try {
      var raw = localStorage.getItem(REF_KEY);
      if (!raw) return "";
      var o = JSON.parse(raw);
      if (!o || !o.c || Date.now() > o.exp) { localStorage.removeItem(REF_KEY); return ""; }
      return o.c;
    } catch (e) { return ""; }
  }
  function limpiar() { try { localStorage.removeItem(REF_KEY); } catch (e) {} }

  window.Referidos = { capturar: capturar, leer: leer, limpiar: limpiar };

  function montarCampo() {
    var block = document.getElementById("ref-block");
    var input = document.getElementById("ref");
    if (!block || !input) return;
    var pend = leer();
    if (pend) input.value = pend;
    input.addEventListener("input", function () {
      input.value = normalizar(input.value);
      input.setCustomValidity(!input.value || valido(input.value) ? "" : "El código tiene 6 a 12 caracteres.");
    });
  }

  function montarSeccion() {
    var panel = document.getElementById("referidos");
    if (!panel) return;
    var codeEl = document.getElementById("ref-code");
    var copyBtn = document.getElementById("ref-copy");
    var shareBtn = document.getElementById("ref-share");
    var list = document.getElementById("ref-list");
    var empty = document.getElementById("ref-empty");
    var stReg = document.getElementById("ref-stat-reg");
    var stAct = document.getElementById("ref-stat-act");
    var stBono = document.getElementById("ref-stat-bono");
    var codigo = "";

    function link(c) { return location.origin + "/index.html?ref=" + encodeURIComponent(c); }

    copyBtn.addEventListener("click", async function () {
      if (!codigo) return;
      try { await navigator.clipboard.writeText(codigo); }
      catch (e) {
        var t = document.createElement("textarea");
        t.value = codigo; document.body.appendChild(t); t.select();
        document.execCommand("copy"); t.remove();
      }
      copyBtn.textContent = "Copiado";
      copyBtn.classList.add("is-done");
      setTimeout(function () { copyBtn.textContent = "Copiar"; copyBtn.classList.remove("is-done"); }, 1600);
    });

    shareBtn.addEventListener("click", function () {
      if (!codigo) return;
      var msg = "Entrá a Lexarlift VIP con mi código " + codigo + ": " + link(codigo);
      window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank", "noopener");
    });

    function fila(item) {
      var li = document.createElement("li");
      var meta = document.createElement("div");
      meta.className = "ref-meta";
      var nombre = document.createElement("strong");
      nombre.className = "ref-name";
      nombre.textContent = item.nombre || "Usuario";
      var fecha = document.createElement("small");
      fecha.textContent = item.createdAt
        ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short" }).format(new Date(item.createdAt))
        : "\u2014";
      meta.append(nombre, fecha);
      li.appendChild(meta);
      if (item.bonoCents > 0) {
        var b = document.createElement("span");
        b.className = "ref-bono";
        b.textContent = "+ $ " + fmt.format(item.bonoCents / 100);
        li.appendChild(b);
      }
      var chip = document.createElement("span");
      chip.className = "ref-estado " + String(item.estado || "").toLowerCase();
      chip.textContent = item.estado || "\u2014";
      li.appendChild(chip);
      return li;
    }

    async function cargar() {
      var r = await fetch("/api/referidos");
      if (r.status === 401) { location.replace("ingresar.html?next=" + encodeURIComponent("/perfil.html")); return; }
      if (!r.ok) return;
      var data = await r.json();
      codigo = data.codigo || "";
      codeEl.textContent = codigo || "\u2014";
      stReg.textContent = data.stats.registrados;
      stAct.textContent = data.stats.activados;
      stBono.textContent = "$ " + fmt.format((data.stats.bonoCents || 0) / 100);
      list.textContent = "";
      (data.items || []).forEach(function (item) { list.appendChild(fila(item)); });
      empty.hidden = (data.items || []).length > 0;
    }

    cargar();
  }

  capturar();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { montarCampo(); montarSeccion(); });
  } else { montarCampo(); montarSeccion(); }
})();
