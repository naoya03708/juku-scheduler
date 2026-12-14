terraform {
  # use_lockfile（S3 backend のロック）が 1.10 以降
  required_version = ">= 1.10"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}
