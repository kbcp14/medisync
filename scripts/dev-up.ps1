$services = @(@("patient-service",8001), @("doctor-service",8002), @("appointment-service",8003), @("billing-service",8004))
foreach ($s in $services) {
  $dir = "C:\dev\medisync\services\$($s[0])"
  Start-Process powershell -ArgumentList "-NoExit","-Command","cd $dir; .\.venv\Scripts\Activate.ps1; uvicorn app.main:app --port $($s[1])"
}