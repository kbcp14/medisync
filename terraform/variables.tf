variable "kubeconfig_path" {
  description = "Path to kubeconfig file"
  type        = string
  default     = "~/.kube/config"
}

variable "namespaces" {
  description = "Kubernetes namespaces to provision for MediSync"
  type        = list(string)
  default     = ["medisync", "monitoring"]
}
