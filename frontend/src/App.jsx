import { useEffect, useState } from "react";
import { call } from "./api.js";

const VERSION = import.meta.env.VITE_APP_VERSION || "dev";
const ACCENT = import.meta.env.VITE_ACCENT || "#0e7c86";
const SERVICES = ["patient", "doctor", "appointment", "billing"];
const when = (iso) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

function Dashboard() {
  const [status, setStatus] = useState({});
  const [samples, setSamples] = useState([]);

  // Every 3 seconds: ask each service for its version and readiness
  useEffect(() => {
    const poll = async () => {
      const next = {};
      await Promise.all(
        SERVICES.map(async (s) => {
          let version = null;
          let ready = false;
          try { version = (await call(s, "/version")).version; } catch { /* unreachable */ }
          try { await call(s, "/ready"); ready = true; } catch { /* not ready */ }
          next[s] = { version, ready };
        })
      );
      setStatus(next);
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => clearInterval(id);
  }, []);

  // Twice a second: which version answered? (keeps the last 50 answers)
  useEffect(() => {
    const id = setInterval(async () => {
      let entry;
      try { entry = (await call("appointment", "/version")).version; } catch { entry = "error"; }
      setSamples((old) => [...old.slice(-49), entry]);
    }, 500);
    return () => clearInterval(id);
  }, []);

  const counts = samples.reduce((m, v) => ({ ...m, [v]: (m[v] || 0) + 1 }), {});

  return (
    <>
      <h2>Microservices</h2>
      <div className="grid">
        {SERVICES.map((s) => {
          const st = status[s];
          const state = !st ? "checking" : st.version === null ? "down" : st.ready ? "ready" : "notready";
          const label = { checking: "Checking…", down: "Unreachable", ready: "Ready", notready: "Not ready" }[state];
          return (
            <div className="card" key={s}>
              <div className="row">
                <strong>{s}-service</strong>
                <span className={`badge ${state}`}>{label}</span>
              </div>
              <div className="muted">version {st?.version ?? "—"}</div>
            </div>
          );
        })}
      </div>

      <h2>
        Traffic by version <span className="muted">(last {samples.length} requests to appointment-service)</span>
      </h2>
      <div className="card">
        {samples.length === 0 && <div className="muted">Collecting samples…</div>}
        {Object.entries(counts).map(([v, n]) => (
          <div className="bar-row" key={v}>
            <span className="bar-label">{v === "error" ? "errors" : `v${v}`}</span>
            <div className="bar">
              <div className={`fill ${v === "error" ? "err" : ""}`} style={{ width: `${(n / samples.length) * 100}%` }} />
            </div>
            <span className="bar-pct">{Math.round((n / samples.length) * 100)}%</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Book() {
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [slots, setSlots] = useState([]);
  const [patientId, setPatientId] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [fail, setFail] = useState(false);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);

  const loadSlots = (id) =>
    id
      ? call("doctor", `/doctors/${id}/slots?available_only=true`).then(setSlots).catch(() => setSlots([]))
      : setSlots([]);

  useEffect(() => {
    call("patient", "/patients").then(setPatients).catch(() => {});
    call("doctor", "/doctors").then(setDoctors).catch(() => {});
  }, []);

  useEffect(() => {
    setSlotId("");
    loadSlots(doctorId);
  }, [doctorId]);

  const add = (text, ok = true) => setLog((l) => [...l, { text, ok }]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setLog([]);
    try {
      const appt = await call("appointment", "/appointments", {
        method: "POST",
        body: { patient_id: +patientId, doctor_id: +doctorId, slot_id: +slotId },
      });
      add(`Slot reserved. Appointment #${appt.id} created (${appt.status}).`);
      const inv = await call("billing", "/invoices", { method: "POST", body: { appointment_id: appt.id } });
      add(`Invoice #${inv.id} created for ₹${inv.amount_inr}.`);
      try {
        await call("billing", `/invoices/${inv.id}/pay`, {
          method: "POST",
          body: { method: "UPI", simulate_failure: fail },
        });
        add("Payment succeeded. Appointment confirmed.");
      } catch (err) {
        add(err.message, false);
      }
    } catch (err) {
      add(err.message, false);
    }
    setBusy(false);
    setSlotId("");
    loadSlots(doctorId);
  }

  return (
    <div className="card">
      <form onSubmit={submit}>
        <label>
          Patient
          <select required value={patientId} onChange={(e) => setPatientId(e.target.value)}>
            <option value="">Select a patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        </label>
        <label>
          Doctor
          <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
            <option value="">Select a doctor</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>{d.full_name} ({d.specialty}, ₹{d.consultation_fee_inr})</option>
            ))}
          </select>
        </label>
        <label>
          Available slot
          <select required value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="">{doctorId ? "Select a slot" : "Choose a doctor first"}</option>
            {slots.map((s) => <option key={s.id} value={s.id}>{when(s.start_time)}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />
          Simulate a failed payment (shows the cancel-and-release chain)
        </label>
        <button className="primary" disabled={busy}>{busy ? "Working…" : "Book and pay"}</button>
      </form>
      <div className="log">
        {log.map((l, i) => <div key={i} className={l.ok ? "" : "bad"}>{l.ok ? "✓" : "✗"} {l.text}</div>)}
      </div>
    </div>
  );
}

function Appointments() {
  const [rows, setRows] = useState([]);
  const [names, setNames] = useState({ p: {}, d: {} });
  const [msg, setMsg] = useState("");

  async function load() {
    try {
      const [a, p, d] = await Promise.all([
        call("appointment", "/appointments"),
        call("patient", "/patients"),
        call("doctor", "/doctors"),
      ]);
      setRows(a.slice().reverse());
      setNames({
        p: Object.fromEntries(p.map((x) => [x.id, x.full_name])),
        d: Object.fromEntries(d.map((x) => [x.id, x.full_name])),
      });
      setMsg("");
    } catch (e) {
      setMsg(e.message);
    }
  }
  useEffect(() => { load(); }, []);

  async function cancel(id) {
    try { await call("appointment", `/appointments/${id}/cancel`, { method: "POST" }); } catch (e) { setMsg(e.message); }
    load();
  }

  return (
    <>
      <div className="row"><h2>Appointments</h2><button className="link" onClick={load}>Refresh</button></div>
      {msg && <div className="card bad-text">{msg}</div>}
      <table>
        <thead><tr><th>#</th><th>Patient</th><th>Doctor</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{names.p[r.patient_id] || r.patient_id}</td>
              <td>{names.d[r.doctor_id] || r.doctor_id}</td>
              <td><span className={`chip ${r.status}`}>{r.status.replace("_", " ")}</span></td>
              <td>{r.status !== "CANCELLED" && <button className="link" onClick={() => cancel(r.id)}>Cancel</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function App() {
  const [tab, setTab] = useState("dashboard");
  const tabs = [["dashboard", "Dashboard"], ["book", "Book appointment"], ["appointments", "Appointments"]];
  return (
    <div className="app" style={{ "--accent": ACCENT }}>
      <header>
        <div className="brand">MediSync <span className="ver">UI v{VERSION}</span></div>
        <nav>
          {tabs.map(([id, label]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
      </header>
      <main>
        {tab === "dashboard" && <Dashboard />}
        {tab === "book" && <Book />}
        {tab === "appointments" && <Appointments />}
      </main>
    </div>
  );
}