const f = v => "$ " + new Intl.NumberFormat("es-AR",{maximumFractionDigits:0}).format(Number(v)/100);
const hace = iso => { const m = Math.round((Date.now()-new Date(iso))/60000); return m < 60 ? "hace " + m + " min" : "hace " + Math.round(m/60) + " h"; };
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "\"":"&quot;", "'":"&#39;" })[char]);
const toast = t => { $("toast").textContent = t; $("toast").classList.add("on"); setTimeout(()=>$("toast").classList.remove("on"), 2200); };

const api = async (url, opt) => {
  const r = await fetch(url, { headers:{ "Content-Type":"application/json" }, ...opt });
  if (r.status === 403) location.replace("/ingresar.html");
  if (!r.ok) throw new Error((await r.json().catch(()=>({}))).error || "Error");
  return r.json();
};

let DEP = [], RET = [];

function pintarDep(){
  $("p-dep").innerHTML = DEP.length ? DEP.map(d => `
    <div class="item" id="it-${d.id}">
      <div class="ih"><div class="user">${d.usuario.nombreCompleto || d.usuario.email}<small>${d.usuario.email} · ${d.usuario.code}</small></div><span class="pill pend">Pendiente</span></div>
      <div class="amt">${f(d.montoCents)}</div>
      <div class="meta">
        <div><span>Método</span><b>${d.metodo}</b></div>
        <div><span>Referencia</span><b>${d.referencia || "—"}</b></div>
        <div><span>Recibido</span><b>${hace(d.createdAt)}</b></div>
        <div><span>Comprobante</span><b>${d.comprobante ? '<a href="'+d.comprobante+'" target="_blank" rel="noopener">Ver</a>' : "sin adjunto"}</b></div>
      </div>
      <div class="acts">
        <button class="ok" data-accion="aprobar" data-id="${d.id}">Aprobar</button>
        <button class="no" data-accion="motivo" data-id="${d.id}">Rechazar</button>
      </div>
      <div class="motivo" id="m-${d.id}">
        <input placeholder="Motivo del rechazo" data-motivo="${d.id}">
        <p>Enter para confirmar</p>
      </div>
    </div>`).join("") : '<div class="empty">No hay depósitos pendientes</div>';
  $("bDep").textContent = DEP.length; $("sDep").textContent = DEP.length;
}

function pintarRet(){
  $("p-ret").innerHTML = RET.length ? RET.map(r => `
    <div class="item" id="it-${r.id}">
      <div class="ih"><div class="user">${r.usuario.nombreCompleto || r.usuario.email}<small>${r.usuario.email} · ${r.usuario.code}</small></div><span class="pill pend">Pendiente</span></div>
      <div class="amt">${f(r.netoCents)}<small>NETO A RETIRAR</small></div>
      <div class="meta">
        <div><span>Monto solicitado</span><b>${f(r.montoCents)}</b></div>
        <div><span>Comisión ${r.montoCents > 0 ? (r.feeCents / r.montoCents * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 }) : "0"}%</span><b>${f(r.feeCents)}</b></div>
        <div><span>Solicitado</span><b>${hace(r.createdAt)}</b></div>
        <div style="grid-column:1/-1"><span>CBU destino</span><b>${r.cbu} · ${r.titular}</b></div>
      </div>
      <div class="acts">
        <button class="ok" data-accion="aprobar" data-id="${r.id}">Aprobar y marcar pagado</button>
        <button class="no" data-accion="motivo" data-id="${r.id}">Rechazar</button>
      </div>
      <div class="motivo" id="m-${r.id}">
        <input placeholder="Motivo del rechazo" data-motivo="${r.id}">
        <p>Devuelve el saldo al usuario</p>
      </div>
    </div>`).join("") : '<div class="empty">No hay retiros pendientes</div>';
  $("bRet").textContent = RET.length; $("sRet").textContent = RET.length;
}

