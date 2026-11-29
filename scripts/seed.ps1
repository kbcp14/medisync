param([string]$Patient="http://localhost:8001", [string]$Doctor="http://localhost:8002")

function Post($url, $obj) {
  Invoke-RestMethod -Method Post -Uri $url -ContentType "application/json" -Body ($obj | ConvertTo-Json -Compress)
}

$p  = Post "$Patient/patients" @{full_name="Asha Rao"; email="asha@example.com"; phone="9000000001"}
$d1 = Post "$Doctor/doctors" @{full_name="Dr. Meera Iyer"; specialty="Cardiology"; consultation_fee_inr=800}
$d2 = Post "$Doctor/doctors" @{full_name="Dr. Arjun Nair"; specialty="General Medicine"; consultation_fee_inr=400}

foreach ($t in "09:00","09:30","10:00","10:30") {
  Post "$Doctor/doctors/$($d1.id)/slots" @{start_time="2026-12-01T$($t):00+05:30"} | Out-Null
}
foreach ($t in "09:00","09:30") {
  Post "$Doctor/doctors/$($d2.id)/slots" @{start_time="2026-12-01T$($t):00+05:30"} | Out-Null
}

"Seeded: patient $($p.id), doctors $($d1.id) and $($d2.id), 6 slots"