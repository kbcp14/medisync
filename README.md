
# MediSync — Cloud-Native Hospital Operations Platform

Microservices-based outpatient booking, doctor scheduling, and GST billing platform built with FastAPI, PostgreSQL, React, Nginx, Docker, Kubernetes (Minikube), and Helm.

## Architecture
- **patient-service**: Patient registry with duplicate email/phone validation (`patient_db`)
- **doctor-service**: Physician roster & atomic slot locking/release (`doctor_db`)
- **appointment-service**: Saga booking orchestrator & event audit log (`appointment_db`)
- **billing-service**: Itemized GST tax invoicing (`SAC 999312`) & failure compensation (`billing_db`)
- **frontend**: React + Vite portal served via Nginx reverse proxy (`UI v2.1.1`)

## Quick Start (Kubernetes / Helm)
```powershell
minikube start
helm upgrade --install medisync ./helm/medisync -n medisync --create-namespace
kubectl port-forward -n medisync svc/frontend 3000:80