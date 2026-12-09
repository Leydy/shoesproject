#!/usr/bin/env bash
# Genera el par de llaves RSA para firmar/verificar los JWT.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)/src/main/resources"
openssl genpkey -algorithm RSA -out "$DIR/privateKey.pem" -pkeyopt rsa_keygen_bits:2048
openssl rsa -pubout -in "$DIR/privateKey.pem" -out "$DIR/publicKey.pem"
echo "Llaves generadas en $DIR"
