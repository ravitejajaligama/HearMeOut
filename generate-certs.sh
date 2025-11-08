#!/bin/bash
#
# Generate self-signed SSL certificates for local development with Subject Alternative Names (SANs).
# Usage:
#   ./generate-certs.sh [alt-name...]
# If no extra names are provided, the script will automatically include localhost, loopback addresses,
# and attempt to detect the current machine's primary IPv4 address.
#
# NOTE: Self-signed certificates must be trusted manually on each device.

set -euo pipefail

CERT_DIR="certs"
KEY_FILE="${CERT_DIR}/localhost-key.pem"
CERT_FILE="${CERT_DIR}/localhost.pem"
CSR_FILE="${CERT_DIR}/localhost.csr"
OPENSSL_CONFIG="${CERT_DIR}/openssl.cnf"

mkdir -p "${CERT_DIR}"

echo "🔐 Generating self-signed SSL certificates..."

# Collect SAN hosts
SAN_HOSTS=("localhost" "127.0.0.1" "::1")

if [ "$#" -gt 0 ]; then
  SAN_HOSTS+=("$@")
else
  # Try to detect a primary IPv4 address for convenience
  DETECTED_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
  if [[ -n "${DETECTED_IP}" ]]; then
    SAN_HOSTS+=("${DETECTED_IP}")
  fi
fi

# Remove duplicates while preserving order
declare -A HOST_MAP=()
UNIQUE_HOSTS=()
for host in "${SAN_HOSTS[@]}"; do
  if [[ -n "${host}" && -z "${HOST_MAP[$host]:-}" ]]; then
    HOST_MAP["$host"]=1
    UNIQUE_HOSTS+=("$host")
  fi
done

# Build SAN entries for OpenSSL config
DNS_INDEX=1
IP_INDEX=1
ALT_NAME_ENTRIES=()
for host in "${UNIQUE_HOSTS[@]}"; do
  if [[ "${host}" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
    ALT_NAME_ENTRIES+=("IP.${IP_INDEX} = ${host}")
    ((IP_INDEX++))
  elif [[ "${host}" =~ : ]]; then
    ALT_NAME_ENTRIES+=("IP.${IP_INDEX} = ${host}")
    ((IP_INDEX++))
  else
    ALT_NAME_ENTRIES+=("DNS.${DNS_INDEX} = ${host}")
    ((DNS_INDEX++))
  fi
done

cat > "${OPENSSL_CONFIG}" <<EOF
[ req ]
default_bits       = 2048
prompt             = no
default_md         = sha256
req_extensions     = req_ext
distinguished_name = dn

[ dn ]
C  = US
ST = State
L  = City
O  = Organization
CN = localhost

[ req_ext ]
subjectAltName = @alt_names

[ alt_names ]
$(printf '%s\n' "${ALT_NAME_ENTRIES[@]}")
EOF

# Generate private key
openssl genrsa -out "${KEY_FILE}" 2048

# Generate certificate signing request
openssl req -new -key "${KEY_FILE}" -out "${CSR_FILE}" -config "${OPENSSL_CONFIG}"

# Generate self-signed certificate (valid for ~2 years)
openssl x509 -req -days 825 -in "${CSR_FILE}" -signkey "${KEY_FILE}" -out "${CERT_FILE}" -extensions req_ext -extfile "${OPENSSL_CONFIG}"

# Clean up temporary files
rm -f "${CSR_FILE}" "${OPENSSL_CONFIG}"

echo "✅ Certificates generated successfully!"
echo "   - Private key: ${KEY_FILE}"
echo "   - Certificate: ${CERT_FILE}"
echo ""
echo "Included Subject Alternative Names:"
printf '   - %s\n' "${UNIQUE_HOSTS[@]}"
echo ""
echo "⚠️  Remember to trust this certificate in each browser/OS you use."
echo "   See: https://reactjs.org/link/react-devtools for React DevTools setup."

