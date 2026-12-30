import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 5,
  duration: '15s',
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<1000'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function setup() {
  const unique = Date.now();
  const pRes = http.post(
    `${BASE_URL}/api/patient/patients`,
    JSON.stringify({
      full_name: `Load Test Patient ${unique}`,
      email: `loadtest-${unique}@example.com`,
      phone: '9000000099',
      date_of_birth: '1995-01-01',
    }),
    { headers: JSON_HEADERS }
  );
  check(pRes, { 'setup patient 201': (r) => r.status === 201 });

  const dRes = http.post(
    `${BASE_URL}/api/doctor/doctors`,
    JSON.stringify({
      full_name: `Dr. Load Test ${unique}`,
      specialty: 'General Medicine',
      consultation_fee_inr: 500,
    }),
    { headers: JSON_HEADERS }
  );
  check(dRes, { 'setup doctor 201': (r) => r.status === 201 });

  return {
    patientId: pRes.json('id'),
    doctorId: dRes.json('id'),
  };
}

export default function (data) {
  // Unique slot timestamp per VU & iteration so concurrent bookings don't collide
  const offsetSeconds = (__VU * 100000 + __ITER * 60) % 86400000;
  const startTime = new Date(Date.UTC(2027, 0, 1) + offsetSeconds * 1000).toISOString();

  const slotRes = http.post(
    `${BASE_URL}/api/doctor/doctors/${data.doctorId}/slots`,
    JSON.stringify({ start_time: startTime }),
    { headers: JSON_HEADERS }
  );
  check(slotRes, { 'slot created 201': (r) => r.status === 201 });
  const slotId = slotRes.json('id');

  const apptRes = http.post(
    `${BASE_URL}/api/appointment/appointments`,
    JSON.stringify({
      patient_id: data.patientId,
      doctor_id: data.doctorId,
      slot_id: slotId,
    }),
    { headers: JSON_HEADERS }
  );
  check(apptRes, { 'appointment created 201': (r) => r.status === 201 });
  const apptId = apptRes.json('id');

  const invRes = http.post(
    `${BASE_URL}/api/billing/invoices`,
    JSON.stringify({ appointment_id: apptId }),
    { headers: JSON_HEADERS }
  );
  check(invRes, { 'invoice created 201': (r) => r.status === 201 });
  const invId = invRes.json('id');

  const payRes = http.post(
    `${BASE_URL}/api/billing/invoices/${invId}/pay`,
    JSON.stringify({ method: 'UPI', simulate_failure: false }),
    { headers: JSON_HEADERS }
  );
  check(payRes, {
    'payment succeeded 200': (r) => r.status === 200 && r.json('status') === 'PAID',
  });

  sleep(0.2);
}
