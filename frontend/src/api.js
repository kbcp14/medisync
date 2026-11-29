const BASE = {
  patient: "/api/patient",
  doctor: "/api/doctor",
  appointment: "/api/appointment",
  billing: "/api/billing",
};

export async function call(service, path, options = {}) {
  const res = await fetch(`${BASE[service]}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    throw Object.assign(new Error(data?.detail || `HTTP ${res.status}`), { status: res.status });
  }
  return data;
}