# The images of taflux for a server with an Intel or AMD processor.
# deploy/infomaniak/build-images.sh builds them.

variable "TAG" {}

# A PostgreSQL image built before, for the same processor: an address like
# oci-layout://folder@sha256:… Empty: pgvector and pg_search are built, which
# takes long on another processor.
variable "READY" { default = "" }
# The folder of this file.
variable "HERE" { default = "" }
variable "PG_VERSION_WANTED" { default = "" }
variable "PGVECTOR_VERSION" { default = "" }
variable "PG_SEARCH_VERSION" { default = "" }

target "_server" {
  platforms = ["linux/amd64"]
}

target "_extensions" {
  inherits   = ["_server"]
  context    = HERE
  dockerfile = "postgres-ready.Dockerfile"
  contexts   = { ready = READY }
  args = {
    PG_VERSION_WANTED = PG_VERSION_WANTED
    PGVECTOR_VERSION  = PGVECTOR_VERSION
    PG_SEARCH_VERSION = PG_SEARCH_VERSION
  }
}

target "postgres" {
  inherits = ["_server"]
  context  = "docker/postgres"
  # They replace the two stages of the same name in the Dockerfile.
  contexts = READY == "" ? {} : {
    pgvector-build  = "target:_extensions"
    pg-search-build = "target:_extensions"
  }
  tags = ["taflux/postgres:${TAG}"]
}

target "backup" {
  inherits   = ["_server"]
  context    = "docker"
  dockerfile = "backup/Dockerfile"
  tags       = ["taflux/backup:${TAG}"]
}

# All tests run while these two are built, on the PostgreSQL image from above.
target "_tested" {
  inherits = ["_server"]
  context  = "."
  contexts = { pg = "target:postgres" }
}

target "server" {
  inherits = ["_tested"]
  target   = "runtime"
  tags     = ["taflux/server:${TAG}"]
}

target "editor-ui" {
  inherits = ["_tested"]
  target   = "editor-ui"
  tags     = ["taflux/editor-ui:${TAG}"]
}
