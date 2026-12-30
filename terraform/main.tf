terraform {
  required_version = ">= 1.5.0"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.30"
    }
  }
}

provider "kubernetes" {
  config_path = var.kubeconfig_path
}

resource "kubernetes_namespace" "this" {
  for_each = toset(var.namespaces)
  metadata {
    name = each.value
    labels = {
      managed-by = "terraform"
      project    = "medisync"
    }
  }
}