async function cargar(){
  const [dep, retPendientes, resumen] = await Promise.all([
    api("/api/admin/depositos?estado=PENDING"),
    api("/api/admin/retiros?estado=PENDING"),
    api("/api/admin/resumen")
  ]);
  DEP = dep; RET = retPendientes;
  $("sUsuarios").textContent = resumen.usuariosRegistrados.toLocaleString("es-AR");
  pintarDep(); pintarRet();
  const ret = RET.reduce((a,r)=>a+Number(r.montoCents),0);
  $("sMonto").textContent = ret ? f(ret) : "—";
}

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-accion]"); if (!b) return;
  const id = b.dataset.id;
  if (b.dataset.accion === "motivo") return $("m-"+id).classList.toggle("on");

  b.disabled = true;
  const tipo = b.closest("#p-dep") ? "depositos" : "retiros";
  const accion = tipo === "depositos" ? "aprobar" : "aprobar";
  try {
    await api(`/api/admin/${tipo}/${id}/${accion}`, { method:"POST", body:"{}" });
    toast(tipo === "depositos" ? "Depósito acreditado" : "Retiro marcado como pagado");
  } catch (err) { toast(err.message); b.disabled = false; return; }
  document.getElementById("it-"+id)?.remove();
  cargar();
});

document.addEventListener("keydown", async e => {
  if (e.key !== "Enter" || !e.target.dataset.motivo) return;
  const id = e.target.dataset.motivo;
  const motivo = e.target.value.trim();
  if (!motivo) return toast("El motivo es obligatorio");
  const tipo = document.getElementById("it-"+id)?.closest("#p-dep") ? "depositos" : "retiros";
  await api(`/api/admin/${tipo}/${id}/rechazar`, { method:"POST", body: JSON.stringify({ motivo }) });
  toast("Solicitud rechazada · saldo reintegrado");
  document.getElementById("it-"+id)?.remove();
  cargar();
});

$("tabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll(".panel").forEach(p => p.classList.remove("on"));
  $("p-" + b.dataset.p).classList.add("on");
  if (b.dataset.p === "alq") cargarAlquileres();
  if (b.dataset.p === "usr") cargarUsuarios();
});

async function cargarAlquileres(){
  const lista = await api("/api/admin/alquileres");
  $("p-alq").innerHTML = '<div class="h"><b>Catálogo</b><span>' + lista.length + ' alquileres</span></div>' +
    lista.map(a => `<div class="row"><div><b>${a.nombre}</b><br><span style="font-size:9px;color:#6E756A">${f(a.aporteCents)} · stock ${a.stock}</span></div>
    <div class="sw ${a.activo?'on':''}" data-toggle="${a.id}"></div></div>`).join("");
}

async function cargarUsuarios(){
  const lista = await api("/api/admin/usuarios");
  $("bUsers").textContent = lista.length.toLocaleString("es-AR");
  $("p-usr").innerHTML = '<div class="h"><b>Usuarios registrados</b><span>' + lista.length.toLocaleString("es-AR") + (lista.length === 1 ? " usuario" : " usuarios") + '</span></div>' +
    (lista.length ? lista.map(u => `<div class="row"><div><b>${esc(u.nombre)}</b><br><span style="font-size:9px;color:#9A9A9A">${esc(u.email)}</span><br><span style="font-size:9px;color:#9A9A9A">Referido con: ${esc(u.codigoReferido || "Sin referido")}</span></div></div>`).join("") : '<div class="empty">Todavía no hay usuarios registrados</div>');
}

document.addEventListener("click", async e => {
  const s = e.target.closest("[data-toggle]"); if (!s) return;
  const on = !s.classList.contains("on");
  s.classList.toggle("on");
  await api(`/api/admin/alquileres/${s.dataset.toggle}`, { method:"PATCH", body: JSON.stringify({ activo: on }) });
});

$("ajuBtn").addEventListener("click", async () => {
  const identificador = $("ajuUser").value.trim(), monto = +$("ajuMonto").value, motivo = $("ajuMotivo").value.trim();
  const tipo = $("ajuTipo").value === "Acreditar" ? "CREDIT" : "DEBIT";
  if (!identificador || !monto || !motivo) return toast("Completa los campos requeridos");
  try {
    const r = await api("/api/admin/ajustes", { method:"POST", body: JSON.stringify({ identificador, monto, motivo, tipo }) });
    toast("Ajuste registrado correctamente");
    $("log").insertAdjacentHTML("afterbegin", "— " + esc(identificador) + " · " + $("ajuTipo").value + " " + f(r.ajuste.montoCents) + "<br>");
    $("ajuMonto").value = ""; $("ajuMotivo").value = "";
  } catch (err) { toast(err.message); }
});

cargar();
