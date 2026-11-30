import { useEffect, useState } from "react";
import { call } from "./api.js";

const VERSION = import.meta.env.VITE_APP_VERSION || "2.2.0";
const ACCENT = import.meta.env.VITE_ACCENT || "#0e7c86";
const SERVICES = [
  { key: "patient", name: "patient-service", port: "8000", db: "patients_db", desc: "Patient registry & duplicate prevention" },
  { key: "doctor", name: "doctor-service", port: "8000", db: "doctors_db", desc: "Physician roster & atomic slot locking" },
  { key: "appointment", name: "appointment-service", port: "8000", db: "appointments_db", desc: "Booking orchestrator & saga state log" },
  { key: "billing", name: "billing-service", port: "8000", db: "billing_db", desc: "Invoicing, payments & compensation trigger" },
];

const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

const txnRef = (invId) => `TXN-MS-${String(invId).padStart(5, "0")}-IN`;

function InvoiceDocument({ invoice, patient, doctor, slot, onClose }) {
  if (!invoice) return null;
  const isPaid = invoice.status === "PAID";
  return (
    <div className="receipt">
      <div className="receipt-head">
        <div>
          <strong style={{ fontSize: 16 }}>MEDISYNC MULTI-SPECIALITY HOSPITAL</strong>
          <div className="muted">14 Healthcare Avenue, Bengaluru, KA 560001 • Reg: KA-BLR-HOSP-2026</div>
          <div className="muted">GSTIN: 29AABCM4821R1Z5 • SAC Code: 999312 (Outpatient Clinical Services)</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <span className={`chip ${invoice.status}`}>{invoice.status}</span>
          <div className="muted" style={{ marginTop: 4 }}>Invoice #: <strong>INV-2026-{String(invoice.id).padStart(4, "0")}</strong></div>
          <div className="muted">Appointment #: <strong>APT-{String(invoice.appointment_id).padStart(4, "0")}</strong></div>
        </div>
      </div>

      <div className="form-row" style={{ marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid var(--line)" }}>
        <div>
          <div className="muted">BILLED TO (PATIENT)</div>
          <div><strong>{patient?.full_name || `Patient #${invoice.patient_id}`}</strong></div>
          <div className="muted">{patient?.email || "—"} {patient?.phone ? `• ${patient.phone}` : ""}</div>
          {patient?.date_of_birth && <div className="muted">DOB: {patient.date_of_birth}</div>}
        </div>
        <div>
          <div className="muted">CONSULTING PHYSICIAN</div>
          <div><strong>{doctor?.full_name || `Doctor #${invoice.doctor_id}`}</strong></div>
          <div className="muted">Department: {doctor?.specialty || "General OPD"}</div>
          {slot && <div className="muted">Slot: {fmtDateTime(slot.start_time)}</div>}
        </div>
      </div>

      <div className="receipt-line">
        <span>1. Specialist Outpatient Consultation ({doctor?.specialty || "OPD"})</span>
        <span>₹{invoice.amount_inr}.00</span>
      </div>
      <div className="receipt-line">
        <span>2. Digital Health Record & Registration Fee</span>
        <span>₹0.00</span>
      </div>
      <div className="receipt-line muted">
        <span>CGST (0% — Healthcare Services Exempt under Notification 12/2017)</span>
        <span>₹0.00</span>
      </div>
      <div className="receipt-line muted">
        <span>SGST (0% — Healthcare Services Exempt)</span>
        <span>₹0.00</span>
      </div>

      <div className="receipt-total">
        <span>Grand Total ({isPaid ? `Paid via ${invoice.payment_method}` : "Amount Due"})</span>
        <span>₹{invoice.amount_inr}.00</span>
      </div>

      <div className="row muted" style={{ marginTop: 8 }}>
        <span>Payment Ref: {isPaid ? txnRef(invoice.id) : "UNSETTLED / FAILED"}</span>
        <span>Generated: {new Date().toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>
      </div>

      <div className="row no-print" style={{ marginTop: 12 }}>
        <button type="button" className="secondary" onClick={() => window.print()}>
          Print / Save PDF Invoice
        </button>
        {onClose && (
          <button type="button" className="link" onClick={onClose}>
            Close Preview
          </button>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. PATIENT BOOKING & REGISTRATION PORTAL                                   */
/* -------------------------------------------------------------------------- */
function PatientPortal() {
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [slots, setSlots] = useState([]);
  const [specialtyFilter, setSpecialtyFilter] = useState("ALL");

  const [patientId, setPatientId] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [payMethod, setPayMethod] = useState("UPI");
  const [fail, setFail] = useState(false);

  const [log, setLog] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);

  // New Patient Registration state
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newDob, setNewDob] = useState("");
  const [regMsg, setRegMsg] = useState(null);

  const refreshPeople = () => {
    call("patient", "/patients").then(setPatients).catch(() => {});
    call("doctor", "/doctors").then(setDoctors).catch(() => {});
  };

  const loadSlots = (id) =>
    id
      ? call("doctor", `/doctors/${id}/slots`).then(setSlots).catch(() => setSlots([]))
      : setSlots([]);

  useEffect(() => {
    refreshPeople();
  }, []);

  useEffect(() => {
    setSlotId("");
    loadSlots(doctorId);
  }, [doctorId]);

  const specialties = ["ALL", ...new Set(doctors.map((d) => d.specialty))];
  const visibleDoctors =
    specialtyFilter === "ALL" ? doctors : doctors.filter((d) => d.specialty === specialtyFilter);
  const openSlots = slots.filter((s) => !s.is_booked);

  const addLog = (text, ok = true) => setLog((l) => [...l, { text, ok }]);

  async function handleBook(e) {
    e.preventDefault();
    setBusy(true);
    setLog([]);
    setReceipt(null);
    const patient = patients.find((p) => p.id === +patientId);
    const doctor = doctors.find((d) => d.id === +doctorId);
    const slot = slots.find((s) => s.id === +slotId);

    try {
      const appt = await call("appointment", "/appointments", {
        method: "POST",
        body: { patient_id: +patientId, doctor_id: +doctorId, slot_id: +slotId },
      });
      addLog(`Slot locked in doctor-service. Appointment #${appt.id} created (${appt.status}).`);

      const inv = await call("billing", "/invoices", {
        method: "POST",
        body: { appointment_id: appt.id },
      });
      addLog(`Tax Invoice #INV-2026-${String(inv.id).padStart(4, "0")} generated for ₹${inv.amount_inr}.`);

      try {
        const paidInv = await call("billing", `/invoices/${inv.id}/pay`, {
          method: "POST",
          body: { method: payMethod, simulate_failure: fail },
        });
        addLog(`Payment via ${payMethod} settled (${txnRef(paidInv.id)}). Appointment #${appt.id} CONFIRMED.`);
        setReceipt({ invoice: paidInv, patient, doctor, slot });
      } catch (err) {
        addLog(err.message, false);
      }
    } catch (err) {
      addLog(err.message, false);
    }
    setBusy(false);
    setSlotId("");
    loadSlots(doctorId);
  }

  async function handleRegisterPatient(e) {
    e.preventDefault();
    setRegMsg(null);

    const normEmail = newEmail.trim().toLowerCase();
    const normPhone = newPhone.trim();
    const dupEmail = patients.find((p) => p.email.toLowerCase() === normEmail);
    if (dupEmail) {
      setRegMsg({ ok: false, text: `Duplicate blocked: ${dupEmail.full_name} is already registered with ${dupEmail.email}.` });
      return;
    }
    if (normPhone && patients.some((p) => (p.phone || "").trim() === normPhone)) {
      setRegMsg({ ok: false, text: `Duplicate blocked: phone number ${normPhone} is already registered.` });
      return;
    }

    try {
      const created = await call("patient", "/patients", {
        method: "POST",
        body: {
          full_name: newName.trim(),
          email: normEmail,
          phone: normPhone,
          date_of_birth: newDob,
        },
      });
      setRegMsg({ ok: true, text: `Registered ${created.full_name} (Patient ID #${created.id}) and selected for booking.` });
      setNewName("");
      setNewEmail("");
      setNewPhone("");
      setNewDob("");
      refreshPeople();
      setPatientId(String(created.id));
    } catch (err) {
      setRegMsg({ ok: false, text: err.message });
    }
  }

  return (
    <div className="two-col">
      <div>
        <div className="card">
          <h2>Book Outpatient Consultation</h2>
          <div className="pill-tabs">
            {specialties.map((sp) => (
              <button
                type="button"
                key={sp}
                className={`pill ${specialtyFilter === sp ? "active" : ""}`}
                onClick={() => {
                  setSpecialtyFilter(sp);
                  setDoctorId("");
                }}
              >
                {sp}
              </button>
            ))}
          </div>

          <form onSubmit={handleBook}>
            <label>
              1. Select Patient
              <select required value={patientId} onChange={(e) => setPatientId(e.target.value)}>
                <option value="">Choose registered patient…</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.id} — {p.full_name} ({p.email})
                  </option>
                ))}
              </select>
            </label>

            <label>
              2. Lookup Consulting Doctor
              <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">Choose doctor by specialty…</option>
                {visibleDoctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} — {d.specialty} (Fee: ₹{d.consultation_fee_inr})
                  </option>
                ))}
              </select>
            </label>

            {doctorId && (
              <div>
                <div className="muted" style={{ marginBottom: 6 }}>
                  Doctor Availability Lookup ({openSlots.length} open of {slots.length} total slots):
                </div>
                <div className="pill-tabs">
                  {slots.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      disabled={s.is_booked}
                      className={`pill ${String(slotId) === String(s.id) ? "active" : ""}`}
                      style={s.is_booked ? { opacity: 0.45, textDecoration: "line-through", cursor: "not-allowed" } : {}}
                      onClick={() => setSlotId(String(s.id))}
                    >
                      {fmtDateTime(s.start_time)} {s.is_booked ? "(Booked)" : ""}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="form-row">
              <label>
                3. Selected Time Slot
                <select required value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                  <option value="">{doctorId ? `${openSlots.length} open slot(s)` : "Choose doctor first"}</option>
                  {openSlots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {fmtDateTime(s.start_time)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                4. Payment Method
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="UPI">UPI (GPay / PhonePe / BHIM)</option>
                  <option value="CARD">Credit / Debit Card</option>
                  <option value="NETBANKING">NetBanking</option>
                  <option value="CASH">Hospital Counter Cash</option>
                </select>
              </label>
            </div>

            <label className="check">
              <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />
              Simulate payment failure (demonstrates automatic appointment cancel & slot release)
            </label>

            <button className="primary" disabled={busy}>
              {busy ? "Processing Booking & Payment…" : "Confirm Booking & Pay"}
            </button>
          </form>

          {log.length > 0 && (
            <div className="log">
              {log.map((l, i) => (
                <div key={i} className={l.ok ? "" : "bad"}>
                  {l.ok ? "✓" : "✗"} {l.text}
                </div>
              ))}
            </div>
          )}

          {receipt && (
            <InvoiceDocument
              invoice={receipt.invoice}
              patient={receipt.patient}
              doctor={receipt.doctor}
              slot={receipt.slot}
            />
          )}
        </div>
      </div>

      <div>
        <div className="card">
          <h2>Register New Patient</h2>
          <div className="muted" style={{ marginBottom: 10 }}>
            Duplicate email addresses and phone numbers are automatically rejected.
          </div>
          <form onSubmit={handleRegisterPatient}>
            <label>
              Full Name
              <input required placeholder="e.g., Rohan Verma" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </label>
            <label>
              Email Address (Unique ID)
              <input required type="email" placeholder="rohan@example.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
            </label>
            <div className="form-row">
              <label>
                Phone Number
                <input required placeholder="+91 98765 43210" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
              </label>
              <label>
                Date of Birth
                <input required type="date" value={newDob} onChange={(e) => setNewDob(e.target.value)} />
              </label>
            </div>
            <button className="secondary" type="submit">Register Patient</button>
          </form>
          {regMsg && (
            <div style={{ marginTop: 10 }} className={regMsg.ok ? "ok-text" : "bad-text"}>
              {regMsg.text}
            </div>
          )}
        </div>

        <div className="card">
          <h3>Registered Patients Directory ({patients.length})</h3>
          <table>
            <thead>
              <tr><th>ID</th><th>Name</th><th>Contact & DOB</th></tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td>#{p.id}</td>
                  <td><strong>{p.full_name}</strong></td>
                  <td className="muted">
                    {p.email}
                    {p.phone ? ` • ${p.phone}` : ""}
                    {p.date_of_birth ? ` • DOB: ${p.date_of_birth}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. DOCTOR SCHEDULE & ROSTER VIEW                                           */
/* -------------------------------------------------------------------------- */
function DoctorSchedule() {
  const [doctors, setDoctors] = useState([]);
  const [selectedDocId, setSelectedDocId] = useState("");
  const [slots, setSlots] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState({});

  const [slotDateTime, setSlotDateTime] = useState("");
  const [slotMsg, setSlotMsg] = useState(null);

  const [docName, setDocName] = useState("");
  const [docSpec, setDocSpec] = useState("");
  const [docFee, setDocFee] = useState("700");
  const [docMsg, setDocMsg] = useState(null);

  async function loadAll(preserveDocId) {
    const [docs, appts, pats] = await Promise.all([
      call("doctor", "/doctors").catch(() => []),
      call("appointment", "/appointments").catch(() => []),
      call("patient", "/patients").catch(() => []),
    ]);
    setDoctors(docs);
    setAppointments(appts);
    setPatients(Object.fromEntries(pats.map((p) => [p.id, p])));

    const activeId = preserveDocId || selectedDocId || (docs[0] ? String(docs[0].id) : "");
    setSelectedDocId(activeId);
    if (activeId) {
      const s = await call("doctor", `/doctors/${activeId}/slots`).catch(() => []);
      setSlots(s);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function selectDoctor(id) {
    setSelectedDocId(id);
    setSlotMsg(null);
    if (!id) return setSlots([]);
    const s = await call("doctor", `/doctors/${id}/slots`).catch(() => []);
    setSlots(s);
  }

  async function handleAddSlot(e) {
    e.preventDefault();
    setSlotMsg(null);
    try {
      const iso = new Date(slotDateTime).toISOString();
      await call("doctor", `/doctors/${selectedDocId}/slots`, {
        method: "POST",
        body: { start_time: iso },
      });
      setSlotMsg({ ok: true, text: "Consultation slot published to schedule." });
      setSlotDateTime("");
      selectDoctor(selectedDocId);
    } catch (err) {
      setSlotMsg({ ok: false, text: err.message });
    }
  }

  async function handleAddDoctor(e) {
    e.preventDefault();
    setDocMsg(null);
    try {
      const created = await call("doctor", "/doctors", {
        method: "POST",
        body: { full_name: docName.trim(), specialty: docSpec.trim(), consultation_fee_inr: +docFee },
      });
      setDocMsg({ ok: true, text: `Onboarded ${created.full_name} (${created.specialty})` });
      setDocName("");
      setDocSpec("");
      loadAll(String(created.id));
    } catch (err) {
      setDocMsg({ ok: false, text: err.message });
    }
  }

  const activeDoc = doctors.find((d) => String(d.id) === String(selectedDocId));
  const activeApptBySlot = Object.fromEntries(
    appointments.filter((a) => a.status !== "CANCELLED").map((a) => [a.slot_id, a])
  );

  return (
    <div className="two-col">
      <div>
        <div className="card">
          <div className="row">
            <h2>Doctor Schedule & Slot Lookup</h2>
            <button className="link teal" onClick={() => loadAll(selectedDocId)}>Refresh</button>
          </div>

          <div className="pill-tabs">
            {doctors.map((d) => (
              <button
                key={d.id}
                className={`pill ${String(d.id) === String(selectedDocId) ? "active" : ""}`}
                onClick={() => selectDoctor(String(d.id))}
              >
                {d.full_name} ({d.specialty})
              </button>
            ))}
          </div>

          {activeDoc && (
            <div className="muted" style={{ marginBottom: 12 }}>
              Consultation Fee: <strong>₹{activeDoc.consultation_fee_inr}</strong> • Total Slots: {slots.length} • Booked: {slots.filter((s) => s.is_booked).length}
            </div>
          )}

          {slots.length === 0 ? (
            <div className="muted">No slots scheduled for this doctor yet.</div>
          ) : (
            <div className="slot-grid">
              {slots.map((s) => {
                const appt = activeApptBySlot[s.id];
                const pat = appt ? patients[appt.patient_id] : null;
                return (
                  <div key={s.id} className={`slot-card ${s.is_booked ? "booked" : ""}`}>
                    <div className="row">
                      <strong>{fmtDateTime(s.start_time)}</strong>
                      <span className={`chip ${s.is_booked ? "BOOKED" : "OPEN"}`}>
                        {s.is_booked ? "BOOKED" : "OPEN"}
                      </span>
                    </div>
                    <div className="muted" style={{ marginTop: 6 }}>
                      {s.is_booked
                        ? pat
                          ? `Patient: ${pat.full_name} (APT-${String(appt.id).padStart(4, "0")} • ${appt.status})`
                          : "Reserved"
                        : "Open for patient booking"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div>
        <div className="card">
          <h3>Publish Availability Slot</h3>
          <form onSubmit={handleAddSlot}>
            <label>
              Date & Time ({activeDoc?.full_name || "Select doctor"})
              <input
                required
                type="datetime-local"
                value={slotDateTime}
                onChange={(e) => setSlotDateTime(e.target.value)}
              />
            </label>
            <button className="primary" disabled={!selectedDocId}>Add Slot to Schedule</button>
          </form>
          {slotMsg && (
            <div style={{ marginTop: 8 }} className={slotMsg.ok ? "ok-text" : "bad-text"}>
              {slotMsg.text}
            </div>
          )}
        </div>

        <div className="card">
          <h3>Onboard New Doctor</h3>
          <form onSubmit={handleAddDoctor}>
            <label>
              Doctor Name
              <input required placeholder="Dr. Kavita Menon" value={docName} onChange={(e) => setDocName(e.target.value)} />
            </label>
            <div className="form-row">
              <label>
                Specialty
                <input required placeholder="Dermatology" value={docSpec} onChange={(e) => setDocSpec(e.target.value)} />
              </label>
              <label>
                Fee (INR)
                <input required type="number" min="0" max="10000" value={docFee} onChange={(e) => setDocFee(e.target.value)} />
              </label>
            </div>
            <button className="secondary">Add Doctor</button>
          </form>
          {docMsg && (
            <div style={{ marginTop: 8 }} className={docMsg.ok ? "ok-text" : "bad-text"}>
              {docMsg.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. BILLING & INVOICES LEDGER                                               */
/* -------------------------------------------------------------------------- */
function BillingInvoices() {
  const [invoices, setInvoices] = useState([]);
  const [people, setPeople] = useState({ p: {}, d: {} });
  const [selectedInv, setSelectedInv] = useState(null);
  const [msg, setMsg] = useState("");

  async function load() {
    try {
      const [invs, p, d] = await Promise.all([
        call("billing", "/invoices"),
        call("patient", "/patients").catch(() => []),
        call("doctor", "/doctors").catch(() => []),
      ]);
      setInvoices(invs.slice().reverse());
      setPeople({
        p: Object.fromEntries(p.map((x) => [x.id, x])),
        d: Object.fromEntries(d.map((x) => [x.id, x])),
      });
      setMsg("");
    } catch (e) {
      setMsg(e.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function retryPay(id) {
    try {
      await call("billing", `/invoices/${id}/pay`, {
        method: "POST",
        body: { method: "UPI", simulate_failure: false },
      });
      load();
    } catch (e) {
      setMsg(e.message);
    }
  }

  const paidTotal = invoices.filter((i) => i.status === "PAID").reduce((s, i) => s + i.amount_inr, 0);

  return (
    <>
      <div className="kpi-grid">
        <div className="kpi">
          <div className="label">Total Invoices</div>
          <div className="val">{invoices.length}</div>
        </div>
        <div className="kpi">
          <div className="label">Paid Invoices</div>
          <div className="val">{invoices.filter((i) => i.status === "PAID").length}</div>
        </div>
        <div className="kpi">
          <div className="label">Collected Revenue</div>
          <div className="val">₹{paidTotal.toLocaleString("en-IN")}</div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 10 }}>
        <h2>Billing & Tax Invoices Ledger</h2>
        <button className="link teal" onClick={load}>Refresh</button>
      </div>
      {msg && <div className="card bad-text">{msg}</div>}

      <table>
        <thead>
          <tr>
            <th>Invoice #</th>
            <th>Appt #</th>
            <th>Patient</th>
            <th>Doctor</th>
            <th>Amount</th>
            <th>Payment Ref</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((inv) => (
            <tr key={inv.id}>
              <td><strong>INV-2026-{String(inv.id).padStart(4, "0")}</strong></td>
              <td>APT-{String(inv.appointment_id).padStart(4, "0")}</td>
              <td>{people.p[inv.patient_id]?.full_name || `Patient #${inv.patient_id}`}</td>
              <td>{people.d[inv.doctor_id]?.full_name || `Doctor #${inv.doctor_id}`}</td>
              <td><strong>₹{inv.amount_inr}.00</strong></td>
              <td className="muted">{inv.status === "PAID" ? `${inv.payment_method} • ${txnRef(inv.id)}` : "—"}</td>
              <td><span className={`chip ${inv.status}`}>{inv.status}</span></td>
              <td>
                <button className="link teal" onClick={() => setSelectedInv(inv)}>View Invoice</button>
                {inv.status === "PENDING" && (
                  <button className="link teal" onClick={() => retryPay(inv.id)}>Pay Now</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {selectedInv && (
        <div className="card" style={{ marginTop: 18 }}>
          <InvoiceDocument
            invoice={selectedInv}
            patient={people.p[selectedInv.patient_id]}
            doctor={people.d[selectedInv.doctor_id]}
            onClose={() => setSelectedInv(null)}
          />
        </div>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. APPOINTMENTS & SAGA EVENT LOG                                           */
/* -------------------------------------------------------------------------- */
function Appointments() {
  const [rows, setRows] = useState([]);
  const [names, setNames] = useState({ p: {}, d: {} });
  const [events, setEvents] = useState(null);
  const [msg, setMsg] = useState("");

  async function load() {
    try {
      const [a, p, d] = await Promise.all([
        call("appointment", "/appointments"),
        call("patient", "/patients").catch(() => []),
        call("doctor", "/doctors").catch(() => []),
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

  useEffect(() => {
    load();
  }, []);

  async function cancel(id) {
    try {
      await call("appointment", `/appointments/${id}/cancel`, { method: "POST" });
    } catch (e) {
      setMsg(e.message);
    }
    load();
  }

  async function viewEvents(id) {
    try {
      const ev = await call("appointment", `/appointments/${id}/events`);
      setEvents({ id, list: ev });
    } catch (e) {
      setMsg(e.message);
    }
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <h2>Appointments Registry</h2>
        <button className="link teal" onClick={load}>Refresh</button>
      </div>
      {msg && <div className="card bad-text">{msg}</div>}
      <table>
        <thead>
          <tr><th>Appt #</th><th>Patient</th><th>Doctor</th><th>Slot ID</th><th>Status</th><th>Actions</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><strong>APT-{String(r.id).padStart(4, "0")}</strong></td>
              <td>{names.p[r.patient_id] || r.patient_id}</td>
              <td>{names.d[r.doctor_id] || r.doctor_id}</td>
              <td>Slot #{r.slot_id}</td>
              <td><span className={`chip ${r.status}`}>{r.status.replace("_", " ")}</span></td>
              <td>
                <button className="link teal" onClick={() => viewEvents(r.id)}>Audit Log</button>
                {r.status !== "CANCELLED" && (
                  <button className="link" onClick={() => cancel(r.id)}>Cancel</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {events && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row">
            <h3>Saga State Transitions — APT-{String(events.id).padStart(4, "0")}</h3>
            <button className="link" onClick={() => setEvents(null)}>Close</button>
          </div>
          <div className="log">
            {events.list.map((ev) => (
              <div key={ev.id}>
                <strong>{ev.event_type}</strong> <span className="muted">• {fmtDateTime(ev.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. SUB-TAB A: MICROSERVICES HEALTH & ARCHITECTURE CONCEPTS                 */
/* -------------------------------------------------------------------------- */
const ARCHITECTURE_CONCEPTS = [
  {
    category: "Decomposition & Data",
    title: "1. Domain-Driven Bounded Contexts",
    impl: "4 independent FastAPI services (Patient, Doctor, Appointment, Billing) with single responsibility.",
    proof: "services/*/app/main.py",
  },
  {
    category: "Decomposition & Data",
    title: "2. Database-per-Service Pattern",
    impl: "Strict data isolation across patient_db, doctor_db, appointment_db, and billing_db — zero cross-DB joins.",
    proof: "docker/init-databases.sql",
  },
  {
    category: "Distributed Transactions",
    title: "3. Saga Pattern & Compensation",
    impl: "Orchestrated booking flow; if billing fails, compensating HTTP calls cancel the appointment & release the slot.",
    proof: "billing-service (/pay) -> appointment (/cancel) -> doctor (/release)",
  },
  {
    category: "Distributed Transactions",
    title: "4. Optimistic Atomic Concurrency",
    impl: "Conditional SQL UPDATE (WHERE is_booked = false) prevents double-booking race conditions on the same slot.",
    proof: "doctor-service POST /slots/{id}/reserve",
  },
  {
    category: "Event & State Audit",
    title: "5. Event Sourcing / Immutable Audit Log",
    impl: "Every state transition (REQUESTED, CONFIRMED, CANCELLED) is persisted as an append-only event stream.",
    proof: "appointment_events table & GET /appointments/{id}/events",
  },
  {
    category: "Resilience & Fault Tolerance",
    title: "6. Fail-Fast Timeouts & Fault Isolation",
    impl: "3.0s httpx client timeouts and decoupled /ready probes ensure one downed neighbor never cascades into a hang.",
    proof: "httpx.Client(timeout=3.0) & isolated /ready SQL check",
  },
  {
    category: "Resilience & Fault Tolerance",
    title: "7. Chaos / Failure Injection Middleware",
    impl: "Configurable FAIL_RATE env switch injects HTTP 500s on business routes while exempting /health and /ready.",
    proof: "@app.middleware('http') inject_failures",
  },
  {
    category: "Gateway & Discovery",
    title: "8. API Gateway & CoreDNS Service Discovery",
    impl: "Nginx reverse proxy routes /api/* via Kubernetes CoreDNS (.medisync.svc.cluster.local) with 5s TTL re-resolution.",
    proof: "frontend/nginx/default.conf.template",
  },
  {
    category: "Cloud-Native Orchestration",
    title: "9. Liveness vs. Readiness Probes & Self-Healing",
    impl: "Kubernetes restarts crashed containers via /health and gates traffic during STARTUP_DELAY warm-up via /ready.",
    proof: "k8s/02-backend-services.yaml & helm/medisync/templates/",
  },
  {
    category: "Cloud-Native Orchestration",
    title: "10. Declarative Helm Packaging & Canary Releases",
    impl: "Parameterized Helm charts enable zero-downtime rolling updates, weighted canary splits, and instant rollbacks.",
    proof: "helm/medisync/values.yaml (Canary Deployments tab)",
  },
];

function MicroservicesView() {
  const [status, setStatus] = useState({});
  const [catFilter, setCatFilter] = useState("ALL");

  const poll = async () => {
    const next = {};
    await Promise.all(
      SERVICES.map(async (svc) => {
        const t0 = performance.now();
        let version = null;
        let ready = false;
        try { version = (await call(svc.key, "/version")).version; } catch {}
        try { await call(svc.key, "/ready"); ready = true; } catch {}
        const ms = Math.round(performance.now() - t0);
        next[svc.key] = { version, ready, ms };
      })
    );
    setStatus(next);
  };

  useEffect(() => {
    poll();
    const id = setInterval(poll, 3000);
    return () => clearInterval(id);
  }, []);

  const readyCount = SERVICES.filter((s) => status[s.key]?.ready).length;
  const categories = ["ALL", ...new Set(ARCHITECTURE_CONCEPTS.map((c) => c.category))];
  const visibleConcepts =
    catFilter === "ALL"
      ? ARCHITECTURE_CONCEPTS
      : ARCHITECTURE_CONCEPTS.filter((c) => c.category === catFilter);

  return (
    <>
      <div className="kpi-grid">
        <div className="kpi">
          <div className="label">Active Microservices</div>
          <div className="val">{readyCount} / {SERVICES.length}</div>
        </div>
        <div className="kpi">
          <div className="label">Isolated Databases</div>
          <div className="val">4 PostgreSQL DBs</div>
        </div>
        <div className="kpi">
          <div className="label">Service Discovery</div>
          <div className="val" style={{ fontSize: 16 }}>medisync.svc.cluster.local</div>
        </div>
        <div className="kpi">
          <div className="label">Patterns Implemented</div>
          <div className="val">{ARCHITECTURE_CONCEPTS.length} Core Patterns</div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 10 }}>
        <h2>Live Microservices & Database Isolation</h2>
        <button className="link teal" onClick={poll}>Probe Now</button>
      </div>

      <div className="grid" style={{ marginBottom: 22 }}>
        {SERVICES.map((svc) => {
          const st = status[svc.key];
          const state = !st ? "checking" : st.version === null ? "down" : st.ready ? "ready" : "notready";
          const label = { checking: "Checking…", down: "Unreachable", ready: "Ready", notready: "Not ready" }[state];
          return (
            <div className="card" key={svc.key} style={{ marginBottom: 0 }}>
              <div className="row">
                <strong>{svc.name}</strong>
                <span className={`badge ${state}`}>{label}</span>
              </div>
              <div className="muted" style={{ marginTop: 6 }}>{svc.desc}</div>
              <div style={{ marginTop: 10, fontSize: 13 }}>
                <div>Version: <strong>v{st?.version ?? "—"}</strong></div>
                <div>Database: <code>{svc.db}</code></div>
                <div>Probe Latency: <strong>{st ? `${st.ms} ms` : "—"}</strong></div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <div>
            <h2 style={{ marginBottom: 2 }}>Microservices & Cloud-Native Concepts Implemented</h2>
            <div className="muted">Architectural patterns engineered across Phases 1–7 of MediSync</div>
          </div>
        </div>

        <div className="pill-tabs">
          {categories.map((cat) => (
            <button
              key={cat}
              className={`pill ${catFilter === cat ? "active" : ""}`}
              onClick={() => setCatFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <table>
          <thead>
            <tr>
              <th>Concept / Pattern</th>
              <th>Domain</th>
              <th>How It Works in MediSync</th>
              <th>Code / Infra Artifact</th>
            </tr>
          </thead>
          <tbody>
            {visibleConcepts.map((c) => (
              <tr key={c.title}>
                <td><strong>{c.title}</strong></td>
                <td><span className="chip">{c.category}</span></td>
                <td>{c.impl}</td>
                <td><code style={{ fontSize: 12 }}>{c.proof}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
/* -------------------------------------------------------------------------- */
/* 6. SUB-TAB B: CANARY DEPLOYMENTS & TRAFFIC SPLIT                           */
/* -------------------------------------------------------------------------- */
function CanaryDeploymentsView() {
  const [samples, setSamples] = useState([]);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const id = setInterval(async () => {
      let version;
      try { version = (await call("appointment", "/version")).version; } catch { version = "error"; }
      setSamples((old) => [
        ...old.slice(-49),
        { id: Date.now() + Math.random(), version, time: new Date().toLocaleTimeString("en-IN") },
      ]);
    }, 500);
    return () => clearInterval(id);
  }, [paused]);

  const counts = samples.reduce((m, s) => ({ ...m, [s.version]: (m[s.version] || 0) + 1 }), {});
  const distinctVersions = Object.keys(counts).filter((v) => v !== "error");

  return (
    <>
      <div className="kpi-grid">
        <div className="kpi">
          <div className="label">Target Service</div>
          <div className="val" style={{ fontSize: 18 }}>appointment-service</div>
        </div>
        <div className="kpi">
          <div className="label">Rollout Mode</div>
          <div className="val" style={{ fontSize: 18 }}>
            {distinctVersions.length > 1 ? "CANARY SPLIT ACTIVE" : "SINGLE VERSION"}
          </div>
        </div>
        <div className="kpi">
          <div className="label">Sample Window</div>
          <div className="val">{samples.length} reqs</div>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <h2 style={{ marginBottom: 2 }}>Live Canary Traffic Distribution</h2>
            <div className="muted">Polls /api/appointment/version every 500ms across Kubernetes Service endpoints</div>
          </div>
          <div className="row">
            <button className="secondary" onClick={() => setPaused((p) => !p)}>
              {paused ? "Resume Polling" : "Pause"}
            </button>
            <button className="link" onClick={() => setSamples([])}>Reset Window</button>
          </div>
        </div>

        {samples.length === 0 && <div className="muted">Collecting traffic samples…</div>}
        {Object.entries(counts).map(([v, n]) => (
          <div className="bar-row" key={v}>
            <span className="bar-label">
              <strong>{v === "error" ? "errors" : `v${v}`}</strong>
            </span>
            <div className="bar">
              <div
                className={`fill ${v === "error" ? "err" : ""}`}
                style={{
                  width: `${(n / samples.length) * 100}%`,
                  background: v === "2.0.0" ? "#d97706" : undefined,
                }}
              />
            </div>
            <span className="bar-pct">{Math.round((n / samples.length) * 100)}% ({n})</span>
          </div>
        ))}
      </div>

      <div className="card">
        <h3>Recent Routed Responses (Last 10)</h3>
        <table>
          <thead>
            <tr><th>Timestamp</th><th>Service</th><th>Pod Track</th><th>Version Returned</th></tr>
          </thead>
          <tbody>
            {samples.slice(-10).reverse().map((s) => (
              <tr key={s.id}>
                <td>{s.time}</td>
                <td>appointment-service</td>
                <td>
                  <span className={`chip ${s.version === "2.0.0" ? "PENDING" : s.version === "error" ? "FAILED" : "CONFIRMED"}`}>
                    {s.version === "2.0.0" ? "canary" : s.version === "error" ? "error" : "stable"}
                  </span>
                </td>
                <td><strong>{s.version === "error" ? "HTTP 502/503" : `v${s.version}`}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* MAIN SHELL                                                                 */
/* -------------------------------------------------------------------------- */
export default function App() {
  const [tab, setTab] = useState("book");
  const tabs = [
    ["book", "Patient Booking"],
    ["doctors", "Doctor Schedule"],
    ["invoices", "Invoices & Billing"],
    ["appointments", "Appointments"],
    ["microservices", "Microservices"],
    ["canary", "Canary Deployments"],
  ];

  return (
    <div className="app" style={{ "--accent": ACCENT }}>
      <header>
        <div className="brand">
          MediSync <span className="brand-sub">Hospital Operations</span>
          <span className="ver">UI v{VERSION}</span>
        </div>
        <nav>
          {tabs.map(([id, label]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === "book" && <PatientPortal />}
        {tab === "doctors" && <DoctorSchedule />}
        {tab === "invoices" && <BillingInvoices />}
        {tab === "appointments" && <Appointments />}
        {tab === "microservices" && <MicroservicesView />}
        {tab === "canary" && <CanaryDeploymentsView />}
      </main>
    </div>
  );
}



